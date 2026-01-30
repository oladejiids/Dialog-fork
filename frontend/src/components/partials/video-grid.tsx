"use client"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { cn } from "@/lib/utils"
import { Eye, MessageSquare, Share2 } from "lucide-react"
import { Link, useNavigate } from "react-router-dom"
import type { VideoItem } from "@/components/partials/video-gallery"
import { Skeleton } from "@/components/ui/skeleton"

function formatDate(iso?: string) {
  if (!iso) return ""
  try {
    const d = new Date(iso)
    return d.toLocaleDateString()
  } catch {
    return ""
  }
}

export type VideoGridProps = {
  items: VideoItem[]
  className?: string
  onSelect?: (video: VideoItem) => void
  showProjectInsteadOfUploader?: boolean
  loading?: boolean
}

function VideoGridItemSkeleton() {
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

export function VideoGrid({ items, className, onSelect, showProjectInsteadOfUploader, loading }: VideoGridProps) {
  const navigate = useNavigate()
  const initials = (name: string) => {
    const parts = name.trim().split(/\s+/)
    return (parts[0]?.[0] || "").concat(parts[1]?.[0] || "").toUpperCase() || "U"
  }
  return (
    <ul className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4", className)}>
      {loading ? (
        Array.from({ length: 8 }).map((_, i) => (
          <VideoGridItemSkeleton key={i} />
        ))
      ) : 
        items.map((v) => {
          const href = v.projectSlug ? `/projects/${encodeURIComponent(v.projectSlug)}/${encodeURIComponent(v.id)}` : undefined
          const isProcessing = Boolean(v.processing ?? (typeof v.state === 'string' && v.state.toLowerCase() === 'processing'))
          const Wrapper: React.ElementType = href ? Link : 'div'
          const wrapperProps = href ? { to: href, state: { videoTitle: v.title, video: v } } : {}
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
                <div className="line-clamp-2 text-sm font-medium group-hover:underline">{v.title.slice(0, 50) + (v.title.length > 50 ? '...' : '')}</div>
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
                          {v.uploadedById ? (
                            <button
                              type="button"
                              className="hover:underline text-left"
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                navigate(`/users/${v.uploadedById}`)
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  navigate(`/users/${v.uploadedById}`)
                                }
                              }}
                            >
                              {v.uploadedBy}
                            </button>
                          ) : (
                            <span>{v.uploadedBy}</span>
                          )}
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
                            {v.uploadedById ? (
                              <button
                                type="button"
                                className="hover:underline text-left"
                                onClick={(e) => {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  navigate(`/users/${v.uploadedById}`)
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    navigate(`/users/${v.uploadedById}`)
                                  }
                                }}
                              >
                                {v.uploadedBy}
                              </button>
                            ) : (
                              <span>{v.uploadedBy}</span>
                            )}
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
                        {typeof v.views === 'number' && '•'}
                        <MessageSquare className="size-3" />
                        {v.comments.toLocaleString()}
                      </span>
                    )}
                    {typeof v.shares === 'number' && (
                      <span className="inline-flex items-center gap-1">
                        {(typeof v.views === 'number' || typeof v.comments === 'number') && '•'}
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
  )
}
