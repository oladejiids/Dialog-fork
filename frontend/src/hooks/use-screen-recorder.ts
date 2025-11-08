import { useState, useCallback, useEffect, useRef } from 'react'
import { useReactMediaRecorder } from 'react-media-recorder'
import {
  MIN_RECORDING_DURATION_BEFORE_ERROR_STOP,
  RESET_RECORDING_DELAY_MS
} from '@/constants/recording'

export interface ScreenRecorderReturn {
  status: 'idle' | 'acquiring_media' | 'recording' | 'paused' | 'stopped'
  isRecording: boolean
  isPaused: boolean
  duration: number
  startRecording: () => void
  stopRecording: () => void
  pauseRecording: () => void
  resumeRecording: () => void
  resetRecording: () => void
  error: string | null
  clearError: () => void
}

export interface ScreenRecorderOptions {
  microphoneEnabled?: boolean
  onStop?: (blob: Blob) => void
  onError?: (error: string) => void
  maxRecordingDuration?: number
}

export function useScreenRecorder(options: ScreenRecorderOptions = {}): ScreenRecorderReturn {
  const {
    microphoneEnabled = true,
    onStop,
    onError,
    maxRecordingDuration = 2 * 60 * 60 * 1000
  } = options

  const [error, setError] = useState<string | null>(null)
  const [duration, setDuration] = useState(0)
  const durationIntervalRef = useRef<number | null>(null)
  const startTimeRef = useRef<number | null>(null)
  const pausedDurationRef = useRef<number>(0)
  const pausedAtRef = useRef<number | null>(null)
  const skipOnStopRef = useRef<boolean>(false)
  const maxDurationTimerRef = useRef<number | null>(null)
  const maxDurationStartTimeRef = useRef<number | null>(null)
  const maxDurationPausedTimeRef = useRef<number>(0)
  const maxDurationPausedAtRef = useRef<number | null>(null)

  const {
    status: mediaRecorderStatus,
    startRecording: startMediaRecording,
    stopRecording: stopMediaRecording,
    pauseRecording: pauseMediaRecording,
    resumeRecording: resumeMediaRecording,
    error: mediaRecorderError
  } = useReactMediaRecorder({
    screen: true,
    audio: microphoneEnabled ? {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    } : false,
    video: true,
    onStop: (_blobUrl, blob) => {
      if (onStop && blob && !skipOnStopRef.current) {
        onStop(blob)
      }
      skipOnStopRef.current = false
    }
  })

  useEffect(() => {
    if (mediaRecorderError) {
      const errorMessage = typeof mediaRecorderError === 'string' ? mediaRecorderError : 'Recording error occurred'
      setError(errorMessage)
      
      if (onError) {
        onError(errorMessage)
      }
      
      if ((mediaRecorderStatus === 'recording' || mediaRecorderStatus === 'paused') && startTimeRef.current) {
        const recordingDuration = Date.now() - startTimeRef.current
        if (recordingDuration > MIN_RECORDING_DURATION_BEFORE_ERROR_STOP) {
          stopMediaRecording()
        }
      }
    } else {
      setError(null)
    }
  }, [mediaRecorderError, onError, mediaRecorderStatus, stopMediaRecording])

  useEffect(() => {
    if (mediaRecorderStatus === 'recording') {
      if (startTimeRef.current === null) {
        startTimeRef.current = Date.now()
        pausedDurationRef.current = 0
        pausedAtRef.current = null
        setDuration(0)
        
        if (maxRecordingDuration > 0) {
          maxDurationStartTimeRef.current = Date.now()
          maxDurationPausedTimeRef.current = 0
          maxDurationPausedAtRef.current = null
          
          const checkMaxDuration = () => {
            if (maxDurationStartTimeRef.current === null) return
            
            const now = Date.now()
            const elapsed = now - maxDurationStartTimeRef.current - maxDurationPausedTimeRef.current
            
            if (elapsed >= maxRecordingDuration) {
              stopMediaRecording()
            } else {
              const remaining = maxRecordingDuration - elapsed
              maxDurationTimerRef.current = window.setTimeout(checkMaxDuration, Math.min(remaining, 60000))
            }
          }
          
          maxDurationTimerRef.current = window.setTimeout(checkMaxDuration, Math.min(maxRecordingDuration, 60000))
        }
      }

      if (durationIntervalRef.current === null) {
        const updateDuration = () => {
          if (startTimeRef.current !== null && pausedAtRef.current === null) {
            const now = Date.now()
            const elapsed = Math.floor((now - startTimeRef.current - pausedDurationRef.current) / 1000)
            setDuration(Math.max(0, elapsed))
          }
        }
        
        updateDuration()
        durationIntervalRef.current = window.setInterval(updateDuration, 1000)
      }
      
      if (maxDurationPausedAtRef.current !== null && maxDurationStartTimeRef.current !== null) {
        const pauseDuration = Date.now() - maxDurationPausedAtRef.current
        maxDurationPausedTimeRef.current += pauseDuration
        maxDurationPausedAtRef.current = null
      }
    } else if (mediaRecorderStatus === 'paused') {
      if (startTimeRef.current !== null && pausedAtRef.current === null) {
        pausedAtRef.current = Date.now()
      }
      if (maxDurationStartTimeRef.current !== null && maxDurationPausedAtRef.current === null) {
        maxDurationPausedAtRef.current = Date.now()
      }
      if (durationIntervalRef.current !== null) {
        window.clearInterval(durationIntervalRef.current)
        durationIntervalRef.current = null
      }
    } else if (mediaRecorderStatus === 'idle' || mediaRecorderStatus === 'stopped') {
      if (durationIntervalRef.current !== null) {
        window.clearInterval(durationIntervalRef.current)
        durationIntervalRef.current = null
      }
      if (maxDurationTimerRef.current !== null) {
        window.clearTimeout(maxDurationTimerRef.current)
        maxDurationTimerRef.current = null
      }
      if (mediaRecorderStatus === 'idle') {
        setDuration(0)
        startTimeRef.current = null
        pausedDurationRef.current = 0
        pausedAtRef.current = null
        maxDurationStartTimeRef.current = null
        maxDurationPausedTimeRef.current = 0
        maxDurationPausedAtRef.current = null
      }
    } else if (mediaRecorderStatus === 'acquiring_media') {
      if (durationIntervalRef.current !== null) {
        window.clearInterval(durationIntervalRef.current)
        durationIntervalRef.current = null
      }
      if (maxDurationTimerRef.current !== null) {
        window.clearTimeout(maxDurationTimerRef.current)
        maxDurationTimerRef.current = null
      }
    }

    return () => {
      if (durationIntervalRef.current !== null) {
        window.clearInterval(durationIntervalRef.current)
        durationIntervalRef.current = null
      }
      if (maxDurationTimerRef.current !== null) {
        window.clearTimeout(maxDurationTimerRef.current)
        maxDurationTimerRef.current = null
      }
    }
  }, [mediaRecorderStatus, maxRecordingDuration, stopMediaRecording])

  useEffect(() => {
    if (mediaRecorderStatus === 'recording' && pausedAtRef.current !== null) {
      const pauseDuration = Date.now() - pausedAtRef.current
      pausedDurationRef.current += pauseDuration
      pausedAtRef.current = null
    }
  }, [mediaRecorderStatus])

  const status = mediaRecorderStatus === 'idle' ? 'idle' :
                 mediaRecorderStatus === 'acquiring_media' ? 'acquiring_media' :
                 mediaRecorderStatus === 'recording' ? 'recording' :
                 mediaRecorderStatus === 'paused' ? 'paused' : 'stopped'

  const startRecording = useCallback(() => {
    setError(null)
    startMediaRecording()
  }, [startMediaRecording])

  const stopRecording = useCallback(() => {
    stopMediaRecording()
  }, [stopMediaRecording])

  const pauseRecording = useCallback(() => {
    pauseMediaRecording()
  }, [pauseMediaRecording])

  const resumeRecording = useCallback(() => {
    resumeMediaRecording()
  }, [resumeMediaRecording])

  const resetRecording = useCallback(() => {
    skipOnStopRef.current = true
    
    if (durationIntervalRef.current !== null) {
      window.clearInterval(durationIntervalRef.current)
      durationIntervalRef.current = null
    }
    
    if (maxDurationTimerRef.current !== null) {
      window.clearTimeout(maxDurationTimerRef.current)
      maxDurationTimerRef.current = null
    }
    
    setDuration(0)
    startTimeRef.current = null
    pausedDurationRef.current = 0
    pausedAtRef.current = null
    maxDurationStartTimeRef.current = null
    maxDurationPausedTimeRef.current = 0
    maxDurationPausedAtRef.current = null
    setError(null)
    
    if (mediaRecorderStatus === 'recording' || mediaRecorderStatus === 'paused') {
      stopMediaRecording()
      setTimeout(() => {
        startMediaRecording()
      }, RESET_RECORDING_DELAY_MS)
    } else {
      startMediaRecording()
    }
  }, [mediaRecorderStatus, stopMediaRecording, startMediaRecording])

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  return {
    status,
    isRecording: status === 'recording',
    isPaused: status === 'paused',
    duration,
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    resetRecording,
    error,
    clearError
  }
}
