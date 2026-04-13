import type {
  LocalSubTask,
  ProjectOption,
  TaskFormState,
  TaskView,
} from "@/types/tasks";
import { useEffect, useState } from "react";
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
import {
  BarChart2,
  CalendarIcon,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CornerDownRight,
  MoreHorizontal,
  Paperclip,
  Plus,
  Tag,
  Tags,
  X,
} from "lucide-react";
import { TaskStatusIcon } from "./task-status-icon";
import { initialsFromName, toStateSlug } from "./util";
import {
  LABEL_OPTIONS,
  PRIORITY_OPTIONS,
  STATUS_PRESETS,
} from "@/constants/tasks";
import { toast } from "sonner";
import { PriorityIndicator } from "./priority-indicator";
import { UserIcon as User } from "../ui/user";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { format } from "date-fns";
import { Calendar } from "../ui/calendar";
import { cn } from "@/lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

export function TaskDialog({
  open,
  onOpenChange,
  onSubmit,
  projectOptions,
  ensureMembers,
  ensureWorkstreams,
  workstreamOptionsByProject,
  projectMembers,
  tasks,
  initialDefaults,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: any) => void;
  projectOptions: ProjectOption[];
  ensureMembers: (slug: string) => Promise<void>;
  ensureWorkstreams: (slug: string) => Promise<void>;
  workstreamOptionsByProject: Record<string, string[]>;
  projectMembers: Record<string, any[]>;
  tasks: TaskView[];
  initialDefaults?: Partial<TaskFormState>;
}) {
  const [form, setForm] = useState<TaskFormState>({
    projectSlug: initialDefaults?.projectSlug || projectOptions[0]?.slug || "",
    subproject: initialDefaults?.subproject || "",
    title: initialDefaults?.title || "",
    description: initialDefaults?.description || "",
    state: initialDefaults?.state || "Todo",
    priority: initialDefaults?.priority || "medium",
    label: initialDefaults?.label || "feature",
    progress: initialDefaults?.progress || 0,
    assignees: initialDefaults?.assignees || [],
    otherTags: initialDefaults?.otherTags || [],
    parentTaskNumber: initialDefaults?.parentTaskNumber || null,
    dueDate: initialDefaults?.dueDate || null,
    dependencies: initialDefaults?.dependencies || [],
    subTasks: initialDefaults?.subTasks || [],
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
        projectSlug:
          initialDefaults?.projectSlug || projectOptions[0]?.slug || "",
        subproject: initialDefaults?.subproject || "",
        title: initialDefaults?.title || "",
        description: initialDefaults?.description || "",
        state: initialDefaults?.state || "Todo",
        priority: initialDefaults?.priority || "medium",
        label: initialDefaults?.label || "feature",
        progress: initialDefaults?.progress || 0,
        assignees: initialDefaults?.assignees || [],
        otherTags: initialDefaults?.otherTags || [],
        parentTaskNumber: initialDefaults?.parentTaskNumber || null,
        dueDate: initialDefaults?.dueDate || null,
        dependencies: initialDefaults?.dependencies || [],
        subTasks: initialDefaults?.subTasks || [],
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
      void ensureWorkstreams(form.projectSlug);
    }
  }, [open, form.projectSlug, ensureMembers, ensureWorkstreams]);

  const subprojectOptions = workstreamOptionsByProject[form.projectSlug] || [];

  useEffect(() => {
    if (!form.subproject) return;
    if (subprojectOptions.includes(form.subproject)) return;
    setForm((f) => ({ ...f, subproject: "" }));
  }, [form.subproject, subprojectOptions]);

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

            <div className="grid gap-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-[#8B8C9E]">
                Workstream
              </label>
              <select
                value={form.subproject}
                onChange={(e) =>
                  setForm((f) => ({ ...f, subproject: e.target.value }))
                }
                disabled={subprojectOptions.length === 0}
                className="h-8 w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-[13px] text-slate-200 outline-none transition-colors focus:border-white/20 disabled:opacity-60"
              >
                <option value="">No workstream</option>
                {subprojectOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              {subprojectOptions.length === 0 ? (
                <p className="text-[11px] text-[#8B8C9E]">
                  Define workstreams in Project Settings first.
                </p>
              ) : null}
            </div>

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
                      ? members.find((m) => m.userId === form.assignees[0])
                          ?.name || "1 Assignee"
                      : `${form.assignees.length} Assignees`}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#0c0c0e] border-[#1f1f23] max-h-[200px] overflow-y-auto">
                  {members.map((m: any) => (
                    <DropdownMenuItem
                      key={m.userId}
                      onSelect={(e) => {
                        e.preventDefault(); // Keep open for multi-select
                        setForm((f) => ({
                          ...f,
                          assignees: f.assignees.includes(m.userId)
                            ? f.assignees.filter((id) => id !== m.userId)
                            : [...f.assignees, m.userId],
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
                      {form.assignees.includes(m.userId) && (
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
                          autoFocus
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
