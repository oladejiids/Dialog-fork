"use client"
import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useParams, Link } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Components } from 'react-markdown'
import { apiUrl } from '@/lib/api'
import { Loader2, Calendar, ChevronDown, Captions, Gauge, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useVideoWatchTracker } from '@/hooks/use-video-watch-tracker'

type VideoDetail = {
  id: string
  title: string
  description?: string
  summary?: string | null
  summaryProvider?: string | null
  summaryGeneratedAt?: string | null
  projectSlug: string
  projectName?: string
  teamName?: string
  state: string
  createdAt: string
  updatedAt: string
  thumbnailUrl: string
  sources: {
    streamUrl: string
    downloadUrl: string
  }
  uploadedById?: string
  uploadedBy?: string
  uploadedByAvatar?: string
}

type TranscriptSegment = {
  start: string
  end: string
  text: string
}

type TranscriptResponse = {
  text: string
  segments: TranscriptSegment[]
}

const summaryMarkdownComponents: Components = {
  a: ({ ...props }) => (
    <a
      {...props}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline decoration-dotted underline-offset-4 transition hover:decoration-solid"
    />
  ),
}

const parseVTTTimestamp = (timestamp: string): number => {
  const parts = timestamp.split(':')
  if (parts.length === 3) {
    const hours = parseFloat(parts[0])
    const minutes = parseFloat(parts[1])
    const seconds = parseFloat(parts[2])
    return hours * 3600 + minutes * 60 + seconds
  }
  return 0
}

export default function SharedVideoPlayer() {
  const { shareId } = useParams<{ shareId: string }>()
  const [video, setVideo] = useState<VideoDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const transcriptContainerRef = useRef<HTMLDivElement | null>(null)
  const activeSegmentRef = useRef<HTMLDivElement | null>(null)
  const captionUrlRef = useRef<string | null>(null)
  const [transcript, setTranscript] = useState<TranscriptResponse>({ text: '', segments: [] })
  const [transcriptError, setTranscriptError] = useState<string | null>(null)
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null)
  const [transcriptLoading, setTranscriptLoading] = useState(false)
  const [captionUrl, setCaptionUrl] = useState<string | null>(null)
  const [ccOn, setCcOn] = useState(false)
  const [playback, setPlayback] = useState(1)
  const hasInitializedCc = useRef(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const bufferingTimeoutRef = useRef<number | null>(null)

  // Initialize watch tracker for anonymous viewers
  const tracker = useVideoWatchTracker({
    videoId: video?.id || '',
    enabled: Boolean(video?.id), // Always enabled for share links
    shareLinkId: shareId,
  })

  // Flush segments immediately on user interactions (pause, seek, rate change)
  const flushSegments = useCallback(async () => {
    try {
      await tracker.flush()
    } catch (err) {
      console.error('[Watch Tracker] Failed to flush segments:', err)
    }
  }, [tracker])

  useEffect(() => {
    if (!shareId) {
      setError('Invalid share link')
      setLoading(false)
      return
    }

    const fetchData = async () => {
      try {
        // Fetch video data which now includes team and project info
        const response = await fetch(apiUrl(`share/${shareId}/video`), {
          credentials: 'include',
        })

        if (!response.ok) {
          if (response.status === 404 || response.status === 410) {
            setError('This video is no longer available or the share link has expired.')
          } else {
            setError('Failed to load video')
          }
          setLoading(false)
          return
        }

        const data: VideoDetail = await response.json()
        setVideo(data)
        setLoading(false)
      } catch (err) {
        console.error('Error loading shared video:', err)
        setError('Failed to load video')
        setLoading(false)
      }
    }

    fetchData()
  }, [shareId])

  // Update meta tags for social sharing
  useEffect(() => {
    if (!video) return

    const updateMetaTag = (property: string, content: string) => {
      let element = document.querySelector(`meta[property="${property}"]`) as HTMLMetaElement
      if (!element) {
        element = document.createElement('meta')
        element.setAttribute('property', property)
        document.head.appendChild(element)
      }
      element.setAttribute('content', content)
    }

    const updateMetaName = (name: string, content: string) => {
      let element = document.querySelector(`meta[name="${name}"]`) as HTMLMetaElement
      if (!element) {
        element = document.createElement('meta')
        element.setAttribute('name', name)
        document.head.appendChild(element)
      }
      element.setAttribute('content', content)
    }

    // Update document title
    document.title = `${video.title} - Ascents Dialog`

    // Open Graph tags
    updateMetaTag('og:title', video.title)
    updateMetaTag('og:type', 'video.other')
    updateMetaTag('og:url', window.location.href)
    updateMetaTag('og:image', video.thumbnailUrl || '')
    updateMetaTag('og:video', video.sources.streamUrl)
    updateMetaTag('og:video:secure_url', video.sources.streamUrl)
    updateMetaTag('og:video:type', 'video/mp4')
    updateMetaTag('og:site_name', 'Ascents Dialog')
    
    if (video.description) {
      updateMetaTag('og:description', video.description)
    } else if (video.summary) {
      // Use first 200 chars of summary if no description
      const summaryText = video.summary.slice(0, 200) + (video.summary.length > 200 ? '...' : '')
      updateMetaTag('og:description', summaryText)
    }

    // Twitter Card tags
    updateMetaName('twitter:card', 'player')
    updateMetaName('twitter:title', video.title)
    updateMetaName('twitter:image', video.thumbnailUrl || '')
    updateMetaName('twitter:player', video.sources.streamUrl)
    updateMetaName('twitter:player:width', '1280')
    updateMetaName('twitter:player:height', '720')
    
    if (video.description) {
      updateMetaName('twitter:description', video.description)
    } else if (video.summary) {
      const summaryText = video.summary.slice(0, 200) + (video.summary.length > 200 ? '...' : '')
      updateMetaName('twitter:description', summaryText)
    }

    // Cleanup function to reset title on unmount
    return () => {
      document.title = 'Ascents Dialog'
    }
  }, [video])

  useEffect(() => {
    const fetchTranscript = async () => {
      if (!shareId) return
      setTranscriptLoading(true)
      setTranscriptError(null)
      try {
        const response = await fetch(apiUrl(`share/${shareId}/video/transcript`), {
          credentials: 'include',
        })

        if (!response.ok) {
          throw new Error(`status ${response.status}`)
        }

        const data: TranscriptResponse = await response.json()
        if (data && Array.isArray(data.segments)) {
          setTranscript({
            text: data.text || '',
            segments: data.segments,
          })
        } else {
          setTranscript({ text: '', segments: [] })
        }
      } catch (err) {
        console.warn('Failed to load shared video transcript:', err)
        setTranscriptError('Transcript not available for this shared video yet.')
        setTranscript({ text: '', segments: [] })
      } finally {
        setTranscriptLoading(false)
      }
    }

    fetchTranscript()
  }, [shareId])

  useEffect(() => {
    // Clean up any previously created caption object URL before creating a new one
    if (captionUrlRef.current) {
      URL.revokeObjectURL(captionUrlRef.current)
      captionUrlRef.current = null
    }

    if (transcript.segments.length === 0) {
      setCaptionUrl(null)
      setCcOn(false)
      hasInitializedCc.current = false
      return
    }

    const vttLines: string[] = ['WEBVTT', '']
    transcript.segments.forEach((segment, index) => {
      vttLines.push(String(index + 1))
      vttLines.push(`${segment.start} --> ${segment.end}`)
      vttLines.push(segment.text)
      vttLines.push('')
    })

    const blob = new Blob([vttLines.join('\n')], { type: 'text/vtt' })
    const url = URL.createObjectURL(blob)
    captionUrlRef.current = url
    setCaptionUrl(url)

    if (!hasInitializedCc.current) {
      setCcOn(true)
      hasInitializedCc.current = true
    }

    return () => {
      if (captionUrlRef.current) {
        URL.revokeObjectURL(captionUrlRef.current)
        captionUrlRef.current = null
      }
    }
  }, [transcript.segments])

  useEffect(() => {
    const el = videoRef.current
    if (!el) return

    el.playbackRate = playback
    const tracks = el.textTracks
    for (let i = 0; i < tracks.length; i += 1) {
      tracks[i].mode = ccOn ? 'showing' : 'disabled'
    }
  }, [playback, ccOn, captionUrl])

  const handleVideoError = useCallback(() => {
    const mediaError = videoRef.current?.error
    if (!mediaError) return

    // Network errors should show buffering instead of error
    if (mediaError.code === mediaError.MEDIA_ERR_NETWORK) {
      setIsBuffering(true)
      
      // Clear any existing timeout
      if (bufferingTimeoutRef.current) {
        window.clearTimeout(bufferingTimeoutRef.current)
      }
      
      // Only show error after 15 seconds of buffering
      bufferingTimeoutRef.current = window.setTimeout(() => {
        setIsBuffering(false)
        console.error('Video network error: The connection was interrupted')
      }, 15000)
      return
    }

    // For other errors, log immediately
    setIsBuffering(false)
    let message = "We couldn't play this video."
    switch (mediaError.code) {
      case mediaError.MEDIA_ERR_DECODE:
        message = "The video file appears to be corrupted."
        break
      case mediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
        message = "This video format isn't supported by your browser."
        break
      default:
        message = "We couldn't play this video."
    }
    console.error('Video playback error:', message)
  }, [])

  const handleWaiting = useCallback(() => {
    // Show buffering indicator when video is waiting for data
    setIsBuffering(true)
    
    // Pause watch tracking during buffering (video is not actually playing)
    if (videoRef.current) {
      tracker.handlePause(videoRef.current)
    }
  }, [tracker])

  const handlePlaying = useCallback(() => {
    // Clear buffering when video starts playing
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
      bufferingTimeoutRef.current = null
    }
    setIsBuffering(false)
    
    // Resume watch tracking after buffering (video is playing again)
    if (videoRef.current) {
      tracker.handlePlay(videoRef.current)
    }
  }, [tracker])

  const handleStalled = useCallback(() => {
    // Show buffering instead of error for stalled playback
    setIsBuffering(true)

    // Pause watch tracking during stall (video is not playing)
    if (videoRef.current) {
      tracker.handlePause(videoRef.current)
    }

    // Clear any existing timeout
    if (bufferingTimeoutRef.current) {
      window.clearTimeout(bufferingTimeoutRef.current)
    }
    
    // Only show error after 15 seconds of buffering
    bufferingTimeoutRef.current = window.setTimeout(() => {
      setIsBuffering(false)
      console.error('Video playback stalled. Check your connection')
    }, 15000)
  }, [tracker])

  // Cleanup buffering timeout on unmount
  useEffect(() => {
    return () => {
      if (bufferingTimeoutRef.current) {
        window.clearTimeout(bufferingTimeoutRef.current)
      }
    }
  }, [])

  // Attach watch tracker event handlers
  useEffect(() => {
    const el = videoRef.current
    if (!el || !video?.id) return

    const onPlay = () => tracker.handlePlay(el)
    const onPause = () => {
      tracker.handlePause(el)
      flushSegments()
    }
    const onSeeking = () => tracker.handleSeeking(el)
    const onSeeked = () => {
      tracker.handleSeeked(el)
      flushSegments()
    }
    const onRateChange = () => {
      tracker.handleRateChange(el)
      flushSegments()
    }
    const onTimeUpdate = () => tracker.handleTimeUpdate(el)

    el.addEventListener('play', onPlay)
    el.addEventListener('pause', onPause)
    el.addEventListener('seeking', onSeeking)
    el.addEventListener('seeked', onSeeked)
    el.addEventListener('ratechange', onRateChange)
    el.addEventListener('timeupdate', onTimeUpdate)

    return () => {
      el.removeEventListener('play', onPlay)
      el.removeEventListener('pause', onPause)
      el.removeEventListener('seeking', onSeeking)
      el.removeEventListener('seeked', onSeeked)
      el.removeEventListener('ratechange', onRateChange)
      el.removeEventListener('timeupdate', onTimeUpdate)
    }
  }, [video?.id, tracker, flushSegments])

  useEffect(() => {
    const el = videoRef.current
    if (!el) return

    const handleTimeUpdate = () => {
      const current = el.currentTime
      if (transcript.segments.length === 0) {
        setActiveSegmentIndex(null)
        return
      }

      const index = transcript.segments.findIndex((segment, idx) => {
        const start = parseVTTTimestamp(segment.start)
        const nextStart = idx < transcript.segments.length - 1
          ? parseVTTTimestamp(transcript.segments[idx + 1].start)
          : Infinity
        return current >= start && current < nextStart
      })

      setActiveSegmentIndex(index >= 0 ? index : null)
    }

    el.addEventListener('timeupdate', handleTimeUpdate)
    return () => {
      el.removeEventListener('timeupdate', handleTimeUpdate)
    }
  }, [transcript.segments])

  useEffect(() => {
    if (activeSegmentIndex === null || !transcriptContainerRef.current || !activeSegmentRef.current) {
      return
    }

    const container = transcriptContainerRef.current
    const element = activeSegmentRef.current
    const containerRect = container.getBoundingClientRect()
    const elementRect = element.getBoundingClientRect()
    const offset = (elementRect.top - containerRect.top) + container.scrollTop - (container.clientHeight / 2) + (element.clientHeight / 2)

    container.scrollTo({
      top: offset,
      behavior: 'smooth',
    })
  }, [activeSegmentIndex])

  const hasSummary = useMemo(() => Boolean(video?.summary && video.summary.trim().length > 0), [video?.summary])

  if (loading) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <div className="text-sm text-muted-foreground">Loading video...</div>
        </div>
      </div>
    )
  }

  if (error || !video) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <div className="w-full max-w-md rounded-lg border bg-card p-6 text-center">
          <div className="mb-4 text-destructive text-lg font-medium">
            Video Unavailable
          </div>
          <div className="text-sm text-muted-foreground mb-4">
            {error || 'Video not found'}
          </div>
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Go Home
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      {/* Header */}
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img 
                src="/assets/favicon.png" 
                alt="Ascents Dialog" 
                className="h-8 w-8"
              />
              <div className="flex flex-col">
                <h1 className="text-lg font-semibold">Ascents Dialog</h1>
                <p className="text-xs text-muted-foreground">
                  {video.teamName || 'Team'} · {video.projectName || 'Project'}
                </p>
              </div>
            </div>
            <Button asChild>
              <Link to="/login">
                Sign in to access full features
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Video Player */}
      <main className="flex-1 container mx-auto px-4 py-6 max-w-5xl">
        <div className="space-y-6">
          {/* Video */}
          <div className="w-full overflow-hidden rounded-lg border bg-muted/40">
            <div className="relative aspect-video bg-black">
              {video.state === 'processing' ? (
                <div className="flex h-full items-center justify-center">
                  <div className="text-center text-white">
                    <Loader2 className="mx-auto h-12 w-12 animate-spin mb-4" />
                    <p className="text-lg font-medium">Video is processing...</p>
                    <p className="text-sm text-gray-400">Please check back later</p>
                  </div>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    className="h-full w-full"
                    controls
                    poster={video.thumbnailUrl}
                    src={video.sources.streamUrl}
                    preload="metadata"
                    onError={handleVideoError}
                    onWaiting={handleWaiting}
                    onPlaying={handlePlaying}
                    onStalled={handleStalled}
                  >
                    {captionUrl ? (
                      <track
                        key={captionUrl}
                        kind="captions"
                        src={captionUrl}
                        srcLang="en"
                        label="Transcript"
                        default={ccOn}
                      />
                    ) : null}
                    Your browser does not support the video tag.
                  </video>
                  {isBuffering && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50 text-center text-white">
                      <Loader2 className="size-10 animate-spin" />
                      <div className="text-sm font-medium">Buffering…</div>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t bg-card/60 p-2 text-xs">
              <div className="flex items-center gap-1">
                <Button
                  size="icon"
                  variant={ccOn ? 'default' : 'outline'}
                  onClick={() => setCcOn((value) => !value)}
                  title={captionUrl ? (ccOn ? 'Captions on' : 'Captions off') : 'No captions available'}
                  aria-label="Toggle captions"
                  disabled={!captionUrl}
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
                    {[0.5, 1, 1.5, 2, 3, 4, 8].map((speed) => (
                      <DropdownMenuItem key={speed} onClick={() => setPlayback(speed)}>
                        {playback === speed ? <Check className="mr-2 size-4" /> : <span className="mr-6" />}
                        {speed}×
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>

          {/* Video Info */}
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold mb-2">{video.title}</h1>
              {video.description && (
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                  {video.description}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
              {video.createdAt && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="size-3" />
                  {new Date(video.createdAt).toLocaleDateString()}
                </span>
              )}
              {video.uploadedBy && (
                <span className="inline-flex items-center gap-2">
                  {video.uploadedByAvatar && (
                    <img 
                      src={video.uploadedByAvatar} 
                      alt={video.uploadedBy}
                      className="size-5 rounded-full"
                    />
                  )}
                  <span>Uploaded by {video.uploadedBy}</span>
                </span>
              )}
            </div>
          </div>

          <Collapsible defaultOpen={false}>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium">Transcript</div>
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 transition-transform data-[state=open]:rotate-180">
                    <ChevronDown className="size-4" />
                  </Button>
                </CollapsibleTrigger>
              </div>
              <CollapsibleContent forceMount>
                <div ref={transcriptContainerRef} className="rounded-lg border p-3 text-sm text-muted-foreground max-h-40 overflow-auto">
                  {transcriptLoading ? (
                    <div className="text-xs text-muted-foreground">Loading transcript…</div>
                  ) : transcript.segments.length > 0 ? (
                    <div className="space-y-3">
                      {transcript.segments.map((segment, index) => (
                        <div
                          key={`${segment.start}-${index}`}
                          ref={activeSegmentIndex === index ? activeSegmentRef : null}
                          className={`flex gap-3 p-2 rounded transition-colors ${
                            activeSegmentIndex === index
                              ? 'bg-primary/20 border border-primary/40'
                              : 'hover:bg-muted/50'
                          }`}
                        >
                          <div
                            className={`flex-shrink-0 font-mono text-xs min-w-[5rem] ${
                              activeSegmentIndex === index
                                ? 'text-primary font-semibold'
                                : 'text-muted-foreground/70'
                            }`}
                          >
                            {segment.start.substring(0, 8)}
                          </div>
                          <div
                            className={`flex-1 ${
                              activeSegmentIndex === index
                                ? 'text-foreground font-medium'
                                : 'text-foreground/90'
                            }`}
                          >
                            {segment.text}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : transcriptError ? (
                    <div className="text-xs text-muted-foreground">{transcriptError}</div>
                  ) : (
                    <div className="text-xs text-muted-foreground">Transcript not available for this video.</div>
                  )}
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>

          {hasSummary && (
            <div className="space-y-2">
              <div className="text-sm font-medium">Summary</div>
              <div className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground space-y-2">
                <div className="space-y-3 text-foreground/90 [&_*]:break-words [&_p]:leading-relaxed [&_strong]:font-semibold [&_em]:italic [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_blockquote]:border-l-2 [&_blockquote]:border-muted [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded-md [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_table]:w-full [&_th]:border-b [&_th]:px-3 [&_th]:py-2 [&_td]:border-b [&_td]:px-3 [&_td]:py-2">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={summaryMarkdownComponents}>
                    {video.summary ?? ''}
                  </ReactMarkdown>
                </div>
                {video.summaryGeneratedAt && (
                  <div className="text-xs text-muted-foreground/80">
                    Generated on {new Date(video.summaryGeneratedAt).toLocaleString()} {video.summaryProvider ? `using ${video.summaryProvider}` : ''}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Call to Action */}
          <div className="rounded-lg border bg-muted/30 p-6 text-center">
            <h2 className="text-lg font-semibold mb-2">Want to create and share your own videos?</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Sign up for free to upload, manage, and share videos with your team.
            </p>
            <Link
              to="/login"
              className="inline-flex items-center justify-center rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Get Started
            </Link>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t bg-card mt-auto">
        <div className="container mx-auto px-4 py-4 text-center text-xs text-muted-foreground">
          <p>
            Powered by{' '}
            <Link to="/" className="hover:underline text-primary">
              Ascents Dialog
            </Link>
          </p>
        </div>
      </footer>
    </div>
  )
}
