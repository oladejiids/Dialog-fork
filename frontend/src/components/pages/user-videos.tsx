import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { apiUrl } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import VideoGalleryPage from '@/components/pages/video-gallery-page'
import type { VideoItem } from '@/components/partials/video-gallery'
import NotFound from '@/components/pages/not-found'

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

type TeamMember = {
  userId: string
  email: string
  name: string
  role: string
  avatarUrl: string
}

const toStartOfDayISO = (date: string): string | null => {
  const parsed = new Date(`${date}T00:00:00.000Z`)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

const toEndOfDayISO = (date: string): string | null => {
  const parsed = new Date(`${date}T23:59:59.999Z`)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

export default function UserVideosPage() {
  const { userId } = useParams<{ userId: string }>()
  const [searchParams] = useSearchParams()
  const { profile } = useAuth()
  const [items, setItems] = useState<VideoItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [userName, setUserName] = useState<string>('User')
  const [userAvatar, setUserAvatar] = useState<string>('')
  const [userNotFound, setUserNotFound] = useState(false)
  const offsetRef = useRef(0)
  const [hasMore, setHasMore] = useState(true)
  const observerTarget = useRef<HTMLDivElement>(null)
  const limit = 50
  const filterDate = searchParams.get('date')
  const fromParam = searchParams.get('from')
  const toParam = searchParams.get('to')

  useEffect(() => {
    document.title = userName ? `${userName}'s Videos - Ascents Dialog` : 'User Videos - Ascents Dialog'
  }, [userName])

  // Fetch user info
  useEffect(() => {
    const fetchUserInfo = async () => {
      if (!profile?.team?.id || !userId) return

      try {
        const response = await fetch(apiUrl(`teams/${profile.team.id}/members`), {
          credentials: 'include',
        })

        if (response.ok) {
          const members: TeamMember[] = await response.json()
          const user = members.find(m => m.userId === userId)
          
          if (user) {
            setUserName(user.name)
            setUserAvatar(user.avatarUrl)
          } else {
            setUserNotFound(true)
          }
        }
      } catch (err) {
        console.error('Failed to fetch user info:', err)
      }
    }

    fetchUserInfo()
  }, [profile?.team?.id, userId])

  const fetchVideos = useCallback(async ({ silent = false, append = false }: { silent?: boolean, append?: boolean } = {}) => {
    if (!userId) return

    if (!silent) {
      if (append) {
        setLoadingMore(true)
      } else {
        setLoading(true)
      }
      setError(null)
    }

    try {
      const currentOffset = append ? offsetRef.current : 0
      const params = new URLSearchParams()
      params.set('limit', String(limit))
      params.set('offset', String(currentOffset))
      params.set('uploadedById', userId)
      if (filterDate) {
        params.set('date', filterDate)
      }
      const fromIso = fromParam ? toStartOfDayISO(fromParam) : null
      if (fromIso) {
        params.set('from', fromIso)
      }
      const toIso = toParam ? toEndOfDayISO(toParam) : null
      if (toIso) {
        params.set('to', toIso)
      }

      const response = await fetch(apiUrl(`/videos?${params.toString()}`), {
        credentials: 'include', 
        cache: 'no-store' 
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
        processing: typeof v.processing === 'boolean' ? v.processing : v.state?.toLowerCase() === 'processing',
        uploadedById: v.uploadedById,
        uploadedBy: v.uploadedBy,
        uploadedByAvatar: v.uploadedByAvatar,
      }))

      if (append) {
        setItems(prev => [...prev, ...transformedItems])
      } else {
        setItems(transformedItems)
      }

      const nextOffset = currentOffset + data.items.length
      offsetRef.current = nextOffset
      setHasMore(nextOffset < data.total)
    } catch (err: unknown) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load videos')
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
  }, [userId, filterDate, fromParam, toParam])

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loading || loadingMore) return
    fetchVideos({ append: true })
  }, [hasMore, loading, loadingMore, fetchVideos])

  useEffect(() => {
    setItems([])
    offsetRef.current = 0
    setHasMore(true)
    fetchVideos()
    // We intentionally omit fetchVideos from the dependency array to avoid infinite loops with offset updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, filterDate, fromParam, toParam])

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

  // Poll for processing videos
  useEffect(() => {
    const hasProcessing = items.some(item => item.processing || item.state?.toLowerCase() === 'processing')
    if (!hasProcessing) {
      return
    }

    const intervalId = window.setInterval(() => {
      fetchVideos({ silent: true })
    }, 30000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [items, fetchVideos])

  if (userNotFound) {
    return <NotFound />
  }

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
        title={`${userName}'s Videos`}
        items={items}
        showProjectInsteadOfUploader
        allowUpload={false}
        loading={loading}
        userAvatar={userAvatar}
        userName={userName}
      />
      {hasMore && !loading && (
        <div ref={observerTarget} className="flex items-center justify-center py-4">
          {loadingMore && <div className="text-muted-foreground">Loading more...</div>}
        </div>
      )}
    </>
  )
}
