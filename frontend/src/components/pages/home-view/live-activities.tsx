import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Filter } from "lucide-react";
import type { LiveActivity } from "./types";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function formatActivityTime(dateStr: string): string {
  const now = new Date();
  const d = new Date(dateStr);
  const diffMs = now.getTime() - d.getTime();
  const mins = Math.floor(diffMs / 60000);

  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} minute${mins !== 1 ? "s" : ""} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours !== 1 ? "s" : ""} ago`;

  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  }) + " at " + d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function LiveActivities({
  activities,
}: {
  activities: LiveActivity[];
}) {
  const [showFilter, setShowFilter] = useState(false);
  const [filterKeyword, setFilterKeyword] = useState("");

  const filtered = filterKeyword
    ? activities.filter(
        (a) =>
          a.action.toLowerCase().includes(filterKeyword.toLowerCase()) ||
          a.userName.toLowerCase().includes(filterKeyword.toLowerCase()) ||
          a.detail?.toLowerCase().includes(filterKeyword.toLowerCase()),
      )
    : activities;

  return (
    <Card className="h-full py-0 overflow-hidden">
      <CardContent className="p-4 h-full flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-foreground">
            Live activities
          </h2>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => setShowFilter(!showFilter)}
          >
            <Filter className="size-3 mr-1" />
            Filter
          </Button>
        </div>

        {showFilter && (
          <div className="mb-3">
            <input
              type="text"
              value={filterKeyword}
              onChange={(e) => setFilterKeyword(e.target.value)}
              placeholder="Filter activities..."
              className="w-full rounded-md border bg-background px-3 py-1.5 text-xs outline-none focus:ring-2 focus:ring-ring placeholder:text-muted-foreground"
            />
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide space-y-1">
          {filtered.length === 0 ? (
            <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
              No activities yet
            </div>
          ) : (
            filtered.map((activity) => (
              <div
                key={activity.id}
                className="flex items-start gap-3 py-3 border-b border-border/30 last:border-0"
              >
                <Avatar className="size-7 shrink-0 mt-0.5">
                  <AvatarImage
                    src={activity.userAvatarUrl}
                    alt={activity.userName}
                  />
                  <AvatarFallback className="text-[9px]">
                    {getInitials(activity.userName)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-sm">
                    <span className="font-medium">{activity.userName}</span>{" "}
                    <span className="text-muted-foreground">
                      {activity.action}
                    </span>
                  </p>
                  {activity.detail && (
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">
                      {activity.detail}
                    </p>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {formatActivityTime(activity.createdAt)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
