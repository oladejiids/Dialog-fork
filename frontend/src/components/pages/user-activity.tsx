import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { format, subDays, addDays, isToday, parseISO } from "date-fns";
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Clock,
  Play,
  Sunrise,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { timeTrackingApi, type Session } from "@/lib/api/time-tracking";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { TaskHoverPreview } from "@/components/tasks/task-hover-preview";

export default function UserActivityPage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [stats, setStats] = useState<any>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [userName, setUserName] = useState("User");

  const isOwnProfile = profile?.id === userId;
  const latestSession =
    sessions.length > 0 ? sessions[sessions.length - 1] : null;
  const currentLocation = latestSession?.locationName || "No recent location";

  const activeSession = sessions.find((s) => s.status === "active");
  const sessionDuration = activeSession
    ? (new Date().getTime() - parseISO(activeSession.startTime).getTime()) /
      1000
    : 0;
  const canEndAndReflect =
    isOwnProfile && activeSession && sessionDuration >= 7200;

  const fetchData = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    const dateStr = format(selectedDate, "yyyy-MM-dd");
    try {
      const [statsData, sessionsData] = await Promise.all([
        timeTrackingApi.getUserStats(userId, dateStr),
        timeTrackingApi.getUserActivity(userId, dateStr),
      ]);
      setStats(statsData);
      setSessions(sessionsData);

      // Try to get user name from first session if available
      if (sessionsData.length > 0 && sessionsData[0].tasks?.[0]?.userName) {
        setUserName(sessionsData[0].tasks[0].userName);
      }
    } catch (error) {
      console.error("Failed to fetch user activity:", error);
      toast.error("Failed to load activity details");
    } finally {
      setLoading(false);
    }
  }, [userId, selectedDate]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const formatDuration = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  };

  const tzAbbr =
    new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value || "Local";

  if (loading && !stats) {
    return <ActivitySkeleton />;
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 bg-[#0a0a0a] text-white min-h-[calc[100vh-120px]]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(-1)}
            className="text-white hover:bg-white/10 size-8"
          >
            <ChevronLeft className="size-5" />
          </Button>
          <h1 className="text-base font-semibold">
            {userName} - Activity
          </h1>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-6 w-full sm:w-auto">
          <div className="flex flex-wrap items-center gap-3 text-[#FFFFFF99] text-sm font-medium">
            <div className="flex items-center gap-2">
              <Sunrise className="size-5 text-white" />
              <span>{currentLocation}</span>
            </div>
            <span>
              {format(new Date(), "hh:mm aa")}, {tzAbbr} +5:30
            </span>
          </div>
          {canEndAndReflect && (
            <Button
              variant="outline"
              className="w-full sm:w-auto border-[#ef4444] text-white hover:bg-[#ef44441a] hover:text-white rounded-xl px-6 h-10 font-medium bg-transparent"
            >
              End & Reflect Session
            </Button>
          )}
        </div>
      </div>

      <div className="bg-[#171717] p-2 rounded-[12px] lg:h-[calc(100vh-160px)] flex flex-col overflow-y-auto">
        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 md:gap-4 gap-2">
          <StatCard
            label={
              isToday(selectedDate) ? "Today" : format(selectedDate, "MMM d")
            }
            value={formatDuration(stats?.today?.totalSeconds || 0)}
            subtext={`${stats?.today?.sessions || 0}/${stats?.today?.target || 4} Sessions Done`}
            icon={<Clock className="size-6 text-white/40" />}
          />
          <StatCard
            label="This Week"
            value={formatDuration(stats?.thisWeek?.totalSeconds || 0)}
            subtext={`vs ${formatDuration(stats?.thisWeek?.lastWeekSeconds || 0)} last week`}
            icon={<Clock className="size-6 text-white/40" />}
          />
          <StatCard
            label="This Month"
            value={formatDuration(stats?.thisMonth?.totalSeconds || 0)}
            subtext={`vs ${formatDuration(stats?.thisMonth?.lastMonthSeconds || 0)} last month`}
            icon={<Clock className="size-6 text-white/40" />}
          />
          <StatCard
            label="All Time"
            value={formatDuration(stats?.allTime?.totalSeconds || 0)}
            icon={<Clock className="size-6 text-white/40" />}
          />
        </div>

        {/* Day Picker */}
        <div className="flex items-center justify-between py-3 w-full max-w-3xl mx-auto gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSelectedDate(subDays(selectedDate, 1))}
            className="text-white/10 hover:text-white transition-colors p-0 shrink-0"
          >
            <ChevronLeft className="size-6 sm:size-8" />
          </Button>
 
          <div className="flex items-center gap-4 sm:gap-16 overflow-x-auto no-scrollbar">
            {Array.from({ length: 7 }).map((_, i) => {
              // Center the selectedDate; index 3 is selected
              const dayOffset = i - 3;
              const dayDate = addDays(selectedDate, dayOffset);
              const isSelected =
                format(dayDate, "yyyy-MM-dd") === format(selectedDate, "yyyy-MM-dd");
              return (
                <DayItem key={i} isSelected={isSelected} date={dayDate} onClick={() => setSelectedDate(dayDate)}/>
              );
            })}
          </div>
 
          <div className="flex items-center gap-2 sm:gap-6 shrink-0">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="bg-[#222] border border-white/5 text-white hover:bg-white/10 rounded-xl size-10 sm:size-12"
                >
                  <CalendarIcon className="size-5 sm:size-6" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 bg-[#1a1a1a] border-[#FFFFFF1C] text-white">
                <Calendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={(date) => date && setSelectedDate(date)}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSelectedDate(addDays(selectedDate, 1))}
              className="text-white/10 hover:text-white transition-colors p-0"
            >
              <ChevronRight className="size-6 sm:size-8" />
            </Button>
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 flex-1 min-h-[200px]">
          {/* Work Timeline */}
          <Card className="bg-[#11111199] border border-[#FFFFFF1C] py-2 px-3 rounded-[4px] min-h-[200px] h-full gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Work Timeline</h2>
              <div className="flex items-center gap-4 text-xs text-[#FFFFFF99]">
                <div className="flex items-center gap-1.5">
                  <div className="size-2 rounded-full bg-white/40" />
                  <span>Start</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="size-2 rounded-full bg-white" />
                  <span>Reflection</span>
                </div>
              </div>
            </div>
            <Timeline sessions={sessions} />
          </Card>

          {/* Activity Summary */}
          <Card className="bg-[#11111199] border border-[#FFFFFF1C] py-2 px-3 rounded-[4px] h-full gap-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Activity Summary</h2>
              <span className="text-xs text-[#FFFFFF99]">
                Updates:{" "}
                {sessions.reduce((acc, s) => acc + (s.tasks?.length || 0), 0)}{" "}
                tasks
              </span>
            </div>
            <div className="space-y-1 mt-2 max-h-[300px] lg:max-h-[calc(100vh-720px)] min-h-[150px] overflow-y-auto">
              {sessions
                .flatMap((s) => s.tasks || [])
                .map((task, i) => (
                  <TaskHoverPreview
                    key={i}
                    projectSlug={task.projectSlug}
                    taskNumber={task.taskNumber}
                  >
                    <div className="flex items-center justify-between p-2 bg-white/5 rounded-xl border border-white/5 cursor-pointer hover:bg-white/10 transition-colors">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-white/40">
                            {task.projectSlug.toUpperCase()}-
                            {task.taskNumber}
                          </span>
                          <span className="text-sm font-medium">
                            {task.taskTitle}
                          </span>
                        </div>
                        <div className="text-xs text-[#FFFFFF99]">
                          Progress: {task.progress}%
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-xs text-[#FFFFFF66]">
                          Dialog
                        </span>
                        <Button
                          variant="link"
                          className="h-auto p-0 text-[#0ea5e9] text-xs hover:text-[#0ea5e9]/80"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(
                              `/tasks/${task.projectSlug}/${task.taskNumber}`
                            );
                          }}
                        >
                          View task <ChevronRight className="size-3" />
                        </Button>
                      </div>
                    </div>
                  </TaskHoverPreview>
                ))}
              {sessions.length === 0 && (
                <div className="py-12 text-center text-[#FFFFFF66] italic">
                  No activity recorded for this day.
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* Sessions Section */}
        <div className="space-y-2 p-3 bg-[#161716] border border-white/7 rounded-[4px] mt-2">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Sessions</h2>
            <div className="flex flex-wrap items-center gap-1 sm:gap-2 text-[#FFFFFF99] text-xs sm:text-sm font-light">
              <span>{format(selectedDate, "EEE MMM d")}</span>
              <span className="mx-1">•</span>
              <span>
                {formatDuration(
                  sessions.reduce((acc, s) => acc + s.totalDurationSeconds, 0),
                )}
              </span>
              <span className="mx-1">•</span>
              <span>
                {sessions.filter((s) => s.reflection).length}/{sessions.length}{" "}
                reflections
              </span>
            </div>
          </div>
          <div className="flex w-full lg:max-w-[calc(100vw-340px)] flex-nowrap overflow-x-auto gap-3 pb-2">
            {sessions.map((session, i) => (
              <SessionCard key={session.id} session={session} index={i + 1} />
            ))}
            {sessions.length === 0 && (
              <div className="col-span-full py-20 text-center bg-white/5 border-2 border-dashed border-white/10 rounded-[24px] text-[#FFFFFF66]">
                No sessions recorded for this day.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, subtext, icon }: any) {
  return (
    <Card className="bg-[#161716] border-white/7 p-3 rounded-[16px] space-y-4">
      <div className="flex items-center gap-4">
        <div className="size-10 rounded-[12px] bg-white/10 flex items-center justify-center">
          {icon}
        </div>
        <div>
          <span className="text-xs font-medium text-white/50">{label}</span>
          <div className="text-xs text-white font-semibold tracking-tight">
            {value}
          </div>
          {subtext && (
            <div className="text-xs font-medium text-white/50">{subtext}</div>
          )}
        </div>
      </div>
    </Card>
  );
}

function DayItem({ date, onClick, isSelected }: { date: Date; onClick: () => void, isSelected: boolean }) {
  return (
    <button
      className={`flex flex-col items-center px-1 py-0.5 focus:outline-none`}
      onClick={onClick}
      type="button"
    >
      <span
        className={`text-xs font-light ${
          isSelected ? "text-[#0BEC34]" : "text-white"
        }`}
      >
        {format(date, "E").charAt(0)}
      </span>
      <span
        className={`text-xs font-light ${
          isSelected ? "text-[#0BEC34]" : "text-white"
        }`}
      >
        {format(date, "d")}
      </span>
    </button>
  );
}

function Timeline({ sessions }: { sessions: Session[] }) {
  const sortedSessions = [...sessions].sort(
    (a, b) => parseISO(a.startTime).getTime() - parseISO(b.startTime).getTime(),
  );

  return (
    <div className="relative h-full w-full pb-4">
      {/* Time axis */}
      <div className="absolute inset-x-0 bottom-0 h-px bg-white/10" />
      <div className="flex justify-between px-2 text-[10px] text-white/20 uppercase tracking-tighter">
        <span>6 AM</span>
        <span>9 AM</span>
        <span>12 PM</span>
        <span>3 PM</span>
        <span>6 PM</span>
        <span>9 PM</span>
      </div>

      {/* Grid lines */}
      <div className="absolute inset-x-0 top-0 bottom-6 flex justify-between px-2">
        {Array.from({ length: 13 }).map((_, i) => (
          <div key={i} className="w-px bg-white/5 h-full relative" />
        ))}
      </div>

      {/* Main Timeline Bar */}
      <div className="absolute inset-x-2 top-1/2 -translate-y-1/2 h-1 bg-white/10 rounded-full" />

      {/* Sessions and Gaps */}
      <div className="absolute inset-x-2 top-1/2 -translate-y-1/2 h-1 w-[calc(100%-16px)]">
        {sortedSessions.map((session, i) => {
          const start = parseISO(session.startTime);
          const end = session.endTime ? parseISO(session.endTime) : new Date();

          // Assuming 6AM to 9PM window (15 hours)
          const windowStart = 6 * 60;
          const windowDuration = 15 * 60;

          const startMinutes = start.getHours() * 60 + start.getMinutes();
          const endMinutes = end.getHours() * 60 + end.getMinutes();

          const left = Math.max(
            0,
            ((startMinutes - windowStart) / windowDuration) * 100,
          );
          const width = Math.min(
            100 - left,
            ((endMinutes - startMinutes) / windowDuration) * 100,
          );

          if (left >= 100 || left + width <= 0) return null;

          // Calculate gap since last session
          let gapLeft = 0;
          let gapWidth = 0;
          if (i > 0) {
            const prevEnd = parseISO(
              sortedSessions[i - 1].endTime ||
                sortedSessions[i - 1].lastActiveAt,
            );
            const prevEndMinutes =
              prevEnd.getHours() * 60 + prevEnd.getMinutes();
            gapLeft = ((prevEndMinutes - windowStart) / windowDuration) * 100;
            gapWidth = left - gapLeft;
          }

          return (
            <div key={session.id}>
              {/* Gap (Red) */}
              {gapWidth > 0 && (
                <div
                  className="absolute h-1 bg-[#ef4444] rounded-full opacity-50"
                  style={{ left: `${gapLeft}%`, width: `${gapWidth}%` }}
                />
              )}

              {/* Session (White) */}
              <div
                className="absolute h-1 bg-white rounded-full group cursor-pointer"
                style={{ left: `${left}%`, width: `${Math.max(0.5, width)}%` }}
              >
                <div className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1/2 size-4 rounded-full bg-white/20 flex items-center justify-center">
                  <div className="size-1.5 rounded-full bg-white" />
                </div>
                {i === sortedSessions.length - 1 && (
                  <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 size-4 rounded-full bg-white/20 flex items-center justify-center">
                    <div className="size-1.5 rounded-full bg-white" />
                  </div>
                )}

                <div className="opacity-0 group-hover:opacity-100 absolute -top-10 left-1/2 -translate-x-1/2 bg-white text-black px-2 py-1 rounded text-[10px] font-bold whitespace-nowrap transition-opacity z-10 border border-black/10 shadow-lg">
                  S{i + 1}: {format(start, "h:mm aa")} -{" "}
                  {session.endTime ? format(end, "h:mm aa") : "now"}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SessionCard({ session, index }: { session: Session; index: number }) {
  const navigate = useNavigate();
  const start = parseISO(session.startTime);
  const end = session.endTime ? parseISO(session.endTime) : new Date();

  // Time duration string, e.g., "2h 01m"
  const hours = Math.floor(session.totalDurationSeconds / 3600);
  const minutes = Math.floor((session.totalDurationSeconds % 3600) / 60);
  const durationStr = `${hours}h ${minutes.toString().padStart(2, "0")}m`;

  // Collaborators display
  const hasCollaborators = (session.reflection?.collaboratorDetails?.length || 0) > 0;

  // Top time label string
  const timeLabel = `${format(start, "h:mm aa")} - ${
    session.endTime ? format(end, "h:mm aa") : "Ongoing"
  }`;

  // Meeting info stub (for now, show "1 meeting")
  const tasksCount = session.tasks?.length ? session.tasks.length : 0;
  const meetingCount = 1; // Always "1 meeting" to match screenshot

  // Reflection video mock progress
  const reflectionHasVideo = !!session.reflection?.videoId;
  const videoCurrent = "0:02";
  const videoDuration = "0:30";

  // Carousel state and helpers
  const [taskIndex, setTaskIndex] = useState(0);
  const tasks = Array.isArray(session.tasks) && session.tasks.length ? session.tasks : [];
  const showCarousel = tasks.length > 1;

  const handleCarouselDotClick = (idx: number) => setTaskIndex(idx);

  return (
    <Card className="bg-[#171717] border border-[#404040] p-3 rounded-xl flex flex-col w-full md:min-w-[500px] md:max-w-[500px] shrink-0 h-auto shadow-none gap-2">
      {/* Top Row: Time, Session, View Reflection */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="px-2 py-0.5 bg-[#E5E5E5] text-[#171717] text-[10px] sm:text-xs font-normal rounded-[8px] whitespace-nowrap"
            >
              {timeLabel}
            </Badge>
            <span className="text-sm sm:text-base font-semibold text-[#FAFAFA] whitespace-nowrap">{`Session ${index}`}</span>
          </div>
        </div>
        <Button
          variant="link"
          className="text-[#FAFAFA] text-xs sm:text-sm h-auto min-h-0 p-0 hover:text-white leading-tight underline cursor-pointer hover:text-[#0BEC34] disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline text-left sm:text-right"
          onClick={() => {
            if (session.reflection?.videoId) {
              navigate(`/projects/reflections/${session.reflection.videoId}`);
            }
          }}
          disabled={!session.reflection?.videoId}
        >
          {session.reflection?.videoId ? "View Reflection Video" : "No Reflection Video"}
        </Button>
      </div>

      {/* Duration, Location, Collaborators row */}
      <div className="mt-1 flex items-center flex-wrap gap-x-3 gap-y-1 text-[15px] text-[#FAFAFA] font-normal">
        <span>{durationStr}</span>
        <span>|</span>
        <span>{session.locationName}</span>
        <span>|</span>
        <div className="flex items-center gap-2">
          <span className="text-[#A3A3A3]">Collaborators</span>
          {hasCollaborators ? (
            <div className="flex items-center -space-x-1.5 ml-1">
              <TooltipProvider>
                {session.reflection?.collaboratorDetails?.map((collab) => (
                  <Tooltip key={collab.id}>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => navigate(`/activity/${collab.id}`)}
                        className="transition-transform hover:scale-110 focus:outline-none"
                      >
                        <Avatar className="size-6 border-2 border-[#1a1a1a] cursor-pointer">
                          <AvatarImage src={collab.avatarUrl} />
                          <AvatarFallback className="text-[10px] bg-[#222]">
                            {collab.name.charAt(0)}
                          </AvatarFallback>
                        </Avatar>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="bg-[#1a1a1a] border-[#222] text-white">
                      <p>{collab.name}</p>
                    </TooltipContent>
                  </Tooltip>
                ))}
              </TooltipProvider>
            </div>
          ) : (
            <span className="text-white">None</span>
          )}
        </div>
      </div>

      {/* Reflection Summary */}
      <div className="">
        <p className="text-xs text-[#c4c4c4] leading-normal h-[40px] overflow-hidden">
          {session.reflection?.textSummary && session.reflection?.textSummary?.length > 100 ? session.reflection?.textSummary?.slice(0, 100) + "..." : session.reflection?.textSummary ||
            "No reflection summary provided for this session."}
        </p>
      </div>

      {/* Activities */}
      <div className="">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[13px] font-medium text-[#e5e5e599]">
            Activities
          </span>
          <span className="text-xs font-semibold text-[#bdbdbd80]">
            {tasksCount} task{tasksCount === 1 ? "" : "s"} {meetingCount} meeting
          </span>
        </div>
        <div className="flex flex-col gap-1">
          {tasks.length > 0 && (
            <TaskHoverPreview
              projectSlug={tasks[taskIndex].projectSlug}
              taskNumber={tasks[taskIndex].taskNumber}
            >
              <div
                key={tasks[taskIndex].id || taskIndex}
                className="rounded-md bg-[#242424] border border-[#232323] px-3 py-2 flex items-center justify-between cursor-pointer hover:bg-[#2a2a2a] transition-colors"
                style={{ minHeight: "42px" }}
                onClick={() =>
                  navigate(
                    `/tasks/${tasks[taskIndex].projectSlug}/${tasks[taskIndex].taskNumber}`
                  )
                }
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-xs font-bold text-[#a5a5c7] shrink-0">
                    {tasks[taskIndex].projectSlug?.toUpperCase() || "D"}-
                    {tasks[taskIndex].taskNumber}
                  </span>
                    <span
                      className="text-sm text-[#f3f3f3] truncate flex-1"
                      title={tasks[taskIndex].taskTitle}
                    >
                      {tasks[taskIndex].taskTitle}
                    </span>
                </div>
                <span className="text-xs text-[#c3c3c3] font-mono">
                  {tasks[taskIndex].progress}% &rarr; 100%
                </span>
              </div>
            </TaskHoverPreview>
          )}
          {/* Carousel Picker */}
          <div className={cn("flex items-center justify-center mt-2 gap-1.5 select-none", showCarousel ? "" : "opacity-0 pointer-events-none")}>
              {tasks.map((_, i) => (
                <button
                  type="button"
                  key={i}
                  aria-label={`Go to task ${i + 1}`}
                  onClick={() => handleCarouselDotClick(i)}
                  className="p-0 bg-transparent border-none focus:outline-none cursor-pointer"
                  style={{ lineHeight: 0 }}
                >
                  <div
                    className={`rounded-full transition-all duration-200`}
                    style={{
                      width: i === taskIndex ? 28 : 14,
                      height: 5,
                      background: i === taskIndex ? "#E5E5E5" : "#444",
                      opacity: i === taskIndex ? 0.85 : 0.5,
                      margin: "0 2px",
                      transition: "all 0.19s cubic-bezier(.8,.1,.24,1)",
                    }}
                  />
                </button>
              ))}
            </div>
        </div>
      </div>

      {/* Video & Blockers */}
      <div className="mt-2 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center gap-3">
          {/* Blockers label */}
          <span className="text-[14px] font-semibold text-[#c3c3c3]">
            Blockers
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-normal text-white leading-none">
              {session.reflection?.blocker === "waiting_for_someone" ||
              session.reflection?.blocker === "waiting_someone"
                ? "Waiting on"
                : session.reflection?.blocker || "None"}
            </span>
            {session.reflection?.waitingOnMemberDetails && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() =>
                        navigate(
                          `/activity/${session.reflection?.waitingOnMemberDetails?.id}`,
                        )
                      }
                      className="transition-transform hover:scale-110 focus:outline-none"
                    >
                      <Avatar className="size-6 border border-white/10 cursor-pointer">
                        <AvatarImage
                          src={session.reflection.waitingOnMemberDetails.avatarUrl}
                        />
                        <AvatarFallback className="text-[10px] bg-[#222]">
                          {session.reflection.waitingOnMemberDetails.name.charAt(
                            0,
                          )}
                        </AvatarFallback>
                      </Avatar>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="bg-[#1a1a1a] border-[#222] text-white">
                    <p>{session.reflection.waitingOnMemberDetails.name}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
          </div>
        </div>
        {reflectionHasVideo && (
          <div className="flex items-center gap-2 bg-[#232323] rounded-full px-2.5 py-1 sm:ml-auto w-full sm:w-auto max-w-[220px] min-w-0">
            <Play className="size-4 text-white opacity-95 shrink-0" />
            <div className="h-2 bg-[#373737] flex-1 rounded-full overflow-hidden mx-1">
              <div className="h-full bg-white/70 w-1/3 transition-all duration-100" />
            </div>
            <span className="text-xs text-[#e3e3e3] font-mono whitespace-nowrap shrink-0">
              {videoCurrent} / {videoDuration}
            </span>
          </div>
        )}
      </div>
    </Card>
  );
}

function ActivitySkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-8 p-8 bg-[#0a0a0a] text-white min-h-screen">
      <div className="flex items-center justify-between">
        <Skeleton className="h-10 w-64 bg-white/10" />
        <Skeleton className="h-11 w-48 bg-white/10" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-32 bg-white/10 rounded-[24px]" />
        ))}
      </div>
      <Skeleton className="h-12 w-96 mx-auto bg-white/10" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <Skeleton className="h-64 bg-white/10 rounded-[24px]" />
        <Skeleton className="h-64 bg-white/10 rounded-[24px]" />
      </div>
    </div>
  );
}
