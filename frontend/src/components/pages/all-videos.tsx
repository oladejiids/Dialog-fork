import VideoGalleryPage from '@/components/pages/video-gallery-page'
import type { VideoItem } from '@/components/partials/video-gallery'
import { apiUrl } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { useCallback, useEffect, useRef, useState } from 'react'

type VideoApiResponse = {
  id: string
  title: string
  projectSlug: string
  projectName: string
  state: string
  createdAt: string
  thumbnailUrl: string
  views: number
  comments: number
  shares: number
  duration: string
  uploadedById?: string
  uploadedBy?: string
  uploadedByAvatar?: string
  processing?: boolean
}

type PaginatedVideosResponse = {
  items: VideoApiResponse[]
  total: number
  limit: number
  offset: number
}

export default function AllVideosPage() {
  const { profile } = useAuth()
  const [items, setItems] = useState<VideoItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(true)
  const observerTarget = useRef<HTMLDivElement>(null)
  const limit = 50

  const fetchVideos = useCallback(
    async ({ silent = false, append = false }: { silent?: boolean, append?: boolean } = {}) => {
      if (!silent) {
        if (append) {
          setLoadingMore(true)
        } else {
          setLoading(true)
        }
        setError(null)
      }

      try {
        const currentOffset = append ? offset : 0
        const response = await fetch(apiUrl(`/videos?limit=${limit}&offset=${currentOffset}`), {
          credentials: 'include',
          cache: 'no-store',
        })
        if (!response.ok) {
          throw new Error('Failed to fetch videos')
        }
        const data: PaginatedVideosResponse = await response.json()
        const transformedItems = data.items.map((v: VideoApiResponse) => ({
          id: v.id,
          title: v.title,
          duration: v.duration,
          createdAt: v.createdAt,
          views: v.views,
          comments: v.comments,
          shares: v.shares,
          projectSlug: v.projectSlug,
          projectName: v.projectName,
          thumbnailUrl: v.thumbnailUrl,
          state: v.state,
          processing:
            typeof v.processing === 'boolean'
              ? v.processing
              : v.state?.toLowerCase() === 'processing',
          uploadedById: v.uploadedById,
          uploadedBy:
            v.uploadedBy ?? (profile?.name as string) ?? 'Unknown uploader',
          uploadedByAvatar:
            v.uploadedByAvatar ??
            (typeof profile?.picture === 'string' ? profile.picture : undefined),
        }))
        
        if (append) {
          setItems(prev => [...prev, ...transformedItems])
          setOffset(currentOffset + transformedItems.length)
        } else {
          setItems(transformedItems)
          setOffset(transformedItems.length)
        }
        
        setHasMore((append ? currentOffset : 0) + transformedItems.length < data.total)
      } catch (err: unknown) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : 'Failed to load videos'
          )
        }
      } finally {
        if (!silent) {
          if (append) {
            setLoadingMore(false)
          } else {
            setLoading(false)
          }
        }
      }
    },
    [profile?.name, profile?.picture, offset]
  )

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loading || loadingMore) return
    fetchVideos({ append: true })
  }, [hasMore, loading, loadingMore, fetchVideos])

  useEffect(() => {
    fetchVideos()
  }, [])

  // Infinite scroll observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loading && !loadingMore) {
          handleLoadMore()
        }
      },
      { threshold: 0.5 }
    )

    if (observerTarget.current) {
      observer.observe(observerTarget.current)
    }

    return () => observer.disconnect()
  }, [hasMore, loading, loadingMore, handleLoadMore])

  useEffect(() => {
    const hasProcessing = items.some(
      (item) =>
        item.processing || item.state?.toLowerCase() === 'processing'
    )
    if (!hasProcessing) {
      return
    }

    const intervalId = window.setInterval(() => {
      fetchVideos({ silent: true })
    }, 1000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [items, fetchVideos])

  if (error) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-destructive">Error: {error}</div>
      </div>
    )
  }

  return (
    <>
      <VideoGalleryPage
        title="All Videos"
        items={items}
        showProjectInsteadOfUploader
        loading={loading}
      />
      {hasMore && !loading && (
        <div ref={observerTarget} className="flex items-center justify-center py-4">
          {loadingMore && <div className="text-muted-foreground">Loading more...</div>}
        </div>
      )}
    </>
  )
}
