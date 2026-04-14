import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { timeTrackingApi } from "@/lib/api/time-tracking";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  format,
  parseISO,
  differenceInMinutes,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isFuture,
  isToday,
} from "date-fns";
import { Badge } from "@/components/ui/badge";

import { Link } from "react-router-dom";

type DayTrackingInfo = {
  totalWorkedSec: number;
  sessions: number;
  uploads: number;
  views: number;
  gmTime?: string;
  endOfDayAt?: string;
};

type UserTrackingInfo = {
  userId: string;
  name: string;
  avatarUrl: string;
  status: "active" | "paused" | "offline";
  inMeeting: boolean;
  lastActiveAt?: string;
  monthlyStats: Record<number, DayTrackingInfo>;
};

type TeamTrackingResponse = {
  year: number;
  month: number;
  users: UserTrackingInfo[];
};

export default function ActivityPage() {
  const { profile } = useAuth();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [trackingData, setTrackingData] = useState<TeamTrackingResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    if (!profile?.team?.id) return;
    setLoading(true);
    try {
      const data = await timeTrackingApi.getUserTrackingLatest();
      setTrackingData(data);
    } catch (error) {
      console.error("Failed to fetch tracking data:", error);
    } finally {
      setLoading(false);
    }
  }, [profile?.team?.id]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthName = currentDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => {
    const next = new Date(year, month + 1, 1);
    if (next > new Date()) return;
    setCurrentDate(next);
  };
  const goToToday = () => setCurrentDate(new Date());

  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const years = Array.from(
    { length: 5 },
    (_, i) => new Date().getFullYear() - 4 + i,
  );

  if (loading && !trackingData) {
    return (
      <div className="flex flex-1 flex-col gap-6 p-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-10 w-64" />
        </div>
        <div className="grid gap-6 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[200px] w-full rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4 sm:gap-6 p-3 sm:p-4 md:p-6 bg-background overflow-x-hidden">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Team Activity
          </h1>
          <p className="text-sm text-muted-foreground">
            Monitor real-time progress and consistency across your team.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-start sm:justify-end gap-2 w-full sm:w-auto">
          <Button variant="outline" size="sm" asChild className="bg-card shadow-sm">
            <Link to="/activity/feed">Review & Compensation</Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={goToToday}
            className="bg-card shadow-sm"
          >
            Today
          </Button>
          <div className="flex items-center bg-card rounded-md border shadow-sm px-1 py-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={prevMonth}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-4 font-medium"
                >
                  {monthName}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" className="w-[280px]">
                <div className="grid grid-cols-2 gap-2 p-2">
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground px-2">
                      Year
                    </div>
                    {years.map((y) => (
                      <DropdownMenuItem
                        key={y}
                        onClick={() => setCurrentDate(new Date(y, month, 1))}
                        className={year === y ? "bg-accent" : ""}
                      >
                        {y}
                      </DropdownMenuItem>
                    ))}
                  </div>
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground px-2">
                      Month
                    </div>
                    {months.map((m, i) => (
                      <DropdownMenuItem
                        key={m}
                        onClick={() => setCurrentDate(new Date(year, i, 1))}
                        className={month === i ? "bg-accent" : ""}
                      >
                        {m}
                      </DropdownMenuItem>
                    ))}
                  </div>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={nextMonth}
              disabled={currentDate >= startOfMonth(new Date())}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:gap-6 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
        {trackingData?.users.map((user) => (
          <ActivityCard
            key={user.userId}
            user={user}
            year={year}
            month={month}
          />
        ))}
      </div>
    </div>
  );
}

function ActivityCard({
  user,
  year,
  month,
}: {
  user: UserTrackingInfo;
  year: number;
  month: number;
}) {
  const days = eachDayOfInterval({
    start: startOfMonth(new Date(year, month)),
    end: endOfMonth(new Date(year, month)),
  });

  const formatLastActive = (status: string, lastActiveAt?: string) => {
    if (status === "active") return "Active Now";
    if (status === "paused") return "Paused";
    if (!lastActiveAt) return "Inactive";

    const last = parseISO(lastActiveAt);
    const mins = differenceInMinutes(new Date(), last);
    if (mins < 1) return "Active Now";
    if (mins < 60) return `Active ${mins}m Ago`;
    if (mins < 1440) return `Active ${Math.floor(mins / 60)}h Ago`;
    return `Active ${Math.floor(mins / 1440)}d Ago`;
  };

  const todayData = user.monthlyStats[new Date().getDate()];
  const gmTime = todayData?.gmTime
    ? format(parseISO(todayData.gmTime), "h:mm aa")
    : "No GM Today";

  const formatDuration = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `${h}h ${m}m`;
  };
  const tzAbbr =
    new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value || "Local";

  const displayTime = `${format(new Date(), "h:mm aa")} ${tzAbbr}`;

  return (
    <Link
      to={`/activity/${user.userId}`}
      className="block transition-transform hover:scale-[1.01] active:scale-[0.99]"
    >
      <Card className="bg-[#11111199] border-2 border-[#FFFFFF1C] text-white p-3 sm:p-4 rounded-[16px] shadow-lg flex flex-col gap-3 min-w-0">
        <div className="flex items-start gap-3 min-w-0">
          <div className="space-y-1 min-w-0 flex-1">
            <h3 className="text-xl sm:text-2xl font-medium tracking-tight truncate">
              {user.name}
            </h3>
            <p className="text-gray-300 text-xs sm:text-sm font-light truncate">
              {formatLastActive(user.status, user.lastActiveAt)} Local:{" "}
              {displayTime}
            </p>
          </div>
          <Avatar className="size-12 sm:size-14 border-2 border-white/20 shrink-0">
            <AvatarImage src={user.avatarUrl} width={40} height={40} />
            <AvatarFallback className="bg-gray-400 text-xl text-white">
              {user.name.slice(0, 1)}
            </AvatarFallback>
          </Avatar>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[#FFFFFF99] tracking-wider text-xs">GM</span>
            <span className="text-xs text-[#FFFFFF]">{gmTime}</span>
          </div>

          <div className="flex flex-wrap gap-2">
            {user.inMeeting && (
              <Badge className="bg-[#1a2b3c] text-[#0ea5e9] border-none hover:bg-[#1a2b3c] px-3 py-1 flex items-center gap-1.5 font-normal">
                <div className="size-1.5 rounded-full bg-[#0ea5e9]" />
                In meeting
              </Badge>
            )}
            {user.status === "active" && (
              <Badge className="bg-[#162a1c] text-[#22c55e] border-none hover:bg-[#162a1c] px-3 py-1 flex items-center gap-1.5 font-normal">
                <div className="size-1.5 rounded-full bg-[#22c55e]" />
                Active
              </Badge>
            )}
            {todayData?.endOfDayAt ? (
              <Badge className="bg-[#1a1a1a] text-gray-400 border-none hover:bg-[#1a1a1a] px-3 py-1 flex items-center gap-1.5 font-normal">
                <div className="size-1.5 rounded-full bg-gray-400" />
                EOD Done
              </Badge>
            ) : todayData ? (
              <Badge className="bg-[#1a1a1a] text-gray-300 border-none hover:bg-[#1a1a1a] px-3 py-1 flex items-center gap-1.5 font-normal">
                <div className="size-1.5 rounded-full bg-gray-300" />
                {formatDuration(todayData.totalWorkedSec)} /{" "}
                {todayData.sessions}
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-between h-10 mt-auto">
          {days.map((date) => {
            const day = date.getDate();
            const data = user.monthlyStats[day];
            const workedHours = (data?.totalWorkedSec || 0) / 3600;

            let colorClass = "bg-[#4a4a4a]"; // Empty/Default
            if (data && workedHours > 0) {
              if (workedHours >= 8) colorClass = "bg-[#4BE087]";
              else if (workedHours >= 4) colorClass = "bg-[#FFE331]";
              else if (workedHours <= 2) colorClass = "bg-[#F25B55]";
              else colorClass = "bg-[#4a4a4a]"; // Or another color for 2-4h
            }

            const isFutureDate = isFuture(date);
            const isTodayDate = isToday(date);

            return (
              <TooltipProvider key={day}>
                <Tooltip delayDuration={0}>
                  <TooltipTrigger asChild>
                    <div
                      className={`flex-1 max-w-[2px] rounded-full transition-all duration-300 cursor-pointer ${colorClass} ${isFutureDate ? "opacity-20" : "hover:scale-y-125"}`}
                      style={{ height: isTodayDate ? "100%" : "80%" }}
                    />
                  </TooltipTrigger>
                  {!isFutureDate && data && (
                    <TooltipContent
                      side="top"
                      className="p-0 border-none shadow-xl rounded-xl z-50"
                    >
                      <DayPopover data={data} date={date} />
                    </TooltipContent>
                  )}
                </Tooltip>
              </TooltipProvider>
            );
          })}
        </div>
      </Card>
    </Link>
  );
}

function DayPopover({ data, date }: { data: DayTrackingInfo; date: Date }) {
  const isEodDone = !!data.endOfDayAt;
  const gmTime = data.gmTime
    ? format(parseISO(data.gmTime), "h:mm aa")
    : "No GM";
  const duration = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `${h}h ${m}m`;
  };

  return (
    <div className="bg-[#1e1e1e] text-white p-4 rounded-xl min-w-[200px] border border-white/10 shadow-2xl">
      <h4 className="text-xl font-medium mb-1">{format(date, "MMMM d")}</h4>
      <div className="flex items-baseline gap-2 mb-3">
        <span className="text-[10px] text-gray-500 font-bold tracking-widest uppercase">
          GM AT
        </span>
        <span className="text-sm font-medium">{gmTime}</span>
      </div>

      <div className="space-y-3 pt-3 border-t border-white/10">
        <div className="flex items-center gap-3">
          <div className="size-2 rounded-full bg-white" />
          <span className="text-sm font-light">
            {data.uploads} upload{data.uploads !== 1 ? "s" : ""}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className="size-2 rounded-full bg-white" />
          <span className="text-sm font-light">{data.views} views</span>
        </div>
        <div className="flex items-center gap-3">
          <div
            className={`size-2 rounded-full ${isEodDone ? "bg-[#22c55e]" : "bg-[#ef4444]"}`}
          />
          <span
            className={`text-sm font-medium ${isEodDone ? "text-[#22c55e]" : "text-[#ef4444]"}`}
          >
            {duration(data.totalWorkedSec)} / {data.sessions} Sessions
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div
            className={`size-2 rounded-full ${isEodDone ? "bg-[#22c55e]" : "bg-[#ef4444]"}`}
          />
          <span
            className={`text-sm font-medium ${isEodDone ? "text-[#22c55e]" : "text-[#ef4444]"}`}
          >
            {isEodDone ? "EOD Done" : "EOD Pending"}
          </span>
        </div>
      </div>
    </div>
  );
}
