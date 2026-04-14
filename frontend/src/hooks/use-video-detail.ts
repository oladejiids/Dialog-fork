"use client"

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { apiUrl, getApiBase } from '@/lib/api'
import type { LinkPreview } from '@/types/link-previews'
import { attachFilesToContext } from '@/lib/files-api'

export interface VideoDetail {
  id: string
  title: string
  description?: string
  summary?: string
  summaryProvider?: string
  summaryGeneratedAt?: string
  duration?: string
  createdAt: string
  uploadedById?: string
  uploadedBy?: string
  uploadedByAvatar?: string
  projectSlug: string
  projectName?: string
  views: number
  comments: number
  shares: number
  thumbnailUrl?: string
  streamUrl?: string           // Stream URL for original video playback
  downloadUrl?: string          // Download URL for original video (not transcoded)
  hlsManifestUrl?: string       // Adaptive streaming HLS manifest
  dashManifestUrl?: string      // Adaptive streaming DASH manifest
  availableQualities?: Record<string, { streamUrl: string; downloadUrl: string; resolution?: string; width?: number; height?: number; bitrate?: number; fileSizeBytes?: number }>
  state?: string                // Backend state: "processing", "transcoding", "ready", "failed"
  processing?: boolean          // Explicit processing flag
}

export interface Comment {
  id: string
  authorId: string
  author: string
  avatar?: string
  text: string
  linkPreviews?: LinkPreview[]
  createdAt: string
  timestampSec?: number
  parentCommentId?: string
  commentType?: 'user' | 'chat' | 'system'
  replies?: Comment[]
}

export interface Caption {
  id: string
  language: string
  label: string
  url: string
}

export interface TranscriptSegment {
  start: string
  end: string
  text: string
}

export interface Transcript {
  text: string
  segments: TranscriptSegment[]
}

export interface VideoMetrics {
  totalViews: number
  uniqueViewers: number
  recentViews: number // last 24 hours
  weeklyViews: number // last 7 days
}

export interface WatchSegment {
  sessionId: string
  startTime: number
  endTime: number
  playbackSpeed: number
  duration: number
  createdAt: string
}

export interface WatcherEntry {
  user: {
    id: string
    name: string
    avatarUrl?: string
  }
  segments: WatchSegment[]
  lastWatchedAt: string
}

export interface SessionTask {
  id: number
  sessionId: string
  taskId: number
  projectSlug: string
  taskNumber: number
  taskTitle: string
  progress: number
  state: string
  durationSeconds: number
  userName: string
  createdAt: string
}

const hasTranscodedOutputs = (video?: VideoDetail | null): boolean => {
  if (!video) {
    return false
  }

  const hasQualities = Boolean(video.availableQualities) && Object.keys(video.availableQualities ?? {}).length > 0
  const hasAdaptiveManifests = Boolean(video.hlsManifestUrl) || Boolean(video.dashManifestUrl)

  return hasQualities || hasAdaptiveManifests
}

const isVideoStillProcessing = (video?: VideoDetail | null): boolean => {
  // Check if backend says it's explicitly in "processing" state (not transcoding)
  const backendProcessing = Boolean(
    video?.processing ?? (video?.state && video.state.toLowerCase() === 'processing'),
  )

  if (backendProcessing) {
    return true
  }

  // Check if it's in transcoding state - this means original is available for playback
  const isTranscodingState = video?.state && video.state.toLowerCase() === 'transcoding'
  if (isTranscodingState) {
    return false // Original video is playable during transcoding
  }

  // If not explicitly processing or transcoding, check if transcoded outputs exist
  // If no outputs and no clear state, consider it still processing
  return !hasTranscodedOutputs(video) && !video?.streamUrl
}

const isVideoTranscoding = (video?: VideoDetail | null): boolean => {
  if (!video) {
    return false
  }

  // Check if state is explicitly "transcoding"
  const isTranscodingState = video.state && video.state.toLowerCase() === 'transcoding'

  // Video is transcoding if:
  // 1. Explicitly in transcoding state, OR
  // 2. Original video is available but no transcoded outputs yet (implicit transcoding)
  return isTranscodingState || (!hasTranscodedOutputs(video) && Boolean(video.streamUrl) && video.state !== 'processing')
}

const parseDurationStringToSeconds = (value?: string | null): number | null => {
  if (typeof value !== 'string') {
    return null
  }

  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }

  const parts = trimmed.split(':')
  if (parts.length === 0 || parts.length > 3) {
    return null
  }

  const numbers = parts.map((part) => {
    const parsed = Number(part)
    return Number.isFinite(parsed) ? parsed : NaN
  })

  if (numbers.some((num) => Number.isNaN(num))) {
    return null
  }

  while (numbers.length < 3) {
    numbers.unshift(0)
  }

  const [hours, minutes, seconds] = numbers
  const totalSeconds = hours * 3600 + minutes * 60 + seconds

  return totalSeconds > 0 ? totalSeconds : null
}

type JsonRecord = Record<string, unknown>

const isJsonRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value)

const getString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

const getTrimmedString = (value: unknown): string | undefined => {
  const str = getString(value)
  if (!str) return undefined
  const trimmed = str.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

const getNumber = (value: unknown): number | undefined => (typeof value === 'number' && !Number.isNaN(value) ? value : undefined)

const getBoolean = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined)

const normalizeVideoResponse = (rawInput: unknown, fallback?: VideoDetail | null): VideoDetail => {
  const raw = isJsonRecord(rawInput) ? rawInput : {}
  const previous = fallback ?? null

  const rawState = getString(raw.state)
  const normalizedState = rawState ?? previous?.state

  const sources = isJsonRecord(raw.sources) ? raw.sources : {}

  const streamUrl = getTrimmedString(raw.streamUrl) ?? getTrimmedString(sources.streamUrl) ?? previous?.streamUrl
  const downloadUrl = getTrimmedString(raw.downloadUrl) ?? getTrimmedString(sources.downloadUrl) ?? previous?.downloadUrl
  const hlsManifestUrl = getTrimmedString(raw.hlsManifestUrl) ?? getTrimmedString(sources.hlsManifestUrl) ?? previous?.hlsManifestUrl
  const dashManifestUrl = getTrimmedString(raw.dashManifestUrl) ?? getTrimmedString(sources.dashManifestUrl) ?? previous?.dashManifestUrl
  const thumbnailUrl = getTrimmedString(raw.thumbnailUrl) ?? previous?.thumbnailUrl
  
  // Parse availableQualities if present
  const availableQualities = isJsonRecord(raw.availableQualities) 
    ? Object.fromEntries(
        Object.entries(raw.availableQualities)
          .filter(([, value]) => isJsonRecord(value))
          .map(([key, value]) => {
            const quality = value as JsonRecord
            return [
              key,
              {
                streamUrl: getTrimmedString(quality.streamUrl) ?? '',
                downloadUrl: getTrimmedString(quality.downloadUrl) ?? '',
                resolution: getTrimmedString(quality.resolution),
                width: getNumber(quality.width),
                height: getNumber(quality.height),
                bitrate: getNumber(quality.bitrate),
                fileSizeBytes: getNumber(quality.fileSizeBytes),
              }
            ]
          })
      )
    : previous?.availableQualities

  const uploadedById = getTrimmedString(raw.uploadedById) ?? previous?.uploadedById
  const uploadedBy = getTrimmedString(raw.uploadedBy) ?? previous?.uploadedBy
  const uploadedByAvatar = getTrimmedString(raw.uploadedByAvatar) ?? previous?.uploadedByAvatar

  const processingFlag = getBoolean(raw.processing)
  const computedProcessing = typeof processingFlag === 'boolean'
    ? processingFlag
    : (normalizedState ? normalizedState.toLowerCase() === 'processing' : previous?.processing ?? false)

  const createdAt = getString(raw.createdAt) ?? previous?.createdAt ?? new Date().toISOString()
  const summary = getString(raw.summary) ?? previous?.summary
  const summaryProvider = getString(raw.summaryProvider) ?? previous?.summaryProvider
  const summaryGeneratedAt = getString(raw.summaryGeneratedAt) ?? previous?.summaryGeneratedAt

  // Extract metrics data
  const metricsObj = isJsonRecord(raw.metrics) ? raw.metrics : {}
  const views = getNumber(metricsObj.totalViews) ?? getNumber(raw.views) ?? previous?.views ?? 0
  const comments = getNumber(metricsObj.comments) ?? getNumber(raw.comments) ?? previous?.comments ?? 0
  const shares = getNumber(metricsObj.shares) ?? getNumber(raw.shares) ?? previous?.shares ?? 0

  return {
    id: getString(raw.id) ?? previous?.id ?? '',
    title: getString(raw.title) ?? previous?.title ?? '',
    description: getString(raw.description) ?? previous?.description,
  summary,
  summaryProvider,
  summaryGeneratedAt,
    duration: getString(raw.duration) ?? previous?.duration,
    createdAt,
    uploadedById,
    uploadedBy,
    uploadedByAvatar,
    projectSlug: getTrimmedString(raw.projectSlug) ?? previous?.projectSlug ?? '',
    projectName: getString(raw.projectName) ?? previous?.projectName,
    views,
    comments,
    shares,
    thumbnailUrl,
    streamUrl,
    downloadUrl,
    hlsManifestUrl,
    dashManifestUrl,
    availableQualities,
    state: normalizedState,
    processing: computedProcessing,
  }
}

const normalizeCommentRecord = (input: unknown): Comment | null => {
  if (!isJsonRecord(input)) {
    return null
  }

  // Backend sends nested author object: { id, name, avatarUrl }
  const authorInfo = isJsonRecord(input.author) ? input.author : {}
  const userInfo = isJsonRecord(input.user) ? input.user : {}
  const fallbackId = `comment-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`

  const authorId = getTrimmedString(authorInfo.id)
    ?? getTrimmedString(input.authorId)
    ?? getTrimmedString(userInfo.id)
    ?? ''

  const author = getTrimmedString(authorInfo.name)
    ?? getTrimmedString(input.userName)
    ?? getTrimmedString(userInfo.name)
    ?? 'Unknown User'

  const avatar = getTrimmedString(authorInfo.avatarUrl)
    ?? getTrimmedString(input.avatar)
    ?? getTrimmedString(input.avatarUrl)
    ?? getTrimmedString(userInfo.avatar)
    ?? getTrimmedString(userInfo.avatarUrl)

  const id = getTrimmedString(input.id)
    ?? getTrimmedString(input.ID)
    ?? getTrimmedString(input.commentId)
    ?? fallbackId

  const text = getString(input.text) ?? ''
  const createdAt = getString(input.createdAt) ?? new Date().toISOString()
  const timestampSec = typeof input.timestampSec === 'number' ? input.timestampSec : undefined
  const parentCommentId = getTrimmedString(input.parentCommentId)
  const commentType = getString(input.commentType) as 'user' | 'chat' | 'system' | undefined
  const linkPreviews = Array.isArray(input.linkPreviews)
    ? input.linkPreviews
        .map((item) => {
          if (!isJsonRecord(item)) return null
          const url = getTrimmedString(item.url)
          const normalizedUrl = getTrimmedString(item.normalizedUrl)
          if (!url || !normalizedUrl) return null
          return {
            url,
            normalizedUrl,
            title: getTrimmedString(item.title),
            description: getTrimmedString(item.description),
            siteName: getTrimmedString(item.siteName),
            thumbnailUrl: getTrimmedString(item.thumbnailUrl),
            faviconUrl: getTrimmedString(item.faviconUrl),
            contentType: getTrimmedString(item.contentType),
            provider: getTrimmedString(item.provider),
            fetchedAt: getTrimmedString(item.fetchedAt),
            expiresAt: getTrimmedString(item.expiresAt),
          } as LinkPreview
        })
        .filter((preview): preview is LinkPreview => preview !== null)
    : undefined

  // Normalize replies if present
  const replies = Array.isArray(input.replies)
    ? input.replies
        .map(normalizeCommentRecord)
        .filter((reply): reply is Comment => reply !== null)
    : undefined

  return {
    id,
    authorId,
    author,
    avatar,
    text,
    linkPreviews,
    createdAt,
    timestampSec,
    parentCommentId,
    commentType,
    replies,
  }
}

const normalizeCaptionRecord = (input: unknown, toAbsoluteUrl: (value?: string | null) => string | undefined): Caption | null => {
  if (!isJsonRecord(input)) {
    console.warn('[Captions] Not a JSON record:', input)
    return null
  }

  const id = getTrimmedString(input.id) ?? getTrimmedString(input.ID)
  const language = getTrimmedString(input.language) ?? getTrimmedString(input.lang) ?? getTrimmedString(input.Lang)
  const rawUrl = getTrimmedString(input.url) ?? getTrimmedString(input.URL)
  const labelValue = getTrimmedString(input.label) ?? getTrimmedString(input.Label)

  const url = rawUrl ? toAbsoluteUrl(rawUrl) : undefined

  console.log('[Captions] Normalizing caption:', { 
    input, 
    id, 
    language, 
    rawUrl, 
    url, 
    labelValue 
  })

  if (!id || !language || !url) {
    console.warn('[Captions] Missing required fields:', { id, language, url })
    return null
  }

  return {
    id,
    language,
    label: labelValue ?? language.toUpperCase(),
    url,
  }
}

const normalizeTranscriptPayload = (input: unknown): Transcript => {
  // Default empty transcript
  const emptyTranscript: Transcript = { text: '', segments: [] }
  
  if (!isJsonRecord(input)) {
    return emptyTranscript
  }
  
  const text = getString(input.text) ?? ''
  
  // Parse segments if they exist
  const rawSegments = input.segments
  const segments: TranscriptSegment[] = []
  
  if (Array.isArray(rawSegments)) {
    for (const seg of rawSegments) {
      if (isJsonRecord(seg)) {
        const start = getString(seg.start)
        const end = getString(seg.end)
        const segText = getString(seg.text)
        
        if (start && end && segText) {
          segments.push({ start, end, text: segText })
        }
      }
    }
  }
  
  return { text, segments }
}

const normalizeMetricsPayload = (input: unknown): VideoMetrics | null => {
  if (!isJsonRecord(input)) {
    return null
  }
  
  const totalViews = getNumber(input.totalViews) ?? 0
  const uniqueViewers = getNumber(input.uniqueViewers) ?? 0
  const recentViews = getNumber(input.recentViews) ?? 0
  const weeklyViews = getNumber(input.weeklyViews) ?? 0
  
  return {
    totalViews,
    uniqueViewers,
    recentViews,
    weeklyViews,
  }
}

const normalizeWatchersPayload = (input: unknown): WatcherEntry[] => {
  if (!isJsonRecord(input)) {
    return []
  }

  const rawWatchers = Array.isArray(input.watchers) ? input.watchers : []
  const normalized: WatcherEntry[] = []

  for (const watcher of rawWatchers) {
    if (!isJsonRecord(watcher) || !isJsonRecord(watcher.user)) {
      continue
    }

    const segmentsRaw = Array.isArray(watcher.segments) ? watcher.segments : []
    const segments: WatchSegment[] = []

    for (const segment of segmentsRaw) {
      if (!isJsonRecord(segment)) {
        continue
      }

      const sessionId = getTrimmedString(segment.sessionId)
      const startTime = getNumber(segment.startTime)
      const endTime = getNumber(segment.endTime)
      const playbackSpeed = getNumber(segment.playbackSpeed)
      const duration = getNumber(segment.duration)
      const createdAt = getString(segment.createdAt)

      if (!sessionId || typeof startTime !== 'number' || typeof endTime !== 'number' || typeof playbackSpeed !== 'number' || typeof duration !== 'number' || !createdAt) {
        continue
      }

      segments.push({
        sessionId,
        startTime,
        endTime,
        playbackSpeed,
        duration,
        createdAt,
      })
    }

    if (segments.length === 0) {
      continue
    }

    // For anonymous viewers, id is empty string and name contains "Anonymous (IP)"
    const userId = getTrimmedString(watcher.user.id) ?? ''
    const userName = getTrimmedString(watcher.user.name)
    
    // Skip if there's no name at all (shouldn't happen)
    if (!userName) {
      continue
    }

    const user = {
      id: userId,
      name: userName,
      avatarUrl: getTrimmedString(watcher.user.avatarUrl) ?? undefined,
    }

    const lastWatchedAt = getString(watcher.lastWatchedAt) ?? segments[segments.length - 1].createdAt

    normalized.push({
      user,
      segments,
      lastWatchedAt,
    })
  }

  return normalized
}

export function useVideoDetail(videoId: string) {
  const [video, setVideo] = useState<VideoDetail | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [captions, setCaptions] = useState<Caption[]>([])
  const [transcript, setTranscript] = useState<Transcript>({ text: '', segments: [] })
  const [metrics, setMetrics] = useState<VideoMetrics | null>(null)
  const [watchers, setWatchers] = useState<WatcherEntry[]>([])
  const [reflectionTasks, setReflectionTasks] = useState<SessionTask[]>([])
  const [timelineDurationSeconds, setTimelineDurationSeconds] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const wasProcessingRef = useRef(false)

  const rawApiBase = getApiBase()
  const resolvedApiBase = useMemo(() => {
    if (/^https?:\/\//i.test(rawApiBase)) {
      return rawApiBase
    }
    if (typeof window !== 'undefined') {
      return new URL(rawApiBase, window.location.origin).toString()
    }
    return rawApiBase
  }, [rawApiBase])

  const makeAbsoluteUrl = useCallback((value?: string | null): string | undefined => {
    const raw = value?.trim()
    if (!raw) {
      return undefined
    }

    if (/^https?:\/\//i.test(raw)) {
      return raw
    }

    try {
      return new URL(raw, resolvedApiBase).toString()
    } catch {
      if (typeof window !== 'undefined') {
        try {
          return new URL(raw, window.location.origin).toString()
        } catch (innerErr) {
          console.warn('Failed to resolve media URL', innerErr)
        }
      }
      return raw
    }
  }, [resolvedApiBase])

  const seedTimelineDuration = useCallback((candidate: number | null) => {
    if (!candidate || candidate <= 0) {
      return
    }
    setTimelineDurationSeconds(prev => (prev === null ? candidate : prev))
  }, [])

  const overrideTimelineDuration = useCallback((candidate: number | null) => {
    if (!candidate || candidate <= 0) {
      return
    }
    setTimelineDurationSeconds(prev => {
      if (prev === null) {
        return candidate
      }
      return candidate > prev ? candidate : prev
    })
  }, [])

  const fetchWatchers = useCallback(async ({ silent }: { silent?: boolean } = {}): Promise<void> => {
    if (!videoId) return

    try {
      const response = await fetch(apiUrl(`videos/${videoId}/watch-segments`), {
        credentials: 'include',
        cache: 'no-store',
      })

      if (!response.ok) {
        if (!silent) {
          console.warn('[Watchers] Failed to fetch watch segments:', response.status, response.statusText)
        }
        return
      }

      const payload = await response.json()
      const normalized = normalizeWatchersPayload(payload)
      setWatchers(normalized)

      if (timelineDurationSeconds === null && normalized.length > 0) {
        const fallback = normalized.reduce((max, watcherEntry) => {
          const watcherMax = watcherEntry.segments.reduce((innerMax, segment) => Math.max(innerMax, segment.endTime), 0)
          return Math.max(max, watcherMax)
        }, 0)

        if (fallback > 0) {
          seedTimelineDuration(fallback)
        }
      }
    } catch (err) {
      if (!silent) {
        console.warn('[Watchers] Error loading watch segments', err)
      }
    }
  }, [videoId, timelineDurationSeconds, seedTimelineDuration])

  const fetchReflectionTasks = useCallback(async (options: { silent?: boolean } = {}): Promise<void> => {
    if (!videoId) return
    try {
      const response = await fetch(apiUrl(`videos/${videoId}/reflection-tasks`), {
        credentials: 'include',
        cache: 'no-store',
      })
      if (!response.ok) return
      const data = await response.json()
      setReflectionTasks(data)
    } catch (err) {
      if (!options.silent) {
        console.warn('[ReflectionTasks] Error loading reflection tasks', err)
      }
    }
  }, [videoId])

  const fetchVideoDetail = useCallback(async (options: { silent?: boolean; includeAncillary?: boolean } = {}) => {
    const { silent = false, includeAncillary = !silent } = options
    if (!videoId) return

    if (!silent) {
      setLoading(true)
      setError(null)
    }

    try {
      const videoResponse = await fetch(apiUrl(`videos/${videoId}`), {
        credentials: 'include',
        cache: 'no-store',
      })

      if (!videoResponse.ok) {
        // If user is not authenticated, redirect to home/login
        if (videoResponse.status === 401 || videoResponse.status === 403) {
          window.location.href = '/'
          return
        }
        throw new Error('Failed to fetch video details')
      }

      const videoData = await videoResponse.json()
      
      // Extract metrics if present in the response
      if (isJsonRecord(videoData) && isJsonRecord(videoData.metrics)) {
        const metricsData = normalizeMetricsPayload(videoData.metrics)
        setMetrics(metricsData)
      }
      
      setVideo(prev => {
        const normalized = normalizeVideoResponse(videoData, prev)
        const derivedDuration = parseDurationStringToSeconds(normalized.duration)
        if (derivedDuration) {
          seedTimelineDuration(derivedDuration)
        }
        
        // Make URLs absolute
        const absoluteQualities = normalized.availableQualities
          ? Object.fromEntries(
              Object.entries(normalized.availableQualities).map(([key, quality]) => [
                key,
                {
                  ...quality,
                  streamUrl: makeAbsoluteUrl(quality.streamUrl) ?? quality.streamUrl,
                  downloadUrl: makeAbsoluteUrl(quality.downloadUrl) ?? quality.downloadUrl,
                }
              ])
            )
          : undefined
        
        return {
          ...normalized,
          streamUrl: makeAbsoluteUrl(normalized.streamUrl),
          downloadUrl: makeAbsoluteUrl(normalized.downloadUrl),
          thumbnailUrl: makeAbsoluteUrl(normalized.thumbnailUrl),
          availableQualities: absoluteQualities,
        }
      })

      if (includeAncillary) {
        const [commentsResponse, captionsResponse, transcriptResponse] = await Promise.all([
          fetch(apiUrl(`videos/${videoId}/comments`), { credentials: 'include', cache: 'no-store' }),
          fetch(apiUrl(`videos/${videoId}/captions`), { credentials: 'include', cache: 'no-store' }),
          fetch(apiUrl(`videos/${videoId}/transcript`), { credentials: 'include', cache: 'no-store' }),
        ])

        if (commentsResponse.ok) {
          const commentsData = await commentsResponse.json()
          const rawComments = Array.isArray(commentsData)
            ? commentsData
            : (isJsonRecord(commentsData) && Array.isArray(commentsData.comments)
              ? (commentsData.comments as unknown[])
              : [])

          const normalizedComments = rawComments
            .map(normalizeCommentRecord)
            .filter((comment): comment is Comment => comment !== null)

          setComments(normalizedComments)
        }

        if (captionsResponse.ok) {
          const captionsData = await captionsResponse.json()
          console.log('[Captions] Raw response:', captionsData)
          
          const rawCaptions = Array.isArray(captionsData)
            ? captionsData
            : (isJsonRecord(captionsData) && Array.isArray(captionsData.captions)
              ? (captionsData.captions as unknown[])
              : [])

          console.log('[Captions] Raw captions array:', rawCaptions)

          const normalizedCaptions = rawCaptions
            .map(item => normalizeCaptionRecord(item, makeAbsoluteUrl))
            .filter((caption): caption is Caption => caption !== null)

          console.log('[Captions] Normalized captions:', normalizedCaptions)
          setCaptions(normalizedCaptions)
        } else {
          console.warn('[Captions] Failed to fetch captions:', captionsResponse.status, captionsResponse.statusText)
        }

        if (transcriptResponse.ok) {
          const transcriptData = await transcriptResponse.json()
          setTranscript(normalizeTranscriptPayload(transcriptData))
        }

        // Fetch watch segment data in parallel but ignore failures for resiliency
        fetchWatchers({ silent: true }).catch(() => {
          /* no-op */
        })

        if (videoData.projectSlug === 'reflections') {
          fetchReflectionTasks({ silent: true }).catch(() => {
            /* no-op */
          })
        }
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load video')
      }
    } finally {
      if (!silent) {
        setLoading(false)
      }
    }
  }, [videoId, makeAbsoluteUrl, fetchWatchers, seedTimelineDuration])

  useEffect(() => {
    fetchVideoDetail()
  }, [fetchVideoDetail])

  useEffect(() => {
    if (!videoId) {
      return
    }

    fetchWatchers({ silent: true }).catch(() => {
      /* ignore */
    })

    const intervalId = window.setInterval(() => {
      fetchWatchers({ silent: true }).catch(() => {
        /* ignore */
      })
    }, 15000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [videoId, fetchWatchers])

  useEffect(() => {
    if (!video || !video.projectSlug || !video.id) {
      return
    }
    if (timelineDurationSeconds !== null) {
      return
    }

    let cancelled = false

    const load = async () => {
      try {
        const response = await fetch(apiUrl(`projects/${video.projectSlug}/videos`), {
          credentials: 'include',
          cache: 'no-store',
        })

        if (!response.ok) {
          return
        }

        const data = await response.json()
        if (!Array.isArray(data)) {
          return
        }

        for (const item of data) {
          if (!isJsonRecord(item)) {
            continue
          }
          const id = getTrimmedString(item.id) ?? getTrimmedString(item.ID)
          if (!id || id !== video.id) {
            continue
          }

          const durationStr = getString(item.duration) ?? getString(item.Duration)
          const durationSeconds = parseDurationStringToSeconds(durationStr)
          if (!cancelled) {
            overrideTimelineDuration(durationSeconds)
          }
          break
        }
      } catch {
        // Best-effort; ignore failures
      }
    }

    load()

    return () => {
      cancelled = true
    }
  }, [video, timelineDurationSeconds, overrideTimelineDuration])

  const computedProcessing = isVideoStillProcessing(video)
  const computedTranscoding = isVideoTranscoding(video)

  // Debug logging for video state
  useEffect(() => {
    if (video) {
      console.log('[VideoDetail] State check:', {
        videoId: video.id,
        state: video.state,
        processing: video.processing,
        hasStreamUrl: Boolean(video.streamUrl),
        hasQualities: Boolean(video.availableQualities && Object.keys(video.availableQualities).length > 0),
        hasManifests: Boolean(video.hlsManifestUrl || video.dashManifestUrl),
        computedProcessing,
        computedTranscoding,
      })
    }
  }, [video, computedProcessing, computedTranscoding])

  useEffect(() => {
    const wasProcessing = wasProcessingRef.current

    // Poll during both processing and transcoding
    if (computedProcessing || computedTranscoding) {
      wasProcessingRef.current = true
      fetchVideoDetail({ silent: true })
      const intervalId = window.setInterval(() => {
        fetchVideoDetail({ silent: true })
      }, 5000)

      return () => {
        window.clearInterval(intervalId)
      }
    }

    if (wasProcessing) {
      wasProcessingRef.current = false
      fetchVideoDetail({ silent: true, includeAncillary: true })
    } else {
      wasProcessingRef.current = false
    }
  }, [computedProcessing, computedTranscoding, fetchVideoDetail])

  const addComment = async (
    text: string,
    timestampSec?: number,
    parentCommentId?: string,
    attachmentFileIds: string[] = [],
  ): Promise<boolean> => {
    if (!videoId) return false

    try {
      const payload: { text: string; timestampSec?: number; parentCommentId?: string } = { text }
      if (timestampSec !== undefined) {
        payload.timestampSec = timestampSec
      }
      if (parentCommentId !== undefined) {
        payload.parentCommentId = parentCommentId
      }
      const response = await fetch(apiUrl(`videos/${videoId}/comments`), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })

      if (!response.ok) {
        throw new Error('Failed to add comment')
      }

      const newCommentData = await response.json()
      const normalizedComment = normalizeCommentRecord(newCommentData)
      if (normalizedComment) {
        if (attachmentFileIds.length > 0) {
          await attachFilesToContext({
            contextType: "video",
            contextId: videoId,
            fileIds: attachmentFileIds,
            caption: normalizedComment.id,
          })
        }
        setComments(prev => {
          if (parentCommentId) {
            // Helper function to recursively find and add reply to the parent comment
            const addReplyToComment = (comment: Comment): Comment => {
              if (comment.id === parentCommentId) {
                return {
                  ...comment,
                  replies: [...(comment.replies ?? []), normalizedComment]
                }
              }
              // Recursively search in nested replies
              if (comment.replies && comment.replies.length > 0) {
                return {
                  ...comment,
                  replies: comment.replies.map(addReplyToComment)
                }
              }
              return comment
            }

            // Find the parent comment (could be nested)
            return prev.map(addReplyToComment)
          } else {
            // Adding a top-level comment
            return [...prev, normalizedComment]
          }
        })
        // Only increment comment count for top-level comments
        if (!parentCommentId) {
          setVideo(prev => {
            if (!prev) return prev
            return {
              ...prev,
              comments: prev.comments + 1
            }
          })
        }
      }
      return true
    } catch {
      return false
    }
  }

  const deleteComment = async (commentId: string): Promise<boolean> => {
    if (!videoId) return false

    try {
  const response = await fetch(apiUrl(`videos/${videoId}/comments/${commentId}`), {
        method: 'DELETE',
        credentials: 'include',
      })

      if (!response.ok) {
        throw new Error('Failed to delete comment')
      }

      setComments(prev => prev.filter(c => c.id !== commentId))
      // Update the video's comment count (ensure it doesn't go below 0)
      setVideo(prev => {
        if (!prev) return prev
        return {
          ...prev,
          comments: Math.max(0, prev.comments - 1)
        }
      })
      return true
    } catch {
      return false
    }
  }

  const updateVideo = async (updates: Partial<Pick<VideoDetail, 'title' | 'description'>>): Promise<boolean> => {
    if (!videoId) return false

    try {
  const response = await fetch(apiUrl(`videos/${videoId}`), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      })

      if (!response.ok) {
        throw new Error('Failed to update video')
      }

      const updatedVideo = await response.json()
      setVideo(prev => normalizeVideoResponse(updatedVideo, prev))
      return true
    } catch {
      return false
    }
  }

  const deleteVideo = async (): Promise<boolean> => {
    if (!videoId) return false

    try {
  const response = await fetch(apiUrl(`videos/${videoId}`), {
        method: 'DELETE',
        credentials: 'include',
      })

      return response.ok
    } catch {
      return false
    }
  }

  const trackView = useCallback(async (): Promise<void> => {
    if (!videoId) return

    try {
  await fetch(apiUrl(`videos/${videoId}/views`), {
        method: 'POST',
        credentials: 'include',
      })
    } catch {
      // Silently fail for view tracking
    }
  }, [videoId])

  const refetch = useCallback(async (): Promise<void> => {
    await fetchVideoDetail({ silent: true, includeAncillary: false })
  }, [fetchVideoDetail])

  return {
    video,
    comments,
    captions,
    transcript,
    metrics,
    watchers,
    timelineDurationSeconds,
    loading,
    error,
    addComment,
    deleteComment,
    updateVideo,
    deleteVideo,
    trackView,
    addReflectionTask: async (taskId: number, projectSlug: string, taskNumber: number): Promise<boolean> => {
      if (!videoId) return false
      try {
        const response = await fetch(apiUrl(`videos/${videoId}/reflection-tasks`), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ taskId, projectSlug, taskNumber })
        })
        if (!response.ok) return false
        const newTask = await response.json()
        setReflectionTasks(prev => [...prev, newTask])
        return true
      } catch {
        return false
      }
    },
    updateReflectionTask: async (sessionTaskId: number, progress: number, state: string): Promise<boolean> => {
      if (!videoId) return false
      try {
        const response = await fetch(apiUrl(`videos/${videoId}/reflection-tasks/${sessionTaskId}`), {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ progress, state })
        })
        if (!response.ok) return false
        const updatedTask = await response.json()
        setReflectionTasks(prev => prev.map(t => t.id === sessionTaskId ? updatedTask : t))
        return true
      } catch {
        return false
      }
    },
    unlinkReflectionTask: async (sessionTaskId: number): Promise<boolean> => {
      if (!videoId) return false
      try {
        const response = await fetch(apiUrl(`videos/${videoId}/reflection-tasks/${sessionTaskId}`), {
          method: 'DELETE',
          credentials: 'include',
        })
        if (!response.ok) return false
        setReflectionTasks(prev => prev.filter(t => t.id !== sessionTaskId))
        return true
      } catch {
        return false
      }
    },
    refetch,
    refreshWatchers: fetchWatchers,
    refreshReflectionTasks: fetchReflectionTasks,
    reflectionTasks,
    isProcessing: computedProcessing,
    isTranscoding: computedTranscoding,
  }
}
