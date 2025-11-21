import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Download, Captions, Gauge, Check, Settings } from 'lucide-react'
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
  
  // Available video qualities (e.g., { "1080p": {...}, "720p": {...}, "original": {...} })
  availableQualities?: Record<string, { streamUrl: string; downloadUrl: string; resolution?: string }>
  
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
  availableQualities,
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
  const [qualityMode, setQualityMode] = useState<'auto' | 'manual'>('auto')
  const bufferingTimeoutRef = useRef<number | null>(null)
  
  // Get supported resolutions from ENV (comma-separated), default to "1080p,720p,480p,original"
  const supportedResolutions = useMemo(() => {
    return (import.meta.env.VITE_VIDEO_TARGET_RESOLUTIONS as string | undefined)?.split(',').map(q => q.trim()) || ['1080p', '720p', '480p', 'original']
  }, [])
  
  // Filter available qualities to only show supported ones, in the order defined by supportedResolutions
  const filteredQualities = useMemo(() => {
    return supportedResolutions
      .filter(quality => availableQualities?.[quality])
      .map(quality => ({ key: quality, ...availableQualities![quality] }))
  }, [supportedResolutions, availableQualities])
  
  const autoQuality = useMemo(() => {
    return filteredQualities.find(q => q.key === '1080p')?.key || filteredQualities[0]?.key
  }, [filteredQualities])

  const [selectedQuality, setSelectedQuality] = useState(() => autoQuality)

  // Keep auto mode synced with preferred quality when new renditions arrive
  useEffect(() => {
    if (qualityMode === 'auto') {
      setSelectedQuality(autoQuality)
    }
  }, [autoQuality, qualityMode])

  // Fall back to auto if the manually selected rendition disappears
  useEffect(() => {
    if (qualityMode === 'manual' && selectedQuality && !availableQualities?.[selectedQuality]) {
      setQualityMode('auto')
    }
  }, [qualityMode, selectedQuality, availableQualities])

  const effectiveQuality = qualityMode === 'auto' ? (autoQuality || selectedQuality) : selectedQuality
  
  // Get current quality's stream URL
  const currentStreamUrl = (effectiveQuality && availableQualities?.[effectiveQuality]?.streamUrl) || streamUrl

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

  // Cleanup buffering timeout on unmount
  useEffect(() => {
    return () => {
      if (bufferingTimeoutRef.current) {
        window.clearTimeout(bufferingTimeoutRef.current)
      }
    }
  }, [])

  const handleStalled = useCallback(() => {
    // Clear any existing timeout
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
    }
    
    // Show error after 15 seconds of stalling
    bufferingTimeoutRef.current = window.setTimeout(() => {
      if (onError) {
        onError()
      }
    }, 15000)
  }, [onError])

  const handlePlaying = useCallback(() => {
    // Clear buffering timeout when video starts playing
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
      bufferingTimeoutRef.current = null
    }
  }, [])

  const handleVideoError = useCallback(() => {
    const mediaError = videoRef.current?.error
    if (!mediaError) return

    // Network errors might recover, wait 15 seconds before showing error
    if (mediaError.code === mediaError.MEDIA_ERR_NETWORK) {
      if (bufferingTimeoutRef.current) {
        window.clearTimeout(bufferingTimeoutRef.current)
      }
      
      bufferingTimeoutRef.current = window.setTimeout(() => {
        if (onError) {
          onError()
        }
      }, 15000)
      return
    }

    // For other errors, call the error handler immediately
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
    
    if (onLoadedData) {
      onLoadedData()
    }
  }, [onLoadedData])

  const handleCanPlay = useCallback(() => {
    if (onCanPlay) {
      onCanPlay()
    }
  }, [onCanPlay])
  
  // Handle quality change with position preservation
  const handleQualityChange = useCallback((newQuality: string) => {
    const video = videoRef.current
    if (!video || !availableQualities?.[newQuality]) return
    
    // Save current state
    const currentTime = video.currentTime
    const wasPaused = video.paused
    
    // Update quality
    setQualityMode('manual')
    setSelectedQuality(newQuality)
    
    // Wait for source to update, then restore position
    setTimeout(() => {
      if (video && !isNaN(currentTime)) {
        video.currentTime = currentTime
        if (!wasPaused) {
          video.play().catch(() => {
            // Ignore play errors during quality switch
          })
        }
      }
    }, 100)
  }, [videoRef, availableQualities])

  return (
    <div className="w-full overflow-hidden rounded-lg border bg-muted/40">
      <div className="relative aspect-video bg-black">
        <video
          ref={videoRef}
          className="h-full w-full"
          controls={!isProcessing && hasStream}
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
          onPlaying={handlePlaying}
          crossOrigin={crossOrigin}
          src={currentStreamUrl}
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
          {filteredQualities.length > 0 && (
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant={qualityMode === 'auto' ? 'default' : 'outline'}
                onClick={() => setQualityMode('auto')}
                title="Automatically choose the best quality"
                aria-pressed={qualityMode === 'auto'}
              >
                Auto
              </Button>
              {filteredQualities.length > 1 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant={qualityMode === 'manual' ? 'default' : 'outline'}
                      title="Select a specific quality"
                      aria-label="Quality settings"
                    >
                      <Settings className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-36">
                    {filteredQualities.map((q) => (
                      <DropdownMenuItem key={q.key} onClick={() => handleQualityChange(q.key)}>
                        {qualityMode === 'manual' && selectedQuality === q.key ? (
                          <Check className="mr-2 size-4" />
                        ) : (
                          <span className="mr-6" />
                        )}
                        <span>{q.resolution || q.key}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>
        
        {/* Right: custom action buttons */}
        <div className="ml-auto flex items-center gap-2">
          {children}
        </div>
      </div>
    </div>
  )
}
