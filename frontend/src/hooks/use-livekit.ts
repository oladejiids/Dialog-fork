import { useState, useEffect } from 'react';
import { apiRequest } from '@/lib/api';

interface JoinCallResponse {
  token: string;
  serverUrl: string;
  roomName: string;
  callId: string;
}

interface UseLiveKitReturn {
  token: string;
  serverUrl: string;
  roomName: string;
  isConnecting: boolean;
  error: string | null;
}

export function useLiveKit(
  callId: string | undefined,
  displayName: string
): UseLiveKitReturn {
  const [token, setToken] = useState<string>('');
  const [serverUrl, setServerUrl] = useState<string>('');
  const [roomName, setRoomName] = useState<string>('');
  const [isConnecting, setIsConnecting] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!callId || !displayName) {
      setIsConnecting(false);
      return;
    }

    async function joinCall() {
      try {
        setIsConnecting(true);
        setError(null);

        const response = await apiRequest<JoinCallResponse>(
          `/calls/${callId}/join`,
          {
            method: 'POST',
            body: JSON.stringify({ displayName }),
          }
        );

        setToken(response.token);
        setServerUrl(response.serverUrl);
        setRoomName(response.roomName);
        setIsConnecting(false);
      } catch (err) {
        console.error('Failed to join call:', err);
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to join call. Please check the call ID and try again.'
        );
        setIsConnecting(false);
      }
    }

    joinCall();
  }, [callId, displayName]);

  return { token, serverUrl, roomName, isConnecting, error };
}

