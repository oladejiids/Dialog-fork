import { useRef, useCallback, useState } from 'react'
import { cn } from '@/lib/utils'
import { MessageCircle } from 'lucide-react'
import type { Comment } from '@/hooks/use-video-detail'

interface VideoTimelineProps {
  currentTime: number
  duration: number
  comments: Comment[]
  onSeek: (time: number) => void
  onCommentClick?: (commentId: string) => void
  onAddCommentAtTime?: (time: number) => void
  className?: string
}

const formatTime = (seconds: number): string => {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function VideoTimeline({
  currentTime,
  duration,
  comments,
  onSeek,
  onCommentClick,
  onAddCommentAtTime,
  className,
}: VideoTimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [hoveredComment, setHoveredComment] = useState<Comment | null>(null)
  const [hoverPosition, setHoverPosition] = useState<{ x: number; time: number } | null>(null)

  const timestampedComments = comments.filter(c => c.timestampSec !== undefined)

  const handleTrackClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!trackRef.current || duration <= 0) return

    const rect = trackRef.current.getBoundingClientRect()
    const x = e.clientX - rect.left
    const percentage = x / rect.width
    const time = percentage * duration

    // If holding Shift, add comment at this time
    if (e.shiftKey && onAddCommentAtTime) {
      onAddCommentAtTime(time)
    } else {
      onSeek(time)
    }
  }, [duration, onSeek, onAddCommentAtTime])

  const handleTrackHover = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!trackRef.current || duration <= 0) return

    const rect = trackRef.current.getBoundingClientRect()
    const x = e.clientX - rect.left
    const percentage = x / rect.width
    const time = percentage * duration

    setHoverPosition({ x, time })
  }, [duration])

  const handleTrackLeave = useCallback(() => {
    setHoverPosition(null)
  }, [])

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0

  return (
    <div className={cn('relative select-none', className)}>
      {/* Time display */}
      <div className="flex justify-between text-xs text-muted-foreground mb-1">
        <span>{formatTime(currentTime)}</span>
        <span>{formatTime(duration)}</span>
      </div>

      {/* Timeline track */}
      <div
        ref={trackRef}
        className="relative h-2 bg-muted rounded-full cursor-pointer group"
        onClick={handleTrackClick}
        onMouseMove={handleTrackHover}
        onMouseLeave={handleTrackLeave}
      >
        {/* Progress fill */}
        <div
          className="absolute top-0 left-0 h-full bg-primary rounded-full transition-all"
          style={{ width: `${progress}%` }}
        />

        {/* Hover time indicator */}
        {hoverPosition && (
          <div
            className="absolute -top-8 transform -translate-x-1/2 bg-popover text-popover-foreground px-2 py-1 rounded text-xs shadow-md pointer-events-none"
            style={{ left: hoverPosition.x }}
          >
            {formatTime(hoverPosition.time)}
            {onAddCommentAtTime && (
              <div className="text-[10px] text-muted-foreground">Shift+click to comment</div>
            )}
          </div>
        )}

        {/* Comment markers */}
        {timestampedComments.map(comment => {
          const position = ((comment.timestampSec ?? 0) / duration) * 100
          return (
            <div
              key={comment.id}
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-10"
              style={{ left: `${position}%` }}
              onMouseEnter={() => setHoveredComment(comment)}
              onMouseLeave={() => setHoveredComment(null)}
              onClick={(e) => {
                e.stopPropagation()
                onCommentClick?.(comment.id)
                onSeek(comment.timestampSec ?? 0)
              }}
            >
              <div className="w-3 h-3 rounded-full bg-blue-500 border-2 border-background cursor-pointer hover:scale-125 transition-transform flex items-center justify-center">
                <MessageCircle className="w-2 h-2 text-white" />
              </div>
            </div>
          )
        })}

        {/* Hovered comment tooltip */}
        {hoveredComment && (
          <div
            className="absolute -top-16 transform -translate-x-1/2 bg-popover text-popover-foreground px-3 py-2 rounded-lg text-xs shadow-lg pointer-events-none max-w-48 z-20"
            style={{ left: `${((hoveredComment.timestampSec ?? 0) / duration) * 100}%` }}
          >
            <div className="font-medium">{hoveredComment.author}</div>
            <div className="text-muted-foreground line-clamp-2">{hoveredComment.text}</div>
          </div>
        )}

        {/* Playhead */}
        <div
          className="absolute top-1/2 -translate-y-1/2 w-3 h-3 bg-primary rounded-full shadow-md -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity"
          style={{ left: `${progress}%` }}
        />
      </div>

      {/* Comment count indicator */}
      {timestampedComments.length > 0 && (
        <div className="flex items-center gap-1 mt-1 text-xs text-muted-foreground">
          <MessageCircle className="w-3 h-3" />
          <span>{timestampedComments.length} comment{timestampedComments.length !== 1 ? 's' : ''} on timeline</span>
        </div>
      )}
    </div>
  )
}
