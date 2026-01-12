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
  Flag,
  GripVertical,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  UserPlus,
  Check,
  Tag,
  BarChart2,
  Paperclip,
  X,
  Calendar as CalendarIcon,
  CornerDownRight,
  Tags,
  SquarePlus,
  Link as LinkIcon,
  Maximize2,
  FileText,
  PlusIcon,
} from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { motion } from "framer-motion";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogContent } from "@/components/ui/dialog";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { SearchWidget } from "@/components/tasks/SearchWidget";
import { apiUrl } from "@/lib/api";
import { formatTimeAgo } from "@/lib/date";
import {
  createTask,
  deleteTask,
  fetchProjectMembers,
  fetchTasks,
  updateTask,
  type CreateTaskPayload,
} from "@/lib/tasks-api";
import type { ApiTask, ProjectMember } from "@/types/tasks";
import { PriorityIndicator } from "../tasks/priority-indicator";
import { UserIcon as User } from "../ui/user";

// --- Types ---

type ProjectOption = {
  slug: string;
  name: string;
};

interface TaskActivity {
  id: string;
  type:
    | "task_created"
    | "state_changed"
    | "title_updated"
    | "description_updated"
    | "comment";
  userId: string;
  userName: string;
  userAvatar?: string;
  oldValue?: string;
  newValue?: string;
  commentBody?: string;
  createdAt: string;
}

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
  activities?: TaskActivity[];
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
  if (!name) return "?";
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

function InlinePriorityEdit({
  priority,
  onSave,
}: {
  priority: string;
  onSave: (val: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center hover:bg-white/5 px-2 py-1 rounded transition-colors group">
          <PriorityIndicator priority={priority} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-32">
        {PRIORITY_OPTIONS.map((opt) => (
          <DropdownMenuItem
            key={opt.value}
            onSelect={() => onSave(opt.value)}
            className="flex items-center gap-2"
          >
            <PriorityIndicator priority={opt.value} />
            <span className="text-xs font-medium">{opt.label}</span>
            {opt.value === priority && <Check className="h-3 w-3 ml-auto" />}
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
            <User className="h-4.5 w-4.5 text-muted-foreground/50" />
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
          <InlinePriorityEdit
            priority={task.priority}
            onSave={(val) =>
              onUpdate({ tags: composeTags(task.label, val, task.otherTags) })
            }
          />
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
  onCreateSubtask: _,
  canHaveSubtask: __,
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
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchFilters, setSearchFilters] = useState({ project: "all" });
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keyboard shortcut for search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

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
  }, [filters.project, filters.status, refreshNonce]);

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

  const allTaskViews = useMemo(() => {
    return tasks.map((t) =>
      buildTaskView(
        t,
        projectLookup.get(t.projectSlug) || t.projectSlug,
        projectMembers
      )
    );
  }, [tasks, projectLookup, projectMembers]);

  const taskViews = useMemo(() => {
    let filtered = allTaskViews;

    if (filters.priority !== "all") {
      filtered = filtered.filter((t) => t.priority === filters.priority);
    }

    if (filters.view === "mine" && profile?.id) {
      const filterMine = (list: TaskView[]): TaskView[] => {
        return list.reduce((acc: TaskView[], t) => {
          const isAssigned = t.assigneeIds.includes(profile.id);
          const childTasks = t.children ? filterMine(t.children) : [];
          if (isAssigned || childTasks.length > 0) {
            acc.push({ ...t, children: childTasks });
          }
          return acc;
        }, []);
      };
      filtered = filterMine(filtered);
    }

    return filtered;
  }, [allTaskViews, filters.priority, filters.view, profile?.id]);

  const projectGroups = useMemo(() => {
    const groupsMap = new Map<string, TaskView[]>();

    // Ensure the specifically filtered project is always included
    if (filters.project !== "all") {
      groupsMap.set(filters.project, []);
    }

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

  // Search Results (independent of main task list)
  const [searchResults, setSearchResults] = useState<TaskView[]>([]);
  useEffect(() => {
    if (!debouncedQuery.trim()) {
      setSearchResults([]);
      return;
    }
    fetchTasks({
      search: debouncedQuery,
      projectSlug:
        searchFilters.project !== "all" ? searchFilters.project : undefined,
      includeChildren: true,
      limit: 200,
    }).then((payload) => {
      const results = (payload.items || []).map((t) =>
        buildTaskView(
          t,
          projectLookup.get(t.projectSlug) || t.projectSlug,
          projectMembers
        )
      );
      setSearchResults(results);
    });
  }, [debouncedQuery, searchFilters.project, projectLookup, projectMembers]);

  // --- Handlers ---

  const handleUpdateTask = async (
    task: TaskView,
    payload: Partial<UpdateTaskPayload>
  ) => {
    try {
      const finalPayload = { ...payload };
      if (finalPayload.state === "Done") {
        finalPayload.progress = 100;
      }

      // Optimistic update
      setTasks((prev) => {
        const updateInTree = (list: ApiTask[]): ApiTask[] => {
          return list.map((t) => {
            if (t.id === task.id) return { ...t, ...finalPayload } as ApiTask;
            if (t.children) return { ...t, children: updateInTree(t.children) };
            return t;
          });
        };
        return updateInTree(prev);
      });

      await updateTask(task.projectSlug, task.number, finalPayload);
      if (payload.title || payload.state || payload.assignees) {
        toast.success("Task updated");
        setRefreshNonce((n) => n + 1);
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
        if (targetStatus === "Done") {
          updates.progress = 100;
        }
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
            <Popover open={isSearchOpen} onOpenChange={setIsSearchOpen}>
              <PopoverTrigger asChild>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#71717a] group-focus-within:text-slate-300 transition-colors" />
                  <Input
                    ref={searchInputRef}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      if (!isSearchOpen) setIsSearchOpen(true);
                    }}
                    onFocus={() => setIsSearchOpen(true)}
                    placeholder="Search tasks"
                    className="h-9 pl-9 pr-12 w-[280px] bg-[#0a0a0a] border-[#404040] border-[1px] rounded-[10px] text-sm text-[#e5e5e5] placeholder:text-[#71717a] transition-all focus-visible:ring-1 focus-visible:ring-white/10"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5 px-2 py-1 rounded-md border border-[#27272a] bg-[#18181b] text-[11px] font-medium text-[#71717a] select-none pointer-events-none">
                    <span className="text-xs scale-90">⌘</span>
                    <span>K</span>
                  </div>
                </div>
              </PopoverTrigger>
              <PopoverContent
                side="bottom"
                align="end"
                sideOffset={12}
                className="p-0 border-none bg-transparent shadow-none w-auto"
                onOpenAutoFocus={(e) => e.preventDefault()}
              >
                <SearchWidget
                  query={query}
                  results={searchResults.map((t) => ({
                    id: t.id,
                    displayId: t.displayId,
                    title: t.title,
                    state: t.state,
                    stateSlug: t.stateSlug,
                    updatedAt: t.updatedAt,
                    assignees: t.assignees.map((a) => ({
                      id: a.id,
                      avatarUrl: a.avatarUrl,
                      initials: a.initials,
                    })),
                    priority: t.priority,
                  }))}
                  projects={projects}
                  selectedProject={searchFilters.project}
                  onSelectProject={(slug) =>
                    setSearchFilters((f) => ({ ...f, project: slug }))
                  }
                  onTaskClick={(task) => {
                    setActiveTaskId(task.id);
                    setIsSearchOpen(false);
                  }}
                />
              </PopoverContent>
            </Popover>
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
                          {(filters.status !== "all"
                            ? [filters.status]
                            : STATUS_PRESETS.filter(
                                (s) =>
                                  ["Todo", "In Progress", "Done"].includes(s) ||
                                  group.tasks.some(
                                    (t) => t.stateSlug === toStateSlug(s)
                                  )
                              )
                          ).map((status) => (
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
        tasks={allTaskViews}
      />

      <TaskSheetDetail
        taskId={activeTaskId}
        tasks={[...allTaskViews, ...searchResults]}
        projectMembers={projectMembers}
        onClose={() => setActiveTaskId(null)}
        onNavigate={(id) => setActiveTaskId(id)}
        onUpdate={handleUpdateTask}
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
  tasks: allTasks,
  projectMembers,
  onClose,
  onNavigate,
  onUpdate,
}: {
  taskId: number | null;
  tasks: TaskView[];
  projectMembers: Record<string, ProjectMember[]>;
  onClose: () => void;
  onNavigate: (id: number) => void;
  onUpdate: (task: any, payload: any) => Promise<void>;
}) {
  const [commentText, setCommentText] = useState("");
  const task = useMemo(() => {
    if (taskId === null) return null;
    const findInTree = (list: TaskView[]): TaskView | null => {
      for (const t of list) {
        if (t.id === taskId) return t;
        if (t.children) {
          const found = findInTree(t.children);
          if (found) return found;
        }
      }
      return null;
    };
    return findInTree(allTasks);
  }, [taskId, allTasks]);

  const mockActivities: TaskActivity[] = useMemo(() => {
    if (!task) return [];
    return [
      {
        id: "1",
        type: "task_created",
        userId: "user-1",
        userName: "Antigravity",
        userAvatar:
          "https://api.dicebear.com/7.x/avataaars/svg?seed=Antigravity",
        createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: "2",
        type: "state_changed",
        userId: "user-2",
        userName: "John Doe",
        userAvatar: "https://api.dicebear.com/7.x/avataaars/svg?seed=John",
        oldValue: "Backlog",
        newValue: "Todo",
        createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: "3",
        type: "comment",
        userId: "user-3",
        userName: "Jane Smith",
        userAvatar: "https://api.dicebear.com/7.x/avataaars/svg?seed=Jane",
        commentBody:
          "I've started looking into the initial design requirements.",
        createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: "4",
        type: "state_changed",
        userId: "user-1",
        userName: "Antigravity",
        userAvatar:
          "https://api.dicebear.com/7.x/avataaars/svg?seed=Antigravity",
        oldValue: "Todo",
        newValue: "In Progress",
        createdAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ];
  }, [task]);

  if (!task) return null;

  const { priority, label } = parseTagMetadata(task.raw.tags);
  const completedSubtasks = (task.children || []).filter(
    (c) => c.state === "Done"
  ).length;
  const totalSubtasks = (task.children || []).length;

  const handleCopyLink = () => {
    const url = `${window.location.origin}/tasks/${task.number}`;
    navigator.clipboard.writeText(url);
    toast.success("Link copied to clipboard");
  };

  return (
    <Sheet open={taskId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[400px] bg-[#111213] border-l border-white/[0.04] p-0 m-4 rounded-lg flex flex-col gap-0 overflow-hidden shadow-2xl max-h-[calc(100vh-2rem)]"
      >
        {/* Header Actions */}
        <div className="flex items-center justify-between px-6 py-2 border-b border-white/[0.04]">
          <SheetTitle className="text-sm font-medium text-[#A3A3A3]">
            Task details
          </SheetTitle>
          <div className="flex items-center gap-1.5 mr-8">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-slate-400 hover:text-white"
              onClick={handleCopyLink}
            >
              <LinkIcon className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-slate-400 hover:text-white"
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-8">
          {/* Tabs & Meta Actions */}
          <Tabs defaultValue="description">
            <div className="flex items-center justify-between">
              <TabsList className="bg-[#262626] h-9 p-0.5 max-w-max">
                <TabsTrigger
                  value="description"
                  className="data-[state=active]:bg-[#1A1A1A] h-8 text-[13px] font-medium"
                >
                  Description
                </TabsTrigger>
                <TabsTrigger
                  value="activity"
                  className="data-[state=active]:bg-[#1A1A1A] h-8 text-[13px] font-medium"
                >
                  Activity
                </TabsTrigger>
              </TabsList>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-slate-400"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </div>

            <TabsContent value="description" className="space-y-8 mt-6">
              {/* Title and Description */}
              <div className="space-y-4">
                <div className="group/title relative">
                  <textarea
                    value={task.title}
                    onChange={(e) => onUpdate(task, { title: e.target.value })}
                    className="w-full text-2xl font-bold text-white leading-tight bg-transparent border-none focus:ring-0 p-0 resize-none min-h-[1em]"
                    rows={1}
                    onInput={(e) => {
                      const target = e.target as HTMLTextAreaElement;
                      target.style.height = "auto";
                      target.style.height = target.scrollHeight + "px";
                    }}
                  />
                </div>
                <textarea
                  value={task.description || ""}
                  onChange={(e) =>
                    onUpdate(task, { description: e.target.value })
                  }
                  placeholder="Add description..."
                  className="w-full text-sm text-[#EEEFFC] leading-relaxed bg-transparent border-none focus:ring-0 p-0 resize-none min-h-[100px]"
                />
              </div>

              {/* Mock Attachments */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 p-3 bg-[#4345632C] border border-[#52526F40] rounded-xl hover:bg-white/[0.04] transition-colors cursor-pointer group"
                  >
                    <div className="h-10 w-10 bg-white/[0.05] rounded-lg flex items-center justify-center">
                      <FileText className="h-5 w-5 text-slate-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-slate-200 truncate">
                        Attached{i === 1 ? "" : "2"}.pdf
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        5.11 MB
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-600 group-hover:text-slate-400 transition-colors" />
                  </div>
                ))}
                <div className="flex items-center gap-2 p-1 cursor-pointer">
                  <p className="text-xs font-medium text-[#A3A3A3]">
                    Attach file
                  </p>
                  <PlusIcon className="h-4 w-4 text-[#858699]" />
                </div>
              </div>

              <div className="h-[1px] bg-white/[0.04] -mx-6" />

              {/* Properties List */}
              <div className="space-y-5">
                <PropertyRow label="Status">
                  <Select
                    value={task.state}
                    onValueChange={(val) => onUpdate(task, { state: val })}
                  >
                    <SelectTrigger className="h-auto p-0 border-none bg-transparent focus:ring-0 shadow-none hover:bg-white/5 px-2 -ml-2 py-1 rounded-md transition-colors w-fit">
                      <div className="flex items-center gap-2 text-[#EEEFFC]">
                        <TaskStatusIcon
                          stateSlug={toStateSlug(task.state)}
                          className="h-3.5 w-3.5"
                        />
                        <span className="text-[13px] font-medium">
                          {task.state}
                        </span>
                      </div>
                    </SelectTrigger>
                    <SelectContent className="bg-[#1A1B1E] border-white/10 text-slate-200">
                      {STATUS_PRESETS.map((s) => (
                        <SelectItem key={s} value={s}>
                          <div className="flex items-center gap-2">
                            <TaskStatusIcon
                              stateSlug={toStateSlug(s)}
                              className="h-3.5 w-3.5"
                            />
                            <span>{s}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </PropertyRow>

                <PropertyRow label="Priority">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button className="flex items-center gap-2 text-[#EEEFFC] hover:bg-white/5 px-2 -ml-2 py-1 rounded-md transition-colors w-fit">
                        <PriorityIndicator priority={priority} />
                        <span className="text-[13px] font-medium capitalize">
                          {priority || "No priority"}
                        </span>
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="w-32 bg-[#1A1B1E] border-white/10 text-slate-200"
                    >
                      {PRIORITY_OPTIONS.map((opt) => (
                        <DropdownMenuItem
                          key={opt.value}
                          onSelect={() =>
                            onUpdate(task, {
                              tags: composeTags(
                                label,
                                opt.value,
                                parseTagMetadata(task.raw.tags).otherTags
                              ),
                            })
                          }
                          className="flex items-center gap-2"
                        >
                          <PriorityIndicator priority={opt.value} />
                          <span className="text-[13px] font-medium">
                            {opt.label}
                          </span>
                          {opt.value === priority && (
                            <Check className="h-3.5 w-3.5 ml-auto text-primary" />
                          )}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </PropertyRow>

                <PropertyRow label="Assignee">
                  <Popover>
                    <PopoverTrigger asChild>
                      <button className="flex items-center gap-2 text-[#EEEFFC] hover:bg-white/5 px-2 -ml-2 py-1 rounded-md transition-colors w-fit">
                        {task.assignees && task.assignees.length > 0 ? (
                          <>
                            <Avatar className="h-5 w-5">
                              <AvatarImage src={task.assignees[0].avatarUrl} />
                              <AvatarFallback className="text-[10px] bg-white/10">
                                {task.assignees[0].initials}
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-[13px] font-medium">
                              {task.assignees[0].name}
                            </span>
                          </>
                        ) : (
                          <>
                            <User className="h-4.5 w-4.5 text-[#858699]" />
                            <span className="text-[13px] font-medium text-[#858699]">
                              Unassigned
                            </span>
                          </>
                        )}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-64 p-2 bg-[#1A1B1E] border-white/10 text-slate-200">
                      <div className="space-y-1">
                        {(projectMembers[task.projectSlug] || []).map((m) => (
                          <button
                            key={m.userId}
                            onClick={() =>
                              onUpdate(task, { assignees: [m.userId] })
                            }
                            className="w-full flex items-center gap-2 px-2 py-1.5 hover:bg-white/5 rounded-md transition-colors"
                          >
                            <Avatar className="h-6 w-6">
                              <AvatarImage src={m.avatarUrl} />
                              <AvatarFallback className="text-[10px]">
                                {initialsFromName(m.userName || m.name || "")}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex-1 text-left">
                              <p className="text-xs font-medium">
                                {m.userName || m.name}
                              </p>
                            </div>
                            {task.assignees?.some((a) => a.id === m.userId) && (
                              <Check className="h-3 w-3 text-blue-500" />
                            )}
                          </button>
                        ))}
                        <button
                          onClick={() => onUpdate(task, { assignees: [] })}
                          className="w-full flex items-center gap-2 px-2 py-1.5 hover:bg-white/5 rounded-md text-slate-400"
                        >
                          <User className="h-4 w-4" />
                          <span className="text-xs">Unassign</span>
                        </button>
                      </div>
                    </PopoverContent>
                  </Popover>
                </PropertyRow>

                <PropertyRow label="Labels">
                  <div className="flex items-center gap-2">
                    <Select
                      value={label}
                      onValueChange={(val) =>
                        onUpdate(task, {
                          tags: composeTags(
                            val,
                            priority,
                            parseTagMetadata(task.raw.tags).otherTags
                          ),
                        })
                      }
                    >
                      <SelectTrigger className="h-auto p-0 border-none bg-transparent focus:ring-0 shadow-none w-fit">
                        <Badge
                          variant="outline"
                          className="text-[11px] uppercase font-bold bg-white/5 border-white/10 text-slate-400 hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          {label}
                        </Badge>
                      </SelectTrigger>
                      <SelectContent className="bg-[#1A1B1E] border-white/10 text-slate-200">
                        {LABEL_OPTIONS.map((l) => (
                          <SelectItem key={l.value} value={l.value}>
                            {l.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <button className="text-[11px] font-bold text-slate-500 hover:text-slate-300 flex items-center gap-1 transition-colors">
                      <Plus className="h-3 w-3" /> Add label
                    </button>
                  </div>
                </PropertyRow>

                <PropertyRow label="Progress">
                  <div className="flex items-center gap-3 w-full max-w-[240px]">
                    <div className="flex-1 relative h-1.5 flex items-center group/slider">
                      {/* Track background */}
                      <div className="absolute inset-x-0 h-full bg-white/5 rounded-full overflow-hidden">
                        {/* Filled part */}
                        <div
                          className="absolute left-0 top-0 h-full bg-white transition-all duration-150"
                          style={{ width: `${task.progress}%` }}
                        />
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={task.progress}
                        onChange={(e) =>
                          onUpdate(task, { progress: parseInt(e.target.value) })
                        }
                        className="relative w-full h-full bg-transparent appearance-none cursor-pointer z-10 
                          [&::-webkit-slider-thumb]:appearance-none 
                          [&::-webkit-slider-thumb]:w-3 
                          [&::-webkit-slider-thumb]:h-3 
                          [&::-webkit-slider-thumb]:rounded-full 
                          [&::-webkit-slider-thumb]:bg-black 
                          [&::-webkit-slider-thumb]:border-2 
                          [&::-webkit-slider-thumb]:border-white 
                          [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgba(255,255,255,0.1)]
                          [&::-webkit-slider-thumb]:transition-transform
                          group-hover/slider:[&::-webkit-slider-thumb]:scale-110"
                      />
                    </div>
                    <span className="text-[13px] font-mono text-[#858699] min-w-[36px] text-right">
                      {task.progress}%
                    </span>
                  </div>
                </PropertyRow>

                <PropertyRow label="Project">
                  <span className="text-[13px] font-medium text-[#EEEFFC]">
                    {task.projectSlug.toUpperCase()}
                  </span>
                </PropertyRow>

                {task.parentTaskId && (
                  <PropertyRow label="Parent">
                    <button
                      onClick={() => onNavigate(task.parentTaskId!)}
                      className="text-[13px] font-medium text-blue-400 hover:text-blue-300 hover:underline transition-colors"
                    >
                      {task.raw.parentNumber
                        ? `${task.projectSlug}-${task.raw.parentNumber}`
                        : "Go to parent"}
                    </button>
                  </PropertyRow>
                )}
              </div>

              <div className="h-[1px] bg-white/[0.04] -mx-6" />

              {/* Sub-issues Section */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <ChevronRight className="h-4 w-4 text-[#EEEFFC]" />
                    <h3 className="text-xs text-[#858699] tracking-tight">
                      Sub-issues
                    </h3>
                    <div className="flex items-center gap-1.5 ml-2">
                      <div className="h-4 w-4 border-2 border-white/5 rounded-full border-t-blue-500 animate-[spin_3s_linear_infinite]" />
                      <span className="text-[11px] font-mono text-[#EEEFFC]">
                        {completedSubtasks}/{totalSubtasks}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-[#EEEFFC]"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-[#EEEFFC]"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent
                        className="w-80 p-0 bg-[#1A1B1E] border-white/10"
                        align="end"
                      >
                        <Command className="bg-transparent">
                          <CommandInput
                            placeholder="Search existing tasks..."
                            className="text-slate-200"
                          />
                          <CommandList>
                            <CommandEmpty className="text-slate-500 py-4 text-xs">
                              No tasks found.
                            </CommandEmpty>
                            <CommandGroup className="px-2 pb-2">
                              {allTasks
                                .filter(
                                  (t: TaskView) =>
                                    t.id !== task.id &&
                                    t.parentTaskId !== task.id
                                )
                                .map((t: TaskView) => (
                                  <CommandItem
                                    key={t.id}
                                    onSelect={() => {
                                      onUpdate(t, { parentTaskId: task.id });
                                    }}
                                    className="aria-selected:bg-white/5 cursor-pointer rounded-md py-2"
                                  >
                                    <div className="flex items-center gap-2 overflow-hidden">
                                      <TaskStatusIcon
                                        stateSlug={toStateSlug(t.state)}
                                        className="h-3.5 w-3.5 shrink-0"
                                      />
                                      <span className="text-xs font-mono text-slate-500 shrink-0">
                                        {t.projectSlug
                                          .toUpperCase()
                                          .slice(0, 2)}
                                        -{t.number}
                                      </span>
                                      <span className="text-[13px] text-slate-200 truncate font-medium">
                                        {t.title}
                                      </span>
                                    </div>
                                  </CommandItem>
                                ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>

                <div className="space-y-0.5 border border-white/[0.04] rounded-xl bg-white/[0.01] overflow-hidden">
                  {task.children?.map((child) => (
                    <button
                      key={child.id}
                      onClick={() => onNavigate(child.id)}
                      className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-white/[0.03] transition-colors group/sub"
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <TaskStatusIcon
                          stateSlug={toStateSlug(child.state)}
                          className="h-4 w-4"
                        />
                        <span className="text-xs font-mono text-[#858699] w-12 text-left">
                          {child.projectSlug.toUpperCase().slice(0, 2)}-
                          {child.number}
                        </span>
                        <span className="text-[13px] font-medium text-[#EEEFFC] truncate pr-2">
                          {child.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge
                          variant="outline"
                          className="hidden sm:inline-flex text-[10px] font-bold uppercase py-1 px-2 bg-[#0A0A0A] border-[#404040] text-[#FAFAFA]"
                        >
                          {parseTagMetadata(child.raw.tags).label}
                        </Badge>
                        <div className="flex -space-x-1.5">
                          {child.assignees?.[0] ? (
                            <Avatar className="h-5 w-5 border border-[#0C0C0E]">
                              <AvatarImage src={child.assignees[0].avatarUrl} />
                              <AvatarFallback className="text-[8px]">
                                {initialsFromName(child.assignees[0].name)}
                              </AvatarFallback>
                            </Avatar>
                          ) : (
                            <User className="h-4.5 w-4.5 text-[#858699]" />
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                  {!task.children?.length && (
                    <div className="px-4 py-8 text-center text-xs text-[#EEEFFC] uppercase tracking-widest bg-white/[0.01]">
                      No sub-issues
                    </div>
                  )}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="activity" className="space-y-8 mt-6">
              {/* Created from meeting */}
              <div className="space-y-3">
                <button className="flex items-center justify-between w-full group/sec">
                  <div className="flex items-center gap-2 text-[#A3A3A3]">
                    <ChevronRight className="h-4 w-4 rotate-90" />
                    <span className="text-xs font-medium uppercase tracking-wider">
                      Created from meeting
                    </span>
                  </div>
                  <Plus className="h-3.5 w-3.5 text-[#858699] opacity-0 group-hover/sec:opacity-100 transition-opacity" />
                </button>
                <div className="p-4 bg-[#262626] rounded-xl border border-white/[0.04] space-y-1">
                  <p className="text-sm font-medium text-white">
                    Design Review
                  </p>
                  <p className="text-xs text-[#858699]">
                    Dec 12, 11:30am - 12:30pm
                  </p>
                </div>
              </div>

              {/* Video updates */}
              <div className="space-y-3">
                <button className="flex items-center justify-between w-full group/sec">
                  <div className="flex items-center gap-2 text-[#A3A3A3]">
                    <ChevronRight className="h-4 w-4 rotate-90" />
                    <span className="text-xs font-medium uppercase tracking-wider">
                      Video updates
                    </span>
                  </div>
                  <Plus className="h-3.5 w-3.5 text-[#858699] opacity-0 group-hover/sec:opacity-100 transition-opacity" />
                </button>
                <div className="p-4 bg-[#262626] rounded-xl border border-white/[0.04] space-y-1">
                  <p className="text-sm font-medium text-white">
                    GW- work updates- 29 Dec
                  </p>
                  <p className="text-xs text-[#858699]">Dec 29, 10:00pm</p>
                </div>
              </div>

              <div className="h-[1px] bg-white/[0.04] -mx-6" />

              {/* Activity Timeline */}
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Activity</h3>
                  <div className="flex -space-x-2">
                    {Array.from(new Set(mockActivities.map((a) => a.userId)))
                      .slice(0, 3)
                      .map((uid) => {
                        const activity = mockActivities.find(
                          (a) => a.userId === uid
                        );
                        return (
                          <Avatar
                            key={uid}
                            className="h-6 w-6 border-2 border-[#1A1B1E]"
                          >
                            <AvatarImage src={activity?.userAvatar} />
                            <AvatarFallback className="text-[8px]">
                              {initialsFromName(activity?.userName || "")}
                            </AvatarFallback>
                          </Avatar>
                        );
                      })}
                  </div>
                </div>

                <div className="relative pl-6 space-y-8 before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-[1px] before:bg-white/[0.06]">
                  {mockActivities.map((activity) => (
                    <div key={activity.id} className="relative">
                      <div className="absolute -left-[23px] top-1 h-2.5 w-2.5 rounded-full bg-[#1A1B1E] border border-[#858699] flex items-center justify-center">
                        {activity.type === "state_changed" && (
                          <div className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                        )}
                        {activity.type === "comment" && (
                          <div className="h-1.5 w-1.5 rounded-full bg-green-500" />
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-baseline gap-2 text-sm">
                          <span className="font-semibold text-white">
                            {activity.userName}
                          </span>
                          <span className="text-[#858699]">
                            {activity.type === "task_created" &&
                              "created the issue."}
                            {activity.type === "state_changed" &&
                              `changed status from ${activity.oldValue} to ${activity.newValue}.`}
                            {activity.type === "title_updated" &&
                              "updated the title."}
                            {activity.type === "description_updated" &&
                              "updated the description."}
                          </span>
                          <span className="text-xs text-[#52526F]">
                            {formatTimeAgo(activity.createdAt)}
                          </span>
                        </div>
                        {activity.type === "comment" && (
                          <div className="mt-2 text-[#EEEFFC] text-sm leading-relaxed">
                            {activity.commentBody}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  {/* Comment Input */}
                  <div className="relative pt-4">
                    <User className="h-4.5 w-4.5 m-auto mt-1 text-[#858699]" />
                    <div className="bg-[#262626] rounded-xl border border-white/[0.04] p-3 space-y-3">
                      <textarea
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="Leave a comment..."
                        className="w-full bg-transparent border-none focus:ring-0 text-sm p-0 resize-none min-h-[80px] text-[#EEEFFC]"
                      />
                      <div className="flex items-center justify-between pt-2 border-t border-white/[0.04]">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-[#858699]"
                        >
                          <LinkIcon className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          className="bg-white text-black hover:bg-slate-200 h-8 font-semibold rounded-lg px-4"
                          onClick={() => {}}
                          disabled={!commentText.trim()}
                        >
                          Comment
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function PropertyRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <div className="text-[13px] font-medium text-[#858699] pr-4">{label}</div>
      <div className="flex-1 flex justify-end">{children}</div>
    </div>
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
  tasks: TaskView[];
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
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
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
                            (t: TaskView) =>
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
                        const updates: Partial<TaskFormState> = { state: s };
                        if (s === "Done") {
                          updates.progress = 100;
                        }
                        setForm((f) => ({ ...f, ...updates }));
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
                  <button className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[13px] font-medium">
                    <PriorityIndicator priority={form.priority} />
                    <span className="text-slate-300">
                      {PRIORITY_OPTIONS.find((p) => p.value === form.priority)
                        ?.label || "Priority"}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23] w-32">
                  {PRIORITY_OPTIONS.map((p) => (
                    <DropdownMenuItem
                      key={p.value}
                      onSelect={() =>
                        setForm((f) => ({ ...f, priority: p.value }))
                      }
                      className="text-xs flex items-center gap-2"
                    >
                      <PriorityIndicator priority={p.value} />
                      {p.label}
                      {p.value === form.priority && (
                        <Check className="h-3 w-3 ml-auto text-primary" />
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Assignee */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[13px] font-medium text-slate-300">
                    <User className="h-4.5 w-4.5 text-[#D2D3E0]" />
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
                              (t: TaskView) =>
                                t.projectSlug === form.projectSlug
                            )
                            .map((t: TaskView) => (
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
                            <button className="h-7 flex items-center gap-2 px-2 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[11px] font-medium">
                              <PriorityIndicator
                                priority={subTaskInput.priority}
                              />
                              <span className="text-slate-400">
                                {PRIORITY_OPTIONS.find(
                                  (p) => p.value === subTaskInput.priority
                                )?.label || "Priority"}
                              </span>
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23] w-32">
                            {PRIORITY_OPTIONS.map((p) => (
                              <DropdownMenuItem
                                key={p.value}
                                onSelect={() =>
                                  setSubTaskInput((prev) => ({
                                    ...prev,
                                    priority: p.value,
                                  }))
                                }
                                className="flex items-center gap-2 text-[11px]"
                              >
                                <PriorityIndicator priority={p.value} />
                                {p.label}
                                {p.value === subTaskInput.priority && (
                                  <Check className="h-3 w-3 ml-auto" />
                                )}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>

                        {/* Assignee */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button className="h-7 flex items-center gap-1.5 px-2 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] transition-colors text-[11px] font-medium text-slate-400">
                              <User className="h-4.5 w-4.5" />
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
