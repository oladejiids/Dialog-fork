import { useState, useEffect, useCallback } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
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
import EventCreationDialog from '@/components/calendar/event-creation-dialog'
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

export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState(new Date())
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null)
  const [showEventCreation, setShowEventCreation] = useState(false)
  const isMobile = useIsMobile()

  useEffect(() => {
    document.title = 'Calendar - Ascents Dialog'
  }, [])

  const fetchVideos = useCallback(async () => {
    try {
      const year = currentDate.getFullYear()
      const month = currentDate.getMonth()
      const firstDay = new Date(year, month, 1)
      const lastDay = new Date(year, month + 1, 0, 23, 59, 59, 999)

      const fromParam = firstDay.toISOString()
      const toParam = lastDay.toISOString()

      const url = apiUrl(
        `/videos?from=${encodeURIComponent(fromParam)}&to=${encodeURIComponent(toParam)}`
      )

      const response = await fetch(url, {
        credentials: 'include',
        cache: 'no-store',
      })

      if (!response.ok) {
        throw new Error('Failed to fetch videos')
      }

      const payload = await response.json()
      const data = coerceArrayResponse<VideoApiResponse>(payload)

      // Convert videos to calendar events
      const videoEvents: CalendarEvent[] = data.map((video) => ({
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

      setEvents(videoEvents)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load videos')
    } finally {
      setLoading(false)
    }
  }, [currentDate])

  useEffect(() => {
    setLoading(true)
    fetchVideos()
  }, [currentDate, fetchVideos])

  // Group events by date
  const eventsByDate: VideosByDate = events.reduce((acc, event) => {
    const date = new Date(event.startTime).toISOString().split('T')[0]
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

  const today = new Date().toISOString().split('T')[0]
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
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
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
    <div className="flex flex-1 flex-col gap-4 p-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-base font-medium">Calendar</div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowEventCreation(true)}
            className="gap-1"
          >
            <Plus className="size-4" />
            <span className="hidden sm:inline">New Event</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={goToToday}
            title="Go to today"
          >
            <CalendarDays className="size-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={prevMonth}>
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
          <Button variant="outline" size="sm" onClick={nextMonth} disabled={isCurrentMonth}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>

      {/* Calendar Grid - Desktop View */}
      <div className={`rounded-lg border bg-card ${isMobile ? 'hidden' : 'block'}`}>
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

              const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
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

      {/* Event Creation Dialog */}
      <EventCreationDialog
        open={showEventCreation}
        onOpenChange={setShowEventCreation}
        onEventCreated={() => {
          setShowEventCreation(false)
          fetchVideos()
        }}
      />

      {/* Event Detail Sheet */}
      <EventDetailSheet
        event={selectedEvent}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null)
        }}
      />
    </div>
  )
}
