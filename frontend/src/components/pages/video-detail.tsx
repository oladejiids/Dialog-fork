"use client"
import { useEffect, useMemo, useState } from "react"
import { useLocation, useNavigate, useParams, Link, Navigate } from "react-router-dom"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import ShareLinksModal from "@/components/partials/share-links-modal"
import { Button } from "@/components/ui/button"
// removed Card imports as we redirect to 404 instead of inline message
import { Eye, MessageSquare, Share2, CalendarDays, Clock, Captions, Gauge, MoreHorizontal, Trash2, ChevronDown, Check, X } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { VideoItem } from "@/components/partials/video-gallery"

// Demo fallback items per project (for deep-linking without state)
const FALLBACK_ITEMS: Record<string, VideoItem[]> = {
  compass: [
    { id: 'c1', title: 'Compass Sprint Demo', duration: '06:40', uploadedBy: 'Alex Chen', createdAt: '2025-05-02', views: 1500, comments: 23, shares: 12, projectSlug: 'compass' },
    { id: 'c2', title: 'Compass Feature Tour', duration: '09:17', uploadedBy: 'Priya Singh', createdAt: '2025-05-06', views: 876, comments: 11, shares: 6, projectSlug: 'compass' },
  ],
  crypto: [
    { id: 'x1', title: 'Crypto Trading Bot Overview', duration: '05:33', uploadedBy: 'Ravi Kumar', createdAt: '2025-05-03', views: 1987, comments: 45, shares: 20, projectSlug: 'crypto' },
    { id: 'x2', title: 'Crypto Risk Controls', duration: '10:44', uploadedBy: 'Nina Petrova', createdAt: '2025-05-07', views: 742, comments: 8, shares: 5, projectSlug: 'crypto' },
  ],
  booking: [
    { id: 'b1', title: 'Booking Flow v3', duration: '04:22', uploadedBy: 'Aisha Bello', createdAt: '2025-05-04', views: 902, comments: 12, shares: 4, projectSlug: 'booking' },
    { id: 'b2', title: 'Booking Calendar UX', duration: '07:38', uploadedBy: 'Morgan Lee', createdAt: '2025-05-08', views: 1440, comments: 29, shares: 11, projectSlug: 'booking' },
  ],
}

type Comment = {
  id: string
  author: string
  avatar?: string
  text: string
  createdAt: string
}

export default function VideoDetailPage() {
  const { slug = "", id = "" } = useParams()
  const location = useLocation()
  const navigate = useNavigate()

  const shareId = new URLSearchParams(location.search).get('share') || ''
  const video: VideoItem | undefined = useMemo(() => {
    const st = (location.state || {}) as { video?: VideoItem }
    if (st.video) return st.video
    const list = FALLBACK_ITEMS[slug] || []
    return list.find(v => v.id === id)
  }, [location.state, slug, id])

  // Local title state so owners can rename and breadcrumb follows
  const [title, setTitle] = useState("")
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [editTitle, setEditTitle] = useState("")
  useEffect(() => {
    setTitle(video?.title || "")
  }, [video?.title])

  // Ensure breadcrumb uses the video title if we have it
  useEffect(() => {
    const curr = (location.state as { videoTitle?: string } | null | undefined)?.videoTitle
    const desired = title
    if (desired && curr !== desired) {
      navigate(location.pathname, { replace: true, state: Object.assign({}, location.state ?? {}, { videoTitle: desired }) })
    }
    // Only run when the path or title changes, not on state updates to avoid loops
  }, [location.pathname, location.state, title, navigate])

  const [comments, setComments] = useState<Comment[]>([
  { id: 'cm1', author: 'Alex Chen', avatar: 'https://i.pravatar.cc/48?img=1', text: 'Great demo, thanks for sharing!', createdAt: '2025-05-03T10:15:00Z' },
  { id: 'cm2', author: 'Priya Singh', avatar: 'https://i.pravatar.cc/48?img=4', text: 'Can we iterate on the chart colors?', createdAt: '2025-05-04T15:45:00Z' },
  ])
  const [newComment, setNewComment] = useState("")
  const { profile } = useAuth()
  const myName = (profile?.name as string) || 'You'
  const isOwner = Boolean(video?.uploadedBy && profile?.name && video?.uploadedBy === profile?.name)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)

  const [ccOn, setCcOn] = useState(true)
  const [playback, setPlayback] = useState<number>(1)

  useEffect(() => {
    const el = document.querySelector('video') as HTMLVideoElement | null
    if (el) {
      el.playbackRate = playback
      const tracks = el.textTracks
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].mode = ccOn ? 'showing' : 'disabled'
      }
    }
  }, [playback, ccOn])

  if (!video) {
    // If a share token is present and we couldn't find local demo data, redirect to generic shared resolver
    if (shareId) {
      return <Navigate to={`/shared?share=${encodeURIComponent(shareId)}`} replace />
    }
    // Redirect to 404 page (handled by catch-all route)
    return <Navigate to="/not-found" replace />
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      {/* Video Player */}
      <div className="w-full overflow-hidden rounded-lg border bg-muted/40">
        <div className="aspect-video bg-black">
          <video className="h-full w-full" controls poster={video.thumbnailUrl}>
            {/* Optionally set a source here if available */}
            {/* Demo captions track */}
            <track kind="captions" src="/captions/demo.vtt" srcLang="en" label="English" default={ccOn} />
          </video>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t bg-card/60 p-2 text-xs">
          {/* Left: icon-only controls */}
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant={ccOn ? 'default' : 'outline'}
              onClick={() => setCcOn(v => !v)}
              title={ccOn ? 'Captions On' : 'Captions Off'}
              aria-label="Toggle captions"
            >
              <Captions className="size-4" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="outline" title="Playback speed" aria-label="Playback speed">
                  <Gauge className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-32">
                {[0.5, 1, 1.5, 2, 3, 4, 8].map((s) => (
                  <DropdownMenuItem key={s} onClick={() => setPlayback(s)}>
                    {playback === s ? <Check className="mr-2 size-4" /> : <span className="mr-6" />}
                    <span>{s}x</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Right: share and delete (if owner) */}
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setShareOpen(true)} title="Share">
              <Share2 className="mr-2 size-4" /> Share
            </Button>
            {isOwner && (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setConfirmOpen(true)}
                title="Delete video"
                aria-label="Delete video"
              >
                <Trash2 className="mr-2 size-4" /> Delete
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Metadata */}
      <div className="space-y-3">
        <div className="text-base font-medium">
          {isOwner ? (
            isEditingTitle ? (
              <div className="flex items-center gap-2">
                <input
                  autoFocus
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const next = editTitle.trim()
                      if (next) setTitle(next)
                      setIsEditingTitle(false)
                    } else if (e.key === 'Escape') {
                      setIsEditingTitle(false)
                    }
                  }}
                  onBlur={() => {
                    const next = editTitle.trim()
                    if (next) setTitle(next)
                    setIsEditingTitle(false)
                  }}
                  className="w-full max-w-xl rounded-md border bg-background px-2 py-1 text-sm"
                />
                <Button
                  size="icon"
                  variant="ghost"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const next = editTitle.trim()
                    if (next) setTitle(next)
                    setIsEditingTitle(false)
                  }}
                  title="Save"
                >
                  <Check className="size-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setIsEditingTitle(false)}
                  title="Cancel"
                >
                  <X className="size-4" />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                className="cursor-text hover:underline"
                onClick={() => {
                  setEditTitle(title)
                  setIsEditingTitle(true)
                }}
                title="Click to edit title"
              >
                {title}
              </button>
            )
          ) : (
            <>{title}</>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {video.createdAt && (
            <span className="inline-flex items-center gap-1"><CalendarDays className="size-3" /> {new Date(video.createdAt).toLocaleDateString()}</span>
          )}
          {video.duration && (
            <span className="inline-flex items-center gap-1">• <Clock className="size-3" /> {video.duration}</span>
          )}
          {typeof video.views === 'number' && (
            <span className="inline-flex items-center gap-1">• <Eye className="size-3" /> {video.views.toLocaleString()} views</span>
          )}
          {typeof video.comments === 'number' && (
            <span className="inline-flex items-center gap-1">• <MessageSquare className="size-3" /> {video.comments.toLocaleString()} comments</span>
          )}
          {typeof video.shares === 'number' && (
            <span className="inline-flex items-center gap-1">• <Share2 className="size-3" /> {video.shares.toLocaleString()} shares</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {video.uploadedBy && (
            <span className="inline-flex items-center gap-2">
              <Avatar className="h-6 w-6">
                <AvatarImage src={video.uploadedByAvatar} alt={video.uploadedBy} />
                <AvatarFallback>{(video.uploadedBy[0] || 'U').toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="text-muted-foreground">Uploaded by</span> <span className="font-medium">{video.uploadedBy}</span>
            </span>
          )}
          {video.projectSlug && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              •
              <span>Project:</span>
              <Link to={`/projects/${video.projectSlug}`} className="font-medium hover:underline">
                {video.projectName || (video.projectSlug.charAt(0).toUpperCase() + video.projectSlug.slice(1))}
              </Link>
            </span>
          )}
        </div>
      </div>

      {/* Summary (always open) */}
      <div className="space-y-2">
        <div className="text-sm font-medium">Summary</div>
        <div className="rounded-lg border p-3 text-sm text-muted-foreground">
          {video.title} provides an overview of the latest updates. It highlights key changes, shares context behind decisions,
          and calls out next steps. Use the player controls above to rewatch at different speeds or enable captions.
        </div>
      </div>

      {/* Transcript (collapsed by default) */}
      <Collapsible defaultOpen={false}>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">Transcript</div>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 transition-transform data-[state=open]:rotate-180">
                <ChevronDown className="size-4" />
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <div className="rounded-lg border p-3 text-sm text-muted-foreground max-h-56 overflow-auto whitespace-pre-wrap">
00:00 — Host: Welcome to the demo video. Today we’ll walk through the latest updates.
00:05 — Speaker 1: First, we’ll cover goals and outcomes from this sprint.
00:12 — Speaker 2: Notice how the dashboard highlights key metrics.
00:20 — Speaker 1: You can enable captions or adjust playback speed above.
00:28 — Speaker 2: Let’s jump into the feature tour and look at the improvements.
00:36 — Host: That wraps the overview. Feel free to review at 2x, 4x, or even 8x.
            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>

      {/* Comments */}
      <div className="space-y-3">
        <div className="text-sm font-medium">Comments ({comments.length})</div>
        <div className="rounded-lg border">
          <div className="p-3">
            <div className="flex items-start gap-2">
              <textarea
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    const txt = newComment.trim()
                    if (!txt) return
                    setComments(prev => ([
                      ...prev,
                      { id: `cm${prev.length+1}`,
                        author: 'You',
                        avatar: 'https://i.pravatar.cc/48?u=me',
                        text: txt,
                        createdAt: new Date().toISOString() }
                    ]))
                    setNewComment("")
                  }
                }}
                placeholder="Add a comment"
                className="min-h-16 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
              />
            </div>
            <div className="mt-2 flex justify-end">
        <Button size="sm" disabled={!newComment.trim()} onClick={() => {
                const txt = newComment.trim()
                if (!txt) return
                setComments(prev => ([
                  ...prev,
          { id: `cm${prev.length+1}`, author: 'You', avatar: 'https://i.pravatar.cc/48?u=me', text: txt, createdAt: new Date().toISOString() }
                ]))
                setNewComment("")
              }}>Post</Button>
            </div>
          </div>
          <div className="divide-y">
            {comments.map(c => {
              const isMine = c.author === myName || c.author === 'You'
              return (
                <div key={c.id} className="flex items-start justify-between gap-2 p-3">
                  <div className="flex items-start gap-2">
                    <Avatar className="h-6 w-6 mt-0.5">
                      <AvatarImage src={c.avatar} alt={c.author} />
                      <AvatarFallback>{(c.author[0] || 'U').toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{c.author}</span> — {new Date(c.createdAt).toLocaleString(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
                      <div className="text-sm">{c.text}</div>
                    </div>
                  </div>
                  {isMine ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-8 w-8">
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem className="text-destructive" onClick={() => setComments(prev => prev.filter(x => x.id !== c.id))}>
                          <Trash2 className="size-4" />
                          <span>Delete</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Confirm Delete Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/50" onClick={() => setConfirmOpen(false)} />
          <div className="absolute left-1/2 top-1/2 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-4 shadow-lg">
            <div className="text-base font-medium">Delete video?</div>
            <div className="mt-2 text-sm text-muted-foreground">
              This action cannot be undone. This will permanently delete the video and remove its comments.
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setConfirmOpen(false)
                  navigate(`/projects/${slug || ''}`)
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Share Links Modal */}
      {video && (
        <ShareLinksModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          resourceKey={`video:${video.projectSlug || ''}:${video.id}`}
          resourceTitle={video.title}
          currentUrl={window.location.origin + `/projects/${encodeURIComponent(video.projectSlug || '')}/${encodeURIComponent(video.id)}`}
          currentUserName={myName}
        />
      )}
    </div>
  )
}
