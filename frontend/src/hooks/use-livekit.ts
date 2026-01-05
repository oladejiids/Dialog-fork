import { useState, useEffect } from 'react';
import { apiRequest, apiUrl } from '@/lib/api';
import { extractErrorMessage } from '@/lib/error-handler';

interface JoinCallResponse {
  token: string;
  serverUrl: string;
  roomName: string;
  meetingCode: string;
}

interface UseLiveKitReturn {
  token: string;
  serverUrl: string;
  roomName: string;
  isConnecting: boolean;
  error: string | null;
}

export function useLiveKit(
  meetingCode: string | undefined,
  displayName: string,
  isRecordingBot: boolean = false
): UseLiveKitReturn {
  const [token, setToken] = useState<string>('');
  const [serverUrl, setServerUrl] = useState<string>('');
  const [roomName, setRoomName] = useState<string>('');
  const [isConnecting, setIsConnecting] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!meetingCode || !displayName) {
      setIsConnecting(false);
      return;
    }

    async function joinCall() {
      try {
        setIsConnecting(true);
        setError(null);

        const endpoint = isRecordingBot 
          ? `/calls/${meetingCode}/join-bot`
          : `/calls/${meetingCode}/join`;

        let response: JoinCallResponse;
        if (isRecordingBot) {
          const url = apiUrl(endpoint);
          const fetchResponse = await fetch(url, {
            method: 'POST',
            credentials: 'omit',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ 
              displayName,
            }),
          });

          if (!fetchResponse.ok) {
            let errorData;
            try {
              errorData = await fetchResponse.json();
            } catch {
              throw new Error(`Request failed: ${fetchResponse.statusText || fetchResponse.status}`);
            }
            const message = extractErrorMessage(errorData);
            throw new Error(message);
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
        const message = extractErrorMessage(err);
        setError(message || 'Failed to join call. Please check the call ID and try again.');
        setIsConnecting(false);
      }
    }

    joinCall();
  }, [meetingCode, displayName, isRecordingBot]);

  return { token, serverUrl, roomName, isConnecting, error };
}

