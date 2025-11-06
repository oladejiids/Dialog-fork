"use client"
import { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { VideoGrid } from '@/components/partials/video-grid'
import type { VideoItem } from '@/components/partials/video-gallery'
import { apiUrl } from '@/lib/api'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

type SharedVideoResponse = {
  id: string
  title?: string
  projectSlug: string
  projectName?: string
  teamName?: string
  uploaderName?: string
  uploaderEmail?: string
  avatarUrl?: string
  createdAt: string
  thumbnailUrl?: string
  streamUrl: string
  downloadUrl: string
  views?: number
  comments?: number
  shares?: number
}

export default function SharedProjectPage() {
  const { shareId } = useParams<{ shareId: string }>()
  const [videos, setVideos] = useState<VideoItem[] | null>(null)
  const [teamName, setTeamName] = useState<string>('Team')
  const [projectName, setProjectName] = useState<string>('Project')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!shareId) {
      setError('Invalid share link')
      setLoading(false)
      return
    }

    const fetchData = async () => {
      try {
        // Fetch videos which now includes team and project info
        const response = await fetch(apiUrl(`share/${shareId}/videos`), {
          credentials: 'include',
        })

        if (!response.ok) {
          if (response.status === 404 || response.status === 410) {
            setError('This project is no longer available or the share link has expired.')
          } else {
            setError('Failed to load project')
          }
          setLoading(false)
          return
        }

        const data: SharedVideoResponse[] = await response.json()

        // Extract team and project names from first video (all videos have same team/project)
        if (data.length > 0) {
          if (data[0].teamName) setTeamName(data[0].teamName)
          if (data[0].projectName) setProjectName(data[0].projectName)
        }

        const mapped: VideoItem[] = data.map(v => ({
          id: v.id,
          title: v.title || 'Untitled',
          projectSlug: v.projectSlug,
          createdAt: v.createdAt,
          thumbnailUrl: v.thumbnailUrl || (v.id ? apiUrl(`videos/${v.id}/thumbnail`) : undefined),
          views: v.views || 0,
          comments: v.comments || 0,
          shares: v.shares || 0,
          uploadedBy: v.uploaderName,
          uploadedByAvatar: v.avatarUrl,
        }))

        setVideos(mapped)
        setLoading(false)
      } catch (err) {
        console.error('Error loading shared project:', err)
        setError('Failed to load project')
        setLoading(false)
      }
    }

    fetchData()
  }, [shareId])

  if (loading) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <div className="text-sm text-muted-foreground">Loading project...</div>
        </div>
      </div>
    )
  }

  if (error || !videos) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <div className="w-full max-w-md rounded-lg border bg-card p-6 text-center">
          <div className="mb-4 text-destructive text-lg font-medium">
            Project Unavailable
          </div>
          <div className="text-sm text-muted-foreground mb-4">
            {error || 'Project not found'}
          </div>
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Go Home
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      {/* Header */}
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img 
                src="/assets/favicon.png" 
                alt="Ascents Dialog" 
                className="h-8 w-8"
              />
              <div className="flex flex-col">
                <h1 className="text-lg font-semibold">Ascents Dialog</h1>
                <p className="text-xs text-muted-foreground">
                  {teamName} · {projectName}
                </p>
              </div>
            </div>
            <Button asChild>
              <Link to="/login">
                Sign in to access full features
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 container mx-auto px-4 py-6">
        <div className="space-y-6">
          <div className="rounded-lg border bg-card p-4">
            <div className="text-base font-medium mb-1">Shared Project Videos</div>
            <div className="text-xs text-muted-foreground">
              {videos.length} {videos.length === 1 ? 'video' : 'videos'} available
            </div>
          </div>

          {videos.length === 0 ? (
            <div className="text-sm text-muted-foreground text-center py-12">
              No videos found in this project.
            </div>
          ) : (
            <VideoGrid items={videos} />
          )}

          {/* Call to Action */}
          <div className="rounded-lg border bg-muted/30 p-6 text-center">
            <h2 className="text-lg font-semibold mb-2">Want to create and share your own projects?</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Sign up for free to create projects, upload videos, and collaborate with your team.
            </p>
            <Link
              to="/login"
              className="inline-flex items-center justify-center rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Get Started
            </Link>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t bg-card mt-auto">
        <div className="container mx-auto px-4 py-4 text-center text-xs text-muted-foreground">
          <p>
            Powered by{' '}
            <Link to="/" className="hover:underline text-primary">
              Ascents Dialog
            </Link>
          </p>
        </div>
      </footer>
    </div>
  )
}
