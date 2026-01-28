import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight, CalendarDays, Plus } from 'lucide-react'
import { format } from 'date-fns'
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
import type { CalendarEvent, EventAttendee, VideosByDate } from '@/types/calendar-event'
import EventCreationSidebar from '@/components/calendar/event-creation-sidebar'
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
  location?: string
  meetingType?: string
  recurrenceRule?: string
  recurrenceEndDate?: string
  recurrenceExceptions?: string[]
  attendees?: EventAttendee[]
  organizerName?: string
}

const getBrowserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

const getTzOffsetMinutes = (tz: string) => {
  const now = new Date()
  const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }))
  const tgt = new Date(now.toLocaleString('en-US', { timeZone: tz }))
  return Math.round((tgt.getTime() - utc.getTime()) / 60000)
}

const isEventOngoing = (event: CalendarEvent, reference: Date) => {
  if (event.type !== 'meeting') return false
  const start = new Date(event.startTime)
  if (reference < start) return false
  if (event.endTime) {
    return reference <= new Date(event.endTime)
  }
  return true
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
  const [mobileWeekIndex, setMobileWeekIndex] = useState(0) // For mobile week navigation
  const referenceNow = currentTime
  const upcomingAndOngoingEvents = events
    .filter((event) => {
      const start = new Date(event.startTime)
      return start >= referenceNow || isEventOngoing(event, referenceNow)
    })
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
  const browserTimeZone = useRef<string>(getBrowserTimeZone()).current
  const [selectedTimeZone, setSelectedTimeZone] = useState<string>(() => {
    // Try to load saved calendar timezone from localStorage
    try {
      const saved = localStorage.getItem('calendar:timezone')
      if (saved) {
        return saved
      }
    } catch (e) {
      console.error('Failed to load calendar timezone from localStorage:', e)
    }
    return browserTimeZone
  })
  const [timezoneSearch, setTimezoneSearch] = useState('')
  const isMobile = useIsMobile()
  const weekViewScrollRef = useRef<HTMLDivElement>(null)

  // Detect if screen is XL (1280px+) to determine sidebar visibility
  const [isXL, setIsXL] = useState(false)
  useEffect(() => {
    const checkXL = () => {
      setIsXL(window.innerWidth >= 1280)
    }
    checkXL()
    window.addEventListener('resize', checkXL)
    return () => window.removeEventListener('resize', checkXL)
  }, [])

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

  // Save calendar timezone to localStorage when it changes
  useEffect(() => {
    try {
      localStorage.setItem('calendar:timezone', selectedTimeZone)
    } catch (e) {
      console.error('Failed to save calendar timezone to localStorage:', e)
    }
  }, [selectedTimeZone])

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
      const videoEvents: CalendarEvent[] = videosData.map((video) => {
        const start = new Date(video.createdAt)
        
        // Parse duration (expected format "HH:MM:SS" or "MM:SS")
        let durationMs = 30 * 60 * 1000 // Default 30 mins
        if (video.duration) {
          const parts = video.duration.split(':').map(Number)
          let seconds = 0
          if (parts.length === 3) {
            seconds = parts[0] * 3600 + parts[1] * 60 + parts[2]
          } else if (parts.length === 2) {
            seconds = parts[0] * 60 + parts[1]
          }
          if (seconds > 0) {
            durationMs = Math.max(seconds * 1000, 30 * 60 * 1000) // At least 30 mins
          }
        }
        
        const end = new Date(start.getTime() + durationMs)

        return {
          id: `video-${video.id}`,
          type: 'video',
          title: video.title,
          projectSlug: video.projectSlug,
          projectName: video.projectName,
          startTime: video.createdAt,
          endTime: end.toISOString(),
          allDay: false,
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
        }
      })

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
            location: call.location,
            meetingType: call.meetingType,
            recurrenceRule: call.recurrenceRule,
            recurrenceEndDate: call.recurrenceEndDate,
            recurrenceExceptions: call.recurrenceExceptions,
            attendees: call.attendees,
            organizerName: call.organizerName,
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
  const toDateKeyTZ = (d: Date, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d)
  const getMinutesInTZ = (d: Date, tz: string) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit' }).formatToParts(d)
    const h = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10)
    const m = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10)
    return h * 60 + m
  }
  const compareDateKeys = (a: string, b: string) => a.localeCompare(b)
  const formatTzOffsetLabel = (tz: string) => {
    const minutes = getTzOffsetMinutes(tz)
    const sign = minutes >= 0 ? '+' : '-'
    const abs = Math.abs(minutes)
    const hh = String(Math.floor(abs / 60))
    const mm = String(abs % 60).padStart(2, '0')
    return `GMT${sign}${hh}:${mm}`
  }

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
    setMobileWeekIndex(0)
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
    setCurrentDate(new Date(selectedYear, selectedMonth, 1))
  }

  const today = toDateKey(new Date())
  const currentYear = new Date().getFullYear()
  const currentMonth = new Date().getMonth()

  // Generate year and month options for the picker
  // Show years from 5 years ago up to 2 years in the future
  const years = Array.from({ length: 8 }, (_, i) => currentYear - 5 + i)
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

  // Generate current week for week view (desktop)
  const getCurrentWeek = () => {
    const week: Array<{ day: number; date: string; month: number; year: number; label: string }> = []
    const startOfWeek = new Date(currentDate)
    startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay()) // Go to Sunday
    
    for (let i = 0; i < 7; i++) {
      const date = new Date(startOfWeek)
      date.setDate(startOfWeek.getDate() + i)
      const dateKeyTZ = toDateKeyTZ(date, selectedTimeZone)
      const weekdayLabel = new Intl.DateTimeFormat('en-US', { timeZone: selectedTimeZone, weekday: 'short' }).format(date)
      const dayNum = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: selectedTimeZone, day: 'numeric' }).format(date), 10)
      week.push({
        day: dayNum,
        date: dateKeyTZ,
        month: date.getMonth(),
        year: date.getFullYear(),
        label: `${weekdayLabel} ${dayNum}`
      })
    }
    
    return week
  }

  // Generate week for mobile view based on current date and week offset
  const getMobileWeek = () => {
    const week: Array<{ day: number; date: string; month: number; year: number; dayName: string }> = []
    const referenceDate = currentDate // Use currentDate instead of always using today
    const startOfWeek = new Date(referenceDate)
    startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay() + (mobileWeekIndex * 7)) // Go to Sunday of target week
    
    for (let i = 0; i < 7; i++) {
      const date = new Date(startOfWeek)
      date.setDate(startOfWeek.getDate() + i)
      const dateKeyTZ = toDateKeyTZ(date, selectedTimeZone)
      const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]
      const dayNum = date.getDate()
      week.push({
        day: dayNum,
        date: dateKeyTZ,
        month: date.getMonth(),
        year: date.getFullYear(),
        dayName
      })
    }
    
    return week
  }

  const currentWeek = getCurrentWeek()

  // Build timezone list putting current selection at the top, de-duplicated
  const fallbackTimeZones = [
    'UTC',
    'America/Los_Angeles',
    'America/New_York',
    'Europe/London',
    'Europe/Berlin',
    'Asia/Tokyo',
    'Asia/Kolkata',
    'Australia/Sydney',
  ]
  const intlWithSupportedValues = Intl as typeof Intl & {
    supportedValuesOf?: (key: string) => string[]
  }
  const supportedTimeZones: string[] = intlWithSupportedValues.supportedValuesOf
    ? intlWithSupportedValues.supportedValuesOf('timeZone')
    : fallbackTimeZones
  const timeZoneOptions: string[] = Array.from(
    new Set([browserTimeZone, selectedTimeZone, ...supportedTimeZones])
  )

  const timeZoneEntries = timeZoneOptions.map((tz) => {
    const offsetMinutes = getTzOffsetMinutes(tz)
    return {
      tz,
      offsetMinutes,
      offsetLabel: formatTzOffsetLabel(tz),
    }
  })

  const searchTerm = timezoneSearch.trim().toLowerCase()
  const filteredTimeZones = searchTerm
    ? timeZoneEntries.filter(({ tz, offsetLabel }) =>
        tz.toLowerCase().includes(searchTerm) || offsetLabel.toLowerCase().includes(searchTerm)
      )
    : timeZoneEntries

  const groupedTimeZones = filteredTimeZones.reduce((acc, entry) => {
    if (!acc[entry.offsetMinutes]) acc[entry.offsetMinutes] = []
    acc[entry.offsetMinutes].push(entry)
    return acc
  }, {} as Record<number, typeof timeZoneEntries[number][]>)

  const sortedOffsets = Object.keys(groupedTimeZones)
    .map(Number)
    .sort((a, b) => a - b)

  sortedOffsets.forEach((offset) => {
    groupedTimeZones[offset].sort((a, b) => a.tz.localeCompare(b.tz))
  })

  // Precompute day-specific event buckets for the week view, handling multi-day and cross-midnight spans
  const weekDayEvents = currentWeek.map((dayData) => {
    const overlappingEvents = events.filter((event) => {
      const start = new Date(event.startTime)
      const end = event.endTime ? new Date(event.endTime) : new Date(start.getTime() + 60 * 60 * 1000)
      const startKey = toDateKeyTZ(start, selectedTimeZone)
      const endKey = toDateKeyTZ(end, selectedTimeZone)
      return compareDateKeys(endKey, dayData.date) >= 0 && compareDateKeys(startKey, dayData.date) <= 0
    })

    const allDayEvents = overlappingEvents.filter((event) => {
      // Only show explicitly marked all-day events in the all-day row
      // Timed events spanning multiple days should appear in the time grid
      return event.allDay === true
    })

    const timedBucket = overlappingEvents
      .filter((event) => !allDayEvents.includes(event))
      .map((event) => {
        const start = new Date(event.startTime)
        const end = event.endTime ? new Date(event.endTime) : new Date(start.getTime() + 60 * 60 * 1000)
        const startKey = toDateKeyTZ(start, selectedTimeZone)
        const endKey = toDateKeyTZ(end, selectedTimeZone)

        let startMinutes = getMinutesInTZ(start, selectedTimeZone)
        let endMinutes = getMinutesInTZ(end, selectedTimeZone)

        if (compareDateKeys(startKey, dayData.date) < 0) startMinutes = 0
        if (compareDateKeys(endKey, dayData.date) > 0) endMinutes = 24 * 60

        return {
          event,
          startMinutes,
          endMinutes,
          durationMinutes: Math.max(endMinutes - startMinutes, 30),
        }
      })
      .sort((a, b) => a.startMinutes - b.startMinutes || (b.endMinutes - b.startMinutes) - (a.endMinutes - a.startMinutes))

    // Simple packing algorithm: assign columns to overlapping events
    type TimedItem = typeof timedBucket[number]
    const timedEvents: (TimedItem & { columnIndex: number; clusterIndex: number })[] = []
    const clusters: TimedItem[][] = []
    
    timedBucket.forEach((item) => {
      // Find a cluster this item overlaps with
      let clusterIndex = clusters.findIndex(cluster => 
        cluster.some(cItem => item.startMinutes < cItem.endMinutes && item.endMinutes > cItem.startMinutes)
      )
      
      if (clusterIndex === -1) {
        clusterIndex = clusters.length
        clusters.push([item])
      } else {
        clusters[clusterIndex].push(item)
      }
      
      // Assign column within the cluster
      const clusterEvents = timedEvents.filter(e => e.clusterIndex === clusterIndex)
      let columnIndex = 0
      while (true) {
        const hasOverlap = clusterEvents.some(e => 
          e.columnIndex === columnIndex && 
          item.startMinutes < e.endMinutes && 
          item.endMinutes > e.startMinutes
        )
        if (!hasOverlap) break
        columnIndex++
      }
      
      timedEvents.push({ ...item, columnIndex, clusterIndex })
    })

    // Calculate width and left based on total columns in EACH cluster
    const clusterMaxColumns = clusters.map((_, idx) => {
      const eventsInCluster = timedEvents.filter(e => e.clusterIndex === idx)
      return Math.max(...eventsInCluster.map(e => e.columnIndex), 0) + 1
    })

    const timedEventsWithLayout = timedEvents.map((item) => {
      const maxCols = clusterMaxColumns[item.clusterIndex]
      return {
        ...item,
        width: `${100 / maxCols}%`,
        left: `${(item.columnIndex / maxCols) * 100}%`,
      }
    })

    return {
      dayData,
      allDayEvents,
      timedEvents: timedEventsWithLayout,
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
      {/* Desktop Layout - Constrained with fixed height */}
      <div
        className={`flex flex-1 gap-4 p-4 min-h-0 ${isMobile ? 'hidden' : 'overflow-hidden'}`}
        style={!isMobile ? { height: 'calc(100vh - 80px)', maxHeight: 'calc(100vh - 80px)' } : {}}
      >
        {/* Main Calendar Area */}
        <div className="flex-1 flex flex-col gap-4 overflow-hidden min-h-0">
          {/* Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-base font-medium">Calendar</div>
            <div className="flex items-center gap-2 flex-wrap">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1 hidden sm:flex">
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
                    {months.map((m, idx) => (
                      <DropdownMenuItem
                        key={m}
                        onClick={() => goToYearMonth(year, idx)}
                        className={month === idx ? 'bg-accent' : ''}
                      >
                        {m}
                      </DropdownMenuItem>
                    ))}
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
          {/* Day headers with timezone selector (Figma-inspired) */}
          <div className="grid grid-cols-[80px_repeat(7,1fr)] border-b bg-muted/50 items-center">
            {/* Timezone selector in the left corner */}
              <div className="px-2 h-9 flex items-center gap-1 border-r">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="px-1 h-7 max-w-[220px] justify-start"
                  >
                    <Plus className="size-4 text-muted-foreground" />
                    <span className="ml-1 text-xs text-muted-foreground truncate max-w-[170px]">
                      {formatTzOffsetLabel(selectedTimeZone)}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[320px] max-h-[400px] overflow-y-auto"
                >
                  <DropdownMenuLabel>Select Timezone</DropdownMenuLabel>
                  <div className="px-2 pb-2">
                    <input
                      className="w-full h-8 rounded-md border bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      placeholder="Search timezones"
                      value={timezoneSearch}
                      onChange={(e) => setTimezoneSearch(e.target.value)}
                    />
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setSelectedTimeZone(browserTimeZone)}
                    className={`truncate ${selectedTimeZone === browserTimeZone ? 'bg-accent' : ''}`}
                  >
                    <div className="flex flex-col text-xs leading-tight truncate">
                      <span className="truncate font-medium">Browser timezone</span>
                      <span className="truncate text-muted-foreground">
                        {browserTimeZone} ({formatTzOffsetLabel(browserTimeZone)})
                      </span>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {sortedOffsets.map((offset) => {
                    const items = groupedTimeZones[offset]?.filter((entry) => entry.tz !== browserTimeZone) || []
                    if (items.length === 0) return null
                    const offsetLabel = items[0]?.offsetLabel || formatTzOffsetLabel(selectedTimeZone)
                    return (
                      <div key={offset} className="space-y-1">
                        <div className="sticky top-0 z-10 bg-popover/95 backdrop-blur px-2 pt-1 text-[11px] font-semibold text-muted-foreground">
                          {offsetLabel}
                        </div>
                        {items.map(({ tz, offsetLabel: label }) => (
                          <DropdownMenuItem
                            key={tz}
                            onClick={() => setSelectedTimeZone(tz)}
                            className={`truncate ${tz === selectedTimeZone ? 'bg-accent' : ''}`}
                          >
                            <div className="flex flex-col text-xs leading-tight truncate">
                              <span className="truncate font-medium">{tz}</span>
                              <span className="text-[11px] text-muted-foreground">{label}</span>
                            </div>
                          </DropdownMenuItem>
                        ))}
                      </div>
                    )
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* Day labels */}
            {currentWeek.map((dayData) => {
              const isTodayTZ = dayData.date === toDateKeyTZ(new Date(), selectedTimeZone)
              return (
                <div key={dayData.date} className="px-2 h-9 flex items-center justify-center border-l">
                  <div className={`text-sm ${isTodayTZ ? 'text-red-500' : 'text-muted-foreground'} flex items-center gap-1`}>
                    {isTodayTZ && <span className="inline-block w-2 h-2 rounded-full bg-red-500" />}
                    <span>{dayData.label}</span>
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
              const isToday = dayData.date === toDateKeyTZ(new Date(), selectedTimeZone)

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
                        const isToday = dayData.date === toDateKeyTZ(new Date(), selectedTimeZone)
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
                        {timedEvents.map(({ event, startMinutes, durationMinutes, left, width }) => (
                          <div
                            key={`${event.id}-time-${dayData.date}`}
                            className="absolute pointer-events-auto z-20"
                            style={{
                              top: `${startMinutes}px`,
                              height: `${durationMinutes}px`,
                              left: left,
                              width: `calc(${width} - 2px)`, // slight padding to prevent cards from touching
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
                  const totalMinutes = getMinutesInTZ(now, selectedTimeZone)
                  const topPosition = totalMinutes // 1px per minute (60px per hour)
                  const timeString = new Intl.DateTimeFormat('en-US', { timeZone: selectedTimeZone, hour12: false, hour: '2-digit', minute: '2-digit' }).format(now)

                  return (
                    <div
                      className="absolute left-0 right-0 pointer-events-none z-1"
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
        </div> {/* End calendar days grid (line 886) */}
      </div> {/* End month view (line 875) */}
      </div> {/* End views container (line 664) */}
      </div> {/* End Main Calendar Area (line 563) */}
      </div> {/* End Desktop Layout container (line 558) */}

      {/* Mobile Layout - Scrollable, not constrained */}
      <div className={`${isMobile ? 'flex flex-col gap-4 p-4 w-full' : 'hidden'} overflow-y-auto`}>
        {/* Mobile Header */}
        <div className="flex items-center justify-between">
          <div className="text-base font-medium">Calendar</div>
          <div className="flex items-center gap-2">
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
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={goToToday}
              title="Go to today"
            >
              <CalendarDays className="size-4" />
            </Button>
          </div>
        </div>

        {/* Calendar Grid - Mobile Weekly View */}
        <div className="w-full">
          {loading ? (
          <div className="rounded-lg border bg-card overflow-hidden">
            <div className="bg-muted/50 px-4 py-3 border-b flex items-center justify-between">
              <Skeleton className="h-5 w-40" />
            </div>
            <div className="divide-y">
              {Array.from({ length: 7 }).map((_, dayIndex) => (
                <div key={`skeleton-day-${dayIndex}`} className="p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div className="space-y-1">
                      <Skeleton className="h-4 w-20" />
                      <Skeleton className="h-3 w-12" />
                    </div>
                    <Skeleton className="h-5 w-16" />
                  </div>
                  <Skeleton className="h-20 w-full" />
                </div>
              ))}
            </div>
          </div>
        ) : (() => {
          const mobileWeek = getMobileWeek()
          const firstDay = mobileWeek[0]
          const lastDay = mobileWeek[6]
          const weekLabel = firstDay && lastDay
            ? `${format(new Date(firstDay.year, firstDay.month, firstDay.day), 'MMM d')} - ${format(new Date(lastDay.year, lastDay.month, lastDay.day), 'MMM d, yyyy')}`
            : 'Current Week'

          return (
            <div className="rounded-lg border bg-card overflow-hidden">
              {/* Week header with navigation */}
              <div className="bg-muted/50 px-3 py-3 border-b flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setMobileWeekIndex(mobileWeekIndex - 1)}
                  className="h-8 w-8 p-0"
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="text-sm font-medium">
                      {weekLabel}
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
                              onClick={() => {
                                goToYearMonth(y, month)
                                setMobileWeekIndex(0)
                              }}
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
                          {months.map((m, idx) => (
                            <DropdownMenuItem
                              key={m}
                              onClick={() => {
                                goToYearMonth(year, idx)
                                setMobileWeekIndex(0)
                              }}
                              className={month === idx ? 'bg-accent' : ''}
                            >
                              {m}
                            </DropdownMenuItem>
                          ))}
                        </div>
                      </div>
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setMobileWeekIndex(mobileWeekIndex + 1)}
                  className="h-8 w-8 p-0"
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>

              {/* Days in the week */}
              <div className="divide-y">
                {mobileWeek.map((dayObj) => {
                  const { day, date: dateStr, dayName } = dayObj
                  const dayEvents = eventsByDate[dateStr] || []
                  const isToday = dateStr === today

                  return (
                    <div
                      key={dateStr}
                      className={`p-4 ${isToday ? 'bg-primary/5' : ''}`}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex flex-col gap-0.5">
                          <div
                            className={`text-sm font-medium ${isToday ? 'text-primary' : ''}`}
                          >
                            {dayName}
                          </div>
                          <div className={`text-xs ${isToday ? 'text-primary/70' : 'text-muted-foreground'}`}>
                            {format(new Date(dayObj.year, dayObj.month, day), 'MMM d')}
                          </div>
                        </div>
                        {dayEvents.length > 0 && (
                          <Badge variant="secondary" className="text-[10px] px-2">
                            {dayEvents.length}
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
                          No events
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })()}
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
            {upcomingAndOngoingEvents
              .slice(0, showAllEvents ? undefined : 5)
              .map((event) => {
                const start = new Date(event.startTime)
                const end = event.endTime ? new Date(event.endTime) : null
                const ongoing = isEventOngoing(event, referenceNow)

                return (
                  <button
                    key={event.id}
                    onClick={() => setSelectedEvent(event)}
                    className="w-full text-left p-3 rounded-lg border hover:bg-accent transition-colors"
                  >
                    <div className="flex items-start gap-2">
                      <div className="w-1 h-full bg-primary rounded-full flex-shrink-0 mt-1" />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm flex items-center gap-2">
                          <span className="truncate">{event.title}</span>
                          {ongoing && (
                            <span className="text-[10px] font-semibold uppercase text-emerald-600 bg-emerald-50 border border-emerald-100 rounded px-1 py-0.5">
                              Ongoing
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {format(start, 'MMM d, HH:mm')}
                          {end && ` - ${format(end, 'HH:mm')}`}
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })}
            
            {upcomingAndOngoingEvents.length === 0 && (
              <div className="text-center text-sm text-muted-foreground py-4">
                No upcoming events
              </div>
            )}
          </div>

          <Button
            variant="default"
            size="sm"
            className="w-full mt-3 gap-2"
            onClick={() => {
              setEventToEdit(null)
              setIsCreatingEvent(true)
            }}
          >
            <Plus className="size-4" />
            New Event
          </Button>
          
          <Button
            variant="outline"
            size="sm"
            className="w-full mt-2 gap-2"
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
      {/* End Mobile Layout */}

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
            {upcomingAndOngoingEvents
              .slice(0, showAllEvents ? undefined : 5)
              .map((event) => {
                const start = new Date(event.startTime)
                const end = event.endTime ? new Date(event.endTime) : null
                const ongoing = isEventOngoing(event, referenceNow)

                return (
                  <button
                    key={event.id}
                    onClick={() => setSelectedEvent(event)}
                    className="w-full text-left p-3 rounded-lg border hover:bg-accent transition-colors"
                  >
                    <div className="flex items-start gap-2">
                      <div className="w-1 h-full bg-primary rounded-full flex-shrink-0 mt-1" />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm flex items-center gap-2">
                          <span className="truncate">{event.title}</span>
                          {ongoing && (
                            <span className="text-[10px] font-semibold uppercase text-emerald-600 bg-emerald-50 border border-emerald-100 rounded px-1 py-0.5">
                              Ongoing
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {format(start, 'MMM d, HH:mm')}
                          {end && ` - ${format(end, 'HH:mm')}`}
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })}
            
            {upcomingAndOngoingEvents.length === 0 && (
              <div className="text-center text-sm text-muted-foreground py-4">
                No upcoming events
              </div>
            )}
          </div>

          <Button
            variant="default"
            size="sm"
            className="w-full mt-3 gap-2"
            onClick={() => {
              setEventToEdit(null)
              setIsCreatingEvent(true)
            }}
          >
            <Plus className="size-4" />
            New Event
          </Button>
          
          <Button
            variant="outline"
            size="sm"
            className="w-full mt-2 gap-2"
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

      {/* Event Creation Modal - Show on screens where sidebar is hidden (< xl) */}
      {!isXL && (
        <EventCreationDialog
          open={isCreatingEvent}
          onOpenChange={(open) => {
            setIsCreatingEvent(open)
            if (!open) setEventToEdit(null)
          }}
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
        />
      )}

      {/* Event Detail Sheet */}
      <EventDetailSheet
        event={selectedEvent}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null)
        }}
        onEdit={beginEdit}
        onDelete={(deletedEvent) => {
          setEvents((prev) => prev.filter((e) => e.id !== deletedEvent.id))
        }}
      />
    </div>
  )
}
