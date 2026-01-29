import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useState } from "react";
import { fetchTaskByNumber } from "@/lib/tasks-api";
import type { ApiTask } from "@/types/tasks";
import { parseTagMetadata, toStateSlug } from "./util";
import { TaskStatusIcon } from "./task-status-icon";
import { PriorityIndicator } from "./priority-indicator";
import { Skeleton } from "@/components/ui/skeleton";
import { motion } from "framer-motion";

interface TaskPopoverProps {
  children: React.ReactNode;
  projectSlug: string;
  taskNumber: number | string;
}

export function TaskPopover({
  children,
  projectSlug,
  taskNumber,
}: TaskPopoverProps) {
  const [task, setTask] = useState<ApiTask | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanNumber = String(taskNumber).replace("#", "");

  const loadTask = async () => {
    if (task) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchTaskByNumber(projectSlug, cleanNumber);
      setTask(data);
    } catch (err) {
      setError("Failed to load task preview");
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const { priority, label } = task
    ? parseTagMetadata(task.tags)
    : { priority: "", label: "" };

  return (
    <Popover onOpenChange={(open) => open && loadTask()}>
      <PopoverTrigger asChild>
        <span className="cursor-help transition-colors hover:text-white font-mono bg-white/[0.03] px-1.5 py-0.5 rounded decoration-dotted underline underline-offset-4 decoration-white/20">
          {children}
        </span>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0 bg-[#1A1B1E] border-white/10 shadow-2xl overflow-hidden rounded-xl">
        {isLoading ? (
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-4 rounded-full bg-white/5" />
              <Skeleton className="h-3 w-12 bg-white/5" />
            </div>
            <Skeleton className="h-5 w-full bg-white/5" />
            <div className="flex gap-4">
              <Skeleton className="h-3 w-20 bg-white/5" />
              <Skeleton className="h-3 w-20 bg-white/5" />
            </div>
            <div className="pt-2">
              <Skeleton className="h-1.5 w-full bg-white/5" />
            </div>
          </div>
        ) : error ? (
          <div className="p-4 text-xs text-red-400 bg-red-400/5">{error}</div>
        ) : task ? (
          <div className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TaskStatusIcon
                  stateSlug={toStateSlug(task.state)}
                  className="h-4 w-4"
                />
                <span className="text-[11px] font-mono text-[#858699]">
                  {projectSlug.toUpperCase().slice(0, 2)}-{task.number}
                </span>
              </div>
              {label && (
                <span className="bg-[#0A0A0A] border border-[#404040] text-[#EEEFFC] px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider">
                  {label}
                </span>
              )}
            </div>

            <h4 className="text-[15px] font-semibold text-[#EEEFFC] leading-tight">
              {task.title}
            </h4>

            <div className="flex items-center gap-6">
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-[#52526F] font-bold">
                  Status
                </span>
                <span className="text-xs text-[#EEEFFC] font-medium">
                  {task.state}
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-[#52526F] font-bold">
                  Priority
                </span>
                <div className="flex items-center gap-2">
                  <PriorityIndicator priority={priority} />
                  <span className="text-xs text-[#EEEFFC] capitalize">
                    {priority}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#858699]">Progress</span>
                <span className="text-[#EEEFFC] font-mono">
                  {Math.round(task.progress)}%
                </span>
              </div>
              <div className="h-1.5 w-full bg-white/[0.05] rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${task.progress}%` }}
                  transition={{ duration: 0.5, ease: "easeOut" }}
                  className="h-full bg-white opacity-60 shadow-[0_0_8px_rgba(255,255,255,0.2)]"
                />
              </div>
            </div>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
