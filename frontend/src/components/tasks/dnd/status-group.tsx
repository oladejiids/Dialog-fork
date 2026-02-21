import type { UpdateTaskPayload } from "@/lib/tasks-api";
import type { ProjectMember, TaskView } from "@/types/tasks";
import { useDroppable } from "@dnd-kit/core";
import { toStateSlug } from "../util";
import { TaskStatusIcon } from "../task-status-icon";
import { Plus } from "lucide-react";
import { DraggableTaskRow } from "./draggable-task-row";
import { cn } from "@/lib/utils";

export function StatusGroup({
  status,
  projectSlug,
  tasks,
  onUpdateTask,
  onDeleteTask,
  onViewTask,
  onDuplicateTask,
  onCreateSubtask,
  onAddTask,
  members,
  activeDragTaskId,
  collapsedTasks,
  onToggleCollapse,
}: {
  status: string;
  projectSlug: string;
  tasks: TaskView[];
  onUpdateTask: (task: TaskView, payload: Partial<UpdateTaskPayload>) => void;
  onDeleteTask: (task: TaskView) => void;
  onViewTask: (task: TaskView) => void;
  onDuplicateTask: (task: TaskView) => void;
  onCreateSubtask: (task: TaskView) => void;
  onAddTask: (status: string, projectSlug: string) => void;
  members: ProjectMember[];
  activeDragTaskId?: number | null;
  collapsedTasks?: Set<number>;
  onToggleCollapse?: (taskId: number) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `status:${projectSlug}:${status}`,
    data: { type: "status", status },
  });

  return (
    <div className="space-y-1 bg-[#191919] p-1 rounded-lg">
      <div className="flex items-center justify-between group/status px-4 py-3 bg-[#1D1D1D] rounded-lg">
        <div className="flex items-center gap-2">
          <TaskStatusIcon stateSlug={toStateSlug(status)} className="h-4 w-4" />
          <h3 className="text-sm font-semibold text-[#D9D9D9]">{status}</h3>
          <span className="text-xs text-[#D2D3E0] font-mono">
            {tasks.length}
          </span>
        </div>
        <button
          onClick={() => onAddTask(status, projectSlug)}
          className="h-6 w-6 flex items-center justify-center rounded hover:bg-white/10 opacity-0 group-hover/status:opacity-100 transition-opacity"
        >
          <Plus className="h-4 w-4 text-slate-400" />
        </button>
      </div>

      <div
        ref={setNodeRef}
        className={cn(
          "overflow-hidden transition-colors min-h-[40px]",
          isOver && "bg-primary/5 border-primary/20 ring-1 ring-primary/10",
        )}
      >
        {tasks.map((task, index) => (
          <div key={task.id}>
            <DraggableTaskRow
              task={task}
              onUpdate={(p) => onUpdateTask(task, p)}
              onDelete={() => onDeleteTask(task)}
              onView={() => onViewTask(task)}
              onDuplicate={() => onDuplicateTask(task)}
              onCreateSubtask={() => onCreateSubtask(task)}
              members={members}
              depth={0}
              activeDragTaskId={activeDragTaskId}
              isLast={index === tasks.length - 1 && !task.hasChildren}
              isCollapsed={collapsedTasks?.has(task.id)}
              onToggleCollapse={() => onToggleCollapse?.(task.id)}
            />
            {!collapsedTasks?.has(task.id) &&
              task.children.map((child, childIndex) => (
                <DraggableTaskRow
                  key={child.id}
                  task={child}
                  onUpdate={(p) => onUpdateTask(child, p)}
                  onDelete={() => onDeleteTask(child)}
                  onView={() => onViewTask(child)}
                  onDuplicate={() => onDuplicateTask(child)}
                  onCreateSubtask={() => onCreateSubtask(child)}
                  members={members}
                  depth={1}
                  activeDragTaskId={activeDragTaskId}
                  isLast={
                    index === tasks.length - 1 &&
                    childIndex === task.children.length - 1
                  }
                />
              ))}
          </div>
        ))}
        {tasks.length === 0 && (
          <div className="py-8 text-center text-[11px] text-slate-600 uppercase tracking-widest">
            No tasks in this section
          </div>
        )}
      </div>
    </div>
  );
}
