import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useDialog } from "@/context/DialogContext";
import { useAuth } from "@/context/AuthContext";
import {
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
} from "@dnd-kit/core";
import {
  CircleDot,
  Flag,
  Loader2,
  Plus,
  Search,
  LayoutGrid,
  List,
  ChevronsDownUp,
  ChevronsUpDown,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { SearchWidget } from "@/components/tasks/search-widget";
import { apiUrl } from "@/lib/api";
import {
  confirmProjectVerticalState,
  createTask,
  deleteTask,
  fetchProjectProgressSnapshots,
  fetchProjectMembers,
  fetchTasks,
  listProjectWorkstreams,
  listProjectVerticalStateHistory,
  updateTask,
  type CreateTaskPayload,
  type UpdateTaskPayload,
} from "@/lib/tasks-api";
import type {
  ApiTask,
  ProjectMember,
  ProjectOption,
  ProjectProgressSnapshot,
  ProjectVerticalStateHistoryEntry,
  TaskSource,
  TaskFormState,
  TasksPageLocationState,
  TaskView,
} from "@/types/tasks";
import {
  buildTaskView,
  composeTags,
  duplicateTaskTree,
  findTaskById,
  toStateSlug,
} from "../tasks/util";
import { PRIORITY_OPTIONS, STATUS_PRESETS } from "@/constants/tasks";
import { isTerminalTaskStatus } from "@/constants/tasks";
import { ProjectHeader } from "../tasks/project-header";
import { StatusGroup } from "../tasks/dnd/status-group";
import { GridStatusColumn } from "../tasks/dnd/grid-status-column";
import { TaskStatusIcon } from "../tasks/task-status-icon";
import { FilterSelect } from "../tasks/filter-select";
import { TaskDialog } from "../tasks/create-task-dialog";
import { TaskSheetDetail } from "../tasks/sheet-detail";
import { VerticalStateCards } from "../tasks/vertical-state-cards";
import { VerticalStateHistory } from "../tasks/vertical-state-history";

// --- Main Page Component ---

export default function TasksPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { confirm } = useDialog();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedQuery(query), 275);
    return () => window.clearTimeout(handle);
  }, [query]);

  const [filters, setFilters] = useState({
    project: "all",
    status: "open",
    priority: "all",
    view: "all" as "all" | "mine",
  });
  const { profile } = useAuth();
  const [tasks, setTasks] = useState<ApiTask[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(
    new Set(),
  );
  const [activeTaskId, setActiveTaskId] = useState<number | null>(null);
  const [collapsedTasks, setCollapsedTasks] = useState<Set<number>>(() => {
    const stored = localStorage.getItem("collapsedTasks");
    return stored ? new Set(JSON.parse(stored)) : new Set();
  });

  useEffect(() => {
    localStorage.setItem(
      "collapsedTasks",
      JSON.stringify(Array.from(collapsedTasks)),
    );
  }, [collapsedTasks]);

  const toggleTaskCollapse = useCallback((taskId: number) => {
    setCollapsedTasks((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }, []);

  const handleExpandAll = useCallback(() => {
    setCollapsedTasks(new Set());
  }, []);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createTaskDefaults, setCreateTaskDefaults] = useState<
    Partial<TaskFormState>
  >({});
  const [createTaskSource, setCreateTaskSource] = useState<TaskSource | null>(
    null,
  );

  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [projectMembers, setProjectMembers] = useState<
    Record<string, ProjectMember[]>
  >({});
  const [workstreamOptionsByProject, setWorkstreamOptionsByProject] = useState<
    Record<string, string[]>
  >({});
  const [projectProgressSnapshots, setProjectProgressSnapshots] = useState<
    Record<string, ProjectProgressSnapshot>
  >({});
  const [verticalStateHistoryByProject, setVerticalStateHistoryByProject] =
    useState<
      Record<
        string,
        {
          items: ProjectVerticalStateHistoryEntry[];
          total: number;
          loading: boolean;
        }
      >
    >({});
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchFilters, setSearchFilters] = useState({ project: "all" });
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keyboard shortcut for search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    const state = location.state as TasksPageLocationState | null;
    const createFromMeeting = state?.createFromMeeting;
    if (!createFromMeeting) return;

    const projectSlugFromFilters =
      filters.project !== "all" ? filters.project : undefined;
    setCreateTaskDefaults({
      projectSlug: createFromMeeting.projectSlug || projectSlugFromFilters || "",
      state: "Todo",
    });
    setCreateTaskSource({
      type: "meeting",
      meetingCode: createFromMeeting.meetingCode,
      meetingTitle: createFromMeeting.meetingTitle,
      meetingTimestamp: createFromMeeting.meetingTimestamp || null,
    });
    setIsCreateOpen(true);

    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: null,
    });
  }, [location, navigate, filters.project]);

  // Fetch Projects
  useEffect(() => {
    fetch(apiUrl("projects?limit=200"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        const items = d.items || [];
        setProjects(
          items.map((i: any) => ({ slug: i.slug, name: i.name || i.slug })),
        );
      })
      .catch((e) => console.error("Projects load failed", e));
  }, []);

  // Fetch Tasks
  useEffect(() => {
    if (tasks.length === 0) {
      setLoading(true);
    }
    fetchTasks({
      projectSlug: filters.project !== "all" ? filters.project : undefined,
      state:
        filters.status !== "all" && filters.status !== "open"
          ? filters.status
          : undefined,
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
          (a) => a.userId === profile.id,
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
    [projects],
  );

  const allTaskViews = useMemo(() => {
    return tasks.map((t) =>
      buildTaskView(
        t,
        projectLookup.get(t.projectSlug) || t.projectSlug,
        projectMembers,
      ),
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

    if (filters.status === "open") {
      const filterOpen = (list: TaskView[]): TaskView[] => {
        return list.reduce((acc: TaskView[], task) => {
          const childTasks = task.children ? filterOpen(task.children) : [];
          if (!isTerminalTaskStatus(task.state) || childTasks.length > 0) {
            acc.push({ ...task, children: childTasks });
          }
          return acc;
        }, []);
      };
      filtered = filterOpen(filtered);
    }

    return filtered;
  }, [allTaskViews, filters.priority, filters.status, filters.view, profile?.id]);

  const progressProjectSlugs = useMemo(() => {
    const slugs = new Set<string>();
    tasks.forEach((task) => {
      if (task.projectSlug) slugs.add(task.projectSlug);
    });
    if (filters.project !== "all") {
      slugs.add(filters.project);
    }
    return Array.from(slugs);
  }, [tasks, filters.project]);

  useEffect(() => {
    let cancelled = false;
    const loadSnapshots = async () => {
      if (progressProjectSlugs.length === 0) {
        setProjectProgressSnapshots({});
        return;
      }
      try {
        const payload = await fetchProjectProgressSnapshots(progressProjectSlugs);
        if (cancelled) return;
        const map: Record<string, ProjectProgressSnapshot> = {};
        (payload.items || []).forEach((item) => {
          map[item.projectSlug] = item;
        });
        setProjectProgressSnapshots(map);
      } catch (err) {
        console.warn("Failed to load progress snapshots", err);
      }
    };
    void loadSnapshots();
    return () => {
      cancelled = true;
    };
  }, [progressProjectSlugs, refreshNonce]);

  const loadProjectVerticalHistory = useCallback(async (projectSlug: string) => {
    if (!projectSlug) return;
    setVerticalStateHistoryByProject((prev) => ({
      ...prev,
      [projectSlug]: {
        items: prev[projectSlug]?.items || [],
        total: prev[projectSlug]?.total || 0,
        loading: true,
      },
    }));
    try {
      const payload = await listProjectVerticalStateHistory(projectSlug, {
        limit: 50,
      });
      setVerticalStateHistoryByProject((prev) => ({
        ...prev,
        [projectSlug]: {
          items: payload.items || [],
          total: payload.total ?? (payload.items || []).length,
          loading: false,
        },
      }));
    } catch (err) {
      console.warn("Failed to load vertical state history", projectSlug, err);
      setVerticalStateHistoryByProject((prev) => ({
        ...prev,
        [projectSlug]: {
          items: prev[projectSlug]?.items || [],
          total: prev[projectSlug]?.total || 0,
          loading: false,
        },
      }));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadAllHistory = async () => {
      if (progressProjectSlugs.length === 0) {
        setVerticalStateHistoryByProject({});
        return;
      }

      setVerticalStateHistoryByProject((prev) => {
        const next = { ...prev };
        progressProjectSlugs.forEach((slug) => {
          next[slug] = {
            items: prev[slug]?.items || [],
            total: prev[slug]?.total || 0,
            loading: true,
          };
        });
        return next;
      });

      const results = await Promise.all(
        progressProjectSlugs.map(async (projectSlug) => {
          try {
            const payload = await listProjectVerticalStateHistory(projectSlug, {
              limit: 50,
            });
            return { projectSlug, payload };
          } catch (err) {
            console.warn("Failed to load vertical history", projectSlug, err);
            return { projectSlug, payload: null };
          }
        }),
      );

      if (cancelled) return;

      setVerticalStateHistoryByProject((prev) => {
        const next = { ...prev };
        results.forEach(({ projectSlug, payload }) => {
          if (payload) {
            next[projectSlug] = {
              items: payload.items || [],
              total: payload.total ?? (payload.items || []).length,
              loading: false,
            };
            return;
          }
          next[projectSlug] = {
            items: prev[projectSlug]?.items || [],
            total: prev[projectSlug]?.total || 0,
            loading: false,
          };
        });
        return next;
      });
    };

    void loadAllHistory();
    return () => {
      cancelled = true;
    };
  }, [progressProjectSlugs, refreshNonce]);

  const handleCollapseAll = useCallback(() => {
    const idsWithChildren = new Set<number>();
    const collectIds = (list: TaskView[]) => {
      for (const t of list) {
        if (t.hasChildren) {
          idsWithChildren.add(t.id);
        }
        if (t.children.length > 0) {
          collectIds(t.children);
        }
      }
    };
    collectIds(taskViews);
    setCollapsedTasks(idsWithChildren);
  }, [taskViews]);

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
          0,
        );
      const blocked =
        tasks.filter((t) => t.stateSlug === "blocked").length +
        tasks.reduce(
          (acc, t) =>
            acc + t.children.filter((c) => c.stateSlug === "blocked").length,
          0,
        );
      const avg =
        total === 0
          ? 0
          : (tasks.reduce((sum, t) => sum + t.progress, 0) +
              tasks.reduce(
                (acc, t) =>
                  acc + t.children.reduce((s, c) => s + c.progress, 0),
                0,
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
        averageProgress:
          projectProgressSnapshots[slug]?.overallProgressPercent ?? avg,
        progressMode: projectProgressSnapshots[slug]?.progressMode,
        completedRequired: projectProgressSnapshots[slug]?.completedRequired,
        totalRequired: projectProgressSnapshots[slug]?.totalRequired,
        milestones: projectProgressSnapshots[slug]?.milestones || [],
        verticalStates: projectProgressSnapshots[slug]?.verticalStates || [],
        verticalStateHistory:
          verticalStateHistoryByProject[slug]?.items || [],
        verticalStateHistoryTotal:
          verticalStateHistoryByProject[slug]?.total || 0,
        verticalStateHistoryLoading:
          verticalStateHistoryByProject[slug]?.loading || false,
      };
    });
  }, [taskViews, projectLookup, projectProgressSnapshots, verticalStateHistoryByProject]);

  const handleConfirmVerticalState = async (args: {
    projectSlug: string;
    vertical: string;
    state?: string;
    nextAction?: string;
    blockerNote?: string;
    clearConfirmation?: boolean;
  }) => {
    await confirmProjectVerticalState(args.projectSlug, {
      vertical: args.vertical,
      state: args.state,
      nextAction: args.nextAction,
      blockerNote: args.blockerNote,
      clearConfirmation: args.clearConfirmation,
    });
    const updated = await fetchProjectProgressSnapshots([args.projectSlug]);
    const next = updated.items?.[0];
    if (next) {
      setProjectProgressSnapshots((prev) => ({
        ...prev,
        [args.projectSlug]: next,
      }));
    }
    await loadProjectVerticalHistory(args.projectSlug);
  };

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
    [projectMembers],
  );

  const ensureWorkstreams = useCallback(
    async (slug: string) => {
      if (!slug) return;
      let shouldLoad = false;
      setWorkstreamOptionsByProject((prev) => {
        if (Object.prototype.hasOwnProperty.call(prev, slug)) {
          return prev;
        }
        shouldLoad = true;
        return {
          ...prev,
          [slug]: [],
        };
      });
      if (!shouldLoad) return;
      try {
        const response = await listProjectWorkstreams(slug);
        const options = (response.items || [])
          .map((item) => item.name?.trim())
          .filter((value): value is string => Boolean(value))
          .sort((a, b) => a.localeCompare(b));
        setWorkstreamOptionsByProject((prev) => ({
          ...prev,
          [slug]: options,
        }));
      } catch (e) {
        console.warn("Workstreams load failed", e);
        setWorkstreamOptionsByProject((prev) => ({
          ...prev,
          [slug]: [],
        }));
      }
    },
    [],
  );

  useEffect(() => {
    projects.forEach((p) => {
      void ensureMembers(p.slug);
      void ensureWorkstreams(p.slug);
    });
  }, [projects, ensureMembers, ensureWorkstreams]);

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
          projectMembers,
        ),
      );
      setSearchResults(results);
    });
  }, [debouncedQuery, searchFilters.project, projectLookup, projectMembers]);

  // --- Handlers ---

  const handleUpdateTask = async (
    task: TaskView,
    payload: Partial<UpdateTaskPayload>,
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
    const ok = await confirm({
      title: "Delete Task",
      message: "Are you sure you want to delete this task? This action cannot be undone.",
      variant: "destructive",
    });
    if (!ok) return;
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

  const handleOpenCreate = useCallback((status?: string, projectSlug?: string) => {
    setCreateTaskSource(null);
    const defaults: Partial<TaskFormState> = {};

    if (filters.project !== "all") {
      defaults.projectSlug = filters.project;
    }
    if (filters.status !== "all" && filters.status !== "open") {
      defaults.state = filters.status;
    }
    if (filters.priority !== "all") {
      defaults.priority = filters.priority;
    }

    if (projectSlug) {
      defaults.projectSlug = projectSlug;
    }
    if (status) {
      defaults.state = status;
    }

    setCreateTaskDefaults(defaults);
    setIsCreateOpen(true);
  }, [filters.project, filters.status, filters.priority]);

  // Keyboard shortcut for new task
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      ) {
        return;
      }

      if (e.altKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        handleOpenCreate();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleOpenCreate]);

  const handleCreateSubtask = async (title: string, parentTask: TaskView) => {
    try {
      const payload: CreateTaskPayload = {
        title,
        projectSlug: parentTask.projectSlug,
        subproject: parentTask.raw.subproject || undefined,
        state: "Todo",
        progress: 0,
        parentTaskNumber: parentTask.number,
      };
      await createTask(payload);
      setRefreshNonce((n) => n + 1);
      toast.success("Subtask created");
    } catch (err: any) {
      toast.error(err.message || "Failed to create subtask");
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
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
            updates,
          );
          toast.success(
            updates.state ? `Moved to ${targetStatus}` : "Moved to root",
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
      <div className="px-4 md:px-6 py-5 flex flex-col flex-grow">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <h1 className="text-base font-bold">Tasks</h1>
          <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
            <div className="relative group flex-1 sm:flex-initial">
              <Popover open={isSearchOpen} onOpenChange={setIsSearchOpen}>
                <PopoverTrigger asChild>
                  <div className="relative w-full">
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
                      className="h-9 pl-9 pr-12 w-full sm:w-[280px] bg-[#0a0a0a] border-[#404040] border-[1px] rounded-[10px] text-sm text-[#e5e5e5] placeholder:text-[#71717a] transition-all focus-visible:ring-1 focus-visible:ring-white/10"
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 hidden sm:flex items-center gap-0.5 px-2 py-1 rounded-md border border-[#27272a] bg-[#18181b] text-[11px] font-medium text-[#71717a] select-none pointer-events-none">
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

            <div className="flex items-center bg-[#18181b] p-1 rounded-xl border border-[#27272a] h-9">
              <button
                onClick={handleCollapseAll}
                title="Collapse All"
                className="p-1.5 rounded-lg text-[#71717a] hover:text-slate-300 hover:bg-[#27272a] transition-all"
              >
                <ChevronsDownUp className="h-4 w-4" />
              </button>
              <button
                onClick={handleExpandAll}
                title="Expand All"
                className="p-1.5 rounded-lg text-[#71717a] hover:text-slate-300 hover:bg-[#27272a] transition-all"
              >
                <ChevronsUpDown className="h-4 w-4" />
              </button>
              <div className="w-px h-4 bg-[#27272a] mx-1" />
              <button
                onClick={() => setViewMode("list")}
                className={cn(
                  "p-1.5 rounded-lg transition-all",
                  viewMode === "list"
                    ? "bg-[#27272a] text-white shadow-sm ring-1 ring-white/5"
                    : "text-[#71717a] hover:text-slate-300",
                )}
              >
                <List className="h-4 w-4" />
              </button>
              <button
                onClick={() => setViewMode("grid")}
                className={cn(
                  "p-1.5 rounded-lg transition-all",
                  viewMode === "grid"
                    ? "bg-[#27272a] text-white shadow-sm ring-1 ring-white/5"
                    : "text-[#71717a] hover:text-slate-300",
                )}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="bg-[#171717] p-3 md:p-4 rounded-[12px] flex-grow">
          {/* Header Tabs & Filters */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-1 bg-[#262626] p-1 rounded-[10px] border border-[#27272a] self-start">
              <button
                onClick={() => setFilters((f) => ({ ...f, view: "all" }))}
                className={cn(
                  "px-4 py-1.5 text-xs font-bold rounded-[8px] transition-colors",
                  filters.view === "all"
                    ? "bg-[#0A0A0A] text-white"
                    : "text-[#71717a] hover:text-slate-300",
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
                    : "text-[#71717a] hover:text-slate-300",
                )}
              >
                My tasks
                <span
                  className={cn(
                    "text-[10px] font-bold",
                    filters.view === "mine" ? "text-white" : "text-[#71717a]",
                  )}
                >
                  {myTasksCount}
                </span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between flex-grow">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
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
                    { value: "open", label: "Status: Open" },
                    { value: "all", label: "Status: All statuses" },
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
                onClick={() => handleOpenCreate()}
                className="h-9 px-4 bg-white text-black hover:bg-[#e5e5e5] rounded-[10px] flex items-center gap-2.5 font-medium text-sm transition-colors w-full sm:w-auto justify-center sm:justify-start mb-4 sm:mb-0"
              >
                <Plus className="h-4 w-4 stroke-[3]" />
                New task
                <div className="hidden sm:flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-neutral-200 bg-[#1C1C21F2] text-[10px] font-bold text-[#D2D3E0] ml-1">
                  <span className="scale-90">⌥</span>
                  <span>T</span>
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
            <div className="flex-grow flex flex-col min-h-0">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
              >
                <div className="space-y-12">
                  {projectGroups.map((group) => (
                    <div
                      key={group.slug}
                      className="ring-1 ring-[#404040] p-3 rounded-[12px] flex flex-col"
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
                        <>
                          <VerticalStateCards
                            projectSlug={group.slug}
                            states={group.verticalStates || []}
                            onConfirm={handleConfirmVerticalState}
                          />
                          <VerticalStateHistory
                            items={group.verticalStateHistory || []}
                            total={group.verticalStateHistoryTotal || 0}
                            loading={group.verticalStateHistoryLoading}
                            memberNameById={Object.fromEntries(
                              (projectMembers[group.slug] || []).map((member) => [
                                member.userId,
                                member.name ||
                                  member.userName ||
                                  member.email ||
                                  member.userEmail ||
                                  member.userId,
                              ]),
                            )}
                            onRefresh={() => {
                              void loadProjectVerticalHistory(group.slug);
                            }}
                          />
                          {viewMode === "list" ? (
                            <div className="space-y-6">
                              {(filters.status !== "all" &&
                              filters.status !== "open"
                                ? [filters.status]
                                : STATUS_PRESETS.filter((statusName) => {
                                    if (
                                      filters.status === "open" &&
                                      isTerminalTaskStatus(statusName)
                                    ) {
                                      return false;
                                    }
                                    return group.tasks.some(
                                      (task) =>
                                        task.stateSlug ===
                                        toStateSlug(statusName),
                                    );
                                  })
                              ).map((status) => (
                                <StatusGroup
                                  key={status}
                                  status={status}
                                  projectSlug={group.slug}
                                  tasks={group.tasks.filter(
                                    (t) => t.stateSlug === toStateSlug(status),
                                  )}
                                  onUpdateTask={handleUpdateTask}
                                  onDeleteTask={handleDelete}
                                  onViewTask={(task) => {
                                    setActiveTaskId(task.id);
                                  }}
                                  onDuplicateTask={(task) =>
                                    handleDuplicate(task)
                                  }
                                  onCreateSubtask={() => {
                                    /* handle subtask */
                                  }}
                                  onAddTask={handleOpenCreate}
                                  members={projectMembers[group.slug] || []}
                                  activeDragTaskId={activeDragTask?.id}
                                  collapsedTasks={collapsedTasks}
                                  onToggleCollapse={toggleTaskCollapse}
                                />
                              ))}
                            </div>
                          ) : (
                            <div className="flex gap-6 overflow-x-auto pb-6 pt-2 custom-scrollbar max-w-full lg:max-w-[calc(100vw-370px)]">
                              {(filters.status !== "all" &&
                              filters.status !== "open"
                                ? [filters.status]
                                : STATUS_PRESETS.filter((statusName) => {
                                    if (
                                      filters.status === "open" &&
                                      isTerminalTaskStatus(statusName)
                                    ) {
                                      return false;
                                    }
                                    return group.tasks.some(
                                      (task) =>
                                        task.stateSlug ===
                                        toStateSlug(statusName),
                                    );
                                  })
                              ).map((status) => (
                                <GridStatusColumn
                                  key={status}
                                  status={status}
                                  projectSlug={group.slug}
                                  tasks={group.tasks.filter(
                                    (t) => t.stateSlug === toStateSlug(status),
                                  )}
                                  onUpdateTask={handleUpdateTask}
                                  onViewTask={(task) => {
                                    setActiveTaskId(task.id);
                                  }}
                                  onAddTask={handleOpenCreate}
                                  members={projectMembers[group.slug] || []}
                                  activeDragTaskId={activeDragTask?.id}
                                />
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>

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
        onOpenChange={(open) => {
          setIsCreateOpen(open);
          if (!open) {
            setCreateTaskSource(null);
          }
        }}
        initialDefaults={createTaskDefaults}
        onSubmit={async (v: TaskFormState) => {
          try {
            const payload: CreateTaskPayload = {
              title: v.title,
              description: v.description,
              projectSlug: v.projectSlug,
              subproject: v.subproject?.trim() || undefined,
              state: v.state,
              progress: v.progress,
              tags: composeTags(v.label, v.priority, v.otherTags),
              dependencies: v.dependencies,
              dueDate: v.dueDate,
              parentTaskNumber: v.parentTaskNumber,
              source: createTaskSource || undefined,
            };

            const parentTask = await createTask(payload);

            if (v.subTasks && v.subTasks.length > 0) {
              for (const st of v.subTasks) {
                await createTask({
                  title: st.title,
                  description: st.description,
                  projectSlug: v.projectSlug,
                  subproject: v.subproject?.trim() || undefined,
                  state: "Todo",
                  progress: 0,
                  tags: composeTags(st.label, st.priority, []),
                  assignees: st.assignees,
                  parentTaskNumber: parentTask.number,
                });
              }
            }

            setIsCreateOpen(false);
            setCreateTaskSource(null);
            setRefreshNonce((n) => n + 1);
            toast.success("Task created");
          } catch (err: any) {
            toast.error(err.message || "Failed to create task");
          }
        }}
        projectOptions={projects}
        ensureMembers={ensureMembers}
        ensureWorkstreams={ensureWorkstreams}
        workstreamOptionsByProject={workstreamOptionsByProject}
        projectMembers={projectMembers}
        tasks={allTaskViews}
      />

      <TaskSheetDetail
        taskId={activeTaskId}
        tasks={[...allTaskViews, ...searchResults]}
        workstreamOptionsByProject={workstreamOptionsByProject}
        projectMembers={projectMembers}
        activityRefreshNonce={refreshNonce}
        onClose={() => setActiveTaskId(null)}
        onNavigate={(id) => setActiveTaskId(id)}
        onUpdate={handleUpdateTask}
        onCreateSubtask={handleCreateSubtask}
        onDelete={handleDelete}
      />
    </div>
  );
}
