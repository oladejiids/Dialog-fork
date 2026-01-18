import type { UpdateTaskPayload } from "@/lib/tasks-api";
import type { ProjectMember, TaskView } from "@/types/tasks";
import { useDroppable } from "@dnd-kit/core";
import { Plus, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { DraggableTaskCard } from "./draggable-task-card";

export function GridStatusColumn({
  status,
  projectSlug,
  tasks,
  onUpdateTask,
  onViewTask,
  onAddTask,
  members,
  activeDragTaskId,
}: {
  status: string;
  projectSlug: string;
  tasks: TaskView[];
  onUpdateTask: (task: TaskView, payload: Partial<UpdateTaskPayload>) => void;
  onViewTask: (task: TaskView) => void;
  onAddTask: (status: string, projectSlug: string) => void;
  members: ProjectMember[];
  activeDragTaskId?: number | null;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `status:${projectSlug}:${status}`,
    data: { type: "status", status },
  });

  return (
    <div className="flex flex-col w-[320px] min-w-[320px] h-full">
      <div className="flex items-center justify-between mb-3 px-3 py-4 bg-[#1D1D1D] rounded-[4px] group/column">
        <div className="flex items-center gap-2">
          <h3 className="text-[13px] font-medium text-[#EEEFFC]">{status}</h3>
          <span className="text-[13px] text-[#858699]">{tasks.length}</span>
        </div>
        <div className="flex items-center gap-1 opacity-0 group-hover/column:opacity-100 transition-opacity">
          <button
            onClick={() => onAddTask(status, projectSlug)}
            className="p-1 hover:bg-white/5 rounded-md transition-colors"
          >
            <Plus className="h-3.5 w-3.5 text-[#71717a]" />
          </button>
          <button className="p-1 hover:bg-white/5 rounded-md transition-colors">
            <MoreHorizontal className="h-3.5 w-3.5 text-[#71717a]" />
          </button>
        </div>
      </div>

      <div
        ref={setNodeRef}
        className={cn(
          "flex-1 space-y-3 p-1 rounded-xl transition-colors min-h-[150px]",
          isOver && "bg-white/[0.02] ring-1 ring-white/10"
        )}
      >
        {tasks.map((task) => (
          <DraggableTaskCard
            key={task.id}
            task={task}
            onUpdate={(p) => onUpdateTask(task, p)}
            onView={() => onViewTask(task)}
            members={members}
            activeDragTaskId={activeDragTaskId}
            depth={0}
          />
        ))}

        {tasks.length === 0 && !isOver && (
          <div className="h-32 border-2 border-dashed border-[#27272a] rounded-xl flex items-center justify-center opacity-20">
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#71717a]">
              Empty
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
