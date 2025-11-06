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
 * Default padding for UI components (in pixels)
 */
export const DEFAULT_PADDING = 24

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

