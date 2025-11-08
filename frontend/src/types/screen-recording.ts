export type RecordingStatus =
  | 'idle'
  | 'acquiring_media'
  | 'recording'
  | 'paused'
  | 'stopping'
  | 'stopped';

export type RecordingError =
  | 'permission_denied'
  | 'media_aborted'
  | 'not_found'
  | 'not_allowed'
  | 'not_readable'
  | 'overconstrained_error'
  | 'security_error'
  | 'type_error'
  | 'unknown_error';

export type RecordingSource =
  | 'screen'
  | 'tab'
  | 'window'
  | 'camera';

export interface ScreenRecorderOptions {
  source?: RecordingSource;
  cameraEnabled?: boolean;
  microphoneEnabled?: boolean;
  preferCurrentTab?: boolean;
  onStop?: (blob: Blob) => void;
  onStart?: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onError?: (error: RecordingError, errorMessage?: string) => void;
}

export interface ScreenRecorderReturn {
  status: RecordingStatus;
  isRecording: boolean;
  isPaused: boolean;
  duration: number;
  error: RecordingError | null;
  errorMessage: string | null;
  mediaStreamURL: string | null;
  startRecording: () => void;
  stopRecording: () => void;
  pauseRecording: () => void;
  resumeRecording: () => void;
  clearError: () => void;
}

export interface RecordingMetadata {
  title: string;
  duration: number;
  source: RecordingSource;
  cameraEnabled: boolean;
  microphoneEnabled: boolean;
  timestamp: Date;
  fileSize?: number;
  mimeType?: string;
}
