/**
 * Maximum recording duration in milliseconds
 * Set to 2 hours (2 * 60 * 60 * 1000 ms)
 */
export const MAX_RECORDING_DURATION_MS = 2 * 60 * 60 * 1000

/**
 * Maximum recording file size in bytes
 * Hard limit: 1GB - recordings larger than this will be rejected
 */
export const MAX_RECORDING_SIZE = 1 * 1024 * 1024 * 1024

/**
 * Maximum number of retry attempts for failed uploads
 */
export const MAX_UPLOAD_RETRIES = 3

/**
 * Countdown duration before recording starts (in milliseconds)
 */
export const COUNTDOWN_DURATION_MS = 3000

/**
 * Recording filename prefix
 */
export const RECORDING_FILENAME_PREFIX = 'recording-'

/**
 * Recording file extension
 */
export const RECORDING_FILE_EXTENSION = '.webm'

/**
 * Minimum recording duration before auto-stopping on error (in milliseconds)
 */
export const MIN_RECORDING_DURATION_BEFORE_ERROR_STOP = 1000

/**
 * Reset recording delay (in milliseconds)
 */
export const RESET_RECORDING_DELAY_MS = 100

/**
 * Error messages for screen recording
 */
export const SCREEN_RECORDING_NOT_SUPPORTED_MOBILE =
  'Screen recording is not available on mobile devices. Please use a desktop browser.'

export const SCREEN_RECORDING_NOT_SUPPORTED_BROWSER =
  'Screen recording is not supported in this browser. Please use Chrome, Edge, or Firefox.'

export const SCREEN_RECORDING_API_ERROR =
  'Unable to access screen recording. Please check your browser permissions and try again.'

export const SCREEN_RECORDING_PERMISSION_DENIED =
  'Screen recording permission was denied. Please allow screen sharing in your browser settings and try again.'

