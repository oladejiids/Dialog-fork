"use client"

import { useState, useEffect, useCallback, useRef } from 'react'

export interface VideoDetail {
  id: string
  title: string
  description?: string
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
  streamUrl?: string
  downloadUrl?: string
  state?: string
  processing?: boolean
}

export interface Comment {
  id: string
  author: string
  avatar?: string
  text: string
  createdAt: string
}

export interface Caption {
  id: string
  language: string
  label: string
  url: string
}

const normalizeVideoResponse = (raw: any, fallback?: VideoDetail | null): VideoDetail => {
  const previous = fallback ?? null

  const rawState = typeof raw?.state === 'string' ? raw.state : undefined
  const state = rawState ?? previous?.state
  const normalizedState = typeof state === 'string' ? state : undefined

  const sources = raw?.sources ?? {}
  const streamUrl = raw?.streamUrl ?? sources?.streamUrl ?? previous?.streamUrl
  const downloadUrl = raw?.downloadUrl ?? sources?.downloadUrl ?? previous?.downloadUrl
  const thumbnailUrl = raw?.thumbnailUrl ?? previous?.thumbnailUrl

  const rawUploadedById = typeof raw?.uploadedById === 'string' && raw.uploadedById.trim().length > 0
    ? raw.uploadedById.trim()
    : undefined
  const rawUploadedBy = typeof raw?.uploadedBy === 'string' && raw.uploadedBy.trim().length > 0
    ? raw.uploadedBy.trim()
    : undefined
  const rawUploadedByAvatar = typeof raw?.uploadedByAvatar === 'string' && raw.uploadedByAvatar.trim().length > 0
    ? raw.uploadedByAvatar.trim()
    : undefined

  const uploadedById = rawUploadedById ?? previous?.uploadedById
  const uploadedBy = rawUploadedBy ?? previous?.uploadedBy
  const uploadedByAvatar = rawUploadedByAvatar ?? previous?.uploadedByAvatar

  const processing = typeof raw?.processing === 'boolean'
    ? raw.processing
    : (normalizedState ? normalizedState.toLowerCase() === 'processing' : previous?.processing ?? false)

  return {
    ...(previous ?? {}),
    ...raw,
    streamUrl,
    downloadUrl,
    thumbnailUrl,
    state: normalizedState,
    processing,
    uploadedById,
    uploadedBy,
    uploadedByAvatar,
  }
}

export function useVideoDetail(videoId: string) {
  const [video, setVideo] = useState<VideoDetail | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [captions, setCaptions] = useState<Caption[]>([])
  const [transcript, setTranscript] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const wasProcessingRef = useRef(false)

  const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'

  const fetchVideoDetail = useCallback(async (options: { silent?: boolean; includeAncillary?: boolean } = {}) => {
    const { silent = false, includeAncillary = !silent } = options
    if (!videoId) return

    if (!silent) {
      setLoading(true)
      setError(null)
    }

    try {
      const videoResponse = await fetch(`${apiBase}videos/${videoId}`, {
        credentials: 'include',
        cache: 'no-store',
      })

      if (!videoResponse.ok) {
        throw new Error('Failed to fetch video details')
      }

      const videoData = await videoResponse.json()
      setVideo(prev => normalizeVideoResponse(videoData, prev))

      if (includeAncillary) {
        const [commentsResponse, captionsResponse, transcriptResponse] = await Promise.all([
          fetch(`${apiBase}videos/${videoId}/comments`, { credentials: 'include', cache: 'no-store' }),
          fetch(`${apiBase}videos/${videoId}/captions`, { credentials: 'include', cache: 'no-store' }),
          fetch(`${apiBase}videos/${videoId}/transcript`, { credentials: 'include', cache: 'no-store' }),
        ])

        if (commentsResponse.ok) {
          const commentsData = await commentsResponse.json()
          setComments(commentsData.comments || [])
        }

        if (captionsResponse.ok) {
          const captionsData = await captionsResponse.json()
          setCaptions(captionsData.captions || [])
        }

        if (transcriptResponse.ok) {
          const transcriptData = await transcriptResponse.json()
          setTranscript(transcriptData.transcript || '')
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
  }, [apiBase, videoId])

  useEffect(() => {
    fetchVideoDetail()
  }, [fetchVideoDetail])

  useEffect(() => {
    const isProcessing = Boolean(video?.processing ?? (video?.state && video.state.toLowerCase() === 'processing'))
    const wasProcessing = wasProcessingRef.current

    if (isProcessing) {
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
  }, [video?.processing, video?.state, fetchVideoDetail])

  const addComment = async (text: string): Promise<boolean> => {
    if (!videoId) return false

    try {
      const response = await fetch(`${apiBase}videos/${videoId}/comments`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      })

      if (!response.ok) {
        throw new Error('Failed to add comment')
      }

      const newComment = await response.json()
      setComments(prev => [...prev, newComment])
      return true
    } catch {
      return false
    }
  }

  const deleteComment = async (commentId: string): Promise<boolean> => {
    if (!videoId) return false

    try {
      const response = await fetch(`${apiBase}videos/${videoId}/comments/${commentId}`, {
        method: 'DELETE',
        credentials: 'include',
      })

      if (!response.ok) {
        throw new Error('Failed to delete comment')
      }

      setComments(prev => prev.filter(c => c.id !== commentId))
      return true
    } catch {
      return false
    }
  }

  const updateVideo = async (updates: Partial<Pick<VideoDetail, 'title' | 'description'>>): Promise<boolean> => {
    if (!videoId) return false

    try {
      const response = await fetch(`${apiBase}videos/${videoId}`, {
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
      const response = await fetch(`${apiBase}videos/${videoId}`, {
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
      await fetch(`${apiBase}videos/${videoId}/views`, {
        method: 'POST',
        credentials: 'include',
      })
    } catch {
      // Silently fail for view tracking
    }
  }, [apiBase, videoId])

  return {
    video,
    comments,
    captions,
    transcript,
    loading,
    error,
    addComment,
    deleteComment,
    updateVideo,
    deleteVideo,
    trackView,
  }
}