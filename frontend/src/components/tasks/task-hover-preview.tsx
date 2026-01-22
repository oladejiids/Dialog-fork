import * as React from "react";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import { fetchTaskByNumber } from "@/lib/tasks-api";
import type { ApiTask } from "@/types/tasks";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface TaskHoverPreviewProps {
  projectSlug: string;
  taskNumber: number;
  children: React.ReactNode;
}

export function TaskHoverPreview({
  projectSlug,
  taskNumber,
  children,
}: TaskHoverPreviewProps) {
  const [task, setTask] = React.useState<ApiTask | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [isOpen, setIsOpen] = React.useState(false);

  const fetchTask = React.useCallback(async () => {
    if (task || loading) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTaskByNumber(projectSlug, taskNumber);
      setTask(data);
    } catch (err: any) {
      setError(err.message || "Failed to load task");
    } finally {
      setLoading(false);
    }
  }, [projectSlug, taskNumber, task, loading]);

  React.useEffect(() => {
    if (isOpen) {
      fetchTask();
    }
  }, [isOpen, fetchTask]);

  return (
    <HoverCard open={isOpen} onOpenChange={setIsOpen}>
      <HoverCardTrigger asChild>{children}</HoverCardTrigger>
      <HoverCardContent className="w-80 bg-[#171717] border-[#262626] text-white p-4">
        {loading ? (
          <div className="flex items-center justify-center py-4">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="text-xs text-destructive">{error}</div>
        ) : task ? (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-[#a5a5c7] uppercase">
                  {task.projectSlug}-{task.number}
                </span>
                <h4 className="text-sm font-semibold leading-tight text-[#f3f3f3]">
                  {task.title}
                </h4>
              </div>
              <Badge variant="outline" className="bg-white/5 text-[10px] px-1.5 py-0 border-white/10 shrink-0">
                {task.state}
              </Badge>
            </div>
            
            {task.description && (
              <p className="text-xs text-[#c3c3c3] line-clamp-3 leading-relaxed">
                {task.description}
              </p>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-white/5">
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-24 bg-white/10 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-white opacity-70 transition-all" 
                    style={{ width: `${task.progress}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono text-[#c3c3c3]">
                  {task.progress}%
                </span>
              </div>
              <span className="text-[10px] text-white/40">
                Updated {new Date(task.updatedAt).toLocaleDateString()}
              </span>
            </div>
          </div>
        ) : null}
      </HoverCardContent>
    </HoverCard>
  );
}
