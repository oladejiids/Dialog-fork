"use client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Eye, MessageSquare, Share2 } from "lucide-react"
import { Link, useNavigate } from "react-router-dom"
import { Skeleton } from "@/components/ui/skeleton"
import { Button } from "@/components/ui/button"
import type { ElementType, MouseEvent } from "react"

export type VideoItem = {
  id: string
  title: string
  thumbnailUrl?: string
  duration?: string // e.g. "03:21"
  uploadedById?: string
  uploadedBy?: string
  uploadedByAvatar?: string
  createdAt?: string // ISO string
  views?: number
  comments?: number
  shares?: number
  projectSlug?: string
  projectName?: string
  state?: string
  processing?: boolean
}

export type VideoGalleryProps = {
  title?: string
  items: VideoItem[]
  className?: string
  onSelect?: (video: VideoItem) => void
  maxItems?: number
  seeMoreHref?: string
  showProjectInsteadOfUploader?: boolean
  loading?: boolean
  totalCount?: number
  showFooterButton?: boolean
}

function formatDate(iso?: string) {
  if (!iso) return ""
  try {
    const d = new Date(iso)
    return d.toLocaleDateString()
  } catch {
    return ""
  }
}

function VideoItemSkeleton() {
  return (
    <li>
      <div className="group w-full text-left">
        <div className="relative overflow-hidden rounded-lg border bg-muted/40">
          <div className="aspect-video w-full bg-muted">
            <Skeleton className="h-full w-full" />
          </div>
        </div>
        <div className="mt-2 space-y-1">
          <Skeleton className="h-4 w-3/4" />
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-4 rounded-full" />
              <Skeleton className="h-3 w-12" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-3 w-8" />
              <Skeleton className="h-3 w-8" />
              <Skeleton className="h-3 w-8" />
            </div>
          </div>
        </div>
      </div>
    </li>
  )
}

export function VideoGallery({
  title = "Your Videos",
  items,
  className,
  onSelect,
  maxItems,
  seeMoreHref,
  showProjectInsteadOfUploader,
  loading,
  totalCount,
  showFooterButton = false,
}: VideoGalleryProps) {
  const navigate = useNavigate()
  const initials = (name: string) => {
    const parts = name.trim().split(/\s+/)
    return (parts[0]?.[0] || "").concat(parts[1]?.[0] || "").toUpperCase() || "U"
  }
  const limited = typeof maxItems === 'number' ? items.slice(0, Math.max(0, maxItems)) : items
  const displayCount = typeof totalCount === 'number' ? totalCount : items.length

  const handleUploaderClick = (event: MouseEvent<HTMLElement>, userId: string) => {
    event.stopPropagation()
    event.preventDefault()
    navigate(`/users/${userId}`)
  }

  const renderUploader = (video: VideoItem, outerIsLink: boolean) => {
    if (!video.uploadedBy) {
      return null
    }

    if (video.uploadedById) {
      if (outerIsLink) {
        return (
          <button
            type="button"
            className="hover:underline focus:outline-none bg-transparent p-0 text-current"
            onClick={(event) => handleUploaderClick(event, video.uploadedById as string)}
          >
            {video.uploadedBy}
          </button>
        )
      }

      return (
        <Link
          to={`/users/${video.uploadedById}`}
          className="hover:underline"
          onClick={(event) => event.stopPropagation()}
        >
          {video.uploadedBy}
        </Link>
      )
    }

    return <span>{video.uploadedBy}</span>
  }
  return (
    <Card className={cn(className)}>
      <CardHeader>
        <CardTitle className="text-base">
          {seeMoreHref ? (
            <Link to={seeMoreHref} className="hover:underline">
              {title} <span className="text-muted-foreground">({displayCount})</span>
            </Link>
          ) : (
            <>
              {title} <span className="text-muted-foreground">({displayCount})</span>
            </>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: maxItems || 8 }).map((_, i) => (
              <VideoItemSkeleton key={i} />
            ))}
          </ul>
        ) : limited.length === 0 ? (
          <div className="text-sm text-muted-foreground">No videos yet.</div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {limited.map((v) => {
              const href = v.projectSlug ? `/projects/${encodeURIComponent(v.projectSlug)}/${encodeURIComponent(v.id)}` : undefined
              const isProcessing = Boolean(v.processing ?? (typeof v.state === 'string' && v.state.toLowerCase() === 'processing'))
              const Wrapper: ElementType = href ? Link : 'div'
              const wrapperProps = href ? { to: href, state: { videoTitle: v.title, video: v } } : {}
              const outerIsLink = Boolean(href)
              return (
                <li key={v.id}>
                  <Wrapper
                    {...(wrapperProps as Record<string, unknown>)}
                    onClick={() => onSelect?.(v)}
                    className="group w-full text-left"
                  >
                    <div className="relative overflow-hidden rounded-lg border bg-muted/40">
                      <div className="aspect-video w-full bg-muted">
                        {v.thumbnailUrl ? (
                          <img
                            src={v.thumbnailUrl}
                            alt={v.title}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        ) : null}
                      </div>
                      {v.duration ? (
                        <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                          {v.duration}
                        </span>
                      ) : null}
                      {isProcessing && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/30">
                          <div className="h-6 w-6 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                          <div className="mt-2 text-[10px] font-medium text-white/90">Processing…</div>
                        </div>
                      )}
                    </div>
                    <div className="mt-2 space-y-1">
                      <div className="line-clamp-1 text-sm font-medium group-hover:underline">{v.title}</div>
                      <div className="text-xs text-muted-foreground space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {v.createdAt && <span>{formatDate(v.createdAt)}</span>}
                          {showProjectInsteadOfUploader === true ? (
                            v.projectName && (
                              <span className="inline-flex items-center gap-1">
                                {v.createdAt && <span>•</span>}
                                <span>{v.projectName}</span>
                              </span>
                            )
                          ) : showProjectInsteadOfUploader === false ? (
                            v.uploadedBy && (
                              <span className="inline-flex items-center gap-1">
                                {v.createdAt && <span>•</span>}
                                <Avatar className="h-4 w-4">
                                  <AvatarImage src={v.uploadedByAvatar} alt={v.uploadedBy} />
                                  <AvatarFallback>{initials(v.uploadedBy)}</AvatarFallback>
                                </Avatar>
                                {renderUploader(v, outerIsLink)}
                              </span>
                            )
                          ) : (
                            <>
                              {v.uploadedBy && (
                                <span className="inline-flex items-center gap-1">
                                  {v.createdAt && <span>•</span>}
                                  <Avatar className="h-4 w-4">
                                    <AvatarImage src={v.uploadedByAvatar} alt={v.uploadedBy} />
                                    <AvatarFallback>{initials(v.uploadedBy)}</AvatarFallback>
                                  </Avatar>
                                  {renderUploader(v, outerIsLink)}
                                </span>
                              )}
                              {v.projectName && (
                                <span className="inline-flex items-center gap-1">
                                  {(v.createdAt || v.uploadedBy) && <span>•</span>}
                                  <span>{v.projectName}</span>
                                </span>
                              )}
                            </>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {typeof v.views === 'number' && (
                            <span className="inline-flex items-center gap-1">
                              <Eye className="size-3" />
                              {v.views.toLocaleString()}
                            </span>
                          )}
                          {typeof v.comments === 'number' && (
                            <span className="inline-flex items-center gap-1">
                              •
                              <MessageSquare className="size-3" />
                              {v.comments.toLocaleString()}
                            </span>
                          )}
                          {typeof v.shares === 'number' && (
                            <span className="inline-flex items-center gap-1">
                              •
                              <Share2 className="size-3" />
                              {v.shares.toLocaleString()}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </Wrapper>
                </li>
              )
            })}
          </ul>
        )}
        {showFooterButton && seeMoreHref && displayCount > limited.length ? (
          <div className="mt-4 flex justify-center">
            <Button
              variant="secondary"
              size="sm"
              asChild
              className="bg-muted text-foreground hover:bg-muted/80"
            >
              <Link to={seeMoreHref}>View more</Link>
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export default VideoGallery
