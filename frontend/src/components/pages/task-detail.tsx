import { useParams, useNavigate } from 'react-router-dom';
import {
    Calendar,
    CheckCircle2,
    ChevronRight,
    Clock,
    Copy,
    FileText,
    LinkIcon,
    Loader2,
    MoreHorizontal,
    PlusIcon,
    Tag,
    X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { DescriptionProperties } from '../tasks/tabs/description-properties';
import { SubIssuesSection } from '../tasks/tabs/sub-issues-section';
import { useEffect, useState } from 'react';
import type { ProjectMember, TaskView } from '@/types/tasks';
import { fetchProjectMembers, fetchTaskByNumber, fetchTasks, updateTask, type UpdateTaskPayload } from '@/lib/tasks-api';
import { buildTaskView } from '../tasks/util';
import { format } from 'date-fns';

export default function TaskDetail() {
    const { projectSlug, taskNumber } = useParams();
    const navigate = useNavigate();

    const [task, setTask] = useState<TaskView | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [projectMembers, setProjectMembers] = useState<Record<string, ProjectMember[]>>({});
    const [allTasks, setAllTasks] = useState<TaskView[]>([]);

    // Refresh function to reload data after updates
    const refreshTask = async (silent = false) => {
        if (!projectSlug || !taskNumber) return;
        if (!silent) setLoading(true);
        try {
            const apiTask = await fetchTaskByNumber(projectSlug, taskNumber);
            const members = await fetchProjectMembers(projectSlug);

            setProjectMembers({ [projectSlug]: members });

            const taskView = buildTaskView(apiTask, projectSlug, { [projectSlug]: members });
            setTask(taskView);

            // Also fetch all tasks for sub-issues autocomplete (could be optimized to search-only)
            const tasksPayload = await fetchTasks({ projectSlug: projectSlug, limit: 100 });
            const allViews = (tasksPayload.items || []).map(t =>
                buildTaskView(t, projectSlug, { [projectSlug]: members })
            );
            setAllTasks(allViews);

        } catch (err: any) {
            console.error("Failed to load task", err);
            setError(err.message || "Failed to load task");
        } finally {
            if (!silent) setLoading(false);
        }
    };

    useEffect(() => {
        refreshTask();
    }, [projectSlug, taskNumber]);

    const handleUpdateTask = async (task: TaskView, payload: Partial<UpdateTaskPayload>) => {
        try {
            await updateTask(task.projectSlug, task.number, payload);
            toast.success("Task updated");
            refreshTask(true);
        } catch (err: any) {
            toast.error(err.message || "Failed to update task");
        }
    };

    const handleNavigate = (id: number) => {
        // Find task by ID to get slug and number
        // In a real app we might just navigate by ID if route supported it, 
        // but here we need projectSlug and number.
        // We'll search in allTasks or fetch short info if needed.
        // For sub-issues navigation, we usually have the child object which has slug/number.

        // This is a simplification: if we have the task object in allTasks, use it
        const target = allTasks.find(t => t.id === id);
        if (target) {
            navigate(`/tasks/${target.projectSlug}/${target.number}`);
        } else {
            // Fallback or todo: implement ID lookup
            console.warn("Could not find task to navigate to");
        }
    };

    const handleCopyLink = () => {
        if (!task) return;
        const url = `${window.location.origin}/tasks/${task.projectSlug}/${task.number}`;
        navigator.clipboard.writeText(url);
        toast.success("Link copied to clipboard");
    };

    if (loading) {
        return (
            <div className="flex flex-col h-full bg-[#09090b] items-center justify-center text-slate-400">
                <Loader2 className="h-8 w-8 animate-spin mb-4" />
                <p>Loading task...</p>
            </div>
        );
    }

    if (error || !task) {
        return (
            <div className="flex flex-col h-full bg-[#09090b] items-center justify-center text-slate-400">
                <p className="text-lg font-medium text-slate-200 mb-2">Task not found</p>
                <p className="text-sm mb-6">{error || "The requested task does not exist or you don't have access."}</p>
                <Button onClick={() => navigate('/tasks')} variant="outline">Back to Tasks</Button>
            </div>
        );
    }

    return (
        <div className="flex flex-col h-full bg-[#09090b] text-slate-200 animate-in fade-in duration-300">
            {/* Header / Navigation */}
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-3 bg-[#09090b]/80 backdrop-blur-md">
                <h1 className="text-base font-semibold text-[#FAFAFA]">
                    Task Details
                </h1>
                <div className="flex items-center gap-2">
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-400 hover:text-white">
                        <MoreHorizontal className="h-4 w-4" />
                    </Button>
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
                        onClick={() => navigate('/tasks')}
                        className="h-8 w-8 text-slate-400 hover:text-white hover:bg-white/10"
                    >
                        <X className="h-4 w-4" />
                    </Button>
                </div>
            </div>

            {/* Main Content Scrollable Area */}
            <div className="flex-1 overflow-auto">
                <div className="px-4 flex flex-col lg:flex-row gap-10 pb-20">

                    {/* Left Column: Task Info */}
                    <div className="flex-1 space-y-8 bg-[#171717] p-6 rounded-xl border border-[#262626]">
                        {/* Title & Status */}
                        <div className="space-y-4">
                            <h2 className="text-2xl font-medium tracking-tight text-[#EEEFFC]">
                                {task.title}
                            </h2>
                        </div>

                        {/* Description */}
                        <div className="prose prose-invert prose-slate max-w-none">
                            {task.description ? (
                                <p className="text-[#EEEFFC] text-sm whitespace-pre-wrap">{task.description}</p>
                            ) : (
                                <p className="text-slate-500 text-sm italic">No description provided</p>
                            )}
                        </div>

                        {/* Attachments */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {[1, 2].map((i) => (
                                <div
                                    key={i}
                                    className="flex items-center gap-3 p-3 bg-[#4345632C] border border-[#52526F40] rounded-xl hover:bg-white/4 transition-colors cursor-pointer group"
                                >
                                    <div className="h-10 w-10 bg-white/5 rounded-lg flex items-center justify-center">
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

                        <DescriptionProperties task={task} projectMembers={projectMembers} onUpdate={handleUpdateTask} onNavigate={handleNavigate} />
                        <SubIssuesSection task={task} allTasks={allTasks} onUpdate={handleUpdateTask} onNavigate={handleNavigate} />
                    </div>

                    {/* Right Column: Meta & Sidebar */}
                    <div className="w-full lg:w-80 space-y-6">
                        {/* Properties Card */}
                        <div className="rounded-xl border border-[#27272a] bg-[#121214] p-5 space-y-6 shadow-sm">

                            {/* Assignee */}
                            <div className="space-y-2">
                                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Assignee</label>
                                <div className="flex items-center gap-3 p-2 rounded-md hover:bg-[#18181b] -mx-2 transition-colors cursor-pointer group">
                                    {task.assignees[0] ? (
                                        <>
                                            <Avatar className="h-8 w-8 border border-[#27272a]">
                                                <AvatarImage src={task.assignees[0].avatarUrl} />
                                                <AvatarFallback className="bg-indigo-500/20 text-indigo-400 text-xs">{task.assignees[0].initials}</AvatarFallback>
                                            </Avatar>
                                            <span className="text-sm font-medium text-slate-200 group-hover:text-white">{task.assignees[0].name}</span>
                                        </>
                                    ) : (
                                        <div className="flex items-center gap-2 text-slate-500">
                                            <div className="h-8 w-8 border border-dashed border-[#27272a] rounded-full flex items-center justify-center">
                                                <PlusIcon className="h-3 w-3" />
                                            </div>
                                            <span className="text-sm">Unassigned</span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <Separator className="bg-[#27272a]" />

                            {/* Due Date */}
                            <div className="space-y-2">
                                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                                    <Calendar className="h-3 w-3" /> Due Date
                                </label>
                                <Button variant="outline" className="w-full justify-start text-slate-300 border-[#27272a] bg-transparent hover:bg-[#18181b] hover:text-white h-9 font-normal">
                                    {task.dueDate ? format(new Date(task.dueDate), 'MMM d, yyyy') : "No due date"}
                                </Button>
                            </div>

                            {/* Tags */}
                            <div className="space-y-3">
                                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                                    <Tag className="h-3 w-3" /> Tags
                                </label>
                                <div className="flex flex-wrap gap-2">
                                    {task.otherTags.map(tag => (
                                        <div key={tag} className="px-2.5 py-1 rounded bg-[#18181b] border border-[#27272a] text-xs text-slate-400 hover:text-white hover:border-slate-600 transition-colors cursor-pointer">
                                            {tag}
                                        </div>
                                    ))}
                                    <button className="px-2 py-1 rounded border border-dashed border-[#27272a] text-xs text-slate-600 hover:text-slate-400 hover:border-slate-500 transition-colors">
                                        + Add
                                    </button>
                                </div>
                            </div>

                            <Separator className="bg-[#27272a]" />

                            <div className="space-y-2">
                                <div className="flex justify-between text-xs">
                                    <span className="text-slate-500">Created</span>
                                    <span className="text-slate-300">{format(new Date(task.raw.createdAt), 'MMM d, yyyy')}</span>
                                </div>
                                <div className="flex justify-between text-xs">
                                    <span className="text-slate-500">Updated</span>
                                    <span className="text-slate-300">{format(new Date(task.updatedAt), 'MMM d, yyyy')}</span>
                                </div>
                                <div className="flex justify-between text-xs">
                                    <span className="text-slate-500">ID</span>
                                    <span className="text-slate-300 flex items-center gap-1 cursor-pointer hover:text-white" onClick={handleCopyLink}>
                                        {task.id} <Copy className="h-3 w-3 opacity-50" />
                                    </span>
                                </div>
                            </div>

                        </div>

                        {/* Actions */}
                        <div className="space-y-3">
                            <Button
                                className="w-full bg-blue-600 hover:bg-blue-500 text-white transition-all shadow-[0_0_20px_-5px_rgba(37,99,235,0.3)]"
                                onClick={() => handleUpdateTask(task, { state: 'Done', progress: 100 })}
                            >
                                <CheckCircle2 className="h-4 w-4 mr-2" /> Mark as Complete
                            </Button>
                            <Button variant="outline" className="w-full border-[#27272a] bg-[#121214] text-slate-300 hover:bg-[#18181b] hover:text-white">
                                <Clock className="h-4 w-4 mr-2" /> Remind me later
                            </Button>
                        </div>
                    </div>

                </div>
            </div>
        </div>
    )
}