import { useEffect, useRef, useState, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Clock, MoreHorizontal, Trash2, MessageCircle } from 'lucide-react'
import type { Comment } from '@/hooks/use-video-detail'

interface TimestampedCommentsPanelProps {
  comments: Comment[]
  currentTime: number
  currentUserId: string | null
  onSeek: (time: number) => void
  onAddComment: (text: string, timestampSec?: number) => Promise<boolean>
  onDeleteComment: (id: string) => void
  readOnly?: boolean
  hideHeader?: boolean
  className?: string
  highlightedCommentId?: string | null
}

const formatTimestamp = (seconds: number): string => {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function TimestampedCommentsPanel({
  comments,
  currentTime,
  currentUserId,
  onSeek,
  onAddComment,
  onDeleteComment,
  readOnly = false,
  hideHeader = false,
  className,
  highlightedCommentId,
}: TimestampedCommentsPanelProps) {
  const [newComment, setNewComment] = useState('')
  const [addAtTimestamp, setAddAtTimestamp] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const commentRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  // Sort comments: timestamped first (by timestamp), then general (by createdAt)
  const sortedComments = [...comments].sort((a, b) => {
    const aHasTs = a.timestampSec !== undefined
    const bHasTs = b.timestampSec !== undefined

    if (aHasTs && bHasTs) {
      return (a.timestampSec ?? 0) - (b.timestampSec ?? 0)
    }
    if (aHasTs && !bHasTs) return -1
    if (!aHasTs && bHasTs) return 1

    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  })

  // Find active comment based on current video time (within 3 second window)
  useEffect(() => {
    const timestampedComments = sortedComments.filter(c => c.timestampSec !== undefined)

    // Find the comment closest to current time within a window
    let closest: Comment | null = null
    let closestDistance = Infinity

    for (const comment of timestampedComments) {
      const ts = comment.timestampSec ?? 0
      const distance = Math.abs(currentTime - ts)

      // Only consider comments within 3 seconds and that we haven't passed by more than 1 second
      if (distance < closestDistance && currentTime >= ts - 1 && currentTime <= ts + 3) {
        closest = comment
        closestDistance = distance
      }
    }

    setActiveCommentId(closest?.id ?? null)
  }, [currentTime, sortedComments])

  // Auto-scroll to active comment
  useEffect(() => {
    if (activeCommentId && containerRef.current) {
      const element = commentRefs.current.get(activeCommentId)
      if (element) {
        const container = containerRef.current
        const containerRect = container.getBoundingClientRect()
        const elementRect = element.getBoundingClientRect()

        const scrollOffset = (elementRect.top - containerRect.top) + container.scrollTop - (container.clientHeight / 2) + (element.clientHeight / 2)

        container.scrollTo({
          top: scrollOffset,
          behavior: 'smooth'
        })
      }
    }
  }, [activeCommentId])

  // Scroll to highlighted comment (from timeline click)
  useEffect(() => {
    if (highlightedCommentId && containerRef.current) {
      const element = commentRefs.current.get(highlightedCommentId)
      if (element) {
        const container = containerRef.current
        const containerRect = container.getBoundingClientRect()
        const elementRect = element.getBoundingClientRect()

        const scrollOffset = (elementRect.top - containerRect.top) + container.scrollTop - (container.clientHeight / 2) + (element.clientHeight / 2)

        container.scrollTo({
          top: scrollOffset,
          behavior: 'smooth'
        })
      }
    }
  }, [highlightedCommentId])

  const handleSubmit = useCallback(async () => {
    const text = newComment.trim()
    if (!text || isSubmitting) return

    setIsSubmitting(true)
    try {
      const timestamp = addAtTimestamp ? currentTime : undefined
      const success = await onAddComment(text, timestamp)
      if (success) {
        setNewComment('')
      }
    } finally {
      setIsSubmitting(false)
    }
  }, [newComment, isSubmitting, addAtTimestamp, currentTime, onAddComment])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }, [handleSubmit])

  const timestampedCount = comments.filter(c => c.timestampSec !== undefined).length

  return (
    <div className={cn('flex flex-col p-3', className)}>
      {/* Header */}
      {!hideHeader && (
        <div className="flex items-center justify-between mb-3 flex-shrink-0">
          <div className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4" />
            <span className="text-sm font-medium">Comments ({comments.length})</span>
          </div>
          {timestampedCount > 0 && (
            <span className="text-xs text-muted-foreground">
              {timestampedCount} timed
            </span>
          )}
        </div>
      )}

      {/* Comment input */}
      {!readOnly && (
        <div className="rounded-lg border p-2.5 mb-3 flex-shrink-0">
          <textarea
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Add a comment..."
            className="min-h-12 w-full rounded-md border bg-background px-2 py-1.5 text-sm resize-none"
            disabled={isSubmitting}
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setAddAtTimestamp(!addAtTimestamp)}
              className={cn(
                "flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors",
                addAtTimestamp
                  ? "bg-primary/10 text-primary"
                  : "bg-muted text-muted-foreground hover:bg-muted/80"
              )}
            >
              <Clock className="h-3 w-3" />
              {addAtTimestamp ? formatTimestamp(currentTime) : 'No time'}
            </button>
            <Button
              size="sm"
              disabled={!newComment.trim() || isSubmitting}
              onClick={handleSubmit}
              className="h-7 px-3 text-xs"
            >
              {isSubmitting ? '...' : 'Post'}
            </Button>
          </div>
        </div>
      )}

      {/* Comments list */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto min-h-0 rounded-lg border divide-y"
      >
        {sortedComments.length === 0 ? (
          <div className="p-4 text-center text-sm text-muted-foreground">
            No comments yet.{!readOnly && ' Be the first to comment!'}
          </div>
        ) : (
          sortedComments.map(comment => {
            const isActive = activeCommentId === comment.id
            const isHighlighted = highlightedCommentId === comment.id
            const isMine = comment.authorId === currentUserId
            const hasTimestamp = comment.timestampSec !== undefined

            return (
              <div
                key={comment.id}
                ref={(el) => {
                  if (el) {
                    commentRefs.current.set(comment.id, el)
                  } else {
                    commentRefs.current.delete(comment.id)
                  }
                }}
                className={cn(
                  'p-3 transition-colors',
                  isActive && 'bg-primary/10',
                  isHighlighted && !isActive && 'bg-accent'
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 flex-1 min-w-0">
                    <Avatar className="h-6 w-6 mt-0.5 shrink-0">
                      <AvatarImage src={comment.avatar} alt={comment.author} />
                      <AvatarFallback>
                        {(comment.author?.[0] || 'U').toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium">{comment.author}</span>
                        {hasTimestamp && (
                          <button
                            onClick={() => onSeek(comment.timestampSec ?? 0)}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-medium hover:bg-primary/20 transition-colors"
                          >
                            <Clock className="h-2.5 w-2.5" />
                            {formatTimestamp(comment.timestampSec ?? 0)}
                          </button>
                        )}
                        <span className="text-[10px] text-muted-foreground">
                          {new Date(comment.createdAt).toLocaleString(undefined, {
                            month: 'short',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </span>
                      </div>
                      <p className="text-sm mt-0.5 break-words">{comment.text}</p>
                    </div>
                  </div>
                  {isMine && !readOnly && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0">
                          <MoreHorizontal className="h-3 w-3" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-32">
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => onDeleteComment(comment.id)}
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Delete</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
