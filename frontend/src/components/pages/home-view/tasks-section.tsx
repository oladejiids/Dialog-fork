import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, Circle } from "lucide-react";
import type { TaskItem } from "./types";

function formatDueDate(dateStr?: string): {
  label: string;
  isOverdue: boolean;
  isUrgent: boolean;
} {
  if (!dateStr)
    return { label: "No due date", isOverdue: false, isUrgent: false };
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = d.getTime() - now.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 0)
    return {
      label: `Overdue by ${Math.abs(diffDays)} day${Math.abs(diffDays) !== 1 ? "s" : ""}`,
      isOverdue: true,
      isUrgent: true,
    };
  if (diffDays === 0) return { label: "Due today", isOverdue: false, isUrgent: true };
  if (diffDays === 1) return { label: "Due tomorrow", isOverdue: false, isUrgent: true };
  return {
    label: `Due in ${diffDays} days`,
    isOverdue: false,
    isUrgent: diffDays <= 3,
  };
}

export function TasksSection({ tasks }: { tasks: TaskItem[] }) {
  const navigate = useNavigate();
  const [page, setPage] = useState(0);
  const perPage = 1;

  // Sort: overdue first, then by due date
  const sorted = [...tasks].sort((a, b) => {
    const aDate = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
    const bDate = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
    return aDate - bDate;
  });

  const totalPages = Math.max(1, Math.ceil(sorted.length / perPage));
  const visible = sorted.slice(page * perPage, page * perPage + perPage);

  const dueTasks = tasks.filter((t) => {
    if (!t.dueDate) return false;
    const d = new Date(t.dueDate);
    const now = new Date();
    const diffDays = Math.ceil(
      (d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
    );
    return diffDays <= 7;
  });

  return (
    <Card className="h-full py-0 overflow-hidden">
      <CardContent className="p-4 h-full flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-foreground">Tasks</h2>
          <span className="text-xs text-muted-foreground">
            {dueTasks.length} due this week
          </span>
        </div>

        <div className="flex-1 min-h-0 space-y-3">
          {visible.length === 0 ? (
            <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
              No tasks assigned
            </div>
          ) : (
            visible.map((task) => {
              const due = formatDueDate(task.dueDate);
              return (
                <div
                  key={task.id}
                  className="p-3 rounded-lg border bg-card/50 space-y-2"
                >
                  <div className="flex items-start gap-3">
                    <Circle className="size-5 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium">{task.title}</div>
                      {task.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2 mt-1">
                          {task.description}
                        </p>
                      )}
                      <div
                        className={`text-xs mt-1 font-medium ${
                          due.isOverdue
                            ? "text-destructive"
                            : due.isUrgent
                              ? "text-amber-400"
                              : "text-muted-foreground"
                        }`}
                      >
                        {due.label}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="shrink-0"
                      onClick={() => {
                        if (task.projectSlug && task.taskNumber) {
                          navigate(
                            `/tasks/${task.projectSlug}/${task.taskNumber}`,
                          );
                        }
                      }}
                    >
                      View
                    </Button>
                  </div>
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
