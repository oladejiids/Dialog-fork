import type { ProjectMember, TaskView } from "@/types/tasks";
import { ChevronRight, FileText, PlusIcon } from "lucide-react";
import { DescriptionProperties } from "./description-properties";
import { SubIssuesSection } from "./sub-issues-section";

export function TaskDescription({
  task,
  allTasks,
  projectMembers,
  onUpdate,
  onNavigate,
}: {
  task: TaskView;
  allTasks: TaskView[];
  projectMembers: Record<string, ProjectMember[]>;
  onUpdate: (task: TaskView, payload: any) => Promise<void>;
  onNavigate: (id: number) => void;
}) {
  return (
    <>
      <div className="space-y-4">
        <div className="group/title relative">
          <textarea
            value={task.title}
            onChange={(e) => onUpdate(task, { title: e.target.value })}
            className="w-full text-2xl font-bold text-white leading-tight bg-transparent border-none focus:ring-0 p-0 resize-none min-h-[1em]"
            rows={1}
            onInput={(e) => {
              const target = e.target as HTMLTextAreaElement;
              target.style.height = "auto";
              target.style.height = target.scrollHeight + "px";
            }}
          />
        </div>
        <textarea
          value={task.description || ""}
          onChange={(e) => onUpdate(task, { description: e.target.value })}
          placeholder="Add description..."
          className="w-full text-sm text-[#EEEFFC] leading-relaxed bg-transparent border-none focus:ring-0 p-0 resize-none min-h-[100px]"
        />
      </div>

      {/* Mock Attachments */}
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

      <div className="h-px bg-white/4 -mx-6" />

      <DescriptionProperties
        task={task}
        allTasks={allTasks}
        projectMembers={projectMembers}
        onUpdate={onUpdate}
        onNavigate={onNavigate}
      />
      <SubIssuesSection
        task={task}
        allTasks={allTasks}
        onUpdate={onUpdate}
        onNavigate={onNavigate}
      />
    </>
  );
}
