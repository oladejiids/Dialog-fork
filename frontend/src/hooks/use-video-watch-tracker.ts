import { useCallback, useEffect, useRef, useState } from 'react'
import { apiUrl } from '@/lib/api'

interface WatchSegment {
  sessionId: string
  startTime: number
  endTime: number
  playbackSpeed: number
}

interface UseVideoWatchTrackerProps {
  videoId: string
  enabled: boolean
}

/**
 * Hook to track detailed video watch segments including playback position and speed.
 * Automatically batches and sends segments to the backend.
 */
export function useVideoWatchTracker({ videoId, enabled }: UseVideoWatchTrackerProps) {
  const [sessionId] = useState(() => crypto.randomUUID())
  const segmentsQueueRef = useRef<WatchSegment[]>([])
  const currentSegmentRef = useRef<{ startTime: number; startedAt: number } | null>(null)
  const lastPlaybackSpeedRef = useRef<number>(1.0)
  const sendTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  // Send segments to backend
  const sendSegments = useCallback(async (segments: WatchSegment[]) => {
    if (segments.length === 0 || !videoId) return

    try {
      await fetch(apiUrl(`videos/${videoId}/watch-segments`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify(segments),
      })
    } catch (error) {
      console.error('Failed to send watch segments:', error)
    }
  }, [videoId])

  // Flush current segment and queued segments
  const flush = useCallback(async () => {
    const segments = [...segmentsQueueRef.current]
    segmentsQueueRef.current = []

    if (segments.length > 0) {
      await sendSegments(segments)
    }
  }, [sendSegments])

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
    }
  }, [enabled])

  // End tracking a segment
  const endSegment = useCallback((currentTime: number, playbackSpeed: number) => {
    if (!enabled || !currentSegmentRef.current) return

    const segment = currentSegmentRef.current
    currentSegmentRef.current = null

    // Only record if segment is at least 0.5 seconds
    if (currentTime - segment.startTime >= 0.5) {
      segmentsQueueRef.current.push({
        sessionId,
        startTime: segment.startTime,
        endTime: currentTime,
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
    const currentTime = videoElement.currentTime

    // If playback was active, end current segment and start new one with new speed
    if (currentSegmentRef.current && !videoElement.paused) {
      endSegment(currentTime, lastPlaybackSpeedRef.current)
      startSegment(currentTime)
    }

    lastPlaybackSpeedRef.current = newSpeed
  }, [enabled, endSegment, startSegment])

  // Handle play event
  const handlePlay = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return
    lastPlaybackSpeedRef.current = videoElement.playbackRate
    startSegment(videoElement.currentTime)
  }, [enabled, startSegment])

  // Handle pause event
  const handlePause = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return
    endSegment(videoElement.currentTime, lastPlaybackSpeedRef.current)
  }, [enabled, endSegment])

  // Handle seeking
  const handleSeeking = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return
    // End current segment before seeking
    if (currentSegmentRef.current && !videoElement.paused) {
      endSegment(videoElement.currentTime, lastPlaybackSpeedRef.current)
    }
  }, [enabled, endSegment])

  // Handle seeked (after seeking completes)
  const handleSeeked = useCallback((videoElement: HTMLVideoElement) => {
    if (!enabled) return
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
            endTime: segment.startTime + 1, // Approximate end
            playbackSpeed: lastPlaybackSpeedRef.current,
          })
        }
      }
      if (segmentsQueueRef.current.length > 0) {
        // Use sendBeacon for reliable sending on unmount
        const segments = segmentsQueueRef.current
        const blob = new Blob([JSON.stringify(segments)], { type: 'application/json' })
        navigator.sendBeacon(apiUrl(`videos/${videoId}/watch-segments`), blob)
      }
      if (sendTimeoutRef.current) {
        clearTimeout(sendTimeoutRef.current)
      }
    }
  }, [videoId, sessionId])

  return {
    handlePlay,
    handlePause,
    handleSeeking,
    handleSeeked,
    handleRateChange,
    flush,
    sessionId,
  }
}
