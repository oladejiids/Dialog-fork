import { useCallback, useEffect, useMemo, useRef, useState, forwardRef, useImperativeHandle } from 'react'
import {
  MediaPlayer,
  MediaProvider,
  Poster,
  Track,
  Captions as VidstackCaptions,
  useMediaState,
  useMediaRemote,
  TimeSlider,
  type MediaPlayerInstance,
} from '@vidstack/react'
import { Loader2, Download, Captions, Gauge, Settings, Check, Play, Pause, Volume2, VolumeX, Maximize, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

// Import HLS and DASH libraries so they're available globally
import Hls from 'hls.js'
import dashjs from 'dashjs'

interface WindowWithMediaLibs extends Window {
  Hls?: typeof Hls
  dashjs?: typeof dashjs
}

// Make them available on window for vidstack
if (typeof window !== 'undefined') {
  const w = window as unknown as WindowWithMediaLibs
  w.Hls = Hls
  w.dashjs = dashjs
}

type Caption = {
  id: string
  url: string
  language: string
  label: string
}

type Comment = {
  id: string
  timestampSec?: number
  author: string
  text: string
}

interface VideoPlayerProps {
  // Video source and metadata
  videoRef?: React.RefObject<HTMLVideoElement | null>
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

  // Available video qualities
  availableQualities?: Record<string, { streamUrl: string; downloadUrl: string; resolution?: string; codec?: string }>

  // Comments for timeline markers
  comments?: Comment[]

  // Event handlers
  onPlay?: () => void
  onPause?: () => void
  onSeeking?: () => void
  onSeeked?: () => void
  onRateChange?: () => void
  onError?: () => void
  onLoadedData?: () => void
  onCanPlay?: () => void
  onTimeUpdate?: (currentTime: number) => void
  onCommentClick?: (commentId: string) => void

  // Optional overlay messages
  processingMessage?: string
  processingSubMessage?: string
  noStreamMessage?: string
  noStreamSubMessage?: string
  showTranscodingBanner?: boolean

  // Custom action buttons in controls bar
  children?: React.ReactNode
}

const isIOSCompatibleCodec = (codec?: string): boolean => {
  const normalized = (codec ?? '').trim().toLowerCase()
  if (!normalized) {
    return false
  }
  return normalized === 'h264' || normalized.includes('avc') || normalized.includes('avc1') || normalized.includes('hvc1') || normalized.includes('hev1')
}

const extractManifestCodecs = (manifestText: string): string[] => {
  const codecs: string[] = []
  const lines = manifestText.split(/\r?\n/)
  for (const line of lines) {
    if (!line.startsWith('#EXT-X-STREAM-INF')) {
      continue
    }
    const match = line.match(/CODECS="([^"]+)"/i)
    if (!match) {
      continue
    }
    codecs.push(match[1].trim().toLowerCase())
  }
  return codecs
}

// Export handle type for imperative control
export interface VideoPlayerHandle {
  currentTime: number
  duration: number
  paused: boolean
  play: () => Promise<void>
  pause: () => void
  seekTo: (time: number) => void
}

// Comment markers component for the timeline
function CommentMarkers({
  comments,
  duration,
  onMarkerClick,
}: {
  comments: Comment[]
  duration: number
  onMarkerClick?: (commentId: string, timestampSec: number) => void
}) {
  const [hoveredComment, setHoveredComment] = useState<Comment | null>(null)

  const timestampedComments = useMemo(
    () => comments.filter(c => c.timestampSec !== undefined),
    [comments]
  )

  if (duration <= 0 || timestampedComments.length === 0) {
    return null
  }

  return (
    <>
      {timestampedComments.map(comment => {
        const position = ((comment.timestampSec ?? 0) / duration) * 100
        const isHovered = hoveredComment?.id === comment.id

        return (
          <div
            key={comment.id}
            className="video-comment-marker"
            style={{ left: `${position}%` }}
            onMouseEnter={() => setHoveredComment(comment)}
            onMouseLeave={() => setHoveredComment(null)}
            onClick={(e) => {
              e.stopPropagation()
              onMarkerClick?.(comment.id, comment.timestampSec ?? 0)
            }}
          >
            <div className="video-comment-marker-dot">
              <MessageCircle className="w-1.5 h-1.5 text-white" />
            </div>
            {isHovered && (
              <div className="video-comment-marker-tooltip">
                <div className="font-medium truncate">{comment.author}</div>
                <div className="text-muted-foreground line-clamp-2 text-[11px]">{comment.text}</div>
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}

// Custom controls component - uses props instead of hooks (rendered outside MediaPlayer)
function CustomControls({
  playerRef,
  isPaused,
  isMuted,
  onTogglePlay,
  currentTime,
  duration,
  captions,
  ccOn,
  setCcOn,
  playback,
  setPlayback,
  selectedQuality,
  filteredQualities,
  onQualityChange,
  children,
}: {
  playerRef: React.RefObject<MediaPlayerInstance | null>
  isPaused: boolean
  isMuted: boolean
  onTogglePlay: () => void
  currentTime: number
  duration: number
  captions: Caption[]
  ccOn: boolean
  setCcOn: (v: boolean) => void
  playback: number
  setPlayback: (v: number) => void
  selectedQuality: string
  filteredQualities: { key: string; resolution?: string }[]
  onQualityChange: (quality: string) => void
  children?: React.ReactNode
}) {
  const formatTime = (seconds: number) => {
    if (!isFinite(seconds) || seconds < 0) return '0:00'
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t bg-card/60 p-2 text-xs">
      {/* Left: playback controls */}
      <div className="flex items-center gap-1">
        <Button
          size="icon"
          variant="outline"
          className="touch-manipulation"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onTogglePlay()
          }}
          title={isPaused ? 'Play' : 'Pause'}
          aria-label={isPaused ? 'Play' : 'Pause'}
        >
          {isPaused ? <Play className="size-4" /> : <Pause className="size-4" />}
        </Button>
        {/* Volume control with slider */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="outline"
              title={isMuted ? 'Unmute' : 'Mute'}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-32 p-3">
            <div className="flex flex-col gap-2">
              <label className="text-xs text-muted-foreground">Volume</label>
              <input
                type="range"
                min="0"
                max="100"
                value={isMuted ? 0 : (playerRef.current?.volume ?? 1) * 100}
                onChange={(e) => {
                  if (playerRef.current) {
                    const volume = parseInt(e.target.value) / 100
                    playerRef.current.volume = volume
                    if (volume > 0 && playerRef.current.muted) {
                      playerRef.current.muted = false
                    }
                  }
                }}
                className="w-full"
              />
              <div className="flex items-center justify-between text-xs">
                <span>{isMuted ? 0 : Math.round((playerRef.current?.volume ?? 1) * 100)}%</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (playerRef.current) {
                      playerRef.current.muted = !playerRef.current.muted
                    }
                  }}
                >
                  {isMuted ? 'Unmute' : 'Mute'}
                </Button>
              </div>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="icon"
          variant={ccOn ? 'default' : 'outline'}
          onClick={() => setCcOn(!ccOn)}
          title={captions.length === 0 ? 'No captions available' : (ccOn ? 'Captions On' : 'Captions Off')}
          aria-label="Toggle captions"
          disabled={captions.length === 0}
        >
          <Captions className="size-4" />
        </Button>
        {/* Speed control with slider */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="outline" title="Playback speed" aria-label="Playback speed">
              <Gauge className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-40 p-3">
            <div className="flex flex-col gap-2">
              <label className="text-xs text-muted-foreground">Playback Speed</label>
              <input
                type="range"
                min="25"
                max="800"
                step="25"
                value={playback * 100}
                onChange={(e) => setPlayback(parseInt(e.target.value) / 100)}
                className="w-full"
              />
              <div className="flex items-center justify-between text-xs">
                <span>{playback}x</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setPlayback(1)}
                >
                  Reset
                </Button>
              </div>
            </div>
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
                <DropdownMenuItem key={q.key} onClick={() => onQualityChange(q.key)}>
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
        <Button
          size="icon"
          variant="outline"
          onClick={() => playerRef.current?.enterFullscreen()}
          title="Fullscreen"
          aria-label="Toggle fullscreen"
        >
          <Maximize className="size-4" />
        </Button>
      </div>

      {/* Time display */}
      <div className="flex items-center gap-1 text-muted-foreground tabular-nums">
        <span>{formatTime(currentTime)}</span>
        <span>/</span>
        <span>{formatTime(duration)}</span>
      </div>

      {/* Right: custom action buttons */}
      <div className="ml-auto flex items-center gap-2">
        {children}
      </div>
    </div>
  )
}

// Custom time slider with comment markers - must be inside MediaPlayer
function CustomTimeSlider({
  comments,
  onCommentClick,
}: {
  comments: Comment[]
  onCommentClick?: (commentId: string, timestampSec: number) => void
}) {
  const duration = useMediaState('duration')
  const remote = useMediaRemote()

  const handleMarkerClick = useCallback((commentId: string, timestampSec: number) => {
    remote.seek(timestampSec)
    onCommentClick?.(commentId, timestampSec)
  }, [remote, onCommentClick])

  return (
    <TimeSlider.Root className="group relative flex h-9 w-full cursor-pointer touch-none select-none items-center">
      <TimeSlider.Track className="relative h-[5px] w-full rounded-sm bg-white/30 ring-sky-400 group-data-[focus]:ring-[3px]">
        <TimeSlider.TrackFill className="absolute h-full w-[var(--slider-fill)] rounded-sm bg-white will-change-[width]" />
        <TimeSlider.Progress className="absolute h-full w-[var(--slider-progress)] rounded-sm bg-white/50 will-change-[width]" />

        {/* Comment markers */}
        <CommentMarkers
          comments={comments}
          duration={duration}
          onMarkerClick={handleMarkerClick}
        />
      </TimeSlider.Track>

      <TimeSlider.Thumb className="absolute left-[var(--slider-fill)] top-1/2 z-20 h-[15px] w-[15px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#cacaca] bg-white opacity-0 ring-white/40 transition-opacity will-change-[left] group-data-[active]:opacity-100 group-data-[dragging]:ring-4 group-hover:opacity-100" />

      <TimeSlider.Preview className="pointer-events-none flex flex-col items-center gap-2 opacity-0 transition-opacity duration-200 data-[visible]:opacity-100">
        <TimeSlider.Value className="rounded-sm bg-black px-2 py-1 text-[13px] font-medium text-white" />
      </TimeSlider.Preview>
    </TimeSlider.Root>
  )
}

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(function VideoPlayer({
  videoRef,
  streamUrl,
  hlsManifestUrl,
  dashManifestUrl,
  posterUrl,
  videoState,
  captions = [],
  downloadUrl,
  availableQualities,
  comments = [],
  onPlay,
  onPause,
  onSeeking,
  onSeeked,
  onRateChange,
  onError,
  onLoadedData,
  onCanPlay,
  onTimeUpdate,
  onCommentClick,
  processingMessage = "Processing video…",
  processingSubMessage = "We'll refresh every 5 seconds.",
  noStreamMessage = "Streaming isn't available yet.",
  noStreamSubMessage,
  showTranscodingBanner = false,
  children,
}, ref) {
  const playerRef = useRef<MediaPlayerInstance>(null)
  const [ccOn, setCcOn] = useState(true)
  const [playback, setPlayback] = useState(() => {
    const saved = localStorage.getItem('videoPlayer.playbackSpeed')
    return saved ? parseFloat(saved) : 1
  })
  const [selectedQuality, setSelectedQuality] = useState('auto')
  const [playbackError, setPlaybackError] = useState<string | null>(null)
  const [captionSize, setCaptionSize] = useState(1) // 0.8, 1, 1.2, 1.5, 2
  const pendingSeekRef = useRef<{ time: number; shouldPlay: boolean } | null>(null)
  const playRequestRef = useRef<{ startedAt: number; startTime: number } | null>(null)
  const playbackWatchdogRef = useRef<number | null>(null)
  const [hlsCompatState, setHlsCompatState] = useState<'unknown' | 'compatible' | 'incompatible'>('unknown')

  // Track player state for controls (since controls are outside MediaPlayer)
  const [isPaused, setIsPaused] = useState(true)
  const [isMuted, setIsMuted] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  const isIOSLike = useMemo(() => {
    if (typeof navigator === 'undefined') return false
    const ua = navigator.userAgent || ''
    return /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  }, [])

  // Compute processing and transcoding states
  const hasAdaptiveStreams = Boolean(hlsManifestUrl || dashManifestUrl)

  const isProcessing = useMemo(() => {
    return Boolean(videoState && videoState.toLowerCase() === 'processing')
  }, [videoState])

  const isTranscoding = useMemo(() => {
    return Boolean(videoState && videoState.toLowerCase() === 'transcoding')
  }, [videoState])

  // Get supported resolutions from ENV
  const supportedResolutions = useMemo(() => {
    return (import.meta.env.VITE_VIDEO_TARGET_RESOLUTIONS as string | undefined)?.split(',').map(q => q.trim()) || ['1080p', '720p', '480p']
  }, [])

  // Filter available qualities
  const filteredQualities = useMemo(() => {
    if (isTranscoding) return []
    const qualities = supportedResolutions
      .filter(quality => availableQualities?.[quality])
      .map(quality => ({ key: quality, ...availableQualities![quality] }))
    return [{ key: 'auto', resolution: 'Auto' }, ...qualities]
  }, [supportedResolutions, availableQualities, isTranscoding])

  const autoQuality = useMemo(() => {
    return filteredQualities.find(q => q.key === '1080p')?.key || filteredQualities.find(q => q.key !== 'auto')?.key
  }, [filteredQualities])

  const effectiveQuality = selectedQuality === 'auto' ? autoQuality : selectedQuality

  const preferredIOSProgressiveQuality = useMemo(() => {
    if (!availableQualities) return undefined
    const preferredOrder = ['720p', '480p', '1080p', '360p']
    for (const key of preferredOrder) {
      const quality = availableQualities[key]
      if (!quality?.streamUrl) continue
      if (isIOSCompatibleCodec(quality.codec)) {
        return key
      }
    }
    for (const [key, quality] of Object.entries(availableQualities)) {
      if (!quality?.streamUrl) continue
      if (isIOSCompatibleCodec(quality.codec)) {
        return key
      }
    }
    return undefined
  }, [availableQualities])

  useEffect(() => {
    if (!isIOSLike || !hlsManifestUrl) {
      setHlsCompatState('unknown')
      return
    }

    let cancelled = false
    const controller = new AbortController()

    const probeManifest = async () => {
      try {
        const response = await fetch(hlsManifestUrl, {
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) {
          throw new Error(`status ${response.status}`)
        }
        const manifestText = await response.text()
        const codecs = extractManifestCodecs(manifestText)
        const hasUnsafeCodec = codecs.some((entry) => entry.includes('av01') || entry.includes('vp09') || entry.includes('vp9'))
        const hasSafeCodec = codecs.some((entry) => entry.includes('avc1') || entry.includes('hvc1') || entry.includes('hev1'))
        if (cancelled) return
        if (hasUnsafeCodec || !hasSafeCodec) {
          setHlsCompatState('incompatible')
        } else {
          setHlsCompatState('compatible')
        }
      } catch (err) {
        if (cancelled) return
        console.warn('[VideoPlayer] Failed to probe HLS manifest compatibility on iOS', err)
        setHlsCompatState('incompatible')
      }
    }

    probeManifest()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [isIOSLike, hlsManifestUrl])

  // Determine video source - prefer adaptive streaming
  const videoSource = useMemo(() => {
    if (isProcessing) return undefined

    // For auto quality, prefer HLS/DASH
    if (selectedQuality === 'auto') {
      const canUseHLS = !isIOSLike || hlsCompatState === 'compatible'
      if (hlsManifestUrl && canUseHLS) {
        return { src: hlsManifestUrl, type: 'application/x-mpegurl' as const }
      }
      if (dashManifestUrl && !isIOSLike) {
        return { src: dashManifestUrl, type: 'application/dash+xml' as const }
      }
      if (isIOSLike && preferredIOSProgressiveQuality && availableQualities?.[preferredIOSProgressiveQuality]?.streamUrl) {
        return { src: availableQualities[preferredIOSProgressiveQuality].streamUrl, type: 'video/mp4' as const }
      }
    }

    // For specific quality, use the quality's stream URL
    const qualityUrl = effectiveQuality && availableQualities?.[effectiveQuality]?.streamUrl
    if (qualityUrl) {
      return { src: qualityUrl, type: 'video/mp4' as const }
    }

    // Fall back to base stream URL
    if (streamUrl) {
      return { src: streamUrl, type: 'video/mp4' as const }
    }

    // Last resort: try adaptive again
    if (hlsManifestUrl && (!isIOSLike || hlsCompatState === 'compatible')) {
      return { src: hlsManifestUrl, type: 'application/x-mpegurl' as const }
    }
    if (dashManifestUrl && !isIOSLike) {
      return { src: dashManifestUrl, type: 'application/dash+xml' as const }
    }

    return undefined
  }, [isProcessing, selectedQuality, hlsManifestUrl, dashManifestUrl, effectiveQuality, availableQualities, streamUrl, isIOSLike, hlsCompatState, preferredIOSProgressiveQuality])

  const effectiveNoStreamMessage = useMemo(() => {
    if (isIOSLike && hlsManifestUrl && hlsCompatState === 'incompatible') {
      return "This stream format isn't supported on this iPhone yet."
    }
    return noStreamMessage
  }, [isIOSLike, hlsManifestUrl, hlsCompatState, noStreamMessage])

  const effectiveNoStreamSubMessage = useMemo(() => {
    if (isIOSLike && hlsManifestUrl && hlsCompatState === 'incompatible') {
      return "We're preparing a compatible version. Try another quality or use Download in the meantime."
    }
    return noStreamSubMessage
  }, [isIOSLike, hlsManifestUrl, hlsCompatState, noStreamSubMessage])

  // Log video source for debugging
  useEffect(() => {
    console.log('[VideoPlayer] Props:', {
      streamUrl,
      hlsManifestUrl,
      dashManifestUrl,
      videoState,
      isIOSLike,
      hlsCompatState,
      hasAdaptiveStreams,
      isProcessing,
      isTranscoding
    })
    if (videoSource) {
      console.log('[VideoPlayer] Computed video source:', videoSource)
      console.log('[VideoPlayer] Available qualities:', availableQualities)
      console.log('[VideoPlayer] Selected quality:', selectedQuality)
    }
  }, [videoSource, availableQualities, selectedQuality, streamUrl, hlsManifestUrl, dashManifestUrl, videoState, isIOSLike, hlsCompatState, hasAdaptiveStreams, isProcessing, isTranscoding])

  const clearPlaybackWatchdog = useCallback(() => {
    if (playbackWatchdogRef.current !== null) {
      window.clearTimeout(playbackWatchdogRef.current)
      playbackWatchdogRef.current = null
    }
  }, [])

  const markPlaybackStarted = useCallback(() => {
    clearPlaybackWatchdog()
    playRequestRef.current = null
    setIsPaused(false)
    setPlaybackError(null)
  }, [clearPlaybackWatchdog])

  const armPlaybackWatchdog = useCallback((startTime: number) => {
    clearPlaybackWatchdog()
    playRequestRef.current = { startedAt: Date.now(), startTime }

    playbackWatchdogRef.current = window.setTimeout(() => {
      const player = playerRef.current
      const request = playRequestRef.current
      if (!player || !request) {
        return
      }

      const progressed = player.currentTime > request.startTime + 0.05
      if (progressed) {
        markPlaybackStarted()
        return
      }

      player.pause()
      setIsPaused(true)
      setPlaybackError("Playback didn't start. This format may still be preparing or unsupported on this device.")
      playRequestRef.current = null
    }, 2200)
  }, [clearPlaybackWatchdog, markPlaybackStarted])

  const tryPlay = useCallback(async () => {
    const player = playerRef.current
    if (!player) return

    setPlaybackError(null)
    armPlaybackWatchdog(player.currentTime)

    try {
      await player.play()
      return
    } catch (playErr) {
      console.error('[VideoPlayer] Primary play() failed:', playErr)

      const provider = player.provider
      if (provider && 'video' in provider) {
        const nativeVideo = provider.video as HTMLVideoElement
        try {
          nativeVideo.playsInline = true
          await nativeVideo.play()
          return
        } catch (nativeErr) {
          console.error('[VideoPlayer] Native fallback play() failed:', nativeErr)
        }
      }

      clearPlaybackWatchdog()
      playRequestRef.current = null
      setPlaybackError("Playback was blocked on this device. Try another quality or use Download.")
    }
  }, [armPlaybackWatchdog, clearPlaybackWatchdog])

  const handleTogglePlayback = useCallback(() => {
    const player = playerRef.current
    if (!player) return

    if (player.paused) {
      void tryPlay()
    } else {
      clearPlaybackWatchdog()
      playRequestRef.current = null
      player.pause()
    }
  }, [tryPlay, clearPlaybackWatchdog])

  useEffect(() => {
    return () => {
      clearPlaybackWatchdog()
      playRequestRef.current = null
    }
  }, [clearPlaybackWatchdog])

  useEffect(() => {
    clearPlaybackWatchdog()
    playRequestRef.current = null
    setIsPaused(true)
    setPlaybackError(null)
  }, [videoSource, clearPlaybackWatchdog])

  // Enable captions by default if available
  useEffect(() => {
    if (captions.length > 0) {
      setCcOn(true)
    } else {
      setCcOn(false)
    }
  }, [captions.length])

  // Save playback speed to localStorage
  useEffect(() => {
    localStorage.setItem('videoPlayer.playbackSpeed', playback.toString())
    console.log('[VideoPlayer] Saved playback speed to localStorage:', playback)
  }, [playback])

  // Load and save volume from localStorage
  useEffect(() => {
    if (!playerRef.current) return

    // Load saved volume and muted state
    const savedVolume = localStorage.getItem('videoPlayer.volume')
    const savedMuted = localStorage.getItem('videoPlayer.muted')
    
    if (savedVolume !== null) {
      playerRef.current.volume = parseFloat(savedVolume)
      console.log('[VideoPlayer] Loaded volume from localStorage:', savedVolume)
    }
    
    if (savedMuted !== null) {
      playerRef.current.muted = savedMuted === 'true'
      console.log('[VideoPlayer] Loaded muted state from localStorage:', savedMuted)
    }

    // Listen for volume changes to save
    const player = playerRef.current
    const handleVolumeChange = () => {
      if (player) {
        localStorage.setItem('videoPlayer.volume', player.volume.toString())
        localStorage.setItem('videoPlayer.muted', player.muted.toString())
        console.log('[VideoPlayer] Saved volume/muted to localStorage:', { volume: player.volume, muted: player.muted })
      }
    }

    player.addEventListener('volumechange', handleVolumeChange)
    return () => player.removeEventListener('volumechange', handleVolumeChange)
  }, [videoSource])

  // Control caption track visibility when ccOn toggles
  useEffect(() => {
    const player = playerRef.current
    if (!player) return
    
    // Wait a bit for tracks to be loaded
    const timer = setTimeout(() => {
      const tracks = player.textTracks
      console.log('[VideoPlayer] Toggling captions:', { ccOn, trackCount: tracks.length })
      
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i]
        if (track && (track.kind === 'captions' || track.kind === 'subtitles')) {
          track.mode = ccOn ? 'showing' : 'disabled'
          console.log('[VideoPlayer] Set track mode:', { index: i, label: track.label, mode: track.mode })
        }
      }
    }, 100)
    
    return () => clearTimeout(timer)
  }, [ccOn, videoSource])

  // Keyboard shortcuts for video player controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Log all keypresses for debugging
      console.log('[VideoPlayer] Keypress:', {
        key: e.key,
        code: e.code,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        target: e.target?.constructor?.name,
        playerReady: !!playerRef.current
      })

      // Don't handle shortcuts if typing in an input/textarea or if player not ready
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        console.log('[VideoPlayer] Ignoring keypress - typing in input/textarea')
        return
      }
      
      if (!playerRef.current) {
        console.log('[VideoPlayer] Ignoring keypress - player not ready')
        return
      }

      const player = playerRef.current

      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          // Space or K: Play/Pause
          e.preventDefault()
          if (player.paused) {
            void tryPlay()
          } else {
            player.pause()
          }
          break

        case 'c':
          // C: Toggle captions
          if (captions.length > 0) {
            e.preventDefault()
            setCcOn(prev => !prev)
          }
          break

        case 'arrowleft':
          // Left arrow: Seek backward 5 seconds
          e.preventDefault()
          player.currentTime = Math.max(0, player.currentTime - 5)
          break

        case 'arrowright':
          // Right arrow: Seek forward 5 seconds
          e.preventDefault()
          player.currentTime = Math.min(player.duration, player.currentTime + 5)
          break

        case 'j':
          // J: Seek backward 10 seconds
          e.preventDefault()
          player.currentTime = Math.max(0, player.currentTime - 10)
          break

        case 'l':
          // L: Seek forward 10 seconds
          e.preventDefault()
          player.currentTime = Math.min(player.duration, player.currentTime + 10)
          break

        case 'arrowup':
          // Up arrow: Volume up 5%
          e.preventDefault()
          player.volume = Math.min(1, player.volume + 0.05)
          break

        case 'arrowdown':
          // Down arrow: Volume down 5%
          e.preventDefault()
          player.volume = Math.max(0, player.volume - 0.05)
          break

        case 'm':
          // M: Toggle mute
          e.preventDefault()
          player.muted = !player.muted
          break

        case 'f': {
          // F: Toggle fullscreen
          e.preventDefault()
          const fullscreenCapable = player as unknown as { fullscreen?: boolean; exitFullscreen?: () => void; enterFullscreen?: () => void }
          if (fullscreenCapable.fullscreen) {
            fullscreenCapable.exitFullscreen?.()
          } else {
            fullscreenCapable.enterFullscreen?.()
          }
          break
        }

        case '0':
        case 'home':
          // 0 or Home: Jump to start
          e.preventDefault()
          player.currentTime = 0
          break

        case 'end':
          // End: Jump to end
          e.preventDefault()
          player.currentTime = player.duration
          break

        case '+':
        case '=':
          // + or =: Increase caption size
          if (ccOn) {
            e.preventDefault()
            setCaptionSize(prev => {
              const newSize = Math.min(prev + 0.2, 2)
              console.log('[VideoPlayer] Caption size increased:', newSize)
              return newSize
            })
          }
          break

        case '-':
        case '_':
          // - or _: Decrease caption size
          if (ccOn) {
            e.preventDefault()
            setCaptionSize(prev => {
              const newSize = Math.max(prev - 0.2, 0.6)
              console.log('[VideoPlayer] Caption size decreased:', newSize)
              return newSize
            })
          }
          break

        case ',':
          // , : Decrease playback speed
          e.preventDefault()
          setPlayback(prev => Math.max(0.25, prev - 0.25))
          console.log('[VideoPlayer] Speed decreased to:', Math.max(0.25, playback - 0.25))
          break

        case '.':
          // . : Increase playback speed
          e.preventDefault()
          setPlayback(prev => Math.min(8, prev + 0.25))
          console.log('[VideoPlayer] Speed increased to:', Math.min(8, playback + 0.25))
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [ccOn, captions.length, playback, tryPlay])

  // Expose imperative handle for videoRef compatibility
  useImperativeHandle(ref, () => ({
    get currentTime() {
      return playerRef.current?.currentTime ?? 0
    },
    get duration() {
      return playerRef.current?.state.duration ?? 0
    },
    get paused() {
      return playerRef.current?.paused ?? true
    },
    play: async () => {
      await playerRef.current?.play()
    },
    pause: () => {
      playerRef.current?.pause()
    },
    seekTo: (time: number) => {
      if (playerRef.current) {
        playerRef.current.currentTime = time
      }
    },
  }), [])

  // Sync videoRef if provided (for backward compatibility)
  useEffect(() => {
    if (videoRef && playerRef.current) {
      const provider = playerRef.current.provider
      if (provider && 'video' in provider) {
        (videoRef as React.MutableRefObject<HTMLVideoElement | null>).current = provider.video as HTMLVideoElement
      }
    }
  }, [videoRef, videoSource])

  // Handle quality change with position preservation
  const handleQualityChange = useCallback((newQuality: string) => {
    if (!playerRef.current || (newQuality !== 'auto' && !availableQualities?.[newQuality])) return

    const currentTimeVal = playerRef.current.currentTime
    const wasPaused = playerRef.current.paused
    
    console.log('[VideoPlayer] Quality change:', { from: selectedQuality, to: newQuality, currentTime: currentTimeVal, wasPaused })

    // Store the pending seek to apply when video is ready
    pendingSeekRef.current = { time: currentTimeVal, shouldPlay: !wasPaused }
    
    setSelectedQuality(newQuality)
  }, [availableQualities, selectedQuality])

  // Handle comment marker click
  const handleCommentMarkerClick = useCallback((commentId: string, timestampSec: number) => {
    if (playerRef.current) {
      playerRef.current.currentTime = timestampSec
    }
    onCommentClick?.(commentId)
  }, [onCommentClick])

  return (
    <>
      <div className="w-full overflow-hidden rounded-lg border bg-muted/40">
        <div className="relative aspect-video bg-black">
          {!isProcessing && videoSource ? (
            <MediaPlayer
              ref={playerRef}
              src={videoSource}
              poster={posterUrl}
              crossOrigin="use-credentials"
              playsInline
              playbackRate={playback}
              load="eager"
              streamType="on-demand"
              className="h-full w-full"
              onPlaying={() => {
                markPlaybackStarted()
                onPlay?.()
              }}
              onPause={() => {
                clearPlaybackWatchdog()
                playRequestRef.current = null
                setIsPaused(true)
                onPause?.()
              }}
              onSeeking={() => onSeeking?.()}
              onSeeked={() => onSeeked?.()}
              onRateChange={() => onRateChange?.()}
              onVolumeChange={() => {
                if (playerRef.current) {
                  setIsMuted(playerRef.current.muted)
                }
              }}
              onDurationChange={() => {
                if (playerRef.current) {
                  setDuration(playerRef.current.state.duration)
                }
              }}
              onError={(detail: unknown, nativeEvent: Event) => {
                console.error('[VideoPlayer] Playback error:', detail, nativeEvent)
                console.error('[VideoPlayer] Player state:', playerRef.current?.state)
                clearPlaybackWatchdog()
                playRequestRef.current = null
                setIsPaused(true)
                setPlaybackError("We couldn't play this video. Try downloading the file instead.")
                onError?.()
              }}
              onLoadedData={() => {
                console.log('[VideoPlayer] Video data loaded')
                onLoadedData?.()
              }}
              onCanPlay={() => {
                console.log('[VideoPlayer] Video can play')
                
                // Apply pending seek from quality change
                if (pendingSeekRef.current && playerRef.current) {
                  const { time, shouldPlay } = pendingSeekRef.current
                  console.log('[VideoPlayer] Restoring position after quality change:', { time, shouldPlay })
                  
                  playerRef.current.currentTime = time
                  if (shouldPlay) {
                    playerRef.current.play().catch((err: unknown) => {
                      console.error('[VideoPlayer] Failed to resume playback:', err)
                    })
                  }
                  
                  pendingSeekRef.current = null
                }
                
                onCanPlay?.()
              }}
              onLoadedMetadata={() => {
                console.log('[VideoPlayer] Metadata loaded')
                if (playerRef.current) {
                  const provider = playerRef.current.provider
                  if (provider && 'video' in provider) {
                    const video = provider.video as HTMLVideoElement
                    console.log('[VideoPlayer] Video dimensions:', {
                      videoWidth: video.videoWidth,
                      videoHeight: video.videoHeight,
                      readyState: video.readyState
                    })
                  }
                }
              }}
              onTimeUpdate={(detail: { currentTime: number }) => {
                setCurrentTime(detail.currentTime)
                const request = playRequestRef.current
                if (request && detail.currentTime > request.startTime + 0.05) {
                  markPlaybackStarted()
                }
                onTimeUpdate?.(detail.currentTime)
              }}
            >
              <MediaProvider>
                {/* Caption tracks */}
                {captions.map((caption, index) => (
                  <Track
                    key={caption.id}
                    kind="captions"
                    src={caption.url}
                    language={caption.language}
                    label={caption.label}
                    default={ccOn && index === 0}
                  />
                ))}
              </MediaProvider>

              {/* Poster - will auto-hide when playing via data-started attribute */}
              {posterUrl && <Poster className="absolute inset-0 block h-full w-full object-cover opacity-0 data-[visible]:opacity-100 transition-opacity" src={posterUrl} />}

              {/* Caption overlay - only render when captions are enabled */}
              {ccOn && captions.length > 0 && (
                <VidstackCaptions 
                  className="absolute bottom-16 left-0 right-0 z-10 flex justify-center px-4 select-none [&>div]:bg-black/80 [&>div]:px-3 [&>div]:py-1.5 [&>div]:rounded [&>div]:text-white [&>div]:font-medium [&>div]:max-w-[80%] [&>div]:text-center [&>div]:transition-all"
                  style={{
                    '--caption-font-size': `${captionSize}rem`,
                    fontSize: `${captionSize}rem`
                  }}
                />
              )}

              {/* Custom controls overlay */}
              <div className="absolute inset-0 flex flex-col pointer-events-none">
                {/* Video area - click to play/pause */}
                <div 
                  className="flex-1 pointer-events-auto cursor-pointer"
                  onClick={(e) => {
                    e.preventDefault()
                    handleTogglePlayback()
                  }}
                />

                {/* Bottom controls gradient */}
                <div className="bg-gradient-to-t from-black/80 to-transparent pt-20 pb-2 px-3 pointer-events-auto">
                  {/* Time slider with comment markers */}
                  <CustomTimeSlider
                    comments={comments}
                    onCommentClick={handleCommentMarkerClick}
                  />
                </div>
              </div>
            </MediaPlayer>
          ) : (
            // Placeholder for video when not available
            <div className="h-full w-full" />
          )}

          {/* Processing overlay */}
          {!isProcessing && !videoSource && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 p-4 text-center text-white">
              <div className="text-sm font-semibold">{effectiveNoStreamMessage}</div>
              {effectiveNoStreamSubMessage && (
                <div className="text-xs text-white/80">{effectiveNoStreamSubMessage}</div>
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

        {/* Controls bar - outside MediaPlayer, uses props */}
        <CustomControls
          playerRef={playerRef}
          isPaused={isPaused}
          isMuted={isMuted}
          onTogglePlay={handleTogglePlayback}
          currentTime={currentTime}
          duration={duration}
          captions={captions}
          ccOn={ccOn}
          setCcOn={setCcOn}
          playback={playback}
          setPlayback={setPlayback}
          selectedQuality={selectedQuality}
          filteredQualities={filteredQualities}
          onQualityChange={handleQualityChange}
        >
          {children}
        </CustomControls>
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
})

// Also export as default for backward compatibility
export default VideoPlayer
