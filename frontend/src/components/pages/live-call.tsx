import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveKit } from '@/hooks/use-livekit';
import { useCustomRoom } from '@/hooks/use-custom-room';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, Video, AlertCircle, Circle } from 'lucide-react';
import { useCallControls } from '@/hooks/use-call-controls';
import { apiUrl } from '@/lib/api';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { CustomVideoConference } from '@/components/livekit/custom-video-conference';
import { CustomControlBar } from '@/components/livekit/custom-control-bar';
import { DesktopChat } from '@/components/livekit/desktop-chat';
import { MobileChat } from '@/components/livekit/mobile-chat';

export default function LiveCall() {
  const { callId: rawCallId } = useParams<{ callId: string }>();
  const [searchParams] = useSearchParams();
  // Decode URL-encoded callId and fix any spaces (should be hyphens in UUIDs)
  const callId = rawCallId ? decodeURIComponent(rawCallId).replace(/\s+/g, '-') : undefined;
  const { profile, isAuthenticated, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  // Check if this is a recording bot (headless browser from LiveKit Web Egress)
  const isRecordingBot = searchParams.get('recordingBot') === 'true';
  
  // Check if recording bot bypass is enabled via environment variable
  // ⚠️ WARNING: Only enable for testing! Do NOT enable in production!
  const recordingBotBypassEnabled = import.meta.env.VITE_DISABLE_LIVE_CALL_AUTH === 'true';
  
  // Allow bypass only if: (1) recordingBot param is present AND (2) bypass is enabled
  const allowBypass = isRecordingBot && recordingBotBypassEnabled;
  
  // Set display name: use profile name if authenticated, "Recording Bot" if recording bot, "Guest" if bypass allowed, empty otherwise
  const [displayName, setDisplayName] = useState(
    profile?.name || (isRecordingBot ? 'Recording Bot' : (allowBypass ? 'Guest' : ''))
  );
  const [hasJoined, setHasJoined] = useState(false);
  const [call, setCall] = useState<{ createdBy: string } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);

  // Ensure chat stays closed when joining
  useEffect(() => {
    if (hasJoined) {
      setIsChatOpen(false);
    }
  }, [hasJoined]);

  const {
    isRecording: recordingState,
    egressId,
    startRecording,
    stopRecording,
    isLoading: recordingLoading
  } = useCallControls();

  const { token, serverUrl, isConnecting: isFetchingToken, error: tokenError } = useLiveKit(
    hasJoined ? callId : undefined,
    displayName,
    isRecordingBot // Pass recording bot flag
  );

  const { room, isConnecting: isRoomConnecting, participants, error: roomError } = useCustomRoom({
    token,
    serverUrl,
    connect: !!token && !!serverUrl,
    isRecordingBot, // Pass flag so recording bot doesn't see itself
  });

  // Redirect to login if not authenticated (unless recording bot bypass is allowed)
  useEffect(() => {
    if (!allowBypass && !authLoading && !isAuthenticated) {
      const returnTo = encodeURIComponent(`/live-call/${callId}`);
      navigate(`/login?returnTo=${returnTo}`, { replace: true });
    }
  }, [isAuthenticated, authLoading, callId, navigate, allowBypass]);

  // Fetch call info to check if user is organizer
  useEffect(() => {
    if (callId && hasJoined) {
      fetch(apiUrl(`calls/${callId}`), { credentials: 'include' })
        .then(res => res.json())
        .then(data => setCall(data))
        .catch(err => console.error('Failed to fetch call:', err));
    }
  }, [callId, hasJoined]);

  // Sync recording state
  useEffect(() => {
    setIsRecording(recordingState);
  }, [recordingState]);

  // Check if user is organizer (can control recording)
  const isOrganizer = call?.createdBy === profile?.id;

  // Recording Status Handler
  useEffect(() => {
    if (!room) return;

    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));

        if (message.type === 'recording' && message.status) {
          const wasRecording = isRecording;
          setIsRecording(message.status === 'started');

          if (message.status === 'started' && !wasRecording) {
            toast.info('Recording started', { duration: 3000 });
          } else if (message.status === 'stopped' && wasRecording) {
            toast.info('Recording stopped', { duration: 3000 });
          }
        }
      } catch (err) {
        console.error('Failed to parse data message:', err);
      }
    };

    room.on('dataReceived', handleDataReceived);

    // Poll recording status as fallback
    const pollInterval = setInterval(async () => {
      if (!callId) return;
      try {
        const response = await fetch(apiUrl(`calls/${callId}/recordings`), {
          credentials: 'include',
        });
        if (response.ok) {
          const recordings = await response.json();
          const activeRecording = recordings.find((r: any) =>
            r.status === 'processing' || r.status === 'active'
          );
          
          // If we found a recording with 'processing' status, check LiveKit API to see actual state
          if (activeRecording?.egressId) {
            try {
              const egressResponse = await fetch(
                apiUrl(`calls/recordings/status?egressId=${activeRecording.egressId}`),
                { credentials: 'include' }
              );
              if (egressResponse.ok) {
                const egressStatus = await egressResponse.json();
                // Only consider it active if LiveKit says it's ACTIVE or STARTING
                // Don't set to true if it's ENDING, COMPLETE, FAILED, or ABORTED
                const isActuallyActive = 
                  egressStatus.status === 'EGRESS_ACTIVE' || 
                  egressStatus.status === 'EGRESS_STARTING';
                
                if (isActuallyActive !== isRecording) {
                  setIsRecording(isActuallyActive);
                }
                return; // Exit early since we checked LiveKit status
              }
            } catch (egressErr) {
              console.error('Failed to check LiveKit egress status:', egressErr);
              // Fall through to database-only check
            }
          }
          
          // Fallback: use database status only if LiveKit check failed
          const shouldBeRecording = !!activeRecording;
          if (shouldBeRecording !== isRecording) {
            setIsRecording(shouldBeRecording);
          }
        }
      } catch (err) {
        console.error('Failed to poll recording status:', err);
      }
    }, 10000);

    return () => {
      room.off('dataReceived', handleDataReceived);
      clearInterval(pollInterval);
    };
  }, [room, callId, isRecording]);

  // Send recording status updates
  useEffect(() => {
    if (!room || !room.localParticipant || !isOrganizer) return;

    const sendRecordingMessage = async (status: 'started' | 'stopped') => {
      try {
        const encoder = new TextEncoder();
        const message = JSON.stringify({
          type: 'recording',
          status,
          timestamp: Date.now(),
        });

        await room.localParticipant.publishData(
          encoder.encode(message),
          { reliable: true }
        );
      } catch (err) {
        console.error('Failed to send recording status:', err);
      }
    };

    if (recordingState && !isRecording) {
      sendRecordingMessage('started');
    } else if (!recordingState && isRecording) {
      sendRecordingMessage('stopped');
    }
  }, [room, isOrganizer, recordingState, isRecording]);

  const handleToggleRecording = async () => {
    if (!callId) return;
    try {
      if (isRecording && egressId) {
        await stopRecording(callId, egressId);
      } else {
        await startRecording(callId);
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to control recording';
      toast.error(errorMsg);
      console.error('Recording toggle error:', err);
    }
  };

  const handleShare = async () => {
    if (!callId) return;
    try {
      const response = await fetch(apiUrl(`calls/${callId}/sharelinks`), {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to create share link');
      }

      const shareLink = await response.json();
      const shareUrl = `${window.location.origin}/shared/call/${shareLink.id}`;

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        toast.success('Share link copied to clipboard!');
      } else {
        toast.error('Clipboard not available');
      }
    } catch (err) {
      console.error('Failed to share call:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to create share link');
    }
  };

  const handleLeave = async () => {
    if (room) {
      await room.disconnect();
    }
    navigate('/');
  };

  // Loading states
  if (authLoading) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Loading...</p>
      </div>
    );
  }

  // Allow access if recording bot bypass is enabled, otherwise require authentication
  if (!allowBypass && !isAuthenticated) return null;

  // Auto-join if recording bot (headless browser should join automatically)
  useEffect(() => {
    if (isRecordingBot && !hasJoined && displayName) {
      setHasJoined(true);
    }
  }, [isRecordingBot, hasJoined, displayName]);

  if (!hasJoined) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-4">
        <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-6 shadow-lg">
          <div className="space-y-1 text-center">
            <Video className="mx-auto size-10 text-primary" />
            <h2 className="text-xl font-bold tracking-tight">Join Video Call</h2>
            <p className="text-xs text-muted-foreground">Enter your name to join the call</p>
          </div>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="displayName" className="text-sm font-medium">Your Name</label>
              <Input
                id="displayName"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your name"
                className="w-full"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && displayName.trim()) setHasJoined(true);
                }}
              />
            </div>
            <div className="flex gap-2 pt-2">
              <Button
                onClick={() => setHasJoined(true)}
                disabled={!displayName.trim()}
                className="flex-1"
                size="lg"
              >
                <Video className="mr-2 size-4" /> Join Call
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate('/')}
                className="flex-1"
                size="lg"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isFetchingToken || isRoomConnecting) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-lg font-medium">Joining call...</p>
        <p className="text-sm text-muted-foreground">Please wait a moment</p>
      </div>
    );
  }

  if (tokenError || roomError) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <div className="w-full max-w-md space-y-4 rounded-lg border border-destructive/50 bg-card p-8 text-center">
          <AlertCircle className="mx-auto size-12 text-destructive" />
          <h2 className="text-xl font-semibold">Failed to Join Call</h2>
          <p className="text-sm text-muted-foreground">{tokenError || roomError?.message}</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setHasJoined(false)} className="flex-1">
              Try Again
            </Button>
            <Button onClick={() => navigate('/')} className="flex-1">
              Go Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-[calc(100vh-4rem)] w-full bg-black overflow-hidden flex flex-col">
      {/* Main Content Area */}
      <div className="flex-1 relative flex overflow-hidden">
        {/* Video Grid */}
        <div className={cn(
          "flex-1 transition-all duration-300 ease-in-out relative",
          isChatOpen ? "md:mr-0" : ""
        )}>
          <CustomVideoConference participants={participants} />

          {/* Floating Controls - Hide for recording bot */}
          {!isRecordingBot && (
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-fit px-4">
              <CustomControlBar
                room={room}
                onLeave={handleLeave}
                onToggleChat={() => {
                  setIsChatOpen(prev => !prev);
                }}
                isChatOpen={isChatOpen}
                onShare={handleShare}
              />
            </div>
          )}
        </div>

        {/* Chat Sidebar (Desktop) - Side by side, not overlay */}
        <DesktopChat
          room={room}
          isOpen={isChatOpen}
          onClose={() => setIsChatOpen(false)}
        />
      </div>

      {/* Recording Indicator - Hide for recording bot */}
      {isRecording && !isRecordingBot && (
        <div className="absolute top-6 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div className="flex items-center gap-3 rounded-full bg-red-600 px-6 py-3 text-white text-base font-semibold shadow-2xl border-2 border-red-400 animate-pulse">
            <Circle className="size-4 fill-white animate-pulse" />
            <span>Recording</span>
          </div>
        </div>
      )}

      {/* Recording Controls - Only show for organizer, hide for recording bot */}
      {isOrganizer && !isRecordingBot && (
        <div className="absolute top-6 right-6 z-50">
          <Button
            onClick={handleToggleRecording}
            disabled={recordingLoading}
            variant={isRecording ? "destructive" : "default"}
            size="sm"
            className="gap-2"
          >
            {recordingLoading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : isRecording ? (
              <>
                <Circle className="size-3 fill-white" />
                Stop Recording
              </>
            ) : (
              <>
                <Circle className="size-3" />
                Start Recording
              </>
            )}
          </Button>
        </div>
      )}

      {/* Chat Mobile Sheet - Hide for recording bot */}
      {!isRecordingBot && (
        <MobileChat
          room={room}
          isOpen={isChatOpen}
          onOpenChange={setIsChatOpen}
          onClose={() => setIsChatOpen(false)}
        />
      )}
    </div>
  );
}
