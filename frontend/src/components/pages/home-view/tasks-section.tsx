import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Circle } from "lucide-react";
import type { TaskItem } from "./types";
import { useAuth } from "@/context/AuthContext";
import { isTerminalTaskStatus } from "@/constants/tasks";

function formatDueDate(dateStr?: string): {
  label: string;
  isOverdue: boolean;
  isUrgent: boolean;
} {
  if (!dateStr)
    return { label: "No due", isOverdue: false, isUrgent: false };
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) {
    return { label: "No due", isOverdue: false, isUrgent: false };
  }
  const now = new Date();
  const diffMs = d.getTime() - now.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 0)
    return {
      label: `${Math.abs(diffDays)}d overdue`,
      isOverdue: true,
      isUrgent: true,
    };
  if (diffDays === 0) return { label: "Today", isOverdue: false, isUrgent: true };
  if (diffDays === 1) return { label: "Tomorrow", isOverdue: false, isUrgent: true };
  return {
    label: `In ${diffDays}d`,
    isOverdue: false,
    isUrgent: diffDays <= 3,
  };
}

export function TasksSection({ tasks }: { tasks: TaskItem[] }) {
  const { profile } = useAuth();
  const navigate = useNavigate();

  const actionableTasks = useMemo(() => {
    if (!profile?.id) return [];
    return tasks.filter(
      (task) =>
        (task.assigneeIds?.includes(profile.id) ||
          task.assigneeId === profile.id) &&
        !isTerminalTaskStatus(task.status),
    );
  }, [tasks, profile?.id]);

  const rankedTasks = useMemo(() => {
    const now = Date.now();
    const taskRank = (task: TaskItem) => {
      if (!task.dueDate) {
        return { group: 2 as const, dueAt: Number.POSITIVE_INFINITY };
      }
      const dueAt = new Date(task.dueDate).getTime();
      if (!Number.isFinite(dueAt)) {
        return { group: 2 as const, dueAt: Number.POSITIVE_INFINITY };
      }
      if (dueAt < now) {
        return { group: 0 as const, dueAt };
      }
      return { group: 1 as const, dueAt };
    };

    return [...actionableTasks].sort((a, b) => {
      const aRank = taskRank(a);
      const bRank = taskRank(b);
      if (aRank.group !== bRank.group) return aRank.group - bRank.group;
      if (aRank.dueAt !== bRank.dueAt) return aRank.dueAt - bRank.dueAt;
      return a.title.localeCompare(b.title);
    });
  }, [actionableTasks]);

  const topTasks = rankedTasks.slice(0, 3);

  const dueThisWeekCount = useMemo(() => {
    const now = new Date();
    return actionableTasks.filter((task) => {
      if (!task.dueDate) return false;
      const due = new Date(task.dueDate);
      if (Number.isNaN(due.getTime())) return false;
      const diffDays = Math.ceil(
        (due.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
      );
      return diffDays >= 0 && diffDays <= 7;
    }).length;
  }, [actionableTasks]);

  return (
    <Card className="py-0 shrink-0">
      <CardContent className="p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-foreground">Tasks</h2>
          <span className="text-xs text-muted-foreground">
            {dueThisWeekCount} due this week
          </span>
        </div>

        <div className="space-y-2">
          {topTasks.length === 0 ? (
            <div className="flex items-center justify-center rounded-lg border bg-card/30 py-8 text-sm text-muted-foreground">
              No open tasks assigned
            </div>
          ) : (
            topTasks.map((task) => {
              const due = formatDueDate(task.dueDate);
              return (
                <div
                  key={task.id}
                  className="rounded-lg border bg-card/50 px-3 py-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <Circle className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start gap-2">
                        <div className="text-sm font-medium truncate">
                          {task.title}
                        </div>
                        <div
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium leading-none whitespace-nowrap ${
                            due.isOverdue
                              ? "bg-destructive/15 text-destructive"
                              : due.isUrgent
                                ? "bg-amber-500/15 text-amber-400"
                                : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {due.label}
                        </div>
                      </div>
                      {task.description && (
                        <p className="text-xs text-muted-foreground line-clamp-1">
                          {task.description}
                        </p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="shrink-0 h-7 px-2 text-xs"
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

        <div className="mt-3 pt-2 border-t">
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => navigate("/tasks")}
          >
            View all tasks
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
