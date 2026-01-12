import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TaskView } from "@/types/tasks";
import { ChevronRight, MoreHorizontal, Plus } from "lucide-react";
import { TaskStatusIcon } from "../task-status-icon";
import { initialsFromName, parseTagMetadata, toStateSlug } from "../util";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { UserIcon as User } from "../../ui/user";

export function SubIssuesSection({ task, allTasks, onUpdate, onNavigate }: { task: TaskView; allTasks: TaskView[]; onUpdate: (task: TaskView, payload: any) => Promise<void>; onNavigate: (id: number) => void; }) {
    return (
        <>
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

                <div className="space-y-0.5 border border-white/4 rounded-xl bg-white/1 overflow-hidden">
                    {task.children?.map((child) => (
                        <button
                            key={child.id}
                            onClick={() => onNavigate(child.id)}
                            className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-white/3 transition-colors group/sub"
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
                        <div className="px-4 py-8 text-center text-xs text-[#EEEFFC] uppercase tracking-widest bg-white/1">
                            No sub-issues
                        </div>
                    )}
                </div>
            </div>
        </>
    );
}