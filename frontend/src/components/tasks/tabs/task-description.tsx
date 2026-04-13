import { useState, useEffect } from "react";
import type { ProjectMember, TaskView } from "@/types/tasks";
import { Button } from "@/components/ui/button";
import { DescriptionProperties } from "./description-properties";
import { SubIssuesSection } from "./sub-issues-section";
import { AttachmentPicker } from "@/components/attachments/attachment-picker";
import { AttachmentList } from "@/components/attachments/attachment-list";
import {
  attachFilesToContext,
  listContextFiles,
  removeContextFile,
  type FileAsset,
} from "@/lib/files-api";

export function TaskDescription({
  task,
  allTasks,
  workstreamOptions,
  projectMembers,
  onUpdate,
  onNavigate,
  onCreateSubtask,
}: {
  task: TaskView;
  allTasks: TaskView[];
  workstreamOptions: string[];
  projectMembers: Record<string, ProjectMember[]>;
  onUpdate: (task: TaskView, payload: any) => Promise<void>;
  onNavigate: (id: number) => void;
  onCreateSubtask: (title: string, parentTask: TaskView) => Promise<void>;
}) {
  const [localTitle, setLocalTitle] = useState(task.title);
  const [localDescription, setLocalDescription] = useState(
    task.description || "",
  );
  const [taskAttachments, setTaskAttachments] = useState<FileAsset[]>([]);
  const [taskPendingFiles, setTaskPendingFiles] = useState<FileAsset[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [attachmentsSaving, setAttachmentsSaving] = useState(false);
  const [attachmentsError, setAttachmentsError] = useState<string | null>(null);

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

  useEffect(() => {
    let cancelled = false;
    const loadTaskFiles = async () => {
      setAttachmentsLoading(true);
      setAttachmentsError(null);
      try {
        const links = await listContextFiles("task", String(task.id));
        if (!cancelled) {
          setTaskAttachments(links.map((item) => item.file));
        }
      } catch (error) {
        if (!cancelled) {
          setTaskAttachments([]);
          setAttachmentsError(
            error instanceof Error
              ? error.message
              : "Failed to load task attachments.",
          );
        }
      } finally {
        if (!cancelled) {
          setAttachmentsLoading(false);
        }
      }
    };
    void loadTaskFiles();
    return () => {
      cancelled = true;
    };
  }, [task.id]);

  const handleAttachTaskFiles = async () => {
    if (attachmentsSaving || taskPendingFiles.length === 0) return;
    setAttachmentsSaving(true);
    setAttachmentsError(null);
    try {
      await attachFilesToContext({
        contextType: "task",
        contextId: String(task.id),
        fileIds: taskPendingFiles.map((file) => file.id),
      });
      setTaskPendingFiles([]);
      const links = await listContextFiles("task", String(task.id));
      setTaskAttachments(links.map((item) => item.file));
    } catch (error) {
      setAttachmentsError(
        error instanceof Error ? error.message : "Failed to attach files.",
      );
    } finally {
      setAttachmentsSaving(false);
    }
  };

  const handleRemoveTaskFile = async (fileId: string) => {
    setAttachmentsError(null);
    try {
      await removeContextFile({
        contextType: "task",
        contextId: String(task.id),
        fileId,
      });
      setTaskAttachments((prev) => prev.filter((file) => file.id !== fileId));
    } catch (error) {
      setAttachmentsError(
        error instanceof Error ? error.message : "Failed to remove attachment.",
      );
    }
  };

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

      {/* Task Attachments */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white/40">
            Attachments
          </h3>
          {attachmentsLoading ? (
            <span className="text-[11px] text-[#858699]">Loading...</span>
          ) : null}
        </div>
        <AttachmentPicker
          value={taskPendingFiles}
          onChange={setTaskPendingFiles}
          projectSlug={task.projectSlug}
        />
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="secondary"
            className="h-8"
            disabled={attachmentsSaving || taskPendingFiles.length === 0}
            onClick={() => void handleAttachTaskFiles()}
          >
            {attachmentsSaving ? "Attaching..." : "Attach to task"}
          </Button>
        </div>
        {attachmentsError ? (
          <p className="text-xs text-destructive">{attachmentsError}</p>
        ) : null}
        <AttachmentList
          items={taskAttachments}
          emptyText={
            attachmentsLoading ? "Loading task attachments..." : "No files attached yet."
          }
          onRemove={handleRemoveTaskFile}
        />
      </div>

      <div className="h-px bg-white/4 -mx-6" />

      <DescriptionProperties
        task={task}
        allTasks={allTasks}
        workstreamOptions={workstreamOptions}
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
