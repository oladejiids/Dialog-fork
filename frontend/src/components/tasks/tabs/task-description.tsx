import { useState, useEffect } from "react";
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
  onCreateSubtask,
}: {
  task: TaskView;
  allTasks: TaskView[];
  projectMembers: Record<string, ProjectMember[]>;
  onUpdate: (task: TaskView, payload: any) => Promise<void>;
  onNavigate: (id: number) => void;
  onCreateSubtask: (title: string, parentTask: TaskView) => Promise<void>;
}) {
  const [localTitle, setLocalTitle] = useState(task.title);
  const [localDescription, setLocalDescription] = useState(
    task.description || "",
  );

  // Sync local state with task prop when it changes (e.g. from external update)
  useEffect(() => {
    setLocalTitle(task.title);
  }, [task.title]);

  useEffect(() => {
    setLocalDescription(task.description || "");
  }, [task.description]);

  // Debounce title updates
  useEffect(() => {
    if (localTitle === task.title) return;
    const timer = setTimeout(() => {
      onUpdate(task, { title: localTitle });
    }, 500);
    return () => clearTimeout(timer);
  }, [localTitle, task.title, onUpdate, task]);

  // Debounce description updates
  useEffect(() => {
    if (localDescription === (task.description || "")) return;
    const timer = setTimeout(() => {
      onUpdate(task, { description: localDescription });
    }, 800);
    return () => clearTimeout(timer);
  }, [localDescription, task.description, onUpdate, task]);

  return (
    <>
      <div className="space-y-4">
        <div className="group/title relative">
          <textarea
            value={localTitle}
            onChange={(e) => setLocalTitle(e.target.value)}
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
          value={localDescription}
          onChange={(e) => setLocalDescription(e.target.value)}
          placeholder="Add description..."
          className="w-full text-sm text-[#EEEFFC] leading-relaxed bg-transparent border-none focus:ring-0 p-0 resize-none min-h-[100px]"
        />
      </div>

      {/* Mock Attachments */}
      <div className="space-y-3 pt-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/20 flex items-center justify-between">
          <span>Attachments</span>
          <span className="text-[10px] bg-white/5 px-2 py-0.5 rounded text-white/20 font-medium normal-case tracking-normal">
            Coming Soon
          </span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 opacity-40 pointer-events-none select-none">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3 p-3 bg-[#4345632C] border border-[#52526F40] rounded-xl transition-colors group"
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
              <ChevronRight className="h-4 w-4 text-slate-600 transition-colors" />
            </div>
          ))}
          <div className="flex items-center gap-2 p-1">
            <p className="text-xs font-medium text-[#A3A3A3]">Attach file</p>
            <PlusIcon className="h-4 w-4 text-[#858699]" />
          </div>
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
        onCreateSubtask={onCreateSubtask}
      />
    </>
  );
}
