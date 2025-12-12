import { useState, useEffect } from 'react';
import { apiRequest, apiUrl } from '@/lib/api';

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
  displayName: string,
  isRecordingBot: boolean = false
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

        // Use different endpoint for recording bot (no auth required)
        const endpoint = isRecordingBot 
          ? `/calls/${callId}/join-bot`
          : `/calls/${callId}/join`;

        // For recording bot, use fetch without credentials
        // For regular users, use apiRequest which includes credentials
        let response: JoinCallResponse;
        if (isRecordingBot) {
          const url = apiUrl(endpoint);
          const fetchResponse = await fetch(url, {
            method: 'POST',
            credentials: 'omit', // Don't send cookies for recording bot
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ 
              displayName,
            }),
          });

          if (!fetchResponse.ok) {
            const errorText = await fetchResponse.text().catch(() => 'Unknown error');
            throw new Error(errorText || `Request failed with status ${fetchResponse.status}`);
          }

          response = await fetchResponse.json();
        } else {
          response = await apiRequest<JoinCallResponse>(
            endpoint,
            {
              method: 'POST',
              body: JSON.stringify({ 
                displayName,
              }),
            }
          );
        }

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
  }, [callId, displayName, isRecordingBot]);

  return { token, serverUrl, roomName, isConnecting, error };
}

