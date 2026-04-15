import { PRIORITY_FALLBACK, LABEL_FALLBACK } from "@/constants/tasks";
import { createTask, type CreateTaskPayload } from "@/lib/tasks-api";
import type {
  ApiTask,
  ProjectMember,
  TaskAssigneeView,
  TaskView,
} from "@/types/tasks";

export function toStateSlug(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "-");
}

export function parseTagMetadata(tags?: string[] | null) {
  let priority = PRIORITY_FALLBACK;
  let label = LABEL_FALLBACK;
  const otherTags: string[] = [];
  if (tags) {
    for (const tag of tags) {
      const low = tag.toLowerCase();
      if (low.startsWith("priority:")) priority = low.split(":")[1] || priority;
      else if (low.startsWith("label:")) label = low.split(":")[1] || label;
      else otherTags.push(tag);
    }
  }
  return { priority, label, otherTags };
}

export function composeTags(
  label: string,
  priority: string,
  otherTags: string[]
) {
  const tags = [...otherTags];
  if (label) tags.push(`label:${label.toLowerCase()}`);
  if (priority) tags.push(`priority:${priority.toLowerCase()}`);
  return tags;
}

export function initialsFromName(name: string) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0][0]?.toUpperCase() ?? "?";
  return (
    (parts[0][0] ?? "") + (parts[parts.length - 1][0] ?? "")
  ).toUpperCase();
}

export function projectCodeFromName(name: string, slug: string) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase())
    .join("");
  if (letters.length >= 2) return letters;
  return (
    slug
      .split(/[-_]/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase())
      .join("") || "TASK"
  );
}

export function buildTaskView(
  task: ApiTask,
  projectName: string,
  membersMap: Record<string, ProjectMember[]>,
  depth = 0
): TaskView {
  const { priority, label, otherTags } = parseTagMetadata(task.tags);
  const members = membersMap[task.projectSlug] || [];
  const memberLookup = new Map(members.map((m) => [m.userId, m]));

  const assignees: TaskAssigneeView[] = (task.assignees || []).map((a) => {
    const m = memberLookup.get(a.userId);
    const name = m?.name || a.userName || a.userId;
    return {
      id: a.userId,
      name,
      email: m?.email || a.userEmail || "",
      avatarUrl:
        m?.avatarUrl ||
        `https://www.gravatar.com/avatar/${a.userId}?d=identicon`,
      initials: initialsFromName(name),
    };
  });

  return {
    id: task.id,
    key: String(task.id),
    displayId: `${projectCodeFromName(projectName, task.projectSlug)}-${String(
      task.number
    ).padStart(3, "0")}`,
    projectSlug: task.projectSlug,
    projectName,
    number: task.number,
    title: task.title,
    description: task.description || "",
    state: task.state,
    stateSlug: toStateSlug(task.state),
    progress: task.progress,
    priority,
    label,
    otherTags,
    assigneeIds: assignees.map((a) => a.id),
    assignees,
    dueDate: task.dueDate || null,
    dependencies: task.dependencies || [],
    updatedAt: task.updatedAt,
    source: task.source || null,
    raw: task,
    dependencyTasks: (task.dependencyTasks || []).map((dt) =>
      buildTaskView(dt, projectName, membersMap, depth + 1)
    ),
    parentTaskId: task.parentTaskId || null,
    children: (task.children || []).map((c) =>
      buildTaskView(c, projectName, membersMap, depth + 1)
    ),
    hasChildren: (task.children || []).length > 0,
    depth,
  };
}

export function findTaskById(list: TaskView[], id: number): TaskView | null {
  for (const t of list) {
    if (t.id === id) return t;
    const found = findTaskById(t.children, id);
    if (found) return found;
  }
  return null;
}

export async function duplicateTaskTree(
  task: TaskView,
  parentNumber: number | null,
  isRoot: boolean
) {
  const { priority, label, otherTags } = parseTagMetadata(task.raw.tags);
  const payload: CreateTaskPayload = {
    title: isRoot ? `${task.title} (copy)` : task.title,
    description: task.description,
    projectSlug: task.projectSlug,
    state: task.state,
    progress: task.progress,
    tags: composeTags(label, priority, otherTags),
    assignees: task.assigneeIds,
    dueDate: task.dueDate,
    dependencies: task.dependencies,
    parentTaskNumber: parentNumber,
  };

  const newTask = await createTask(payload);

  if (task.children && task.children.length > 0) {
    for (const child of task.children) {
      await duplicateTaskTree(child, newTask.number, false);
    }
  }
}
