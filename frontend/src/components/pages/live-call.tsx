import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useCall } from '@/context/CallContext';
import { Loader2, Video, VideoOff, Mic, MicOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

import { LiveCallLayout } from '@/components/livekit/live-call-layout';
import { CustomVideoConference } from '@/components/livekit/custom-video-conference';
import { CustomControlBar } from '@/components/livekit/custom-control-bar';

// Pre-join lobby component with camera/mic preview
function PreJoinLobby({
  displayName,
  onJoin,
  isConnecting,
}: {
  displayName: string;
  onJoin: (micEnabled: boolean, camEnabled: boolean) => void;
  isConnecting: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);

  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isMicOn, setIsMicOn] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
  const [hasMicPermission, setHasMicPermission] = useState<boolean | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Request camera permission
  const startCamera = useCallback(async () => {
    // Stop any existing stream first
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach(track => track.stop());
      videoStreamRef.current = null;
    }

    try {
      // Check permission state first
      const permissionStatus = await navigator.permissions.query({ name: 'camera' as PermissionName });

      if (permissionStatus.state === 'denied') {
        setHasCameraPermission(false);
        setIsCameraOn(false);
        setCameraError('Camera blocked');
        return;
      }

      // Request the stream (will prompt if state is 'prompt')
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      videoStreamRef.current = stream;
      setHasCameraPermission(true);
      setCameraError(null);
      setIsCameraOn(true);
    } catch (err) {
      console.warn('Camera access denied:', err);
      setHasCameraPermission(false);
      setIsCameraOn(false);
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError') {
          setCameraError('Camera blocked');
        } else if (err.name === 'NotFoundError') {
          setCameraError('No camera found');
        } else {
          setCameraError('Camera unavailable');
        }
      }
    }
  }, []);

  // Request mic permission
  const startMic = useCallback(async () => {
    // Stop any existing stream first
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach(track => track.stop());
      audioStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    try {
      // Check permission state first
      const permissionStatus = await navigator.permissions.query({ name: 'microphone' as PermissionName });

      if (permissionStatus.state === 'denied') {
        setHasMicPermission(false);
        setIsMicOn(false);
        setMicError('Microphone blocked');
        return;
      }

      // Request the stream (will prompt if state is 'prompt')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      setHasMicPermission(true);
      setMicError(null);
      setIsMicOn(true);

      // Set up audio level monitoring
      audioContextRef.current = new AudioContext();
      const source = audioContextRef.current.createMediaStreamSource(stream);
      analyserRef.current = audioContextRef.current.createAnalyser();
      analyserRef.current.fftSize = 256;
      source.connect(analyserRef.current);

      // Monitor audio levels
      const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
      const checkAudioLevel = () => {
        if (analyserRef.current) {
          analyserRef.current.getByteFrequencyData(dataArray);
          const average = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
          setAudioLevel(Math.min(100, average * 2));
        }
        animationFrameRef.current = requestAnimationFrame(checkAudioLevel);
      };
      checkAudioLevel();
    } catch (err) {
      console.warn('Microphone access denied:', err);
      setHasMicPermission(false);
      setIsMicOn(false);
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError') {
          setMicError('Microphone blocked');
        } else if (err.name === 'NotFoundError') {
          setMicError('No microphone found');
        } else {
          setMicError('Microphone unavailable');
        }
      }
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      setIsLoading(true);
      await Promise.all([startCamera(), startMic()]);
      setIsLoading(false);
    };
    init();

    return () => {
      if (videoStreamRef.current) {
        videoStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, []);

  // Attach video stream to video element when both are ready
  useEffect(() => {
    if (videoRef.current && videoStreamRef.current && hasCameraPermission && isCameraOn) {
      videoRef.current.srcObject = videoStreamRef.current;
    }
  }, [hasCameraPermission, isCameraOn, isLoading]);

  // Toggle camera
  const toggleCamera = useCallback(async () => {
    if (isCameraOn && videoStreamRef.current) {
      // Turn off - just disable the track
      const videoTrack = videoStreamRef.current.getVideoTracks()[0];
      if (videoTrack) videoTrack.enabled = false;
      setIsCameraOn(false);
    } else {
      // Turn on - request fresh stream
      await startCamera();
    }
  }, [isCameraOn, startCamera]);

  // Toggle microphone
  const toggleMic = useCallback(async () => {
    if (isMicOn && audioStreamRef.current) {
      // Turn off - just disable the track
      const audioTrack = audioStreamRef.current.getAudioTracks()[0];
      if (audioTrack) audioTrack.enabled = false;
      setIsMicOn(false);
      setAudioLevel(0);
    } else {
      // Turn on - request fresh stream
      await startMic();
    }
  }, [isMicOn, startMic]);

  const handleJoin = () => {
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach(track => track.stop());
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach(track => track.stop());
    }
    onJoin(isMicOn && hasMicPermission === true, isCameraOn && hasCameraPermission === true);
  };

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || '?';
  };

  return (
    <div className="flex h-full items-center justify-center bg-background p-4 md:p-8">
      <div className="w-full max-w-3xl">
        <div className="grid gap-8 md:grid-cols-[1.4fr,1fr] items-center">
          {/* Video Preview */}
          <div className="space-y-4">
            <div className="relative aspect-video bg-zinc-900 rounded-2xl overflow-hidden">
              {isLoading ? (
                <div className="flex items-center justify-center h-full">
                  <Loader2 className="size-8 animate-spin text-zinc-600" />
                </div>
              ) : hasCameraPermission && isCameraOn ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
              ) : (
                <div className="flex flex-col items-center justify-center h-full">
                  <div className="size-20 rounded-full bg-zinc-800 flex items-center justify-center">
                    <span className="text-2xl font-medium text-zinc-400">
                      {getInitials(displayName)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Controls */}
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={toggleMic}
                className={cn(
                  "flex items-center justify-center size-12 rounded-full transition-all duration-150 cursor-pointer",
                  isMicOn && hasMicPermission
                    ? "bg-secondary hover:bg-secondary/80"
                    : "bg-destructive hover:bg-destructive/90"
                )}
                style={{
                  boxShadow: isMicOn && hasMicPermission && audioLevel > 10
                    ? `0 0 0 ${Math.min(audioLevel / 25, 3)}px rgba(34, 197, 94, 0.4)`
                    : 'none'
                }}
              >
                {isMicOn && hasMicPermission ? (
                  <Mic className="size-5" />
                ) : (
                  <MicOff className="size-5 text-white" />
                )}
              </button>

              <button
                onClick={toggleCamera}
                className={cn(
                  "flex items-center justify-center size-12 rounded-full transition-all duration-150 cursor-pointer",
                  isCameraOn && hasCameraPermission
                    ? "bg-secondary hover:bg-secondary/80"
                    : "bg-destructive hover:bg-destructive/90"
                )}
              >
                {isCameraOn && hasCameraPermission ? (
                  <Video className="size-5" />
                ) : (
                  <VideoOff className="size-5 text-white" />
                )}
              </button>
            </div>
          </div>

          {/* Join Panel */}
          <div className="space-y-6">
            <div>
              <h1 className="text-xl font-semibold">Ready to join?</h1>
              <p className="text-sm text-muted-foreground mt-1">
                {displayName || 'Guest'}
              </p>
            </div>

            {/* Status */}
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2 text-muted-foreground">
                {hasMicPermission && isMicOn ? (
                  <Mic className="size-4 text-green-500" />
                ) : (
                  <MicOff className="size-4" />
                )}
                <span>{!hasMicPermission ? micError : isMicOn ? 'Microphone on' : 'Microphone off'}</span>
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                {hasCameraPermission && isCameraOn ? (
                  <Video className="size-4 text-green-500" />
                ) : (
                  <VideoOff className="size-4" />
                )}
                <span>{!hasCameraPermission ? cameraError : isCameraOn ? 'Camera on' : 'Camera off'}</span>
              </div>
            </div>

            <Button
              onClick={handleJoin}
              disabled={isConnecting}
              className="w-full"
            >
              {isConnecting ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Joining...
                </>
              ) : (
                'Join call'
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LiveCall() {
  const { callId: rawCallId } = useParams<{ callId: string }>();
  const [searchParams] = useSearchParams();
  const callId = rawCallId ? decodeURIComponent(rawCallId).replace(/\s+/g, '-') : undefined;
  const { profile, isAuthenticated, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  // Get state and actions from CallContext
  const {
    room,
    participants,
    hasJoined,
    isConnecting,
    isRecording,
    isOrganizer,
    isMinimized,
    error: callError,
    joinCall,
    leaveCall,
    minimizeCall,
    toggleRecording,
  } = useCall();

  const [isChatOpen, setIsChatOpen] = useState(false);

  // Recording bot handling
  const isRecordingBot = searchParams.get('recordingBot') === 'true';
  const recordingBotBypassEnabled = import.meta.env.VITE_DISABLE_LIVE_CALL_AUTH === 'true';
  const allowBypass = isRecordingBot && recordingBotBypassEnabled;

  // -- Effects --

  // Auth redirect
  useEffect(() => {
    if (!allowBypass && !authLoading && !isAuthenticated) {
      const returnTo = encodeURIComponent(`/live-call/${callId}`);
      navigate(`/login?returnTo=${returnTo}`, { replace: true });
    }
  }, [isAuthenticated, authLoading, callId, navigate, allowBypass]);

  // Auto-join for recording bot
  useEffect(() => {
    if (allowBypass && !hasJoined && callId) {
      joinCall(callId, 'Recording Bot');
    }
  }, [allowBypass, hasJoined, callId, joinCall]);


  // Show recording status changes
  useEffect(() => {
    if (!room) return;
    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));
        if (message.type === 'recording' && message.status) {
          if (message.status === 'started') toast.info('Recording started');
          else toast.info('Recording stopped');
        }
      } catch (err) { console.error(err); }
    };
    room.on('dataReceived', handleDataReceived);
    return () => { room.off('dataReceived', handleDataReceived); };
  }, [room]);

  // -- Handlers --

  const handleJoin = async (micEnabled: boolean, camEnabled: boolean) => {
    if (!callId) return;
    try {
      await joinCall(callId, profile?.name || 'Guest');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to join call');
    }
  };

  const handleToggleRecording = async () => {
    try {
      await toggleRecording();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to control recording');
    }
  };

  const handleShare = async () => {
    if (!callId) return;
    try {
      const response = await fetch(`/api/v1/calls/${callId}/sharelinks`, {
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
    await leaveCall();
    navigate('/');
  };

  const handleMinimize = () => {
    minimizeCall();
    navigate('/');
  };

  // -- Renders --

  // If in a call (hasJoined) but this page is minimized, don't show full UI
  if (hasJoined && isMinimized) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background p-4">
        <div className="text-center space-y-4">
          <Video className="mx-auto size-12 text-primary" />
          <h2 className="text-xl font-bold">Call in Progress</h2>
          <p className="text-muted-foreground">Your call is running in the mini player.</p>
        </div>
      </div>
    );
  }

  if (authLoading) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (isConnecting) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Connecting to call...</p>
      </div>
    );
  }

  if (callError) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background p-4">
        <div className="text-center space-y-4">
          <Video className="mx-auto size-12 text-destructive" />
          <h2 className="text-xl font-bold text-destructive">Connection Error</h2>
          <p className="text-muted-foreground">{callError}</p>
          <Button onClick={() => navigate('/')}>Go Home</Button>
        </div>
      </div>
    );
  }

  if (!hasJoined) {
    return (
      <PreJoinLobby
        displayName={profile?.name || ''}
        onJoin={handleJoin}
        isConnecting={isConnecting}
      />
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

        {/* Controls Overlay - Hidden for recording bot */}
        {!isRecordingBot && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-fit px-4">
            <CustomControlBar
              room={room}
              onLeave={handleLeave}
              onMinimize={handleMinimize}
              onToggleChat={() => setIsChatOpen(!isChatOpen)}
              isChatOpen={isChatOpen}
              onShare={handleShare}
              isRecording={isRecording}
              onToggleRecording={handleToggleRecording}
              isRecordingLoading={false}
              isOrganizer={isOrganizer}
            />
          </div>
        )}
      </div>
    </LiveCallLayout>
  );
}
