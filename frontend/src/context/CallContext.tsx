import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Room, RoomEvent, Participant, Track } from 'livekit-client';
import { apiRequest, apiUrl } from '@/lib/api';
import { useAuth } from './AuthContext';
import { SessionConflictDialog } from '@/components/partials/session-conflict-dialog';
import { toast } from 'sonner';
import { extractErrorMessage } from '@/lib/error-handler';
import { playSound } from '@/lib/sounds';


interface JoinCallResponse {
  token: string;
  serverUrl: string;
  roomName: string;
  meetingCode: string;
  callIdUuid?: string;
  autoJoinedProject?: boolean;
  projectSlug?: string;
  projectName?: string;
  projectRole?: string;
}

interface CallMetadata {
  id: string;
  meetingCode: string;
  createdBy: string;
  isRecordingActive?: boolean;
  activeRecordingEgressId?: string;
}

interface RecordingStatusResponse {
  egressId: string;
  status: string;
  roomName?: string;
  startedAt?: number;
  endedAt?: number;
  error?: string;
}

interface CallState {
  meetingCode: string | null;
  callIdUuid: string | null;
  displayName: string;
  room: Room | null;
  participants: Participant[];
  isMinimized: boolean;
  hasJoined: boolean;
  isConnecting: boolean;
  isRecording: boolean;
  isRecordingStarting: boolean;
  egressId: string | null;
  isOrganizer: boolean;
  projectRole: string | null;
  canRecord: boolean;
  error: string | null;
  isMuted: boolean;
  isVideoOff: boolean;
  callStartTime: number | null;
}

interface ConflictState {
  meetingCode: string;
  name: string;
  mediaOptions?: { audio: boolean; video: boolean };
  isLoading?: boolean;
}

interface CallContextValue extends CallState {
  joinCall: (meetingCode: string, displayName: string, mediaOptions?: { audio: boolean; video: boolean }) => Promise<boolean>;
  leaveCall: () => Promise<void>;
  minimizeCall: () => void;
  expandCall: () => void;
  toggleMute: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  toggleRecording: () => Promise<void>;
  setDisplayName: (name: string) => void;
  callStartTime: number | null;
}

const CallContext = createContext<CallContextValue | undefined>(undefined);

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile, isAuthenticated } = useAuth();
  const isNavigatingRef = useRef(false);

  const [meetingCode, setMeetingCode] = useState<string | null>(null);
  const [callIdUuid, setCallIdUuid] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string>('');
  const [room, setRoom] = useState<Room | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [isMinimized, setIsMinimized] = useState(false);
  const [hasJoined, setHasJoined] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isRecordingStarting, setIsRecordingStarting] = useState(false);
  const [egressId, setEgressId] = useState<string | null>(null);
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [projectRole, setProjectRole] = useState<string | null>(null);
  const [canRecord, setCanRecord] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [callStartTime, setCallStartTime] = useState<number | null>(null);
  const [conflictState, setConflictState] = useState<ConflictState | null>(null);
  const roomRef = useRef<Room | null>(null);
  const isTogglingRecordingRef = useRef<boolean>(false);
  const recordingStartTimeRef = useRef<number | null>(null);

  const updateParticipants = useCallback((currentRoom: Room) => {
    const remotes = Array.from(currentRoom.remoteParticipants.values());
    const visibleRemotes = remotes.filter(p => {
      // Filter out recording bots
      if (p.identity && p.identity.startsWith('recording-bot-')) {
        return false;
      }
      // Filter out transcription agents
      // Transcription agents have identity like "agent-AJ_..." (assigned by LiveKit) or "transcription-agent-..."
      if (p.identity && (p.identity.startsWith('agent-AJ_') || p.identity.startsWith('transcription-agent-'))) {
        return false;
      }
      // @ts-expect-error - isHidden might not be in types
      if (p.isHidden === true) {
        return false;
      }
      return true;
    });

    const localP = currentRoom.localParticipant;
    const isLocalBot = localP.identity && localP.identity.startsWith('recording-bot-');

    setParticipants(isLocalBot ? [...visibleRemotes] : [localP, ...visibleRemotes]);
  }, []);

  const joinCall = useCallback(async (newMeetingCode: string, name: string, mediaOptions?: { audio: boolean; video: boolean }, force: boolean = false): Promise<boolean> => {
    if (room) {
      await room.disconnect();
      setRoom(null);
      roomRef.current = null;
    }

    setIsConnecting(true);
    setError(null);
    setMeetingCode(newMeetingCode);
    setDisplayName(name);

    try {
      const isBot = name === 'Recording Bot' || displayName === 'Recording Bot';
      const endpoint = isBot ? `/calls/${newMeetingCode}/join-bot` : `/calls/${newMeetingCode}/join`;
      const query = force ? '?force=true' : '';

      const response: JoinCallResponse = isBot
        ? await (async () => {
            const res = await fetch(apiUrl(endpoint), {
              method: 'POST',
              credentials: 'omit',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ displayName: name })
            });

            if (!res.ok) {
              let errorData;
              try {
                errorData = await res.json();
              } catch {
                throw new Error(`Request failed: ${res.statusText || res.status}`);
              }
              const message = extractErrorMessage(errorData);
              throw new Error(message);
            }
            return await res.json();
          })()
        : await apiRequest<JoinCallResponse>(
            endpoint + query,
            {
              method: 'POST',
              body: JSON.stringify({ displayName: name }),
            }
          );

      let meetingCodeForRedirect: string | null = null;

      if (isBot) {
        setCallIdUuid(response.callIdUuid || null);
        setIsOrganizer(false);
        setProjectRole(null);
        setCanRecord(false);
      } else {
        const callData = await fetch(apiUrl(`calls/${newMeetingCode}`), { credentials: 'include' })
          .then(res => res.json()) as CallMetadata;

        setCallIdUuid(callData.id);
        setIsOrganizer(callData.createdBy === profile?.id);

        // Store project role and determine if user can record
        const role = response.projectRole || null;
        setProjectRole(role);
        
        // Only members and owners can record, not guests
        const canUserRecord = role !== null && role.toLowerCase() !== 'guest';
        setCanRecord(canUserRecord);

        if (callData.meetingCode && newMeetingCode !== callData.meetingCode) {
          meetingCodeForRedirect = callData.meetingCode;
        }

        if (callData.isRecordingActive) {
          if (callData.activeRecordingEgressId) {
            setEgressId(callData.activeRecordingEgressId);
            // Resolve true active state from egress status to avoid false "started" UI.
            setIsRecording(false);
            setIsRecordingStarting(true);
          } else {
            setIsRecording(true);
          }
        }

        // Show toast if user was auto-joined to project
        if (response.autoJoinedProject && response.projectName) {
          toast.success(`Joined ${response.projectName} project`);
        }
      }

      let hasAudioPermission = false;
      let hasVideoPermission = false;

      // Recording bots never publish local media. Skipping getUserMedia avoids
      // headless-browser permission/device delays that can stall web egress startup.
      if (!isBot) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
          hasAudioPermission = stream.getAudioTracks().length > 0;
          hasVideoPermission = stream.getVideoTracks().length > 0;
          stream.getTracks().forEach(track => track.stop());
        } catch (permErr) {
          if (permErr instanceof Error && permErr.name !== 'NotAllowedError') {
            console.warn('Media permission check failed:', permErr);
          }
        }
      }

      const newRoom = new Room({
        adaptiveStream: true,
        dynacast: true,
        videoCaptureDefaults: {
          resolution: {
            width: 1280,
            height: 720,
            frameRate: 30,
          },
        },
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        publishDefaults: {
          videoCodec: 'vp9',
          red: true,
          dtx: true,
        },
      });

      newRoom.on(RoomEvent.ParticipantConnected, () => {
        updateParticipants(newRoom);
        playSound('join');
      });
      newRoom.on(RoomEvent.ParticipantDisconnected, () => {
        updateParticipants(newRoom);
        playSound('leave');
      });
      newRoom.on(RoomEvent.Connected, () => {
        updateParticipants(newRoom);
        setCallStartTime(Date.now());
      });
      newRoom.on(RoomEvent.Disconnected, () => {
        setParticipants([]);
        setRoom(null);
        roomRef.current = null;
        setHasJoined(false);
        setMeetingCode(null);
        setIsMinimized(false);
        setCallStartTime(null);
        // Reset navigation flag when disconnected
        isNavigatingRef.current = false;
      });

      const syncMediaState = () => {
        const localParticipant = newRoom.localParticipant;
        const isMicEnabled = localParticipant.isMicrophoneEnabled;
        const isCamEnabled = localParticipant.isCameraEnabled;
        
        setIsMuted(!isMicEnabled);
        setIsVideoOff(!isCamEnabled);
      };

      newRoom.on(RoomEvent.TrackMuted, () => {
        syncMediaState();
      });
      newRoom.on(RoomEvent.TrackUnmuted, () => {
        syncMediaState();
      });
      newRoom.on(RoomEvent.LocalTrackPublished, () => {
        syncMediaState();
      });
      newRoom.on(RoomEvent.LocalTrackUnpublished, () => {
        syncMediaState();
      });
      newRoom.on(RoomEvent.Connected, () => {
        syncMediaState();
      });

      await newRoom.connect(response.serverUrl, response.token);

      roomRef.current = newRoom;
      setRoom(newRoom);
      setHasJoined(true);
      setIsMinimized(false);

      if (meetingCodeForRedirect) {
        setTimeout(() => {
          navigate(`/live-call/${meetingCodeForRedirect}`, { replace: true });
        }, 50);
      }

      const shouldEnableMic = hasAudioPermission && (mediaOptions?.audio ?? true);
      const shouldEnableCam = hasVideoPermission && (mediaOptions?.video ?? true);

      if (shouldEnableMic) {
        try {
          await newRoom.localParticipant.setMicrophoneEnabled(true);
          setIsMuted(false);
        } catch (err) {
          console.warn('Failed to enable microphone:', err);
          setIsMuted(true);
        }
      } else {
        setIsMuted(true);
      }

      if (shouldEnableCam) {
        try {
          await newRoom.localParticipant.setCameraEnabled(true);
          setIsVideoOff(false);
        } catch (err) {
          console.warn('Failed to enable camera:', err);
          setIsVideoOff(true);
        }
      } else {
        setIsVideoOff(true);
      }

    } catch (err) {
      console.error('Failed to join call:', err);

      const errorObj = err as { message?: string; status?: number };
      const errStatus = errorObj.status;

      if (errStatus === 410) {
        toast.error("This meeting has already ended");
        setMeetingCode(null);
        return false;
      }

      let errorMessage = extractErrorMessage(err);

      if (errorMessage.trim().startsWith('<')) {
        errorMessage = 'Connection failed. The server returned an invalid response.';
      }

      if (errorMessage.includes("meeting has ended")) {
        toast.error("This meeting has already ended");
        setMeetingCode(null);
        return false;
      }

      if (errorMessage.includes("already in this call")) {
        setConflictState({ meetingCode: newMeetingCode, name, mediaOptions });
        return false;
      }

      if (errorMessage.includes("membership") || errStatus === 403) {
        toast.error("Membership Required", {
          description: "This dialogue call is exclusive to project members. Please request access or contact the project owner.",
          duration: 6000,
        });
        setIsConnecting(false);
        return false;
      }

      setError(errorMessage);
      setIsConnecting(false);
      return false;
    } finally {
      setIsConnecting(false);
    }
    return true;
  }, [room, profile?.id, updateParticipants, displayName, navigate]);

  const handleConflictConfirm = useCallback(async () => {
    if (conflictState) {
      setConflictState(prev => prev ? ({ ...prev, isLoading: true }) : null);
      const { meetingCode, name, mediaOptions } = conflictState;

      try {
        const success = await joinCall(meetingCode, name, mediaOptions, true);
        if (success) {
          setConflictState(null);
        } else {
          setConflictState(prev => prev ? ({ ...prev, isLoading: false }) : null);
        }
      } catch (err) {
        console.error("Force join failed", err);
        setConflictState(prev => prev ? ({ ...prev, isLoading: false }) : null);
      }
    }
  }, [conflictState, joinCall]);

  const handleConflictCancel = useCallback(() => {
    setConflictState(null);
    setIsConnecting(false);
  }, []);

  const leaveCall = useCallback(async () => {
    // Set flag to prevent duplicate navigation from call_ended handler
    isNavigatingRef.current = true;
    
    if (roomRef.current) {
      const room = roomRef.current;
      const localParticipant = room.localParticipant;
      
      if (localParticipant) {
        // Stop all published tracks (camera, mic, screen share)
        const publications = Array.from(localParticipant.trackPublications.values());
        for (const pub of publications) {
          if (pub.track) {
            console.log(`[CallContext] Stopping track: ${pub.track.source}`);
            pub.track.stop();
          }
        }
      }
      
      await room.disconnect();
    }
    setRoom(null);
    roomRef.current = null;
    setParticipants([]);
    setMeetingCode(null);
    setCallIdUuid(null);
    setHasJoined(false);
    setIsMinimized(false);
    setEgressId(null);
    setError(null);
    setCallStartTime(null);
  }, []);

  const minimizeCall = useCallback(() => {
    if (room && hasJoined) {
      setIsMinimized(true);
    }
  }, [room, hasJoined]);

  const expandCall = useCallback(() => {
    if (room && hasJoined && meetingCode) {
      setIsMinimized(false);
      navigate(`/live-call/${encodeURIComponent(meetingCode)}`);
    }
  }, [room, hasJoined, meetingCode, navigate]);

  const toggleMute = useCallback(async () => {
    if (!room) return;
    try {
      const localParticipant = room.localParticipant;
      const currentMuted = !localParticipant.isMicrophoneEnabled;
      const isTryingToUnmute = currentMuted;
      
      if (isTryingToUnmute) {
        const microphonePublication = localParticipant.getTrackPublication(Track.Source.Microphone);
        const hasMicrophoneTrack = !!microphonePublication?.track;
        
        if (!hasMicrophoneTrack) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            stream.getTracks().forEach(track => track.stop());
          } catch (permErr) {
            console.error('[CallContext] toggleMute - Microphone permission error', permErr);
            if (permErr instanceof Error && 
                (permErr.name === 'NotAllowedError' || 
                 permErr.name === 'PermissionDeniedError' ||
                 permErr.message.toLowerCase().includes('permission'))) {
              throw new Error('Microphone permission denied');
            }
            throw permErr;
          }
        }
      }
      
      await localParticipant.setMicrophoneEnabled(currentMuted);
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      const updatedLocalParticipant = room.localParticipant;
      setIsMuted(!updatedLocalParticipant.isMicrophoneEnabled);
    } catch (err) {
      console.error('Failed to toggle mute:', err);
      throw err;
    }
  }, [room]);

  const toggleVideo = useCallback(async () => {
    if (!room) {
      return;
    }
    
    try {
      const localParticipant = room.localParticipant;
      const isCamEnabledBefore = localParticipant.isCameraEnabled;
      const currentVideoOff = !isCamEnabledBefore;
      const cameraPublicationBefore = localParticipant.getTrackPublication(Track.Source.Camera);
      const hasCameraTrackBefore = !!cameraPublicationBefore?.track;
      
      if (currentVideoOff) {
        if (!hasCameraTrackBefore) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true });
            stream.getTracks().forEach(track => track.stop());
          } catch (permErr) {
            console.error('[CallContext] toggleVideo - Camera permission error', permErr);
            if (permErr instanceof Error && 
                (permErr.name === 'NotAllowedError' || 
                 permErr.name === 'PermissionDeniedError' ||
                 permErr.message.toLowerCase().includes('permission'))) {
              throw new Error('Camera permission denied');
            }
            throw permErr;
          }
        }
      }
      
      await localParticipant.setCameraEnabled(currentVideoOff);
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      const updatedLocalParticipant = room.localParticipant;
      const isCamEnabledAfter = updatedLocalParticipant.isCameraEnabled;
      
      const newVideoOffState = !isCamEnabledAfter;
      setIsVideoOff(newVideoOffState);
    } catch (err) {
      console.error('[CallContext] toggleVideo - Error occurred', err);
      throw err;
    }
  }, [room]);

  const toggleRecording = useCallback(async () => {
    if (!meetingCode || !room) return;

    // Prevent duplicate start/stop requests
    if (isTogglingRecordingRef.current) {
      console.log('[Recording] Toggle already in progress, ignoring duplicate request');
      return;
    }

    isTogglingRecordingRef.current = true;

    try {
      if (isRecording && egressId) {
        // Check if minimum recording time has elapsed (15 seconds)
        const MIN_RECORDING_TIME = 15000; // 15 seconds in milliseconds
        const now = Date.now();
        const startTime = recordingStartTimeRef.current;
        
        if (startTime) {
          const elapsed = now - startTime;
          if (elapsed < MIN_RECORDING_TIME) {
            const remaining = Math.ceil((MIN_RECORDING_TIME - elapsed) / 1000);
            console.log(`[Recording] ⏳ Pipeline still initializing, wait ${remaining}s more`);
            toast.info(`Recording is starting... please wait ${remaining} more seconds`, { 
              duration: 3000 
            });
            isTogglingRecordingRef.current = false;
            return; // Block stop request
          }
        }

        console.log('[Recording] 🛑 Stopping recording', {
          egressId,
          elapsed: startTime ? `${((now - startTime) / 1000).toFixed(1)}s` : 'unknown',
        });
        
        const url = `/calls/${meetingCode}/recording/stop?egressId=${encodeURIComponent(egressId)}`;
        await apiRequest(url, { method: 'POST' });

        // Backend broadcasts the stopped message; the meeting remains active.
        // Don't publishData from clients - server is source of truth for recording events.
        // Update state optimistically for immediate UI feedback
        setIsRecording(false);
        setEgressId(null);
        recordingStartTimeRef.current = null;
        toast.success('Recording stopped. Meeting continues.');
        
        console.log('[Recording] ✅ Recording stopped successfully');
      } else {
        console.log('[Recording] ▶️  Starting recording', { 
          meetingCode, 
          timestamp: new Date().toISOString() 
        });
        
        setIsRecordingStarting(true);
        recordingStartTimeRef.current = Date.now();
        
        const response = await apiRequest<{ egressId: string }>(
          `/calls/${meetingCode}/recording/start`,
          { method: 'POST' }
        );

        console.log('[Recording] 🎬 Recording API success', { 
          egressId: response.egressId,
          timestamp: new Date().toISOString()
        });

        // Backend broadcasts "starting" first; "started" is set only after egress becomes active.
        setEgressId(response.egressId);
        setIsRecording(false);
      }
    } catch (err) {
      console.error('[Recording] ❌ Failed to toggle recording:', err);
      
      // Reset recording starting state on error
      setIsRecordingStarting(false);
      recordingStartTimeRef.current = null;
      
      throw err;
    } finally {
      isTogglingRecordingRef.current = false;
    }
  }, [room, meetingCode, isRecording, egressId, isRecordingStarting]);

  useEffect(() => {
    if (!meetingCode || !egressId || !isRecordingStarting) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pollIntervalMs = 2000;
    const timeoutMs = 60000;
    const startedPollingAt = Date.now();

    const finalizeFailedStart = (reason: string) => {
      setIsRecording(false);
      setIsRecordingStarting(false);
      setEgressId(null);
      recordingStartTimeRef.current = null;
      toast.error(`Recording failed to start (${reason})`);
    };

    const pollStatus = async () => {
      if (cancelled) return;

      try {
        const statusRes = await apiRequest<RecordingStatusResponse>(
          `/calls/recordings/status?egressId=${encodeURIComponent(egressId)}`
        );

        if (cancelled) return;

        const status = (statusRes.status || '').toUpperCase();

        if (status === 'EGRESS_ACTIVE') {
          setIsRecording(true);
          setIsRecordingStarting(false);
          return;
        }

        if (status === 'EGRESS_FAILED' || status === 'EGRESS_ABORTED' || status === 'EGRESS_LIMIT_REACHED') {
          finalizeFailedStart(status.toLowerCase());
          return;
        }
      } catch (err) {
        // Keep polling briefly to tolerate transient API/network delays.
        console.warn('[Recording] Status poll failed (will retry):', err);
      }

      if (Date.now() - startedPollingAt >= timeoutMs) {
        setIsRecordingStarting(false);
        toast.warning('Recording is taking longer than expected to start.');
        return;
      }

      timer = setTimeout(pollStatus, pollIntervalMs);
    };

    timer = setTimeout(pollStatus, 500);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [meetingCode, egressId, isRecordingStarting]);

  useEffect(() => {
    const isOnCallPage = location.pathname.startsWith('/live-call/');

    if (room && hasJoined && !isMinimized && !isOnCallPage) {
      setIsMinimized(true);
    }

    if (room && hasJoined && isMinimized && isOnCallPage) {
      setIsMinimized(false);
    }
  }, [location.pathname, room, hasJoined, isMinimized]);

  useEffect(() => {
    if (!room) return;

    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));

        if (message.type === 'recording' && message.status) {
          if (message.status === 'starting') {
            setIsRecording(false);
            setIsRecordingStarting(true);
            if (message.egressId) {
              setEgressId(message.egressId);
            }
          } else if (message.status === 'started') {
            setIsRecording(true);
            setIsRecordingStarting(false);
            if (message.egressId) {
              setEgressId(message.egressId);
            }
            console.log('[Recording] Synced active recording state:', message.egressId ?? egressId);
          } else if (message.status === 'stopped' || message.status === 'failed') {
            setIsRecording(false);
            setEgressId(null);
            setIsRecordingStarting(false);
            recordingStartTimeRef.current = null;
            console.log('[Recording] Cleared recording state from broadcast');
          }
        } else if (message.type === 'call_ended') {
          if (isNavigatingRef.current) {
            leaveCall();
            return;
          }

          const reason = typeof message.reason === 'string' ? message.reason : '';
          const endedMessage = reason === 'all_participants_left'
            ? 'Meeting ended because everyone left'
            : 'Meeting ended by host';
          toast.info(endedMessage, { duration: 3000 });
          isNavigatingRef.current = true;
          leaveCall();

          // Delay redirect to allow backend webhook handler time to check file existence and transition video state
          setTimeout(() => {
            if (!isAuthenticated) {
              const code = meetingCode || null;
              const signupUrl = code ? `/signup?invite=${code}` : '/signup';
              navigate(signupUrl);
            } else {
              navigate('/all');
            }
          }, 2000);
        }
      } catch (err) {
        console.error('Failed to parse data message:', err);
      }
    };

    room.on('dataReceived', handleDataReceived);
    return () => {
      room.off('dataReceived', handleDataReceived);
    };
  }, [room, leaveCall, navigate, isAuthenticated, meetingCode, egressId]);

  useEffect(() => {
    if (!room) return;

    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));

        if (message.type === 'organizer_transferred') {
          if (message.userId === profile?.id) {
            setIsOrganizer(true);
          } else {
            setIsOrganizer(false);
          }
        }
      } catch (err) {
        console.error('Failed to parse data message for organizer transfer:', err);
      }
    };

    room.on('dataReceived', handleDataReceived);
    return () => { room.off('dataReceived', handleDataReceived); };
  }, [room, profile?.id]);

  const value = useMemo<CallContextValue>(() => {
    return {
      meetingCode,
      callIdUuid,
      displayName,
      room,
      participants,
      isMinimized,
      hasJoined,
      isConnecting,
      isRecording,
      isRecordingStarting,
      egressId,
      isOrganizer,
      projectRole,
      canRecord,
      error,
      isMuted,
      setIsMuted,
      isVideoOff,
      joinCall,
      leaveCall,
      minimizeCall,
      expandCall,
      toggleMute,
      toggleVideo,
      toggleRecording,
      setDisplayName,
      callStartTime,
    };
  }, [
    meetingCode,
    callIdUuid,
    displayName,
    room,
    participants,
    isMinimized,
    hasJoined,
    isConnecting,
    isRecording,
    isRecordingStarting,
    egressId,
    isOrganizer,
    projectRole,
    canRecord,
    error,
    isMuted,
    isVideoOff,
    joinCall,
    leaveCall,
    minimizeCall,
    expandCall,
    toggleMute,
    toggleVideo,
    toggleRecording,
    callStartTime,
  ]);

  return (
    <CallContext.Provider value={value}>
      {children}
      <SessionConflictDialog
        open={!!conflictState}
        onConfirm={handleConflictConfirm}
        onCancel={handleConflictCancel}
        isLoading={conflictState?.isLoading}
      />
    </CallContext.Provider>
  );
};

export const useCall = () => {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used within a CallProvider');
  return ctx;
};
