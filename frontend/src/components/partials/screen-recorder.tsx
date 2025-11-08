import { useState, useCallback, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Play, AlertCircle, X, Mic, MicOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { useScreenRecorder } from '@/hooks/use-screen-recorder'
import {
  MAX_RECORDING_DURATION_MS,
  COUNTDOWN_DURATION_MS
} from '@/constants/recording'
import { RecordingModal } from '@/components/partials/recording-modal'
import { CountdownOverlay } from '@/components/partials/countdown-overlay'

interface ScreenRecorderProps {
  open: boolean
  onClose: () => void
  projectSlug?: string
}

export function ScreenRecorder({ open, onClose, projectSlug }: ScreenRecorderProps) {
  const [microphoneEnabled, setMicrophoneEnabled] = useState(true)
  const [countdownStartTime, setCountdownStartTime] = useState<number | null>(null)
  const [showCountdownOverlay, setShowCountdownOverlay] = useState(false)
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)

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
    },
    onError: (errorMessage) => {
      console.error('Recording error:', errorMessage)
    },
    maxRecordingDuration: MAX_RECORDING_DURATION_MS,
  })

  useEffect(() => {
    if (!open) {
      setMicrophoneEnabled(true)
      setCountdownStartTime(null)
      setShowCountdownOverlay(false)
      setRecordedBlob(null)
      clearError()
    }
  }, [open, clearError])

  useEffect(() => {
    // When recording starts, immediately pause it and show countdown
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

  const handleReset = useCallback(() => {
    setCountdownStartTime(null)
    setShowCountdownOverlay(false)
    resetRecording()
  }, [resetRecording])

  const handleDelete = useCallback(() => {
    stopRecording()
    setRecordedBlob(null)
    onClose()
  }, [stopRecording, onClose])

  const handleClose = useCallback(() => {
    if (isRecording || isPaused) {
      if (!confirm('Recording is in progress. Do you want to stop and discard the recording?')) {
        return
      }
      stopRecording()
    }
    onClose()
  }, [isRecording, isPaused, stopRecording, onClose])

  const showSetup = (status === 'idle' || status === 'stopped') && open && !isRecording && !isPaused && !recordedBlob
  // Show RecordingModal immediately when recording starts (after countdown completes)
  const showRecordingModal = (isRecording || isPaused || recordedBlob !== null) && open && !showCountdownOverlay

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


  const handleCountdownComplete = useCallback(() => {
    setShowCountdownOverlay(false)
    resumeRecording()
    // RecordingModal will show automatically when isRecording becomes true
  }, [resumeRecording])

  const handleRecordingModalClose = useCallback(() => {
    if (isRecording || isPaused) {
      // If recording is active, stop it first
      stopRecording()
      return
    }
    // If recording is stopped, close modal and reset
    setRecordedBlob(null)
    onClose()
  }, [isRecording, isPaused, stopRecording, onClose])

  const handleUploadComplete = useCallback((_videoId: string) => {
    setRecordedBlob(null)
    onClose()
  }, [onClose])

  if (typeof window === 'undefined') return null

  return (
    <>
      {setupModal && createPortal(setupModal, document.body)}
      {showCountdownOverlay && createPortal(
        <CountdownOverlay
          show={showCountdownOverlay}
          countdownStartTime={countdownStartTime}
          onComplete={handleCountdownComplete}
        />,
        document.body
      )}
      {showRecordingModal && (
        <RecordingModal
          open={showRecordingModal}
          onClose={handleRecordingModalClose}
          isRecording={isRecording}
          isPaused={isPaused}
          duration={duration}
          videoBlob={recordedBlob}
          onStop={stopRecording}
          onPause={pauseRecording}
          onResume={resumeRecording}
          onReset={handleReset}
          onDelete={handleDelete}
          defaultProjectSlug={projectSlug}
          onUploadComplete={handleUploadComplete}
          blockNavigation={isRecording || isPaused}
        />
      )}
    </>
  )
}
