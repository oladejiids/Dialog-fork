import { Loader2, LinkIcon, MoreHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { TaskDescription } from "../tasks/tabs/task-description";
import { useEffect, useState } from "react";
import type { ProjectMember, TaskView } from "@/types/tasks";
import { useParams, useNavigate } from "react-router-dom";
import {
  fetchProjectMembers,
  listProjectWorkstreams,
  fetchTaskByNumber,
  fetchTasks,
  updateTask,
  createTask,
  type UpdateTaskPayload,
  type CreateTaskPayload,
} from "@/lib/tasks-api";
import { buildTaskView } from "../tasks/util";
import { TaskActivity } from "../tasks/tabs/task-activity";
import { TaskScoreWidget } from "@/components/dashboard/task-score-widget";

export default function TaskDetail() {
  const { projectSlug, taskNumber } = useParams();
  const navigate = useNavigate();

  const [task, setTask] = useState<TaskView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projectMembers, setProjectMembers] = useState<
    Record<string, ProjectMember[]>
  >({});
  const [workstreamOptionsByProject, setWorkstreamOptionsByProject] = useState<
    Record<string, string[]>
  >({});
  const [allTasks, setAllTasks] = useState<TaskView[]>([]);
  const [activityRefreshNonce, setActivityRefreshNonce] = useState(0);

  // Refresh function to reload data after updates
  const refreshTask = async (silent = false) => {
    if (!projectSlug || !taskNumber) return;
    if (!silent) setLoading(true);
    try {
      const apiTask = await fetchTaskByNumber(projectSlug, taskNumber);
      const [members, workstreamsResponse] = await Promise.all([
        fetchProjectMembers(projectSlug),
        listProjectWorkstreams(projectSlug),
      ]);

      setProjectMembers({ [projectSlug]: members });
      setWorkstreamOptionsByProject({
        [projectSlug]: (workstreamsResponse.items || [])
          .map((item) => item.name?.trim())
          .filter((value): value is string => Boolean(value))
          .sort((a, b) => a.localeCompare(b)),
      });

      const taskView = buildTaskView(apiTask, projectSlug, {
        [projectSlug]: members,
      });
      setTask(taskView);
      setActivityRefreshNonce((prev) => prev + 1);

      // Also fetch all tasks for sub-issues autocomplete (could be optimized to search-only)
      const tasksPayload = await fetchTasks({
        projectSlug: projectSlug,
        limit: 100,
      });
      const allViews = (tasksPayload.items || []).map((t) =>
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

  const handleUpdateTask = async (
    task: TaskView,
    payload: Partial<UpdateTaskPayload>
  ) => {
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
    const target = allTasks.find((t) => t.id === id);
    if (target) {
      navigate(`/tasks/${target.projectSlug}/${target.number}`);
    } else {
      // Fallback or todo: implement ID lookup
      console.warn("Could not find task to navigate to");
    }
  };

  const handleCreateSubtask = async (title: string, parentTask: TaskView) => {
    try {
      const payload: CreateTaskPayload = {
        title,
        projectSlug: parentTask.projectSlug,
        state: "Todo",
        progress: 0,
        parentTaskNumber: parentTask.number,
      };
      await createTask(payload);
      toast.success("Subtask created");
      refreshTask(true);
    } catch (err: any) {
      toast.error(err.message || "Failed to create subtask");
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
        <p className="text-lg font-medium text-slate-200 mb-2">
          Task not found
        </p>
        <p className="text-sm mb-6">
          {error ||
            "The requested task does not exist or you don't have access."}
        </p>
        <Button onClick={() => navigate("/tasks")} variant="outline">
          Back to Tasks
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-[calc(100vh-80px)] bg-[#09090b] text-slate-200 animate-in fade-in duration-300 overflow-x-hidden">
      {/* Header / Navigation */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-3 sm:px-6 py-3 bg-[#09090b]/80 backdrop-blur-md">
        <h1 className="text-base font-semibold text-[#FAFAFA]">Task Details</h1>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-slate-400 hover:text-white"
          >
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
            onClick={() => navigate("/tasks")}
            className="h-8 w-8 text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Main Content Scrollable Area */}
      <div className="flex-1 overflow-auto pb-4">
        <div className="px-3 sm:px-4 flex flex-col xl:flex-row items-start gap-3">
          {/* Left Column: Task Info */}
          <div className="w-full flex-1 min-w-0 space-y-8 bg-[#171717] p-4 sm:p-6 rounded-xl border border-[#262626]">
            {/* Title & Status */}
            <TaskDescription
              task={task}
              allTasks={allTasks}
              workstreamOptions={workstreamOptionsByProject[task.projectSlug] || []}
              projectMembers={projectMembers}
              onUpdate={handleUpdateTask}
              onNavigate={handleNavigate}
              onCreateSubtask={handleCreateSubtask}
            />
          </div>

          {/* Right Column: Meta & Sidebar */}
          <div className="w-full xl:w-[400px] min-w-0 px-0 xl:px-2 py-2 space-y-3">
            <TaskScoreWidget
              projectSlug={task.projectSlug}
              taskNumber={task.number}
              qualityScore={task.raw.qualityScore ?? null}
              impactScore={task.raw.impactScore ?? null}
              scoredAt={task.raw.scoredAt ?? null}
              onSaved={() => refreshTask(true)}
            />
            <div className="min-w-0 bg-[#171717] p-4 sm:p-6 rounded-xl border border-[#262626]">
              <TaskActivity task={task} nonce={activityRefreshNonce} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
