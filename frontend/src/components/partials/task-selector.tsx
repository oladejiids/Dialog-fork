import { useState, useEffect } from "react";
import { ChevronDown } from "lucide-react";
import { fetchTasks, fetchProjects } from "@/lib/tasks-api";
import type { ApiTask, ProjectOption } from "@/types/tasks";

interface TaskSelectorProps {
  onSelect: (task: ApiTask) => Promise<void> | void;
}

export function TaskSelector({ onSelect }: TaskSelectorProps) {
  const [search, setSearch] = useState("");
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProject, setSelectedProject] = useState("all");
  const [searchResults, setSearchResults] = useState<ApiTask[]>([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);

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

  return (
    <div className="space-y-4">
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
            {projects.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
            <ChevronDown className="size-3.5 text-white/40" />
          </div>
        </div>

        {showResults && searchResults.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-[#1A1A1A] border border-white/10 rounded-lg shadow-2xl z-50 max-h-[300px] overflow-y-auto">
            {searchResults.map((t) => (
              <div
                key={t.id}
                onClick={async () => {
                  const res = onSelect(t);
                  if (res instanceof Promise) await res;
                  setShowResults(false);
                  setSearch("");
                }}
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
          </div>
        )}
      </div>
    </div>
  );
}
