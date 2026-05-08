import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Clock, MoreHorizontal, Trash2, MessageCircle, ChevronDown, Reply, ListTodo } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { commentMarkdownComponents } from '@/lib/markdown-components'
import { RichTextWithPreviews } from '@/components/link-previews/rich-text-with-previews'
import type { Comment } from '@/hooks/use-video-detail'
import { TimeInsertPopover } from '@/components/time/time-insert-popover'
import { AttachmentPicker } from '@/components/attachments/attachment-picker'
import { AttachmentList } from '@/components/attachments/attachment-list'
import {
  listContextFiles,
  type FileAsset,
} from '@/lib/files-api'

interface TimestampedCommentsPanelProps {
  comments: Comment[]
  currentTime: number
  currentUserId: string | null
  onSeek: (time: number) => void
  onAddComment: (
    text: string,
    timestampSec?: number,
    parentCommentId?: string,
    attachmentFileIds?: string[],
  ) => Promise<boolean>
  onDeleteComment: (id: string) => void
  readOnly?: boolean
  hideHeader?: boolean
  className?: string
  highlightedCommentId?: string | null | undefined
  storageKey?: string
  videoContextId?: string
  projectSlug?: string
  mentionableUsers?: Array<{ id: string; name: string; email?: string; avatarUrl?: string }>
  onCreateTaskFromComment?: (comment: Comment, rootComment: Comment) => void
  onCreateTaskFromThread?: (rootComment: Comment) => void
}

const formatTimestamp = (seconds: number): string => {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

// Recursively render a comment and its replies
function CommentThread({
  comment,
  currentTime,
  currentUserId,
  activeCommentId,
  highlightedCommentId,
  onSeek,
  onDeleteComment,
  onReplyClick,
  commentRefs,
  readOnly,
  storagePrefix,
  forceOpenIds,
  attachmentsByCommentId,
  onCreateTaskFromComment,
  onCreateTaskFromThread,
  rootComment,
  depth,
}: {
  comment: Comment
  currentTime: number
  currentUserId: string | null
  activeCommentId: string | null
  highlightedCommentId: string | null | undefined
  onSeek: (time: number) => void
  onDeleteComment: (id: string) => void
  onReplyClick: (parentId: string) => void
  commentRefs: React.MutableRefObject<Map<string, HTMLDivElement>>
  readOnly: boolean
  storagePrefix: string
  forceOpenIds: Set<string>
  attachmentsByCommentId: Record<string, FileAsset[]>
  onCreateTaskFromComment?: (comment: Comment, rootComment: Comment) => void
  onCreateTaskFromThread?: (rootComment: Comment) => void
  rootComment: Comment
  depth: number
}) {
  const isActive = activeCommentId === comment.id
  const isHighlighted = highlightedCommentId === comment.id
  const isMine = comment.authorId === currentUserId
  const hasTimestamp = comment.timestampSec !== undefined
  const storageId = `${storagePrefix}:${comment.id}`
  const [showReplies, setShowReplies] = useState(() => {
    if (forceOpenIds?.has(comment.id)) return true
    if (typeof window === 'undefined') return true
    const saved = sessionStorage.getItem(storageId)
    return saved === null ? true : saved === '1'
  })

  const shouldForceOpen = forceOpenIds?.has(comment.id)

  useEffect(() => {
    if (shouldForceOpen && !showReplies) {
      setShowReplies(true)
      if (typeof window !== 'undefined') {
        sessionStorage.setItem(storageId, '1')
      }
    }
  }, [shouldForceOpen, showReplies, storageId])
  const replies = comment.replies ?? []

  return (
    <div key={comment.id} className="space-y-0">
      {/* Main comment */}
      <div
        ref={(el) => {
          if (el) {
            commentRefs.current.set(comment.id, el)
          } else {
            commentRefs.current.delete(comment.id)
          }
        }}
        className={cn(
          'p-3 transition-colors border-b',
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
                {!readOnly && onCreateTaskFromComment && (
                  <button
                    type="button"
                    onClick={() => onCreateTaskFromComment(comment, rootComment)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                    title="Create task from comment"
                  >
                    <ListTodo className="h-2.5 w-2.5" />
                    Task
                  </button>
                )}
                {!readOnly && depth === 0 && onCreateTaskFromThread && (
                  <button
                    type="button"
                    onClick={() => onCreateTaskFromThread(rootComment)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                    title="Create task from thread"
                  >
                    <ListTodo className="h-2.5 w-2.5" />
                    Thread
                  </button>
                )}
              </div>
              <RichTextWithPreviews
                className="mt-0.5"
                linkPreviews={comment.linkPreviews}
                previewClassName="mt-2 space-y-2"
                renderText={() => (
                  <div className="text-sm break-words prose prose-sm dark:prose-invert max-w-none">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={commentMarkdownComponents}
                    >
                      {comment.text}
                    </ReactMarkdown>
                  </div>
                )}
              />
              <div className="mt-2">
                <AttachmentList
                  items={attachmentsByCommentId[comment.id] ?? []}
                  compact
                  showEmptyState={false}
                />
              </div>
              {!readOnly && (
                <button
                  onClick={() => onReplyClick(comment.id)}
                  className="text-xs text-muted-foreground hover:text-foreground mt-1.5 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Reply className="h-3 w-3" />
                  Reply
                </button>
              )}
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

      {/* Replies */}
      {replies.length > 0 && (
        <div className="ml-4 border-l border-muted/50">
          <button
            type="button"
            onClick={() => {
              setShowReplies(prev => {
                const next = !prev
                if (typeof window !== 'undefined') {
                  sessionStorage.setItem(storageId, next ? '1' : '0')
                }
                return next
              })
            }}
            className="flex items-center gap-1 text-[11px] text-muted-foreground px-2 py-1 hover:text-foreground"
          >
            <ChevronDown
              className={cn(
                'h-3 w-3 transition-transform',
                showReplies ? 'rotate-0' : '-rotate-90'
              )}
            />
            {showReplies ? 'Hide replies' : 'Show replies'} ({replies.length})
          </button>

          {showReplies && replies.map(reply => (
            <CommentThread
              key={reply.id}
              comment={reply}
              currentTime={currentTime}
              currentUserId={currentUserId}
              activeCommentId={activeCommentId}
              highlightedCommentId={highlightedCommentId}
              onSeek={onSeek}
              onDeleteComment={onDeleteComment}
              onReplyClick={onReplyClick}
              commentRefs={commentRefs}
              readOnly={readOnly}
              storagePrefix={storagePrefix}
              forceOpenIds={forceOpenIds}
              attachmentsByCommentId={attachmentsByCommentId}
              onCreateTaskFromComment={onCreateTaskFromComment}
              onCreateTaskFromThread={onCreateTaskFromThread}
              rootComment={rootComment}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  )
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
  storageKey,
  videoContextId,
  projectSlug,
  mentionableUsers = [],
  onCreateTaskFromComment,
  onCreateTaskFromThread,
}: TimestampedCommentsPanelProps) {
  const [newComment, setNewComment] = useState('')
  const [addAtTimestamp, setAddAtTimestamp] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null)
  const [replyingToId, setReplyingToId] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const commentRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const [forceOpenIds, setForceOpenIds] = useState<Set<string>>(new Set())
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [mentionTriggerIndex, setMentionTriggerIndex] = useState<number | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [commentAttachments, setCommentAttachments] = useState<FileAsset[]>([])
  const [attachmentsByCommentId, setAttachmentsByCommentId] = useState<Record<string, FileAsset[]>>({})

  const storagePrefix = useMemo(() => {
    if (storageKey) return `commentsCollapse:${storageKey}`
    if (typeof window !== 'undefined') return `commentsCollapse:${window.location.pathname}`
    return 'commentsCollapse:default'
  }, [storageKey])

  // Flatten comments for quick lookup when showing reply context
  const allComments = useMemo(() => {
    const list: Comment[] = []
    const walk = (nodes: Comment[]) => {
      for (const node of nodes) {
        list.push(node)
        if (node.replies && node.replies.length > 0) {
          walk(node.replies)
        }
      }
    }
    walk(comments)
    return list
  }, [comments])

  const replyingToComment = useMemo(() => {
    if (!replyingToId) return null
    return allComments.find((c) => c.id === replyingToId) ?? null
  }, [allComments, replyingToId])

  useEffect(() => {
    let active = true
    const loadAttachmentMap = async () => {
      if (!videoContextId) {
        if (active) setAttachmentsByCommentId({})
        return
      }
      try {
        const items = await listContextFiles('video', videoContextId)
        if (!active) return
        const map: Record<string, FileAsset[]> = {}
        for (const item of items) {
          const commentId = item.caption?.trim()
          if (!commentId) continue
          if (!map[commentId]) map[commentId] = []
          map[commentId].push(item.file)
        }
        setAttachmentsByCommentId(map)
      } catch {
        if (active) setAttachmentsByCommentId({})
      }
    }
    void loadAttachmentMap()
    return () => {
      active = false
    }
  }, [videoContextId, comments])

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return []
    const q = mentionQuery.toLowerCase()
    const filtered = q
      ? mentionableUsers.filter(u => u.name.toLowerCase().includes(q) || (u.email?.toLowerCase().includes(q)))
      : mentionableUsers
    return filtered.slice(0, 8)
  }, [mentionQuery, mentionableUsers])

  useEffect(() => {
    if (mentionIndex >= mentionSuggestions.length) {
      setMentionIndex(0)
    }
  }, [mentionIndex, mentionSuggestions])

  // Expand ancestor threads when a comment is highlighted
  useEffect(() => {
    if (!highlightedCommentId) {
      setForceOpenIds(new Set())
      return
    }
    const ancestors = new Set<string>()
    let current = allComments.find((c) => c.id === highlightedCommentId) || null
    while (current && current.parentCommentId) {
      ancestors.add(current.parentCommentId)
      current = allComments.find((c) => c.id === current!.parentCommentId) || null
    }
    setForceOpenIds(ancestors)
  }, [highlightedCommentId, allComments])

  // Filter to only top-level comments and exclude system comments
  const topLevelComments = comments.filter(c => 
    !c.parentCommentId && c.commentType !== 'system'
  )

  // Sort comments: timestamped first (by timestamp), then general (by createdAt)
  const sortedComments = [...topLevelComments].sort((a, b) => {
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

  useEffect(() => {
    if (replyingToId && textareaRef.current) {
      textareaRef.current.focus()
    }
  }, [replyingToId])

  const insertMention = useCallback((user: { id: string; name: string }) => {
    if (mentionTriggerIndex === null) return
    const before = newComment.slice(0, mentionTriggerIndex)
    const queryLen = (mentionQuery ?? '').length
    const after = newComment.slice(mentionTriggerIndex + 1 + queryLen)
    const mentionText = `@${user.name} `
    const nextValue = `${before}${mentionText}${after}`
    setNewComment(nextValue)
    setMentionQuery(null)
    setMentionTriggerIndex(null)
    setMentionIndex(0)

    requestAnimationFrame(() => {
      if (textareaRef.current) {
        const caretPos = (before + mentionText).length
        textareaRef.current.focus()
        textareaRef.current.setSelectionRange(caretPos, caretPos)
      }
    })
  }, [mentionTriggerIndex, mentionQuery, newComment])

  const handleInsertTimeToken = useCallback((token: string) => {
    const insertion = `${token} `
    const textarea = textareaRef.current
    if (!textarea) {
      setNewComment((prev) => `${prev}${insertion}`)
      return
    }

    const start = textarea.selectionStart ?? newComment.length
    const end = textarea.selectionEnd ?? newComment.length
    const next = `${newComment.slice(0, start)}${insertion}${newComment.slice(end)}`
    setNewComment(next)

    requestAnimationFrame(() => {
      textarea.focus()
      const cursor = start + insertion.length
      textarea.setSelectionRange(cursor, cursor)
    })
  }, [newComment])

  const handleSubmit = useCallback(async () => {
    const text = newComment.trim()
    if (!text || isSubmitting) return

    setIsSubmitting(true)
    try {
      const timestamp = addAtTimestamp && !replyingToId ? currentTime : undefined
      const success = await onAddComment(
        text,
        timestamp,
        replyingToId ?? undefined,
        commentAttachments.map((file) => file.id),
      )
      if (success) {
        setNewComment('')
        setReplyingToId(null)
        setCommentAttachments([])
        setMentionQuery(null)
        setMentionTriggerIndex(null)
        setMentionIndex(0)
      }
    } finally {
      setIsSubmitting(false)
    }
  }, [newComment, isSubmitting, addAtTimestamp, currentTime, onAddComment, replyingToId, commentAttachments])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setMentionIndex(prev => (prev + 1) % mentionSuggestions.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setMentionIndex(prev => (prev - 1 + mentionSuggestions.length) % mentionSuggestions.length)
        return
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        const selected = mentionSuggestions[mentionIndex] ?? mentionSuggestions[0]
        if (selected) insertMention(selected)
        return
      }
      if (e.key === 'Escape') {
        setMentionQuery(null)
        setMentionTriggerIndex(null)
        setMentionIndex(0)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }, [handleSubmit, insertMention, mentionIndex, mentionQuery, mentionSuggestions])

  const timestampedCount = topLevelComments.filter(c => c.timestampSec !== undefined).length
  const totalCommentCount = comments.length

  return (
    <div className={cn('flex flex-col p-3', className)}>
      {/* Header */}
      {!hideHeader && (
        <div className="flex items-center justify-between mb-3 flex-shrink-0">
          <div className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4" />
            <span className="text-sm font-medium">Comments ({totalCommentCount})</span>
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
          {replyingToId && (
            <div className="mb-2 pb-2 border-b text-xs text-muted-foreground flex items-center justify-between">
              <span className="flex-1 min-w-0">
                <span className="text-foreground">Replying to:</span>{' '}
                {replyingToComment ? (
                  <span className="truncate inline-block align-middle max-w-[240px]" title={replyingToComment.text}>
                    {replyingToComment.author ? `${replyingToComment.author}: ` : ''}
                    {replyingToComment.text.length > 80
                      ? `${replyingToComment.text.slice(0, 80)}…`
                      : replyingToComment.text}
                  </span>
                ) : (
                  'a comment'
                )}
              </span>
              <button
                onClick={() => setReplyingToId(null)}
                className="text-xs hover:text-foreground"
              >
                ✕
              </button>
            </div>
          )}
          <div className="relative">
            <textarea
              ref={textareaRef}
              value={newComment}
              onChange={(e) => {
                const value = e.target.value
                const caret = e.target.selectionStart ?? value.length
                const pre = value.slice(0, caret)
                const match = pre.match(/@([\w.\-_]{0,32})$/)
                if (match) {
                  setMentionQuery(match[1])
                  setMentionTriggerIndex(caret - match[0].length)
                  setMentionIndex(0)
                } else {
                  setMentionQuery(null)
                  setMentionTriggerIndex(null)
                  setMentionIndex(0)
                }
                setNewComment(value)
              }}
              onKeyDown={handleKeyDown}
              placeholder={replyingToId ? "Write a reply..." : "Add a comment..."}
              className="min-h-32 w-full rounded-md border bg-background px-3 py-2.5 text-sm leading-relaxed resize-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
              disabled={isSubmitting}
            />

            {mentionQuery !== null && mentionSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 z-20 mt-1 rounded-md border bg-popover shadow-md max-h-60 overflow-y-auto">
                {mentionSuggestions.map((user, idx) => {
                  const isActive = idx === mentionIndex
                  return (
                  <button
                    key={user.id}
                    type="button"
                    className={cn(
                      "w-full flex items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted",
                      isActive && "bg-muted"
                    )}
                    onClick={() => insertMention(user)}
                  >
                    <Avatar className="h-6 w-6">
                      <AvatarImage src={user.avatarUrl} alt={user.name} />
                      <AvatarFallback>{(user.name?.[0] || 'U').toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{user.name}</div>
                      {user.email && <div className="text-xs text-muted-foreground truncate">{user.email}</div>}
                    </div>
                  </button>
                  )
                })}
              </div>
            )}
          </div>
          {videoContextId && (
            <AttachmentPicker
              value={commentAttachments}
              onChange={setCommentAttachments}
              projectSlug={projectSlug}
              disabled={isSubmitting}
            />
          )}
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {!replyingToId && (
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
              )}
              <TimeInsertPopover onInsert={handleInsertTimeToken} />
            </div>
            <div className="flex gap-2">
              {replyingToId && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setReplyingToId(null)}
                  className="h-7 px-3 text-xs"
                >
                  Cancel
                </Button>
              )}
              <Button
                size="sm"
                disabled={!newComment.trim() || isSubmitting}
                onClick={handleSubmit}
                className="h-7 px-3 text-xs"
              >
                {isSubmitting ? '...' : (replyingToId ? 'Reply' : 'Post')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Comments list */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto min-h-0 rounded-lg border"
      >
        {sortedComments.length === 0 ? (
          <div className="p-4 text-center text-sm text-muted-foreground">
            No comments yet.{!readOnly && ' Be the first to comment!'}
          </div>
        ) : (
          sortedComments.map(comment => (
            <CommentThread
              key={comment.id}
              comment={comment}
              currentTime={currentTime}
              currentUserId={currentUserId}
              activeCommentId={activeCommentId}
              highlightedCommentId={highlightedCommentId}
              onSeek={onSeek}
              onDeleteComment={onDeleteComment}
              onReplyClick={setReplyingToId}
              commentRefs={commentRefs}
              readOnly={readOnly}
              storagePrefix={storagePrefix}
              forceOpenIds={forceOpenIds}
              attachmentsByCommentId={attachmentsByCommentId}
              onCreateTaskFromComment={onCreateTaskFromComment}
              onCreateTaskFromThread={onCreateTaskFromThread}
              rootComment={comment}
              depth={0}
            />
          ))
        )}
      </div>
    </div>
  )
}

