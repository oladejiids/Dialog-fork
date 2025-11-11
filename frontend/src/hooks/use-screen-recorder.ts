import { useState, useCallback, useEffect, useRef } from 'react'
import {
  RESET_RECORDING_DELAY_MS,
  SCREEN_RECORDING_NOT_SUPPORTED_BROWSER,
  SCREEN_RECORDING_API_ERROR,
  SCREEN_RECORDING_PERMISSION_DENIED,
} from '@/constants/recording'
import {
  getMicrophoneAudioStream,
  combineVideoAndAudio,
  stopStreams,
  supportsSystemAudio,
  mixAudioTracks,
} from '@/lib/audio-stream-utils'
import { supportsScreenRecording, getScreenRecordingSupportInfo } from '@/lib/device-utils'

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
  isSupported: boolean
  supportInfo: ReturnType<typeof getScreenRecordingSupportInfo>
}

export interface ScreenRecorderOptions {
  microphoneEnabled?: boolean
  systemAudioEnabled?: boolean
  onStop?: (blob: Blob) => void
  onError?: (error: string) => void
  maxRecordingDuration?: number
}

export function useScreenRecorder(options: ScreenRecorderOptions = {}): ScreenRecorderReturn {
  const {
    microphoneEnabled = false,
    systemAudioEnabled = false,
    onStop,
    onError,
    maxRecordingDuration = 2 * 60 * 60 * 1000
  } = options

  const [status, setStatus] = useState<'idle' | 'acquiring_media' | 'recording' | 'paused' | 'stopped'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [duration, setDuration] = useState(0)
  
  const screenStreamRef = useRef<MediaStream | null>(null)
  const systemAudioStreamRef = useRef<MediaStream | null>(null)
  const microphoneAudioStreamRef = useRef<MediaStream | null>(null)
  const combinedStreamRef = useRef<MediaStream | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordedChunksRef = useRef<Blob[]>([])
  
  const durationIntervalRef = useRef<number | null>(null)
  const startTimeRef = useRef<number | null>(null)
  const pausedDurationRef = useRef<number>(0)
  const pausedAtRef = useRef<number | null>(null)
  const skipOnStopRef = useRef<boolean>(false)
  const maxDurationTimerRef = useRef<number | null>(null)
  const maxDurationStartTimeRef = useRef<number | null>(null)
  const maxDurationPausedTimeRef = useRef<number>(0)
  const maxDurationPausedAtRef = useRef<number | null>(null)

  const cleanupStreams = useCallback(() => {
    stopStreams([
      screenStreamRef.current,
      systemAudioStreamRef.current,
      microphoneAudioStreamRef.current,
      combinedStreamRef.current,
    ])
    screenStreamRef.current = null
    systemAudioStreamRef.current = null
    microphoneAudioStreamRef.current = null
    combinedStreamRef.current = null
  }, [])

  useEffect(() => {
    return () => {
      cleanupStreams()
    }
  }, [cleanupStreams])

  useEffect(() => {
    if (status === 'recording') {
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
              stopRecording()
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
    } else if (status === 'paused') {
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
    } else if (status === 'idle' || status === 'stopped') {
      if (durationIntervalRef.current !== null) {
        window.clearInterval(durationIntervalRef.current)
        durationIntervalRef.current = null
      }
      if (maxDurationTimerRef.current !== null) {
        window.clearTimeout(maxDurationTimerRef.current)
        maxDurationTimerRef.current = null
      }
      if (status === 'idle') {
        setDuration(0)
        startTimeRef.current = null
        pausedDurationRef.current = 0
        pausedAtRef.current = null
        maxDurationStartTimeRef.current = null
        maxDurationPausedTimeRef.current = 0
        maxDurationPausedAtRef.current = null
      }
    } else if (status === 'acquiring_media') {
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
  }, [status, maxRecordingDuration])

  useEffect(() => {
    if (status === 'recording' && pausedAtRef.current !== null) {
      const pauseDuration = Date.now() - pausedAtRef.current
      pausedDurationRef.current += pauseDuration
      pausedAtRef.current = null
    }
  }, [status])

  const startRecording = useCallback(async () => {
    setError(null)
    setStatus('acquiring_media')

    try {
      const supportInfo = getScreenRecordingSupportInfo()
      if (!supportInfo.supported) {
        const errorMessage = supportInfo.message || SCREEN_RECORDING_API_ERROR
        setError(errorMessage)
        setStatus('stopped')
        if (onError) {
          onError(errorMessage)
        }
        return
      }

      if (systemAudioEnabled && !supportsSystemAudio()) {
        throw new Error('System audio is not supported in this browser. Please use Chrome or Edge.')
      }

      let screenStream: MediaStream
      try {
        screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: systemAudioEnabled,
        })
      } catch (displayMediaError: any) {
        console.error('[ScreenRecorder] getDisplayMedia error:', displayMediaError)
        
        let errorMessage = SCREEN_RECORDING_API_ERROR
        if (displayMediaError.name === 'NotAllowedError' || displayMediaError.name === 'PermissionDeniedError') {
          errorMessage = SCREEN_RECORDING_PERMISSION_DENIED
        } else if (displayMediaError.name === 'NotSupportedError' || displayMediaError.name === 'NotFoundError') {
          errorMessage = SCREEN_RECORDING_NOT_SUPPORTED_BROWSER
        } else if (displayMediaError.message) {
          errorMessage = displayMediaError.message
        }

        setError(errorMessage)
        setStatus('stopped')
        if (onError) {
          onError(errorMessage)
        }
        cleanupStreams()
        return
      }

      screenStreamRef.current = screenStream

      let systemAudioStream: MediaStream | null = null
      if (systemAudioEnabled) {
        const systemAudioTracks = screenStream.getAudioTracks()
        if (systemAudioTracks.length > 0) {
          systemAudioStream = new MediaStream(systemAudioTracks)
          systemAudioStreamRef.current = systemAudioStream
        } else {
          console.warn('System audio was requested but not provided. User may not have checked "Share system audio".')
        }
      }

      let microphoneStream: MediaStream | null = null
      if (microphoneEnabled) {
        try {
          microphoneStream = await getMicrophoneAudioStream(true)
          if (microphoneStream) {
            microphoneAudioStreamRef.current = microphoneStream
          }
        } catch (micError) {
          console.error('[ScreenRecorder] Failed to get microphone stream:', micError)
          if (!systemAudioStream) {
            throw new Error('Failed to get microphone audio. Please check microphone permissions.')
          }
        }
      }

      console.log('[ScreenRecorder] Collecting audio tracks for mixing...')
      const audioTracks: Array<{ track: MediaStreamTrack; isSystemAudio: boolean }> = []
      
      if (systemAudioStream) {
        const systemTracks = systemAudioStream.getAudioTracks()
        console.log('[ScreenRecorder] System audio stream has', systemTracks.length, 'tracks')
        systemTracks.forEach((track) => {
          console.log('[ScreenRecorder] Adding system audio track:', {
            id: track.id,
            label: track.label,
            enabled: track.enabled,
            muted: track.muted,
          })
          audioTracks.push({ track, isSystemAudio: true })
        })
      } else {
        console.log('[ScreenRecorder] No system audio stream available')
      }
      
      if (microphoneStream) {
        const micTracks = microphoneStream.getAudioTracks()
        console.log('[ScreenRecorder] Microphone stream has', micTracks.length, 'tracks')
        micTracks.forEach((track) => {
          console.log('[ScreenRecorder] Adding microphone track:', {
            id: track.id,
            label: track.label,
            enabled: track.enabled,
            muted: track.muted,
          })
          audioTracks.push({ track, isSystemAudio: false })
        })
      } else {
        console.log('[ScreenRecorder] No microphone stream available')
      }

      console.log('[ScreenRecorder] Total audio tracks collected:', audioTracks.length)
      console.log('[ScreenRecorder] Track breakdown:', {
        system: audioTracks.filter(t => t.isSystemAudio).length,
        microphone: audioTracks.filter(t => !t.isSystemAudio).length,
      })

      let mixedAudioStream: MediaStream | null = null
      if (audioTracks.length > 0) {
        try {
          console.log('[ScreenRecorder] Calling mixAudioTracks...')
          mixedAudioStream = await mixAudioTracks(audioTracks)
          console.log('[ScreenRecorder] mixAudioTracks completed successfully')
          
          if (mixedAudioStream) {
            const mixedTracks = mixedAudioStream.getAudioTracks()
            console.log('[ScreenRecorder] Mixed audio stream has', mixedTracks.length, 'tracks')
            mixedTracks.forEach((track, index) => {
              console.log(`[ScreenRecorder] Mixed audio track ${index}:`, {
                id: track.id,
                label: track.label,
                enabled: track.enabled,
                muted: track.muted,
                readyState: track.readyState,
              })
            })
          }
        } catch (mixError) {
          console.error('[ScreenRecorder] Failed to mix audio tracks:', mixError)
          const trackArray = audioTracks.map(item => item.track)
          mixedAudioStream = new MediaStream(trackArray)
          console.log('[ScreenRecorder] Using fallback: simple track combination')
        }
      } else {
        console.log('[ScreenRecorder] No audio tracks to mix')
      }

      const videoOnlyStream = new MediaStream(screenStream.getVideoTracks())
      console.log('[ScreenRecorder] Video stream has', videoOnlyStream.getVideoTracks().length, 'tracks')
      
      const combinedStream = mixedAudioStream
        ? combineVideoAndAudio(videoOnlyStream, mixedAudioStream)
        : videoOnlyStream
      
      console.log('[ScreenRecorder] Final combined stream has', combinedStream.getTracks().length, 'tracks')

      combinedStreamRef.current = combinedStream

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : 'video/mp4'

      console.log('[ScreenRecorder] Creating MediaRecorder with:', {
        mimeType,
        videoTracks: combinedStream.getVideoTracks().length,
        audioTracks: combinedStream.getAudioTracks().length,
        audioBitsPerSecond: audioTracks.length > 0 ? 128000 : undefined,
      })

      const combinedAudioTracks = combinedStream.getAudioTracks()
      combinedAudioTracks.forEach((track, index) => {
        console.log(`[ScreenRecorder] Combined stream audio track ${index} (before MediaRecorder):`, {
          id: track.id,
          label: track.label,
          enabled: track.enabled,
          muted: track.muted,
          readyState: track.readyState,
          settings: track.getSettings(),
        })
      })

      const mediaRecorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 2500000,
        ...(audioTracks.length > 0 && { audioBitsPerSecond: 128000 }),
      })

      console.log('[ScreenRecorder] MediaRecorder created:', {
        state: mediaRecorder.state,
        mimeType: mediaRecorder.mimeType,
        videoBitsPerSecond: mediaRecorder.videoBitsPerSecond,
        audioBitsPerSecond: mediaRecorder.audioBitsPerSecond,
      })

      recordedChunksRef.current = []

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          console.log('[ScreenRecorder] Data available:', {
            size: event.data.size,
            type: event.data.type,
            chunks: recordedChunksRef.current.length + 1,
          })
          recordedChunksRef.current.push(event.data)
        }
      }

      mediaRecorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: mimeType })
        if (onStop && blob && !skipOnStopRef.current) {
          onStop(blob)
        }
        skipOnStopRef.current = false
        cleanupStreams()
        setStatus('stopped')
      }

      mediaRecorder.onerror = () => {
        const errorMessage = 'Recording error occurred'
        setError(errorMessage)
        if (onError) {
          onError(errorMessage)
        }
        cleanupStreams()
        setStatus('stopped')
      }

      screenStream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          if (mediaRecorderRef.current && 
              (mediaRecorderRef.current.state === 'recording' || mediaRecorderRef.current.state === 'paused')) {
            mediaRecorderRef.current.stop()
            cleanupStreams()
          }
        }
      })

      mediaRecorderRef.current = mediaRecorder
      console.log('[ScreenRecorder] Starting MediaRecorder...')
      console.log('[ScreenRecorder] Stream state before start:', {
        videoTracks: combinedStream.getVideoTracks().map(t => ({
          id: t.id,
          enabled: t.enabled,
          muted: t.muted,
          readyState: t.readyState,
        })),
        audioTracks: combinedStream.getAudioTracks().map(t => ({
          id: t.id,
          enabled: t.enabled,
          muted: t.muted,
          readyState: t.readyState,
          settings: t.getSettings(),
        })),
      })
      mediaRecorder.start(1000)
      console.log('[ScreenRecorder] MediaRecorder started, state:', mediaRecorder.state)
      setStatus('recording')
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to start recording'
      setError(errorMessage)
      if (onError) {
        onError(errorMessage)
      }
      cleanupStreams()
      setStatus('idle')
    }
  }, [microphoneEnabled, systemAudioEnabled, onStop, onError, cleanupStreams])

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && status !== 'stopped') {
      if (status === 'recording' || status === 'paused') {
        mediaRecorderRef.current.stop()
      }
    }
    cleanupStreams()
  }, [status, cleanupStreams])

  const pauseRecording = useCallback(() => {
    if (mediaRecorderRef.current && status === 'recording') {
      mediaRecorderRef.current.pause()
      setStatus('paused')
    }
  }, [status])

  const resumeRecording = useCallback(() => {
    if (mediaRecorderRef.current && status === 'paused') {
      mediaRecorderRef.current.resume()
      setStatus('recording')
    }
  }, [status])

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
    
    if (status === 'recording' || status === 'paused') {
      stopRecording()
      setTimeout(() => {
        startRecording()
      }, RESET_RECORDING_DELAY_MS)
    } else {
      startRecording()
    }
  }, [status, stopRecording, startRecording])

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  const supportInfo = getScreenRecordingSupportInfo()
  const isSupported = supportsScreenRecording()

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
    clearError,
    isSupported,
    supportInfo,
  }
}
