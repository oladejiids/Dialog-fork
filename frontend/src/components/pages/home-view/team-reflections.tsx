import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ReflectionDay } from "./types";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

// Fixed rotations so cards fan out like stacked files/folders
const ROTATIONS = [-18, 12, -8, 22, -14, 6];

function ReflectionStack({ day }: { day: ReflectionDay }) {
  const count = day.reflections.length;

  if (count === 0) {
    return <span className="size-2 rounded-full bg-[#333]" />;
  }

  const shown = day.reflections.slice(0, 4);

  return (
    <div className="relative w-8 h-10">
      {shown.map((r, i) => (
        <div
          key={r.id}
          className="absolute top-1/2 left-1/2 w-6 h-8 rounded-sm overflow-hidden border border-[#222] shadow-sm bg-slate-700"
          style={{
            transform: `translate(-50%, -50%) rotate(${ROTATIONS[i % ROTATIONS.length]}deg)`,
            zIndex: i,
          }}
        >
          {r.avatarUrl ? (
            <img
              src={r.avatarUrl}
              alt={r.userName}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[7px] text-white font-medium bg-slate-600">
              {getInitials(r.userName)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function TeamReflections({ days }: { days: ReflectionDay[] }) {
  const navigate = useNavigate();
  const [selectedDay, setSelectedDay] = useState<ReflectionDay | null>(null);

  return (
    <>
      <div className="h-full rounded-xl bg-[#111] overflow-hidden p-4 flex flex-col">
        <h2 className="text-sm font-semibold text-white mb-3">
          Team reflections
        </h2>
        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide">
          <div className="grid grid-cols-6 sm:grid-cols-7 gap-y-2 gap-x-1">
            {days.map((day) => {
              const count = day.reflections.length;
              const hasReflections = count > 0;
              return (
                <Tooltip key={day.date}>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => hasReflections && setSelectedDay(day)}
                      className={`relative flex items-center justify-center py-1 rounded-md transition-colors ${
                        hasReflections
                          ? "cursor-pointer hover:bg-white/5"
                          : "cursor-default"
                      }`}
                    >
                      <ReflectionStack day={day} />
                    </button>
                  </TooltipTrigger>
                  {hasReflections && (
                    <TooltipContent
                      side="bottom"
                      sideOffset={4}
                      className="px-3 py-1.5 rounded-lg bg-white text-[#111] text-[11px] font-medium shadow-xl border-none"
                    >
                      {formatDate(day.date)} &bull; {count} Reflection
                      {count !== 1 ? "s" : ""}
                    </TooltipContent>
                  )}
                </Tooltip>
              );
            })}
          </div>
        </div>
      </div>

      {/* Reflections detail modal */}
      <Dialog
        open={!!selectedDay}
        onOpenChange={(open) => !open && setSelectedDay(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Reflections &ndash;{" "}
              {selectedDay ? formatDate(selectedDay.date) : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto">
            {selectedDay?.reflections.map((r) => (
              <button
                type="button"
                key={r.id}
                className="w-full flex items-center gap-3 p-3 rounded-lg border hover:bg-muted/30 transition-colors cursor-pointer text-left"
                onClick={() => {
                  const date = selectedDay?.date;
                  if (!date) return;
                  setSelectedDay(null);
                  navigate(`/activity/${r.userId}?date=${encodeURIComponent(date)}`);
                }}
              >
                <Avatar className="size-9">
                  <AvatarImage src={r.avatarUrl} alt={r.userName} />
                  <AvatarFallback>{getInitials(r.userName)}</AvatarFallback>
                </Avatar>
                <div>
                  <div className="text-sm font-medium">{r.userName}</div>
                  <div className="text-xs text-muted-foreground">
                    View reflection
                  </div>
                </div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
