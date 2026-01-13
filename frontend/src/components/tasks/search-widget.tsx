import {
  Search,
  ChevronDown,
  Circle,
  CheckCircle2,
  AlertTriangle,
  CircleDot,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { format } from "date-fns";
import { PriorityIndicator } from "./priority-indicator";

// We'll define a subset of types here to avoid circular imports for now,
// or until we refactor the main tasks.tsx
export type SearchTaskResult = {
  id: number;
  displayId: string;
  title: string;
  state: string;
  stateSlug: string;
  priority: string;
  updatedAt: string;
  assignees: {
    id: string;
    avatarUrl: string;
    initials: string;
  }[];
};

interface SearchWidgetProps {
  query: string;
  results: SearchTaskResult[];
  projects: { slug: string; name: string }[];
  selectedProject: string;
  onSelectProject: (slug: string) => void;
  onTaskClick: (task: SearchTaskResult) => void;
  className?: string;
}

const TaskStatusIcon = ({
  stateSlug,
  className,
}: {
  stateSlug: string;
  className?: string;
}) => {
  switch (stateSlug) {
    case "done":
      return <CheckCircle2 className={cn("text-emerald-500", className)} />;
    case "canceled":
      return (
        <Circle className={cn("text-muted-foreground opacity-50", className)} />
      );
    case "blocked":
      return <AlertTriangle className={cn("text-rose-500", className)} />;
    case "in-progress":
      return <CircleDot className={cn("text-amber-500", className)} />;
    default:
      return <Circle className={cn("text-[#E2E2E2]", className)} />;
  }
};

export function SearchWidget({
  query,
  results,
  projects,
  selectedProject,
  onSelectProject,
  onTaskClick,
  className,
}: SearchWidgetProps) {
  const currentProjectName =
    projects.find((p) => p.slug === selectedProject)?.name || "All projects";

  return (
    <div
      className={cn(
        "w-[calc(100vw-32px)] sm:w-[640px] bg-[#0c0c0e] border border-[#1f1f23] rounded-xl shadow-2xl overflow-hidden flex flex-col",
        className
      )}
    >
      {/* Header / Project Filter */}
      <div className="p-4 flex flex-col gap-4 border-b border-white/[0.04]">
        <div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#27272a] bg-[#18181b] text-[13px] font-medium text-[#e5e5e5] hover:bg-[#27272a] transition-colors">
                {currentProjectName}
                <ChevronDown className="h-3.5 w-3.5 text-[#71717a]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="bg-[#0c0c0e] border-[#1f1f23]"
            >
              <DropdownMenuItem
                onSelect={() => onSelectProject("all")}
                className="text-[13px] text-[#e5e5e5] focus:bg-white/5 focus:text-white"
              >
                All projects
              </DropdownMenuItem>
              {projects.map((p) => (
                <DropdownMenuItem
                  key={p.slug}
                  onSelect={() => onSelectProject(p.slug)}
                  className="text-[13px] text-[#e5e5e5] focus:bg-white/5 focus:text-white"
                >
                  {p.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="px-1 text-2xl font-medium text-[#e5e5e5] outline-none">
          {query || <span className="text-[#71717a]">Type to search...</span>}
        </div>
      </div>

      <div className="flex-grow overflow-y-auto max-h-[400px]">
        {query && (
          <div className="px-4 py-3 border-b border-white/[0.04]">
            <div className="text-[13px] text-[#71717a]">
              Search for <span className="text-[#e1e1e1]">"{query}"</span>
            </div>
          </div>
        )}

        {results.length > 0 ? (
          <div className="p-2 space-y-1">
            {results.map((task) => (
              <button
                key={task.id}
                onClick={() => onTaskClick(task)}
                className="w-full flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-3 px-3 py-2.5 rounded-lg hover:bg-white/[0.05] transition-colors text-left group"
              >
                <div className="flex items-center gap-3 w-full sm:w-auto overflow-hidden">
                  <span className="text-[13px] font-mono text-[#71717a] tabular-nums whitespace-nowrap">
                    {task.displayId}
                  </span>

                  <TaskStatusIcon
                    stateSlug={task.stateSlug}
                    className="h-4 w-4 shrink-0"
                  />

                  <span className="flex-1 text-[14px] text-[#e5e5e5] font-medium truncate group-hover:text-white transition-colors">
                    {task.title}
                  </span>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto sm:ml-auto">
                  <div className="flex items-center gap-3 shrink-0">
                    <PriorityIndicator priority={task.priority} />
                    <span className="text-[12px] text-[#71717a] whitespace-nowrap">
                      {format(new Date(task.updatedAt), "MMM d")}
                    </span>
                  </div>

                  {task.assignees.length > 0 ? (
                    <div className="flex -space-x-2">
                      {task.assignees.slice(0, 3).map((a) => (
                        <Avatar
                          key={a.id}
                          className="h-5 w-5 border border-[#0c0c0e]"
                        >
                          <AvatarImage src={a.avatarUrl} />
                          <AvatarFallback className="text-[8px] bg-[#1f1f23]">
                            {a.initials}
                          </AvatarFallback>
                        </Avatar>
                      ))}
                    </div>
                  ) : (
                    <div className="h-5 w-5 rounded-full border border-dashed border-[#27272a] flex items-center justify-center">
                      <User className="h-2.5 w-2.5 text-[#71717a]" />
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        ) : query ? (
          <div className="px-4 py-8 flex items-center gap-3 text-[#71717a]">
            <Search className="h-4 w-4" />
            <span className="text-[14px]">No results found</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
