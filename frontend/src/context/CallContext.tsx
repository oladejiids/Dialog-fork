import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Room, RoomEvent, Participant } from 'livekit-client';
import { apiRequest, apiUrl } from '@/lib/api';
import { useAuth } from './AuthContext';
import { SessionConflictDialog } from '@/components/partials/session-conflict-dialog';
import { toast } from 'sonner';


interface JoinCallResponse {
  token: string;
  serverUrl: string;
  roomName: string;
  callId: string;
}

interface CallMetadata {
  id: string;
  meetingCode: string;
  createdBy: string;
  isRecordingActive?: boolean;
  activeRecordingEgressId?: string;
}

interface CallState {
  callId: string | null;
  actualCallId: string | null;
  displayName: string;
  room: Room | null;
  participants: Participant[];
  isMinimized: boolean;
  hasJoined: boolean;
  isConnecting: boolean;
  isRecording: boolean;
  egressId: string | null;
  isOrganizer: boolean;
  error: string | null;
  isMuted: boolean;
  isVideoOff: boolean;
}

interface ConflictState {
  callId: string;
  name: string;
  mediaOptions?: { audio: boolean; video: boolean };
  isLoading?: boolean;
}

interface CallContextValue extends CallState {
  joinCall: (callId: string, displayName: string, mediaOptions?: { audio: boolean; video: boolean }) => Promise<boolean>;
  leaveCall: () => Promise<void>;
  minimizeCall: () => void;
  expandCall: () => void;
  toggleMute: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  toggleRecording: () => Promise<void>;
  setDisplayName: (name: string) => void;
}

const CallContext = createContext<CallContextValue | undefined>(undefined);

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile } = useAuth();

  // Core state
  const [callId, setCallId] = useState<string | null>(null);
  const [actualCallId, setActualCallId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string>('');
  const [room, setRoom] = useState<Room | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [isMinimized, setIsMinimized] = useState(false);
  const [hasJoined, setHasJoined] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [egressId, setEgressId] = useState<string | null>(null);
  const [isOrganizer, setIsOrganizer] = useState(false);

  // Media state
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);

  // Conflict state
  const [conflictState, setConflictState] = useState<ConflictState | null>(null);

  // Refs to avoid stale closures
  const roomRef = useRef<Room | null>(null);

  // Update participants list
  const updateParticipants = useCallback((currentRoom: Room) => {
    const remotes = Array.from(currentRoom.remoteParticipants.values());
    // Filter out recording bots
    const visibleRemotes = remotes.filter(p => {
      if (p.identity && p.identity.startsWith('recording-bot-')) {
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

  // Join a call
  const joinCall = useCallback(async (newCallId: string, name: string, mediaOptions?: { audio: boolean; video: boolean }, force: boolean = false): Promise<boolean> => {
    if (room) {
      // Already in a call - disconnect first
      await room.disconnect();
      setRoom(null);
      roomRef.current = null;
    }

    setIsConnecting(true);
    setError(null);
    setCallId(newCallId);
    setDisplayName(name);

    try {
      // Fetch token: Use special endpoint for bots, regular for users
      const isBot = name === 'Recording Bot' || displayName === 'Recording Bot';
      const endpoint = isBot ? `/calls/${newCallId}/join-bot` : `/calls/${newCallId}/join`;
      const query = force ? '?force=true' : '';

      let response: JoinCallResponse & { meetingCode?: string };

      if (isBot) {
        // Use fetch directly to force omit credentials
        const res = await fetch(apiUrl(endpoint), {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: name })
        });

        if (!res.ok) {
          const errorText = await res.text().catch(() => 'Unknown error');
          throw new Error(errorText || `Request failed with status ${res.status}`);
        }
        response = await res.json();
      } else {
        response = await apiRequest<JoinCallResponse>(
          endpoint + query,
          {
            method: 'POST',
            body: JSON.stringify({ displayName: name }),
          }
        );
      }

      if (isBot) {
        // Bot flow: Use data from join response, skip protected metadata fetch
        setActualCallId(response.callId);
        setIsOrganizer(false);
        // Bot doesn't need to know if recording is active, it IS the recording agent usually
      } else {
        // Regular user flow: Fetch full call metadata (protected)
        const callData = await fetch(apiUrl(`calls/${newCallId}`), { credentials: 'include' })
          .then(res => res.json()) as CallMetadata;

        setActualCallId(callData.id);
        setIsOrganizer(callData.createdBy === profile?.id);

        // Canonicalize URL: If we joined via UUID but have a meeting code, redirect to meeting code
        if (callData.meetingCode && newCallId !== callData.meetingCode) {
          // Prevent double-join by aborting this attempt and redirecting
          navigate(`/live-call/${callData.meetingCode}`, { replace: true });
          setIsConnecting(false);
          return false;
        }

        if (callData.isRecordingActive) {
          setIsRecording(true);
          if (callData.activeRecordingEgressId) {
            setEgressId(callData.activeRecordingEgressId);
          }
        }
      }

      // Request media permissions
      let hasAudioPermission = false;
      let hasVideoPermission = false;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        hasAudioPermission = stream.getAudioTracks().length > 0;
        hasVideoPermission = stream.getVideoTracks().length > 0;
        stream.getTracks().forEach(track => track.stop());
      } catch (permErr) {
        console.warn('Camera/microphone permission denied:', permErr);
      }

      // Create and connect room
      const newRoom = new Room({
        adaptiveStream: true,
        dynacast: true,
        publishDefaults: {
          videoCodec: 'vp9',
          red: true,
          dtx: true,
        },
      });

      // Set up event listeners
      newRoom.on(RoomEvent.ParticipantConnected, () => updateParticipants(newRoom));
      newRoom.on(RoomEvent.ParticipantDisconnected, () => updateParticipants(newRoom));
      newRoom.on(RoomEvent.Connected, () => updateParticipants(newRoom));
      newRoom.on(RoomEvent.Disconnected, () => {
        setParticipants([]);
        setRoom(null);
        roomRef.current = null;
        setHasJoined(false);
        setCallId(null);
        setIsMinimized(false);
      });

      // Listen for track mute/unmute
      newRoom.on(RoomEvent.TrackMuted, () => {
        const localParticipant = newRoom.localParticipant;
        setIsMuted(!localParticipant.isMicrophoneEnabled);
        setIsVideoOff(!localParticipant.isCameraEnabled);
      });
      newRoom.on(RoomEvent.TrackUnmuted, () => {
        const localParticipant = newRoom.localParticipant;
        setIsMuted(!localParticipant.isMicrophoneEnabled);
        setIsVideoOff(!localParticipant.isCameraEnabled);
      });

      // Connect
      await newRoom.connect(response.serverUrl, response.token);

      roomRef.current = newRoom;
      setRoom(newRoom);
      setHasJoined(true);
      setIsMinimized(false);

      // Enable media if permitted AND requested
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
      const error = err as { message?: string; status?: number };
      console.error('Failed to join call:', err);

      // Check for meeting ended (410)
      if (error.message && (error.message.includes("meeting has ended") || error.status === 410)) {
        toast.error("This meeting has already ended");
        setCallId(null);
        return false;
      }

      // Check for session conflict
      if (err instanceof Error && err.message && err.message.includes("You are already in this call")) {
        // Show conflict dialog
        setConflictState({ callId: newCallId, name, mediaOptions });
        return false;
      }
      let errorMessage = err instanceof Error ? err.message : 'Failed to join call';
      // Sanitize: If message looks like HTML (starts with <), show generic error
      if (errorMessage.trim().startsWith('<')) {
        errorMessage = 'Connection failed. The server returned an invalid response.';
      }

      setError(errorMessage);
      setCallId(null);
      return false;
    } finally {
      setIsConnecting(false);
    }
    // Success path if no error thrown
    return true;
  }, [room, profile?.id, updateParticipants, displayName, navigate]);

  const handleConflictConfirm = useCallback(async () => {
    if (conflictState) {
      setConflictState(prev => prev ? ({ ...prev, isLoading: true }) : null);
      const { callId, name, mediaOptions } = conflictState;

      try {
        // Retry with force=true
        const success = await joinCall(callId, name, mediaOptions, true);
        if (success) {
          // On success, close dialog
          setConflictState(null);
        } else {
          // On failure (e.g. timeout), stop loading so user can retry
          setConflictState(prev => prev ? ({ ...prev, isLoading: false }) : null);
        }
      } catch (err) {
        console.error("Force join failed", err);
        // On error, stop loading but keep dialog open so user can retry
        setConflictState(prev => prev ? ({ ...prev, isLoading: false }) : null);
      }
    }
  }, [conflictState, joinCall]);

  const handleConflictCancel = useCallback(() => {
    setConflictState(null);
    setIsConnecting(false);
  }, []);

  // Leave call completely
  const leaveCall = useCallback(async () => {
    if (roomRef.current) {
      await roomRef.current.disconnect();
    }
    setRoom(null);
    roomRef.current = null;
    setParticipants([]);
    setCallId(null);
    setActualCallId(null);
    setHasJoined(false);
    setIsMinimized(false);
    setIsRecording(false);
    setEgressId(null);
    setError(null);
  }, []);

  // Minimize to PiP
  const minimizeCall = useCallback(() => {
    if (room && hasJoined) {
      setIsMinimized(true);
    }
  }, [room, hasJoined]);

  // Expand from PiP
  const expandCall = useCallback(() => {
    if (room && hasJoined && callId) {
      setIsMinimized(false);
      navigate(`/live-call/${encodeURIComponent(callId)}`);
    }
  }, [room, hasJoined, callId, navigate]);

  // Toggle mute
  const toggleMute = useCallback(async () => {
    if (!room) return;
    try {
      const newMuteState = !isMuted;
      await room.localParticipant.setMicrophoneEnabled(!newMuteState);
      setIsMuted(newMuteState);
    } catch (err) {
      console.error('Failed to toggle mute:', err);
    }
  }, [room, isMuted]);

  // Toggle video
  const toggleVideo = useCallback(async () => {
    if (!room) return;
    try {
      const newVideoOffState = !isVideoOff;
      await room.localParticipant.setCameraEnabled(!newVideoOffState);
      setIsVideoOff(newVideoOffState);
    } catch (err) {
      console.error('Failed to toggle video:', err);
    }
  }, [room, isVideoOff]);

  // Toggle recording
  const toggleRecording = useCallback(async () => {
    const recordingCallId = actualCallId || callId;
    if (!recordingCallId || !room) return;

    try {
      if (isRecording && egressId) {
        // Stop recording
        const url = `/calls/${recordingCallId}/recording/stop?egressId=${encodeURIComponent(egressId)}`;
        await apiRequest(url, { method: 'POST' });

        // Broadcast to other participants
        const encoder = new TextEncoder();
        const payload = encoder.encode(JSON.stringify({ type: 'recording', status: 'stopped' }));
        await room.localParticipant.publishData(payload, { reliable: true });

        setIsRecording(false);
        setEgressId(null);
      } else {
        // Start recording
        const response = await apiRequest<{ egressId: string }>(
          `/calls/${recordingCallId}/recording/start`,
          { method: 'POST' }
        );

        // Broadcast to other participants
        const encoder = new TextEncoder();
        const payload = encoder.encode(JSON.stringify({ type: 'recording', status: 'started' }));
        await room.localParticipant.publishData(payload, { reliable: true });

        setEgressId(response.egressId);
        setIsRecording(true);
      }
    } catch (err) {
      console.error('Failed to toggle recording:', err);
      throw err;
    }
  }, [room, callId, actualCallId, isRecording, egressId]);

  // Auto-minimize when navigating away from call page
  useEffect(() => {
    const isOnCallPage = location.pathname.startsWith('/live-call/');

    // If in a call, not minimized, and navigated away from call page -> auto-minimize
    if (room && hasJoined && !isMinimized && !isOnCallPage) {
      setIsMinimized(true);
    }

    // If navigated back to the call page while minimized -> auto-expand
    if (room && hasJoined && isMinimized && isOnCallPage) {
      setIsMinimized(false);
    }
  }, [location.pathname, room, hasJoined, isMinimized]);

  // Listen for recording status from other participants
  useEffect(() => {
    if (!room) return;

    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));

        if (message.type === 'recording' && message.status) {
          setIsRecording(message.status === 'started');
        } else if (message.type === 'call_ended') {
          // Host ended the meeting
          toast.info('Meeting ended by host', { duration: 3000 });

          // Force leave logic locally
          leaveCall();

          // Redirect
          if (message.videoId && message.videoId.length > 0) {
            navigate(`/videos/${message.videoId}`);
          } else {
            navigate('/');
          }
        }
      } catch (err) {
        console.error('Failed to parse data message:', err);
      }
    };

    room.on('dataReceived', handleDataReceived);
    return () => {
      room.off('dataReceived', handleDataReceived);
    };
  }, [room, leaveCall, navigate]);

  // Handle Organizer Transfer events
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
            // If we were the organizer, we lost it (though usually only organizer can transfer)
            // But valid to ensure we are not if someone else is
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

  const value = useMemo<CallContextValue>(() => ({
    callId,
    actualCallId,
    displayName,
    room,
    participants,
    isMinimized,
    hasJoined,
    isConnecting,
    isRecording,
    egressId,
    isOrganizer,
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
    setDisplayName,
  }), [
    callId,
    actualCallId,
    displayName,
    room,
    participants,
    isMinimized,
    hasJoined,
    isConnecting,
    isRecording,
    egressId,
    isOrganizer,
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
