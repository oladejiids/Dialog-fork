"use client"
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Eye, MessageSquare, Share2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Link } from "react-router-dom"

export type VideoItem = {
  id: string
  title: string
  thumbnailUrl?: string
  duration?: string // e.g. "03:21"
  uploadedBy?: string
  uploadedByAvatar?: string
  createdAt?: string // ISO string
  views?: number
  comments?: number
  shares?: number
  projectSlug?: string
  projectName?: string
}

export type VideoGalleryProps = {
  title?: string
  items: VideoItem[]
  className?: string
  onSelect?: (video: VideoItem) => void
  maxItems?: number
  seeMoreHref?: string
  showProjectInsteadOfUploader?: boolean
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

export function VideoGallery({ title = "Your Videos", items, className, onSelect, maxItems, seeMoreHref, showProjectInsteadOfUploader }: VideoGalleryProps) {
  const initials = (name: string) => {
    const parts = name.trim().split(/\s+/)
    return (parts[0]?.[0] || "").concat(parts[1]?.[0] || "").toUpperCase() || "U"
  }
  const limited = typeof maxItems === 'number' ? items.slice(0, Math.max(0, maxItems)) : items
  return (
    <Card className={cn(className)}>
      <CardHeader>
        <CardTitle className="text-base">{title} <span className="text-muted-foreground">({items.length})</span></CardTitle>
        {seeMoreHref && (
          <CardAction>
            <Button asChild variant="outline" size="sm">
              <Link to={seeMoreHref}>See more</Link>
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {limited.length === 0 ? (
          <div className="text-sm text-muted-foreground">No videos yet.</div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {limited.map((v) => {
              const href = v.projectSlug ? `/project/${encodeURIComponent(v.projectSlug)}/video/${encodeURIComponent(v.id)}` : undefined
              const Wrapper: React.ElementType = href ? Link : 'button'
              const wrapperProps = href ? { to: href } : { type: 'button' as const }
              return (
                <li key={v.id}>
                  <Wrapper
                    {...(wrapperProps as any)}
                    onClick={() => onSelect?.(v)}
                    className="group w-full text-left"
                  >
                    <div className="relative overflow-hidden rounded-lg border bg-muted/40">
                      <div className="aspect-video w-full bg-muted">
                        {v.thumbnailUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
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
                    </div>
                    <div className="mt-2 space-y-1">
                      <div className="line-clamp-1 text-sm font-medium group-hover:underline">{v.title}</div>
                      <div className="text-xs text-muted-foreground space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {v.createdAt && <span>{formatDate(v.createdAt)}</span>}
                          {(showProjectInsteadOfUploader && v.projectName) ? (
                            <span className="inline-flex items-center gap-1">
                              {v.createdAt && <span>•</span>}
                              <span>{v.projectName}</span>
                            </span>
                          ) : v.uploadedBy && (
                            <span className="inline-flex items-center gap-1">
                              {v.createdAt && <span>•</span>}
                              <Avatar className="h-4 w-4">
                                <AvatarImage src={v.uploadedByAvatar} alt={v.uploadedBy} />
                                <AvatarFallback>{initials(v.uploadedBy)}</AvatarFallback>
                              </Avatar>
                              <span>{v.uploadedBy}</span>
                            </span>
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
      </CardContent>
    </Card>
  )
}

export default VideoGallery
