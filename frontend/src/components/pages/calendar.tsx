import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight, CalendarDays, Plus } from 'lucide-react'
import { format } from 'date-fns'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu'
import { apiUrl, coerceArrayResponse } from '@/lib/api'
import { useIsMobile } from '@/hooks/use-mobile'
import type { CalendarEvent, VideosByDate } from '@/types/calendar-event'
import EventCreationSidebar from '@/components/calendar/event-creation-sidebar'
import EventDetailSheet from '@/components/calendar/event-detail-sheet'
import EventCard from '@/components/calendar/event-card'

type VideoApiResponse = {
  id: string
  title: string
  projectSlug: string
  projectName: string
  state: string
  createdAt: string
  thumbnailUrl: string
  views: number
  comments: number
  shares: number
  duration: string
  uploadedById?: string
  uploadedBy?: string
  uploadedByAvatar?: string
  processing?: boolean
}

type CallApiResponse = {
  id: string
  title: string
  description?: string
  projectSlug: string
  scheduledStartTime: string
  scheduledEndTime?: string
  timezone: string
  meetingCode: string
  createdAt: string
  createdBy: string
}

export default function CalendarPage() {
  const navigate = useNavigate()
  const [currentDate, setCurrentDate] = useState(new Date())
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null)
  const [eventToEdit, setEventToEdit] = useState<CalendarEvent | null>(null)
  const [isCreatingEvent, setIsCreatingEvent] = useState(false)
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week')
  const [showAllEvents, setShowAllEvents] = useState(false)
  const [currentTime, setCurrentTime] = useState(new Date())
  const isMobile = useIsMobile()
  const weekViewScrollRef = useRef<HTMLDivElement>(null)

  const beginEdit = (event: CalendarEvent) => {
    setSelectedEvent(null)
    setEventToEdit(event)
    setIsCreatingEvent(true)
  }

  useEffect(() => {
    document.title = 'Calendar - Ascents Dialog'
  }, [])

  // Update current time every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date())
    }, 60000) // Update every minute

    return () => clearInterval(timer)
  }, [])

  // Auto-scroll to current time when week view is shown
  useEffect(() => {
    if (viewMode === 'week' && weekViewScrollRef.current && !loading) {
      // Scroll to current time (offset by 1 hour above for context)
      const now = new Date()
      const hours = now.getHours()
      const minutes = now.getMinutes()
      const totalMinutes = hours * 60 + minutes
      const scrollPosition = Math.max(0, totalMinutes - 60) // Scroll 1 hour above current time
      
      setTimeout(() => {
        weekViewScrollRef.current?.scrollTo({
          top: scrollPosition,
          behavior: 'smooth'
        })
      }, 100)
    }
  }, [viewMode, loading])

  const fetchVideos = useCallback(async () => {
    try {
      const year = currentDate.getFullYear()
      const month = currentDate.getMonth()
      const firstDay = new Date(year, month, 1)
      const lastDay = new Date(year, month + 1, 0, 23, 59, 59, 999)

      const fromParam = firstDay.toISOString()
      const toParam = lastDay.toISOString()

      // Fetch videos and scheduled calls in parallel
      const [videosResponse, callsResponse] = await Promise.all([
        fetch(apiUrl(`/videos?from=${encodeURIComponent(fromParam)}&to=${encodeURIComponent(toParam)}`), {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch(apiUrl(`/calls/scheduled?from=${encodeURIComponent(fromParam)}&to=${encodeURIComponent(toParam)}`), {
          credentials: 'include',
          cache: 'no-store',
        })
      ])

      if (!videosResponse.ok) {
        throw new Error('Failed to fetch videos')
      }

      const videosPayload = await videosResponse.json()
      const videosData = coerceArrayResponse<VideoApiResponse>(videosPayload)

      // Convert videos to calendar events
      const videoEvents: CalendarEvent[] = videosData.map((video) => ({
        id: `video-${video.id}`,
        type: 'video',
        title: video.title,
        projectSlug: video.projectSlug,
        projectName: video.projectName,
        startTime: video.createdAt,
        allDay: true,
        createdAt: video.createdAt,
        videoId: video.id,
        videoThumbnailUrl: video.thumbnailUrl,
        videoViews: video.views,
        videoComments: video.comments,
        videoShares: video.shares,
        videoDuration: video.duration,
        uploadedBy: video.uploadedBy,
        uploadedByAvatar: video.uploadedByAvatar,
        processing: video.processing,
      }))

      // Convert scheduled calls to calendar events
      let callEvents: CalendarEvent[] = []
      if (callsResponse.ok) {
        const callsPayload = await callsResponse.json()
        const callsData = coerceArrayResponse<CallApiResponse>(callsPayload)
        
        callEvents = callsData
          .filter(call => call.scheduledStartTime) // Only include calls with scheduled times
          .map((call) => ({
            id: `call-${call.id}`,
            type: 'meeting' as const,
            title: call.title,
            description: call.description,
            projectSlug: call.projectSlug,
            startTime: call.scheduledStartTime,
            endTime: call.scheduledEndTime,
            allDay: false,
            timezone: call.timezone,
            callId: call.id,
            meetingCode: call.meetingCode,
            meetingLink: `/live-call/${call.meetingCode}`,
            createdAt: call.createdAt,
            createdBy: call.createdBy,
          }))
      }

      // Merge all events
      setEvents([...videoEvents, ...callEvents])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events')
    } finally {
      setLoading(false)
    }
  }, [currentDate])

  useEffect(() => {
    setLoading(true)
    fetchVideos()
  }, [currentDate, fetchVideos])

  useEffect(() => {
    const handler = () => {
      setLoading(true)
      fetchVideos()
    }
    window.addEventListener('calendar:events-changed', handler)
    return () => window.removeEventListener('calendar:events-changed', handler)
  }, [fetchVideos])

  const toDateKey = (d: Date) => d.toLocaleDateString('en-CA') // YYYY-MM-DD in local time

  // Group events by date
  const eventsByDate: VideosByDate = events.reduce((acc, event) => {
    const date = toDateKey(new Date(event.startTime))
    if (!acc[date]) {
      acc[date] = []
    }
    acc[date].push(event)
    return acc
  }, {} as VideosByDate)

  // Calendar calculations
  const year = currentDate.getFullYear()
  const month = currentDate.getMonth()
  const firstDayOfMonth = new Date(year, month, 1)
  const lastDayOfMonth = new Date(year, month + 1, 0)
  const daysInMonth = lastDayOfMonth.getDate()
  const startingDayOfWeek = firstDayOfMonth.getDay() // 0 = Sunday
  const monthName = currentDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  const prevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1))
  }

  const nextMonth = () => {
    const next = new Date(year, month + 1, 1)
    const now = new Date()
    // Don't allow going past current month
    if (next.getFullYear() > now.getFullYear() || 
        (next.getFullYear() === now.getFullYear() && next.getMonth() > now.getMonth())) {
      return
    }
    setCurrentDate(next)
  }

  const goToToday = () => {
    setCurrentDate(new Date())
  }

  const prevWeek = () => {
    const newDate = new Date(currentDate)
    newDate.setDate(newDate.getDate() - 7)
    setCurrentDate(newDate)
  }

  const nextWeek = () => {
    const newDate = new Date(currentDate)
    newDate.setDate(newDate.getDate() + 7)
    const now = new Date()
    if (newDate > now) {
      return
    }
    setCurrentDate(newDate)
  }

  const goToYearMonth = (selectedYear: number, selectedMonth: number) => {
    const selected = new Date(selectedYear, selectedMonth, 1)
    const now = new Date()
    // Don't allow selecting future months
    if (selected.getFullYear() > now.getFullYear() || 
        (selected.getFullYear() === now.getFullYear() && selected.getMonth() > now.getMonth())) {
      return
    }
    setCurrentDate(selected)
  }

  const today = toDateKey(new Date())
  const currentYear = new Date().getFullYear()
  const currentMonth = new Date().getMonth()

  // Generate year and month options for the picker
  // Only show years from 5 years ago up to current year
  const years = Array.from({ length: 6 }, (_, i) => currentYear - 5 + i).filter(y => y <= currentYear)
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]

  // Generate calendar grid
  const calendarDays: (number | null)[] = []
  
  // Add empty slots for days before the month starts
  for (let i = 0; i < startingDayOfWeek; i++) {
    calendarDays.push(null)
  }
  
  // Add all days of the month
  for (let day = 1; day <= daysInMonth; day++) {
    calendarDays.push(day)
  }

  // Generate weeks for mobile view
  const generateWeeks = () => {
    const weeks: Array<Array<{ day: number | null; date: string | null }>> = []
    let currentWeek: Array<{ day: number | null; date: string | null }> = []

    // Add empty slots for days before the month starts
    for (let i = 0; i < startingDayOfWeek; i++) {
      currentWeek.push({ day: null, date: null })
    }

    // Add all days of the month
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = toDateKey(new Date(year, month, day))
      currentWeek.push({ day, date: dateStr })

      // If we've completed a week (Sunday to Saturday), start a new week
      if (currentWeek.length === 7) {
        weeks.push(currentWeek)
        currentWeek = []
      }
    }

    // Add the last partial week if it exists
    if (currentWeek.length > 0) {
      // Fill remaining days with null
      while (currentWeek.length < 7) {
        currentWeek.push({ day: null, date: null })
      }
      weeks.push(currentWeek)
    }

    return weeks
  }

  const weeks = generateWeeks()

  // Generate current week for week view
  const getCurrentWeek = () => {
    const week: Array<{ day: number; date: string; month: number; year: number }> = []
    const startOfWeek = new Date(currentDate)
    startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay()) // Go to Sunday
    
    for (let i = 0; i < 7; i++) {
      const date = new Date(startOfWeek)
      date.setDate(startOfWeek.getDate() + i)
      week.push({
        day: date.getDate(),
        date: toDateKey(date),
        month: date.getMonth(),
        year: date.getFullYear()
      })
    }
    
    return week
  }

  const currentWeek = getCurrentWeek()

  // Precompute day-specific event buckets for the week view, handling multi-day and cross-midnight spans
  const weekDayEvents = currentWeek.map((dayData) => {
    const dayStart = new Date(dayData.date)
    dayStart.setHours(0, 0, 0, 0)
    const dayEnd = new Date(dayStart)
    dayEnd.setHours(24, 0, 0, 0)

    const overlappingEvents = events.filter((event) => {
      const start = new Date(event.startTime)
      const end = event.endTime ? new Date(event.endTime) : new Date(start.getTime() + 60 * 60 * 1000)
      return end > dayStart && start < dayEnd
    })

    const allDayEvents = overlappingEvents.filter((event) => {
      if (event.allDay) return true
      const start = new Date(event.startTime)
      const end = event.endTime ? new Date(event.endTime) : new Date(start.getTime() + 60 * 60 * 1000)
      return start.toDateString() !== end.toDateString()
    })

    const timedEvents = overlappingEvents
      .filter((event) => !allDayEvents.includes(event))
      .map((event) => {
        const start = new Date(event.startTime)
        const end = event.endTime ? new Date(event.endTime) : new Date(start.getTime() + 60 * 60 * 1000)

        const startMinutes = Math.max(0, (start.getTime() - dayStart.getTime()) / 60000)
        const endMinutes = Math.min(24 * 60, (end.getTime() - dayStart.getTime()) / 60000)
        const durationMinutes = Math.max(endMinutes - startMinutes, 30) // minimum 30 minutes for visibility

        return {
          event,
          startMinutes,
          durationMinutes,
        }
      })

    return {
      dayData,
      allDayEvents,
      timedEvents,
    }
  })

  if (error) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-destructive">Error: {error}</div>
      </div>
    )
  }

  // Check if we're at the current month to disable next button
  const isCurrentMonth = year === currentYear && month === currentMonth

  return (
    <div className="flex flex-1 min-h-0">
      <div
        className="flex flex-1 gap-4 p-4 overflow-hidden min-h-0"
        style={{ height: 'calc(100vh - 80px)', maxHeight: 'calc(100vh - 80px)' }}
      >
        {/* Main Calendar Area */}
        <div className="flex-1 flex flex-col gap-4 overflow-hidden min-h-0">
          {/* Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-base font-medium">Calendar</div>
            <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEventToEdit(null)
              setIsCreatingEvent(true)
            }}
            className="gap-1"
          >
            <Plus className="size-4" />
            <span className="hidden sm:inline">New Event</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1">
                {viewMode === 'week' ? 'Week' : 'Month'}
                <ChevronRight className="size-3 rotate-90" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => setViewMode('week')}>
                Week View
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setViewMode('month')}>
                Month View
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="outline"
            size="sm"
            onClick={goToToday}
            title="Go to today"
          >
            <CalendarDays className="size-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={viewMode === 'week' ? prevWeek : prevMonth}>
            <ChevronLeft className="size-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="min-w-[140px] sm:min-w-[180px] text-sm font-medium">
                {monthName}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-[320px]">
              <DropdownMenuLabel>Select Year & Month</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <div className="grid grid-cols-2 gap-2 p-2">
                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1 px-2">Year</div>
                  <div className="space-y-1 max-h-[200px] overflow-y-auto">
                    {years.map((y) => (
                      <DropdownMenuItem
                        key={y}
                        onClick={() => goToYearMonth(y, month)}
                        className={year === y ? 'bg-accent' : ''}
                      >
                        {y}
                      </DropdownMenuItem>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1 px-2">Month</div>
                  <div className="space-y-1 max-h-[200px] overflow-y-auto">
                    {months.map((m, idx) => {
                      // Disable future months
                      const isFuture = year === currentYear && idx > currentMonth
                      return (
                        <DropdownMenuItem
                          key={m}
                          onClick={() => goToYearMonth(year, idx)}
                          disabled={isFuture}
                          className={`${month === idx ? 'bg-accent' : ''} ${isFuture ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          {m}
                        </DropdownMenuItem>
                      )
                    })}
                  </div>
                </div>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="outline"
            size="sm"
            onClick={viewMode === 'week' ? nextWeek : nextMonth}
            disabled={viewMode === 'month' && isCurrentMonth}
          >
            <ChevronRight className="size-4" />
          </Button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col gap-4 overflow-hidden">
      
      {/* Week View - Desktop */}
      {viewMode === 'week' && !isMobile && (
        <div className="rounded-lg border bg-card overflow-hidden flex flex-col min-h-0 h-full">
          {/* Day headers */}
          <div className="grid grid-cols-[80px_repeat(7,1fr)] border-b bg-muted/50">
            <div className="p-3"></div>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, idx) => {
              const dayData = currentWeek[idx]
              const isToday = dayData.date === today
              return (
                <div key={day} className="p-3 text-center border-l">
                  <div className="text-xs font-medium text-muted-foreground mb-1">{day}</div>
                  <div className={`text-2xl font-semibold ${isToday ? 'text-primary' : ''}`}>
                    {dayData.day}
                  </div>
                </div>
              )
            })}
          </div>

          {/* All-Day / Multi-Day Events Row - Sticky */}
          <div className="grid grid-cols-[80px_repeat(7,1fr)] border-b bg-muted/20 sticky top-0 z-10">
            <div className="p-2 text-xs text-muted-foreground text-right pr-3 border-r">
              All Day
            </div>
            {weekDayEvents.map(({ dayData, allDayEvents }) => {
              const isToday = dayData.date === today

              return (
                <div
                  key={dayData.date}
                  className={`border-l p-1 min-h-[60px] ${isToday ? 'bg-primary/5' : ''}`}
                >
                  {allDayEvents.length > 0 && (
                    <div className="space-y-1">
                      {allDayEvents.map((event) => (
                        <EventCard
                          key={`${event.id}-allday-${dayData.date}`}
                          event={event}
                          onSelect={setSelectedEvent}
                          compact
                        />
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Time slots and events */}
          <div ref={weekViewScrollRef} className="overflow-y-auto flex-1 relative">
            {loading ? (
              <div className="p-8">
                <Skeleton className="h-[600px] w-full" />
              </div>
            ) : (
              <div className="relative">
                {/* Hour rows (structure and grid lines) */}
                {Array.from({ length: 24 }).map((_, hour) => {
                  const timeLabel = String(hour).padStart(2, '0') + ':00'
                  
                  return (
                    <div key={hour} className="grid grid-cols-[80px_repeat(7,1fr)] border-b min-h-[60px]">
                      {/* Time label */}
                      <div className="p-2 text-xs text-muted-foreground text-right pr-3 border-r">
                        {timeLabel}
                      </div>
                      
                      {/* Empty day cells for grid alignment and highlighting */}
                      {weekDayEvents.map(({ dayData }) => {
                        const isToday = dayData.date === today
                        return (
                          <div
                            key={dayData.date}
                            className={`border-l ${isToday ? 'bg-primary/5' : ''}`}
                          />
                        )
                      })}
                    </div>
                  )
                })}

                {/* Absolutely positioned events to span start offset and duration */}
                <div className="absolute inset-0 top-0 left-[80px] right-0 pointer-events-none">
                  <div className="grid grid-cols-7 h-full">
                    {weekDayEvents.map(({ dayData, timedEvents }) => (
                      <div key={dayData.date} className="relative">
                        {timedEvents.map(({ event, startMinutes, durationMinutes }) => (
                          <div
                            key={`${event.id}-time-${dayData.date}`}
                            className="absolute left-1 right-1 pointer-events-auto"
                            style={{
                              top: `${startMinutes}px`,
                              height: `${durationMinutes}px`,
                              zIndex: 20, // keep events above the current time line
                            }}
                          >
                            <div className="h-full">
                              <EventCard
                                event={event}
                                onSelect={setSelectedEvent}
                                compact
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Current Time Indicator Line */}
                {(() => {
                  const now = currentTime
                  const hours = now.getHours()
                  const minutes = now.getMinutes()
                  const totalMinutes = hours * 60 + minutes
                  const topPosition = totalMinutes // 1px per minute (60px per hour)
                  const timeString = String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0')

                  return (
                    <div
                      className="absolute left-0 right-0 pointer-events-none z-0"
                      style={{ top: `${topPosition}px` }}
                    >
                      {/* Time badge on the left */}
                      <div className="absolute left-[8px] -translate-y-1/2 bg-red-500 text-white text-[10px] px-1.5 py-0.5 rounded-md font-medium shadow-sm">
                        {timeString}
                      </div>
                      
                      {/* Horizontal line */}
                      <div className="absolute left-[80px] right-0 h-[2px] bg-red-500 shadow-sm" />
                    </div>
                  )
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Calendar Grid - Desktop Month View */}
      <div className={`rounded-lg border bg-card ${isMobile ? 'hidden' : viewMode === 'month' ? 'block' : 'hidden'} min-h-0 h-full overflow-y-auto`}>
        {/* Day headers */}
        <div className="grid grid-cols-7 border-b bg-muted/50">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
            <div key={day} className="p-2 text-center text-xs font-medium text-muted-foreground">
              {day}
            </div>
          ))}
        </div>

        {/* Calendar days */}
        <div className="grid grid-cols-7">
          {loading ? (
            // Skeleton loader - show 35 cells (5 weeks)
            Array.from({ length: 35 }).map((_, index) => (
              <div
                key={`skeleton-${index}`}
                className={`h-[140px] border-b border-r p-2 flex flex-col ${
                  index % 7 === 6 ? 'border-r-0' : ''
                }`}
              >
                <div className="mb-2 flex items-start justify-between flex-shrink-0">
                  <Skeleton className="h-5 w-6" />
                </div>
                <div className="space-y-1 flex-1">
                  <Skeleton className="h-12 w-full rounded" />
                  <Skeleton className="h-12 w-full rounded" />
                </div>
              </div>
            ))
          ) : (
            calendarDays.map((day, index) => {
              if (day === null) {
                return (
                  <div
                    key={`empty-${index}`}
                    className="h-[140px] border-b border-r p-2"
                  />
                )
              }

              const dateStr = toDateKey(new Date(year, month, day))
              const dayEvents = eventsByDate[dateStr] || []
              const isToday = dateStr === today

              return (
                <div
                  key={dateStr}
                  className={`h-[140px] border-b border-r p-2 flex flex-col cursor-pointer hover:bg-accent/50 transition-colors ${
                    index % 7 === 6 ? 'border-r-0' : ''
                  } ${isToday ? 'bg-primary/5' : ''}`}
                >
                  <div className="mb-2 flex items-start justify-between flex-shrink-0">
                    <div
                      className={`text-sm font-medium ${isToday ? 'text-primary' : ''}`}
                    >
                      {day}
                    </div>
                    {dayEvents.length > 0 && (
                      <div className="text-[10px] text-muted-foreground/60 bg-muted/30 px-1.5 py-0.5 rounded">
                        {dayEvents.length}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1 overflow-y-auto flex-1 pr-1">
                    {dayEvents.slice(0, 2).map((event) => (
                      <EventCard
                        key={event.id}
                        event={event}
                        onSelect={setSelectedEvent}
                        compact
                      />
                    ))}
                    {dayEvents.length > 2 && (
                      <div className="text-[10px] text-muted-foreground px-1">
                        +{dayEvents.length - 2} more
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Calendar Grid - Mobile Weekly View */}
      <div className={`space-y-4 ${isMobile ? 'block' : 'hidden'}`}>
        {loading
          ? Array.from({ length: 5 }).map((_, weekIndex) => (
              <div
                key={`skeleton-week-${weekIndex}`}
                className="rounded-lg border bg-card overflow-hidden"
              >
                <div className="bg-muted/50 px-4 py-2 border-b">
                  <Skeleton className="h-5 w-32" />
                </div>
                <div className="p-2 space-y-2">
                  {Array.from({ length: 7 }).map((_, dayIndex) => (
                    <div
                      key={`skeleton-day-${dayIndex}`}
                      className="p-3 border rounded-lg"
                    >
                      <Skeleton className="h-4 w-20 mb-2" />
                      <Skeleton className="h-16 w-full" />
                    </div>
                  ))}
                </div>
              </div>
            ))
          : weeks.map((week, weekIndex) => {
              const hasAnyDay = week.some((d) => d.day !== null)
              if (!hasAnyDay) return null

              const firstValidDay = week.find((d) => d.day !== null)
              const lastValidDay = [...week]
                .reverse()
                .find((d) => d.day !== null)

              const weekLabel =
                firstValidDay && lastValidDay
                  ? firstValidDay.day === lastValidDay.day
                    ? `Week of ${monthName.split(' ')[0]} ${firstValidDay.day}`
                    : `${monthName.split(' ')[0]} ${firstValidDay.day} - ${lastValidDay.day}`
                  : `Week ${weekIndex + 1}`

              return (
                <div
                  key={`week-${weekIndex}`}
                  className="rounded-lg border bg-card overflow-hidden"
                >
                  {/* Week header */}
                  <div className="bg-muted/50 px-4 py-2 border-b">
                    <div className="text-sm font-medium">{weekLabel}</div>
                  </div>

                  {/* Days in the week */}
                  <div className="divide-y">
                    {week.map((dayObj, dayIndex) => {
                      const { day, date: dateStr } = dayObj

                      if (day === null || !dateStr) {
                        return null
                      }

                      const dayEvents = eventsByDate[dateStr] || []
                      const isToday = dateStr === today
                      const dayName = [
                        'Sunday',
                        'Monday',
                        'Tuesday',
                        'Wednesday',
                        'Thursday',
                        'Friday',
                        'Saturday',
                      ][dayIndex]

                      return (
                        <div
                          key={dateStr}
                          className={`p-3 ${isToday ? 'bg-primary/5' : ''}`}
                        >
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex flex-col">
                              <div
                                className={`text-sm font-medium ${isToday ? 'text-primary' : ''}`}
                              >
                                {dayName}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {day}
                              </div>
                            </div>
                            {dayEvents.length > 0 && (
                              <Badge variant="secondary" className="text-[10px]">
                                {dayEvents.length} event
                                {dayEvents.length !== 1 ? 's' : ''}
                              </Badge>
                            )}
                          </div>

                          {dayEvents.length > 0 ? (
                            <div className="space-y-2">
                              {dayEvents.map((event) => (
                                <EventCard
                                  key={event.id}
                                  event={event}
                                  onSelect={setSelectedEvent}
                                />
                              ))}
                            </div>
                          ) : (
                            <div className="text-xs text-muted-foreground py-2">
                              No events recorded
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
      </div>

      {/* Your Events - Mobile Only (shown under calendar) */}
      {isMobile && (
        <div className="rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-sm">Your Events</h3>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0"
              onClick={() => setShowAllEvents(!showAllEvents)}
              title={showAllEvents ? 'Show less' : 'Show all'}
            >
              {showAllEvents ? (
                <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              ) : (
                <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                </svg>
              )}
            </Button>
          </div>

          <div className="space-y-2 max-h-[400px] overflow-y-auto">
            {events
              .filter(e => new Date(e.startTime) >= new Date())
              .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
              .slice(0, showAllEvents ? undefined : 5)
              .map((event) => (
                <button
                  key={event.id}
                  onClick={() => setSelectedEvent(event)}
                  className="w-full text-left p-3 rounded-lg border hover:bg-accent transition-colors"
                >
                  <div className="flex items-start gap-2">
                    <div className="w-1 h-full bg-primary rounded-full flex-shrink-0 mt-1" />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm line-clamp-1">{event.title}</div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {format(new Date(event.startTime), 'MMM d, HH:mm')}
                        {event.endTime && ` - ${format(new Date(event.endTime), 'HH:mm')}`}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            
            {events.filter(e => new Date(e.startTime) >= new Date()).length === 0 && (
              <div className="text-center text-sm text-muted-foreground py-4">
                No upcoming events
              </div>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            className="w-full mt-3 gap-2"
            onClick={() => navigate('/calls')}
          >
            <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
            Join existing event
          </Button>
        </div>
      )}
      </div>
      </div>

      {/* Sidebar - Mini Calendar and Events - Desktop Only */}
      <div className="w-96 flex-shrink-0 space-y-4 hidden xl:block overflow-y-auto max-h-full">
        {isCreatingEvent ? (
          /* Event Creation Sidebar */
          <div className="flex-1 rounded-lg border bg-card overflow-hidden h-full">
            <EventCreationSidebar
              eventToEdit={eventToEdit}
              mode={eventToEdit ? 'edit' : 'create'}
              onEventCreated={() => {
                setIsCreatingEvent(false)
                setEventToEdit(null)
                fetchVideos()
              }}
              onEventUpdated={() => {
                setIsCreatingEvent(false)
                setEventToEdit(null)
                fetchVideos()
              }}
              onCancel={() => {
                setIsCreatingEvent(false)
                setEventToEdit(null)
              }}
            />
          </div>
        ) : (
          /* Normal Sidebar with Mini Calendar and Your Events */
          <>
        {/* Mini Calendar */}
        <div className="rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between mb-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const newDate = new Date(currentDate)
                newDate.setMonth(newDate.getMonth() - 1)
                setCurrentDate(newDate)
              }}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div className="font-semibold text-sm">
              {currentDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const newDate = new Date(currentDate)
                newDate.setMonth(newDate.getMonth() + 1)
                const now = new Date()
                if (newDate <= now) {
                  setCurrentDate(newDate)
                }
              }}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          {/* Mini calendar grid */}
          <div className="space-y-1">
            {/* Day headers */}
            <div className="grid grid-cols-7 gap-1 mb-2">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
                <div key={day} className="text-center text-xs text-muted-foreground font-medium">
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar days */}
            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((day, index) => {
                if (day === null) {
                  return <div key={`empty-${index}`} className="aspect-square" />
                }

                const dateStr = toDateKey(new Date(year, month, day))
                const dayEvents = eventsByDate[dateStr] || []
                const isToday = dateStr === today
                
                // Check if this day is in the current week
                const currentDateObj = new Date(dateStr)
                const todayObj = new Date(today)
                const startOfWeek = new Date(todayObj)
                startOfWeek.setDate(todayObj.getDate() - todayObj.getDay())
                const endOfWeek = new Date(startOfWeek)
                endOfWeek.setDate(startOfWeek.getDate() + 6)
                const isInCurrentWeek = currentDateObj >= startOfWeek && currentDateObj <= endOfWeek

                return (
                  <button
                    key={dateStr}
                    onClick={() => {
                      const newDate = new Date(year, month, day)
                      setCurrentDate(newDate)
                    }}
                    className={`aspect-square rounded-md text-sm flex items-center justify-center transition-colors relative ${
                      isToday 
                        ? 'bg-primary text-primary-foreground hover:bg-primary/90 font-semibold' 
                        : isInCurrentWeek
                        ? 'bg-accent/50 hover:bg-accent font-medium'
                        : 'hover:bg-accent/30'
                    }`}
                  >
                    {day}
                    {dayEvents.length > 0 && (
                      <div className="absolute bottom-1 left-1/2 -translate-x-1/2 flex gap-0.5">
                        {dayEvents.slice(0, 3).map((event, i) => {
                          const dotColor = 
                            event.type === 'video' ? 'bg-blue-500' :
                            event.type === 'meeting' ? 'bg-purple-500' :
                            event.type === 'task' ? 'bg-amber-500' :
                            'bg-gray-500'
                          
                          return (
                            <div key={i} className={`w-1 h-1 rounded-full ${dotColor}`} />
                          )
                        })}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Your Events */}
        <div className="rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-sm">Your Events</h3>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0"
              onClick={() => setShowAllEvents(!showAllEvents)}
              title={showAllEvents ? 'Show less' : 'Show all'}
            >
              {showAllEvents ? (
                <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              ) : (
                <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                </svg>
              )}
            </Button>
          </div>

          <div className="space-y-2 max-h-[400px] overflow-y-auto">
            {/* Show next 5 events or all events based on toggle */}
            {events
              .filter(e => new Date(e.startTime) >= new Date())
              .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
              .slice(0, showAllEvents ? undefined : 5)
              .map((event) => (
                <button
                  key={event.id}
                  onClick={() => setSelectedEvent(event)}
                  className="w-full text-left p-3 rounded-lg border hover:bg-accent transition-colors"
                >
                  <div className="flex items-start gap-2">
                    <div className="w-1 h-full bg-primary rounded-full flex-shrink-0 mt-1" />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm line-clamp-1">{event.title}</div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {format(new Date(event.startTime), 'MMM d, HH:mm')}
                        {event.endTime && ` - ${format(new Date(event.endTime), 'HH:mm')}`}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            
            {events.filter(e => new Date(e.startTime) >= new Date()).length === 0 && (
              <div className="text-center text-sm text-muted-foreground py-4">
                No upcoming events
              </div>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            className="w-full mt-3 gap-2"
            onClick={() => navigate('/calls')}
          >
            <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
            Join existing event
          </Button>
        </div>
          </>
        )}
      </div>

      {/* Event Creation Modal - Only render on mobile to avoid double UI on desktop */}
      {isMobile && (
        <Dialog
          open={isCreatingEvent}
          onOpenChange={(open) => {
            setIsCreatingEvent(open)
            if (!open) setEventToEdit(null)
          }}
        >
          <DialogContent className="max-w-2xl h-[90vh] p-0 flex flex-col [&>button]:hidden">
            <EventCreationSidebar
              eventToEdit={eventToEdit}
              mode={eventToEdit ? 'edit' : 'create'}
              onEventCreated={() => {
                setIsCreatingEvent(false)
                setEventToEdit(null)
                fetchVideos()
              }}
              onEventUpdated={() => {
                setIsCreatingEvent(false)
                setEventToEdit(null)
                fetchVideos()
              }}
              onCancel={() => {
                setIsCreatingEvent(false)
                setEventToEdit(null)
              }}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Event Detail Sheet */}
      <EventDetailSheet
        event={selectedEvent}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null)
        }}
        onEdit={beginEdit}
      />
    </div>
    </div>
  )
}
