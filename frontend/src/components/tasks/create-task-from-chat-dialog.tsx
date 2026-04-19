import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { createTask, fetchProjectMembers, fetchProjects } from "@/lib/tasks-api";
import type { ApiTask, ChatTaskSource, ProjectOption } from "@/types/tasks";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type ChatTaskDraft = {
  projectSlug: string;
  title: string;
  description: string;
  state: string;
};

type CreateTaskFromChatDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: ChatTaskSource | null;
  initialTitle: string;
  initialDescription: string;
  initialProjectSlug?: string;
  initialState?: string;
  knownProjectRole?: string | null;
  knownRoleProjectSlug?: string | null;
  membersOnlyHint?: string;
  onCreated?: (task: ApiTask) => void;
};

const CHAT_TASK_STATES = ["Todo", "In Progress", "Review", "Done"];

export function CreateTaskFromChatDialog({
  open,
  onOpenChange,
  source,
  initialTitle,
  initialDescription,
  initialProjectSlug,
  initialState = "Todo",
  knownProjectRole,
  knownRoleProjectSlug,
  membersOnlyHint = "Members only",
  onCreated,
}: CreateTaskFromChatDialogProps) {
  const { profile } = useAuth();
  const [projectOptions, setProjectOptions] = useState<ProjectOption[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [loadingRoleForProject, setLoadingRoleForProject] = useState<string | null>(null);
  const [roleByProject, setRoleByProject] = useState<Record<string, string | null>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draft, setDraft] = useState<ChatTaskDraft>({
    projectSlug: initialProjectSlug || "",
    title: initialTitle,
    description: initialDescription,
    state: initialState,
  });

  useEffect(() => {
    if (!open) return;
    setDraft({
      projectSlug: initialProjectSlug || "",
      title: initialTitle,
      description: initialDescription,
      state: initialState,
    });
  }, [open, initialDescription, initialProjectSlug, initialState, initialTitle]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const loadProjects = async () => {
      setLoadingProjects(true);
      try {
        const payload = await fetchProjects();
        if (!active) return;
        setProjectOptions(payload.items || []);
      } catch (err: any) {
        toast.error(err?.message || "Failed to load projects");
      } finally {
        if (active) {
          setLoadingProjects(false);
        }
      }
    };
    void loadProjects();
    return () => {
      active = false;
    };
  }, [open]);

  const useKnownRole =
    !!knownProjectRole &&
    !!knownRoleProjectSlug &&
    draft.projectSlug === knownRoleProjectSlug;
  const selectedProjectRole = useKnownRole
    ? knownProjectRole || null
    : roleByProject[draft.projectSlug] ?? null;

  useEffect(() => {
    if (!open || !draft.projectSlug || useKnownRole || !profile?.id) return;
    if (roleByProject[draft.projectSlug] !== undefined) return;
    let active = true;
    const loadProjectRole = async () => {
      setLoadingRoleForProject(draft.projectSlug);
      try {
        const members = await fetchProjectMembers(draft.projectSlug);
        if (!active) return;
        const me = members.find((member) => member.userId === profile.id);
        setRoleByProject((prev) => ({
          ...prev,
          [draft.projectSlug]: me?.role?.toLowerCase() || null,
        }));
      } catch {
        if (!active) return;
        setRoleByProject((prev) => ({
          ...prev,
          [draft.projectSlug]: null,
        }));
      } finally {
        if (active) {
          setLoadingRoleForProject((current) =>
            current === draft.projectSlug ? null : current,
          );
        }
      }
    };
    void loadProjectRole();
    return () => {
      active = false;
    };
  }, [draft.projectSlug, open, profile?.id, roleByProject, useKnownRole]);

  const isGuestRole = selectedProjectRole?.toLowerCase() === "guest";
  const canSubmit = useMemo(() => {
    return (
      !!source &&
      !isSubmitting &&
      draft.projectSlug.trim().length > 0 &&
      draft.title.trim().length > 0 &&
      !isGuestRole
    );
  }, [draft.projectSlug, draft.title, isGuestRole, isSubmitting, source]);

  const handleSubmit = async () => {
    if (!canSubmit || !source) return;
    setIsSubmitting(true);
    try {
      const created = await createTask({
        title: draft.title.trim(),
        description: draft.description.trim() || undefined,
        projectSlug: draft.projectSlug,
        state: draft.state,
        progress: draft.state === "Done" ? 100 : 0,
        source,
      });
      toast.success("Task created");
      onCreated?.(created);
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Failed to create task");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[620px]">
        <DialogHeader>
          <DialogTitle>Create Task From Chat</DialogTitle>
          <DialogDescription>
            Save this conversation context as a task with source metadata.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="chat-task-project">Project</Label>
            <Select
              value={draft.projectSlug}
              onValueChange={(value) =>
                setDraft((prev) => ({ ...prev, projectSlug: value }))
              }
              disabled={loadingProjects || isSubmitting}
            >
              <SelectTrigger id="chat-task-project">
                <SelectValue placeholder={loadingProjects ? "Loading projects..." : "Select project"} />
              </SelectTrigger>
              <SelectContent>
                {projectOptions.map((project) => (
                  <SelectItem key={project.slug} value={project.slug}>
                    {project.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="chat-task-title">Title</Label>
            <Input
              id="chat-task-title"
              value={draft.title}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, title: event.target.value }))
              }
              disabled={isSubmitting}
              placeholder="Task title"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="chat-task-description">Description</Label>
            <Textarea
              id="chat-task-description"
              value={draft.description}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, description: event.target.value }))
              }
              disabled={isSubmitting}
              className="min-h-[140px]"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="chat-task-state">State</Label>
            <Select
              value={draft.state}
              onValueChange={(value) => setDraft((prev) => ({ ...prev, state: value }))}
              disabled={isSubmitting}
            >
              <SelectTrigger id="chat-task-state">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHAT_TASK_STATES.map((state) => (
                  <SelectItem key={state} value={state}>
                    {state}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {draft.projectSlug && loadingRoleForProject === draft.projectSlug && (
            <p className="text-xs text-muted-foreground">Checking project role...</p>
          )}
          {isGuestRole && (
            <p className="text-xs text-muted-foreground">{membersOnlyHint}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="button" onClick={handleSubmit} disabled={!canSubmit}>
              {isSubmitting ? "Creating..." : "Create task"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
