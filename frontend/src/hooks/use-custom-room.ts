import { useState, useEffect } from 'react';
import {
  Room,
  RoomEvent,
  Participant
} from 'livekit-client';

export interface UseCustomRoomOptions {
  token: string;
  serverUrl: string;
  audio?: boolean;
  video?: boolean;
  connect?: boolean;
  isRecordingBot?: boolean; // If true, hide the local participant (recording bot) from view
}

export function useCustomRoom({
  token,
  serverUrl,
  audio = true,
  video = true,
  connect = true,
  isRecordingBot = false
}: UseCustomRoomOptions) {
  const [room, setRoom] = useState<Room | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [participants, setParticipants] = useState<Participant[]>([]);

  const [error, setError] = useState<Error | null>(null);

  // Initialize room
  useEffect(() => {
    if (!token || !serverUrl || !connect) return;

    let currentRoom: Room | null = null;

    const connectToRoom = async () => {
      setIsConnecting(true);
      setError(null);

      try {
        // Request permissions first to trigger browser dialog
        // But don't block if user denies - they can still join to watch/listen
        let hasAudioPermission = false;
        let hasVideoPermission = false;

        if (audio || video) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: audio,
              video: video
            });

            // Check which permissions we got
            hasAudioPermission = stream.getAudioTracks().length > 0;
            hasVideoPermission = stream.getVideoTracks().length > 0;

            // Stop the tracks immediately - we just needed permission
            stream.getTracks().forEach(track => track.stop());
          } catch (permErr) {
            // Permission denied - that's okay, user can still join without camera/mic
            console.warn('Camera/microphone permission denied. User will join without media.', permErr);
          }
        }

        const newRoom = new Room({
          adaptiveStream: true,
          dynacast: true,
          publishDefaults: {
            videoCodec: 'vp9',
            red: true,
            dtx: true,
          },
        });

        currentRoom = newRoom;

        // Set up event listeners
        const updateParticipants = () => {
          if (!newRoom) return;
          const remotes = Array.from(newRoom.remoteParticipants.values());
          // Filter out hidden participants (recording bots and transcription agents)
          // Hidden participants have metadata or identity that indicates they're hidden
          const visibleRemotes = remotes.filter(p => {
            // Filter out recording bots by checking identity prefix
            // Recording bots have identity like "recording-bot-{uuid}"
            if (p.identity && p.identity.startsWith('recording-bot-')) {
              return false;
            }
            // Filter out transcription agents
            // Transcription agents have identity like "agent-AJ_..." (assigned by LiveKit) or "transcription-agent-..."
            if (p.identity && (p.identity.startsWith('agent-AJ_') || p.identity.startsWith('transcription-agent-'))) {
              return false;
            }
            // Also check if participant is marked as hidden (if LiveKit exposes this)
            // @ts-expect-error - isHidden might not be in types but exists in runtime
            if (p.isHidden === true) {
              return false;
            }
            return true;
          });

          // If this is a recording bot, don't include the local participant (itself) in the list
          // Recording bot should only see other participants, not itself
          if (isRecordingBot) {
            setParticipants(visibleRemotes);
          } else {
            setParticipants([newRoom.localParticipant, ...visibleRemotes]);
          }
        };

        newRoom.on(RoomEvent.ParticipantConnected, updateParticipants);
        newRoom.on(RoomEvent.ParticipantDisconnected, updateParticipants);
        newRoom.on(RoomEvent.Connected, updateParticipants);
        newRoom.on(RoomEvent.Disconnected, () => {
          setParticipants([]);
          setRoom(null);
        });

        // Connect
        await newRoom.connect(serverUrl, token);
        setRoom(newRoom);

        // Publish local tracks only if we have permissions
        if (audio && hasAudioPermission) {
          try {
            await newRoom.localParticipant.setMicrophoneEnabled(true);
          } catch (err) {
            console.warn('Failed to enable microphone:', err);
          }
        }

        if (video && hasVideoPermission) {
          try {
            await newRoom.localParticipant.setCameraEnabled(true);
          } catch (err) {
            console.warn('Failed to enable camera:', err);
          }
        }

      } catch (err) {
        console.error('Failed to connect to room:', err);

        // Provide more specific error messages
        let errorMessage = 'Failed to connect';
        if (err instanceof Error) {
          if (err.name === 'NotAllowedError' || err.message.includes('Permission denied')) {
            errorMessage = 'Camera/microphone permission denied. Please allow access in your browser settings and refresh the page.';
          } else if (err.message.includes('camera') || err.message.includes('microphone')) {
            errorMessage = 'Unable to access camera or microphone. Please check your device settings.';
          } else {
            errorMessage = err.message;
          }
        }

        setError(new Error(errorMessage));
      } finally {
        setIsConnecting(false);
      }
    };

    connectToRoom();

    return () => {
      if (currentRoom) {
        const localP = currentRoom.localParticipant;
        if (localP) {
          localP.trackPublications.forEach(pub => {
            if (pub.track) {
              pub.track.stop();
            }
          });
        }
        currentRoom.disconnect();
      }
    };
  }, [token, serverUrl, connect, audio, video, isRecordingBot]);

  return {
    room,
    isConnecting,
    participants,
    error,
    localParticipant: room?.localParticipant,
    remoteParticipants: Array.from(room?.remoteParticipants.values() || [])
  };
}
