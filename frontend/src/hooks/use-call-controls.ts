import { useState, useCallback } from 'react';
import { apiRequest } from '@/lib/api';
import { extractErrorMessage } from '@/lib/error-handler';

interface UseCallControlsReturn {
  isRecording: boolean;
  egressId: string | null;
  startRecording: (meetingCode: string) => Promise<void>;
  stopRecording: (meetingCode: string, egressId: string) => Promise<void>;
  endCall: (meetingCode: string) => Promise<void>;
  isLoading: boolean;
  error: string | null;
  setRecordingState: (isRecording: boolean, egressId: string | null) => void;
}

export function useCallControls(initialEgressId: string | null = null, initialIsRecording = false): UseCallControlsReturn {
  const [isRecording, setIsRecording] = useState(initialIsRecording);
  const [egressId, setEgressId] = useState<string | null>(initialEgressId);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startRecording = useCallback(async (meetingCode: string) => {
    try {
      setIsLoading(true);
      setError(null);

      const response = await apiRequest<{ egressId: string; recordingId: string }>(
        `/calls/${meetingCode}/recording/start`,
        { method: 'POST' }
      );

      if (!response.egressId) {
        throw new Error('No egress ID returned from server');
      }

      setEgressId(response.egressId);
      setIsRecording(true);
    } catch (err) {
      console.error('Failed to start recording:', err);
      const message = extractErrorMessage(err);
      setError(message || 'Failed to start recording');
      throw err; // Re-throw so caller can handle it
    } finally {
      setIsLoading(false);
    }
  }, []);

  const stopRecording = useCallback(
    async (meetingCode: string, recordingEgressId: string) => {
      if (!recordingEgressId) {
        const errorMsg = 'Egress ID is required to stop recording';
        setError(errorMsg);
        console.error(errorMsg);
        return;
      }

      try {
        setIsLoading(true);
        setError(null);

        const url = `/calls/${meetingCode}/recording/stop?egressId=${encodeURIComponent(recordingEgressId)}`;
        await apiRequest(url, { method: 'POST' });

        setIsRecording(false);
        setEgressId(null);
      } catch (err) {
        console.error('Failed to stop recording:', err);
        const message = extractErrorMessage(err);
        setError(message || 'Failed to stop recording');
        throw err; // Re-throw so caller can handle it
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const endCall = useCallback(async (meetingCode: string) => {
    try {
      setIsLoading(true);
      setError(null);

      await apiRequest(`/calls/${meetingCode}/end`, { method: 'POST' });
    } catch (err) {
      console.error('Failed to end call:', err);
      const message = extractErrorMessage(err);
      setError(message || 'Failed to end call');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const setRecordingState = useCallback((isRec: boolean, eId: string | null) => {
    setIsRecording(isRec);
    setEgressId(eId);
  }, []);

  return {
    isRecording,
    egressId,
    startRecording,
    stopRecording,
    endCall,
    isLoading,
    error,
    setRecordingState, // Exposed for external sync
  };
}

