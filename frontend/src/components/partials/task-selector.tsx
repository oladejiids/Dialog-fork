import { useState, useEffect } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { fetchTasks, fetchProjects } from "@/lib/tasks-api";
import type { ApiTask, ProjectOption } from "@/types/tasks";
import { useAuth } from "@/context/AuthContext";

interface TaskSelectorProps {
  onSelect: (task: ApiTask) => Promise<void> | void;
  onPendingCreateChange?: (
    pending: { title: string; projectSlug: string } | null,
  ) => void;
}

export function TaskSelector({
  onSelect,
  onPendingCreateChange,
}: TaskSelectorProps) {
  const { profile } = useAuth();
  const [search, setSearch] = useState("");
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProject, setSelectedProject] = useState("all");
  const [searchResults, setSearchResults] = useState<ApiTask[]>([]);
  const [assignedSuggestions, setAssignedSuggestions] = useState<ApiTask[]>([]);
  const [loadingAssignedSuggestions, setLoadingAssignedSuggestions] =
    useState(false);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newProjectSlug, setNewProjectSlug] = useState("");
  const showAssignedSuggestions = search.trim().length < 2;

  const handleTaskPick = async (task: ApiTask) => {
    const res = onSelect(task);
    if (res instanceof Promise) await res;
    setShowResults(false);
    setSearch("");
  };

  useEffect(() => {
    if (isCreating) {
      onPendingCreateChange?.({
        title: newTitle,
        projectSlug: newProjectSlug,
      });
    } else {
      onPendingCreateChange?.(null);
    }
  }, [isCreating, newTitle, newProjectSlug, onPendingCreateChange]);

  useEffect(() => {
    const loadProjects = async () => {
      try {
        const res = await fetchProjects();
        setProjects(res.items);
      } catch (err) {
        console.error("Failed to load projects:", err);
      }
    };
    loadProjects();
  }, []);

  useEffect(() => {
    let canceled = false;

    const loadAssignedSuggestions = async () => {
      if (!profile?.id) {
        setAssignedSuggestions([]);
        setLoadingAssignedSuggestions(false);
        return;
      }

      setLoadingAssignedSuggestions(true);
      try {
        const res = await fetchTasks({
          assignee: [profile.id],
          limit: 8,
          sort: "updatedAt",
          direction: "desc",
          projectSlug:
            selectedProject === "all" ? undefined : selectedProject,
        });

        const suggestions = res.items
          .filter((task) => task.state.toLowerCase() !== "done")
          .slice(0, 5);

        if (!canceled) {
          setAssignedSuggestions(suggestions);
        }
      } catch (err) {
        console.error("Failed to load assigned task suggestions:", err);
        if (!canceled) {
          setAssignedSuggestions([]);
        }
      } finally {
        if (!canceled) {
          setLoadingAssignedSuggestions(false);
        }
      }
    };

    void loadAssignedSuggestions();
    return () => {
      canceled = true;
    };
  }, [profile?.id, selectedProject]);

  useEffect(() => {
    if (search.length > 1) {
      const delayDebounceFn = setTimeout(async () => {
        setSearching(true);
        try {
          const res = await fetchTasks({
            search,
            limit: 10,
            projectSlug:
              selectedProject === "all" ? undefined : selectedProject,
          });
          setSearchResults(res.items);
          setShowResults(true);
        } catch (err) {
          console.error("Search failed:", err);
        } finally {
          setSearching(false);
        }
      }, 300);
      return () => clearTimeout(delayDebounceFn);
    } else {
      setShowResults(false);
    }
  }, [search, selectedProject]);

  if (isCreating) {
    return (
      <div className="bg-[#121212] border border-white/10 rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <input
            autoFocus
            className="flex-1 bg-transparent border-none p-0 text-[16px] text-white focus:ring-0 placeholder:text-white/20"
            placeholder="Task title..."
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <button
            onClick={() => setIsCreating(false)}
            className="text-red-400/60 hover:text-red-400 transition-colors p-1"
          >
            <Trash2 className="size-4" />
          </button>
        </div>

        <div className="relative">
          <select
            value={newProjectSlug}
            onChange={(e) => setNewProjectSlug(e.target.value)}
            className="appearance-none bg-transparent border-none p-0 pr-8 text-[15px] text-white/60 focus:ring-0 cursor-pointer w-full"
          >
            <option value="" disabled className="bg-[#121212]">
              Select project
            </option>
            {projects.map((p: ProjectOption) => (
              <option key={p.slug} value={p.slug} className="bg-[#121212]">
                {p.name}
              </option>
            ))}
          </select>
          <div className="absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none">
            <ChevronDown className="size-4 text-white/20" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {showAssignedSuggestions && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-[0.08em] text-white/45">
              Assigned to you
            </p>
            {loadingAssignedSuggestions && (
              <span className="text-[11px] text-white/35">Loading...</span>
            )}
          </div>

          {!loadingAssignedSuggestions && assignedSuggestions.length === 0 ? (
            <div className="bg-[#101010] border border-white/10 rounded-xl px-3 py-2.5 text-[13px] text-white/45">
              No assigned tasks found. Search below or create one.
            </div>
          ) : (
            <div className="bg-[#101010] border border-white/10 rounded-xl overflow-hidden">
              {assignedSuggestions.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => void handleTaskPick(task)}
                  className="w-full text-left px-3 py-2.5 border-b border-white/5 last:border-b-0 hover:bg-white/5 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-white/40 font-mono text-xs">
                      {task.projectSlug}-{task.number}
                    </span>
                    <span className="text-white text-sm truncate">
                      {task.title}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex gap-2 relative">
        <div className="relative flex-1">
          <input
            className="w-full bg-[#121212] border border-white/10 rounded-xl py-2.5 px-4 text-[14px] text-white placeholder:text-white/20 focus:outline-none focus:ring-1 focus:ring-white/10"
            placeholder="Search /pick task..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {searching && (
            <div className="absolute right-3 top-3 animate-spin border-2 border-white/20 border-t-white rounded-full size-4" />
          )}
        </div>
        <div className="relative shrink-0">
          <select
            value={selectedProject}
            onChange={(e) => setSelectedProject(e.target.value)}
            className="appearance-none bg-[#121212] border border-white/10 rounded-xl h-full px-3 pr-8 text-white text-[13px] focus:outline-none transition-all cursor-pointer min-w-[70px]"
          >
            <option value="all">All</option>
            {projects.map((p: ProjectOption) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
            <ChevronDown className="size-3.5 text-white/40" />
          </div>
        </div>

        {showResults && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-[#1A1A1A] border border-white/10 rounded-lg shadow-2xl z-50 max-h-[300px] overflow-y-auto overflow-x-hidden">
            {searchResults.map((t: ApiTask) => (
              <div
                key={t.id}
                onClick={() => void handleTaskPick(t)}
                className="p-3 hover:bg-white/5 cursor-pointer flex flex-col gap-0.5"
              >
                <div className="flex items-center gap-2">
                  <span className="text-white/40 font-mono text-xs">
                    {t.projectSlug}-{t.number}
                  </span>
                  <span className="text-white text-sm">{t.title}</span>
                </div>
              </div>
            ))}

            <div
              onClick={() => {
                setNewTitle(search);
                setNewProjectSlug(
                  selectedProject !== "all" ? selectedProject : "",
                );
                setIsCreating(true);
                setShowResults(false);
              }}
              className="p-3 hover:bg-white/5 cursor-pointer flex items-center gap-2 text-white/60 hover:text-white border-t border-white/5"
            >
              <Plus className="size-4" />
              <span className="text-sm">Create New Task</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
