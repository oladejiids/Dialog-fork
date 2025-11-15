import { useCallback, useEffect, useRef, useState } from 'react'
import { apiUrl } from '@/lib/api'

type WatchSegment = {
  sessionId: string
  startTime: number
  endTime: number
  playbackSpeed: number
}

interface UseVideoWatchTrackerProps {
  videoId: string
  enabled: boolean
  shareLinkId?: string // Optional share link ID for anonymous tracking
}

/**
 * Hook to track detailed video watch segments including playback position and speed.
 * Automatically batches and sends segments to the backend.
 * Supports both authenticated users and anonymous viewers via share links.
 */
export function useVideoWatchTracker({ videoId, enabled, shareLinkId }: UseVideoWatchTrackerProps) {
  const [sessionId] = useState(() => crypto.randomUUID())
  const segmentsQueueRef = useRef<WatchSegment[]>([])
  const currentSegmentRef = useRef<{ startTime: number; startedAt: number; lastTime: number } | null>(null)
  const lastPlaybackSpeedRef = useRef<number>(1.0)
  const sendTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const isSeekingRef = useRef<boolean>(false)

  // Debug log initialization
  useEffect(() => {
    console.log('[Watch Tracker] Initialized:', { videoId, enabled, shareLinkId, sessionId })
  }, [videoId, enabled, shareLinkId, sessionId])

  useEffect(() => {
    if (enabled) {
      return
    }

    currentSegmentRef.current = null
    segmentsQueueRef.current = []

    if (sendTimeoutRef.current) {
      clearTimeout(sendTimeoutRef.current)
      sendTimeoutRef.current = null
    }
  }, [enabled])

  // Send segments to backend
  const sendSegments = useCallback(async (segments: WatchSegment[]) => {
    if (segments.length === 0 || !videoId) return

    // Use share link endpoint if shareLinkId is provided
    const endpoint = shareLinkId 
      ? `share/${shareLinkId}/watch-segments`
      : `videos/${videoId}/watch-segments`

    console.log('[Watch Tracker] Sending segments:', { endpoint, count: segments.length, segments })

    try {
      const response = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify(segments),
      })
      console.log('[Watch Tracker] Segments sent successfully:', response.status)
    } catch (error) {
      console.error('[Watch Tracker] Failed to send watch segments:', error)
    }
  }, [videoId, shareLinkId])

  // Send session heartbeat without segments (for fully watched videos)
  const sendSessionHeartbeat = useCallback(async () => {
    if (!videoId || !sessionId) return

    // Use share link endpoint if shareLinkId is provided
    const endpoint = shareLinkId
      ? `share/${shareLinkId}/watch-session`
      : `videos/${videoId}/watch-session`

    try {
      await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ sessionId }),
      })
    } catch (error) {
      console.error('Failed to send session heartbeat:', error)
    }
  }, [videoId, sessionId, shareLinkId])

  // Flush current segment and queued segments
  const flush = useCallback(async () => {
    // If tracking is disabled (video fully watched), just send heartbeat
    if (!enabled) {
      await sendSessionHeartbeat()
      return
    }

    const segments = [...segmentsQueueRef.current]
    segmentsQueueRef.current = []

    if (segments.length > 0) {
      await sendSegments(segments)
    }
  }, [sendSegments, sendSessionHeartbeat, enabled])

  // Schedule a flush
  const scheduleSend = useCallback(() => {
    if (sendTimeoutRef.current) {
      clearTimeout(sendTimeoutRef.current)
    }
    // Send every 10 seconds or when queue reaches 10 segments
    sendTimeoutRef.current = setTimeout(() => {
      flush()
    }, 10000)
  }, [flush])

  // Start tracking a segment
  const startSegment = useCallback((currentTime: number) => {
    if (!enabled) return

    currentSegmentRef.current = {
      startTime: currentTime,
      startedAt: Date.now(),
      lastTime: currentTime,
    }
  }, [enabled])

  // End tracking a segment
  const endSegment = useCallback((currentTime: number, playbackSpeed: number, opts?: { endTimeOverride?: number }) => {
    if (!enabled || !currentSegmentRef.current) return

    const segment = currentSegmentRef.current
    currentSegmentRef.current = null

    const endTime = typeof opts?.endTimeOverride === 'number' ? opts.endTimeOverride : currentTime

    // Only record if segment is at least 0.5 seconds
    if (endTime - segment.startTime >= 0.5) {
      segmentsQueueRef.current.push({
        sessionId,
        startTime: segment.startTime,
        endTime,
        playbackSpeed,
      })

      // Auto-send if queue is large
      if (segmentsQueueRef.current.length >= 10) {
        flush()
      } else {
        scheduleSend()
      }
    }
  }, [enabled, sessionId, flush, scheduleSend])

  // Handle playback speed change
  const handleRateChange = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return

    const newSpeed = videoElement.playbackRate
    const observedTime = currentSegmentRef.current?.lastTime ?? videoElement.currentTime

    // If playback was active, end current segment and start new one with new speed
    if (currentSegmentRef.current && !videoElement.paused) {
      endSegment(observedTime, lastPlaybackSpeedRef.current, { endTimeOverride: observedTime })
      startSegment(observedTime)
    }

    lastPlaybackSpeedRef.current = newSpeed
  }, [enabled, endSegment, startSegment])

  // Handle play event
  const handlePlay = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return
    console.log('[Watch Tracker] Play event - starting segment at', videoElement.currentTime)
    lastPlaybackSpeedRef.current = videoElement.playbackRate
    startSegment(videoElement.currentTime)
  }, [enabled, startSegment])

  // Handle pause event
  const handlePause = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return
    console.log('[Watch Tracker] Pause event - ending segment at', videoElement.currentTime)
    const observedTime = currentSegmentRef.current?.lastTime ?? videoElement.currentTime
    endSegment(observedTime, lastPlaybackSpeedRef.current, { endTimeOverride: observedTime })
  }, [enabled, endSegment])

  // Handle seeking
  const handleSeeking = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return
    // Set seeking flag to prevent timeupdate from updating lastTime during seek
    isSeekingRef.current = true
    // End current segment before seeking
    if (currentSegmentRef.current && !videoElement.paused) {
      // Use lastTime which was updated by timeupdate events before seeking started
      // This ensures we only count the time actually watched, not the skipped portion
      const observedTime = currentSegmentRef.current.lastTime
      console.log('[Watch Tracker] Seeking - ending segment at', observedTime, '(lastTime)')
      endSegment(observedTime, lastPlaybackSpeedRef.current, { endTimeOverride: observedTime })
    }
  }, [enabled, endSegment])

  // Handle seeked (after seeking completes)
  const handleSeeked = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return
    // Clear seeking flag
    isSeekingRef.current = false
    // Start new segment after seeking if playing
    if (!videoElement.paused) {
      startSegment(videoElement.currentTime)
    }
  }, [enabled, startSegment])

  // Cleanup on unmount or when video changes
  useEffect(() => {
    return () => {
      // Flush any remaining segments
      if (currentSegmentRef.current) {
        // Can't call endSegment here, so just add what we have
        const segment = currentSegmentRef.current
        if (segment) {
          segmentsQueueRef.current.push({
            sessionId,
            startTime: segment.startTime,
            endTime: segment.lastTime,
            playbackSpeed: lastPlaybackSpeedRef.current,
          })
        }
      }
      if (segmentsQueueRef.current.length > 0) {
        // Use sendBeacon for reliable sending on unmount
        const segments = segmentsQueueRef.current
        const blob = new Blob([JSON.stringify(segments)], { type: 'application/json' })
        const endpoint = shareLinkId 
          ? `share/${shareLinkId}/watch-segments`
          : `videos/${videoId}/watch-segments`
        navigator.sendBeacon(apiUrl(endpoint), blob)
      }
      if (sendTimeoutRef.current) {
        clearTimeout(sendTimeoutRef.current)
      }
    }
  }, [videoId, sessionId, shareLinkId])

  return {
    handlePlay,
    handlePause,
    handleSeeking,
    handleSeeked,
    handleRateChange,
    handleTimeUpdate: (videoElement: HTMLVideoElement) => {
      if (!enabled || !currentSegmentRef.current || isSeekingRef.current) return
      currentSegmentRef.current.lastTime = videoElement.currentTime
    },
    flush,
    sessionId,
  }
}
