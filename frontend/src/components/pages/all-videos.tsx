import VideoGalleryPage from '@/components/pages/video-gallery-page'
import type { VideoItem } from '@/components/partials/video-gallery'
import { apiUrl } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { useCallback, useEffect, useState } from 'react'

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

export default function AllVideosPage() {
  const { profile } = useAuth()
  const [items, setItems] = useState<VideoItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchVideos = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!silent) {
        setLoading(true)
        setError(null)
      }

      try {
        const response = await fetch(apiUrl('/videos'), {
          credentials: 'include',
          cache: 'no-store',
        })
        if (!response.ok) {
          throw new Error('Failed to fetch videos')
        }
        const data: VideoApiResponse[] = await response.json()
        const transformedItems = data.map((v: VideoApiResponse) => ({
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
        setItems(transformedItems)
      } catch (err: unknown) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : 'Failed to load videos'
          )
        }
      } finally {
        if (!silent) {
          setLoading(false)
        }
      }
    },
    [profile?.name, profile?.picture]
  )

  useEffect(() => {
    fetchVideos()
  }, [fetchVideos])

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
    <VideoGalleryPage
      title="All Videos"
      items={items}
      showProjectInsteadOfUploader
      loading={loading}
    />
  )
}
