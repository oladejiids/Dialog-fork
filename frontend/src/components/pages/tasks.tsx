import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
  useRef,
} from "react";
import { useAuth } from "@/context/AuthContext";
import {
  DndContext,
  DragOverlay,
  useDraggable,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
} from "@dnd-kit/core";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  Copy,
  Eye,
  Flag,
  GripVertical,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Check,
  Tag,
  User,
  BarChart2,
  Paperclip,
  X,
  Calendar as CalendarIcon,
  CornerDownRight,
  Tags,
  SquarePlus,
} from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { motion } from "framer-motion";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuPortal,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { apiUrl } from "@/lib/api";
import {
  createTask,
  deleteTask,
  fetchProjectMembers,
  fetchTasks,
  updateTask,
  type CreateTaskPayload,
} from "@/lib/tasks-api";
import type { ApiTask, ProjectMember } from "@/types/tasks";

// --- Types ---

type ProjectOption = {
  slug: string;
  name: string;
};

type TaskAssigneeView = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  initials: string;
};

type TaskView = {
  id: number;
  key: string;
  displayId: string;
  projectSlug: string;
  projectName: string;
  number: number;
  title: string;
  description: string;
  state: string;
  stateSlug: string;
  progress: number;
  priority: string;
  label: string;
  otherTags: string[];
  assigneeIds: string[];
  assignees: TaskAssigneeView[];
  dueDate: string | null;
  dependencies: number[];
  updatedAt: string;
  raw: ApiTask;
  parentTaskId: number | null;
  children: TaskView[];
  hasChildren: boolean;
  depth: number;
};

type ProjectGroup = {
  slug: string;
  name: string;
  tasks: TaskView[];
  total: number;
  active: number;
  completed: number;
  blocked: number;
  averageProgress: number;
};

type TaskFormState = {
  projectSlug: string;
  title: string;
  description: string;
  state: string;
  priority: string;
  label: string;
  progress: number;
  assignees: string[];
  otherTags: string[];
  parentTaskNumber: number | null;
  dueDate: string | null;
  dependencies: number[];
  subTasks: LocalSubTask[];
};

type LocalSubTask = {
  title: string;
  description: string;
  priority: string;
  label: string;
  assignees: string[];
};

// --- Constants ---

const MAX_SUBTASK_DEPTH = 1;

const STATUS_PRESETS = [
  "Backlog",
  "Todo",
  "In Progress",
  "Review",
  "Blocked",
  "Done",
  "Canceled",
];

const PRIORITY_OPTIONS = [
  { value: "high", label: "High", color: "text-rose-500" },
  { value: "medium", label: "Medium", color: "text-amber-500" },
  { value: "low", label: "Low", color: "text-slate-400" },
];

const LABEL_OPTIONS = [
  { value: "feature", label: "Feature" },
  { value: "bug", label: "Bug" },
  { value: "documentation", label: "Documentation" },
  { value: "improvement", label: "Improvement" },
  { value: "ui", label: "UI" },
  { value: "research", label: "Research" },
  { value: "design", label: "Design" },
  { value: "maintenance", label: "Maintenance" },
  { value: "cleanup", label: "Cleanup" },
];

const PRIORITY_FALLBACK = "medium";
const LABEL_FALLBACK = "feature";

// --- Utilities ---

function toStateSlug(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "-");
}

function parseTagMetadata(tags?: string[] | null) {
  let priority = PRIORITY_FALLBACK;
  let label = LABEL_FALLBACK;
  const otherTags: string[] = [];
  if (tags) {
    for (const tag of tags) {
      const low = tag.toLowerCase();
      if (low.startsWith("priority:")) priority = low.split(":")[1] || priority;
      else if (low.startsWith("label:")) label = low.split(":")[1] || label;
      else otherTags.push(tag);
    }
  }
  return { priority, label, otherTags };
}

function composeTags(label: string, priority: string, otherTags: string[]) {
  const tags = [...otherTags];
  if (label) tags.push(`label:${label.toLowerCase()}`);
  if (priority) tags.push(`priority:${priority.toLowerCase()}`);
  return tags;
}

function initialsFromName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0][0]?.toUpperCase() ?? "?";
  return (
    (parts[0][0] ?? "") + (parts[parts.length - 1][0] ?? "")
  ).toUpperCase();
}

function projectCodeFromName(name: string, slug: string) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase())
    .join("");
  if (letters.length >= 2) return letters;
  return (
    slug
      .split(/[-_]/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase())
      .join("") || "TASK"
  );
}

function buildTaskView(
  task: ApiTask,
  projectName: string,
  membersMap: Record<string, ProjectMember[]>,
  depth = 0
): TaskView {
  const { priority, label, otherTags } = parseTagMetadata(task.tags);
  const members = membersMap[task.projectSlug] || [];
  const memberLookup = new Map(members.map((m) => [m.userId, m]));

  const assignees: TaskAssigneeView[] = (task.assignees || []).map((a) => {
    const m = memberLookup.get(a.userId);
    const name = m?.name || a.userName || a.userId;
    return {
      id: a.userId,
      name,
      email: m?.email || a.userEmail || "",
      avatarUrl:
        m?.avatarUrl ||
        `https://www.gravatar.com/avatar/${a.userId}?d=identicon`,
      initials: initialsFromName(name),
    };
  });

  return {
    id: task.id,
    key: String(task.id),
    displayId: `${projectCodeFromName(projectName, task.projectSlug)}-${String(
      task.number
    ).padStart(3, "0")}`,
    projectSlug: task.projectSlug,
    projectName,
    number: task.number,
    title: task.title,
    description: task.description || "",
    state: task.state,
    stateSlug: toStateSlug(task.state),
    progress: task.progress,
    priority,
    label,
    otherTags,
    assigneeIds: assignees.map((a) => a.id),
    assignees,
    dueDate: task.dueDate || null,
    dependencies: task.dependencies || [],
    updatedAt: task.updatedAt,
    raw: task,
    parentTaskId: task.parentTaskId || null,
    children: (task.children || []).map((c) =>
      buildTaskView(c, projectName, membersMap, depth + 1)
    ),
    hasChildren: (task.children || []).length > 0,
    depth,
  };
}

// --- Components ---

function TaskStatusIcon({
  stateSlug,
  className,
}: {
  stateSlug: string;
  className?: string;
}) {
  switch (stateSlug) {
    case "done":
      return <CheckCircle2 className={cn("text-emerald-500", className)} />;
    case "canceled":
      return (
        <Circle className={cn("text-muted-foreground opacity-50", className)} />
      );
    case "blocked":
      return <AlertTriangle className={cn("text-rose-500", className)} />;
    case "in-progress":
      return <CircleDot className={cn("text-amber-500", className)} />;
    default:
      return <Circle className={cn("text-[#E2E2E2]", className)} />;
  }
}

function InlineTitleEdit({
  value,
  onSave,
}: {
  value: string;
  onSave: (val: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  if (editing) {
    return (
      <Input
        ref={inputRef}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (val !== value) onSave(val);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            setEditing(false);
            if (val !== value) onSave(val);
          } else if (e.key === "Escape") {
            setVal(value);
            setEditing(false);
          }
        }}
        className="h-7 py-0 px-1 text-sm bg-transparent border-none focus-visible:ring-1 focus-visible:ring-primary/50"
      />
    );
  }

  return (
    <button
      onClick={() => setEditing(true)}
      className="text-sm font-medium hover:text-primary transition-colors text-left truncate"
    >
      {value}
    </button>
  );
}

function InlineStatusEdit({
  state,
  onSave,
}: {
  state: string;
  onSave: (val: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-1.5 hover:bg-white/5 px-2 py-0.5 rounded transition-colors">
          <TaskStatusIcon
            stateSlug={toStateSlug(state)}
            className="h-3.5 w-3.5"
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {STATUS_PRESETS.map((s) => (
          <DropdownMenuItem key={s} onSelect={() => onSave(s)}>
            <div className="flex items-center gap-2">
              <TaskStatusIcon
                stateSlug={toStateSlug(s)}
                className="h-3.5 w-3.5"
              />
              <span>{s}</span>
              {s === state && <Check className="h-3.5 w-3.5 ml-auto" />}
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function InlineLabelEdit({
  label,
  onSave,
}: {
  label: string;
  onSave: (val: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Badge
          variant="outline"
          className="text-xs uppercase font-bold tracking-tight bg-[#0A0A0A] border-[#404040] white/10 hover:bg-white/10 cursor-pointer rounded-md"
        >
          {label}
        </Badge>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {LABEL_OPTIONS.map((opt) => (
          <DropdownMenuItem key={opt.value} onSelect={() => onSave(opt.value)}>
            {opt.label}
            {opt.value === label && <Check className="h-3.5 w-3.5 ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function InlineAssigneeEdit({
  task,
  members,
  onToggle,
}: {
  task: TaskView;
  members: ProjectMember[];
  onToggle: (id: string, checked: boolean) => void;
}) {
  const assignedIds = new Set(task.assigneeIds);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <div className="flex -space-x-1.5 cursor-pointer hover:opacity-80 transition-opacity">
          {task.assignees.length > 0 ? (
            task.assignees.map((a) => (
              <Avatar
                key={a.id}
                className="h-5 w-5 border border-background ring-1 ring-border/50"
              >
                <AvatarImage src={a.avatarUrl} />
                <AvatarFallback className="text-[8px]">
                  {a.initials}
                </AvatarFallback>
              </Avatar>
            ))
          ) : (
            <div className="h-5 w-5 rounded-full border border-dashed border-muted-foreground/30 flex items-center justify-center">
              <UserPlus className="h-2.5 w-2.5 text-muted-foreground/50" />
            </div>
          )}
        </div>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" align="end">
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase text-muted-foreground px-2 mb-1">
            Assignees
          </p>
          {members.map((m) => (
            <div
              key={m.userId}
              className="flex items-center gap-2 px-2 py-1.5 hover:bg-muted rounded-md cursor-pointer transition-colors"
              onClick={() => onToggle(m.userId, !assignedIds.has(m.userId))}
            >
              <Avatar className="h-5 w-5">
                <AvatarImage src={m.avatarUrl} />
                <AvatarFallback className="text-[8px]">
                  {initialsFromName(m.name || m.userName || m.userId)}
                </AvatarFallback>
              </Avatar>
              <span className="text-xs flex-1 truncate">
                {m.name || m.userName || m.userId}
              </span>
              {assignedIds.has(m.userId) && (
                <Check className="h-3 w-3 text-primary" />
              )}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function DraggableTaskRow({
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
          "group flex items-center gap-3 py-2 hover:bg-white/[0.02] transition-all px-2 md:px-4 relative",
          isDragging && "opacity-30",
          isOver && "bg-primary/10 ring-1 ring-primary/30 rounded-lg",
          depth > 0 && "ml-8"
        )}
      >
        <div
          {...attributes}
          {...listeners}
          className="cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <GripVertical className="h-4 w-4 text-muted-foreground/40" />
        </div>

        <div className="w-12 text-[13px] font-mono text-[#858699] tabular-nums truncate">
          {task.displayId}
        </div>

        <InlineStatusEdit
          state={task.state}
          onSave={(val) => onUpdate({ state: val })}
        />

        <InlineLabelEdit
          label={task.label}
          onSave={(val) =>
            onUpdate({ tags: composeTags(val, task.priority, task.otherTags) })
          }
        />

        <div className="flex-1 min-w-0">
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
          <span className="text-[11px] text-[#858699] whitespace-nowrap">
            {format(new Date(task.updatedAt), "MMM d, hh:mm aa")}
          </span>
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
    </div>
  );
}

function TaskActionsDropdown({
  onView,
  onEdit,
  onDuplicate,
  onDelete,
  onCreateSubtask,
  canHaveSubtask,
}: {
  onView: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onCreateSubtask: () => void;
  canHaveSubtask: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-48 bg-[#1C1C1C] border-[#2D2D2D] p-1 shadow-2xl"
      >
        <DropdownMenuItem
          onSelect={onView}
          className="text-[#E2E2E2] focus:bg-white/5 focus:text-white px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
        >
          View details
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={onEdit}
          className="text-[#E2E2E2] focus:bg-white/5 focus:text-white px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
        >
          Edit task
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={onDuplicate}
          className="text-[#E2E2E2] focus:bg-white/5 focus:text-white px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
        >
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator className="bg-[#2D2D2D] -mx-1 my-1" />
        <DropdownMenuItem
          onSelect={onDelete}
          className="text-[#F87171] focus:bg-white/5 focus:text-[#F87171] px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
        >
          Delete Task
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function handleToggleAssignee(
  id: string,
  checked: boolean,
  task: TaskView,
  onUpdate: (p: Partial<UpdateTaskPayload>) => void
) {
  const nextIds = new Set(task.assigneeIds);
  if (checked) nextIds.add(id);
  else nextIds.delete(id);
  onUpdate({ assignees: Array.from(nextIds) });
}

function onSaveTitle(
  val: string,
  task: TaskView,
  onUpdate: (p: Partial<UpdateTaskPayload>) => void
) {
  if (val.trim() && val !== task.title) {
    onUpdate({ title: val.trim() });
  }
}

function StatusGroup({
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
}: {
  status: string;
  projectSlug: string;
  tasks: TaskView[];
  onUpdateTask: (task: TaskView, payload: Partial<UpdateTaskPayload>) => void;
  onDeleteTask: (task: TaskView) => void;
  onViewTask: (task: TaskView) => void;
  onDuplicateTask: (task: TaskView) => void;
  onCreateSubtask: (task: TaskView) => void;
  onAddTask: () => void;
  members: ProjectMember[];
  activeDragTaskId?: number | null;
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
          onClick={onAddTask}
          className="h-6 w-6 flex items-center justify-center rounded hover:bg-white/10 opacity-0 group-hover/status:opacity-100 transition-opacity"
        >
          <Plus className="h-4 w-4 text-slate-400" />
        </button>
      </div>

      <div
        ref={setNodeRef}
        className={cn(
          "overflow-hidden transition-colors min-h-[40px]",
          isOver && "bg-primary/5 border-primary/20 ring-1 ring-primary/10"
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
            />
            {task.children.map((child, childIndex) => (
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

function ProjectHeader({
  group,
  onToggle,
  isCollapsed,
}: {
  group: ProjectGroup;
  onToggle: () => void;
  isCollapsed: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `project:${group.slug}`,
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex items-center justify-between transition-colors mb-3",
        isOver && "bg-white/[0.05] rounded-xl ring-1 ring-white/20"
      )}
    >
      <div className="flex items-center gap-6">
        <div className="flex items-center gap-2">
          <Badge className="bg-[#E5E5E5] text-[#171717] px-3 py-1 text-xs font-bold rounded-lg">
            {group.name}
          </Badge>
          <div className="flex items-center gap-3 text-[11px] font-medium text-[#A3A3A3] ml-2">
            <span>
              Total tasks <span className="text-slate-300">{group.total}</span>
            </span>
            <span className="opacity-30">|</span>
            <span>
              Active <span className="text-slate-300">{group.active}</span>
            </span>
            <span className="opacity-30">|</span>
            <span>
              Done <span className="text-slate-300">{group.completed}</span>
            </span>
            <span className="opacity-30">|</span>
            <span>
              Blocked <span className="text-slate-300">{group.blocked}</span>
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4 flex-1 max-w-[300px] ml-auto mr-4">
        <div className="flex-1 bg-white/5 h-1.5 rounded-full overflow-hidden relative">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${group.averageProgress}%` }}
            className="absolute left-0 top-0 h-full bg-white rounded-full"
          />
        </div>
        <span className="text-[11px] font-mono text-[#A3A3A3] w-8">
          {Math.round(group.averageProgress)}%
        </span>
        <button
          onClick={onToggle}
          className="text-[#D2D3E0] hover:text-slate-300 transition-colors"
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
}

// --- Main Page Component ---

export default function TasksPage() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedQuery(query), 275);
    return () => window.clearTimeout(handle);
  }, [query]);

  const [filters, setFilters] = useState({
    project: "all",
    status: "all",
    priority: "all",
    view: "all" as "all" | "mine",
  });
  const { profile } = useAuth();
  const [tasks, setTasks] = useState<ApiTask[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(
    new Set()
  );
  const [activeTaskId, setActiveTaskId] = useState<number | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [projectMembers, setProjectMembers] = useState<
    Record<string, ProjectMember[]>
  >({});
  const [refreshNonce, setRefreshNonce] = useState(0);

  // Fetch Projects
  useEffect(() => {
    fetch(apiUrl("projects?limit=200"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        const items = d.items || [];
        setProjects(
          items.map((i: any) => ({ slug: i.slug, name: i.name || i.slug }))
        );
      })
      .catch((e) => console.error("Projects load failed", e));
  }, []);

  // Fetch Tasks
  useEffect(() => {
    setLoading(true);
    fetchTasks({
      projectSlug: filters.project !== "all" ? filters.project : undefined,
      state: filters.status !== "all" ? filters.status : undefined,
      search: debouncedQuery || undefined,
      includeChildren: true,
      limit: 500,
    })
      .then((payload) => {
        setTasks(payload.items || []);
        setLoading(false);
      })
      .catch((err) => {
        toast.error(err.message || "Failed to load tasks");
        setLoading(false);
      });
  }, [filters.project, filters.status, debouncedQuery, refreshNonce]);

  const myTasksCount = useMemo(() => {
    if (!profile?.id) return 0;
    const countMine = (list: ApiTask[]): number => {
      let count = 0;
      for (const t of list) {
        const isAssigned = (t.assignees || []).some(
          (a) => a.userId === profile.id
        );
        if (isAssigned) count++;
        if (t.children) count += countMine(t.children);
      }
      return count;
    };
    return countMine(tasks);
  }, [tasks, profile?.id]);

  const projectLookup = useMemo(
    () => new Map(projects.map((p) => [p.slug, p.name])),
    [projects]
  );

  const taskViews = useMemo(() => {
    let filtered = tasks;
    if (filters.priority !== "all") {
      filtered = tasks.filter(
        (t) => parseTagMetadata(t.tags).priority === filters.priority
      );
    }

    if (filters.view === "mine" && profile?.id) {
      const filterMine = (list: ApiTask[]): ApiTask[] => {
        return list.reduce((acc: ApiTask[], t) => {
          const isAssigned = (t.assignees || []).some(
            (a) => a.userId === profile.id
          );
          const childTasks = t.children ? filterMine(t.children) : [];
          if (isAssigned || childTasks.length > 0) {
            acc.push({ ...t, children: childTasks });
          }
          return acc;
        }, []);
      };
      filtered = filterMine(filtered);
    }

    return filtered.map((t) =>
      buildTaskView(
        t,
        projectLookup.get(t.projectSlug) || t.projectSlug,
        projectMembers
      )
    );
  }, [
    tasks,
    filters.priority,
    filters.view,
    profile?.id,
    projectLookup,
    projectMembers,
  ]);

  const projectGroups = useMemo(() => {
    const groupsMap = new Map<string, TaskView[]>();
    taskViews.forEach((t) => {
      if (!groupsMap.has(t.projectSlug)) groupsMap.set(t.projectSlug, []);
      groupsMap.get(t.projectSlug)!.push(t);
    });

    return Array.from(groupsMap.entries()).map(([slug, tasks]) => {
      const total =
        tasks.length + tasks.reduce((acc, t) => acc + t.children.length, 0);
      const completed =
        tasks.filter((t) => t.stateSlug === "done").length +
        tasks.reduce(
          (acc, t) =>
            acc + t.children.filter((c) => c.stateSlug === "done").length,
          0
        );
      const blocked =
        tasks.filter((t) => t.stateSlug === "blocked").length +
        tasks.reduce(
          (acc, t) =>
            acc + t.children.filter((c) => c.stateSlug === "blocked").length,
          0
        );
      const avg =
        total === 0
          ? 0
          : (tasks.reduce((sum, t) => sum + t.progress, 0) +
              tasks.reduce(
                (acc, t) =>
                  acc + t.children.reduce((s, c) => s + c.progress, 0),
                0
              )) /
            total;

      return {
        slug,
        name: projectLookup.get(slug) || slug,
        tasks,
        total,
        active: total - completed - blocked,
        completed,
        blocked,
        averageProgress: avg,
      };
    });
  }, [taskViews, projectLookup]);

  const ensureMembers = useCallback(
    async (slug: string) => {
      if (!slug || projectMembers[slug]) return;
      try {
        const members = await fetchProjectMembers(slug);
        setProjectMembers((prev) => ({ ...prev, [slug]: members }));
      } catch (e) {
        console.warn("Members load failed", e);
      }
    },
    [projectMembers]
  );

  useEffect(() => {
    projects.forEach((p) => ensureMembers(p.slug));
  }, [projects, ensureMembers]);

  // --- Handlers ---

  const handleUpdateTask = async (
    task: TaskView,
    payload: Partial<UpdateTaskPayload>
  ) => {
    try {
      // Optimistic update
      setTasks((prev) => {
        const updateInTree = (list: ApiTask[]): ApiTask[] => {
          return list.map((t) => {
            if (t.id === task.id) return { ...t, ...payload } as ApiTask;
            if (t.children) return { ...t, children: updateInTree(t.children) };
            return t;
          });
        };
        return updateInTree(prev);
      });

      await updateTask(task.projectSlug, task.number, payload);
      if (payload.title || payload.state || payload.assignees) {
        toast.success("Task updated");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to update task");
      setRefreshNonce((n) => n + 1); // Revert on failure
    }
  };

  const handleDelete = async (task: TaskView) => {
    if (!confirm("Are you sure?")) return;
    try {
      await deleteTask(task.projectSlug, task.number);
      toast.success("Task deleted");
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      toast.error("Delete failed");
    }
  };

  const handleDuplicate = async (task: TaskView) => {
    const tid = toast.loading("Duplicating task...");
    try {
      await duplicateTaskTree(task, task.raw.parentNumber || null, true);
      toast.success("Task duplicated", { id: tid });
      setRefreshNonce((n) => n + 1);
    } catch (err: any) {
      toast.error(err.message || "Duplicate failed", { id: tid });
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  const [activeDragTask, setActiveDragTask] = useState<TaskView | null>(null);

  const handleDragStart = (e: DragStartEvent) => {
    const t = findTaskById(taskViews, e.active.id as number);
    if (t) setActiveDragTask(t);
  };

  const handleDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e;
    setActiveDragTask(null);

    if (!over || active.id === over.id) return;

    const sourceTaskData = active.data.current?.task as TaskView;
    const overData = over.data.current;

    if (!sourceTaskData) return;

    // 1. Drop onto a status group (Change status or Unparent)
    if (overData?.type === "status") {
      const targetStatus = overData.status;
      const updates: Partial<UpdateTaskPayload> = {};
      let changed = false;

      // Change status if different
      if (sourceTaskData.state !== targetStatus) {
        updates.state = targetStatus;
        changed = true;
      }

      // Unparent if it has a parent
      if (sourceTaskData.parentTaskId) {
        updates.parentTaskNumber = 0;
        changed = true;
      }

      if (changed) {
        try {
          await updateTask(
            sourceTaskData.projectSlug,
            sourceTaskData.number,
            updates
          );
          toast.success(
            updates.state ? `Moved to ${targetStatus}` : "Moved to root"
          );
          setRefreshNonce((n) => n + 1);
        } catch (err: any) {
          toast.error(err.message || "Failed to update task");
        }
      }
      return;
    }

    // 2. Drop onto project header (Unparent)
    const overId = over.id as string;
    if (overId.startsWith("project:")) {
      const targetSlug = overId.replace("project:", "");
      if (
        sourceTaskData.projectSlug === targetSlug &&
        sourceTaskData.parentTaskId
      ) {
        try {
          await updateTask(sourceTaskData.projectSlug, sourceTaskData.number, {
            parentTaskNumber: 0,
          });
          toast.success("Moved to root");
          setRefreshNonce((n) => n + 1);
        } catch (err) {
          toast.error("Failed to move to root");
        }
      }
      return;
    }

    // 3. Drop onto another task (Nesting)
    if (overData?.type === "nest") {
      const targetTask = overData.task as TaskView;
      if (
        targetTask &&
        sourceTaskData.id !== targetTask.id && // Cannot nest into itself
        sourceTaskData.projectSlug === targetTask.projectSlug &&
        targetTask.depth === 0
      ) {
        try {
          await updateTask(sourceTaskData.projectSlug, sourceTaskData.number, {
            parentTaskNumber: targetTask.number,
          });
          toast.success(`Moved to subtask of ${targetTask.title}`);
          setRefreshNonce((n) => n + 1);
        } catch (err) {
          toast.error("Move failed");
        }
      }
    }
  };

  return (
    <div className="flex-1 bg-[#050505] text-slate-200 flex flex-col">
      <div className="px-6 py-5 flex flex-col flex-grow">
        <div className="flex item-center justify-between mb-6">
          <h1 className="text-base font-bold">Tasks</h1>
          <div className="relative group">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#71717a] group-focus-within:text-slate-300 transition-colors" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tasks"
              className="h-9 pl-9 pr-12 w-[280px] bg-[#0a0a0a] border-[#404040] border-[1px] rounded-[10px] text-sm text-[#e5e5e5] placeholder:text-[#71717a] transition-all focus-visible:ring-1 focus-visible:ring-white/10"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5 px-2 py-1 rounded-md border border-[#27272a] bg-[#18181b] text-[11px] font-medium text-[#71717a] select-none pointer-events-none">
              <span className="text-xs scale-90">⌘</span>
              <span>K</span>
            </div>
          </div>
        </div>

        <div className="bg-[#171717] p-4 rounded-[12px] flex-grow">
          {/* Header Tabs & Filters */}
          <div className="flex flex-col md:flex-row items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-1 bg-[#262626] p-1 rounded-[10px] border border-[#27272a]">
              <button
                onClick={() => setFilters((f) => ({ ...f, view: "all" }))}
                className={cn(
                  "px-4 py-1.5 text-xs font-bold rounded-[8px] transition-colors",
                  filters.view === "all"
                    ? "bg-[#0A0A0A] text-white"
                    : "text-[#71717a] hover:text-slate-300"
                )}
              >
                All tasks
              </button>
              <button
                onClick={() => setFilters((f) => ({ ...f, view: "mine" }))}
                className={cn(
                  "px-4 py-1.5 text-xs font-medium transition-colors flex items-center gap-2 rounded-[8px]",
                  filters.view === "mine"
                    ? "bg-[#0A0A0A] text-white font-bold"
                    : "text-[#71717a] hover:text-slate-300"
                )}
              >
                My tasks
                <span
                  className={cn(
                    "text-[10px] font-bold",
                    filters.view === "mine" ? "text-white" : "text-[#71717a]"
                  )}
                >
                  {myTasksCount}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-3 justify-between flex-grow">
              <div className="flex items-center gap-3">
                <FilterSelect
                  value={filters.project}
                  options={[
                    { value: "all", label: "All projects" },
                    ...projects.map((p) => ({ value: p.slug, label: p.name })),
                  ]}
                  onValueChange={(v) =>
                    setFilters((f) => ({ ...f, project: v }))
                  }
                />
                <FilterSelect
                  value={filters.status}
                  options={[
                    { value: "all", label: "Status: All" },
                    ...STATUS_PRESETS.map((s) => ({ value: s, label: s })),
                  ]}
                  onValueChange={(v) =>
                    setFilters((f) => ({ ...f, status: v }))
                  }
                  icon={<CircleDot className="h-3 w-3" />}
                />
                <FilterSelect
                  value={filters.priority}
                  options={[
                    { value: "all", label: "Priority: All" },
                    ...PRIORITY_OPTIONS.map((p) => ({
                      value: p.value,
                      label: p.label,
                    })),
                  ]}
                  onValueChange={(v) =>
                    setFilters((f) => ({ ...f, priority: v }))
                  }
                  icon={<Flag className="h-3 w-3" />}
                />
              </div>

              <Button
                onClick={() => setIsCreateOpen(true)}
                className="h-9 px-4 bg-white text-black hover:bg-[#e5e5e5] rounded-[10px] flex items-center gap-2.5 font-medium text-sm transition-colors"
              >
                <Plus className="h-4 w-4 stroke-[3]" />
                New task
                <div className="flex items-center justify-center w-5 h-5 rounded-md bg-[#3F3F3F] text-[10px] font-bold text-[#71717a]">
                  T
                </div>
              </Button>
            </div>
          </div>

          {/* Content */}
          {loading && (
            <div className="py-20 flex flex-col items-center justify-center gap-4 text-[#D2D3E0]">
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-xs uppercase tracking-widest font-mono">
                Synchronizing tasks...
              </p>
            </div>
          )}

          {!loading && (
            <div className="space-y-12">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
              >
                {projectGroups.map((group) => {
                  return (
                    <div
                      key={group.slug}
                      className="ring-1 ring-[#404040] p-3 rounded-[12px]"
                    >
                      <ProjectHeader
                        group={group}
                        isCollapsed={collapsedProjects.has(group.slug)}
                        onToggle={() => {
                          const next = new Set(collapsedProjects);
                          if (next.has(group.slug)) next.delete(group.slug);
                          else next.add(group.slug);
                          setCollapsedProjects(next);
                        }}
                      />
                      {!collapsedProjects.has(group.slug) && (
                        <div className="space-y-6">
                          {["Todo", "In Progress", "Done"].map((status) => (
                            <StatusGroup
                              key={status}
                              status={status}
                              projectSlug={group.slug}
                              tasks={group.tasks.filter(
                                (t) => t.stateSlug === toStateSlug(status)
                              )}
                              onUpdateTask={handleUpdateTask}
                              onDeleteTask={handleDelete}
                              onViewTask={(task) => {
                                setActiveTaskId(task.id);
                              }}
                              onDuplicateTask={(task) => handleDuplicate(task)}
                              onCreateSubtask={() => {
                                /* handle subtask */
                              }}
                              onAddTask={() => {
                                setIsCreateOpen(true);
                              }}
                              members={projectMembers[group.slug] || []}
                              activeDragTaskId={activeDragTask?.id}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}

                <DragOverlay>
                  {activeDragTask && (
                    <div className="p-4 bg-[#121214] border border-white/20 rounded-xl shadow-2xl flex items-center gap-3">
                      <TaskStatusIcon
                        stateSlug={activeDragTask.stateSlug}
                        className="h-4 w-4"
                      />
                      <span className="text-sm font-medium">
                        {activeDragTask.title}
                      </span>
                    </div>
                  )}
                </DragOverlay>
              </DndContext>
            </div>
          )}
        </div>
      </div>

      {/* Modals & Sheets (Reusing existing components logic but they will be updated later per user request) */}
      <TaskDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        onSubmit={async (v: TaskFormState) => {
          try {
            const payload: CreateTaskPayload = {
              title: v.title,
              description: v.description,
              projectSlug: v.projectSlug,
              state: v.state,
              progress: v.progress,
              tags: composeTags(v.label, v.priority, v.otherTags),
              dependencies: v.dependencies,
              dueDate: v.dueDate,
              parentTaskNumber: v.parentTaskNumber,
            };

            const parentTask = await createTask(payload);

            if (v.subTasks && v.subTasks.length > 0) {
              for (const st of v.subTasks) {
                await createTask({
                  title: st.title,
                  description: st.description,
                  projectSlug: v.projectSlug,
                  state: "Todo",
                  progress: 0,
                  tags: composeTags(st.label, st.priority, []),
                  assignees: st.assignees,
                  parentTaskNumber: parentTask.number,
                });
              }
            }

            setIsCreateOpen(false);
            setRefreshNonce((n) => n + 1);
            toast.success("Task created");
          } catch (err: any) {
            toast.error(err.message || "Failed to create task");
          }
        }}
        projectOptions={projects}
        ensureMembers={ensureMembers}
        projectMembers={projectMembers}
        tasks={tasks}
      />

      <TaskSheetDetail
        taskId={activeTaskId}
        onClose={() => setActiveTaskId(null)}
      />
    </div>
  );
}

function FilterSelect({
  value,
  options,
  onValueChange,
  icon,
}: {
  value: string;
  options: any[];
  onValueChange: (v: string) => void;
  icon?: ReactNode;
}) {
  const selected = options.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="h-9 flex items-center gap-2 px-3 rounded-[10px] border border-[#27272a] bg-[#212121] text-[13px] font-medium text-[#e5e5e5] hover:bg-[#171717] transition-colors whitespace-nowrap">
          {icon && <span className="text-[#a1a1aa]">{icon}</span>}
          {selected?.label || value}
          <ChevronDown className="h-3.5 w-3.5 text-[#71717a]" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map((o) => (
          <DropdownMenuItem
            key={o.value}
            onSelect={() => onValueChange(o.value)}
          >
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function findTaskById(list: TaskView[], id: number): TaskView | null {
  for (const t of list) {
    if (t.id === id) return t;
    const found = findTaskById(t.children, id);
    if (found) return found;
  }
  return null;
}

async function duplicateTaskTree(
  task: TaskView,
  parentNumber: number | null,
  isRoot: boolean
) {
  const { priority, label, otherTags } = parseTagMetadata(task.raw.tags);
  const payload: CreateTaskPayload = {
    title: isRoot ? `${task.title} (copy)` : task.title,
    description: task.description,
    projectSlug: task.projectSlug,
    state: task.state,
    progress: task.progress,
    tags: composeTags(label, priority, otherTags),
    assignees: task.assigneeIds,
    dueDate: task.dueDate,
    dependencies: task.dependencies,
    parentTaskNumber: parentNumber,
  };

  const newTask = await createTask(payload);

  if (task.children && task.children.length > 0) {
    for (const child of task.children) {
      await duplicateTaskTree(child, newTask.number, false);
    }
  }
}

// --- Simplified TaskSheetDetail & TaskDialog for now ---
// These will be fully rebuilt later when designs are provided.

function TaskSheetDetail({
  taskId,
  onClose,
}: {
  taskId: number | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={taskId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg bg-[#0c0c0e] border-white/10 text-slate-200">
        <DialogHeader>
          <DialogTitle>Task Details</DialogTitle>
          <DialogDescription className="text-[#D2D3E0]">
            View and edit task information.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 space-y-4">
          <p className="text-sm text-slate-400">
            Task detail view is coming soon with the new design. Please use
            inline editing for now.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={onClose} variant="secondary">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TaskDialog({
  open,
  onOpenChange,
  onSubmit,
  projectOptions,
  ensureMembers,
  projectMembers,
  tasks,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: any) => void;
  projectOptions: ProjectOption[];
  ensureMembers: (slug: string) => Promise<void>;
  projectMembers: Record<string, any[]>;
  tasks: ApiTask[];
}) {
  const [form, setForm] = useState<TaskFormState>({
    projectSlug: projectOptions[0]?.slug || "",
    title: "",
    description: "",
    state: "Todo",
    priority: "medium",
    label: "feature",
    progress: 0,
    assignees: [],
    otherTags: [],
    parentTaskNumber: null,
    dueDate: null,
    dependencies: [],
    subTasks: [],
  });

  const [showSubTaskForm, setShowSubTaskForm] = useState(false);
  const [subTaskInput, setSubTaskInput] = useState<LocalSubTask>({
    title: "",
    description: "",
    priority: "medium",
    label: "feature",
    assignees: [],
  });

  useEffect(() => {
    if (open) {
      setForm({
        projectSlug: projectOptions[0]?.slug || "",
        title: "",
        description: "",
        state: "Todo",
        priority: "medium",
        label: "feature",
        progress: 0,
        assignees: [],
        otherTags: [],
        parentTaskNumber: null,
        dueDate: null,
        dependencies: [],
        subTasks: [],
      });
      setShowSubTaskForm(false);
      setSubTaskInput({
        title: "",
        description: "",
        priority: "medium",
        label: "feature",
        assignees: [],
      });
    }
  }, [open]);

  useEffect(() => {
    if (open && projectOptions[0] && !form.projectSlug) {
      setForm((f) => ({ ...f, projectSlug: projectOptions[0].slug }));
    }
  }, [open, projectOptions, form.projectSlug]);

  useEffect(() => {
    if (open && form.projectSlug) {
      void ensureMembers(form.projectSlug);
    }
  }, [open, form.projectSlug, ensureMembers]);

  const members = projectMembers[form.projectSlug] || [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[720px] bg-[#0A0A0A] border-[#1f1f23] text-slate-200 p-0 overflow-hidden rounded-[16px] gap-0 shadow-2xl [&>button:last-child]:hidden">
        <div className="flex flex-col">
          {/* Header Bar */}
          <div className="px-4 py-2.5 flex items-center justify-between border-b border-white/[0.04] bg-white/[0.01]">
            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/[0.05] border border-white/[0.05] hover:bg-white/[0.08] transition-colors text-[12px] font-medium text-slate-300">
                    {projectOptions.find(
                      (p: any) => p.slug === form.projectSlug
                    )?.name || "Select project"}
                    <ChevronDown className="h-3 w-3 text-[#D2D3E0]" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23]">
                  {projectOptions.map((p: any) => (
                    <DropdownMenuItem
                      key={p.slug}
                      onSelect={() =>
                        setForm((f) => ({ ...f, projectSlug: p.slug }))
                      }
                      className="text-xs"
                    >
                      {p.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <ChevronRight className="h-3 w-3 text-[#DCD8FE90]" />
              <span className="text-[12px] font-medium text-[#D2D3E0]">
                New task
              </span>
            </div>
            <button
              onClick={() => onOpenChange(false)}
              className="p-1.5 hover:bg-white/5 rounded-md text-[#D2D3E0] hover:text-slate-300 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Form Area */}
          <div className="px-6 py-5 space-y-4">
            <input
              autoFocus
              value={form.title}
              onChange={(e) =>
                setForm((f) => ({ ...f, title: e.target.value }))
              }
              placeholder="Task title"
              className="w-full bg-transparent border-none outline-none text-xl font-semibold placeholder:text-[#707171] text-slate-100"
            />

            <div className="h-[1px] bg-white/[0.04] -mx-6" />

            <textarea
              value={form.description}
              onChange={(e) =>
                setForm((f) => ({ ...f, description: e.target.value }))
              }
              placeholder="Add description"
              className="w-full bg-transparent border-none outline-none text-[15px] placeholder:text-[#707171] text-slate-400 resize-none min-h-[160px] leading-relaxed"
            />

            {/* Action Row */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {/* Status */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[13px] font-medium text-slate-300">
                    <TaskStatusIcon
                      stateSlug={toStateSlug(form.state)}
                      className="h-3.5 w-3.5"
                    />
                    {form.state}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23]">
                  {STATUS_PRESETS.map((s) => (
                    <DropdownMenuItem
                      key={s}
                      onSelect={() => {
                        if (s === "Done" && form.dependencies.length > 0) {
                          const unfinished = tasks.filter(
                            (t) =>
                              form.dependencies.includes(t.number) &&
                              t.state !== "Done"
                          );
                          if (unfinished.length > 0) {
                            toast.warning(
                              "Cannot set to Done: dependencies are unfinished"
                            );
                            return;
                          }
                        }
                        setForm((f) => ({ ...f, state: s }));
                      }}
                      className="text-xs flex items-center gap-2"
                    >
                      <TaskStatusIcon
                        stateSlug={toStateSlug(s)}
                        className="h-3.5 w-3.5"
                      />
                      {s}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Label */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[13px] font-medium text-slate-300">
                    <Tag className="h-3.5 w-3.5 text-[#D2D3E0]" />
                    {LABEL_OPTIONS.find((l) => l.value === form.label)?.label ||
                      "Label"}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23]">
                  {LABEL_OPTIONS.map((l) => (
                    <DropdownMenuItem
                      key={l.value}
                      onSelect={() =>
                        setForm((f) => ({ ...f, label: l.value }))
                      }
                      className="text-xs"
                    >
                      {l.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Priority */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[13px] font-medium text-slate-300">
                    <Flag
                      className={cn(
                        "h-3.5 w-3.5",
                        PRIORITY_OPTIONS.find((p) => p.value === form.priority)
                          ?.color || "text-[#D2D3E0]"
                      )}
                    />
                    {PRIORITY_OPTIONS.find((p) => p.value === form.priority)
                      ?.label || "Priority"}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23]">
                  {PRIORITY_OPTIONS.map((p) => (
                    <DropdownMenuItem
                      key={p.value}
                      onSelect={() =>
                        setForm((f) => ({ ...f, priority: p.value }))
                      }
                      className="text-xs flex items-center gap-2"
                    >
                      <Flag className={cn("h-3.5 w-3.5", p.color)} />
                      {p.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Assignee */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[13px] font-medium text-slate-300">
                    <User className="h-3.5 w-3.5 text-[#D2D3E0]" />
                    {form.assignees.length === 0
                      ? "Assignee"
                      : form.assignees.length === 1
                      ? members.find((m) => m.id === form.assignees[0])?.name ||
                        "1 Assignee"
                      : `${form.assignees.length} Assignees`}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23] max-h-[200px] overflow-y-auto">
                  {members.map((m: any) => (
                    <DropdownMenuItem
                      key={m.id}
                      onSelect={(e) => {
                        e.preventDefault(); // Keep open for multi-select
                        setForm((f) => ({
                          ...f,
                          assignees: f.assignees.includes(m.id)
                            ? f.assignees.filter((id) => id !== m.id)
                            : [...f.assignees, m.id],
                        }));
                      }}
                      className="text-xs flex items-center gap-2"
                    >
                      <Avatar className="h-5 w-5">
                        <AvatarImage src={m.avatarUrl} />
                        <AvatarFallback className="text-[10px] bg-white/10">
                          {m.name.charAt(0).toUpperCase() ||
                            m.email.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1">{m.name || m.email}</div>
                      {form.assignees.includes(m.id) && (
                        <Check className="h-3 w-3" />
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Progress */}
              <Popover>
                <PopoverTrigger asChild>
                  <button className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[13px] font-medium text-slate-300">
                    <BarChart2 className="h-3.5 w-3.5 text-[#D2D3E0]" />
                    {form.progress === 0 ? "Set progress" : `${form.progress}%`}
                  </button>
                </PopoverTrigger>
                <PopoverContent className="bg-[#0c0c0e] border-[#1f1f23] p-3 w-48">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-400">
                        Progress
                      </span>
                      <span className="text-xs font-mono">
                        {form.progress}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={form.progress}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          progress: parseInt(e.target.value),
                        }))
                      }
                      className="w-full accent-white"
                    />
                  </div>
                </PopoverContent>
              </Popover>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-8 w-8 flex items-center justify-center rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[#D2D3E0]">
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#18181b] border-[#27272a] min-w-[200px] p-1.5 shadow-xl">
                  <DropdownMenuItem className="flex items-center justify-between text-[#e4e4e7] focus:bg-white/[0.08] rounded-md px-2 py-2 cursor-pointer transition-colors group">
                    <div className="flex items-center gap-2.5">
                      <SquarePlus className="h-3.5 w-3.5 text-[#a1a1aa] group-hover:text-white transition-colors" />
                      <span className="text-[13px] font-medium">
                        Created from
                      </span>
                    </div>
                    <DropdownMenuShortcut className="text-[#52525b] text-[11px] font-medium tracking-tight">
                      ⇧⌘P
                    </DropdownMenuShortcut>
                  </DropdownMenuItem>
                  {/* Set Due Date Sub-menu */}
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="flex items-center justify-between text-[#e4e4e7] focus:bg-white/[0.08] rounded-md px-2 py-2 cursor-pointer transition-colors group">
                      <div className="flex items-center gap-2.5">
                        <CalendarIcon className="h-3.5 w-3.5 text-[#a1a1aa] group-hover:text-white transition-colors" />
                        <span className="text-[13px] font-medium">
                          {form.dueDate
                            ? format(new Date(form.dueDate), "MMM d, yyyy")
                            : "Set due date"}
                        </span>
                      </div>
                      <DropdownMenuShortcut className="text-[#52525b] text-[11px] font-medium tracking-tight">
                        ⌘B
                      </DropdownMenuShortcut>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuPortal>
                      <DropdownMenuSubContent className="p-0 bg-[#0c0c0e] border-[#1f1f23] shadow-2xl">
                        <Calendar
                          mode="single"
                          selected={
                            form.dueDate ? new Date(form.dueDate) : undefined
                          }
                          onSelect={(date) =>
                            setForm((f) => ({
                              ...f,
                              dueDate: date ? date.toISOString() : null,
                            }))
                          }
                          initialFocus
                        />
                      </DropdownMenuSubContent>
                    </DropdownMenuPortal>
                  </DropdownMenuSub>

                  {/* Dependency Sub-menu */}
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger
                      onSelect={(e) => e.preventDefault()}
                      className="flex items-center justify-between text-[#e4e4e7] focus:bg-white/[0.08] rounded-md px-2 py-2 cursor-pointer transition-colors group"
                    >
                      <div className="flex items-center gap-2.5">
                        <CornerDownRight className="h-3.5 w-3.5 text-[#a1a1aa] group-hover:text-white transition-colors" />
                        <span className="text-[13px] font-medium">
                          {form.dependencies.length === 0
                            ? "Dependency"
                            : `${form.dependencies.length} Dependencies`}
                        </span>
                      </div>
                      <DropdownMenuShortcut className="text-[#52525b] text-[11px] font-medium tracking-tight">
                        ⌘B
                      </DropdownMenuShortcut>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuPortal>
                      <DropdownMenuSubContent className="w-[300px] p-0 bg-[#0c0c0e] border-[#1f1f23] shadow-2xl">
                        <div className="p-2 border-b border-white/[0.04]">
                          <input
                            autoFocus
                            placeholder="Search tasks..."
                            className="w-full bg-transparent border-none outline-none text-xs text-slate-300 placeholder:text-slate-600"
                          />
                        </div>
                        <div className="max-h-[200px] overflow-y-auto p-1">
                          {tasks
                            .filter(
                              (t: ApiTask) => t.projectSlug === form.projectSlug
                            )
                            .map((t: ApiTask) => (
                              <div
                                key={t.id}
                                onClick={() =>
                                  setForm((f) => ({
                                    ...f,
                                    dependencies: f.dependencies.includes(
                                      t.number
                                    )
                                      ? f.dependencies.filter(
                                          (n) => n !== t.number
                                        )
                                      : [...f.dependencies, t.number],
                                  }))
                                }
                                className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-white/5 cursor-pointer transition-colors"
                              >
                                <div
                                  className={cn(
                                    "h-3.5 w-3.5 border rounded-sm flex items-center justify-center",
                                    form.dependencies.includes(t.number)
                                      ? "bg-slate-200 border-slate-200"
                                      : "border-white/20"
                                  )}
                                >
                                  {form.dependencies.includes(t.number) && (
                                    <Check className="h-2.5 w-2.5 text-black" />
                                  )}
                                </div>
                                <span className="text-[11px] text-slate-500 font-mono">
                                  {t.projectSlug}-{t.number}
                                </span>
                                <span className="text-xs text-slate-300 truncate">
                                  {t.title}
                                </span>
                              </div>
                            ))}
                        </div>
                      </DropdownMenuSubContent>
                    </DropdownMenuPortal>
                  </DropdownMenuSub>

                  <DropdownMenuSeparator className="bg-white/[0.06] my-1.5" />
                  <DropdownMenuItem
                    onClick={() => setShowSubTaskForm(true)}
                    className="flex items-center gap-2.5 text-[#e4e4e7] focus:bg-white/[0.08] rounded-md px-2 py-2 cursor-pointer transition-colors group"
                  >
                    {" "}
                    <Tags className="h-3.5 w-3.5 text-[#a1a1aa] group-hover:text-white transition-colors" />
                    <span className="text-[13px] font-medium">
                      Add sub tasks
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Sub-tasks Section */}
          {(form.subTasks.length > 0 || showSubTaskForm) && (
            <div className="bg-white/[0.01] border-t border-white/[0.04]">
              {/* Existing Sub-tasks List */}
              {form.subTasks.length > 0 && (
                <div className="px-5 py-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#DCD8FE90]">
                      Sub-tasks
                    </h3>
                    {!showSubTaskForm && (
                      <button
                        onClick={() => setShowSubTaskForm(true)}
                        className="p-1 hover:bg-white/5 rounded text-slate-400 hover:text-slate-200 transition-colors"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {form.subTasks.map((st, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between py-2 group/st"
                      >
                        <div className="flex items-center gap-3">
                          <Circle className="h-3.5 w-3.5 text-slate-600" />
                          <span className="text-[13px] text-slate-200">
                            {st.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          {st.label && (
                            <Badge
                              variant="outline"
                              className="text-[10px] uppercase font-bold bg-white/5 border-white/10 text-slate-400"
                            >
                              {st.label}
                            </Badge>
                          )}
                          <div className="flex -space-x-1">
                            {st.assignees.map((aId) => {
                              const members =
                                projectMembers[form.projectSlug] || [];
                              const m = members.find((m) => m.userId === aId);
                              return (
                                <Avatar
                                  key={aId}
                                  className="h-5 w-5 border border-[#1a1b26]"
                                >
                                  <AvatarImage src={m?.avatarUrl} />
                                  <AvatarFallback className="text-[8px] bg-slate-800 text-slate-400">
                                    {initialsFromName(
                                      m?.name || m?.email || "?"
                                    )}
                                  </AvatarFallback>
                                </Avatar>
                              );
                            })}
                          </div>
                          <button
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                subTasks: f.subTasks.filter(
                                  (_, i) => i !== idx
                                ),
                              }))
                            }
                            className="p-1 opacity-0 group-hover/st:opacity-100 hover:bg-white/5 rounded text-slate-500 hover:text-slate-300 transition-all"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Create Sub-task Form */}
              {showSubTaskForm && (
                <div className="px-5 py-4 border-t border-white/[0.04] bg-white/[0.02]">
                  <div className="flex items-center gap-2 mb-2">
                    <h3 className="text-[11px] font-bold tracking-wider text-[#DCD8FE90]">
                      Create sub-tasks
                    </h3>
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-start gap-3">
                      <Circle className="h-4 w-4 text-[#DCD8FE50] mt-2.5" />
                      <div className="flex-1 space-y-1">
                        <input
                          autoFocus
                          placeholder="Issue title"
                          value={subTaskInput.title}
                          onChange={(e) =>
                            setSubTaskInput((prev) => ({
                              ...prev,
                              title: e.target.value,
                            }))
                          }
                          className="w-full bg-transparent border-none outline-none text-[15px] text-slate-200 placeholder:text-[#DCD8FE50] font-medium"
                        />
                        <textarea
                          placeholder="Add description..."
                          value={subTaskInput.description}
                          onChange={(e) =>
                            setSubTaskInput((prev) => ({
                              ...prev,
                              description: e.target.value,
                            }))
                          }
                          className="w-full bg-transparent border-none outline-none text-[13px] text-slate-400 placeholder:[#DCD8FE50] resize-none min-h-[60px]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {/* Priority */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button className="h-7 flex items-center gap-1.5 px-2 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[11px] font-medium text-slate-400">
                              <Flag
                                className={cn(
                                  "h-3 w-3",
                                  PRIORITY_OPTIONS.find(
                                    (p) => p.value === subTaskInput.priority
                                  )?.color || "text-[#D2D3E0]"
                                )}
                              />
                              {PRIORITY_OPTIONS.find(
                                (p) => p.value === subTaskInput.priority
                              )?.label || "Priority"}
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23]">
                            {PRIORITY_OPTIONS.map((p) => (
                              <DropdownMenuItem
                                key={p.value}
                                onSelect={() =>
                                  setSubTaskInput((prev) => ({
                                    ...prev,
                                    priority: p.value,
                                  }))
                                }
                                className="text-[11px]"
                              >
                                {p.label}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>

                        {/* Assignee */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button className="h-7 flex items-center gap-1.5 px-2 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[11px] font-medium text-slate-400">
                              <User className="h-3 w-3" />
                              {subTaskInput.assignees.length === 0
                                ? "Assignee"
                                : `${subTaskInput.assignees.length} selected`}
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23] max-h-[300px] overflow-y-auto">
                            {(projectMembers[form.projectSlug] || []).map(
                              (m) => (
                                <DropdownMenuItem
                                  key={m.userId}
                                  onSelect={(e) => {
                                    e.preventDefault();
                                    setSubTaskInput((prev) => ({
                                      ...prev,
                                      assignees: prev.assignees.includes(
                                        m.userId
                                      )
                                        ? prev.assignees.filter(
                                            (id) => id !== m.userId
                                          )
                                        : [...prev.assignees, m.userId],
                                    }));
                                  }}
                                  className="flex items-center gap-2 px-2 py-1.5"
                                >
                                  <div
                                    className={cn(
                                      "h-3 w-3 border rounded-sm flex items-center justify-center",
                                      subTaskInput.assignees.includes(m.userId)
                                        ? "bg-slate-200 border-slate-200"
                                        : "border-white/20"
                                    )}
                                  >
                                    {subTaskInput.assignees.includes(
                                      m.userId
                                    ) && (
                                      <Check className="h-2 w-2 text-black" />
                                    )}
                                  </div>
                                  <Avatar className="h-5 w-5">
                                    <AvatarImage src={m.avatarUrl} />
                                    <AvatarFallback className="text-[8px]">
                                      {initialsFromName(
                                        m.name || m.email || "?"
                                      )}
                                    </AvatarFallback>
                                  </Avatar>
                                  <span className="text-[11px] text-slate-300">
                                    {m.name || m.email}
                                  </span>
                                </DropdownMenuItem>
                              )
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>

                        {/* Label */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button className="h-7 flex items-center gap-1.5 px-2 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[11px] font-medium text-slate-400">
                              <Tag className="h-3 w-3" />
                              {LABEL_OPTIONS.find(
                                (l) => l.value === subTaskInput.label
                              )?.label || "Label"}
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23]">
                            {LABEL_OPTIONS.map((l) => (
                              <DropdownMenuItem
                                key={l.value}
                                onSelect={() =>
                                  setSubTaskInput((prev) => ({
                                    ...prev,
                                    label: l.value,
                                  }))
                                }
                                className="text-[11px]"
                              >
                                {l.label}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => {
                            setShowSubTaskForm(false);
                            setSubTaskInput({
                              title: "",
                              description: "",
                              priority: "medium",
                              label: "feature",
                              assignees: [],
                            });
                          }}
                          className="text-[11px] font-bold text-slate-400 hover:text-slate-200"
                        >
                          Cancel
                        </button>
                        <Button
                          onClick={() => {
                            if (!subTaskInput.title.trim()) return;
                            setForm((f) => ({
                              ...f,
                              subTasks: [...f.subTasks, subTaskInput],
                            }));
                            setSubTaskInput({
                              title: "",
                              description: "",
                              priority: "medium",
                              label: "feature",
                              assignees: [],
                            });
                            setShowSubTaskForm(false);
                          }}
                          className="h-7 px-4 bg-white text-black hover:bg-slate-200 text-[11px] font-bold rounded-md"
                          disabled={!subTaskInput.title.trim()}
                        >
                          Add sub-issue
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="h-[1px] bg-white/[0.04]" />

          {/* Footer Bar */}
          <div className="px-5 py-3.5 flex items-center justify-between bg-white/[0.01]">
            <button className="p-2 hover:bg-white/5 rounded-lg text-[#D2D3E0] hover:text-slate-300 transition-colors">
              <Paperclip className="h-4 w-4" />
            </button>
            <Button
              onClick={() => onSubmit(form)}
              className="bg-white text-black hover:bg-slate-200 h-9 px-6 rounded-lg font-bold text-[13px] shadow-sm transition-all active:scale-[0.98]"
              disabled={!form.title.trim()}
            >
              Create task
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
type UpdateTaskPayload = {
  title?: string;
  description?: string | null;
  state?: string;
  progress?: number;
  tags?: string[];
  dueDate?: string | null;
  assignees?: string[];
  dependencies?: number[];
  subproject?: string | null;
  parentTaskNumber?: number | null;
};
