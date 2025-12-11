import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveKit } from '@/hooks/use-livekit';
import { useCustomRoom } from '@/hooks/use-custom-room';
import { useAuth } from '@/context/AuthContext';
import { Loader2, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiUrl } from '@/lib/api';
import { toast } from 'sonner';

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

  // -- Authentication & Setup --
  const isRecordingBot = searchParams.get('recordingBot') === 'true';
  const recordingBotBypassEnabled = import.meta.env.VITE_DISABLE_LIVE_CALL_AUTH === 'true';
  const allowBypass = isRecordingBot && recordingBotBypassEnabled;
  const [displayName, setDisplayName] = useState(
    profile?.name || (isRecordingBot ? 'Recording Bot' : (allowBypass ? 'Guest' : ''))
  );
  const [hasJoined, setHasJoined] = useState(false);
  const [call, setCall] = useState<{ createdBy: string; id: string } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [actualCallId, setActualCallId] = useState<string | undefined>(callId);

  const [isChatOpen, setIsChatOpen] = useState(false);

  // Call Controls Hook
  const {
    isRecording: recordingState,
    egressId,
    startRecording,
    stopRecording,
    isLoading: recordingLoading
  } = useCallControls();

  // LiveKit Hooks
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

  // -- Effects --
  useEffect(() => {
    if (!allowBypass && !authLoading && !isAuthenticated) {
      const returnTo = encodeURIComponent(`/live-call/${callId}`); // Update return path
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
          // Store the actual call ID from the backend
          if (data.id) {
            setActualCallId(data.id);
          }
        })
        .catch(err => console.error('Failed to fetch call:', err));
    }
  }, [callId, hasJoined]);

  // Sync recording state
  useEffect(() => {
    setIsRecording(recordingState);
  }, [recordingState]);

  const isOrganizer = call?.createdBy === profile?.id;

  // Recording Status Listener 
  useEffect(() => {
    if (!room) return;
    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));
        if (message.type === 'recording' && message.status) {
          setIsRecording(message.status === 'started');
          if (message.status === 'started') toast.info('Recording started');
          else toast.info('Recording stopped');
        }
      } catch (err) { console.error(err); }
    };
    room.on('dataReceived', handleDataReceived);
    return () => { room.off('dataReceived', handleDataReceived); };
  }, [room, isRecording]);

  // -- Handlers --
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
    // ... (Share logic same as V1) ...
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
    if (room) await room.disconnect();
    navigate('/');
  };


  // -- Renders --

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
      </div>
    </LiveCallLayout>
  );
}
