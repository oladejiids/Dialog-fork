/**
 * Unified calendar event type that aggregates videos, meetings, and tasks
 */

export type CalendarEventType = 'meeting' | 'task' | 'video' | 'all-day'

export type EventAttendee = {
  id: string
  email: string
  name: string
  avatar?: string
  rsvpStatus?: 'accepted' | 'declined' | 'tentative' | 'awaiting'
  role?: 'organizer' | 'attendee'
}

export type CalendarEvent = {
  id: string
  type: CalendarEventType
  title: string
  description?: string
  projectSlug?: string
  projectName?: string

  // Timing
  startTime: string // ISO 8601
  endTime?: string // ISO 8601
  allDay: boolean
  timezone?: string

  // Recurrence
  recurrenceRule?: string // iCal RRULE
  recurrenceExceptions?: string[] // ISO dates to skip
  recurrenceEndDate?: string // ISO date when recurrence ends

  // Meeting-specific
  callId?: string
  meetingCode?: string
  meetingLink?: string
  meetingType?: string
  location?: string
  attendees?: EventAttendee[]
  organizerName?: string

  // Task-specific
  taskId?: number
  taskNumber?: number
  taskState?: string
  taskProgress?: number

  // Video-specific
  videoId?: string
  videoThumbnailUrl?: string
  videoViews?: number
  videoComments?: number
  videoShares?: number
  videoDuration?: string
  uploadedBy?: string
  uploadedByAvatar?: string

  // Metadata
  createdBy?: string
  createdAt: string
  updatedAt?: string
  processing?: boolean
}

export type VideosByDate = Record<string, CalendarEvent[]>

export type CalendarEventFilter = {
  projectSlug?: string
  types?: CalendarEventType[]
  showCompleted?: boolean
}
