import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Download, Captions, Gauge, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

type Caption = {
  id: string
  url: string
  language: string
  label: string
}

interface VideoPlayerProps {
  // Video source and metadata
  videoRef: React.RefObject<HTMLVideoElement | null>
  streamUrl?: string
  posterUrl?: string
  crossOrigin?: 'anonymous' | 'use-credentials'
  
  // Video state
  isProcessing?: boolean
  hasStream?: boolean
  playbackError?: string | null
  
  // Captions
  captions?: Caption[]
  
  // Download URL
  downloadUrl?: string
  
  // Event handlers
  onPlay?: () => void
  onPause?: () => void
  onSeeking?: () => void
  onSeeked?: () => void
  onRateChange?: () => void
  onError?: () => void
  onLoadedData?: () => void
  onCanPlay?: () => void
  
  // Optional overlay messages
  processingMessage?: string
  processingSubMessage?: string
  noStreamMessage?: string
  noStreamSubMessage?: string
  
  // Custom action buttons in controls bar
  children?: React.ReactNode
}

export function VideoPlayer({
  videoRef,
  streamUrl,
  posterUrl,
  crossOrigin,
  isProcessing = false,
  hasStream = true,
  playbackError = null,
  captions = [],
  downloadUrl,
  onPlay,
  onPause,
  onSeeking,
  onSeeked,
  onRateChange,
  onError,
  onLoadedData,
  onCanPlay,
  processingMessage = "Processing video…",
  processingSubMessage = "We'll refresh every 5 seconds.",
  noStreamMessage = "Streaming isn't available yet.",
  noStreamSubMessage,
  children,
}: VideoPlayerProps) {
  const [ccOn, setCcOn] = useState(true)
  const [playback, setPlayback] = useState(1)
  const [isBuffering, setIsBuffering] = useState(false)
  const bufferingTimeoutRef = useRef<number | null>(null)

  // Enable captions by default if they are available
  useEffect(() => {
    if (captions.length > 0) {
      setCcOn(true)
    } else {
      setCcOn(false)
    }
  }, [captions.length])

  // Apply playback rate and caption state
  useEffect(() => {
    const el = videoRef.current
    if (el) {
      el.playbackRate = playback
      const tracks = el.textTracks
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].mode = ccOn ? 'showing' : 'disabled'
      }
    }
  }, [playback, ccOn, captions.length, videoRef])

  // Clear buffering state when video changes
  useEffect(() => {
    setIsBuffering(false)
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
      bufferingTimeoutRef.current = null
    }
  }, [streamUrl])

  // Cleanup buffering timeout on unmount
  useEffect(() => {
    return () => {
      if (bufferingTimeoutRef.current) {
        window.clearTimeout(bufferingTimeoutRef.current)
      }
    }
  }, [])

  const handleWaiting = useCallback(() => {
    // Only show buffering if video is actually paused
    // Don't show buffering spinner if video is actively playing (too distracting)
    if (videoRef.current && videoRef.current.paused) {
      setIsBuffering(true)
    }
    
    // Note: Parent component's onPause handler will be called by the video element
    // which will handle pausing the watch tracker
  }, [videoRef])

  const handlePlaying = useCallback(() => {
    // Clear buffering when video starts playing
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
      bufferingTimeoutRef.current = null
    }
    setIsBuffering(false)
    
    // Note: Parent component's onPlay handler will be called by the video element
    // which will handle resuming the watch tracker
  }, [])

  const handleStalled = useCallback(() => {
    // Only show buffering if video is actually paused
    // Don't show buffering spinner if video is actively playing (too distracting)
    if (videoRef.current && videoRef.current.paused) {
      setIsBuffering(true)
    }

    // Note: Parent component's onPause handler should handle pausing watch tracker

    // Clear any existing timeout
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
    }
    
    // Only show error after 15 seconds of buffering (and only if paused)
    bufferingTimeoutRef.current = window.setTimeout(() => {
      if (videoRef.current && videoRef.current.paused) {
        setIsBuffering(false)
        if (onError) {
          onError()
        }
      }
    }, 15000)
  }, [videoRef, onError])

  const handleVideoError = useCallback(() => {
    const mediaError = videoRef.current?.error
    if (!mediaError) return

    // Network errors should show buffering instead of error (but only if paused)
    if (mediaError.code === mediaError.MEDIA_ERR_NETWORK) {
      // Only show buffering if video is paused (don't distract during playback)
      if (videoRef.current && videoRef.current.paused) {
        setIsBuffering(true)
      }
      
      // Clear any existing timeout
      if (bufferingTimeoutRef.current) {
        window.clearTimeout(bufferingTimeoutRef.current)
      }
      
      // Only show error after 15 seconds of buffering (and only if paused)
      bufferingTimeoutRef.current = window.setTimeout(() => {
        if (videoRef.current && videoRef.current.paused) {
          setIsBuffering(false)
          if (onError) {
            onError()
          }
        }
      }, 15000)
      return
    }

    // For other errors, call the error handler immediately
    setIsBuffering(false)
    if (onError) {
      onError()
    }
  }, [videoRef, onError])

  const handlePlaybackRecovered = useCallback(() => {
    // Clear any buffering timeouts
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
      bufferingTimeoutRef.current = null
    }
    setIsBuffering(false)
    
    if (onLoadedData) {
      onLoadedData()
    }
  }, [onLoadedData])

  const handleCanPlay = useCallback(() => {
    if (onCanPlay) {
      onCanPlay()
    }
  }, [onCanPlay])

  return (
    <div className="w-full overflow-hidden rounded-lg border bg-muted/40">
      <div className="relative aspect-video bg-black">
        <video
          ref={videoRef}
          className="h-full w-full"
          controls={!isProcessing && hasStream && !isBuffering}
          poster={posterUrl}
          preload="metadata"
          playsInline
          onPlay={onPlay}
          onPause={onPause}
          onSeeking={onSeeking}
          onSeeked={onSeeked}
          onRateChange={onRateChange}
          onError={handleVideoError}
          onLoadedData={handlePlaybackRecovered}
          onCanPlay={handleCanPlay}
          onStalled={handleStalled}
          onWaiting={handleWaiting}
          onPlaying={handlePlaying}
          crossOrigin={crossOrigin}
          src={streamUrl}
        >
          {/* Add caption tracks from API */}
          {captions.map((caption, index) => (
            <track
              key={caption.id}
              kind="captions"
              src={caption.url}
              srcLang={caption.language}
              label={caption.label}
              default={ccOn && index === 0}
            />
          ))}
          Your browser does not support the video tag. You can download the video instead.
        </video>
        
        {/* Processing overlay */}
        {!isProcessing && !hasStream && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 p-4 text-center text-white">
            <div className="text-sm font-semibold">{noStreamMessage}</div>
            {noStreamSubMessage && (
              <div className="text-xs text-white/80">
                {noStreamSubMessage}
              </div>
            )}
          </div>
        )}
        
        {isProcessing && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-center text-white">
            <Loader2 className="size-10 animate-spin" />
            <div className="text-sm font-medium">{processingMessage}</div>
            {processingSubMessage && (
              <div className="text-xs text-white/80">{processingSubMessage}</div>
            )}
          </div>
        )}
        
        {/* Buffering overlay */}
        {!isProcessing && isBuffering && !playbackError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50 text-center text-white">
            <Loader2 className="size-10 animate-spin" />
            <div className="text-sm font-medium">Buffering…</div>
          </div>
        )}
        
        {/* Error overlay */}
        {!isProcessing && playbackError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 p-4 text-center text-white">
            <div className="text-sm font-semibold">{playbackError}</div>
            {downloadUrl && (
              <Button size="sm" variant="secondary" asChild>
                <a href={downloadUrl} download rel="noopener noreferrer">
                  <Download className="mr-2 size-4" /> Download video
                </a>
              </Button>
            )}
          </div>
        )}
      </div>
      
      {/* Controls bar */}
      <div className="flex flex-wrap items-center gap-2 border-t bg-card/60 p-2 text-xs">
        {/* Left: icon-only controls */}
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant={ccOn ? 'default' : 'outline'}
            onClick={() => setCcOn(v => !v)}
            title={captions.length === 0 ? 'No captions available' : (ccOn ? 'Captions On' : 'Captions Off')}
            aria-label="Toggle captions"
            disabled={captions.length === 0}
          >
            <Captions className="size-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="outline" title="Playback speed" aria-label="Playback speed">
                <Gauge className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-32">
              {[0.5, 1, 1.5, 2, 3, 4, 8].map((s) => (
                <DropdownMenuItem key={s} onClick={() => setPlayback(s)}>
                  {playback === s ? <Check className="mr-2 size-4" /> : <span className="mr-6" />}
                  <span>{s}x</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        
        {/* Right: custom action buttons */}
        <div className="ml-auto flex items-center gap-2">
          {children}
        </div>
      </div>
    </div>
  )
}
