import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import type { Meeting } from "./types";

function formatMeetingTime(dateStr: string): {
  date: string;
  time: string;
  relative: string;
} {
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = d.getTime() - now.getTime();
  const diffMins = Math.round(diffMs / 60000);

  const date = d.toLocaleDateString("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  const time = d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  let relative: string;
  if (diffMins < 0) {
    relative = "Started";
  } else if (diffMins < 60) {
    relative = `Starts in ${diffMins} minutes`;
  } else if (diffMins < 1440) {
    const hours = Math.floor(diffMins / 60);
    relative = `Starts in ${hours}h`;
  } else {
    const days = Math.floor(diffMins / 1440);
    relative = `In ${days} day${days !== 1 ? "s" : ""}`;
  }

  return { date, time, relative };
}

function formatEndTime(
  startStr: string,
  endStr?: string,
  tz?: string,
): string {
  if (!endStr) return "";
  const start = new Date(startStr);
  const end = new Date(endStr);
  const startTime = start.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const endTime = end.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const tzLabel = tz ? ` (${tz})` : "";
  return `${startTime} → ${endTime}${tzLabel}`;
}

export function UpcomingMeetings({ meetings }: { meetings: Meeting[] }) {
  const navigate = useNavigate();
  const [page, setPage] = useState(0);
  const perPage = 2;
  const upcoming = meetings
    .filter((m) => !m.isActive)
    .sort(
      (a, b) =>
        new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
    );
  const totalPages = Math.max(1, Math.ceil(upcoming.length / perPage));
  const visible = upcoming.slice(page * perPage, page * perPage + perPage);

  return (
    <Card className="h-full py-0 overflow-hidden">
      <CardContent className="p-4 h-full flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-foreground">
            Upcoming meetings
          </h2>
          <span className="text-xs text-muted-foreground">
            {upcoming.length} this week
          </span>
        </div>

        <div className="flex-1 min-h-0 space-y-3">
          {visible.length === 0 ? (
            <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
              No upcoming meetings
            </div>
          ) : (
            visible.map((meeting) => {
              const { date, relative } = formatMeetingTime(
                meeting.scheduledAt,
              );
              const timeRange = formatEndTime(
                meeting.scheduledAt,
                meeting.endTime,
                meeting.timezone,
              );
              return (
                <div
                  key={meeting.id}
                  className="flex items-center gap-3 p-3 rounded-lg border bg-card/50"
                >
                  <div className="flex items-center justify-center size-10 rounded-lg bg-muted">
                    <Calendar className="size-5 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">
                      {meeting.title}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {date}{" "}
                      <span className="font-semibold text-foreground">
                        {relative}
                      </span>
                    </div>
                    {timeRange && (
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {timeRange}
                      </div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="shrink-0"
                    onClick={() =>
                      meeting.meetingCode &&
                      navigate(`/live-call/${meeting.meetingCode}`)
                    }
                    disabled={!meeting.meetingCode}
                  >
                    Join
                  </Button>
                </div>
              );
            })
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 mt-3 pt-2 border-t">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="p-1 rounded hover:bg-muted disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </button>
            <div className="flex gap-1">
              {Array.from({ length: totalPages }).map((_, i) => (
                <span
                  key={i}
                  className={`size-1.5 rounded-full transition-colors ${
                    i === page ? "bg-foreground" : "bg-muted-foreground/30"
                  }`}
                />
              ))}
            </div>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page === totalPages - 1}
              className="p-1 rounded hover:bg-muted disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
