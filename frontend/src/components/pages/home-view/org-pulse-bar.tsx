import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { OrgPulseStats } from "./types";

export function OrgPulseBar({
  stats,
  projects,
  selectedProject,
  onProjectChange,
}: {
  stats: OrgPulseStats;
  projects: { slug: string; name: string }[];
  selectedProject: string;
  onProjectChange: (slug: string) => void;
}) {
  return (
    <Card className="py-0 overflow-hidden">
      <CardContent className="p-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
        <div className="flex-1 overflow-hidden min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium whitespace-nowrap overflow-x-auto scrollbar-hide">
            <span className="text-amber-400">
              {stats.tasksCreated} Created
            </span>
            <span className="text-muted-foreground">&bull;</span>
            <span className="text-emerald-400">
              {stats.tasksCompleted} Tasks Completed
            </span>
            <span className="text-muted-foreground">&bull;</span>
            <span className="text-purple-400">
              {stats.activeMeetings} Active Meeting{stats.activeMeetings !== 1 ? "s" : ""}
            </span>
          </div>
        </div>
        <Select value={selectedProject} onValueChange={onProjectChange}>
          <SelectTrigger className="w-full sm:w-[140px] h-7 text-xs">
            <SelectValue placeholder="Project" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Projects</SelectItem>
            {projects.map((p) => (
              <SelectItem key={p.slug} value={p.slug}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}
