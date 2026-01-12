import type { ProjectMember, TaskActivity, TaskView } from "@/types/tasks";
import { useMemo, useState } from "react";
import {
  composeTags,
  initialsFromName,
  parseTagMetadata,
  toStateSlug,
} from "./util";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "../ui/button";
import {
  Check,
  ChevronRight,
  FileText,
  LinkIcon,
  Maximize2,
  MoreHorizontal,
  Plus,
  PlusIcon,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { TaskStatusIcon } from "./task-status-icon";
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
import { PriorityIndicator } from "./priority-indicator";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { UserIcon as User } from "../ui/user";
import { Badge } from "../ui/badge";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { formatTimeAgo } from "@/lib/date";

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

export function TaskSheetDetail({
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
