import { cn } from "@/lib/utils";
import type { ProjectGroup } from "@/types/tasks";
import { useDroppable } from "@dnd-kit/core";
import { Badge } from "../ui/badge";
import { ChevronDown, ChevronRight } from "lucide-react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";

export function ProjectHeader({
  group,
  onToggle,
  isCollapsed,
}: {
  group: ProjectGroup;
  onToggle: () => void;
  isCollapsed: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `project:${group.slug}`,
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex flex-col sm:flex-row items-start sm:items-center justify-between transition-colors mb-3 gap-4",
        isOver && "bg-white/[0.05] rounded-xl ring-1 ring-white/20"
      )}
    >
      <div className="flex items-center gap-4 w-full sm:w-auto">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-4 w-full">
          <Badge className="bg-[#E5E5E5] text-[#171717] px-3 py-1 text-xs font-bold rounded-lg whitespace-nowrap">
            {group.name}
          </Badge>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-[#A3A3A3] ml-0 sm:ml-2">
            <span className="whitespace-nowrap flex items-center gap-1">
              Total{" "}
              <span className="text-slate-300 font-bold">{group.total}</span>
            </span>
            <span className="opacity-20">|</span>
            <span className="whitespace-nowrap flex items-center gap-1">
              Active{" "}
              <span className="text-slate-300 font-bold">{group.active}</span>
            </span>
            <span className="opacity-20 hidden xs:inline">|</span>
            <span className="whitespace-nowrap flex items-center gap-1">
              Done{" "}
              <span className="text-slate-300 font-bold">
                {group.completed}
              </span>
            </span>
            <span className="opacity-20">|</span>
            <span className="whitespace-nowrap flex items-center gap-1">
              Blocked{" "}
              <span className="text-slate-300 font-bold">{group.blocked}</span>
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4 w-full sm:flex-1 sm:max-w-[300px] ml-0 sm:ml-auto mr-0 sm:mr-4">
        <div className="flex-1">
          <div className="flex-1 bg-white/5 h-1.5 rounded-full overflow-hidden relative">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${group.averageProgress}%` }}
              className="absolute left-0 top-0 h-full bg-white rounded-full"
            />
          </div>
          {group.progressMode === "milestone" &&
            typeof group.totalRequired === "number" &&
            group.totalRequired > 0 && (
              <p className="mt-1 text-[10px] text-[#9CA3AF]">
                Milestone tasks: {group.completedRequired || 0}/
                {group.totalRequired}
              </p>
            )}
        </div>
        <span className="text-[11px] font-mono text-[#A3A3A3] w-8 shrink-0">
          {Math.round(group.averageProgress)}%
        </span>
        <button
          onClick={onToggle}
          className="text-[#D2D3E0] hover:text-slate-300 transition-colors ml-auto sm:ml-0"
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>
        <Link
          to={`/projects/${group.slug}/pm-state`}
          className="text-[11px] font-medium text-[#9ca3af] hover:text-slate-200 transition-colors whitespace-nowrap"
        >
          PM State
        </Link>
      </div>
    </div>
  );
}
