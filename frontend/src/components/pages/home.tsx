import { VideoGallery } from "@/components/partials/video-gallery"
import { useEffect, useState } from "react"
import type { VideoItem } from "@/components/partials/video-gallery"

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

  useEffect(() => {
    const fetchVideos = async () => {
      setLoading(true)
      const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
      
      try {
        // Fetch my videos
        const myVideosResponse = await fetch(`${apiBase}videos?limit=${myLimit}`, { credentials: 'include' })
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
      } finally {
        setLoading(false)
      }
    }

    fetchVideos()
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
