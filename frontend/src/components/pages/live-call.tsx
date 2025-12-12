import { useState, useEffect, useRef, useCallback } from 'react';
import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useCall } from '@/context/CallContext';
import { Loader2, Video, VideoOff, Mic, MicOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { LiveCallLayout } from '@/components/livekit/live-call-layout';
import { CustomVideoConference } from '@/components/livekit/custom-video-conference';
import { CustomControlBar } from '@/components/livekit/custom-control-bar';

import { useCallControls } from '@/hooks/use-call-controls';

export default function LiveCall() {
  const { callId: rawCallId } = useParams<{ callId: string }>();
  const [searchParams] = useSearchParams();
  const callId = rawCallId ? decodeURIComponent(rawCallId).replace(/\s+/g, '-') : undefined;
  const { profile, isAuthenticated, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const isRecordingBot = searchParams.get('recordingBot') === 'true';
  const recordingBotBypassEnabled = import.meta.env.VITE_DISABLE_LIVE_CALL_AUTH === 'true';
  const allowBypass = isRecordingBot && recordingBotBypassEnabled;
  const [displayName, setDisplayName] = useState(
    profile?.name || (isRecordingBot ? 'Recording Bot' : (allowBypass ? 'Guest' : ''))
  );
  const [hasJoined, setHasJoined] = useState(false);
  const [call, setCall] = useState<{
    createdBy: string;
    id: string;
    meetingCode: string;
    title: string;
    organizerUserId?: string;
    isRecordingActive?: boolean;
  } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [actualCallId, setActualCallId] = useState<string | undefined>(callId);

  const [isChatOpen, setIsChatOpen] = useState(false);

  const [showInactivityWarning, setShowInactivityWarning] = useState(false);
  const inactivityTimerRef = useRef<NodeJS.Timeout>(null);


  const {
    isRecording: recordingState,
    egressId,
    startRecording,
    stopRecording,
    isLoading: recordingLoading,
    setRecordingState
  } = useCallControls();


  const { token, serverUrl, isConnecting: isFetchingToken } = useLiveKit(
    hasJoined ? callId : undefined,
    displayName,
    isRecordingBot
  );

  const { room, isConnecting: isRoomConnecting, participants } = useCustomRoom({
    token,
    serverUrl,
    connect: !!token && !!serverUrl,
    isRecordingBot,
  });


  useEffect(() => {
    if (!allowBypass && !authLoading && !isAuthenticated) {
      const returnTo = encodeURIComponent(`/live-call/${callId}`);
      navigate(`/login?returnTo=${returnTo}`, { replace: true });
    }
  }, [isAuthenticated, authLoading, callId, navigate, allowBypass]);

  // Auto-join for recording bot
  useEffect(() => {
    if (allowBypass && !hasJoined) {
      setHasJoined(true);
    }
  }, [allowBypass, hasJoined]);

  useEffect(() => {
    if (callId && hasJoined) {
      fetch(apiUrl(`calls/${callId}`), { credentials: 'include' })
        .then(res => res.json())
        .then(data => {
          setCall(data);
          if (data.id) {
            setActualCallId(data.id);
          }
          if (data.isRecordingActive) {
            setIsRecording(true);
            setRecordingState(true, data.activeRecordingEgressId || null);
          }
        })
        .catch(err => console.error('Failed to fetch call:', err));
    }
  }, [callId, hasJoined, setRecordingState]);

  // Sync local recording state when the control hook reports an active recording.
  useEffect(() => {
    if (recordingState) setIsRecording(true);
  }, [recordingState]);

  const isOrganizer = (call?.organizerUserId || call?.createdBy) === profile?.id;

  useEffect(() => {
    if (!room) return;
    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));

        if (message.type === 'recording' && message.status) {
          const newStatus = message.status === 'started';
          setIsRecording(newStatus);
          toast.info(newStatus ? 'Recording started' : 'Recording stopped');
        }

        if (message.type === 'organizer_transferred') {
          if (message.userId === profile?.id) {
            toast.success("You are now the meeting organizer");
            setCall(prev => prev ? ({ ...prev, organizerUserId: profile?.id }) : null);
          } else {
            setCall(prev => prev ? ({ ...prev, organizerUserId: message.userId }) : null);
          }
        }
      } catch (err) { console.error(err); }
    };
    room.on('dataReceived', handleDataReceived);
    return () => { room.off('dataReceived', handleDataReceived); };
  }, [room, isRecording, profile?.id]);


  useEffect(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }

    // Auto-disconnect if user is alone for 10 minutes (recording bots excluded).
    if (room && room.state === 'connected' && participants.length === 1 && !isRecordingBot) {
      inactivityTimerRef.current = setTimeout(() => {
        setShowInactivityWarning(true);
      }, 10 * 60 * 1000); // 10 minutes
    }

    return () => {
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
      }
    };
  }, [room?.state, participants.length, isRecordingBot]);


  const handleToggleRecording = async () => {
    // Use actualCallId (from backend) instead of URL parameter
    const recordingCallId = actualCallId || callId;
    if (!recordingCallId || !room) return;
    try {
      if (isRecording && egressId) {
        await stopRecording(recordingCallId, egressId);
        const encoder = new TextEncoder();
        const payload = encoder.encode(JSON.stringify({ type: 'recording', status: 'stopped' }));
        await room.localParticipant.publishData(payload, { reliable: true });
      } else {
        await startRecording(recordingCallId);
        const encoder = new TextEncoder();
        const payload = encoder.encode(JSON.stringify({ type: 'recording', status: 'started' }));
        await room.localParticipant.publishData(payload, { reliable: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to control recording');
    }
  };

  const handleShare = async () => {
    if (!callId) return;
    try {
      const response = await fetch(apiUrl(`calls/${callId}/sharelinks`), {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to create share link');
      const shareLink = await response.json();
      const shareUrl = `${window.location.origin}/shared/call/${shareLink.id}`;
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Share link copied!');
    } catch (err) {
      toast.error('Failed to share');
    }
  };

  const handleLeave = async () => {
    setShowInactivityWarning(false);
    if (room) await room.disconnect();
    navigate('/');
  };

  if (authLoading || isFetchingToken || isRoomConnecting) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!hasJoined) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-4">
        <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-6 shadow-lg">
          <div className="space-y-1 text-center">
            <Video className="mx-auto size-10 text-primary" />
            <h2 className="text-xl font-bold tracking-tight">Join Video Call</h2>
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your Name"
              className="mt-4"
              onKeyDown={e => e.key === 'Enter' && displayName && setHasJoined(true)}
            />
            <Button
              className="w-full mt-2"
              onClick={() => setHasJoined(true)}
              disabled={!displayName}
            >
              Join
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <LiveCallLayout
      room={room}
      chatOpen={isChatOpen}
      onToggleChat={() => setIsChatOpen(!isChatOpen)}
      callId={callId}
      isRecording={isRecording}
    >
      <div className="relative w-full h-full flex flex-col">
        <CustomVideoConference participants={participants} room={room} />

        {/* Controls Overlay */}
        {!isRecordingBot && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-fit px-4">
            <CustomControlBar
              room={room}
              onLeave={handleLeave}
              onToggleChat={() => setIsChatOpen(!isChatOpen)}
              isChatOpen={isChatOpen}
              onShare={handleShare}
              isRecording={isRecording}
              onToggleRecording={handleToggleRecording}
              isRecordingLoading={recordingLoading}
              isOrganizer={isOrganizer}
            />
          </div>
        )}

        <AlertDialog open={showInactivityWarning} onOpenChange={setShowInactivityWarning}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you still there?</AlertDialogTitle>
              <AlertDialogDescription>
                You have been the only person in this meeting for 10 minutes.
                Would you like to end the call?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setShowInactivityWarning(false)}>
                Stay in Call
              </AlertDialogCancel>
              <AlertDialogAction onClick={handleLeave}>
                End Call
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </LiveCallLayout>
  );
}