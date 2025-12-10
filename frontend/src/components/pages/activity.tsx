import { useEffect, useState, useMemo, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { apiUrl } from '@/lib/api'
import { useIsMobile } from '@/hooks/use-mobile'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Card, CardContent, CardHeader, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
    DropdownMenuLabel,
} from '@/components/ui/dropdown-menu'
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip"

type DayData = {
    uploads: number
    views: number
}

type UserActivity = {
    userId: string
    name: string
    email: string
    avatarUrl?: string
    lastSeenAt?: string
    dayData: Record<number, DayData>
}

type ActivityHeatmapResponse = {
    year: number
    month: number
    users: UserActivity[]
}

type ColorScale = {
    background: string[]
    text: string
}

const COLOR_SCALES: Record<string, ColorScale> = {
    fuchsia: {
        background: [
            'bg-[#8a4278]',
            'bg-[#a1588f]',
            'bg-[#b974a7]',
            'bg-[#d097c2]',
        ],
        text: 'text-fuchsia-300',
    },
    sky: {
        background: [
            'bg-[#26778a]',
            'bg-[#3c8fa1]',
            'bg-[#5aa9b9]',
            'bg-[#83c4d0]',
        ],
        text: 'text-sky-300',
    },
    default: {
        background: [
            'bg-primary/15',
            'bg-primary/25',
            'bg-primary/40',
            'bg-primary/55',
        ],
        text: 'text-primary/80',
    },
}

const resolveColorScale = (color: string) => COLOR_SCALES[color] ?? COLOR_SCALES.default

const formatDateParam = (year: number, monthIndex: number, day: number) => {
    const month = String(monthIndex + 1).padStart(2, '0')
    const dayOfMonth = String(day).padStart(2, '0')
    return `${year}-${month}-${dayOfMonth}`
}

export default function ActivityPage() {
    const { profile } = useAuth()
    const isMobile = useIsMobile()
    const [currentDate, setCurrentDate] = useState(new Date())
    const [activityData, setActivityData] = useState<ActivityHeatmapResponse | null>(null)
    const [loading, setLoading] = useState(true)

    const fetchData = useCallback(async () => {
        if (!profile?.team?.id) return

        setLoading(true)
        try {
            const year = currentDate.getFullYear()
            const month = currentDate.getMonth() + 1
            const response = await fetch(
                apiUrl(`me/activity-heatmap?year=${year}&month=${month}`),
                { credentials: 'include' }
            )
            if (response.ok) {
                const data = await response.json()
                setActivityData(data)
            }
        } catch (error) {
            console.error('Failed to fetch activity data:', error)
        } finally {
            setLoading(false)
        }
    }, [profile?.team?.id, currentDate])

    useEffect(() => {
        fetchData()
    }, [fetchData])

    const formatLastSeen = (lastSeenAt?: string) => {
        if (!lastSeenAt) return 'never'

        const now = new Date()
        const lastSeen = new Date(lastSeenAt)
        const diffMs = now.getTime() - lastSeen.getTime()
        const diffMins = Math.floor(diffMs / 60000)
        const diffHours = Math.floor(diffMs / 3600000)
        const diffDays = Math.floor(diffMs / 86400000)

        if (diffMins < 1) return 'just now'
        if (diffMins < 60) return `${diffMins}m ago`
        if (diffHours < 24) return `${diffHours}h ago`
        if (diffDays < 7) return `${diffDays}d ago`
        if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`
        if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`
        return `${Math.floor(diffDays / 365)}y ago`
    }

    const { daysInMonth, monthName, year, month } = useMemo(() => {
        const year = currentDate.getFullYear()
        const month = currentDate.getMonth()
        const daysInMonth = new Date(year, month + 1, 0).getDate()
        const monthName = currentDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
        return { daysInMonth, monthName, year, month }
    }, [currentDate])

    const { maxUploadCount, maxViewCount } = useMemo(() => {
        if (!activityData) {
            return { maxUploadCount: 0, maxViewCount: 0 }
        }

        let maxUpload = 0
        let maxView = 0

        for (const user of activityData.users) {
            for (const day of Object.values(user.dayData)) {
                if (day.uploads > maxUpload) {
                    maxUpload = day.uploads
                }
                if (day.views > maxView) {
                    maxView = day.views
                }
            }
        }

        return { maxUploadCount: maxUpload, maxViewCount: maxView }
    }, [activityData])

    const uploadColorKey = 'fuchsia'
    const viewColorKey = 'sky'
    const uploadScale = resolveColorScale(uploadColorKey)
    const viewScale = resolveColorScale(viewColorKey)

    const uploadTextClass = uploadScale.text
    const viewTextClass = viewScale.text

    const getIntensity = (count: number, max: number) => {
        if (count <= 0 || max <= 0) return 0
        const ratio = count / max

        if (ratio >= 0.8) return 4
        if (ratio >= 0.55) return 3
        if (ratio >= 0.3) return 2
        return 1
    }

    // Uploads → Pink (GitHub style gradient)
    const getUploadColorClass = (count: number) => {
        if (count === 0 || maxUploadCount === 0) return 'bg-muted/40'
        const intensity = getIntensity(count, maxUploadCount)
        const index = Math.min(uploadScale.background.length - 1, Math.max(0, intensity - 1))
        return uploadScale.background[index]
    }

    // Views → Cyan (GitHub style gradient)
    const getViewColorClass = (count: number) => {
        if (count === 0 || maxViewCount === 0) return 'bg-muted/40'
        const intensity = getIntensity(count, maxViewCount)
        const index = Math.min(viewScale.background.length - 1, Math.max(0, intensity - 1))
        return viewScale.background[index]
    }

    const today = new Date()
    const todayDay = today.getDate()
    const isCurrentMonthView = year === today.getFullYear() && month === today.getMonth()

    if (!activityData && !loading) {
        return <div className="p-8 text-center text-muted-foreground">No activity data available</div>
    }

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

    const currentYear = new Date().getFullYear()
    const currentMonth = new Date().getMonth()
    const isCurrentMonth = year === currentYear && month === currentMonth

    // Generate year and month options for the picker
    const years = Array.from({ length: 6 }, (_, i) => currentYear - 5 + i).filter(y => y <= currentYear)
    const months = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ]

    return (
        <div className="flex flex-1 flex-col gap-4 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-base font-medium">Team Activity</div>
                <div className="flex items-center gap-2 flex-wrap">
                    <Button variant="outline" size="sm" onClick={goToToday} title="Go to current month">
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

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {loading ? (
                    // Skeleton loader
                    Array.from({ length: 10 }).map((_, index) => (
                        <Card key={`skeleton-${index}`} className="overflow-hidden">
                            <CardHeader className="flex flex-row items-center gap-3 space-y-0 p-2 pb-1">
                                <Skeleton className="h-8 w-8 rounded-full" />
                                <div className="flex flex-col overflow-hidden flex-1">
                                    <Skeleton className="h-4 w-24 mb-1" />
                                    <Skeleton className="h-3 w-32" />
                                </div>
                            </CardHeader>
                            <CardContent className="px-2 pb-2 pt-0">
                                <div className="grid grid-cols-7 gap-1">
                                    {Array.from({ length: 35 }).map((_, i) => (
                                        <Skeleton key={`skeleton-day-${i}`} className="aspect-square rounded-sm" />
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    ))
                ) : activityData ? (
                    [...activityData.users]
                        .sort((a, b) => {
                            const totalA = Object.values(a.dayData).reduce((sum, day) => sum + (day.uploads * 2) + day.views, 0)
                            const totalB = Object.values(b.dayData).reduce((sum, day) => sum + (day.uploads * 2) + day.views, 0)
                            return totalB - totalA // Sort descending (uploads weighted 2x)
                        })
                        .map(user => {
                            const totalUploads = Object.values(user.dayData).reduce((sum, day) => sum + day.uploads, 0)
                            const totalViews = Object.values(user.dayData).reduce((sum, day) => sum + day.views, 0)

                            return (
                                <Card key={user.userId} className="overflow-hidden">
                                    <CardHeader className="flex flex-row items-center gap-3 space-y-0 p-2 pb-1">
                                        <Avatar className="h-8 w-8">
                                            <AvatarImage src={user.avatarUrl} />
                                            <AvatarFallback>
                                                {user.name.slice(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                        </Avatar>
                                        <div className="flex flex-col overflow-hidden">
                                            <Link
                                                to={`/users/${user.userId}`}
                                                className="text-sm font-medium truncate leading-none mb-1 hover:underline"
                                            >
                                                {user.name}
                                            </Link>
                                            <CardDescription className="text-xs truncate">
                                                {totalUploads} upload{totalUploads !== 1 ? 's' : ''} · {totalViews} view{totalViews !== 1 ? 's' : ''}
                                            </CardDescription>
                                            <CardDescription className="text-[11px] text-muted-foreground mt-0.5 truncate">
                                                Last active {formatLastSeen(user.lastSeenAt)}
                                            </CardDescription>
                                        </div>
                                    </CardHeader>
                                    <CardContent className="px-2 pb-2 pt-0">
                                        <div className="grid grid-cols-7 gap-1">
                                            {/* Empty slots for days before start of month */}
                                            {Array.from({ length: new Date(year, month, 1).getDay() }).map((_, i) => (
                                                <div key={`empty-${i}`} className="aspect-square" />
                                            ))}
                                            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(day => {
                                                const dayData = user.dayData[day] || { uploads: 0, views: 0 }
                                                const uploadCount = dayData.uploads
                                                const viewCount = dayData.views
                                                const isToday = isCurrentMonthView && day === todayDay
                                                const isFuture = year > today.getFullYear() ||
                                                    (year === today.getFullYear() && month > today.getMonth()) ||
                                                    (year === today.getFullYear() && month === today.getMonth() && day > todayDay)

                                                const dateParam = formatDateParam(year, month, day)
                                                const baseClasses = `aspect-square rounded-sm overflow-hidden relative transition-all hover:ring-2 hover:ring-ring hover:ring-offset-1 ${isToday ? 'ring-2 ring-primary ring-offset-1' : ''}`

                                                const cellContent = (
                                                    <>
                                                        <div
                                                            className={`absolute inset-0 ${getUploadColorClass(uploadCount)}`}
                                                            style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }}
                                                        />
                                                        <div
                                                            className={`absolute inset-0 ${getViewColorClass(viewCount)}`}
                                                            style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }}
                                                        />
                                                    </>
                                                )

                                                const staticCell = (
                                                    <div className={baseClasses}>
                                                        {cellContent}
                                                    </div>
                                                )

                                                if (isFuture) {
                                                    return <div key={day}>{staticCell}</div>
                                                }

                                                const cell = isMobile ? (
                                                    <div className={baseClasses}>
                                                        {cellContent}
                                                    </div>
                                                ) : (
                                                    <Link
                                                        to={`/users/${user.userId}?date=${dateParam}`}
                                                        className={baseClasses}
                                                        aria-label={`View ${user.name}'s videos from ${monthName.split(' ')[0]} ${day}`}
                                                    >
                                                        {cellContent}
                                                    </Link>
                                                )


                                                return (
                                                    <TooltipProvider key={day}>
                                                        <Tooltip delayDuration={0}>
                                                            <TooltipTrigger asChild>
                                                                {cell}
                                                            </TooltipTrigger>
                                                            <TooltipContent
                                                                side="top"
                                                                className="bg-popover/95 backdrop-blur-sm border border-border/50"
                                                                arrowClassName="!bg-popover/95 !fill-popover/95"
                                                            >
                                                                <p className="text-xs font-medium text-foreground">
                                                                    {monthName.split(' ')[0]} {day}
                                                                    {isToday && ' (Today)'}
                                                                </p>
                                                                <p className={`text-xs ${uploadTextClass}`}>
                                                                    {uploadCount} upload{uploadCount !== 1 ? 's' : ''}
                                                                </p>
                                                                <p className={`text-xs ${viewTextClass}`}>
                                                                    {viewCount} view{viewCount !== 1 ? 's' : ''}
                                                                </p>
                                                            </TooltipContent>
                                                        </Tooltip>
                                                    </TooltipProvider>
                                                )
                                            })}
                                        </div>
                                    </CardContent>
                                </Card>
                            )
                        })
                ) : null}
            </div>
        </div>
    )
}
