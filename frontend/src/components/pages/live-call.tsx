import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useCall } from '@/context/CallContext';
import { apiRequest } from '@/lib/api';
import { Loader2, Video, VideoOff, Mic, MicOff, CalendarDays, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { RoomEvent, RemoteParticipant } from 'livekit-client';
import { showChatMessageBanner } from '@/lib/chat-notifications';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSidebar } from '@/components/ui/sidebar';
import { activityTracker } from '@/lib/activity-tracker';
import type { ChatTaskSource, TasksPageLocationState } from '@/types/tasks';
import { CreateTaskFromChatDialog } from '@/components/tasks/create-task-from-chat-dialog';

import { LiveCallLayout } from '@/components/livekit/live-call-layout';
import { CustomVideoConference } from '@/components/livekit/custom-video-conference';
import { CustomControlBar } from '@/components/livekit/custom-control-bar';
import { DeviceSettings } from '@/components/partials/device-settings';
import { playSound } from '@/lib/sounds';

// Minimal call metadata used for pre-join state
type CallMetadata = {
  id: string;
  title: string;
  description?: string;
  projectSlug?: string;
  meetingCode?: string;
  status: string;
  startedAt?: string;
  scheduledStartTime?: string;
  scheduledEndTime?: string;
};

function truncateTaskText(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 3)}...`;
}

// Helper component to handle sidebar collapse on join
function SidebarHandler({ hasJoined, isMinimized }: { hasJoined: boolean; isMinimized: boolean }) {
  const { setOpen } = useSidebar();
  const sidebarCollapsedRef = useRef(false);

  useEffect(() => {
    if (hasJoined && !isMinimized && !sidebarCollapsedRef.current) {
      setOpen(false);
      sidebarCollapsedRef.current = true;
    }
  }, [hasJoined, isMinimized, setOpen]);

  return null;
}

// Pre-join lobby component with camera/mic preview
function PreJoinLobby({
  displayName,
  onJoin,
  isConnecting,
  callInfo,
  canJoin,
  startsAt,
}: {
  displayName: string;
  onJoin: (micEnabled: boolean, camEnabled: boolean) => void;
  isConnecting: boolean;
  callInfo?: CallMetadata | null;
  canJoin: boolean;
  startsAt?: Date | null;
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
  const [videoStreamReady, setVideoStreamReady] = useState(false);

  // Request camera permission
  const startCamera = useCallback(async (showToast = false) => {
    // Stop any existing stream first
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach(track => track.stop());
      videoStreamRef.current = null;
    }

    try {
      // Check permission state first
      try {
        const permissionStatus = await navigator.permissions.query({ name: 'camera' as PermissionName });

        if (permissionStatus.state === 'denied') {
          setHasCameraPermission(false);
          setIsCameraOn(false);
          setCameraError('Camera access required');
          if (showToast) {
            toast.error('Camera permission denied. Please enable camera access in your browser settings and refresh the page.');
          }
          return;
        }
      } catch (permQueryErr) {
        // Permission query not supported, continue with getUserMedia
      }

      const selectedVideoDeviceId = localStorage.getItem('selectedVideoInputId');
      const videoConstraints: MediaTrackConstraints | boolean = selectedVideoDeviceId
        ? {
            deviceId: { exact: selectedVideoDeviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 }
          }
        : {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 }
          };
      
      const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
      
      videoStreamRef.current = stream;
      setHasCameraPermission(true);
      setCameraError(null);
      setIsCameraOn(true);
      setVideoStreamReady(prev => !prev);
    } catch (err) {
      console.error('[PreJoinLobby] startCamera - Error occurred:', err);
      setHasCameraPermission(false);
      setIsCameraOn(false);
      
      if (err instanceof Error) {
        const errorName = err.name;
        const errorMessage = err.message.toLowerCase();
        const isPermissionError = 
          errorName === 'NotAllowedError' ||
          errorName === 'PermissionDeniedError' ||
          errorMessage.includes('permission') ||
          errorMessage.includes('not allowed') ||
          errorMessage.includes('denied');
        
        if (isPermissionError) {
          setCameraError('Camera access required');
          if (showToast) {
            toast.error('Camera permission denied. Please enable camera access in your browser settings and refresh the page.');
          }
        } else if (errorName === 'NotFoundError') {
          setCameraError('No camera found');
          if (showToast) {
            toast.error('No camera found. Please connect a camera device.');
          }
        } else {
          setCameraError('Camera unavailable');
          if (showToast) {
            toast.error('Failed to access camera. Please check your device settings.');
          }
          console.error('[PreJoinLobby] Camera access error:', err);
        }
      } else {
        setCameraError('Camera unavailable');
        if (showToast) {
          toast.error('Failed to access camera. Please check your device settings.');
        }
      }
    }
  }, []);

  // Request mic permission
  const startMic = useCallback(async (showToast = false) => {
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
      try {
        const permissionStatus = await navigator.permissions.query({ name: 'microphone' as PermissionName });

        if (permissionStatus.state === 'denied') {
          setHasMicPermission(false);
          setIsMicOn(false);
          setMicError('Microphone access required');
          if (showToast) {
            toast.error('Microphone permission denied. Please enable microphone access in your browser settings and refresh the page.');
          }
          return;
        }
      } catch (permQueryErr) {
        // Permission query not supported, continue with getUserMedia
      }

      const selectedAudioDeviceId = localStorage.getItem('selectedAudioInputId');
      const audioConstraints: MediaTrackConstraints | boolean = selectedAudioDeviceId
        ? {
            deviceId: { exact: selectedAudioDeviceId },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        : {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          };
      
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      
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
      console.error('[PreJoinLobby] startMic - Error occurred:', err);
      setHasMicPermission(false);
      setIsMicOn(false);
      
      if (err instanceof Error) {
        const errorName = err.name;
        const errorMessage = err.message.toLowerCase();
        const isPermissionError = 
          errorName === 'NotAllowedError' ||
          errorName === 'PermissionDeniedError' ||
          errorMessage.includes('permission') ||
          errorMessage.includes('not allowed') ||
          errorMessage.includes('denied');
        
        if (isPermissionError) {
          setMicError('Microphone access required');
          if (showToast) {
            toast.error('Microphone permission denied. Please enable microphone access in your browser settings and refresh the page.');
          }
        } else if (errorName === 'NotFoundError') {
          setMicError('No microphone found');
          if (showToast) {
            toast.error('No microphone found. Please connect a microphone device.');
          }
        } else {
          setMicError('Microphone unavailable');
          if (showToast) {
            toast.error('Failed to access microphone. Please check your device settings.');
          }
          console.error('[PreJoinLobby] Microphone access error:', err);
        }
      } else {
        setMicError('Microphone unavailable');
        if (showToast) {
          toast.error('Failed to access microphone. Please check your device settings.');
        }
      }
    }
  }, []);

  // Cleanup function to stop all media streams
  const cleanupMediaStreams = useCallback(() => {
    console.log('[PreJoinLobby] Cleaning up media streams');
    
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach(track => {
        console.log('[PreJoinLobby] Stopping video track:', track.label);
        track.stop();
      });
      videoStreamRef.current = null;
    }
    
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach(track => {
        console.log('[PreJoinLobby] Stopping audio track:', track.label);
        track.stop();
      });
      audioStreamRef.current = null;
    }
    
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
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
      cleanupMediaStreams();
    };
  }, [startCamera, startMic, cleanupMediaStreams]);

  // Attach video stream to video element when both are ready
  useEffect(() => {
    const videoElement = videoRef.current;
    const stream = videoStreamRef.current;
    
    if (videoElement && stream && hasCameraPermission && isCameraOn) {
      if (videoElement.srcObject !== stream) {
        videoElement.srcObject = stream;
        videoElement.play().catch(() => {
          // Video play failed
        });
      }
    } else if (videoElement && !isCameraOn) {
      videoElement.srcObject = null;
    }
  }, [hasCameraPermission, isCameraOn, videoStreamReady]);  

  // Toggle camera
  const toggleCamera = useCallback(async () => {
    if (isCameraOn && videoStreamRef.current) {
      // Turn off - just disable the track
      const videoTrack = videoStreamRef.current.getVideoTracks()[0];
      if (videoTrack) videoTrack.enabled = false;
      setIsCameraOn(false);
    } else {
      // Turn on - request fresh stream (user-initiated, show toast on error)
      await startCamera(true);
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
      // Turn on - request fresh stream (user-initiated, show toast on error)
      await startMic(true);
    }
  }, [isMicOn, startMic]);

  const handleJoin = () => {
    // Clean up preview streams before joining
    cleanupMediaStreams();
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

  const waitingLayout = (
    <div className="space-y-6">
      {callInfo && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 flex items-start gap-2">
          <Clock className="h-4 w-4 mt-0.5" />
          <div>
            <div className="font-medium">This meeting hasn't started yet.</div>
            {startsAt && (
              <div className="text-xs text-amber-900/80">
                Starts at {startsAt.toLocaleString()}
              </div>
            )}
          </div>
        </div>
      )}

      {callInfo?.title && (
        <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <div className="flex items-center gap-2 font-medium">
            <CalendarDays className="h-4 w-4 text-muted-foreground" />
            <span>{callInfo.title}</span>
          </div>
          {callInfo.description && (
            <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{callInfo.description}</p>
          )}
        </div>
      )}

      <Button
        onClick={handleJoin}
        disabled
        className="w-full"
      >
        Waiting for meeting to start
      </Button>
    </div>
  )

  const readyLayout = (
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

          <DeviceSettings room={null} />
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

        {callInfo?.title && (
          <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <CalendarDays className="h-4 w-4 text-muted-foreground" />
              <span>{callInfo.title}</span>
            </div>
            {callInfo.description && (
              <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{callInfo.description}</p>
            )}
          </div>
        )}

        <Button
          onClick={handleJoin}
          disabled={isConnecting || !canJoin}
          className="w-full"
        >
          {isConnecting ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              Joining...
            </>
          ) : (
            canJoin ? 'Join call' : 'Waiting for meeting to start'
          )}
        </Button>
      </div>
    </div>
  )

  return (
    <div className="flex h-full items-center justify-center bg-background p-4 md:p-8">
      <div className="w-full max-w-3xl">
        {canJoin ? readyLayout : waitingLayout}
      </div>
    </div>
  );
}

import LiveCallBot from './live-call-bot';

export default function LiveCall() {
  const [searchParams] = useSearchParams();
  const isRecordingBot = searchParams.get('recordingBot') === 'true';

  // Route to bot component if recording bot
  if (isRecordingBot) {
    return <LiveCallBot />;
  }

  // Otherwise, continue with user component (existing code below)
  const { meetingCode: rawMeetingCode } = useParams<{ meetingCode: string }>();
  const meetingCode = rawMeetingCode ? decodeURIComponent(rawMeetingCode).replace(/\s+/g, '-') : undefined;
  const { profile, isAuthenticated, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  // Get state and actions from CallContext
  const {
    room,
    participants,
    hasJoined,
    isConnecting,
    isRecording,
    isRecordingStarting,
    isOrganizer,
    projectRole,
    canRecord,
    isMinimized,
    error: callError,
    callIdUuid,
    joinCall,
    leaveCall,
    minimizeCall,
    toggleRecording,
  } = useCall();

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [isCreateChatTaskOpen, setIsCreateChatTaskOpen] = useState(false);
  const [createChatTaskSource, setCreateChatTaskSource] = useState<ChatTaskSource | null>(null);
  const [createChatTaskTitle, setCreateChatTaskTitle] = useState("");
  const [createChatTaskDescription, setCreateChatTaskDescription] = useState("");
  const seenMessageIds = useRef<Set<string>>(new Set());
  
  // Caption configuration
  const [captionStackSize, setCaptionStackSize] = useState(3);
  const captionDisplayStartRef = useRef<Map<string, number>>(new Map());
  
  // Caption type with age and opacity
  type LiveCaption = {
    text: string;
    speakerName: string;
    timestamp: number;
    speakerId?: string;
    age?: number;
    opacity?: number;
  };
  
  const [liveCaptions, setLiveCaptions] = useState<LiveCaption[]>([]);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);

  const captionTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastCaptionUpdateRef = useRef<number>(0);
  const captionsInitializedRef = useRef<boolean>(false);
  
  // Detect screen size for responsive stack size
  useEffect(() => {
    const updateStackSize = () => {
      const isMobile = window.innerWidth < 768;
      setCaptionStackSize(isMobile ? 2 : 3);
    };
    
    updateStackSize();
    window.addEventListener('resize', updateStackSize);
    return () => window.removeEventListener('resize', updateStackSize);
  }, []);

  // Inactivity State
  const [showInactivityWarning, setShowInactivityWarning] = useState(false);
  const [showEndCallDialog, setShowEndCallDialog] = useState(false);
  const inactivityTimerRef = useRef<NodeJS.Timeout>(null);

  // -- Effects --

  useEffect(() => {
    if (!isAuthenticated && !authLoading && meetingCode) {
      const returnTo = encodeURIComponent(`/live-call/${meetingCode}`);
      navigate(`/signup?invite=${meetingCode}&guest=true&returnTo=${returnTo}`, { replace: true });
    }
  }, [isAuthenticated, authLoading, meetingCode, navigate]);

  useEffect(() => {
    if (hasJoined && meetingCode) {
      const storedMeetingCode = localStorage.getItem('onboarding_meeting_code');
      if (storedMeetingCode && (storedMeetingCode === meetingCode || storedMeetingCode === rawMeetingCode)) {
        localStorage.removeItem('onboarding_meeting_code');
      }
    }
  }, [hasJoined, meetingCode, rawMeetingCode]);


  // Show recording status changes
  useEffect(() => {
    if (!room) return;
    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));
        if (message.type === 'recording' && message.status) {
          if (message.status === 'starting') {
            toast.info('Recording is starting...');
          } else if (message.status === 'started') {
            toast.success('Recording started');
            playSound('alert');
          } else if (message.status === 'stopped') {
            toast.info('Recording stopped');
            playSound('alert');
          } else if (message.status === 'failed') {
            toast.error('Recording failed');
            playSound('alert');
          }
        }
      } catch (err) { 
        console.error(err);
      }
    };
    room.on('dataReceived', handleDataReceived);
    return () => { room.off('dataReceived', handleDataReceived); };
  }, [room]);

  // Handle Organizer Transfer Notification
  useEffect(() => {
    if (!room) return;
    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));

        if (message.type === 'organizer_transferred') {
          if (message.userId === profile?.id) {
            toast.success("You are now the meeting organizer");
          }
        }
      } catch (err) { 
        console.error(err);
      }
    };
    room.on('dataReceived', handleDataReceived);
    return () => { room.off('dataReceived', handleDataReceived); };
  }, [room, profile?.id]);

  // Handle Screen Share Notifications & Sounds
  useEffect(() => {
    if (!room) return;

    const handleTrackPublished = (publication: any, participant: any) => {
      if (publication.source === 'screen_share') {
        const isSelf = participant.identity === room.localParticipant.identity;
        if (!isSelf) {
            toast.info(`${participant.name || 'Someone'} started screen sharing`);
        }
        playSound('share');
      }
    };

    const handleTrackUnpublished = (publication: any, participant: any) => {
      if (publication.source === 'screen_share') {
        const isSelf = participant.identity === room.localParticipant.identity;
        if (!isSelf) {
            toast.info(`${participant.name || 'Someone'} stopped screen sharing`);
        }
        playSound('share');
      }
    };

    room.on(RoomEvent.TrackPublished, handleTrackPublished);
    room.on(RoomEvent.TrackUnpublished, handleTrackUnpublished);

    return () => {
      room.off(RoomEvent.TrackPublished, handleTrackPublished);
      room.off(RoomEvent.TrackUnpublished, handleTrackUnpublished);
    };
  }, [room]);

  // Track unread chat messages
  useEffect(() => {
    if (!room || !hasJoined || !meetingCode) return;

    const handleDataReceived = (payload: Uint8Array, participant?: RemoteParticipant) => {
      try {
        const decoder = new TextDecoder();
        const strData = decoder.decode(payload);
        const json = JSON.parse(strData);

        if (json.type === 'reaction') {
          playSound('pop'); 
        }

        if (json.type === 'hand_update' && json.handRaised) {
          // Play sound for others raising hand (if participant is remote)
          if (participant && participant.identity !== room.localParticipant.identity) {
            playSound('pop');
          }
        }

        // Handle transcript captions - optimized for fast updates with smooth transitions
        if (json.type === 'transcript') {
          const now = Date.now();
          lastCaptionUpdateRef.current = now;
          
          // Calculate opacity based on age
          const calculateOpacity = (age: number): number => {
            if (age < 2000) return 1.0;      // 0-2s: Full opacity
            if (age < 4000) return 0.7;      // 2-4s: 70% opacity
            if (age < 6000) return 0.4;      // 4-6s: 40% opacity
            return 0;                        // 6s+: Remove
          };
          
          setLiveCaptions((prev: LiveCaption[]) => {
            const newCaption: LiveCaption = {
              text: json.text,
              speakerName: json.speakerName || 'Unknown',
              timestamp: json.startTimeMs || now,
              speakerId: json.speakerId || json.speakerName || 'unknown',
              age: 0,
              opacity: 1.0
            };
            
            // Track display start time for new caption
            const captionKey = `${newCaption.speakerId}-${newCaption.timestamp}`;
            if (!captionDisplayStartRef.current.has(captionKey)) {
              captionDisplayStartRef.current.set(captionKey, now);
            }
            
            const minDisplayDuration = 2000; // Minimum 2 seconds display
            const maxAge = 6000; // Maximum 6 seconds age
            
            // Filter captions: keep if within threshold AND (new OR displayed long enough)
            const validCaptions = prev.filter(caption => {
              const age = now - caption.timestamp;
              if (age > maxAge) return false; // Remove if older than 6 seconds
              
              const captionKey = `${caption.speakerId}-${caption.timestamp}`;
              const displayStart = captionDisplayStartRef.current.get(captionKey) || caption.timestamp;
              const displayAge = now - displayStart;
              
              // Keep if within 5 second threshold AND (displayed for min duration OR still new)
              return age <= 5000 && (displayAge >= minDisplayDuration || age < 2000);
            });
            
            // Calculate age and opacity for all captions
            const captionsWithOpacity = validCaptions.map(caption => {
              const age = now - caption.timestamp;
              return {
                ...caption,
                age: age,
                opacity: calculateOpacity(age)
              };
            }).filter(c => c.opacity > 0);
            
            // Check if same speaker - update their caption, otherwise add new
            const existingIndex = captionsWithOpacity.findIndex(c => c.speakerId === newCaption.speakerId);
            if (existingIndex >= 0) {
              // Update existing speaker's caption
              const updated = [...captionsWithOpacity];
              updated[existingIndex] = {
                ...newCaption,
                age: 0,
                opacity: 1.0
              };
              return updated.sort((a, b) => a.timestamp - b.timestamp);
            } else {
              // New speaker or different speaker - add to list
              const updated = [...captionsWithOpacity, {
                ...newCaption,
                age: 0,
                opacity: 1.0
              }];
              // Keep max configured concurrent speakers (3 desktop, 2 mobile)
              return updated.sort((a, b) => a.timestamp - b.timestamp).slice(-captionStackSize);
            }
          });
          
          // Clear existing timeout and set new one (5 seconds instead of 3.5)
          if (captionTimeoutRef.current) {
            clearTimeout(captionTimeoutRef.current);
          }
          captionTimeoutRef.current = setTimeout(() => {
            const timeSinceLastUpdate = Date.now() - lastCaptionUpdateRef.current;
            if (timeSinceLastUpdate >= 5000) {
              setLiveCaptions([]);
              captionDisplayStartRef.current.clear();
            }
          }, 5000);
          
          return;
        }

        if (json.type === 'chat') {
          // Skip bot messages
          if (json.isBot) return;

          // Skip if already seen
          const messageId = json.id || Math.random().toString();
          if (seenMessageIds.current.has(messageId)) return;
          seenMessageIds.current.add(messageId);

          // Skip if message is from current user
          const isFromCurrentUser = 
            participant?.identity === profile?.id || 
            room.localParticipant.identity === participant?.identity ||
            json.senderIdentity === profile?.id;

          // Only count if chat is closed and message is from another user
          if (!isChatOpen && !isFromCurrentUser) {
            setUnreadChatCount(prev => prev + 1);
            playSound('message');
            
            // Show chat message banner notification
            showChatMessageBanner({
              senderName: participant?.name || 'Someone',
              messageText: json.text,
              avatarUrl: json.avatarUrl,
              onOpenChat: () => setIsChatOpen(true),
            });
          }
        }
        } catch (error) {
        console.error('Failed to parse chat message for unread tracking:', error);
      }
    };

    room.on(RoomEvent.DataReceived, handleDataReceived);
    return () => {
      room.off(RoomEvent.DataReceived, handleDataReceived);
    };
  }, [room, hasJoined, meetingCode, isChatOpen, profile?.id]);

  // Clear unread count when chat opens
  useEffect(() => {
    if (isChatOpen) {
      setUnreadChatCount(0);
      seenMessageIds.current.clear();
    }
  }, [isChatOpen]);

  // Log initial caption state when joining call
  useEffect(() => {
    if (hasJoined && callIdUuid && !captionsInitializedRef.current) {
      captionsInitializedRef.current = true;
      // Log initial caption enabled state
      activityTracker.logActivity(callIdUuid, {
        activityType: 'caption_toggle',
        action: 'enable',
      }).catch(err => {
        console.error('[LiveCall] Failed to log initial caption state:', err);
      });
    } else if (!hasJoined) {
      captionsInitializedRef.current = false;
    }
  }, [hasJoined, callIdUuid]);

  // Reset unread count when leaving call
  useEffect(() => {
    if (!hasJoined) {
      setUnreadChatCount(0);
      seenMessageIds.current.clear();
      setLiveCaptions([]);
      captionDisplayStartRef.current.clear();
      if (captionTimeoutRef.current) {
        clearTimeout(captionTimeoutRef.current);
        captionTimeoutRef.current = null;
      }
    }
  }, [hasJoined]);

  // Cleanup caption timeout on unmount
  useEffect(() => {
    return () => {
      if (captionTimeoutRef.current) {
        clearTimeout(captionTimeoutRef.current);
      }
      captionDisplayStartRef.current.clear();
    };
  }, []);


  // Inactivity Timer
  useEffect(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }

    // Only start timer if joined, active room, and exactly 1 participant (self)
    if (room && room.state === 'connected' && participants.length === 1) {
      inactivityTimerRef.current = setTimeout(() => {
        setShowInactivityWarning(true);
      }, 10 * 60 * 1000); // 10 minutes
    }

    return () => {
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
      }
    };
  }, [room, room?.state, participants.length]);

  // -- Handlers --

  const handleJoin = async (micEnabled: boolean, camEnabled: boolean) => {
    if (!meetingCode) return;
    
    if (isConnecting || hasJoined) {
      return;
    }
    
    try {
      const name = profile?.name || 'Participant';
      
      const success = await joinCall(meetingCode, name, { audio: micEnabled, video: camEnabled });
      
      if (!success) {
        // joinCall failed - error is already set in CallContext and shown via callError
        // Don't reset guest state - allow user to retry
        return;
      }
    } catch (err) {
      // This should rarely happen since joinCall returns boolean, but handle it just in case
      console.error('Unexpected error joining call:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to join call');
      // Don't reset guest state on error - allow retry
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
    if (!meetingCode) return;
    try {
      const response = await fetch(`/api/v1/calls/${meetingCode}/sharelinks`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to create share link');
      const shareLink = await response.json();
      const shareUrl = `${window.location.origin}/shared/call/${shareLink.id}`;
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Share link copied!');
    } catch {
      toast.error('Failed to share');
    }
  };

  const [callInfo, setCallInfo] = useState<CallMetadata | null>(null);
  const [callInfoLoading, setCallInfoLoading] = useState(false);
  const [callInfoError, setCallInfoError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const fetchCall = async () => {
      if (!meetingCode) return;
      setCallInfoLoading(true);
      setCallInfoError(null);
      try {
        const res = await fetch(`/api/v1/calls/${encodeURIComponent(meetingCode)}`, {
          credentials: 'include',
        });
        if (!res.ok) {
          const text = await res.text();
          const message = text || `Unable to load call (${res.status})`;
          if (res.status === 404) {
            setCallInfoError('Call not found');
          } else {
            setCallInfoError(message);
          }
          return;
        }
        const data = await res.json();
        if (active) setCallInfo(data as CallMetadata);
      } catch {
        if (active) setCallInfoError('Failed to load call');
      } finally {
        if (active) setCallInfoLoading(false);
      }
    };

    fetchCall();
    return () => {
      active = false;
    };
  }, [meetingCode]);

  // Poll for meeting start when waiting for a scheduled meeting
  useEffect(() => {
    if (!meetingCode || !callInfo || hasJoined) return;
    
    const scheduledStart = callInfo.scheduledStartTime ? new Date(callInfo.scheduledStartTime) : null;
    const canJoin = callInfo.status === 'active' || (scheduledStart ? scheduledStart <= new Date() : true);
    
    // Only poll if the meeting hasn't started yet
    if (canJoin) return;
    
    let active = true;
    const pollInterval = setInterval(async () => {
      if (!active) return;
      
      try {
        const res = await fetch(`/api/v1/calls/${encodeURIComponent(meetingCode)}`, {
          credentials: 'include',
        });
        if (res.ok) {
          const data = await res.json() as CallMetadata;
          if (active) {
            setCallInfo(data);
            
            // Check if meeting can now be joined
            const newScheduledStart = data.scheduledStartTime ? new Date(data.scheduledStartTime) : null;
            const newCanJoin = data.status === 'active' || (newScheduledStart ? newScheduledStart <= new Date() : true);
            
            if (newCanJoin) {
              // Meeting has started, stop polling
              clearInterval(pollInterval);
            }
          }
        }
      } catch (err) {
        console.error('Failed to poll call status:', err);
      }
    }, 5000); // Poll every 5 seconds
    
    return () => {
      active = false;
      clearInterval(pollInterval);
    };
  }, [meetingCode, callInfo, hasJoined]);

  const scheduledStart = callInfo?.scheduledStartTime ? new Date(callInfo.scheduledStartTime) : null;
  const canJoin = !callInfo || callInfo.status === 'active' || (scheduledStart ? scheduledStart <= new Date() : true);

  const handleLeave = async () => {
    setShowInactivityWarning(false);
    setShowEndCallDialog(false);
    await leaveCall();
    setTimeout(() => {
      if (window.location.pathname.startsWith('/live-call/')) {
        navigate('/');
      }
    }, 100);
  };

  const handleEndMeeting = async () => {
    if (!meetingCode) return;
    
    try {
      await apiRequest(`/calls/${meetingCode}/end`, { method: 'POST' });
    } catch (err) {
      // Backend deletes LiveKit room immediately, closing connection before response
      // This causes ERR_CONNECTION_CLOSED which is expected behavior
      const errorMessage = err instanceof Error ? err.message : String(err);
      const isConnectionClosed = 
        errorMessage.includes('Failed to fetch') ||
        errorMessage.includes('ERR_CONNECTION_CLOSED') ||
        errorMessage.includes('Connection closed') ||
        errorMessage.includes('network error');
      
      if (isConnectionClosed) {
        // Connection closed while ending meeting (expected)
      } else {
        console.error('Failed to end meeting:', err);
        toast.error('Failed to end meeting for everyone, leaving locally');
      }
    } finally {
      handleLeave();
    }
  };

  const handleMinimize = () => {
    minimizeCall();
    navigate('/');
  };

  const canCreateTaskFromMeeting =
    !!meetingCode &&
    !!callInfo?.title &&
    !!projectRole &&
    projectRole.toLowerCase() !== "guest";
  const canCreateTaskFromChat =
    !!projectRole && projectRole.toLowerCase() !== "guest";

  const handleCreateTaskFromMeeting = () => {
    if (!meetingCode || !callInfo?.title) return;
    const state: TasksPageLocationState = {
      createFromMeeting: {
        type: "meeting",
        meetingCode,
        meetingTitle: callInfo.title,
        meetingTimestamp: callInfo.startedAt || callInfo.scheduledStartTime || null,
        projectSlug: callInfo.projectSlug,
      },
    };
    minimizeCall();
    navigate('/tasks', { state });
  };

  const openChatTaskDialog = (source: ChatTaskSource, title: string, description: string) => {
    setCreateChatTaskSource(source);
    setCreateChatTaskTitle(title);
    setCreateChatTaskDescription(description);
    setIsCreateChatTaskOpen(true);
  };

  const handleCreateTaskFromChatThread = () => {
    if (!meetingCode) return;
    const contextTitle = callInfo?.title || `Meeting ${meetingCode}`;
    const source: ChatTaskSource = {
      type: "chat",
      chatArea: "call_chat",
      scope: "thread",
      contextId: meetingCode,
      contextTitle,
      preview: "Task created from call chat thread",
      capturedAt: new Date().toISOString(),
    };
    const title = truncateTaskText(`Follow up: ${contextTitle}`, 96);
    const description = `Chat thread context: ${contextTitle}\n\n> Capture follow-ups from this live call chat thread.`;
    openChatTaskDialog(source, title, description);
  };

  const handleCreateTaskFromChatMessage = (message: {
    id: string;
    text: string;
    senderName: string;
    createdAt: string;
    commentType?: string;
  }) => {
    if (!meetingCode) return;
    const contextTitle = callInfo?.title || `Meeting ${meetingCode}`;
    const cleanedText = message.text.trim();
    const messagePreview = truncateTaskText(cleanedText, 220);
    const source: ChatTaskSource = {
      type: "chat",
      chatArea: "call_chat",
      scope: "message",
      contextId: meetingCode,
      contextTitle,
      itemId: message.id,
      preview: messagePreview,
      capturedAt: message.createdAt || new Date().toISOString(),
    };
    const title = truncateTaskText(cleanedText || `Follow up from ${message.senderName}`, 96);
    const description = `From ${contextTitle}\n\n> ${message.senderName}: ${cleanedText || "(no content)"}`;
    openChatTaskDialog(source, title, description);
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

  if (authLoading || callInfoLoading) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (callInfoError === 'Call not found') {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background p-4">
        <div className="text-center space-y-4 max-w-md">
          <Video className="mx-auto size-12 text-destructive" />
          <h2 className="text-xl font-bold text-destructive">Call not found</h2>
          <p className="text-muted-foreground">Check the meeting code or link. This meeting may have been deleted.</p>
          <div className="flex gap-2 justify-center">
            <Button onClick={() => navigate('/')}>Go Home</Button>
          </div>
        </div>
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
          <p className="text-muted-foreground max-w-md mx-auto break-words">{callError}</p>
          <div className="flex gap-2 justify-center">
            <Button 
              onClick={() => {
                // Clear error and allow retry - don't reset guest state
                // Reload to reset error state
                window.location.reload();
              }} 
              variant="outline"
            >
              Retry
            </Button>
            <Button onClick={() => navigate('/')}>Go Home</Button>
          </div>
        </div>
      </div>
    );
  }

  // Show PreJoinLobby for authenticated users
  if (!hasJoined && !callError) {
    return (
      <PreJoinLobby
        displayName={profile?.name || ''}
        onJoin={handleJoin}
        isConnecting={isConnecting}
        callInfo={callInfo}
        canJoin={canJoin}
        startsAt={scheduledStart}
      />
    );
  }


  // Authenticated Layout (full UI with sidebar)
  return (
    <LiveCallLayout
      room={room}
      chatOpen={isChatOpen}
      onToggleChat={() => setIsChatOpen(!isChatOpen)}
      meetingCode={meetingCode}
      isRecording={isRecording}
      isRecordingStarting={isRecordingStarting}
      onCreateTaskFromChatThread={handleCreateTaskFromChatThread}
      onCreateTaskFromChatMessage={handleCreateTaskFromChatMessage}
      canCreateTaskFromChat={canCreateTaskFromChat}
      createTaskFromChatDisabledHint="Members only"
    >
      <div className="w-full h-full flex flex-col bg-background">
        <div className={cn(
          "flex-1 w-full min-h-0 relative",
          "overflow-hidden"
        )}>
          <CustomVideoConference participants={participants} room={room} />
          
          {/* Live Captions Overlay - Smooth transitions with fade + slide, content-based width */}
          {captionsEnabled && liveCaptions.length > 0 && (
            <div className="absolute bottom-20 left-0 right-0 z-30 pointer-events-none flex justify-center">
              <div className="flex flex-col gap-1 items-center">
                {liveCaptions.map((caption, index) => {
                  const isNewest = index === liveCaptions.length - 1;
                  const opacity = caption.opacity ?? 1.0;
                  
                  return (
                    <div
                      key={`${caption.speakerId}-${caption.timestamp}-${index}`}
                      className={cn(
                        "bg-black/40 backdrop-blur-xl text-white rounded-md px-3 py-1.5",
                        "text-xs font-medium leading-tight",
                        "shadow-2xl border border-white/10",
                        "transition-all duration-300 ease-out",
                        "inline-flex items-center gap-1.5",
                        "max-w-[90vw]",
                        isNewest && "animate-in fade-in slide-in-from-bottom-2"
                      )}
                      style={{
                        opacity,
                        transform: `translateY(${index * -4}px)`,
                        textShadow: '0 1px 3px rgba(0, 0, 0, 0.8), 0 0 8px rgba(0, 0, 0, 0.4)',
                        letterSpacing: '0.01em',
                        backdropFilter: 'blur(12px) saturate(180%)',
                        transition: 'opacity 0.3s ease-in-out, transform 0.3s ease-out',
                      }}
                    >
                      {/* Speaker name badge - compact */}
                      <div className="text-[10px] text-white/60 font-semibold whitespace-nowrap flex-shrink-0">
                        {caption.speakerName}:
                      </div>
                      {/* Caption text - compact with small height, wraps naturally */}
                      <div className="text-white text-xs leading-tight">
                        {caption.text}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Auto-collapse sidebar on join (only for authenticated users who have sidebar) */}
        {isAuthenticated && (
          <SidebarHandler hasJoined={hasJoined} isMinimized={isMinimized} />
        )}

        {/* Controls Bar - Static Footer */}
        <div className={cn(
            "w-full flex justify-center bg-background z-40 shrink-0",
            "py-4 px-4",
            "pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
        )}>
            <CustomControlBar
              room={room}
              onLeave={() => setShowEndCallDialog(true)}
              onMinimize={handleMinimize}
              onToggleChat={() => setIsChatOpen(!isChatOpen)}
              isChatOpen={isChatOpen}
              unreadChatCount={unreadChatCount}
              onShare={handleShare}
              isRecording={isRecording}
              isRecordingStarting={isRecordingStarting}
              onToggleRecording={handleToggleRecording}
              isRecordingLoading={false}
              isOrganizer={isOrganizer}
              canRecord={canRecord}
              onDisconnect={handleLeave}
              captionsEnabled={captionsEnabled}
              onCreateTaskFromMeeting={handleCreateTaskFromMeeting}
              canCreateTaskFromMeeting={canCreateTaskFromMeeting}
              createTaskFromMeetingDisabledHint="Members only"
              onToggleCaptions={() => {
                const newState = !captionsEnabled;
                setCaptionsEnabled(newState);
                
                // Log caption toggle activity
                if (callIdUuid) {
                  activityTracker.logActivity(callIdUuid, {
                    activityType: 'caption_toggle',
                    action: newState ? 'enable' : 'disable',
                  }).catch(err => {
                    console.error('[LiveCall] Failed to log caption toggle:', err);
                  });
                }
              }}
            />
          </div>

        <CreateTaskFromChatDialog
          open={isCreateChatTaskOpen}
          onOpenChange={(open) => {
            setIsCreateChatTaskOpen(open);
            if (!open) {
              setCreateChatTaskSource(null);
            }
          }}
          source={createChatTaskSource}
          initialTitle={createChatTaskTitle}
          initialDescription={createChatTaskDescription}
          initialProjectSlug={callInfo?.projectSlug}
          knownProjectRole={projectRole}
          knownRoleProjectSlug={callInfo?.projectSlug || null}
          membersOnlyHint="Members only"
        />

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

        <Dialog open={showEndCallDialog} onOpenChange={setShowEndCallDialog}>
          <DialogContent mobileAsSheet={true} className="sm:max-w-lg border-border bg-background/95 backdrop-blur-xl">
            <DialogHeader>
              <DialogTitle>{isOrganizer ? "End the call or just leave?" : "Leave the call?"}</DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {isOrganizer
                  ? "You can just leave the call if you don't want to end it for everyone else."
                  : "Are you sure you want to leave the meeting?"}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="flex flex-col gap-3 sm:flex-row sm:justify-end pt-2">
              {isOrganizer ? (
                <>
                  <Button 
                    variant="destructive" 
                    onClick={handleEndMeeting} 
                    className="w-full sm:w-auto order-1 h-12 sm:h-9 text-base sm:text-sm font-semibold rounded-xl sm:rounded-md shadow-sm active:scale-[0.98] transition-transform touch-manipulation"
                  >
                    End call for everyone
                  </Button>
                  <Button 
                    variant="outline" 
                    onClick={handleLeave} 
                    className="w-full sm:w-auto order-2 h-12 sm:h-9 text-base sm:text-sm font-medium rounded-xl sm:rounded-md active:scale-[0.98] transition-transform touch-manipulation border-2 bg-background hover:bg-accent"
                  >
                    Just leave the call
                  </Button>
                  <Button 
                    variant="ghost" 
                    onClick={() => setShowEndCallDialog(false)} 
                    className="w-full sm:w-auto order-3 h-12 sm:h-9 text-base sm:text-sm rounded-xl sm:rounded-md active:scale-[0.98] transition-transform touch-manipulation text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button 
                    variant="destructive" 
                    onClick={handleLeave} 
                    className="w-full sm:w-auto order-1 h-12 sm:h-9 text-base sm:text-sm font-semibold rounded-xl sm:rounded-md shadow-sm active:scale-[0.98] transition-transform touch-manipulation"
                  >
                    Leave Call
                  </Button>
                  <Button 
                    variant="ghost" 
                    onClick={() => setShowEndCallDialog(false)} 
                    className="w-full sm:w-auto order-2 h-12 sm:h-9 text-base sm:text-sm rounded-xl sm:rounded-md active:scale-[0.98] transition-transform touch-manipulation text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </LiveCallLayout>
  );
}
