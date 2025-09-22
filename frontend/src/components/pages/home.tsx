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
  const projectLimit = Number(import.meta.env.VITE_HOME_PROJECT_VIDEOS_LIMIT) || 8
  
  const [myVideos, setMyVideos] = useState<VideoItem[]>([])
  const [compassVideos, setCompassVideos] = useState<VideoItem[]>([])
  const [cryptoVideos, setCryptoVideos] = useState<VideoItem[]>([])
  const [bookingVideos, setBookingVideos] = useState<VideoItem[]>([])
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
          }))
          setMyVideos(transformedMyVideos)
        }

        // Fetch videos for featured projects
        const projectSlugs = ['compass', 'crypto', 'booking']
        const projectPromises = projectSlugs.map(async (slug) => {
          try {
            const response = await fetch(`${apiBase}projects/${slug}/videos?limit=${projectLimit}`, { credentials: 'include' })
            if (response.ok) {
              const data: VideoApiResponse[] = await response.json()
              return { slug, videos: data.map((v: VideoApiResponse) => ({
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
              })) }
            }
            return { slug, videos: [] }
          } catch (error) {
            console.warn(`Failed to fetch videos for ${slug}:`, error)
            return { slug, videos: [] }
          }
        })

        const projectResults = await Promise.all(projectPromises)
        projectResults.forEach(({ slug, videos }) => {
          if (slug === 'compass') setCompassVideos(videos)
          else if (slug === 'crypto') setCryptoVideos(videos)
          else if (slug === 'booking') setBookingVideos(videos)
        })

      } catch (error) {
        console.error('Failed to fetch videos:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchVideos()
  }, [myLimit, projectLimit])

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
  <VideoGallery title="My Videos" items={myVideos} maxItems={myLimit} seeMoreHref="/my" showProjectInsteadOfUploader />
  <VideoGallery title="Compass" items={compassVideos} maxItems={projectLimit} seeMoreHref="/projects/compass" />
  <VideoGallery title="Crypto" items={cryptoVideos} maxItems={projectLimit} seeMoreHref="/projects/crypto" />
  <VideoGallery title="Booking" items={bookingVideos} maxItems={projectLimit} seeMoreHref="/projects/booking" />
      </div>
    </>
  )
}
