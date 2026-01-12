import type { ProjectMember, TaskView } from "@/types/tasks";
import { PropertyRow } from "../sheet-detail";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
} from "@/components/ui/select";
import { composeTags, initialsFromName, parseTagMetadata, toStateSlug } from "../util";
import { TaskStatusIcon } from "../task-status-icon";
import { LABEL_OPTIONS, PRIORITY_OPTIONS, STATUS_PRESETS } from "@/constants/tasks";
import { PriorityIndicator } from "../priority-indicator";
import { Check, Plus } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { UserIcon as User } from "../../ui/user";
import { Badge } from "@/components/ui/badge";

export function DescriptionProperties({ task, projectMembers, onUpdate, onNavigate }: { task: TaskView; projectMembers: Record<string, ProjectMember[]>; onUpdate: (task: TaskView, payload: any) => Promise<void>; onNavigate: (id: number) => void; }) {
    const { priority, label } = parseTagMetadata(task.raw.tags);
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

            <div className="h-px bg-white/4 -mx-6" />
        </>
    )
}