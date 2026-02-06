import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function TeamReflections({ days }: { days: ReflectionDay[] }) {
  const [selectedDay, setSelectedDay] = useState<ReflectionDay | null>(null);

  return (
    <>
      <Card className="h-full py-0 overflow-hidden">
        <CardContent className="p-4 h-full flex flex-col">
          <h2 className="text-sm font-semibold text-foreground mb-3">
            Team reflections
          </h2>
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide">
            <div className="grid grid-cols-7 gap-1">
              {days.map((day) => {
                const count = day.reflections.length;
                const hasReflections = count > 0;
                return (
                  <button
                    key={day.date}
                    onClick={() => hasReflections && setSelectedDay(day)}
                    className={`group relative aspect-square rounded-md flex items-center justify-center transition-colors ${
                      hasReflections
                        ? "cursor-pointer hover:bg-muted/50"
                        : "cursor-default"
                    }`}
                    title={
                      hasReflections
                        ? `${formatDate(day.date)} - ${count} Reflection${count !== 1 ? "s" : ""}`
                        : formatDate(day.date)
                    }
                  >
                    {hasReflections ? (
                      <div className="flex flex-wrap gap-0.5 items-center justify-center p-0.5">
                        {day.reflections.slice(0, 4).map((r) => (
                          <Avatar key={r.id} className="size-4">
                            <AvatarImage src={r.avatarUrl} alt={r.userName} />
                            <AvatarFallback className="text-[6px]">
                              {getInitials(r.userName)}
                            </AvatarFallback>
                          </Avatar>
                        ))}
                      </div>
                    ) : (
                      <span className="size-2 rounded-full bg-muted" />
                    )}
                    {/* Hover tooltip */}
                    {hasReflections && (
                      <div className="hidden group-hover:block absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-1 rounded bg-popover text-popover-foreground text-[10px] shadow-lg border whitespace-nowrap z-50">
                        {formatDate(day.date)} &bull; {count} Reflection
                        {count !== 1 ? "s" : ""}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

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
              <div
                key={r.id}
                className="flex items-center gap-3 p-3 rounded-lg border hover:bg-muted/30 transition-colors cursor-pointer"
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
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
