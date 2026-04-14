import { useState, useEffect } from "react";
import type { ProjectMember, TaskView } from "@/types/tasks";
import { PropertyRow } from "../sheet-detail";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  buildTaskView,
  composeTags,
  initialsFromName,
  parseTagMetadata,
  toStateSlug,
} from "../util";
import { TaskStatusIcon } from "../task-status-icon";
import {
  LABEL_OPTIONS,
  PRIORITY_OPTIONS,
  STATUS_PRESETS,
} from "@/constants/tasks";
import { fetchTasks } from "@/lib/tasks-api";
import { PriorityIndicator } from "../priority-indicator";
import { Check, Plus, X } from "lucide-react";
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
import { UserIcon as User } from "../../ui/user";
import { Badge } from "@/components/ui/badge";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { format } from "date-fns";
import { cn } from "@/lib/utils";

export function DescriptionProperties({
  task,
  allTasks,
  workstreamOptions,
  projectMembers,
  onUpdate,
  onNavigate,
}: {
  task: TaskView;
  allTasks: TaskView[];
  workstreamOptions: string[];
  projectMembers: Record<string, ProjectMember[]>;
  onUpdate: (task: TaskView, payload: any) => Promise<void>;
  onNavigate: (id: number) => void;
}) {
  const { priority, label } = parseTagMetadata(task.raw.tags);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<TaskView[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [tempProgress, setTempProgress] = useState(task.progress);

  // Sync tempProgress when task.progress changes from outside (e.g. from server)
  useEffect(() => {
    setTempProgress(task.progress);
  }, [task.progress]);

  const isProgressChanged = tempProgress !== task.progress;
  const trimmedCurrentWorkstream = (task.raw.subproject || "").trim();
  const hasLegacyWorkstream =
    trimmedCurrentWorkstream !== "" &&
    !workstreamOptions.includes(trimmedCurrentWorkstream);
  const selectedWorkstreamValue =
    trimmedCurrentWorkstream === "" ? "__none__" : trimmedCurrentWorkstream;

  const handleConfirmProgress = async () => {
    try {
      await onUpdate(task, { progress: tempProgress });
    } catch (error) {
      // Error is handled in onUpdate (toast.error)
      setTempProgress(task.progress); // Revert on failure
    }
  };

  const handleCancelProgress = () => {
    setTempProgress(task.progress);
  };

  useEffect(() => {
    if (searchQuery.length < 3) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const response = await fetchTasks({
          search: searchQuery,
          projectSlug: task.projectSlug,
          limit: 20,
        });

        const views = response.items.map((t) =>
          buildTaskView(t, task.projectName, projectMembers)
        );
        setSearchResults(views);
      } catch (error) {
        console.error("Search failed", error);
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, task.projectSlug, task.projectName, projectMembers]);

  return (
    <>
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
                        label,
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

        <PropertyRow label="Assignees">
          <Popover>
            <PopoverTrigger asChild>
              <button className="flex items-center gap-2 text-[#EEEFFC] hover:bg-white/5 px-2 sm:-ml-2 py-1 rounded-md transition-colors w-full sm:w-fit sm:max-w-[240px] min-w-0">
                {task.assignees && task.assignees.length > 0 ? (
                  <div className="flex items-center -space-x-2 overflow-hidden">
                    {task.assignees.map((a) => (
                      <Avatar
                        key={a.id}
                        className="h-5 w-5 border-2 border-[#0D0E11] ring-0"
                      >
                        <AvatarImage src={a.avatarUrl} />
                        <AvatarFallback className="text-[10px] bg-white/10 uppercase">
                          {a.initials}
                        </AvatarFallback>
                      </Avatar>
                    ))}
                    <span className="ml-3 text-[13px] font-medium truncate">
                      {task.assignees.length === 1
                        ? task.assignees[0].name
                        : `${task.assignees.length} assignees`}
                    </span>
                  </div>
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
                {(projectMembers[task.projectSlug] || []).map((m) => {
                  const isAssigned = task.assignees?.some(
                    (a) => a.id === m.userId
                  );
                  return (
                    <button
                      key={m.userId}
                      onClick={() => {
                        const currentIds =
                          task.assignees?.map((a) => a.id) || [];
                        const newIds = isAssigned
                          ? currentIds.filter((id) => id !== m.userId)
                          : [...currentIds, m.userId];
                        onUpdate(task, { assignees: newIds });
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 hover:bg-white/5 rounded-md transition-colors"
                    >
                      <Avatar className="h-6 w-6">
                        <AvatarImage src={m.avatarUrl} />
                        <AvatarFallback className="text-[10px] uppercase">
                          {initialsFromName(m.userName || m.name || "")}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 text-left">
                        <p className="text-xs font-medium">
                          {m.userName || m.name}
                        </p>
                      </div>
                      {isAssigned && (
                        <Check className="h-3 w-3 text-blue-500" />
                      )}
                    </button>
                  );
                })}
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
          <div className="flex items-center gap-3 w-full sm:max-w-[260px]">
            <div className="flex-1 relative h-1.5 flex items-center group/slider">
              {/* Track background */}
              <div className="absolute inset-x-0 h-full bg-white/5 rounded-full overflow-hidden">
                {/* Filled part */}
                <div
                  className="absolute left-0 top-0 h-full bg-white transition-all duration-150"
                  style={{ width: `${tempProgress}%` }}
                />
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={tempProgress}
                onChange={(e) => setTempProgress(parseInt(e.target.value))}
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
            <div className="flex items-center gap-1.5 min-w-[36px] justify-end">
              <span className="text-[13px] font-mono text-[#858699]">
                {tempProgress}%
              </span>
              {isProgressChanged && (
                <div className="flex items-center gap-1 ml-1 animate-in fade-in zoom-in duration-200">
                  <button
                    onClick={handleConfirmProgress}
                    className="h-5 w-5 rounded-md bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 flex items-center justify-center transition-colors"
                    title="Confirm progress update"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    onClick={handleCancelProgress}
                    className="h-5 w-5 rounded-md bg-red-500/10 text-red-500 hover:bg-red-500/20 flex items-center justify-center transition-colors"
                    title="Cancel update"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </PropertyRow>

        <PropertyRow label="Project">
          <span className="text-[13px] font-medium text-[#EEEFFC]">
            {task.projectSlug.toUpperCase()}
          </span>
        </PropertyRow>

        <PropertyRow label="Workstream">
          <Select
            value={selectedWorkstreamValue}
            onValueChange={(value) =>
              onUpdate(task, {
                subproject: value === "__none__" ? null : value,
              })
            }
            disabled={workstreamOptions.length === 0}
          >
            <SelectTrigger className="h-8 w-full sm:w-[240px] max-w-full rounded-md border border-white/10 bg-white/5 px-2 text-[13px] text-[#EEEFFC] focus:ring-0">
              <span className="truncate">
                {task.raw.subproject ||
                  (workstreamOptions.length === 0
                    ? "No workstreams configured"
                    : "No workstream")}
              </span>
            </SelectTrigger>
            <SelectContent className="bg-[#1A1B1E] border-white/10 text-slate-200">
              <SelectItem value="__none__">No workstream</SelectItem>
              {hasLegacyWorkstream ? (
                <SelectItem value={trimmedCurrentWorkstream}>
                  {trimmedCurrentWorkstream} (legacy)
                </SelectItem>
              ) : null}
              {workstreamOptions.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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

        <PropertyRow label="Due Date">
          <div
            className={cn(
              "flex items-center gap-2 transition-all w-full sm:w-auto min-w-0",
              task.dueDate && "sm:mr-5"
            )}
          >
            <DateTimePicker
              date={task.dueDate ? new Date(task.dueDate) : undefined}
              onDateChange={(date) =>
                onUpdate(task, {
                  dueDate: date ? format(date, "yyyy-MM-dd'T'HH:mm:ssxxx") : "",
                })
              }
              showTime={false}
              placeholder="No due date"
            />
            {task.dueDate && (
              <button
                onClick={() => onUpdate(task, { dueDate: "" })}
                className="hover:bg-white/5 rounded-md text-slate-500 hover:text-slate-300 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </PropertyRow>

        <PropertyRow label="Dependencies">
          <div className="flex flex-col gap-1.5 items-start sm:items-end w-full min-w-0">
            <div className="flex flex-wrap gap-1.5 justify-start sm:justify-end w-full">
              {task.dependencyTasks?.map((depTask) => {
                return (
                  <Badge
                    key={depTask.id}
                    variant="outline"
                    className="inline-flex items-center gap-1.5 min-w-0 max-w-full bg-white/5 border-white/10 text-slate-300 text-[11px] py-0.5 hover:bg-white/10 transition-colors"
                  >
                    <span
                      className="cursor-pointer hover:text-white truncate max-w-[150px] sm:max-w-[190px]"
                      onClick={() => onNavigate(depTask.id)}
                    >
                      {depTask.projectSlug.toUpperCase()}-{depTask.number}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const currentDeps = task.raw.dependencies || [];
                        const newDeps = currentDeps.filter(
                          (n) => n !== depTask.number
                        );
                        onUpdate(task, { dependencies: newDeps });
                      }}
                      className="hover:text-red-400 transition-colors"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                );
              })}
            </div>
            <Popover>
              <PopoverTrigger asChild>
                <button className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 hover:text-slate-300 transition-colors w-fit px-2 py-1 sm:-mr-2 self-start sm:self-end">
                  <Plus className="h-3 w-3" /> Add dependency
                </button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[min(20rem,calc(100vw-1.5rem))] p-0 bg-[#1A1B1E] border-white/10 shadow-2xl"
                align="end"
                collisionPadding={12}
              >
                <Command
                  className="bg-transparent"
                  shouldFilter={searchQuery.length < 3}
                >
                  <CommandInput
                    placeholder="Search tasks..."
                    className="h-9 border-none focus:ring-0"
                    value={searchQuery}
                    onValueChange={setSearchQuery}
                  />
                  <CommandList className="max-h-[300px]">
                    {isSearching && (
                      <div className="p-4 text-center text-xs text-slate-500">
                        Searching...
                      </div>
                    )}
                    {!isSearching &&
                      searchQuery.length >= 3 &&
                      searchResults.length === 0 && (
                        <CommandEmpty className="p-4 text-center text-xs text-slate-500">
                          No tasks found.
                        </CommandEmpty>
                      )}
                    {!isSearching &&
                      searchQuery.length > 0 &&
                      searchQuery.length < 3 &&
                      (!allTasks || allTasks.length === 0) && (
                        <div className="p-4 text-center text-xs text-slate-500">
                          Type at least 3 characters to search...
                        </div>
                      )}
                    <CommandGroup>
                      {(searchQuery.length >= 3
                        ? searchResults
                        : allTasks || []
                      )
                        .filter(
                          (t) =>
                            t.id !== task.id &&
                            !task.raw.dependencies?.includes(t.number)
                        )
                        .slice(0, 50) // Limit results
                        .map((t) => (
                          <CommandItem
                            key={t.id}
                            onSelect={() => {
                              const currentDeps = task.raw.dependencies || [];
                              const newDeps = [...currentDeps, t.number];
                              onUpdate(task, { dependencies: newDeps });
                              setSearchQuery("");
                            }}
                            className="flex items-center gap-2 p-2 hover:bg-white/5 cursor-pointer rounded-sm"
                          >
                            <span className="text-[11px] font-mono text-slate-500 shrink-0">
                              #{t.number}
                            </span>
                            <span className="text-xs truncate text-slate-100 flex-1">
                              {t.title}
                            </span>
                          </CommandItem>
                        ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>
        </PropertyRow>
      </div>
    </>
  );
}
