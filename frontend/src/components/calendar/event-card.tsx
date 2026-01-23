import React from 'react'
import type { CalendarEvent } from '@/types/calendar-event'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { format } from 'date-fns'
import { Video, Calendar, CheckSquare } from 'lucide-react'
import { cn } from '@/lib/utils'

interface EventCardProps {
  event: CalendarEvent
  onSelect: (event: CalendarEvent) => void
  compact?: boolean
}

export default function EventCard({
  event,
  onSelect,
  compact = false,
}: EventCardProps) {
  const getEventIcon = () => {
    switch (event.type) {
      case 'video':
        return <Video className="h-3 w-3" />
      case 'meeting':
        return <Calendar className="h-3 w-3" />
      case 'task':
        return <CheckSquare className="h-3 w-3" />
      default:
        return <Calendar className="h-3 w-3" />
    }
  }

  const getEventColor = () => {
    switch (event.type) {
      case 'video':
        return 'bg-blue-500/20 hover:bg-blue-500/30 border-blue-500/30 text-blue-700 dark:text-blue-400'
      case 'meeting':
        return 'bg-purple-500/20 hover:bg-purple-500/30 border-purple-500/30 text-purple-700 dark:text-purple-400'
      case 'task':
        return 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/30 text-amber-700 dark:text-amber-400'
      default:
        return 'bg-gray-500/20 hover:bg-gray-500/30 border-gray-500/30'
    }
  }

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onSelect(event)
  }

  if (compact) {
    return (
      <button
        onClick={handleClick}
        className={cn(
          'w-full rounded border p-1.5 text-left text-xs transition-colors',
          getEventColor()
        )}
      >
        <div className="flex items-start gap-1.5">
          <div className="mt-0.5 flex-shrink-0">{getEventIcon()}</div>
          <div className="flex-1 min-w-0">
            <div className="font-medium line-clamp-1">{event.title}</div>
            {event.uploadedBy && (
              <div className="text-[10px] opacity-75 line-clamp-1 flex items-center justify-between gap-1">
                <span className="truncate">{event.uploadedBy}</span>
                {event.type === 'video' && event.startTime && (
                  <span className="flex-shrink-0 opacity-60">
                    {format(new Date(event.startTime), 'HH:mm')}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </button>
    )
  }

  // Full card view
  return (
    <button
      onClick={handleClick}
      className={cn(
        'w-full rounded-lg border p-3 text-left transition-colors',
        getEventColor()
      )}
    >
      <div className="space-y-2">
        {/* Title and type */}
        <div className="flex items-start gap-2">
          <div className="mt-0.5 flex-shrink-0">{getEventIcon()}</div>
          <div className="flex-1 min-w-0">
            <div className="font-medium line-clamp-2 text-sm">{event.title}</div>
            <div className="text-[10px] opacity-75 mt-1">
              {event.type === 'video' && 'Video Recording'}
              {event.type === 'meeting' && 'Meeting'}
              {event.type === 'task' && 'Task'}
              {event.type === 'all-day' && 'All Day Event'}
            </div>
          </div>
        </div>

        {/* Details based on type */}
        {event.type === 'video' && (
          <div className="space-y-1 text-xs">
            {event.uploadedBy && (
              <div className="flex items-center gap-1">
                <Avatar className="h-4 w-4">
                  <AvatarImage
                    src={event.uploadedByAvatar}
                    alt={event.uploadedBy}
                  />
                  <AvatarFallback className="text-[8px]">
                    {event.uploadedBy.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col min-w-0">
                  <span className="opacity-75 line-clamp-1">
                    {event.uploadedBy}
                  </span>
                  <span className="text-[9px] opacity-60">
                    {event.startTime && format(new Date(event.startTime), 'HH:mm')}
                    {event.endTime && ` - ${format(new Date(event.endTime), 'HH:mm')}`}
                  </span>
                </div>
              </div>
            )}
            {event.projectName && (
              <div className="opacity-75">{event.projectName}</div>
            )}
            <div className="flex gap-2 text-[9px]">
              {event.videoViews !== undefined && (
                <span>👁 {event.videoViews}</span>
              )}
              {event.videoComments !== undefined && (
                <span>💬 {event.videoComments}</span>
              )}
              {event.videoShares !== undefined && (
                <span>↗ {event.videoShares}</span>
              )}
            </div>
          </div>
        )}

        {event.type === 'meeting' && (
          <div className="space-y-1 text-xs">
            <div className="opacity-75">
              {event.startTime &&
                format(new Date(event.startTime), 'HH:mm')}
              {event.endTime &&
                ` - ${format(new Date(event.endTime), 'HH:mm')}`}
            </div>
            {event.organizerName && (
              <div className="opacity-75">📌 {event.organizerName}</div>
            )}
            {event.attendees && event.attendees.length > 0 && (
              <div className="flex items-center gap-1">
                <div className="flex -space-x-1">
                  {event.attendees.slice(0, 3).map((attendee) => (
                    <Avatar key={attendee.id} className="h-4 w-4 border">
                      <AvatarImage src={attendee.avatar} alt={attendee.name} />
                      <AvatarFallback className="text-[8px]">
                        {attendee.name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                  ))}
                </div>
                {event.attendees.length > 3 && (
                  <span className="text-[9px] opacity-75">
                    +{event.attendees.length - 3}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {event.type === 'task' && (
          <div className="space-y-1 text-xs">
            {event.taskState && (
              <Badge variant="outline" className="text-[10px]">
                {event.taskState}
              </Badge>
            )}
            {event.taskProgress !== undefined && (
              <div className="w-full bg-gray-300 rounded-full h-2">
                <div
                  className="bg-current h-full rounded-full"
                  style={{ width: `${event.taskProgress}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </button>
  )
}
