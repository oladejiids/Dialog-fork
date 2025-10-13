"use client"
import { useEffect, useRef, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { apiUrl } from '@/lib/api'
import { Loader2, Calendar } from 'lucide-react'
import { Button } from '@/components/ui/button'

type VideoDetail = {
  id: string
  title: string
  description?: string
  projectSlug: string
  projectName?: string
  teamName?: string
  state: string
  createdAt: string
  updatedAt: string
  thumbnailUrl: string
  sources: {
    streamUrl: string
    downloadUrl: string
  }
  uploadedById?: string
  uploadedBy?: string
  uploadedByAvatar?: string
}

export default function SharedVideoPlayer() {
  const { shareId } = useParams<{ shareId: string }>()
  const [video, setVideo] = useState<VideoDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    if (!shareId) {
      setError('Invalid share link')
      setLoading(false)
      return
    }

    const fetchData = async () => {
      try {
        // Fetch video data which now includes team and project info
        const response = await fetch(apiUrl(`share/${shareId}/video`), {
          credentials: 'include',
        })

        if (!response.ok) {
          if (response.status === 404 || response.status === 410) {
            setError('This video is no longer available or the share link has expired.')
          } else {
            setError('Failed to load video')
          }
          setLoading(false)
          return
        }

        const data: VideoDetail = await response.json()
        setVideo(data)
        setLoading(false)
      } catch (err) {
        console.error('Error loading shared video:', err)
        setError('Failed to load video')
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
          <div className="text-sm text-muted-foreground">Loading video...</div>
        </div>
      </div>
    )
  }

  if (error || !video) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <div className="w-full max-w-md rounded-lg border bg-card p-6 text-center">
          <div className="mb-4 text-destructive text-lg font-medium">
            Video Unavailable
          </div>
          <div className="text-sm text-muted-foreground mb-4">
            {error || 'Video not found'}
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
            <div className="flex flex-col">
              <h1 className="text-lg font-semibold">{video.teamName || 'Team'}</h1>
              <p className="text-xs text-muted-foreground">Shared Video{video.projectName ? ` • ${video.projectName}` : ''}</p>
            </div>
            <Button asChild>
              <Link to="/login">
                Sign in to access full features
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Video Player */}
      <main className="flex-1 container mx-auto px-4 py-6 max-w-5xl">
        <div className="space-y-6">
          {/* Video */}
          <div className="aspect-video w-full overflow-hidden rounded-lg border bg-black">
            {video.state === 'processing' ? (
              <div className="flex h-full items-center justify-center">
                <div className="text-center text-white">
                  <Loader2 className="mx-auto h-12 w-12 animate-spin mb-4" />
                  <p className="text-lg font-medium">Video is processing...</p>
                  <p className="text-sm text-gray-400">Please check back later</p>
                </div>
              </div>
            ) : (
              <video
                ref={videoRef}
                className="h-full w-full"
                controls
                poster={video.thumbnailUrl}
                src={video.sources.streamUrl}
                preload="metadata"
              >
                <track kind="captions" />
                Your browser does not support the video tag.
              </video>
            )}
          </div>

          {/* Video Info */}
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold mb-2">{video.title}</h1>
              {video.description && (
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                  {video.description}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
              {video.createdAt && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="size-3" />
                  {new Date(video.createdAt).toLocaleDateString()}
                </span>
              )}
              {video.uploadedBy && (
                <span className="inline-flex items-center gap-2">
                  {video.uploadedByAvatar && (
                    <img 
                      src={video.uploadedByAvatar} 
                      alt={video.uploadedBy}
                      className="size-5 rounded-full"
                    />
                  )}
                  <span>Uploaded by {video.uploadedBy}</span>
                </span>
              )}
            </div>
          </div>

          {/* Call to Action */}
          <div className="rounded-lg border bg-muted/30 p-6 text-center">
            <h2 className="text-lg font-semibold mb-2">Want to create and share your own videos?</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Sign up for free to upload, manage, and share videos with your team.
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
