import { useEffect, useState, useMemo, useCallback } from 'react'
import { useAuth } from '@/context/AuthContext'
import { apiUrl } from '@/lib/api'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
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
    dayData: Record<number, DayData>
}

type ActivityHeatmapResponse = {
    year: number
    month: number
    users: UserActivity[]
}

export default function ActivityPage() {
    const { profile } = useAuth()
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

    const { daysInMonth, monthName, year, month } = useMemo(() => {
        const year = currentDate.getFullYear()
        const month = currentDate.getMonth()
        const daysInMonth = new Date(year, month + 1, 0).getDate()
        const monthName = currentDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
        return { daysInMonth, monthName, year, month }
    }, [currentDate])

    const getUploadColorClass = (count: number) => {
        if (count === 0) return 'bg-muted/40'
        if (count === 1) return 'bg-emerald-700 dark:bg-emerald-800'
        if (count === 2) return 'bg-emerald-600 dark:bg-emerald-700'
        if (count === 3) return 'bg-emerald-500 dark:bg-emerald-600'
        if (count === 4) return 'bg-emerald-400 dark:bg-emerald-500'
        if (count === 5) return 'bg-emerald-300 dark:bg-emerald-400'
        if (count === 6) return 'bg-emerald-200 dark:bg-emerald-300'
        if (count === 7) return 'bg-emerald-100 dark:bg-emerald-200'
        if (count === 8) return 'bg-emerald-50 dark:bg-emerald-100'
        return 'bg-emerald-50 dark:bg-emerald-50'
    }

    const getViewColorClass = (count: number) => {
        if (count === 0) return 'bg-muted/40'
        if (count === 1) return 'bg-blue-700 dark:bg-blue-800'
        if (count === 2) return 'bg-blue-600 dark:bg-blue-700'
        if (count === 3) return 'bg-blue-500 dark:bg-blue-600'
        if (count === 4) return 'bg-blue-400 dark:bg-blue-500'
        if (count === 5) return 'bg-blue-300 dark:bg-blue-400'
        if (count === 6) return 'bg-blue-200 dark:bg-blue-300'
        if (count === 7) return 'bg-blue-100 dark:bg-blue-200'
        if (count === 8) return 'bg-blue-50 dark:bg-blue-100'
        return 'bg-blue-50 dark:bg-blue-50'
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

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {loading ? (
                    // Skeleton loader
                    Array.from({ length: 8 }).map((_, index) => (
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
                    activityData.users.map(user => {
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
                                        <CardTitle className="text-sm font-medium truncate leading-none mb-1">
                                            {user.name}
                                        </CardTitle>
                                        <CardDescription className="text-xs truncate">
                                            {totalUploads} upload{totalUploads !== 1 ? 's' : ''} · {totalViews} view{totalViews !== 1 ? 's' : ''}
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
                                            
                                            const cell = (
                                                <div className={`aspect-square rounded-sm overflow-hidden relative transition-all hover:ring-2 hover:ring-ring hover:ring-offset-1 ${
                                                    isToday ? 'ring-2 ring-primary ring-offset-1' : ''
                                                }`}>
                                                    {/* Diagonal split using clip-path */}
                                                    <div
                                                        className={`absolute inset-0 ${getUploadColorClass(uploadCount)}`}
                                                        style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }}
                                                    />
                                                    <div
                                                        className={`absolute inset-0 ${getViewColorClass(viewCount)}`}
                                                        style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }}
                                                    />
                                                </div>
                                            )

                                            if (isFuture) {
                                                return <div key={day}>{cell}</div>
                                            }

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
                                                            <p className="text-xs text-emerald-400">
                                                                {uploadCount} upload{uploadCount !== 1 ? 's' : ''}
                                                            </p>
                                                            <p className="text-xs text-blue-400">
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
