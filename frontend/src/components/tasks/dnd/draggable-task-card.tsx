import type { UpdateTaskPayload } from "@/lib/tasks-api";
import { cn } from "@/lib/utils";
import type { ProjectMember, TaskView } from "@/types/tasks";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { motion } from "framer-motion";
import { UserIcon as User } from "../../ui/user";

export function DraggableTaskCard({
  task,
  onUpdate: _onUpdate, // prefixed with _ to show it's intended for future but unused for now
  onView,
  members: _members,
  activeDragTaskId,
  depth = 0,
}: {
  task: TaskView;
  onUpdate: (payload: Partial<UpdateTaskPayload>) => void;
  onView: () => void;
  members: ProjectMember[];
  activeDragTaskId?: number | null;
  depth?: number;
}) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: task.id,
    data: { type: "task", task },
  });

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `nest:${task.id}`,
    disabled: depth > 0 || activeDragTaskId === task.id,
    data: { type: "nest", task },
  });

  // Combine refs
  const setNodeRef = (node: HTMLElement | null) => {
    setDragRef(node);
    setDropRef(node);
  };

  const assignee = task.assignees[0];

  const truncateText = (text: string, length: number) => {
    if (text.length > length) {
      return text.substring(0, length) + "...";
    }
    return text;
  };

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={onView}
      className={cn(
        "group bg-[#191919] border border-[#232323] rounded-[4px] p-4 cursor-grab active:cursor-grabbing hover:border-white/20 transition-all shadow-sm",
        isDragging && "opacity-30",
        isOver && "ring-2 ring-white/20 bg-white/[0.02]"
      )}
    >
      <div className="flex items-center justify-between pointer-events-none mb-1">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[#858699]">{task.displayId}</span>
          {task.label && (
            <span className="bg-[#0A0A0A] border border-[#404040] text-[#e5e5e5] px-1.5 py-[3px] rounded-md text-xs font-medium capitalize tracking-wider">
              {task.label === "ui" ? "UI" : task.label}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {assignee ? (
            <div
              className="h-5 w-5 rounded-full bg-[#27272a] flex items-center justify-center border border-white/5 overflow-hidden"
              title={assignee.name}
            >
              {assignee.avatarUrl ? (
                <img
                  src={assignee.avatarUrl}
                  alt={assignee.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-[10px] font-bold text-[#71717a]">
                  {assignee.initials}
                </span>
              )}
            </div>
          ) : (
            <User className="h-5 w-5" />
          )}
        </div>
      </div>

      <h4 className="text-[13px] font-medium text-[#EEEFFC] pointer-events-none mb-1 max-w-[200px] leading-snug min-h-8">
        {truncateText(task.title, 60)}
      </h4>

      <div className="flex items-center gap-3 pt-1 pointer-events-none">
        <div className="flex-1 bg-white/5 h-1.5 rounded-full overflow-hidden relative max-w-[160px]">
          <motion.div
            initial={{ width: 0 }}
            whileInView={{ width: `${task.progress}%` }}
            transition={{ duration: 0.5 }}
            className="absolute left-0 top-0 h-full bg-white rounded-full opacity-60"
          />
        </div>
        <span className="text-[10px] font-mono text-[#71717a] w-8">
          {Math.round(task.progress)}%
        </span>
      </div>
    </div>
  );
}
