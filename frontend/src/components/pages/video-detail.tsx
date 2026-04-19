"use client"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { MouseEvent, KeyboardEvent } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { summaryMarkdownComponents } from "@/lib/markdown-components"
import { useLocation, useNavigate, useParams, Link, Navigate, useSearchParams } from "react-router-dom"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import ShareLinksModal from "@/components/partials/share-links-modal"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
// removed Card imports as we redirect to 404 instead of inline message
import { Eye, MessageSquare, Share2, CalendarDays, Clock, MoreHorizontal, Trash2, ChevronDown, Check, X, Loader2, Download, RefreshCw, Pencil, BarChart2 } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { useRequireAuth } from "@/hooks/use-require-auth"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { useVideoDetail } from "@/hooks/use-video-detail"
import { useStreamingVideoSource } from "@/hooks/use-streaming-video-source"
import { useVideoWatchTracker } from "@/hooks/use-video-watch-tracker"
import { VideoPlayer } from "@/components/partials/video-player"
import { MoveVideoModal } from "@/components/partials/move-video-modal"
import { TimestampedCommentsPanel } from "@/components/partials/timestamped-comments"
import { VideoTasks } from "@/components/partials/video-tasks"
import { apiUrl } from "@/lib/api"
import { CreateTaskFromChatDialog } from "@/components/tasks/create-task-from-chat-dialog"
import type { ChatTaskSource } from "@/types/tasks"

const parseDurationStringToSeconds = (value: string | undefined | null): number | null => {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null

  const segments = trimmed.split(':')
  if (segments.length === 1) {
    const numeric = Number(trimmed)
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null
  }

  if (segments.length > 3) {
    return null
  }

  const numbers = segments.map(part => {
    const parsed = Number(part)
    return Number.isFinite(parsed) ? parsed : NaN
  })

  if (numbers.some(num => Number.isNaN(num))) {
    return null
  }

  while (numbers.length < 3) {
    numbers.unshift(0)
  }

  const [hours, minutes, seconds] = numbers
  return hours * 3600 + minutes * 60 + seconds
}

const formatSecondsToTimestamp = (value: number): string => {
  if (!Number.isFinite(value) || value < 0) return "0:00"
  const totalSeconds = Math.floor(value)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`
  }

  return `${minutes}:${seconds.toString().padStart(2, "0")}`
}

const truncateTaskText = (value: string, max: number): string => {
  const trimmed = value.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 3)}...`
}


export default function VideoDetailPage() {
  const { slug = "", id = "" } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()

  // Require authentication - will redirect to home if not authenticated
  useRequireAuth()

  const { video, comments, captions, transcript, metrics, watchers, timelineDurationSeconds, loading, error, addComment, deleteComment, updateVideo, deleteVideo, trackView, refetch, refreshWatchers, isProcessing, isTranscoding, reflectionTasks, addReflectionTask, updateReflectionTask, unlinkReflectionTask } = useVideoDetail(id)
  const { src: streamSource } = useStreamingVideoSource(video?.streamUrl)
  const { profile } = useAuth()
  const currentUserId = profile?.id ?? null

  // Handle 404 by checking if user is member of video's team and auto-switching
  const [checkingTeam, setCheckingTeam] = useState(false)
  const [hasAttemptedSwitch, setHasAttemptedSwitch] = useState(false)
  const [activeTab, setActiveTab] = useState<'comments' | 'tasks'>('comments')
  const [isCreateChatTaskOpen, setIsCreateChatTaskOpen] = useState(false)
  const [createChatTaskSource, setCreateChatTaskSource] = useState<ChatTaskSource | null>(null)
  const [createChatTaskTitle, setCreateChatTaskTitle] = useState("")
  const [createChatTaskDescription, setCreateChatTaskDescription] = useState("")

  const isReflectionVideo = video?.projectSlug === 'reflections'
  // Auto-switch to tasks tab if it's a reflection video and we might have tasks? 
  // No, keep comments as default but allow switching.

  useEffect(() => {
    const attemptTeamSwitch = async () => {
      // Only attempt if we have an error, haven't tried yet, and user is authenticated
      if (!error || hasAttemptedSwitch || !profile || checkingTeam || loading || !slug) {
        console.log('[TeamSwitch] Skipping attempt:', { error: !!error, hasAttemptedSwitch, hasProfile: !!profile, checkingTeam, loading, slug })
        return
      }

      console.log('[TeamSwitch] Starting team switch attempt for project:', slug)
      setCheckingTeam(true)
      setHasAttemptedSwitch(true)

      try {
        // Use the new project info endpoint to find which team owns this project
        const projectInfoResponse = await fetch(apiUrl(`projects/${slug}/info`), {
          credentials: 'include',
        })

        console.log('[TeamSwitch] Project info response status:', projectInfoResponse.status)

        if (!projectInfoResponse.ok) {
          // Project doesn't exist at all
          console.log('[TeamSwitch] Project not found')
          setCheckingTeam(false)
          return
        }

        const projectInfo = await projectInfoResponse.json()
        console.log('[TeamSwitch] Project info:', projectInfo)
        console.log('[TeamSwitch] Current team:', profile.team?.id)

        // Check if user is a member of the team that owns this project
        if (!projectInfo.isMember) {
          // User is not a member of this team, can't auto-switch
          console.log('[TeamSwitch] User is not a member of the team')
          setCheckingTeam(false)
          return
        }

        // Check if we're already on the correct team
        if (projectInfo.teamId === profile.team?.id) {
          // Already on correct team, the error is for a different reason
          console.log('[TeamSwitch] Already on correct team')
          setCheckingTeam(false)
          return
        }

        // Switch to the team that owns this project
        console.log('[TeamSwitch] Attempting to switch to team:', projectInfo.teamId)
        const switchResponse = await fetch(apiUrl('/teams/switch'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ teamId: projectInfo.teamId }),
        })

        console.log('[TeamSwitch] Switch response status:', switchResponse.status)

        if (switchResponse.ok) {
          // Team switched successfully, reload to refresh auth context and load the video
          console.log('[TeamSwitch] Switch successful, reloading page')
          window.location.reload()
          return
        }

        console.log('[TeamSwitch] Switch failed')
        setCheckingTeam(false)
      } catch (err) {
        console.error('[TeamSwitch] Error attempting team switch:', err)
        setCheckingTeam(false)
      }
    }

    attemptTeamSwitch()
  }, [error, hasAttemptedSwitch, profile, id, slug, checkingTeam, loading])

  // Local title state so owners can rename and breadcrumb follows
  const [title, setTitle] = useState("")
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [editTitle, setEditTitle] = useState("")
  useEffect(() => {
    setTitle(video?.title || "")
  }, [video?.title])

  // Update document title when video title changes
  useEffect(() => {
    if (title) {
      document.title = `${title} - Ascents Dialog`
    }
  }, [title])

  // Ensure breadcrumb uses the video title if we have it
  useEffect(() => {
    const curr = (location.state as { videoTitle?: string } | null | undefined)?.videoTitle
    const desired = title
    if (desired && curr !== desired) {
      navigate(location.pathname, { replace: true, state: Object.assign({}, location.state ?? {}, { videoTitle: desired }) })
    }
    // Only run when the path or title changes, not on state updates to avoid loops
  }, [location.pathname, location.state, title, navigate])

  const isOwner = Boolean(video?.uploadedById && profile?.id && video.uploadedById === profile.id)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [moveVideoOpen, setMoveVideoOpen] = useState(false)
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null)
  const [pendingFocusCommentId, setPendingFocusCommentId] = useState<string | null>(() => {
    const fromQuery = searchParams.get('commentId')
    return fromQuery || null
  })
  const [teamMembers, setTeamMembers] = useState<Array<{ id: string; name: string; email?: string; avatarUrl?: string }>>([])

  // If navigated with a commentId query, ensure comments are open
  useEffect(() => {
    if (pendingFocusCommentId) {
      setCommentsOpen(true)
    }
  }, [pendingFocusCommentId])

  useEffect(() => {
    if (!pendingFocusCommentId) return
    if (comments.length === 0) return
    const exists = comments.some(c => c.id === pendingFocusCommentId)
    if (!exists) return
    setHighlightedCommentId(pendingFocusCommentId)
    setPendingFocusCommentId(null)
    setTimeout(() => setHighlightedCommentId(null), 4000)
  }, [pendingFocusCommentId, comments])

  // Collapsible section states with localStorage persistence
  const [transcriptOpen, setTranscriptOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('video-detail-collapsible-states')
        if (stored) {
          const states = JSON.parse(stored)
          return states.transcript ?? false
        }
      } catch {
        // Ignore localStorage errors
      }
    }
    return false
  })

  const [summaryOpen, setSummaryOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('video-detail-collapsible-states')
        if (stored) {
          const states = JSON.parse(stored)
          return states.summary ?? false
        }
      } catch {
        // Ignore localStorage errors
      }
    }
    return false
  })

  const [metricsOpen, setMetricsOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('video-detail-collapsible-states')
        if (stored) {
          const states = JSON.parse(stored)
          return states.metrics ?? false
        }
      } catch {
        // Ignore localStorage errors
      }
    }
    return false
  })

  const [commentsOpen, setCommentsOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('video-detail-collapsible-states')
        if (stored) {
          const states = JSON.parse(stored)
          return states.comments ?? false
        }
      } catch {
        // Ignore localStorage errors
      }
    }
    return false
  })

  // When arriving from a notification with a commentId, keep comments open and focus once comments load
  useEffect(() => {
    if (pendingFocusCommentId) {
      setCommentsOpen(true)
    }
  }, [pendingFocusCommentId])

  // Save collapsible states to localStorage whenever they change
  const saveCollapsibleStates = useCallback((states: { transcript: boolean; summary: boolean; metrics: boolean; comments: boolean }) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('video-detail-collapsible-states', JSON.stringify(states))
      } catch {
        // Ignore localStorage errors
      }
    }
  }, [])

  // Update individual states and persist to localStorage
  const handleTranscriptToggle = useCallback((open: boolean) => {
    setTranscriptOpen(open)
    saveCollapsibleStates({ transcript: open, summary: summaryOpen, metrics: metricsOpen, comments: commentsOpen })
  }, [summaryOpen, metricsOpen, commentsOpen, saveCollapsibleStates])

  const handleSummaryToggle = useCallback((open: boolean) => {
    setSummaryOpen(open)
    saveCollapsibleStates({ transcript: transcriptOpen, summary: open, metrics: metricsOpen, comments: commentsOpen })
  }, [transcriptOpen, metricsOpen, commentsOpen, saveCollapsibleStates])

  const handleMetricsToggle = useCallback((open: boolean) => {
    setMetricsOpen(open)
    saveCollapsibleStates({ transcript: transcriptOpen, summary: summaryOpen, metrics: open, comments: commentsOpen })
  }, [transcriptOpen, summaryOpen, commentsOpen, saveCollapsibleStates])

  const handleCommentsToggle = useCallback((open: boolean) => {
    setCommentsOpen(open)
    saveCollapsibleStates({ transcript: transcriptOpen, summary: summaryOpen, metrics: metricsOpen, comments: open })
  }, [transcriptOpen, summaryOpen, metricsOpen, saveCollapsibleStates])

  useEffect(() => {
    if (metricsOpen) {
      refreshWatchers({ silent: true })
    }
  }, [metricsOpen, refreshWatchers])

  // Fetch team members for mentions
  useEffect(() => {
    const fetchTeamMembers = async () => {
      if (!profile?.team?.id) return
      try {
        const res = await fetch(apiUrl(`teams/${profile.team.id}/members`), { credentials: 'include' })
        if (!res.ok) return
        const data: Array<{ userId: string; name: string; email: string; avatarUrl?: string }> = await res.json()
        setTeamMembers(data.map(m => ({ id: m.userId, name: m.name, email: m.email, avatarUrl: m.avatarUrl })))
      } catch (err) {
        console.error('Failed to fetch team members for mentions', err)
      }
    }

    fetchTeamMembers()
  }, [profile?.team?.id])

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const hasCustomDurationRef = useRef(false)
  const [currentTime, setCurrentTime] = useState(0)
  // Bump when underlying player becomes ready so we can (re)attach listeners
  const [playerReadyTick, setPlayerReadyTick] = useState(0)

  // Track transcoding completion for seamless transition
  const wasTranscodingRef = useRef(false)
  const savedPlaybackStateRef = useRef<{ currentTime: number; wasPlaying: boolean } | null>(null)

  // Transcript dense mode state and refs
  const [transcriptDenseMode, setTranscriptDenseMode] = useState(false)
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null)
  const transcriptContainerRef = useRef<HTMLDivElement | null>(null)
  const activeSegmentRef = useRef<HTMLDivElement | null>(null)
  const wasPlayingBeforeDenseModeRef = useRef(false)
  const denseModePendingRef = useRef(false)

  const segmentColorBySpeed = (speed: number): string => {
    if (speed < 1) return 'bg-amber-500 border-amber-600'
    if (speed <= 1.1) return 'bg-sky-500 border-sky-600'
    if (speed <= 1.75) return 'bg-indigo-500 border-indigo-600'
    if (speed <= 2.5) return 'bg-fuchsia-500 border-fuchsia-600'
    return 'bg-rose-500 border-rose-600'
  }

  const watchActivityData = useMemo(() => {
    let currentUserFullyWatched = false

    type SegmentRender = {
      id: string
      left: number
      width: number
      label: string
      zIndex: number
      colorClass: string
      showLabel: boolean
      title: string
      start: number
      end: number
      speeds: number[]
    }

    type WatcherRender = {
      watcher: typeof watchers[number]
      segments: SegmentRender[]
    }

    if (!watchers || watchers.length === 0) {
      return {
        items: [] as WatcherRender[],
        totalDuration: timelineDurationSeconds,
        isEstimated: false,
        currentUserFullyWatched,
      }
    }

    const fallbackDuration = watchers.reduce((max, watcherItem) => {
      const watcherMax = watcherItem.segments.reduce((innerMax, segment) => Math.max(innerMax, segment.endTime), 0)
      return Math.max(max, watcherMax)
    }, 0)

    const totalDuration = (timelineDurationSeconds && timelineDurationSeconds > 0)
      ? timelineDurationSeconds
      : (fallbackDuration > 0 ? fallbackDuration : null)

    if (!totalDuration || totalDuration <= 0) {
      return {
        items: [] as WatcherRender[],
        totalDuration: null,
        isEstimated: false,
        currentUserFullyWatched,
      }
    }

    const items: WatcherRender[] = watchers.map(watcherItem => {
      const sortedSegments = [...watcherItem.segments]
        .map(seg => ({
          ...seg,
          safeStart: Math.max(0, Math.min(totalDuration, seg.startTime)),
          safeEnd: Math.max(0, Math.min(totalDuration, seg.endTime)),
        }))
        .filter(seg => seg.safeEnd > seg.safeStart)
        .sort((a, b) => a.safeStart - b.safeStart || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())

      if (sortedSegments.length === 0) {
        return null
      }

      const merged: Array<{
        start: number
        end: number
        speeds: number[]
        sessionIds: string[]
        createdAt: string
      }> = []

      const overlapEpsilon = 0.05

      for (const segment of sortedSegments) {
        const last = merged[merged.length - 1]
        if (!last) {
          merged.push({
            start: segment.safeStart,
            end: segment.safeEnd,
            speeds: [segment.playbackSpeed],
            sessionIds: [segment.sessionId],
            createdAt: segment.createdAt,
          })
          continue
        }

        if (segment.safeStart <= last.end + overlapEpsilon) {
          last.end = Math.max(last.end, segment.safeEnd)
          last.speeds.push(segment.playbackSpeed)
          if (!last.sessionIds.includes(segment.sessionId)) {
            last.sessionIds.push(segment.sessionId)
          }
          const lastCreated = new Date(last.createdAt).getTime()
          const currentCreated = new Date(segment.createdAt).getTime()
          if (currentCreated > lastCreated) {
            last.createdAt = segment.createdAt
          }
        } else {
          merged.push({
            start: segment.safeStart,
            end: segment.safeEnd,
            speeds: [segment.playbackSpeed],
            sessionIds: [segment.sessionId],
            createdAt: segment.createdAt,
          })
        }
      }

      if (watcherItem.user.id === currentUserId && merged.length > 0) {
        const coverageTolerance = Math.max(overlapEpsilon, Math.min(1, totalDuration * 0.01))
        let previousEnd = 0
        let fullyCovered = true

        for (const segment of merged) {
          if (segment.start > previousEnd + coverageTolerance) {
            fullyCovered = false
            break
          }
          previousEnd = Math.max(previousEnd, segment.end)
        }

        if (fullyCovered && previousEnd >= totalDuration - coverageTolerance) {
          currentUserFullyWatched = true
        }
      }

      const segments: SegmentRender[] = merged.map((segment, index) => {
        const leftPercent = (segment.start / totalDuration) * 100
        const widthPercent = ((segment.end - segment.start) / totalDuration) * 100
        const boundedLeft = Math.min(100, Math.max(0, leftPercent))
        const remainingSpace = Math.max(0, 100 - boundedLeft)
        const boundedWidth = Math.min(remainingSpace, Math.max(widthPercent, 0.6))
        if (boundedWidth <= 0) {
          return null
        }

        const uniqueSpeeds = Array.from(new Set(segment.speeds.map(speed => Number(speed.toFixed(2)))))
        uniqueSpeeds.sort((a, b) => a - b)

        const label = uniqueSpeeds.length === 1
          ? `${uniqueSpeeds[0] % 1 === 0 ? uniqueSpeeds[0].toFixed(0) : uniqueSpeeds[0].toFixed(1)}x`
          : `${uniqueSpeeds[0] % 1 === 0 ? uniqueSpeeds[0].toFixed(0) : uniqueSpeeds[0].toFixed(1)}x→${uniqueSpeeds[uniqueSpeeds.length - 1] % 1 === 0 ? uniqueSpeeds[uniqueSpeeds.length - 1].toFixed(0) : uniqueSpeeds[uniqueSpeeds.length - 1].toFixed(1)}x`

        const colorClass = uniqueSpeeds.length === 1
          ? segmentColorBySpeed(uniqueSpeeds[0])
          : 'bg-slate-600 border-slate-500'

        return {
          id: `${watcherItem.user.id}-merged-${index}-${segment.createdAt}`,
          left: boundedLeft,
          width: boundedWidth,
          label,
          zIndex: index + 1,
          colorClass,
          showLabel: boundedWidth >= 8,
          title: `Watched ${formatSecondsToTimestamp(segment.start)} → ${formatSecondsToTimestamp(segment.end)} (${label})`,
          start: segment.start,
          end: segment.end,
          speeds: uniqueSpeeds,
        }
      }).filter((segment): segment is SegmentRender => Boolean(segment))

      if (segments.length === 0) {
        return null
      }

      return {
        watcher: watcherItem,
        segments,
      }
    }).filter((item): item is WatcherRender => Boolean(item))

    return {
      items,
      totalDuration,
      isEstimated: !timelineDurationSeconds,
      currentUserFullyWatched,
    }
  }, [watchers, timelineDurationSeconds, currentUserId])

  const watchActivity = watchActivityData.items
  const watchTimelineDuration = watchActivityData.totalDuration
  const watchTimelineIsEstimated = watchActivityData.isEstimated
  const hasCurrentUserWatchedCompletely = watchActivityData.currentUserFullyWatched

  // Watch tracking is disabled once the user has complete coverage
  const watchTracker = useVideoWatchTracker({
    videoId: id,
    enabled: !loading && !!video && !!profile && !hasCurrentUserWatchedCompletely,
  })

  const flushSegmentsAndRefresh = useCallback((options?: { silent?: boolean }) => {
    const triggerRefresh = () => {
      refreshWatchers({ silent: options?.silent ?? true })
    }

    if (hasCurrentUserWatchedCompletely) {
      triggerRefresh()
      return
    }

    watchTracker.flush()
      .catch(() => {
        /* ignore */
      })
      .finally(triggerRefresh)
  }, [watchTracker, refreshWatchers, hasCurrentUserWatchedCompletely])

  useEffect(() => {
    if (hasCurrentUserWatchedCompletely) {
      return
    }

    const el = videoRef.current
    if (!el) {
      return
    }

    let intervalId: number | null = null

    const startInterval = () => {
      if (intervalId !== null) return
      intervalId = window.setInterval(() => {
        flushSegmentsAndRefresh({ silent: true })
      }, 12000)
    }

    const stopInterval = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId)
        intervalId = null
      }
    }

    const handlePlayEvent = () => {
      startInterval()
    }

    const handlePauseEvent = () => {
      stopInterval()
      flushSegmentsAndRefresh({ silent: true })
    }

    const handleEndedEvent = () => {
      stopInterval()
      flushSegmentsAndRefresh({ silent: false })
    }

    el.addEventListener('play', handlePlayEvent)
    el.addEventListener('pause', handlePauseEvent)
    el.addEventListener('ended', handleEndedEvent)

    if (!el.paused) {
      startInterval()
    }

    return () => {
      stopInterval()
      el.removeEventListener('play', handlePlayEvent)
      el.removeEventListener('pause', handlePauseEvent)
      el.removeEventListener('ended', handleEndedEvent)
    }
  }, [flushSegmentsAndRefresh, streamSource, hasCurrentUserWatchedCompletely, playerReadyTick])

  const seekToTime = useCallback((targetTime: number) => {
    const el = videoRef.current
    if (!el || Number.isNaN(targetTime)) return
    const bounded = Math.max(0, Math.min(targetTime, Number.isFinite(el.duration) ? el.duration : targetTime))
    el.currentTime = bounded
    el.focus?.()
  }, [])

  const openCreateTaskFromChat = (
    source: ChatTaskSource,
    title: string,
    description: string,
  ) => {
    setCreateChatTaskSource(source)
    setCreateChatTaskTitle(title)
    setCreateChatTaskDescription(description)
    setIsCreateChatTaskOpen(true)
  }

  const buildVideoThreadDescription = (rootComment: {
    author: string
    text: string
    replies?: Array<{ author: string; text: string }>
  }) => {
    const root = `> ${rootComment.author}: ${truncateTaskText(rootComment.text, 220)}`
    const recentReplies = (rootComment.replies ?? [])
      .slice(-3)
      .map((reply) => `> ${reply.author}: ${truncateTaskText(reply.text, 180)}`)
    return `From video comments\n\n${[root, ...recentReplies].join('\n')}`
  }

  const handleCreateTaskFromComment = (
    comment: { id: string; text: string; author: string; createdAt: string },
    rootComment: {
      id: string
      text: string
      author: string
      createdAt: string
      replies?: Array<{ author: string; text: string }>
    },
  ) => {
    if (!video?.id || !video?.title) return
    const source: ChatTaskSource = {
      type: "chat",
      chatArea: "video_comments",
      scope: "message",
      contextId: video.id,
      contextTitle: video.title,
      itemId: comment.id,
      preview: truncateTaskText(comment.text, 220),
      capturedAt: comment.createdAt,
    }
    const title = truncateTaskText(comment.text || `Follow up from ${comment.author}`, 96)
    const rootSummary =
      rootComment.id !== comment.id
        ? `\n> Thread root (${rootComment.author}): ${truncateTaskText(rootComment.text, 160)}`
        : ""
    const description = `From video comments\n\n> ${comment.author}: ${truncateTaskText(comment.text, 220)}${rootSummary}`
    openCreateTaskFromChat(source, title, description)
  }

  const handleCreateTaskFromThread = (rootComment: {
    id: string
    text: string
    author: string
    createdAt: string
    replies?: Array<{ author: string; text: string }>
  }) => {
    if (!video?.id || !video?.title) return
    const source: ChatTaskSource = {
      type: "chat",
      chatArea: "video_comments",
      scope: "thread",
      contextId: video.id,
      contextTitle: video.title,
      preview: truncateTaskText(rootComment.text, 220),
      capturedAt: rootComment.createdAt,
    }
    const title = truncateTaskText(rootComment.text || `Follow up: ${video.title}`, 96)
    openCreateTaskFromChat(source, title, buildVideoThreadDescription(rootComment))
  }

  const handleSegmentClick = useCallback((segment: { start: number; end: number }, event: MouseEvent<HTMLDivElement>) => {
    const el = videoRef.current
    if (!el) {
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0
    const clamped = Math.max(0, Math.min(1, ratio))
    const target = segment.start + (segment.end - segment.start) * clamped
    seekToTime(target)
  }, [seekToTime])

  const handleSegmentKeyDown = useCallback((segment: { start: number }, event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      seekToTime(segment.start)
    }
  }, [seekToTime])

  // Parse VTT timestamp (HH:MM:SS.mmm) to seconds
  const parseVTTTimestamp = useCallback((timestamp: string): number => {
    const parts = timestamp.split(':')
    if (parts.length === 3) {
      const hours = parseFloat(parts[0])
      const minutes = parseFloat(parts[1])
      const seconds = parseFloat(parts[2])
      return hours * 3600 + minutes * 60 + seconds
    }
    return 0
  }, [])

  // Track views using sessionStorage to persist across page reloads
  // This ensures we only track once per session, not on every page reload
  const getViewTrackingKey = useCallback((videoId: string) => `video_view_tracked_${videoId}`, [])

  const [hasTrackedPlayback, setHasTrackedPlayback] = useState(() => {
    // Initialize from sessionStorage if available
    if (id && typeof window !== 'undefined') {
      return sessionStorage.getItem(getViewTrackingKey(id)) === 'true'
    }
    return false
  })

  // Sync hasTrackedPlayback state when video ID changes
  useEffect(() => {
    if (id && typeof window !== 'undefined') {
      const tracked = sessionStorage.getItem(getViewTrackingKey(id)) === 'true'
      setHasTrackedPlayback(tracked)
    }
  }, [id, getViewTrackingKey])

  useEffect(() => {
    // Don't reset hasTrackedPlayback here - it's managed via sessionStorage
    // and should persist across page reloads within the same session
  }, [video?.id, video?.streamUrl])

  // Detect transcoding completion and perform seamless transition
  useEffect(() => {
    const wasTranscoding = wasTranscodingRef.current

    if (isTranscoding) {
      wasTranscodingRef.current = true

      // Save playback state periodically while transcoding
      const saveInterval = window.setInterval(() => {
        const el = videoRef.current
        if (el && !el.paused && !el.ended) {
          savedPlaybackStateRef.current = {
            currentTime: el.currentTime,
            wasPlaying: true,
          }
        } else if (el) {
          savedPlaybackStateRef.current = {
            currentTime: el.currentTime,
            wasPlaying: false,
          }
        }
      }, 1000)

      return () => {
        window.clearInterval(saveInterval)
      }
    }

    // Transcoding just completed - perform seamless transition
    if (wasTranscoding && !isTranscoding) {
      wasTranscodingRef.current = false

      const el = videoRef.current
      const savedState = savedPlaybackStateRef.current

      if (el && savedState) {
        console.log('[Transcoding] Completed - switching to adaptive streaming', savedState)

        // Wait for new source to be ready, then restore playback state
        const restorePlayback = () => {
          if (!el) return

          // Set quality to auto (adaptive streaming)
          el.currentTime = savedState.currentTime

          if (savedState.wasPlaying) {
            // Resume playback
            el.play().catch(err => {
              console.warn('[Transcoding] Could not resume playback after transition:', err)
            })
          }

          // Clean up saved state
          savedPlaybackStateRef.current = null
        }

        // Wait for the video element to be ready with new source
        if (el.readyState >= 2) {
          // Already loaded enough, restore immediately
          restorePlayback()
        } else {
          // Wait for loadeddata event
          const handleLoadedData = () => {
            restorePlayback()
            el.removeEventListener('loadeddata', handleLoadedData)
          }
          el.addEventListener('loadeddata', handleLoadedData)

          // Timeout fallback
          setTimeout(() => {
            el.removeEventListener('loadeddata', handleLoadedData)
            if (savedPlaybackStateRef.current) {
              console.warn('[Transcoding] Transition timeout, restoring anyway')
              restorePlayback()
            }
          }, 3000)
        }
      }
    }
  }, [isTranscoding])

  useEffect(() => {
    const el = videoRef.current
    if (!el || !streamSource) {
      return
    }
    try {
      el.load()
    } catch {
      // no-op
    }
  }, [streamSource])

  useEffect(() => {
    const el = videoRef.current
    if (!el) {
      return
    }

    const seconds = parseDurationStringToSeconds(video?.duration ?? undefined)

    const applyOverride = () => {
      if (seconds && Number.isFinite(seconds) && seconds > 0) {
        Object.defineProperty(el, 'duration', {
          configurable: true,
          get: () => seconds,
        })
        hasCustomDurationRef.current = true
        el.dispatchEvent(new Event('durationchange'))
      }
    }

    const restoreDuration = () => {
      if (hasCustomDurationRef.current && Object.prototype.hasOwnProperty.call(el, 'duration')) {
        delete (el as unknown as Record<string, unknown>).duration
        el.dispatchEvent(new Event('durationchange'))
      }
      hasCustomDurationRef.current = false
    }

    if (seconds && Number.isFinite(seconds) && seconds > 0) {
      applyOverride()
    } else {
      restoreDuration()
    }

    const handleMetadata = () => {
      if (seconds && Number.isFinite(seconds) && seconds > 0) {
        applyOverride()
      }
    }

    el.addEventListener('loadedmetadata', handleMetadata)

    return () => {
      el.removeEventListener('loadedmetadata', handleMetadata)
      restoreDuration()
    }
  }, [video?.duration, playerReadyTick])

  // Update current time as video plays
  useEffect(() => {
    const el = videoRef.current
    if (!el) return

    const handleTimeUpdate = () => {
      setCurrentTime(el.currentTime)
      watchTracker.handleTimeUpdate(el)

      // Find the active segment based on current time
      if (transcript.segments.length > 0) {
        const activeIndex = transcript.segments.findIndex((segment, index) => {
          const start = parseVTTTimestamp(segment.start)
          const nextStart = index < transcript.segments.length - 1
            ? parseVTTTimestamp(transcript.segments[index + 1].start)
            : Infinity

          return el.currentTime >= start && el.currentTime < nextStart
        })

        setActiveSegmentIndex(activeIndex >= 0 ? activeIndex : null)
      }
    }

    el.addEventListener('timeupdate', handleTimeUpdate)
    return () => {
      el.removeEventListener('timeupdate', handleTimeUpdate)
    }
  }, [watchTracker, parseVTTTimestamp, transcript.segments, playerReadyTick])

  // Exit dense mode when video starts playing
  useEffect(() => {
    const el = videoRef.current
    if (!el) return

    const handlePlay = () => {
      // If in dense mode when user plays video, exit dense mode
      setTranscriptDenseMode(prevMode => {
        if (prevMode) {
          console.log('[Dense Mode] Exiting due to video play')
          wasPlayingBeforeDenseModeRef.current = false
          denseModePendingRef.current = false
        }
        return false
      })
    }

    el.addEventListener('play', handlePlay)
    return () => {
      el.removeEventListener('play', handlePlay)
    }
  }, [playerReadyTick])

  // Initialize first segment as active when transcript loads
  useEffect(() => {
    if (transcript.segments.length > 0 && activeSegmentIndex === null) {
      setActiveSegmentIndex(0)
    }
  }, [transcript.segments, activeSegmentIndex])

  // Auto-scroll to active segment within the transcript container
  useEffect(() => {
    if (activeSegmentIndex !== null && activeSegmentRef.current && transcriptContainerRef.current) {
      const container = transcriptContainerRef.current
      const element = activeSegmentRef.current

      const containerRect = container.getBoundingClientRect()
      const elementRect = element.getBoundingClientRect()

      // Calculate the scroll position to center the element in the container
      const scrollOffset = (elementRect.top - containerRect.top) + container.scrollTop - (container.clientHeight / 2) + (element.clientHeight / 2)

      container.scrollTo({
        top: scrollOffset,
        behavior: 'smooth'
      })
    }
  }, [activeSegmentIndex, currentTime])

  // Detect when user scrolls past the active segment to enable dense mode
  useEffect(() => {
    const container = transcriptContainerRef.current
    if (!container) return

    // Also update active segment using currentTime as a fallback in case events are missed
    if (transcript.segments.length > 0) {
      const idx = transcript.segments.findIndex((segment, index) => {
        const start = parseVTTTimestamp(segment.start)
        const nextStart = index < transcript.segments.length - 1
          ? parseVTTTimestamp(transcript.segments[index + 1].start)
          : Infinity
        return currentTime >= start && currentTime < nextStart
      })
      setActiveSegmentIndex(idx >= 0 ? idx : null)
    }

    const handleScroll = () => {
      if (activeSegmentIndex === null || !activeSegmentRef.current) {
        setTranscriptDenseMode(false)
        return
      }

      // Check if scrolled to the top (with small threshold)
      const isAtTop = container.scrollTop <= 10

      // If at top, switch back to normal mode
      if (isAtTop) {
        setTranscriptDenseMode(prevMode => {
          if (prevMode) {
            // Exiting dense mode
            console.log('[Dense Mode Exit] wasPlayingBeforeDenseMode:', wasPlayingBeforeDenseModeRef.current)
            console.log('[Dense Mode Exit] video paused?:', videoRef.current?.paused)

            // Resume video if we paused it
            if (wasPlayingBeforeDenseModeRef.current && videoRef.current?.paused) {
              console.log('[Dense Mode Exit] Attempting to resume playback')
              videoRef.current.play().catch((error) => {
                console.error('[Dense Mode Exit] Failed to resume playback:', error)
              })
            }
            wasPlayingBeforeDenseModeRef.current = false
            denseModePendingRef.current = false

            // Trigger a re-scroll to active segment
            setTimeout(() => {
              if (activeSegmentRef.current && transcriptContainerRef.current) {
                const container = transcriptContainerRef.current
                const element = activeSegmentRef.current

                const containerRect = container.getBoundingClientRect()
                const elementRect = element.getBoundingClientRect()

                // Use the same scroll calculation as the auto-scroll effect
                const scrollOffset = (elementRect.top - containerRect.top) + container.scrollTop - (container.clientHeight / 2) + (element.clientHeight / 2) + (2.5 * element.clientHeight)

                container.scrollTo({
                  top: scrollOffset,
                  behavior: 'smooth'
                })
              }
            }, 100)
          }
          return false
        })
        return
      }

      // Only check if we should enter dense mode if not already in it
      setTranscriptDenseMode(prevMode => {
        if (prevMode) {
          // Already in dense mode, stay in dense mode (only exit at top)
          denseModePendingRef.current = false // Clear pending flag now that we're in dense mode
          return true
        }

        // Check if we're already in the process of entering dense mode
        if (denseModePendingRef.current) {
          return true // Return true to enter dense mode (state transition in progress)
        }

        // Not in dense mode yet, check if we should enter it
        const containerRect = container.getBoundingClientRect()
        const activeRect = activeSegmentRef.current!.getBoundingClientRect()

        // Check if active segment is above the visible area (user scrolled past it)
        const isActiveAboveView = activeRect.bottom < containerRect.top + 50 // 50px buffer

        if (isActiveAboveView) {
          // Entering dense mode - pause video if it's playing
          // Check BEFORE we change the mode, so video state is still accurate
          const wasPlaying = videoRef.current && !videoRef.current.paused
          console.log('[Dense Mode Enter] Video was playing:', wasPlaying)

          // Store state BEFORE pausing
          wasPlayingBeforeDenseModeRef.current = !!wasPlaying
          denseModePendingRef.current = true

          if (wasPlaying) {
            console.log('[Dense Mode Enter] Pausing video')
            videoRef.current!.pause()
          }

          return true // Enter dense mode
        }

        return false // Stay in normal mode
      })
    }

    container.addEventListener('scroll', handleScroll)
    // Initial check
    handleScroll()

    return () => {
      container.removeEventListener('scroll', handleScroll)
    }
  }, [activeSegmentIndex, currentTime, parseVTTTimestamp, transcript.segments])

  const handlePlay = useCallback(() => {
    if (!hasTrackedPlayback && !isProcessing && id) {
      trackView()
      setHasTrackedPlayback(true)
      // Persist to sessionStorage so it survives page reloads
      sessionStorage.setItem(getViewTrackingKey(id), 'true')
    }

    // Track detailed watch segment (new analytics)
    if (videoRef.current) {
      watchTracker.handlePlay(videoRef.current)
    }
  }, [hasTrackedPlayback, isProcessing, trackView, id, getViewTrackingKey, watchTracker])

  const handlePause = useCallback(() => {
    if (videoRef.current) {
      watchTracker.handlePause(videoRef.current)
    }
    flushSegmentsAndRefresh({ silent: true })
  }, [watchTracker, flushSegmentsAndRefresh])

  const handleSeeking = useCallback(() => {
    if (videoRef.current) {
      watchTracker.handleSeeking(videoRef.current)
    }
  }, [watchTracker])

  const handleSeeked = useCallback(() => {
    if (videoRef.current) {
      watchTracker.handleSeeked(videoRef.current)
    }
    flushSegmentsAndRefresh({ silent: true })
  }, [watchTracker, flushSegmentsAndRefresh])

  const handleRateChange = useCallback(() => {
    if (videoRef.current) {
      watchTracker.handleRateChange(videoRef.current)
    }
    flushSegmentsAndRefresh({ silent: true })
  }, [watchTracker, flushSegmentsAndRefresh])

  const handleDownloadTranscriptAndSummary = useCallback(() => {
    const content = []

    // Add title
    content.push(`Video: ${title}`)
    content.push('')

    // Add summary if available
    if (video?.summary) {
      content.push('SUMMARY')
      content.push('-------')
      // Strip markdown formatting for plain text
      const plainSummary = video.summary
        .replace(/#{1,6}\s*/g, '') // Remove headers
        .replace(/\*\*(.*?)\*\*/g, '$1') // Remove bold
        .replace(/\*(.*?)\*/g, '$1') // Remove italic
        .replace(/`(.*?)`/g, '$1') // Remove inline code
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // Remove links, keep text
        .replace(/^\s*[-*+]\s+/gm, '') // Remove list markers
        .replace(/^\s*\d+\.\s+/gm, '') // Remove numbered list markers
      content.push(plainSummary)
      content.push('')
    }

    // Add transcript
    content.push('TRANSCRIPT')
    content.push('-----------')
    if (transcript.segments.length > 0) {
      transcript.segments.forEach(segment => {
        content.push(`${segment.start} - ${segment.end}`)
        content.push(segment.text)
        content.push('')
      })
    } else if (transcript.text) {
      content.push(transcript.text)
    } else {
      content.push('No transcript available.')
    }

    // Create and download file
    const blob = new Blob([content.join('\n')], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_transcript_summary.txt`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, [title, video?.summary, transcript.segments, transcript.text])

  const isMobileDevice = useMemo(() => {
    if (typeof navigator === 'undefined') return false
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
  }, [])

  const downloadUrl = useMemo(() => {
    if (!video) return undefined
    if (!isMobileDevice) {
      return video.downloadUrl
    }

    const preferredMobileQualities = ['720p', '480p', '1080p', '360p']
    const qualities = video.availableQualities ?? {}

    for (const qualityKey of preferredMobileQualities) {
      const quality = qualities[qualityKey]
      if (!quality?.downloadUrl) continue
      const codec = (quality.codec ?? '').toLowerCase()
      if (codec === 'h264' || codec.includes('avc')) {
        return quality.downloadUrl
      }
    }

    for (const [key, quality] of Object.entries(qualities)) {
      if (key === 'original') continue
      if (!quality?.downloadUrl) continue
      return quality.downloadUrl
    }

    return video.downloadUrl
  }, [video, isMobileDevice])
  const posterUrl = video?.thumbnailUrl
  const isFailedVideo = (video?.state ?? '').toLowerCase() === 'failed'
  const noStreamMessage = isFailedVideo ? "This upload couldn't be processed." : "Streaming isn't available yet."
  const noStreamSubMessage = isFailedVideo
    ? "The uploaded file appears to have invalid or unsupported media streams. Please re-export and upload again."
    : (downloadUrl ? "You can still download the video while we prepare the streaming version." : undefined)

  if (loading || checkingTeam) {
    return (
      <div className="flex flex-1 flex-col gap-4 p-4">
        {/* Video Player Skeleton */}
        <Skeleton className="aspect-video w-full rounded-lg" />

        {/* Metadata Skeleton */}
        <div className="space-y-3">
          <Skeleton className="h-6 w-3/4" />
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-32" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-6 w-6 rounded-full" />
            <Skeleton className="h-4 w-48" />
          </div>
        </div>

        {/* Transcript Skeleton */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
          <div className="rounded-lg border p-3 space-y-3">
            <div className="flex gap-3">
              <Skeleton className="h-4 w-20 flex-shrink-0" />
              <Skeleton className="h-4 flex-1" />
            </div>
            <div className="flex gap-3">
              <Skeleton className="h-4 w-20 flex-shrink-0" />
              <Skeleton className="h-4 flex-1" />
            </div>
            <div className="flex gap-3">
              <Skeleton className="h-4 w-20 flex-shrink-0" />
              <Skeleton className="h-4 flex-1" />
            </div>
          </div>
        </div>

        {/* Summary Skeleton */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
          <div className="rounded-lg border p-3 space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>

        {/* Metrics Skeleton */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border p-3 space-y-2">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-3 w-24" />
              </div>
              <div className="rounded-lg border p-3 space-y-2">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-3 w-24" />
              </div>
              <div className="rounded-lg border p-3 space-y-2">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
            <div className="space-y-3">
              <Skeleton className="h-5 w-32" />
              <div className="rounded-lg border p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 rounded-full" />
                  <Skeleton className="h-4 w-32" />
                </div>
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
            </div>
          </div>
        </div>

        {/* Comments Skeleton */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
          <div className="rounded-lg border">
            <div className="p-3 space-y-2">
              <Skeleton className="h-16 w-full rounded-md" />
              <div className="flex justify-end">
                <Skeleton className="h-9 w-16" />
              </div>
            </div>
            <div className="divide-y">
              <div className="flex items-start gap-2 p-3">
                <Skeleton className="h-6 w-6 rounded-full flex-shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <Skeleton className="h-3 w-48" />
                  <Skeleton className="h-4 w-full" />
                </div>
              </div>
              <div className="flex items-start gap-2 p-3">
                <Skeleton className="h-6 w-6 rounded-full flex-shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <Skeleton className="h-3 w-48" />
                  <Skeleton className="h-4 w-full" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Only show error if we've finished checking for team switching
  if ((error || !video) && !checkingTeam && hasAttemptedSwitch) {
    // Redirect to 404 page (handled by catch-all route)
    return <Navigate to="/not-found" replace />
  }

  // Safety check - if we somehow get here without a video, show loading
  if (!video) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-4">
        <Loader2 className="size-8 animate-spin" />
        <div className="text-sm text-muted-foreground">Loading video...</div>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col lg:flex-row gap-4 p-4">
      {/* Main content */}
      <div className="flex flex-1 flex-col gap-4 min-w-0 lg:mr-0">
      {/* Video Player */}
      <VideoPlayer
        videoRef={videoRef}
        streamUrl={streamSource}
        hlsManifestUrl={video.hlsManifestUrl}
        dashManifestUrl={video.dashManifestUrl}
        posterUrl={posterUrl}
        videoState={video.state}
        captions={captions}
        downloadUrl={downloadUrl}
        availableQualities={video?.availableQualities}
        comments={comments}
        onPlay={handlePlay}
        onPause={handlePause}
        onSeeking={handleSeeking}
        onSeeked={handleSeeked}
        onRateChange={handleRateChange}
        onTimeUpdate={setCurrentTime}
        onCanPlay={() => setPlayerReadyTick((t) => t + 1)}
        onCommentClick={(commentId) => {
          setHighlightedCommentId(commentId)
          setTimeout(() => setHighlightedCommentId(null), 2000)
        }}
        processingMessage="Processing video…"
        processingSubMessage="We'll refresh every 5 seconds."
        noStreamMessage={noStreamMessage}
        noStreamSubMessage={noStreamSubMessage}
        showTranscodingBanner={true}
      >
        {/* Custom action buttons in controls bar */}
        <Button size="sm" variant="outline" onClick={handleDownloadTranscriptAndSummary} title="Download transcript & summary">
          <Download className="mr-2 size-4" /> Sub
        </Button>
        {downloadUrl && (
          <Button size="sm" variant="outline" asChild title="Download video">
            <a href={downloadUrl} download rel="noopener noreferrer">
              <Download className="mr-2 size-4" /> Video
            </a>
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setShareOpen(true)} title="Share video">
          <Share2 className="mr-2 size-4" /> Share
        </Button>
        {isOwner && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => setConfirmOpen(true)}
            title="Delete video"
          >
            <Trash2 className="mr-2 size-4" /> Delete
          </Button>
        )}
      </VideoPlayer>

      {/* Metadata */}
      <div className="space-y-3">
        <div className="text-base font-medium">
          {isEditingTitle ? (
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    const next = editTitle.trim()
                    if (next && next !== title) {
                      updateVideo({ title: next }).then(success => {
                        if (success) setTitle(next)
                      })
                    }
                    setIsEditingTitle(false)
                  } else if (e.key === 'Escape') {
                    setIsEditingTitle(false)
                  }
                }}
                onBlur={() => {
                  const next = editTitle.trim()
                  if (next && next !== title) {
                    updateVideo({ title: next }).then(success => {
                      if (success) setTitle(next)
                    })
                  }
                  setIsEditingTitle(false)
                }}
                className="w-full max-w-xl rounded-md border bg-background px-2 py-1 text-sm"
              />
              <Button
                size="icon"
                variant="ghost"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const next = editTitle.trim()
                  if (next && next !== title) {
                    updateVideo({ title: next }).then(success => {
                      if (success) setTitle(next)
                    })
                  }
                  setIsEditingTitle(false)
                }}
                title="Save"
              >
                <Check className="size-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setIsEditingTitle(false)}
                title="Cancel"
              >
                <X className="size-4" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className="cursor-text hover:underline"
                onClick={() => {
                  if (isOwner) {
                    setEditTitle(title)
                    setIsEditingTitle(true)
                  }
                }}
                title={isOwner ? "Click to edit title" : undefined}
              >
                {title}
              </button>
              {isOwner && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      title="Video options"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => {
                        setEditTitle(title)
                        setIsEditingTitle(true)
                      }}
                    >
                      <Pencil className="mr-2 size-4" />
                      Edit Title
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => setMoveVideoOpen(true)}
                    >
                      <RefreshCw className="mr-2 size-4" />
                      Move to Project
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {isProcessing && (
            <span className="inline-flex items-center gap-1 text-amber-500">
              <Loader2 className="size-3 animate-spin" />
              Processing
            </span>
          )}
          {video.createdAt && (
            <span className="inline-flex items-center gap-1"><CalendarDays className="size-3" /> {new Date(video.createdAt).toLocaleDateString()}</span>
          )}
          {video.duration && (
            <span className="inline-flex items-center gap-1">• <Clock className="size-3" /> {video.duration}</span>
          )}
          {typeof (metrics?.totalViews ?? video.views) === 'number' && (
            <span className="inline-flex items-center gap-1">• <Eye className="size-3" /> {(metrics?.totalViews ?? video.views).toLocaleString()} {metrics?.totalViews ? 'viewers' : 'views'}</span>
          )}
          {typeof video.comments === 'number' && (
            <span className="inline-flex items-center gap-1">• <MessageSquare className="size-3" /> {video.comments.toLocaleString()} comments</span>
          )}
          {typeof video.shares === 'number' && (
            <span className="inline-flex items-center gap-1">• <Share2 className="size-3" /> {video.shares.toLocaleString()} shares</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {video.uploadedBy && (
            <span className="inline-flex items-center gap-2">
              <Avatar className="h-6 w-6">
                <AvatarImage src={video.uploadedByAvatar} alt={video.uploadedBy} />
                <AvatarFallback>{(video.uploadedBy[0] || 'U').toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="text-muted-foreground">Uploaded by</span>
              {video.uploadedById ? (
                <Link to={`/users/${video.uploadedById}`} className="font-medium hover:underline">
                  {video.uploadedBy}
                </Link>
              ) : (
                <span className="font-medium">{video.uploadedBy}</span>
              )}
            </span>
          )}
          {video.projectSlug && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              •
              <span>Project:</span>
              <Link to={`/projects/${video.projectSlug}`} className="font-medium hover:underline">
                {video.projectName || (video.projectSlug.charAt(0).toUpperCase() + video.projectSlug.slice(1))}
              </Link>
            </span>
          )}
        </div>
      </div>

      {/* Transcript (collapsed by default) */}
      <Collapsible open={transcriptOpen} onOpenChange={handleTranscriptToggle}>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">Transcript</div>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 transition-transform data-[state=open]:rotate-180">
                <ChevronDown className="size-4" />
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <div
              ref={transcriptContainerRef}
              className={`rounded-lg border p-3 text-sm text-muted-foreground overflow-auto transition-all duration-300 ease-in-out ${transcriptDenseMode ? 'max-h-96' : 'max-h-40'
                }`}
              tabIndex={0}
              onKeyDown={(e) => {
                // Handle Ctrl+A / Cmd+A to select all transcript text (not timestamps)
                if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
                  e.preventDefault()
                  e.stopPropagation()

                  // Select only the text spans (not timestamps)
                  const container = transcriptContainerRef.current
                  if (container) {
                    const textElements = container.querySelectorAll('.select-text')
                    if (textElements.length > 0) {
                      const range = document.createRange()
                      const selection = window.getSelection()

                      // Select from first to last text element
                      range.setStartBefore(textElements[0])
                      range.setEndAfter(textElements[textElements.length - 1])

                      selection?.removeAllRanges()
                      selection?.addRange(range)
                    }
                  }
                }
              }}
            >
              {transcript.segments.length > 0 ? (
                <div className={`transition-all duration-200 ${transcriptDenseMode ? 'space-y-0' : 'space-y-3'}`}>
                  {transcript.segments.map((segment, index) => {
                    const isActive = activeSegmentIndex === index

                    if (transcriptDenseMode) {
                      // Dense mode: compact layout with non-selectable timestamps
                      return (
                        <div
                          key={index}
                          ref={isActive ? activeSegmentRef : null}
                          className={`flex gap-2 items-center transition-all duration-200 ${isActive
                              ? 'bg-primary/20 border-l-2 border-primary pl-2 py-0.5'
                              : 'py-0.5'
                            }`}
                        >
                          <button
                            onClick={() => {
                              const targetTime = parseVTTTimestamp(segment.start) - 0.1
                              seekToTime(Math.max(0, targetTime))
                              // Auto-play if paused
                              if (videoRef.current?.paused) {
                                videoRef.current.play()
                              }
                            }}
                            className="select-none pointer-events-auto font-mono text-xs text-muted-foreground/60 hover:text-primary hover:underline flex-shrink-0 min-w-[3.5rem] text-left cursor-pointer transition-colors"
                            title="Jump to this time"
                            style={{ userSelect: 'none', WebkitUserSelect: 'none', MozUserSelect: 'none', msUserSelect: 'none' }}
                          >
                            {segment.start.substring(0, 8)}
                          </button>
                          <span
                            className={`select-text ${isActive
                                ? 'text-foreground font-medium'
                                : 'text-foreground/90'
                              }`}
                            style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
                          >
                            {segment.text}
                          </span>
                        </div>
                      )
                    }

                    // Normal mode: spacious layout with timestamps
                    return (
                      <div
                        key={index}
                        ref={isActive ? activeSegmentRef : null}
                        className={`flex gap-3 p-2 rounded transition-colors ${isActive
                            ? 'bg-primary/20 border border-primary/40'
                            : 'hover:bg-muted/50'
                          }`}
                      >
                        <div className={`flex-shrink-0 font-mono text-xs min-w-[5rem] ${isActive
                            ? 'text-primary font-semibold'
                            : 'text-muted-foreground/70'
                          }`}>
                          {segment.start.substring(0, 8)}
                        </div>
                        <div className={`flex-1 select-text ${isActive
                            ? 'text-foreground font-medium'
                            : 'text-foreground/90'
                          }`}>
                          {segment.text}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="whitespace-pre-wrap">
                  {transcript.text || "No transcript available for this video."}
                </div>
              )}
            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>

      {/* Comments (collapsed by default on small screens) */}
      <div className="lg:hidden">
        <Collapsible open={commentsOpen} onOpenChange={handleCommentsToggle}>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <button 
                  className={`text-sm font-medium pb-2 border-b-2 transition-colors ${activeTab === 'comments' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}
                  onClick={() => setActiveTab('comments')}
                >
                  Comments ({comments.length})
                </button>
                {isReflectionVideo && (
                  <button 
                    className={`text-sm font-medium pb-2 border-b-2 transition-colors ${activeTab === 'tasks' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}
                    onClick={() => setActiveTab('tasks')}
                  >
                    Tasks ({reflectionTasks.length})
                  </button>
                )}
              </div>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 transition-transform data-[state=open]:rotate-180">
                  <ChevronDown className="size-4" />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <TimestampedCommentsPanel
                comments={comments}
                currentTime={currentTime}
                currentUserId={currentUserId}
                onSeek={seekToTime}
                onAddComment={addComment}
                onDeleteComment={deleteComment}
                highlightedCommentId={highlightedCommentId}
                hideHeader={true}
                className="max-h-[600px]"
                storageKey={video?.id}
                videoContextId={video?.id}
                projectSlug={video?.projectSlug}
                mentionableUsers={teamMembers}
                onCreateTaskFromComment={handleCreateTaskFromComment}
                onCreateTaskFromThread={handleCreateTaskFromThread}
              />
              {activeTab === 'tasks' && isReflectionVideo && (
                <div className="p-4 bg-muted/30 rounded-lg mt-2">
                  <VideoTasks
                    tasks={reflectionTasks}
                    isOwner={isOwner}
                    onAddTask={addReflectionTask}
                    onUpdateTask={updateReflectionTask}
                    onUnlinkTask={unlinkReflectionTask}
                  />
                </div>
              )}
            </CollapsibleContent>
          </div>
        </Collapsible>
      </div>

      {/* Confirm Delete Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/50" onClick={() => setConfirmOpen(false)} />
          <div className="absolute left-1/2 top-1/2 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-4 shadow-lg">
            <div className="text-base font-medium">Delete video?</div>
            <div className="mt-2 text-sm text-muted-foreground">
              This action cannot be undone. This will permanently delete the video and remove its comments.
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setConfirmOpen(false)
                  deleteVideo().then(success => {
                    if (success) {
                      navigate(`/projects/${slug || ''}`)
                    }
                  })
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Share Links Modal */}
      {video && (
        <ShareLinksModal
          open={shareOpen}
          onClose={() => {
            setShareOpen(false)
            refetch()
          }}
          resourceId={video.id}
          resourceTitle={video.title}
        />
      )}

      {/* Move Video Modal */}
      {video && (
        <MoveVideoModal
          open={moveVideoOpen}
          onOpenChange={setMoveVideoOpen}
          videoId={video.id}
          currentProjectSlug={video.projectSlug}
          onSuccess={(newProjectSlug) => {
            // Redirect to the new project URL
            navigate(`/projects/${newProjectSlug}/${video.id}`, { replace: true })
          }}
        />
      )}

      {/* Summary (collapsed by default) */}
      <Collapsible open={summaryOpen} onOpenChange={handleSummaryToggle}>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">Summary</div>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 transition-transform data-[state=open]:rotate-180">
                <ChevronDown className="size-4" />
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <div className="rounded-lg border p-3 text-sm text-muted-foreground space-y-2">
              {video.summary ? (
                <>
                  <div className="space-y-3 text-foreground/90 [&_*]:break-words [&_p]:leading-relaxed [&_strong]:font-semibold [&_em]:italic [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_blockquote]:border-l-2 [&_blockquote]:border-muted [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded-md [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_table]:w-full [&_th]:border-b [&_th]:px-3 [&_th]:py-2 [&_td]:border-b [&_td]:px-3 [&_td]:py-2">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={summaryMarkdownComponents}
                    >
                      {video.summary}
                    </ReactMarkdown>
                  </div>
                  <div className="text-xs text-muted-foreground/80">
                    {video.summaryGeneratedAt ? (
                      <>Generated on {new Date(video.summaryGeneratedAt).toLocaleString()} by AI</>
                    ) : (
                      video.summaryProvider ? "Generated by AI" : null
                    )}
                  </div>
                </>
              ) : video.description ? (
                <div className="whitespace-pre-wrap">
                  {video.description}
                </div>
              ) : (
                "Summary not available for this video yet."
              )}
            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>

      {/* Metrics (collapsible) */}
      {metrics && (
        <Collapsible open={metricsOpen} onOpenChange={handleMetricsToggle}>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium">Video Metrics</div>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 transition-transform data-[state=open]:rotate-180">
                  <ChevronDown className="size-4" />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border p-3">
                    <div className="text-2xl font-semibold">{metrics.uniqueViewers.toLocaleString()}</div>
                    <div className="text-xs text-muted-foreground">Total Viewers</div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-2xl font-semibold">{metrics.recentViews.toLocaleString()}</div>
                    <div className="text-xs text-muted-foreground">Last 24 Hours</div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-2xl font-semibold">{metrics.weeklyViews.toLocaleString()}</div>
                    <div className="text-xs text-muted-foreground">Last 7 Days</div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium">Watch Activity</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {watchTimelineDuration ? (
                        <span>Timeline length {formatSecondsToTimestamp(watchTimelineDuration)}</span>
                      ) : null}
                      {watchTimelineIsEstimated && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground/80">
                          Duration estimated from playback
                        </span>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2"
                        onClick={() => refreshWatchers({ silent: true })}
                      >
                        <RefreshCw className="mr-2 size-4" /> Refresh
                      </Button>
                    </div>
                  </div>

                  {watchTimelineDuration && watchActivity.length > 0 ? (
                    <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                      {watchActivity.map(({ watcher: watcherItem, segments }) => {
                        const lastWatchedLabel = watcherItem.lastWatchedAt ? new Date(watcherItem.lastWatchedAt).toLocaleString() : null
                        const isCurrentUser = watcherItem.user.id === profile?.id
                        const isAnonymous = !watcherItem.user.id || watcherItem.user.name.startsWith('Anonymous')

                        // For anonymous users, extract initials from "Anonymous (IP)" -> "A"
                        // For regular users, use first letter of name
                        const initials = isAnonymous
                          ? '?'
                          : (watcherItem.user.name ? watcherItem.user.name.charAt(0).toUpperCase() : 'U')

                        const sessionCount = new Set(watcherItem.segments.map(segment => segment.sessionId)).size
                        const sessionLabel = `${sessionCount.toLocaleString()} view${sessionCount === 1 ? '' : 's'}`

                        // Use a unique key: for anonymous users, use their name (which includes IP), otherwise use ID
                        const watcherKey = watcherItem.user.id || watcherItem.user.name

                        return (
                          <div
                            key={watcherKey}
                            className="rounded-lg border bg-card/60 p-4 transition-colors"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <Avatar className="h-9 w-9">
                                  {!isAnonymous && <AvatarImage src={watcherItem.user.avatarUrl} alt={watcherItem.user.name} />}
                                  <AvatarFallback>{initials}</AvatarFallback>
                                </Avatar>
                                <div>
                                  <div className="text-sm font-medium flex items-center gap-2">
                                    {watcherItem.user.name}
                                    {isCurrentUser && (
                                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                                        You
                                      </span>
                                    )}
                                    {isAnonymous && (
                                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                        Via Share Link
                                      </span>
                                    )}
                                  </div>
                                  {lastWatchedLabel && (
                                    <div className="text-xs text-muted-foreground/80">
                                      {sessionLabel}
                                      <span className="mx-1">•</span>
                                      Last watched {lastWatchedLabel}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="text-xs text-muted-foreground/80">
                                {watcherItem.segments.length.toLocaleString()} segment{watcherItem.segments.length === 1 ? '' : 's'} tracked
                              </div>
                            </div>

                            <div className="relative mt-3 h-10 w-full overflow-hidden rounded-md border bg-muted/70">
                              {segments.map(segment => (
                                <div
                                  key={segment.id}
                                  className={`absolute inset-y-1 flex cursor-pointer select-none items-center justify-center overflow-hidden rounded-sm px-1 text-[10px] font-semibold uppercase tracking-wide text-white shadow-sm border transition-colors hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${segment.colorClass}`}
                                  style={{
                                    left: `${segment.left}%`,
                                    width: `${segment.width}%`,
                                    zIndex: segment.zIndex,
                                  }}
                                  title={segment.title}
                                  role="button"
                                  tabIndex={0}
                                  onClick={(event) => handleSegmentClick({ start: segment.start, end: segment.end }, event)}
                                  onKeyDown={(event) => handleSegmentKeyDown({ start: segment.start }, event)}
                                >
                                  {segment.showLabel ? (
                                    <span className="truncate drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]">{segment.label}</span>
                                  ) : (
                                    <span className="sr-only">{segment.label}</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed bg-muted/30 p-4 text-sm text-muted-foreground">
                      No watch segments recorded yet. Watch activity will appear here as soon as playback starts.
                    </div>
                  )}
                </div>
              </div>
            </CollapsibleContent>
          </div>
        </Collapsible>
      )}
      </div>
      
      {/* Comments sidebar - shown on large screens */}
      <div className="hidden lg:flex w-80 xl:w-96 flex-shrink-0 flex-col">
        <div className="sticky top-4 rounded-lg border bg-background shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b bg-background">
            <div className="flex items-center gap-6">
              <button 
                className={`flex items-center gap-2 font-semibold pb-1 border-b-2 transition-all ${activeTab === 'comments' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                onClick={() => setActiveTab('comments')}
              >
                <MessageSquare className="size-4" />
                <span>Comments</span>
                <span className="text-sm font-normal opacity-70">({comments.length})</span>
              </button>
              {isReflectionVideo && (
                <button 
                  className={`flex items-center gap-2 font-semibold pb-1 border-b-2 transition-all ${activeTab === 'tasks' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                  onClick={() => setActiveTab('tasks')}
                >
                  <BarChart2 className="size-4" />
                  <span>Tasks</span>
                  <span className="text-sm font-normal opacity-70">({reflectionTasks.length})</span>
                </button>
              )}
            </div>
          </div>
          {activeTab === 'comments' ? (
            <TimestampedCommentsPanel
              comments={comments}
              currentTime={currentTime}
              currentUserId={currentUserId}
              onSeek={seekToTime}
              onAddComment={addComment}
              onDeleteComment={deleteComment}
              highlightedCommentId={highlightedCommentId}
              className="h-[calc(100vh-12rem)] max-h-[calc(100vh-12rem)]"
              storageKey={video?.id}
              videoContextId={video?.id}
              projectSlug={video?.projectSlug}
              mentionableUsers={teamMembers}
              onCreateTaskFromComment={handleCreateTaskFromComment}
              onCreateTaskFromThread={handleCreateTaskFromThread}
            />
          ) : (
            <div className="h-[calc(100vh-12rem)] max-h-[calc(100vh-12rem)] overflow-y-auto px-6 custom-scrollbar">
              <VideoTasks
                tasks={reflectionTasks}
                isOwner={isOwner}
                onAddTask={addReflectionTask}
                onUpdateTask={updateReflectionTask}
                onUnlinkTask={unlinkReflectionTask}
              />
            </div>
          )}
        </div>
      </div>

      <CreateTaskFromChatDialog
        open={isCreateChatTaskOpen}
        onOpenChange={(nextOpen) => {
          setIsCreateChatTaskOpen(nextOpen)
          if (!nextOpen) {
            setCreateChatTaskSource(null)
          }
        }}
        source={createChatTaskSource}
        initialTitle={createChatTaskTitle}
        initialDescription={createChatTaskDescription}
        initialProjectSlug={video?.projectSlug}
      />

    </div>
  )
}
