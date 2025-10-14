import { VideoGallery } from "@/components/partials/video-gallery"
import { useEffect, useState, useRef, useCallback } from "react"
import type { VideoItem } from "@/components/partials/video-gallery"
import { apiUrl } from "@/lib/api"

type VideoApiResponse = {
  id: string;
  title: string;
  projectSlug: string;
  projectName: string;
  state: string;
  createdAt: string;
  thumbnailUrl: string;
  views: number;
  comments: number;
  shares: number;
  duration: string;
}

export default function Home() {
  const myLimit = Number(import.meta.env.VITE_HOME_MY_VIDEOS_LIMIT) || 8
  
  const [myVideos, setMyVideos] = useState<VideoItem[]>([])
  const [loading, setLoading] = useState(true)
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null)

  const fetchVideos = useCallback(async () => {
    try {
      const myVideosResponse = await fetch(apiUrl(`videos?limit=${myLimit}`), { credentials: 'include' })
      if (myVideosResponse.ok) {
        const myVideosData: VideoApiResponse[] = await myVideosResponse.json()
        const transformedMyVideos = myVideosData.map((v: VideoApiResponse) => ({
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
          processing: v.state?.toLowerCase() === 'processing',
        }))
        setMyVideos(transformedMyVideos)
      }
    } catch (error) {
      console.error('Failed to fetch videos:', error)
    }
  }, [myLimit])

  // Start/stop polling based on processing videos
  useEffect(() => {
    const hasProcessing = myVideos.some(video => video.processing)
    if (!hasProcessing) {
      return
    }

    console.log('Starting video polling - processing videos detected')
    pollingIntervalRef.current = setInterval(() => {
      console.log('Polling for video updates...')
      fetchVideos()
    }, 1000) // Poll every second

    return () => {
      if (pollingIntervalRef.current) {
        console.log('Stopping video polling - all videos ready or component re-rendering')
        clearInterval(pollingIntervalRef.current)
        pollingIntervalRef.current = null
      }
    }
  }, [myVideos, fetchVideos])

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (pollingIntervalRef.current) {
        console.log('Cleaning up polling interval on unmount')
        clearInterval(pollingIntervalRef.current)
        pollingIntervalRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    fetchVideos().finally(() => setLoading(false))
  }, [myLimit])

  if (loading) {
    return (
      <div className="flex flex-1 flex-col gap-4 p-4">
        <div className="flex items-center justify-center py-8">
          <div className="text-muted-foreground">Loading videos...</div>
        </div>
      </div>
    )
  }

  return (
    <>
  <div className="flex flex-1 flex-col gap-4 p-4">
  <VideoGallery title="My Videos" items={myVideos} maxItems={myLimit} seeMoreHref="/my" showProjectInsteadOfUploader loading={loading} />
      </div>
    </>
  )
}
