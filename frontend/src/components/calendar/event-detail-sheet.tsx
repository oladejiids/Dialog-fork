import { useState } from 'react'
import { useDialog } from '@/context/DialogContext'
import type { CalendarEvent } from '@/types/calendar-event'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { format } from 'date-fns'
import { Video, Calendar, CheckSquare, Eye, MessageSquare, Share2, Copy, Trash2, Pencil } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'

interface EventDetailSheetProps {
  event: CalendarEvent | null
  onOpenChange: (open: boolean) => void
  onEdit?: (event: CalendarEvent) => void
  onDelete?: (event: CalendarEvent) => void
}

export default function EventDetailSheet({
  event,
  onOpenChange,
  onEdit,
  onDelete,
}: EventDetailSheetProps) {
  const { confirm, alert } = useDialog()
  const { profile } = useAuth()
  const [isDeleting, setIsDeleting] = useState(false)
  if (!event) return null

  const formatTzOffsetLabel = (tz: string) => {
    const now = new Date()
    const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }))
    const tgt = new Date(now.toLocaleString('en-US', { timeZone: tz }))
    const minutes = Math.round((tgt.getTime() - utc.getTime()) / 60000)
    const sign = minutes >= 0 ? '+' : '-'
    const abs = Math.abs(minutes)
    const hh = String(Math.floor(abs / 60))
    const mm = String(abs % 60).padStart(2, '0')
    return `GMT${sign}${hh}:${mm}`
  }

  const meetingUrl = event.meetingLink
    ? event.meetingLink.startsWith('http')
      ? event.meetingLink
      : `${window.location.origin}${event.meetingLink.startsWith('/') ? '' : '/'}${event.meetingLink}`
    : ''

  const attendees = event.attendees ?? []
  const hostAttendee =
    attendees.find((attendee) => attendee.role === 'organizer') ||
    attendees.find((attendee) => attendee.id === event.createdBy) ||
    attendees[0]

  const hostFallback = event.organizerName
    ? {
        id: 'organizer-fallback',
        name: event.organizerName,
        email: '',
        avatar: undefined,
        role: 'organizer' as const,
      }
    : undefined

  const host = hostAttendee || hostFallback
  const attendeeList = host ? attendees.filter((a) => a.id !== host.id) : attendees

  // Allow editing past meetings (useful for debugging and rescheduling)
  const hasMeetingEnded = false

  const isMeetingCreator =
    event.type === 'meeting' && event.createdBy && profile?.id && event.createdBy === profile.id

  const handleCopy = async () => {
    if (!meetingUrl) return
    try {
      await navigator.clipboard.writeText(meetingUrl)
    } catch (err) {
      console.error('Failed to copy meeting link', err)
    }
  }

  const handleDelete = async () => {
    if (!event.callId && !event.meetingCode) return
    const ok = await confirm({
      title: 'Delete Meeting',
      message: 'Delete this meeting? This cannot be undone.',
      variant: 'destructive',
    })
    if (!ok) return
    setIsDeleting(true)
    try {
      const response = await fetch(`/api/v1/calls/${event.callId ?? event.meetingCode}`, {
        method: 'DELETE',
        credentials: 'include',
      })

      if (!response.ok) {
        const msg = await response.text()
        throw new Error(msg || 'Failed to delete meeting')
      }

      if (onDelete) {
        onDelete(event)
      }

      window.dispatchEvent(new CustomEvent('calendar:events-changed'))
      onOpenChange(false)
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete meeting')
    } finally {
      setIsDeleting(false)
    }
  }

  const getEventIcon = () => {
    switch (event.type) {
      case 'video':
        return <Video className="h-5 w-5" />
      case 'meeting':
        return <Calendar className="h-5 w-5" />
      case 'task':
        return <CheckSquare className="h-5 w-5" />
      default:
        return <Calendar className="h-5 w-5" />
    }
  }

  const getEventColor = () => {
    switch (event.type) {
      case 'video':
        return 'bg-blue-500/20 text-blue-700 dark:text-blue-400'
      case 'meeting':
        return 'bg-purple-500/20 text-purple-700 dark:text-purple-400'
      case 'task':
        return 'bg-amber-500/20 text-amber-700 dark:text-amber-400'
      default:
        return 'bg-gray-500/20'
    }
  }

  return (
    <Sheet open={!!event} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:w-96 overflow-y-auto px-6">
        <SheetHeader className="space-y-3">
          <div className="space-y-2">
            <SheetTitle className="flex items-center gap-2">
              <div className={`p-2 rounded-lg ${getEventColor()}`}>
                {getEventIcon()}
              </div>
              <span className="line-clamp-2">{event.title}</span>
            </SheetTitle>
            <SheetDescription className="text-xs">
              {event.type === 'video' && 'Video Recording'}
              {event.type === 'meeting' && 'Meeting Event'}
              {event.type === 'task' && 'Task'}
              {event.type === 'all-day' && 'All Day Event'}
            </SheetDescription>
          </div>
        </SheetHeader>

        <div className="space-y-6 mt-6">
          {/* Video Details */}
          {event.type === 'video' && event.videoId && (
            <>
              {/* Thumbnail */}
              {event.videoThumbnailUrl && (
                <Link
                  to={`/projects/${event.projectSlug}/${event.videoId}`}
                  className="block relative group"
                >
                  <img
                    src={event.videoThumbnailUrl}
                    alt={event.title}
                    className="w-full h-40 object-cover rounded-lg group-hover:opacity-90 transition-opacity"
                  />
                  {event.videoDuration && (
                    <div className="absolute bottom-2 right-2 bg-black/80 text-white text-xs px-2 py-1 rounded">
                      {event.videoDuration}
                    </div>
                  )}
                </Link>
              )}

              {/* Uploader Info */}
              {event.uploadedBy && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Uploaded By</div>
                  <div className="flex items-center gap-3">
                    <Avatar>
                      <AvatarImage
                        src={event.uploadedByAvatar}
                        alt={event.uploadedBy}
                      />
                      <AvatarFallback>
                        {event.uploadedBy.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1">
                      <div className="font-medium text-sm">
                        {event.uploadedBy}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {format(new Date(event.startTime), 'MMM dd, yyyy HH:mm')}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Stats */}
              <div className="space-y-2">
                <div className="text-sm font-medium">Statistics</div>
                <div className="grid grid-cols-3 gap-4">
                  {event.videoViews !== undefined && (
                    <div className="text-center p-3 rounded-lg border">
                      <div className="flex items-center justify-center gap-1 text-lg font-semibold mb-1">
                        <Eye className="h-4 w-4" />
                        {event.videoViews.toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">Views</div>
                    </div>
                  )}
                  {event.videoComments !== undefined && (
                    <div className="text-center p-3 rounded-lg border">
                      <div className="flex items-center justify-center gap-1 text-lg font-semibold mb-1">
                        <MessageSquare className="h-4 w-4" />
                        {event.videoComments.toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Comments
                      </div>
                    </div>
                  )}
                  {event.videoShares !== undefined && (
                    <div className="text-center p-3 rounded-lg border">
                      <div className="flex items-center justify-center gap-1 text-lg font-semibold mb-1">
                        <Share2 className="h-4 w-4" />
                        {event.videoShares.toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground">Shares</div>
                    </div>
                  )}
                </div>
              </div>

              {/* Project Info */}
              {event.projectName && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Project</div>
                  {event.projectSlug ? (
                    <Link
                      to={`/projects/${event.projectSlug}`}
                      className="block p-3 rounded-lg border bg-card hover:bg-accent transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <span className="text-sm font-semibold text-primary">
                            {event.projectName.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm line-clamp-1">
                            {event.projectName}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            View project details
                          </div>
                        </div>
                      </div>
                    </Link>
                  ) : (
                    <div className="p-3 rounded-lg border bg-card">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded bg-muted flex items-center justify-center flex-shrink-0">
                          <span className="text-sm font-semibold text-muted-foreground">
                            {event.projectName.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div className="font-medium text-sm">
                          {event.projectName}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Action Button */}
              <div className="pt-4">
                <Link
                  to={`/projects/${event.projectSlug}/${event.videoId}`}
                  className="w-full"
                >
                  <Button className="w-full">View Video</Button>
                </Link>
              </div>
            </>
          )}

          {/* Meeting Details */}
          {event.type === 'meeting' && (
            <>
              {/* Time */}
              <div className="space-y-2">
                <div className="text-sm font-medium">Time</div>
                <div className="text-sm text-muted-foreground space-y-1">
                  <div>
                    {format(new Date(event.startTime), 'EEEE, MMMM dd, yyyy')}
                  </div>
                  <div>
                    {format(new Date(event.startTime), 'HH:mm')}
                    {event.endTime && ` - ${format(new Date(event.endTime), 'HH:mm')}`}
                  </div>
                  <div className="text-xs text-muted-foreground/80">
                    {event.timezone ? `${event.timezone} (${formatTzOffsetLabel(event.timezone)})` : 'Timezone not set'}
                  </div>
                </div>
              </div>

              {/* Recurrence */}
              <div className="space-y-2">
                <div className="text-sm font-medium">Recurrence</div>
                {event.recurrenceRule ? (
                  <div className="space-y-2 text-sm text-muted-foreground">
                    <div className="font-mono text-xs bg-muted/60 rounded p-2 break-all">
                      {event.recurrenceRule}
                    </div>
                    {event.recurrenceExceptions && event.recurrenceExceptions.length > 0 && (
                      <div className="mt-1 text-xs text-muted-foreground space-y-1">
                        <div className="font-semibold">Exceptions</div>
                        <ul className="list-disc list-inside space-y-0.5">
                          {event.recurrenceExceptions.map((ex) => (
                            <li key={ex}>{ex}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {event.recurrenceEndDate && (
                      <div className="text-xs text-muted-foreground">
                        Recurs until {format(new Date(event.recurrenceEndDate), 'MMM dd, yyyy')}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-sm text-muted-foreground">Does not repeat</div>
                )}
              </div>

              {/* Details */}
              {(event.description || event.projectName || event.projectSlug) && (
                <div className="space-y-3">
                  <div className="text-sm font-medium">Details</div>
                  {event.description && (
                    <div className="text-sm text-muted-foreground whitespace-pre-wrap break-words bg-muted/60 rounded-md p-3">
                      {event.description}
                    </div>
                  )}
                  {event.projectName && (
                    <div className="text-sm">
                      <div className="text-xs uppercase tracking-wide text-muted-foreground">Project</div>
                      {event.projectSlug ? (
                        <Link
                          to={`/projects/${event.projectSlug}`}
                          className="text-sm font-medium text-blue-600 hover:underline"
                        >
                          {event.projectName}
                        </Link>
                      ) : (
                        <div className="text-sm font-medium text-muted-foreground">{event.projectName}</div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Host */}
              {host && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Host</div>
                  <div className="flex items-center gap-3 p-2 rounded-lg border">
                    <Avatar className="h-8 w-8">
                      <AvatarImage src={host.avatar} alt={host.name} />
                      <AvatarFallback>
                        {host.name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium line-clamp-1">{host.name}</div>
                      <div className="text-xs text-muted-foreground line-clamp-1">{host.email || '—'}</div>
                    </div>
                    <Badge variant="secondary" className="text-[11px]">Organizer</Badge>
                  </div>
                </div>
              )}

              {/* Location */}
              <div className="space-y-2">
                <div className="text-sm font-medium">Location</div>
                <div className="text-sm text-muted-foreground break-words">
                  {event.location || 'Not set'}
                </div>
              </div>

              {/* Meeting Type */}
              <div className="space-y-2">
                <div className="text-sm font-medium">Meeting Type</div>
                <div className="text-sm text-muted-foreground capitalize">{event.meetingType || 'general'}</div>
              </div>

              {/* Attendees */}
              <div className="space-y-2">
                <div className="text-sm font-medium">
                  Attendees ({attendeeList.length})
                </div>
                {attendeeList.length === 0 ? (
                  <div className="text-sm text-muted-foreground">No invitees</div>
                ) : (
                  <div className="space-y-2">
                    {attendeeList.map((attendee) => (
                      <div
                        key={attendee.id}
                        className="flex items-center justify-between gap-3 p-2 rounded-lg border"
                      >
                        <div className="flex items-center gap-2 flex-1">
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={attendee.avatar} alt={attendee.name} />
                            <AvatarFallback>
                              {attendee.name.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium line-clamp-1">
                              {attendee.name}
                            </div>
                            <div className="text-xs text-muted-foreground line-clamp-1">
                              {attendee.email || '—'}
                            </div>
                            {attendee.role && (
                              <div className="text-[11px] text-muted-foreground line-clamp-1 capitalize">
                                {attendee.role}
                              </div>
                            )}
                          </div>
                        </div>
                        {attendee.rsvpStatus && (
                          <Badge variant="outline" className="text-xs">
                            {attendee.rsvpStatus}
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Meeting Link */}
              {meetingUrl && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Meeting Link</div>
                  <div className="flex items-center gap-2">
                    <a
                      href={meetingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-blue-600 hover:underline break-all flex-1"
                    >
                      {meetingUrl}
                    </a>
                    <Button variant="outline" size="sm" className="shrink-0" onClick={handleCopy}>
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}

              {/* Metadata */}
              {(event.createdAt || event.updatedAt) && (
                <div className="grid grid-cols-2 gap-3 text-sm text-muted-foreground">
                  {event.createdAt && (
                    <div>
                      <div className="text-xs uppercase tracking-wide">Created</div>
                      <div>{format(new Date(event.createdAt), 'MMM dd, yyyy HH:mm')}</div>
                    </div>
                  )}
                  {event.updatedAt && (
                    <div>
                      <div className="text-xs uppercase tracking-wide">Updated</div>
                      <div>{format(new Date(event.updatedAt), 'MMM dd, yyyy HH:mm')}</div>
                    </div>
                  )}
                </div>
              )}

              {/* Action Button */}
              {meetingUrl && (
                <div className="pt-4">
                  {hasMeetingEnded ? (
                    <Button className="w-full" variant="secondary" disabled>
                      Meeting ended
                    </Button>
                  ) : (
                    <a href={meetingUrl} target="_blank" rel="noopener noreferrer">
                      <Button className="w-full">Join Meeting</Button>
                    </a>
                  )}
                </div>
              )}

              {isMeetingCreator && (
                <div className="flex gap-2 pt-2 pb-6">
                  <Button
                    variant="outline"
                    className="flex-1 gap-2"
                    disabled={hasMeetingEnded}
                    onClick={() => {
                      onOpenChange(false)
                      onEdit?.(event)
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                    Edit
                  </Button>
                  <Button
                    variant="destructive"
                    className="flex-1 gap-2"
                    onClick={handleDelete}
                    disabled={isDeleting}
                  >
                    <Trash2 className="h-4 w-4" />
                    {isDeleting ? 'Deleting...' : 'Delete'}
                  </Button>
                </div>
              )}
            </>
          )}

          {/* Task Details */}
          {event.type === 'task' && (
            <>
              {/* Due Date */}
              <div className="space-y-2">
                <div className="text-sm font-medium">Due Date</div>
                <div className="text-sm text-muted-foreground">
                  {format(new Date(event.startTime), 'EEEE, MMMM dd, yyyy')}
                </div>
              </div>

              {/* State */}
              {event.taskState && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Status</div>
                  <Badge>{event.taskState}</Badge>
                </div>
              )}

              {/* Progress */}
              {event.taskProgress !== undefined && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Progress</span>
                    <span className="text-sm text-muted-foreground">
                      {event.taskProgress}%
                    </span>
                  </div>
                  <div className="w-full bg-gray-300 rounded-full h-2">
                    <div
                      className="bg-blue-600 h-full rounded-full"
                      style={{ width: `${event.taskProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Task Number */}
              {event.taskNumber && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Task ID</div>
                  <div className="text-sm font-mono text-muted-foreground">
                    #{event.taskNumber}
                  </div>
                </div>
              )}

              {/* Action Button */}
              {event.projectSlug && event.taskNumber && (
                <div className="pt-4">
                  <Link
                    to={`/projects/${event.projectSlug}/tasks/${event.taskNumber}`}
                    className="w-full"
                  >
                    <Button className="w-full">View Task</Button>
                  </Link>
                </div>
              )}
            </>
          )}

          {/* All Day Event */}
          {event.type === 'all-day' && (
            <>
              <div className="space-y-2">
                <div className="text-sm font-medium">Date</div>
                <div className="text-sm text-muted-foreground">
                  {format(new Date(event.startTime), 'EEEE, MMMM dd, yyyy')}
                </div>
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
