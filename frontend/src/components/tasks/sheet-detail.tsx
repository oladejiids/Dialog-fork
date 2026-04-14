import type { ProjectMember, TaskView } from "@/types/tasks";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "../ui/button";
import { LinkIcon, Maximize2, MoreHorizontal, Trash2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TaskDescription } from "./tabs/task-description";
import { TaskActivity } from "./tabs/task-activity";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function PropertyRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start gap-1.5 sm:gap-3">
      <div className="text-[13px] font-medium text-[#858699] shrink-0 sm:w-24 sm:pt-1">
        {label}
      </div>
      <div className="w-full min-w-0 sm:flex-1 sm:flex sm:justify-end">
        {children}
      </div>
    </div>
  );
}

export function TaskSheetDetail({
  taskId,
  tasks: allTasks,
  workstreamOptionsByProject,
  projectMembers,
  activityRefreshNonce,
  onClose,
  onNavigate,
  onUpdate,
  onCreateSubtask,
  onDelete,
}: {
  taskId: number | null;
  tasks: TaskView[];
  workstreamOptionsByProject: Record<string, string[]>;
  projectMembers: Record<string, ProjectMember[]>;
  activityRefreshNonce: number;
  onClose: () => void;
  onNavigate: (id: number) => void;
  onUpdate: (task: any, payload: any) => Promise<void>;
  onCreateSubtask: (title: string, parentTask: TaskView) => Promise<void>;
  onDelete: (task: TaskView) => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState("description");

  const task = useMemo(() => {
    if (taskId === null) return null;
    const findInTree = (list: TaskView[]): TaskView | null => {
      for (const t of list) {
        if (t.id === taskId) return t;
        if (t.children) {
          const found = findInTree(t.children);
          if (found) return found;
        }
      }
      return null;
    };
    return findInTree(allTasks);
  }, [taskId, allTasks]);

  if (!task) return null;

  const handleCopyLink = () => {
    const url = `${window.location.origin}/tasks/${task.projectSlug}/${task.number}`;
    navigator.clipboard.writeText(url);
    toast.success("Link copied to clipboard");
  };

  return (
    <Sheet open={taskId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[400px] bg-[#111213] border-l border-white/[0.04] p-0 m-4 rounded-lg flex flex-col gap-0 overflow-hidden shadow-2xl max-h-[calc(100vh-2rem)]"
      >
        {/* Header Actions */}
        <div className="flex items-center justify-between px-6 py-2 border-b border-white/[0.04]">
          <SheetTitle className="text-sm font-medium text-[#A3A3A3]">
            Task details
          </SheetTitle>
          <div className="flex items-center gap-1.5 mr-8">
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
              className="h-8 w-8 text-slate-400 hover:text-white"
              onClick={() => {
                onClose();
                // We don't have navigate prop here directly but can assume window.location or passed prop
                // Actually the parent handles navigation usually, but we want to go to full page
                // The most robust way is to use window.location.assign or use a Link if available,
                // But since we are inside a Sheet, a full page load is acceptable or we can use the onNavigate if it supports path.
                // However, onNavigate takes an ID.
                window.location.href = `/tasks/${task.projectSlug}/${task.number}`;
              }}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-8">
          {/* Tabs & Meta Actions */}
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <div className="flex items-center justify-between">
              <TabsList className="bg-[#262626] h-9 p-0.5 max-w-max">
                <TabsTrigger
                  value="description"
                  className="data-[state=active]:bg-[#1A1A1A] h-8 text-[13px] font-medium"
                >
                  Description
                </TabsTrigger>
                <TabsTrigger
                  value="activity"
                  className="data-[state=active]:bg-[#1A1A1A] h-8 text-[13px] font-medium"
                >
                  Activity
                </TabsTrigger>
              </TabsList>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-slate-400 hover:text-white"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-48 bg-[#1C1C1C] border-[#2D2D2D] p-1 shadow-2xl"
                >
                  <DropdownMenuItem
                    onSelect={() => {
                      if (task) {
                        onDelete(task);
                      }
                    }}
                    className="text-[#F87171] focus:bg-white/5 focus:text-[#F87171] px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete Task
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <TabsContent value="description" className="space-y-8 mt-6">
              {/* Title and Description */}
              <TaskDescription
                task={task}
                allTasks={allTasks}
                workstreamOptions={
                  workstreamOptionsByProject[task.projectSlug] || []
                }
                projectMembers={projectMembers}
                onUpdate={onUpdate}
                onNavigate={onNavigate}
                onCreateSubtask={onCreateSubtask}
              />
            </TabsContent>

            <TabsContent value="activity" className="space-y-8 mt-6">
              {/* Created from meeting */}
              {activeTab === "activity" && (
                <TaskActivity task={task} nonce={activityRefreshNonce} />
              )}
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}
