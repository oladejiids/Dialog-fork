import { useState, useEffect, useCallback } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, Eye, MessageSquare, Share2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu'
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card'
import { apiUrl, coerceArrayResponse } from '@/lib/api'
import { Link } from 'react-router-dom'
import { useIsMobile } from '@/hooks/use-mobile'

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

type VideosByDate = Record<string, VideoApiResponse[]>

export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState(new Date())
  const [videos, setVideos] = useState<VideoApiResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const isMobile = useIsMobile()

  useEffect(() => {
    document.title = 'Calendar - Ascents Dialog'
  }, [])

  const fetchVideos = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      // Calculate the time range for the current month
      const year = currentDate.getFullYear()
      const month = currentDate.getMonth()
      const firstDay = new Date(year, month, 1)
      const lastDay = new Date(year, month + 1, 0, 23, 59, 59, 999)
      
      // Format as RFC3339
      const fromParam = firstDay.toISOString()
      const toParam = lastDay.toISOString()
      
      const url = apiUrl(`/videos?from=${encodeURIComponent(fromParam)}&to=${encodeURIComponent(toParam)}`)
      
      const response = await fetch(url, {
        credentials: 'include',
        cache: 'no-store',
      })

      if (!response.ok) {
        throw new Error('Failed to fetch videos')
      }

      const payload = await response.json()
      const data = coerceArrayResponse<VideoApiResponse>(payload)
      setVideos(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load videos')
    } finally {
      setLoading(false)
    }
  }, [currentDate])

  useEffect(() => {
    fetchVideos()
  }, [fetchVideos])

  // Group videos by date
  const videosByDate: VideosByDate = videos.reduce((acc, video) => {
    if (!video.createdAt) return acc
    const date = new Date(video.createdAt).toISOString().split('T')[0]
    if (!acc[date]) {
      acc[date] = []
    }
    acc[date].push(video)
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
          <Button variant="outline" size="sm" onClick={goToToday} title="Go to today">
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
                return <div key={`empty-${index}`} className="h-[140px] border-b border-r p-2" />
              }

              const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
              const dayVideos = videosByDate[dateStr] || []
              const isToday = dateStr === today

              return (
                <div
                  key={dateStr}
                  className={`h-[140px] border-b border-r p-2 flex flex-col ${
                    index % 7 === 6 ? 'border-r-0' : ''
                  } ${
                    isToday ? 'bg-primary/5' : ''
                  }`}
                >
                  <div className="mb-2 flex items-start justify-between flex-shrink-0">
                    <div className={`text-sm font-medium ${isToday ? 'text-primary' : ''}`}>
                      {day}
                    </div>
                    {dayVideos.length > 0 && (
                      <div className="text-[10px] text-muted-foreground/60 bg-muted/30 px-1.5 py-0.5 rounded">
                        {dayVideos.length}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1 overflow-y-auto flex-1 pr-1">
                    {dayVideos.map((video) => (
                      <HoverCard key={video.id} openDelay={200}>
                        <HoverCardTrigger asChild>
                          <Link
                            to={`/projects/${video.projectSlug}/${video.id}`}
                            className="block rounded border bg-card p-1.5 text-xs hover:bg-accent transition-colors"
                          >
                            <div className="font-medium line-clamp-1 mb-0.5">{video.title}</div>
                            {video.uploadedBy && (
                              <div className="flex items-center gap-1 text-muted-foreground">
                                <Avatar className="h-3 w-3">
                                  <AvatarImage src={video.uploadedByAvatar} alt={video.uploadedBy} />
                                  <AvatarFallback className="text-[8px]">
                                    {video.uploadedBy.charAt(0).toUpperCase()}
                                  </AvatarFallback>
                                </Avatar>
                                <span className="line-clamp-1">{video.uploadedBy}</span>
                              </div>
                            )}
                          </Link>
                        </HoverCardTrigger>
                        <HoverCardContent className="w-80" side="right" align="start">
                          <div className="space-y-3">
                            {/* Thumbnail with duration badge */}
                            <Link
                              to={`/projects/${video.projectSlug}/${video.id}`}
                              className="relative block group"
                            >
                              <img
                                src={video.thumbnailUrl}
                                alt={video.title}
                                className="w-full h-40 object-cover rounded-md group-hover:opacity-90 transition-opacity"
                              />
                              {video.duration && (
                                <div className="absolute bottom-2 right-2 bg-black/80 text-white text-xs px-1.5 py-0.5 rounded">
                                  {video.duration}
                                </div>
                              )}
                            </Link>
                            
                            {/* Video details */}
                            <div className="space-y-2">
                              <Link
                                to={`/projects/${video.projectSlug}/${video.id}`}
                                className="font-semibold text-sm hover:underline line-clamp-2"
                              >
                                {video.title}
                              </Link>
                              
                              {video.uploadedBy && video.uploadedById && (
                                <Link
                                  to={`/users/${video.uploadedById}`}
                                  className="flex items-center gap-2 text-sm hover:underline w-fit"
                                >
                                  <Avatar className="h-6 w-6">
                                    <AvatarImage src={video.uploadedByAvatar} alt={video.uploadedBy} />
                                    <AvatarFallback className="text-xs">
                                      {video.uploadedBy.charAt(0).toUpperCase()}
                                    </AvatarFallback>
                                  </Avatar>
                                  <span className="text-muted-foreground">{video.uploadedBy}</span>
                                </Link>
                              )}
                              
                              <div className="text-xs text-muted-foreground">
                                Project: {video.projectName}
                              </div>
                              
                              {/* Stats with icons */}
                              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                                {video.views !== undefined && (
                                  <span className="inline-flex items-center gap-1">
                                    <Eye className="size-3" /> {video.views.toLocaleString()}
                                  </span>
                                )}
                                {video.comments !== undefined && (
                                  <span className="inline-flex items-center gap-1">
                                    <MessageSquare className="size-3" /> {video.comments.toLocaleString()}
                                  </span>
                                )}
                                {video.shares !== undefined && (
                                  <span className="inline-flex items-center gap-1">
                                    <Share2 className="size-3" /> {video.shares.toLocaleString()}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </HoverCardContent>
                      </HoverCard>
                    ))}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Calendar Grid - Mobile Weekly View */}
      <div className={`space-y-4 ${isMobile ? 'block' : 'hidden'}`}>
        {loading ? (
          // Skeleton loader for mobile - show 5 weeks
          Array.from({ length: 5 }).map((_, weekIndex) => (
            <div key={`skeleton-week-${weekIndex}`} className="rounded-lg border bg-card overflow-hidden">
              <div className="bg-muted/50 px-4 py-2 border-b">
                <Skeleton className="h-5 w-32" />
              </div>
              <div className="p-2 space-y-2">
                {Array.from({ length: 7 }).map((_, dayIndex) => (
                  <div key={`skeleton-day-${dayIndex}`} className="p-3 border rounded-lg">
                    <Skeleton className="h-4 w-20 mb-2" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                ))}
              </div>
            </div>
          ))
        ) : (
          weeks.map((week, weekIndex) => {
            // Skip weeks with no days from the current month
            const hasAnyDay = week.some(d => d.day !== null)
            if (!hasAnyDay) return null

            // Get the first and last valid dates in the week for the header
            const firstValidDay = week.find(d => d.day !== null)
            const lastValidDay = [...week].reverse().find(d => d.day !== null)
            
            const weekLabel = firstValidDay && lastValidDay
              ? firstValidDay.day === lastValidDay.day
                ? `Week of ${monthName.split(' ')[0]} ${firstValidDay.day}`
                : `${monthName.split(' ')[0]} ${firstValidDay.day} - ${lastValidDay.day}`
              : `Week ${weekIndex + 1}`

            return (
              <div key={`week-${weekIndex}`} className="rounded-lg border bg-card overflow-hidden">
                {/* Week header */}
                <div className="bg-muted/50 px-4 py-2 border-b">
                  <div className="text-sm font-medium">{weekLabel}</div>
                </div>

                {/* Days in the week */}
                <div className="divide-y">
                  {week.map((dayObj, dayIndex) => {
                    const { day, date: dateStr } = dayObj
                    
                    if (day === null || !dateStr) {
                      return null // Skip empty days in mobile view
                    }

                    const dayVideos = videosByDate[dateStr] || []
                    const isToday = dateStr === today
                    const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayIndex]

                    return (
                      <div
                        key={`${weekIndex}-${dayIndex}`}
                        className={`p-3 ${isToday ? 'bg-primary/5' : ''}`}
                      >
                        {/* Day header */}
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <div className={`text-base font-semibold ${isToday ? 'text-primary' : ''}`}>
                              {dayName}, {monthName.split(' ')[0]} {day}
                            </div>
                            {isToday && (
                              <div className="text-xs text-primary font-medium bg-primary/10 px-2 py-0.5 rounded">
                                Today
                              </div>
                            )}
                          </div>
                          {dayVideos.length > 0 && (
                            <div className="text-xs text-muted-foreground bg-muted/50 px-2 py-1 rounded">
                              {dayVideos.length} {dayVideos.length === 1 ? 'video' : 'videos'}
                            </div>
                          )}
                        </div>

                        {/* Videos for this day */}
                        {dayVideos.length > 0 ? (
                          <div className="space-y-2">
                            {dayVideos.map((video) => (
                              <Link
                                key={video.id}
                                to={`/projects/${video.projectSlug}/${video.id}`}
                                className="block rounded-lg border bg-card p-3 hover:bg-accent transition-colors"
                              >
                                <div className="flex gap-3">
                                  {/* Thumbnail */}
                                  <div className="flex-shrink-0">
                                    <img
                                      src={video.thumbnailUrl}
                                      alt={video.title}
                                      className="w-24 h-16 object-cover rounded"
                                    />
                                  </div>
                                  
                                  {/* Video info */}
                                  <div className="flex-1 min-w-0">
                                    <div className="font-medium line-clamp-2 mb-1 text-sm">
                                      {video.title}
                                    </div>
                                    {video.uploadedBy && (
                                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
                                        <Avatar className="h-4 w-4">
                                          <AvatarImage src={video.uploadedByAvatar} alt={video.uploadedBy} />
                                          <AvatarFallback className="text-[9px]">
                                            {video.uploadedBy.charAt(0).toUpperCase()}
                                          </AvatarFallback>
                                        </Avatar>
                                        <span className="line-clamp-1">{video.uploadedBy}</span>
                                      </div>
                                    )}
                                    <div className="text-xs text-muted-foreground">
                                      {video.projectName}
                                    </div>
                                  </div>
                                </div>
                              </Link>
                            ))}
                          </div>
                        ) : (
                          <div className="text-sm text-muted-foreground text-center py-4">
                            No videos recorded
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
