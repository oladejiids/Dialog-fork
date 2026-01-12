import { cn } from "@/lib/utils";
import type { ProjectGroup } from "@/types/tasks";
import { useDroppable } from "@dnd-kit/core";
import { Badge } from "../ui/badge";
import { ChevronDown, ChevronRight } from "lucide-react";
import { motion } from "framer-motion";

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
        "flex items-center justify-between transition-colors mb-3",
        isOver && "bg-white/[0.05] rounded-xl ring-1 ring-white/20"
      )}
    >
      <div className="flex items-center gap-6">
        <div className="flex items-center gap-2">
          <Badge className="bg-[#E5E5E5] text-[#171717] px-3 py-1 text-xs font-bold rounded-lg">
            {group.name}
          </Badge>
          <div className="flex items-center gap-3 text-[11px] font-medium text-[#A3A3A3] ml-2">
            <span>
              Total tasks <span className="text-slate-300">{group.total}</span>
            </span>
            <span className="opacity-30">|</span>
            <span>
              Active <span className="text-slate-300">{group.active}</span>
            </span>
            <span className="opacity-30">|</span>
            <span>
              Done <span className="text-slate-300">{group.completed}</span>
            </span>
            <span className="opacity-30">|</span>
            <span>
              Blocked <span className="text-slate-300">{group.blocked}</span>
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4 flex-1 max-w-[300px] ml-auto mr-4">
        <div className="flex-1 bg-white/5 h-1.5 rounded-full overflow-hidden relative">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${group.averageProgress}%` }}
            className="absolute left-0 top-0 h-full bg-white rounded-full"
          />
        </div>
        <span className="text-[11px] font-mono text-[#A3A3A3] w-8">
          {Math.round(group.averageProgress)}%
        </span>
        <button
          onClick={onToggle}
          className="text-[#D2D3E0] hover:text-slate-300 transition-colors"
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
}
