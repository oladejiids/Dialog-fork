import { VideoGallery } from "@/components/partials/video-gallery"
import { useEffect, useState, useRef, useCallback } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import type { VideoItem } from "@/components/partials/video-gallery"
import { apiUrl, coerceArrayResponse } from "@/lib/api"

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
  uploadedById?: string;
  uploadedBy?: string;
  uploadedByAvatar?: string;
}

type ProjectApiResponse = {
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  videosCount: number;
  thumbnailUrl?: string;
  icon?: string;
  description?: string;
  ownerId?: string;
  ownerName?: string;
}

type PaginatedVideosResponse = {
  items: VideoApiResponse[]
  total: number
  limit: number
  offset: number
}

type ProjectWithVideos = {
  slug: string
  name: string
  videos: VideoItem[]
  videosCount: number
}

export default function Home() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const myLimit = Number(import.meta.env.VITE_HOME_MY_VIDEOS_LIMIT) || 8
  const projectLimit = Number(import.meta.env.VITE_HOME_PROJECT_VIDEOS_LIMIT) || 8
  
  const [myVideos, setMyVideos] = useState<VideoItem[]>([])
  const [myVideosTotal, setMyVideosTotal] = useState(0)
  const [projectsWithVideos, setProjectsWithVideos] = useState<ProjectWithVideos[]>([])
  const [loading, setLoading] = useState(true)
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null)

  // Auto-navigate to meeting if meeting code is in URL params
  useEffect(() => {
    const meetingCode = searchParams.get('meeting')
    if (meetingCode) {
      // Remove the meeting param from URL and navigate to meeting
      navigate(`/live-call/${meetingCode}`, { replace: true })
    }
  }, [searchParams, navigate])

  // Set page title
  useEffect(() => {
    document.title = 'Home - Ascents Dialog'
  }, [])

  const fetchVideos = useCallback(async () => {
    try {
      // Fetch "My Videos" - get total count from response
      const myVideosResponse = await fetch(apiUrl(`videos?limit=${myLimit}`), { credentials: 'include' })
      if (myVideosResponse.ok) {
        const data: PaginatedVideosResponse = await myVideosResponse.json()
        const transformedMyVideos = data.items.map((v: VideoApiResponse) => ({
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
          uploadedById: v.uploadedById,
          uploadedBy: v.uploadedBy,
          uploadedByAvatar: v.uploadedByAvatar,
        }))
        setMyVideos(transformedMyVideos)
        setMyVideosTotal(data.total)
      }

      // Fetch projects
      const projectsResponse = await fetch(apiUrl('me/projects'), { credentials: 'include' })
      if (projectsResponse.ok) {
        const projectsData: ProjectApiResponse[] = await projectsResponse.json()
        
        // Fetch videos for each project
        const projectsWithVideosData = await Promise.all(
          projectsData.map(async (project) => {
            try {
              const projectVideosResponse = await fetch(
                apiUrl(`projects/${project.slug}/videos?limit=${projectLimit}`),
                { credentials: 'include' }
              )
              if (projectVideosResponse.ok) {
                const payload = await projectVideosResponse.json()
                const projectVideosData = coerceArrayResponse<VideoApiResponse>(payload)
                const transformedVideos = projectVideosData.map((v: VideoApiResponse) => ({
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
                  uploadedById: v.uploadedById,
                  uploadedBy: v.uploadedBy,
                  uploadedByAvatar: v.uploadedByAvatar,
                }))
                return {
                  slug: project.slug,
                  name: project.name,
                  videos: transformedVideos,
                  videosCount: project.videosCount ?? transformedVideos.length,
                } as ProjectWithVideos
              }
            } catch (error) {
              console.error(`Failed to fetch videos for project ${project.slug}:`, error)
            }
            return {
              slug: project.slug,
              name: project.name,
              videos: [],
              videosCount: project.videosCount ?? 0,
            }
          })
        )
        
        setProjectsWithVideos(projectsWithVideosData)
      }
    } catch (error) {
      console.error('Failed to fetch videos:', error)
    }
  }, [myLimit, projectLimit])

  // Start/stop polling based on processing videos
  useEffect(() => {
    const hasProcessingInMyVideos = myVideos.some(video => video.processing)
    const hasProcessingInProjects = projectsWithVideos.some(project => 
      project.videos.some(video => video.processing)
    )
    const hasProcessing = hasProcessingInMyVideos || hasProcessingInProjects
    
    if (!hasProcessing) {
      return
    }

    console.log('Starting video polling - processing videos detected')
    pollingIntervalRef.current = setInterval(() => {
      // Only poll if the tab is visible to save server resources
      if (document.visibilityState === 'visible') {
        console.log('Polling for video updates...')
        fetchVideos()
      }
    }, 30000) // Increase to 30 seconds for better server performance

    return () => {
      if (pollingIntervalRef.current) {
        console.log('Stopping video polling - all videos ready or component re-rendering')
        clearInterval(pollingIntervalRef.current)
        pollingIntervalRef.current = null
      }
    }
  }, [myVideos, projectsWithVideos, fetchVideos])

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
  }, [myLimit, projectLimit, fetchVideos])

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 p-4">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Videos</h1>
        </div>

        {/* Recent Videos Card */}
        <VideoGallery 
          title="Recent Videos" 
          items={myVideos} 
          maxItems={myLimit} 
          seeMoreHref="/all" 
          showProjectInsteadOfUploader={false}
          loading={loading}
          totalCount={myVideosTotal}
          showFooterButton={myVideosTotal > myLimit}
        />
        
        {/* Project Video Cards */}
        {loading ? (
          // Show skeleton loaders for projects while loading
          <>
            <VideoGallery
              title="Loading..."
              items={[]}
              maxItems={projectLimit}
              showProjectInsteadOfUploader={false}
              loading={true}
            />
            <VideoGallery
              title="Loading..."
              items={[]}
              maxItems={projectLimit}
              showProjectInsteadOfUploader={false}
              loading={true}
            />
          </>
        ) : (
          projectsWithVideos.map((project) => (
            <VideoGallery
              key={project.slug}
              title={project.name}
              items={project.videos}
              maxItems={projectLimit}
              seeMoreHref={`/projects/${project.slug}`}
              showProjectInsteadOfUploader={false}
              loading={false}
              totalCount={project.videosCount}
              showFooterButton={project.videosCount > projectLimit}
            />
          ))
        )}
      </div>
    </>
  )
}
