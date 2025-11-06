import { useState, useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Play, AlertCircle, X, Mic, MicOff, Pause, RotateCcw, Trash2, GripVertical, Square, ChevronDown, ChevronUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { useScreenRecorder } from '@/hooks/use-screen-recorder'
import {
  MAX_RECORDING_DURATION_MS,
  COUNTDOWN_DURATION_MS,
  DEFAULT_PADDING
} from '@/constants/recording'
import { RecordedVideoUploadModal } from '@/components/partials/recorded-video-upload-modal'
import { useControlPosition } from '@/hooks/use-control-position'
import { useDraggableControls } from '@/hooks/use-draggable-controls'
import { CountdownOverlay } from '@/components/partials/countdown-overlay'

interface ScreenRecorderProps {
  open: boolean
  onClose: () => void
  projectSlug?: string
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${m}:${String(s).padStart(2, '0')}`
}

export function ScreenRecorder({ open, onClose, projectSlug }: ScreenRecorderProps) {
  const [microphoneEnabled, setMicrophoneEnabled] = useState(true)
  const [showResetConfirm, setShowResetConfirm] = useState(false)
  const [showDeleteOptions, setShowDeleteOptions] = useState(false)
  const [countdownStartTime, setCountdownStartTime] = useState<number | null>(null)
  const [showCountdownOverlay, setShowCountdownOverlay] = useState(false)
  const [isControlsExpanded, setIsControlsExpanded] = useState(false)
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [showUploadModal, setShowUploadModal] = useState(false)
  
  const controlsRef = useRef<HTMLDivElement>(null)
  const { controlsPosition, setControlsPosition } = useControlPosition(open)
  
  const {
    handleDragStart,
    handleToggleControls,
    handleCollapsedMouseDown,
  } = useDraggableControls({
    controlsPosition,
    setControlsPosition,
    controlsRef,
    setIsControlsExpanded,
  })

  const {
    status,
    isRecording,
    isPaused,
    duration,
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    resetRecording,
    error,
    clearError,
  } = useScreenRecorder({
    microphoneEnabled,
    onStop: async (blob) => {
      setRecordedBlob(blob)
      setShowUploadModal(true)
    },
    onError: (errorMessage) => {
      console.error('Recording error:', errorMessage)
    },
    maxRecordingDuration: MAX_RECORDING_DURATION_MS,
  })

  useEffect(() => {
    if (!open) {
      setMicrophoneEnabled(true)
      setShowResetConfirm(false)
      setShowDeleteOptions(false)
      setCountdownStartTime(null)
      setShowCountdownOverlay(false)
      setIsControlsExpanded(false)
      setRecordedBlob(null)
      setShowUploadModal(false)
      clearError()
    }
  }, [open, clearError])

  useEffect(() => {
    if (status === 'recording' && countdownStartTime === null) {
      pauseRecording()
      setShowCountdownOverlay(true)
      setCountdownStartTime(Date.now() + COUNTDOWN_DURATION_MS)
    }
  }, [status, countdownStartTime, pauseRecording])

  const handleStart = useCallback(() => {
    clearError()
    startRecording()
  }, [clearError, startRecording])

  const handlePause = useCallback(() => {
    if (isPaused) {
      resumeRecording()
    } else {
      pauseRecording()
    }
  }, [isPaused, pauseRecording, resumeRecording])

  const handleStop = useCallback(() => {
    if (isRecording || isPaused) {
      stopRecording()
    }
  }, [isRecording, isPaused, stopRecording])

  const handleResetClick = useCallback(() => {
    setShowResetConfirm(true)
  }, [])

  const handleResetConfirm = useCallback(() => {
    setShowResetConfirm(false)
    setCountdownStartTime(null)
    setShowCountdownOverlay(false)
    resetRecording()
  }, [resetRecording])

  const handleDeleteClick = useCallback(() => {
    setShowDeleteOptions(true)
  }, [])

  const handleDeleteResume = useCallback(() => {
    setShowDeleteOptions(false)
  }, [])

  const handleDeleteCancel = useCallback(() => {
    setShowDeleteOptions(false)
    stopRecording()
    onClose()
  }, [stopRecording, onClose])

  const handleDeleteRestart = useCallback(() => {
    setShowDeleteOptions(false)
    setCountdownStartTime(null)
    setShowCountdownOverlay(false)
    resetRecording()
  }, [resetRecording])

  const handleClose = useCallback(() => {
    if (isRecording || isPaused) {
      if (!confirm('Recording is in progress. Do you want to stop and discard the recording?')) {
        return
      }
      stopRecording()
    }
    onClose()
  }, [isRecording, isPaused, stopRecording, onClose])

  const showSetup = (status === 'idle' || status === 'stopped') && open && !isRecording && !isPaused
  const showControls = (isRecording || isPaused) && open && !showCountdownOverlay && countdownStartTime !== null

  useEffect(() => {
    if (!showControls || !controlsPosition || !controlsRef.current) return

    const validatePosition = () => {
      const componentWidth = controlsRef.current?.offsetWidth || 240
      const componentHeight = controlsRef.current?.offsetHeight || 40
      const maxX = window.innerWidth - componentWidth - DEFAULT_PADDING
      const maxY = window.innerHeight - componentHeight - DEFAULT_PADDING

      if (controlsPosition.x + componentWidth > window.innerWidth - DEFAULT_PADDING) {
        const adjustedX = Math.max(DEFAULT_PADDING, maxX)
        setControlsPosition({ x: adjustedX, y: controlsPosition.y })
      }

      if (controlsPosition.y + componentHeight > window.innerHeight - DEFAULT_PADDING) {
        const adjustedY = Math.max(DEFAULT_PADDING, maxY)
        setControlsPosition({ x: controlsPosition.x, y: adjustedY })
      }
    }

    const timeoutId = setTimeout(validatePosition, 100)

    const handleResize = () => {
      validatePosition()
    }

    window.addEventListener('resize', handleResize)

    return () => {
      clearTimeout(timeoutId)
      window.removeEventListener('resize', handleResize)
    }
  }, [showControls, controlsPosition, setControlsPosition])

  const setupModal = showSetup ? (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={handleClose}
        aria-hidden="true"
      />
      <Card className="relative z-10 w-full max-w-md shadow-2xl">
        <CardHeader className="space-y-1 pb-4">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <CardTitle className="text-xl">Record Your Screen</CardTitle>
              <CardDescription>
                Capture your screen with optional microphone audio
              </CardDescription>
            </div>
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={handleClose} 
              className="h-8 w-8"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {error && (
            <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                <div className="flex-1 space-y-2">
                  <div className="font-medium text-destructive">Recording Error</div>
                  <p className="text-sm text-destructive/90">{error}</p>
                  <div className="flex gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        clearError()
                        handleStart()
                      }}
                      className="h-8 text-xs"
                    >
                      Retry
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={clearError}
                      className="h-8 text-xs"
                    >
                      Dismiss
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-4">
            <div className="space-y-3">
              <Label htmlFor="microphone-toggle" className="text-base font-medium">
                Audio Settings
              </Label>
              <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-4 transition-colors hover:bg-muted/50">
                <div className="flex items-center gap-3 flex-1">
                  {microphoneEnabled ? (
                    <Mic className="h-5 w-5 text-primary" />
                  ) : (
                    <MicOff className="h-5 w-5 text-muted-foreground" />
                  )}
                  <div className="flex-1">
                    <Label 
                      htmlFor="microphone-toggle" 
                      className="text-sm font-medium cursor-pointer"
                    >
                      Record microphone audio
                    </Label>
                    {microphoneEnabled && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Microphone permission will be requested
                      </p>
                    )}
                  </div>
                </div>
                <Switch
                  id="microphone-toggle"
                  checked={microphoneEnabled}
                  onCheckedChange={setMicrophoneEnabled}
                  disabled={status !== 'idle'}
                />
              </div>
            </div>
          </div>

          <Separator />

          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              onClick={handleClose}
              className="flex-1"
              disabled={false}
            >
              Cancel
            </Button>
            <Button
              onClick={handleStart}
              disabled={status !== 'idle'}
              className="flex-1"
            >
              <Play className="mr-2 h-4 w-4" />
              Start Recording
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  ) : null


  const recordingControls = showControls && controlsPosition ? (
    <div
      ref={controlsRef}
      className="fixed z-[70] inline-flex items-center gap-1 rounded-lg border bg-background/95 backdrop-blur-sm px-1.5 py-1.5 shadow-lg select-none transition-all duration-200"
      style={{
        left: `${Math.max(12, Math.min(controlsPosition.x, window.innerWidth - 240 - DEFAULT_PADDING))}px`,
        top: `${controlsPosition.y}px`,
        transform: 'none',
      }}
    >
      {!isControlsExpanded ? (
        <div 
          className="inline-flex items-center gap-1.5 cursor-pointer hover:opacity-80 transition-opacity"
          onClick={handleToggleControls}
          onMouseDown={handleCollapsedMouseDown}
          onTouchStart={handleCollapsedMouseDown}
        >
          <div className="h-2 w-2 rounded-full bg-destructive animate-pulse" />
          <span className="font-mono text-xs font-medium tabular-nums">
            {formatDuration(duration)}
          </span>
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </div>
      ) : (
        <>
          <div 
            className="inline-flex items-center cursor-grab active:cursor-grabbing"
      onMouseDown={handleDragStart}
      onTouchStart={handleDragStart}
    >
            <GripVertical className="h-3 w-3 text-muted-foreground" />
      </div>
          <div 
            className="inline-flex items-center gap-1 cursor-pointer hover:opacity-80 transition-opacity"
            onClick={handleToggleControls}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
          >
            <div className="h-2 w-2 rounded-full bg-destructive animate-pulse" />
            <span className="font-mono text-xs font-medium tabular-nums">
          {formatDuration(duration)}
        </span>
            <ChevronUp className="h-3 w-3 text-muted-foreground" />
      </div>
          <div className="h-4 w-px bg-border mx-0.5" />
      <Button
        variant="ghost"
        size="sm"
        onClick={handlePause}
            className="h-6 w-6 p-0 pointer-events-auto"
        aria-label={isPaused ? 'Resume recording' : 'Pause recording'}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        {isPaused ? (
              <Play className="h-3 w-3" />
        ) : (
              <Pause className="h-3 w-3" />
        )}
      </Button>
          <div className="h-4 w-px bg-border mx-0.5" />
      <Button
        variant="ghost"
        size="sm"
        onClick={handleStop}
            className="h-6 w-6 p-0 pointer-events-auto"
        aria-label="Stop recording"
        title="Stop recording and save"
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
            <Square className="h-3 w-3" />
      </Button>
          <div className="h-4 w-px bg-border mx-0.5" />
      <Button
        variant="ghost"
        size="sm"
        onClick={handleResetClick}
            className="h-6 w-6 p-0 pointer-events-auto"
        aria-label="Reset recording"
        title="Reset recording (discard and restart)"
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
            <RotateCcw className="h-3 w-3" />
      </Button>
          <div className="h-4 w-px bg-border mx-0.5" />
      <Button
        variant="ghost"
        size="sm"
        onClick={handleDeleteClick}
            className="h-6 w-6 p-0 pointer-events-auto"
        aria-label="Delete recording"
        title="Delete recording"
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
            <Trash2 className="h-3 w-3" />
      </Button>
        </>
      )}
    </div>
  ) : null

  const resetConfirmModal = showResetConfirm ? (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={() => setShowResetConfirm(false)}
        aria-hidden="true"
      />
      <Card className="relative z-10 w-full max-w-md shadow-2xl">
        <CardHeader className="space-y-1 pb-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-xl">Restart Recording?</CardTitle>
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={() => setShowResetConfirm(false)} 
              className="h-8 w-8"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Your current video progress will be lost. The recording will restart from zero.
          </p>
          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              onClick={() => setShowResetConfirm(false)}
              className="flex-1"
            >
              Cancel
            </Button>
            <Button
              onClick={handleResetConfirm}
              className="flex-1"
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              Restart Recording
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  ) : null

  const deleteOptionsModal = showDeleteOptions ? (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={() => setShowDeleteOptions(false)}
        aria-hidden="true"
      />
      <Card className="relative z-10 w-full max-w-md shadow-2xl">
        <CardHeader className="space-y-1 pb-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-xl">Cancel Recording?</CardTitle>
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={() => setShowDeleteOptions(false)} 
              className="h-8 w-8"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Your current video progress will be lost.
          </p>
          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              onClick={handleDeleteResume}
              className="flex-1"
            >
              Resume
            </Button>
            <Button
              variant="outline"
              onClick={handleDeleteRestart}
              className="flex-1"
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              Restart
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteCancel}
              className="flex-1"
            >
              Cancel Recording
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  ) : null

  const handleCountdownComplete = useCallback(() => {
    setShowCountdownOverlay(false)
    resumeRecording()
  }, [resumeRecording])

  if (typeof window === 'undefined') return null

  const uploadModal = showUploadModal && recordedBlob ? (
    <RecordedVideoUploadModal
      open={showUploadModal}
      onClose={() => {
        setShowUploadModal(false)
        setRecordedBlob(null)
        onClose()
      }}
      videoBlob={recordedBlob}
      defaultProjectSlug={projectSlug}
      onUploadComplete={() => {
        setShowUploadModal(false)
        setRecordedBlob(null)
        onClose()
        if (projectSlug) {
          window.location.reload()
        }
      }}
    />
  ) : null

  return (
    <>
      {setupModal && createPortal(setupModal, document.body)}
      {showCountdownOverlay && createPortal(
        <CountdownOverlay
          show={showCountdownOverlay}
          countdownStartTime={countdownStartTime}
          onComplete={handleCountdownComplete}
          resumeRecording={resumeRecording}
        />,
        document.body
      )}
      {recordingControls && createPortal(recordingControls, document.body)}
      {resetConfirmModal && createPortal(resetConfirmModal, document.body)}
      {deleteOptionsModal && createPortal(deleteOptionsModal, document.body)}
      {uploadModal && createPortal(uploadModal, document.body)}
    </>
  )
}
