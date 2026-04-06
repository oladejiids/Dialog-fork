"use client"
import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useParams, Link } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { summaryMarkdownComponents } from '@/lib/markdown-components'
import { apiUrl } from '@/lib/api'
import { Loader2, Calendar, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useVideoWatchTracker } from '@/hooks/use-video-watch-tracker'
import { useVideoMetaTags } from '@/hooks/use-video-meta-tags'
import { VideoPlayer } from '@/components/partials/video-player'
import { TranscriptViewer } from '@/components/partials/transcript-viewer'
import { TimestampedCommentsPanel } from '@/components/partials/timestamped-comments'
import type { LinkPreview } from '@/types/link-previews'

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
    hlsManifestUrl?: string
    dashManifestUrl?: string
  }
  availableQualities?: Record<string, { streamUrl: string; downloadUrl: string; resolution?: string }>
  uploadedById?: string
  uploadedBy?: string
  uploadedByAvatar?: string
}

type Caption = {
  id: string
  url: string
  language: string
  label: string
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

type Comment = {
  id: string
  authorId: string
  author: string
  avatar?: string
  text: string
  linkPreviews?: LinkPreview[]
  createdAt: string
  timestampSec?: number
}

type RawCaptionTrack = {
  id?: string
  fileUUID?: string | null
  language?: string | null
  label?: string | null
}

const isRawCaptionTrack = (value: unknown): value is RawCaptionTrack => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const record = value as Record<string, unknown>
  return typeof record.fileUUID === 'string' || record.fileUUID === null || typeof record.id === 'string'
}

export default function SharedVideoPlayer() {
  const { shareId } = useParams<{ shareId: string }>()
  const [video, setVideo] = useState<VideoDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [captions, setCaptions] = useState<Caption[]>([])
  const [transcript, setTranscript] = useState<TranscriptResponse>({ text: '', segments: [] })
  const [transcriptError, setTranscriptError] = useState<string | null>(null)
  const [transcriptLoading, setTranscriptLoading] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [comments, setComments] = useState<Comment[]>([])

  // Use meta tags hook for social sharing
  useVideoMetaTags(video)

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

  useEffect(() => {
    const fetchCaptions = async () => {
      if (!shareId) return
      try {
        const response = await fetch(apiUrl(`share/${shareId}/video/captions`), {
          credentials: 'include',
        })

        if (!response.ok) {
          throw new Error(`status ${response.status}`)
        }

        const data = await response.json()
        if (Array.isArray(data)) {
          // Transform backend caption format to VideoPlayer format
          const formattedCaptions: Caption[] = data
            .filter(isRawCaptionTrack)
            .filter((track) => Boolean(track.fileUUID))
            .map((track, index) => {
              const id = track.id ?? `caption-${index}`
              return {
                id,
                url: apiUrl(`share/${shareId}/video/captions/${id}/file`),
                language: track.language || 'en',
                label: track.label || 'Captions',
              }
            })
          setCaptions(formattedCaptions)
        }
      } catch (err) {
        console.warn('Failed to load captions for shared video:', err)
        setCaptions([])
      }
    }

    fetchCaptions()
  }, [shareId])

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

  // Fetch comments for shared video
  useEffect(() => {
    const fetchComments = async () => {
      if (!shareId) return
      try {
        const response = await fetch(apiUrl(`share/${shareId}/video/comments`), {
          credentials: 'include',
        })

        if (!response.ok) {
          throw new Error(`status ${response.status}`)
        }

        const data = await response.json()
        if (Array.isArray(data)) {
          const normalizedComments: Comment[] = data.map((c: Record<string, unknown>) => ({
            id: String(c.id ?? ''),
            authorId: String((c.author as Record<string, unknown>)?.id ?? c.authorId ?? ''),
            author: String((c.author as Record<string, unknown>)?.name ?? 'Unknown'),
            avatar: String((c.author as Record<string, unknown>)?.avatarUrl ?? ''),
            text: String(c.text ?? ''),
            linkPreviews: Array.isArray(c.linkPreviews)
              ? c.linkPreviews
                  .map((item) => {
                    if (!item || typeof item !== 'object') return null
                    const p = item as Record<string, unknown>
                    const url = typeof p.url === 'string' ? p.url : ''
                    const normalizedUrl = typeof p.normalizedUrl === 'string' ? p.normalizedUrl : ''
                    if (!url || !normalizedUrl) return null
                    return {
                      url,
                      normalizedUrl,
                      title: typeof p.title === 'string' ? p.title : undefined,
                      description: typeof p.description === 'string' ? p.description : undefined,
                      siteName: typeof p.siteName === 'string' ? p.siteName : undefined,
                      thumbnailUrl: typeof p.thumbnailUrl === 'string' ? p.thumbnailUrl : undefined,
                      faviconUrl: typeof p.faviconUrl === 'string' ? p.faviconUrl : undefined,
                      contentType: typeof p.contentType === 'string' ? p.contentType : undefined,
                      provider: typeof p.provider === 'string' ? p.provider : undefined,
                      fetchedAt: typeof p.fetchedAt === 'string' ? p.fetchedAt : undefined,
                      expiresAt: typeof p.expiresAt === 'string' ? p.expiresAt : undefined,
                    } as LinkPreview
                  })
                  .filter((preview): preview is LinkPreview => preview !== null)
              : undefined,
            createdAt: String(c.createdAt ?? ''),
            timestampSec: typeof c.timestampSec === 'number' ? c.timestampSec : undefined,
          }))
          setComments(normalizedComments)
        }
      } catch (err) {
        console.warn('Failed to load comments for shared video:', err)
        setComments([])
      }
    }

    fetchComments()
  }, [shareId])

  const handlePlay = useCallback(() => {
    if (videoRef.current) {
      tracker.handlePlay(videoRef.current)
    }
  }, [tracker])

  const handlePause = useCallback(() => {
    if (videoRef.current) {
      tracker.handlePause(videoRef.current)
    }
    flushSegments()
  }, [tracker, flushSegments])

  const handleSeeking = useCallback(() => {
    if (videoRef.current) {
      tracker.handleSeeking(videoRef.current)
    }
  }, [tracker])

  const handleSeeked = useCallback(() => {
    if (videoRef.current) {
      tracker.handleSeeked(videoRef.current)
    }
    flushSegments()
  }, [tracker, flushSegments])

  const handleRateChange = useCallback(() => {
    if (videoRef.current) {
      tracker.handleRateChange(videoRef.current)
    }
    flushSegments()
  }, [tracker, flushSegments])

  // Track current time for transcript viewer (also handled via onTimeUpdate prop)
  useEffect(() => {
    const el = videoRef.current
    if (!el) return

    const handleTimeUpdate = () => {
      setCurrentTime(el.currentTime)
      tracker.handleTimeUpdate(el)
    }

    el.addEventListener('timeupdate', handleTimeUpdate)

    return () => {
      el.removeEventListener('timeupdate', handleTimeUpdate)
    }
  }, [tracker])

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
      <main className="flex-1 container mx-auto px-4 py-6 max-w-7xl">
        <div className="flex gap-6">
          {/* Left side - video and info */}
          <div className="flex-1 min-w-0 space-y-6">
          {/* Video */}
          <VideoPlayer
            videoRef={videoRef}
            streamUrl={video.sources.streamUrl}
            hlsManifestUrl={video.sources.hlsManifestUrl}
            dashManifestUrl={video.sources.dashManifestUrl}
            posterUrl={video.thumbnailUrl}
            videoState={video.state}
            captions={captions}
            availableQualities={video.availableQualities}
            comments={comments}
            onPlay={handlePlay}
            onPause={handlePause}
            onSeeking={handleSeeking}
            onSeeked={handleSeeked}
            onRateChange={handleRateChange}
            onTimeUpdate={setCurrentTime}
            processingMessage="Video is processing..."
            processingSubMessage="Please check back later"
            showTranscodingBanner={true}
          />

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
                {transcriptLoading ? (
                  <div className="rounded-lg border p-3 text-sm text-muted-foreground">
                    <div className="text-xs text-muted-foreground">Loading transcript…</div>
                  </div>
                ) : transcript.segments.length > 0 ? (
                  <TranscriptViewer
                    segments={transcript.segments}
                    currentTime={currentTime}
                    videoElement={videoRef.current}
                    onSeek={(time) => {
                      if (videoRef.current) {
                        videoRef.current.currentTime = time
                      }
                    }}
                    enableDenseMode={true}
                  />
                ) : transcriptError ? (
                  <div className="rounded-lg border p-3 text-sm text-muted-foreground">
                    <div className="text-xs text-muted-foreground">{transcriptError}</div>
                  </div>
                ) : (
                  <div className="rounded-lg border p-3 text-sm text-muted-foreground">
                    <div className="text-xs text-muted-foreground">Transcript not available for this video.</div>
                  </div>
                )}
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

          {/* Right side - comments sidebar */}
          {comments.length > 0 && (
            <div className="w-80 shrink-0 hidden lg:block">
              <div className="sticky top-4 rounded-lg border bg-card">
                <TimestampedCommentsPanel
                  comments={comments}
                  currentTime={currentTime}
                  currentUserId={null}
                  onSeek={(time) => {
                    if (videoRef.current) {
                      videoRef.current.currentTime = time
                    }
                  }}
                  onAddComment={async () => false}
                  onDeleteComment={() => {}}
                  readOnly={true}
                  className="max-h-[calc(100vh-8rem)] overflow-y-auto"
                  storageKey={video.id}
                />
              </div>
            </div>
          )}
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
