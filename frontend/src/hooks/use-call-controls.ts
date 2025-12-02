import { useState, useCallback } from 'react';
import { apiRequest } from '@/lib/api';

interface UseCallControlsReturn {
  isRecording: boolean;
  egressId: string | null;
  startRecording: (callId: string) => Promise<void>;
  stopRecording: (callId: string, egressId: string) => Promise<void>;
  endCall: (callId: string) => Promise<void>;
  isLoading: boolean;
  error: string | null;
}

export function useCallControls(): UseCallControlsReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [egressId, setEgressId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startRecording = useCallback(async (callId: string) => {
    try {
      setIsLoading(true);
      setError(null);

      const response = await apiRequest<{ egressId: string }>(
        `/calls/${callId}/recording/start`,
        { method: 'POST' }
      );

      setEgressId(response.egressId);
      setIsRecording(true);
    } catch (err) {
      console.error('Failed to start recording:', err);
      setError(
        err instanceof Error ? err.message : 'Failed to start recording'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const stopRecording = useCallback(
    async (callId: string, recordingEgressId: string) => {
      try {
        setIsLoading(true);
        setError(null);

        await apiRequest(
          `/calls/${callId}/recording/stop?egressId=${recordingEgressId}`,
          { method: 'POST' }
        );

        setIsRecording(false);
        setEgressId(null);
      } catch (err) {
        console.error('Failed to stop recording:', err);
        setError(
          err instanceof Error ? err.message : 'Failed to stop recording'
        );
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const endCall = useCallback(async (callId: string) => {
    try {
      setIsLoading(true);
      setError(null);

      await apiRequest(`/calls/${callId}/end`, { method: 'POST' });
    } catch (err) {
      console.error('Failed to end call:', err);
      setError(err instanceof Error ? err.message : 'Failed to end call');
    } finally {
      setIsLoading(false);
    }
  }, []);

  return {
    isRecording,
    egressId,
    startRecording,
    stopRecording,
    endCall,
    isLoading,
    error,
  };
}

