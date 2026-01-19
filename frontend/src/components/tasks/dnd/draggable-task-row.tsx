import type { UpdateTaskPayload } from "@/lib/tasks-api";
import { cn } from "@/lib/utils";
import type { ProjectMember, TaskView } from "@/types/tasks";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import {
  CalendarIcon,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  GripVertical,
} from "lucide-react";
import {
  InlineAssigneeEdit,
  InlineLabelEdit,
  InlinePriorityEdit,
  InlineStatusEdit,
  InlineTitleEdit,
} from "../inline-edit";
import { composeTags } from "../util";
import { format } from "date-fns";
import { TaskActionsDropdown } from "../task-actions-dropdown";
import { MAX_SUBTASK_DEPTH } from "@/constants/tasks";

function onSaveTitle(
  val: string,
  task: TaskView,
  onUpdate: (p: Partial<UpdateTaskPayload>) => void,
) {
  if (val.trim() && val !== task.title) {
    onUpdate({ title: val.trim() });
  }
}

function handleToggleAssignee(
  id: string,
  checked: boolean,
  task: TaskView,
  onUpdate: (p: Partial<UpdateTaskPayload>) => void,
) {
  const nextIds = new Set(task.assigneeIds);
  if (checked) nextIds.add(id);
  else nextIds.delete(id);
  onUpdate({ assignees: Array.from(nextIds) });
}

export function DraggableTaskRow({
  task,
  onUpdate,
  onDelete,
  onView,
  onDuplicate,
  onCreateSubtask,
  members,
  depth = 0,
  activeDragTaskId,
  isLast,
  isCollapsed,
  onToggleCollapse,
}: {
  task: TaskView;
  onUpdate: (payload: Partial<UpdateTaskPayload>) => void;
  onDelete: () => void;
  onView: () => void;
  onDuplicate: () => void;
  onCreateSubtask: () => void;
  members: ProjectMember[];
  depth?: number;
  activeDragTaskId?: number | null;
  isLast?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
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
    disabled: depth > 0 || activeDragTaskId === task.id, // Only root tasks can be targets, and not itself
    data: { type: "nest", task },
  });

  // Combine refs
  const setNodeRef = (node: HTMLElement | null) => {
    setDragRef(node);
    setDropRef(node);
  };

  return (
    <div className={`${isLast ? "" : "border-b border-[#212234]"}`}>
      <div
        ref={setNodeRef}
        className={cn(
          "group flex items-center gap-2 sm:gap-3 py-2.5 hover:bg-white/[0.02] transition-all px-4 relative",
          isDragging && "opacity-30",
          isOver && "bg-primary/10 ring-1 ring-primary/30 rounded-lg",
          depth > 0 && "ml-6 sm:ml-8",
        )}
      >
        <div
          {...attributes}
          {...listeners}
          className="cursor-grab active:cursor-grabbing opacity-30 sm:opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <GripVertical className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-muted-foreground/40" />
        </div>

        <div
          title={task.displayId}
          className="flex items-center gap-1.5 w-16 sm:w-20"
        >
          {task.hasChildren && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse?.();
              }}
              className="p-0.5 hover:bg-white/10 rounded transition-colors"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5 text-[#858699]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#858699]" />
              )}
            </button>
          )}
          {!task.hasChildren && depth === 0 && <div className="w-5" />}
          <span className="text-[12px] sm:text-[13px] font-mono text-[#858699] tabular-nums truncate">
            {task.displayId}
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2">
          <InlineStatusEdit
            state={task.state}
            onSave={(val) => onUpdate({ state: val })}
          />

          <InlineLabelEdit
            label={task.label}
            onSave={(val) =>
              onUpdate({
                tags: composeTags(val, task.priority, task.otherTags),
              })
            }
          />
        </div>

        <div className="flex-1 min-w-0 overflow-x-hidden">
          <InlineTitleEdit
            value={task.title}
            onSave={(val) => onSaveTitle(val, task, onUpdate)}
          />
        </div>

        <div className="hidden md:flex items-center gap-3">
          {task.dueDate && (
            <div className="flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500/80 border border-amber-500/20">
              <CalendarIcon className="h-3 w-3" />
              <span className="text-[10px] font-medium">
                {format(new Date(task.dueDate), "MMM d")}
              </span>
            </div>
          )}
          {task.dependencies.length > 0 && (
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500/80 border border-blue-500/20">
              <CornerDownRight className="h-3 w-3" />
              <span className="text-[10px] font-bold">
                {task.dependencies.length}
              </span>
            </div>
          )}
          <InlinePriorityEdit
            priority={task.priority}
            onSave={(val) =>
              onUpdate({ tags: composeTags(task.label, val, task.otherTags) })
            }
          />
          <span className="text-[11px] text-[#858699] whitespace-nowrap min-w-[100px] text-right">
            {format(new Date(task.updatedAt), "MMM d, hh:mm aa")}
          </span>
        </div>
        <InlineAssigneeEdit
          task={task}
          members={members}
          onToggle={(id, checked) =>
            handleToggleAssignee(id, checked, task, onUpdate)
          }
        />
        <TaskActionsDropdown
          onView={onView}
          onEdit={onView}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          onCreateSubtask={onCreateSubtask}
          canHaveSubtask={depth < MAX_SUBTASK_DEPTH}
        />
      </div>
    </div>
  );
}
