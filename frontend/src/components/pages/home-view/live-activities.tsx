import { useState, useRef, useEffect, useCallback } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
  if (hours < 6) return `${hours} hour${hours !== 1 ? "s" : ""} ago`;

  // Same day → "Today at HH:MM AM"
  if (
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()
  ) {
    return (
      "Today at " +
      d.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      })
    );
  }

  return (
    d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) +
    " at " +
    d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
  );
}

export function LiveActivities({
  activities,
}: {
  activities: LiveActivity[];
}) {
  const [showFilter, setShowFilter] = useState(false);
  const [filterKeyword, setFilterKeyword] = useState("");
  const [showBottomFade, setShowBottomFade] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 20;
    setShowBottomFade(!atBottom);
  }, []);

  useEffect(() => {
    checkScroll();
  }, [checkScroll, activities]);

  const filtered = filterKeyword
    ? activities.filter(
        (a) =>
          a.action.toLowerCase().includes(filterKeyword.toLowerCase()) ||
          a.userName.toLowerCase().includes(filterKeyword.toLowerCase()) ||
          a.detail?.toLowerCase().includes(filterKeyword.toLowerCase()),
      )
    : activities;

  return (
    <div className="min-h-[210px] lg:h-full rounded-xl bg-[#111] overflow-hidden p-4 flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-white">Live activities</h2>
        <button
          onClick={() => setShowFilter(!showFilter)}
          className="px-2.5 py-1 rounded-md border border-[#333] text-[11px] text-[#888] hover:text-white hover:border-[#555] transition-colors"
        >
          Filter
        </button>
      </div>

      {showFilter && (
        <div className="mb-3">
          <input
            type="text"
            value={filterKeyword}
            onChange={(e) => setFilterKeyword(e.target.value)}
            placeholder="Filter activities..."
            className="w-full rounded-lg border border-[#333] bg-[#1a1a1a] px-3 py-1.5 text-xs text-white outline-none focus:border-[#555] placeholder:text-[#555]"
          />
        </div>
      )}

      <div className="relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={checkScroll}
          className="h-full overflow-y-auto scrollbar-hide space-y-1.5"
        >
          {filtered.length === 0 ? (
            <div className="flex items-center justify-center h-full text-sm text-[#555]">
              No activities yet
            </div>
          ) : (
            filtered.map((activity) => (
              <div
                key={activity.id}
                className="flex items-start gap-3 p-3 rounded-xl bg-[#1a1a1a]"
              >
                <Avatar className="size-7 shrink-0 mt-0.5">
                  <AvatarImage
                    src={activity.userAvatarUrl}
                    alt={activity.userName}
                  />
                  <AvatarFallback className="text-[9px] bg-[#333] text-[#aaa]">
                    {getInitials(activity.userName)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-sm">
                    <span className="font-medium text-white">
                      {activity.userName}
                    </span>{" "}
                    <span className="text-[#999]">
                      {activity.action}
                      {activity.detail && (
                        <>
                          {" "}
                          <span className="text-[#ccc]">
                            {activity.detail}
                          </span>
                        </>
                      )}
                    </span>
                  </p>
                  <span className="text-[11px] text-[#666]">
                    {formatActivityTime(activity.createdAt)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Bottom fade gradient — hidden when scrolled to bottom */}
        {showBottomFade && filtered.length > 0 && (
          <div
            className="absolute bottom-0 left-0 right-0 h-16 pointer-events-none"
            style={{
              background:
                "linear-gradient(to bottom, transparent 0%, #111 100%)",
            }}
          />
        )}
      </div>
    </div>
  );
}
