import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Download, Captions, Gauge, Check, Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

// Dynamic imports for media libraries (reduces initial bundle size)
type Hls = typeof import('hls.js').default
type MediaPlayerClass = import('dashjs').MediaPlayerClass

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
  hlsManifestUrl?: string
  dashManifestUrl?: string
  posterUrl?: string
  
  // Video state (raw from backend)
  videoState?: string // 'processing', 'transcoding', 'ready', etc.
  
  // Captions
  captions?: Caption[]
  
  // Download URL
  downloadUrl?: string
  
  // Available video qualities (e.g., { "auto": {...}, "1080p": {...}, "720p": {...}, "original": {...} })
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
  showTranscodingBanner?: boolean // Show banner below player when transcoding
  
  // Custom action buttons in controls bar
  children?: React.ReactNode
}

export function VideoPlayer({
  videoRef,
  streamUrl,
  hlsManifestUrl,
  dashManifestUrl,
  posterUrl,
  videoState,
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
  showTranscodingBanner = false,
  children,
}: VideoPlayerProps) {
  const [ccOn, setCcOn] = useState(true)
  const [playback, setPlayback] = useState(1)
  const bufferingTimeoutRef = useRef<number | null>(null)
  const [adaptiveDisabled, setAdaptiveDisabled] = useState(false)
  const [playbackError, setPlaybackError] = useState<string | null>(null)
  
  // Compute cross-origin attribute based on source URLs
  const crossOrigin = useMemo(() => {
    const candidateSource = streamUrl ?? hlsManifestUrl ?? dashManifestUrl
    if (!candidateSource) return undefined
    // Use 'use-credentials' for cross-origin requests to include credentials
    return candidateSource.startsWith('http') ? 'use-credentials' : undefined
  }, [streamUrl, hlsManifestUrl, dashManifestUrl])
  
  // Compute processing and transcoding states from video state and available streams
  const hasAdaptiveStreams = Boolean(hlsManifestUrl || dashManifestUrl)
  const hasStreamSource = Boolean(streamUrl || hasAdaptiveStreams)
  
  const isProcessing = useMemo(() => {
    // Check if backend says it's explicitly in "processing" state (not transcoding)
    const backendProcessing = videoState && videoState.toLowerCase() === 'processing'
    if (backendProcessing) {
      return true
    }
    
    // Check if it's in transcoding state - this means original is available for playback
    const isTranscodingState = videoState && videoState.toLowerCase() === 'transcoding'
    if (isTranscodingState) {
      return false // Original video is playable during transcoding
    }
    
    // If no clear state and no stream source, consider it processing
    return !hasStreamSource
  }, [videoState, hasStreamSource])
  
  const isTranscoding = useMemo(() => {
    // Video is transcoding if:
    // 1. Explicitly in transcoding state, OR
    // 2. Original video is available but no transcoded outputs yet (implicit transcoding)
    const isTranscodingState = videoState && videoState.toLowerCase() === 'transcoding'
    const hasTranscodedQualities = availableQualities && Object.keys(availableQualities).length > 0
    return isTranscodingState || (!hasAdaptiveStreams && Boolean(streamUrl) && videoState !== 'processing' && !hasTranscodedQualities)
  }, [videoState, hasAdaptiveStreams, streamUrl, availableQualities])
  
  const hasStream = hasStreamSource
  
  // Get supported resolutions from ENV (comma-separated), default to "1080p,720p,480p"
  const supportedResolutions = useMemo(() => {
    return (import.meta.env.VITE_VIDEO_TARGET_RESOLUTIONS as string | undefined)?.split(',').map(q => q.trim()) || ['1080p', '720p', '480p']
  }, [])
  
  // Filter available qualities to only show supported ones, in the order defined by supportedResolutions
  // Hide quality switcher during transcoding (only original available)
  const filteredQualities = useMemo(() => {
    // If transcoding, don't show quality options (user is on original only)
    if (isTranscoding) {
      return []
    }
    
    const qualities = supportedResolutions
      .filter(quality => availableQualities?.[quality])
      .map(quality => ({ key: quality, ...availableQualities![quality] }))
    // Always add "auto" as the first option
    return [{ key: 'auto', resolution: 'Auto' }, ...qualities]
  }, [supportedResolutions, availableQualities, isTranscoding])
  
  const autoQuality = useMemo(() => {
    return filteredQualities.find(q => q.key === '1080p')?.key || filteredQualities.find(q => q.key !== 'auto')?.key
  }, [filteredQualities])

  const [selectedQuality, setSelectedQuality] = useState(() => 'auto')

  // Fall back to auto if the manually selected rendition disappears
  useEffect(() => {
    if (selectedQuality !== 'auto' && selectedQuality && !availableQualities?.[selectedQuality]) {
      setSelectedQuality('auto')
    }
  }, [selectedQuality, availableQualities])

  const effectiveQuality = selectedQuality === 'auto' ? autoQuality : selectedQuality
  
  // Get current quality's stream URL
  const currentStreamUrl = (effectiveQuality && availableQualities?.[effectiveQuality]?.streamUrl) || streamUrl
  const supportsAdaptive = Boolean(hlsManifestUrl || dashManifestUrl)
  const shouldUseAdaptive = supportsAdaptive && !adaptiveDisabled && selectedQuality === 'auto'
  const videoSource = shouldUseAdaptive ? undefined : currentStreamUrl

  useEffect(() => {
    // Reset adaptive fallback whenever manifests change (e.g., switching videos)
    setAdaptiveDisabled(false)
  }, [hlsManifestUrl, dashManifestUrl])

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

  useEffect(() => {
    const video = videoRef.current
    if (!video) {
      return
    }

    type DashQualityChangeEvent = {
      mediaType?: string
      newQuality?: number
    }

    type HlsLevelSwitchedEvent = {
      level: number
    }

    type HlsErrorEvent = {
      type?: string
      details?: string
      fatal?: boolean
    }

    let hls: InstanceType<Hls> | null = null
    let dashPlayer: MediaPlayerClass | null = null
    let cleanedUp = false

    const cleanup = () => {
      if (cleanedUp) return
      cleanedUp = true
      if (hls) {
        hls.destroy()
        hls = null
      }
      if (dashPlayer) {
        dashPlayer.reset()
        dashPlayer = null
      }
    }

    if (!shouldUseAdaptive) {
      cleanup()
      // When switching to progressive playback, ensure video loads the new source
      if (videoSource && video.src !== videoSource) {
        video.src = videoSource
        video.load()
      }
      return cleanup
    }

    // Clear any progressive src before attaching adaptive engines
    video.removeAttribute('src')
    video.load()

    const disableAdaptive = (reason: string) => {
      console.warn('[VideoPlayer] Adaptive playback disabled:', reason)
      cleanup()
      setAdaptiveDisabled(true)
    }

    // Prefer native HLS on Apple devices (Safari, iOS)
    const isAppleDevice = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
    const canPlayNativeHls = video.canPlayType('application/vnd.apple.mpegurl')
    const canPlayNativeDash = video.canPlayType('application/dash+xml')
    
    // Use DASH on non-Apple devices if available (better performance, native browser support)
    if (!isAppleDevice && dashManifestUrl) {
      // Try native DASH support first (Chrome, Firefox, Edge have MSE support)
      if (canPlayNativeDash) {
        video.src = dashManifestUrl
        video.load()
        console.log('[DASH] Using native browser DASH support')
        return cleanup
      }

      // Fallback to dash.js polyfill if native DASH not supported
      import('dashjs').then(({ default: dashjs }) => {
        if (cleanedUp) return

        dashPlayer = dashjs.MediaPlayer().create()
        dashPlayer.updateSettings({
          streaming: {
            lowLatencyEnabled: true,
            abr: {
              autoSwitchBitrate: {
                audio: true,
                video: true,
              },
            },
          },
          xhr: {
            withCredentials: crossOrigin === 'use-credentials',
          },
        })

        const handleDashError = () => {
          disableAdaptive('dash.js fatal error')
        }

        const handleQualityChange = (event: DashQualityChangeEvent) => {
          if (event.mediaType !== 'video' || typeof event.newQuality !== 'number') {
            return
          }
          const bitrateInfo = dashPlayer?.getBitrateInfoListFor?.('video')?.[event.newQuality]
          if (bitrateInfo) {
            console.log(`[DASH] Quality switched: ${bitrateInfo.width}x${bitrateInfo.height} @ ${Math.round((bitrateInfo.bitrate ?? 0) / 1000)}kbps`)
          }
        }

        console.log('[DASH] Using dash.js polyfill')
        dashPlayer.on(dashjs.MediaPlayer.events.ERROR, handleDashError)
        dashPlayer.on(dashjs.MediaPlayer.events.QUALITY_CHANGE_RENDERED, handleQualityChange as any)
        dashPlayer.initialize(video, dashManifestUrl, false)
      }).catch(err => {
        console.error('[DASH] Failed to load dash.js:', err)
        disableAdaptive('dash.js load failed')
      })

      return () => {
        if (dashPlayer) {
          import('dashjs').then(({ default: dashjs }) => {
            dashPlayer?.off(dashjs.MediaPlayer.events.ERROR, () => {})
            dashPlayer?.off(dashjs.MediaPlayer.events.QUALITY_CHANGE_RENDERED, () => {})
          }).catch(() => {})
        }
        cleanup()
      }
    }

    // Use HLS on Apple devices (native) or as fallback
    if (hlsManifestUrl) {
      if (canPlayNativeHls) {
        video.src = hlsManifestUrl
        video.load()
        console.log('[HLS] Using native browser HLS support')
        return cleanup
      }

      import('hls.js').then(({ default: Hls }) => {
        if (cleanedUp) return

        if (Hls.isSupported()) {
          console.log('[HLS] Using hls.js polyfill')
          hls = new Hls({
            enableWorker: true,
            lowLatencyMode: true,
            backBufferLength: 90,
            xhrSetup: (xhr: XMLHttpRequest) => {
              if (crossOrigin === 'use-credentials') {
                xhr.withCredentials = true
              }
            },
          })

          const handleHlsError = (_event: string, data: HlsErrorEvent) => {
            if (!data?.fatal) return
            disableAdaptive(`hls.js fatal error (${data.type ?? 'unknown'}:${data.details ?? 'unknown'})`)
          }

          const handleMediaAttached = () => {
            hls?.off(Hls.Events.MEDIA_ATTACHED, handleMediaAttached)
            hls?.loadSource(hlsManifestUrl)
          }

          const handleLevelSwitched = (_event: string, data: HlsLevelSwitchedEvent) => {
            const level = hls?.levels?.[data.level]
            if (level) {
              console.log(`[HLS] Quality switched: ${level.width}x${level.height} @ ${Math.round((level.bitrate ?? 0) / 1000)}kbps`)
            }
          }

          hls.on(Hls.Events.ERROR, handleHlsError as any)
          hls.on(Hls.Events.MEDIA_ATTACHED, handleMediaAttached)
          hls.on(Hls.Events.LEVEL_SWITCHED, handleLevelSwitched as any)
          hls.attachMedia(video)
        } else {
          disableAdaptive('hls.js not supported')
        }
      }).catch(err => {
        console.error('[HLS] Failed to load hls.js:', err)
        disableAdaptive('hls.js load failed')
      })

      return () => {
        if (hls) {
          import('hls.js').then(({ default: Hls }) => {
            hls?.off(Hls.Events.ERROR, () => {})
            hls?.off(Hls.Events.MEDIA_ATTACHED, () => {})
            hls?.off(Hls.Events.LEVEL_SWITCHED, () => {})
          }).catch(() => {})
        }
        cleanup()
      }
    }

    // Fallback to DASH if HLS isn't available/supported (only reaches here if DASH wasn't used above)

    if (dashManifestUrl) {
      // Try native DASH support first
      if (canPlayNativeDash) {
        video.src = dashManifestUrl
        video.load()
        console.log('[DASH] Using native browser DASH support (fallback)')
        return cleanup
      }

      // Use dash.js polyfill as last resort
      import('dashjs').then(({ default: dashjs }) => {
        if (cleanedUp) return

        console.log('[DASH] Using dash.js polyfill (fallback)')
        dashPlayer = dashjs.MediaPlayer().create()
        dashPlayer.updateSettings({
          streaming: {
            lowLatencyEnabled: true,
            abr: {
              autoSwitchBitrate: {
                audio: true,
                video: true,
              },
            },
          },
          xhr: {
            withCredentials: crossOrigin === 'use-credentials',
          },
        })

        const handleDashError = () => {
          disableAdaptive('dash.js fatal error')
        }

        const handleQualityChange = (event: DashQualityChangeEvent) => {
          if (event.mediaType !== 'video' || typeof event.newQuality !== 'number') {
            return
          }
          const bitrateInfo = dashPlayer?.getBitrateInfoListFor?.('video')?.[event.newQuality]
          if (bitrateInfo) {
            console.log(`[DASH] Quality switched: ${bitrateInfo.width}x${bitrateInfo.height} @ ${Math.round((bitrateInfo.bitrate ?? 0) / 1000)}kbps`)
          }
        }

        dashPlayer.on(dashjs.MediaPlayer.events.ERROR, handleDashError)
        dashPlayer.on(dashjs.MediaPlayer.events.QUALITY_CHANGE_RENDERED, handleQualityChange as any)
        dashPlayer.initialize(video, dashManifestUrl, false)
      }).catch(err => {
        console.error('[DASH] Failed to load dash.js:', err)
        disableAdaptive('dash.js load failed')
      })

      return () => {
        if (dashPlayer) {
          import('dashjs').then(({ default: dashjs }) => {
            dashPlayer?.off(dashjs.MediaPlayer.events.ERROR, () => {})
            dashPlayer?.off(dashjs.MediaPlayer.events.QUALITY_CHANGE_RENDERED, () => {})
          }).catch(() => {})
        }
        cleanup()
      }
    }

    disableAdaptive('no supported adaptive renderer')
    return cleanup
  }, [shouldUseAdaptive, hlsManifestUrl, dashManifestUrl, crossOrigin, videoRef, videoSource])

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

    // Determine error message based on error code
    let message = "We couldn't play this video."
    switch (mediaError.code) {
      case mediaError.MEDIA_ERR_NETWORK:
        message = "The connection was interrupted while streaming this video."
        // Network errors might recover, wait 15 seconds before showing error
        if (bufferingTimeoutRef.current) {
          window.clearTimeout(bufferingTimeoutRef.current)
        }
        bufferingTimeoutRef.current = window.setTimeout(() => {
          setPlaybackError(`${message} Try downloading the file instead.`)
          if (onError) onError()
        }, 15000)
        return
      case mediaError.MEDIA_ERR_DECODE:
        message = "The video file appears to be corrupted."
        break
      case mediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
        message = "This video format isn't supported by your browser."
        break
    }
    
    setPlaybackError(`${message} Try downloading the file instead.`)
    if (onError) onError()
  }, [videoRef, onError])

  const handlePlaybackRecovered = useCallback(() => {
    // Clear any buffering timeouts and error state
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
      bufferingTimeoutRef.current = null
    }
    setPlaybackError(null)
    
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
    if (!video || (newQuality !== 'auto' && !availableQualities?.[newQuality])) return
    
    // Save current state
    const currentTime = video.currentTime
    const wasPaused = video.paused
    
    // Update quality
    setSelectedQuality(newQuality)
    if (newQuality === 'auto') {
      setAdaptiveDisabled(false)
    }
    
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
    <>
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
          src={videoSource}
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
          {filteredQualities.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon"
                  variant="outline"
                  title="Select quality"
                  aria-label="Quality settings"
                >
                  <Settings className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-36">
                {filteredQualities.map((q) => (
                  <DropdownMenuItem key={q.key} onClick={() => handleQualityChange(q.key)}>
                    {selectedQuality === q.key ? (
                      <Check className="mr-2 size-4" />
                    ) : (
                      <span className="mr-6" />
                    )}
                    <span>{(q.resolution || q.key) === 'original' ? 'Original' : (q.resolution || q.key)}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        
        {/* Right: custom action buttons */}
        <div className="ml-auto flex items-center gap-2">
          {children}
        </div>
      </div>
    </div>
      
    {/* Transcoding banner */}
    {showTranscodingBanner && isTranscoding && (
        <div className="flex items-center gap-3 rounded-lg border bg-card/60 p-3 text-sm mt-4">
          <Loader2 className="size-4 animate-spin text-primary" />
          <div className="flex-1">
            <div className="font-medium">Preparing additional quality options…</div>
            <div className="text-xs text-muted-foreground">You're watching in original quality. Lower quality options and adaptive streaming will be available shortly.</div>
          </div>
        </div>
      )}
    </>
  )
}
