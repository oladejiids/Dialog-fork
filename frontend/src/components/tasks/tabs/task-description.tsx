import type { ProjectMember, TaskView } from "@/types/tasks";
import {
  Check,
  ChevronRight,
  FileText,
  MoreHorizontal,
  Plus,
  PlusIcon,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  LABEL_OPTIONS,
  PRIORITY_OPTIONS,
  STATUS_PRESETS,
} from "@/constants/tasks";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { PropertyRow } from "../sheet-detail";
import { TaskStatusIcon } from "../task-status-icon";
import {
  composeTags,
  initialsFromName,
  parseTagMetadata,
  toStateSlug,
} from "../util";
import { PriorityIndicator } from "../priority-indicator";
import { UserIcon as User } from "../../ui/user";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function TaskDescription({
  task,
  allTasks,
  projectMembers,
  onUpdate,
  onNavigate,
}: {
  task: TaskView;
  allTasks: TaskView[];
  projectMembers: Record<string, ProjectMember[]>;
  onUpdate: (task: TaskView, payload: any) => Promise<void>;
  onNavigate: (id: number) => void;
}) {
  const { priority, label } = parseTagMetadata(task.raw.tags);
  const completedSubtasks = (task.children || []).filter(
    (c) => c.state === "Done"
  ).length;
  return (
    <>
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
          onChange={(e) => onUpdate(task, { description: e.target.value })}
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
              <p className="text-[11px] text-slate-500 font-mono">5.11 MB</p>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-600 group-hover:text-slate-400 transition-colors" />
          </div>
        ))}
        <div className="flex items-center gap-2 p-1 cursor-pointer">
          <p className="text-xs font-medium text-[#A3A3A3]">Attach file</p>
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
                <span className="text-[13px] font-medium">{task.state}</span>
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
                        task.label,
                        opt.value,
                        parseTagMetadata(task.raw.tags).otherTags
                      ),
                    })
                  }
                  className="flex items-center gap-2"
                >
                  <PriorityIndicator priority={opt.value} />
                  <span className="text-[13px] font-medium">{opt.label}</span>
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
                    onClick={() => onUpdate(task, { assignees: [m.userId] })}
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
              value={task.label}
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
                  {task.label}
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
                {task.children.filter((s) => s.state === "Done").length}/
                {(task.children || []).length}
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
                            t.id !== task.id && t.parentTaskId !== task.id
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
                                {t.projectSlug.toUpperCase().slice(0, 2)}-
                                {t.number}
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
                  {child.projectSlug.toUpperCase().slice(0, 2)}-{child.number}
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
    </>
  );
}
