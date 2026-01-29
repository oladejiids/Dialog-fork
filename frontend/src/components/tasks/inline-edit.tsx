import { useState, useRef, useEffect } from "react";
import { Check } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { ProjectMember, TaskView } from "@/types/tasks";
import { PriorityIndicator } from "../tasks/priority-indicator";
import { UserIcon as User } from "../ui/user";
import { TaskStatusIcon } from "./task-status-icon";
import { initialsFromName, toStateSlug } from "./util";
import {
  LABEL_OPTIONS,
  PRIORITY_OPTIONS,
  STATUS_PRESETS,
} from "@/constants/tasks";

export function InlineTitleEdit({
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
    setVal(value);
  }, [value]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  // Debounce title updates
  useEffect(() => {
    if (!editing || val === value) return;
    const timer = setTimeout(() => {
      onSave(val);
    }, 500);
    return () => clearTimeout(timer);
  }, [val, value, onSave, editing]);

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
        className="h-7 py-0 px-1 m-px text-sm bg-transparent border-none focus-visible:ring-1 focus-visible:ring-primary/50 w-[calc(100%-2px)]"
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

export function InlineStatusEdit({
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

export function InlineLabelEdit({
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

export function InlinePriorityEdit({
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

export function InlineAssigneeEdit({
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
            <User className="h-5 w-5 text-muted-foreground/50" />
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
