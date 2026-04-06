import type { LinkPreview } from "./link-previews";

export type ApiTaskAssignee = {
  taskId?: number;
  userId: string;
  userName: string;
  userEmail: string;
  assignedAt: string;
};

export type ApiTask = {
  id: number;
  teamId: string;
  projectSlug: string;
  subproject?: string | null;
  number: number;
  title: string;
  description?: string | null;
  state: string;
  progress: number;
  tags?: string[];
  dueDate?: string | null;
  dependencies?: number[];
  dependencyTasks?: ApiTask[];
  parentTaskId?: number | null;
  parentNumber?: number | null;
  assignees: ApiTaskAssignee[];
  createdBy: string;
  createdByName: string;
  permalink: string;
  createdAt: string;
  updatedAt: string;
  children?: ApiTask[];
};

export type ApiTaskListResponse = {
  items: ApiTask[];
  total: number;
  limit: number;
  offset: number;
};

export type ProjectMember = {
  userId: string;
  name?: string;
  userName?: string;
  email?: string;
  userEmail?: string;
  role: string;
  avatarUrl?: string;
};

export type ProjectOption = {
  slug: string;
  name: string;
};

export interface TaskActivity {
  id: string;
  type:
    | "task_created"
    | "state_changed"
    | "title_updated"
    | "description_updated"
    | "priority_updated"
    | "assignee_added"
    | "assignee_removed"
    | "comment_added"
    | "tag_added"
    | "tag_removed"
    | "due_date_updated"
    | "parent_changed"
    | "dependency_added"
    | "dependency_removed"
    | "progress_updated";
  userId: string;
  userName: string;
  userAvatar?: string;
  oldValue?: string;
  newValue?: string;
  commentBody?: string;
  linkPreviews?: LinkPreview[];
  createdAt: string;
}

export type TaskAssigneeView = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  initials: string;
};

export type TaskView = {
  id: number;
  key: string;
  displayId: string;
  projectSlug: string;
  projectName: string;
  number: number;
  title: string;
  description: string;
  state: string;
  stateSlug: string;
  progress: number;
  priority: string;
  label: string;
  otherTags: string[];
  assigneeIds: string[];
  assignees: TaskAssigneeView[];
  dueDate: string | null;
  dependencies: number[];
  dependencyTasks: TaskView[];
  updatedAt: string;
  raw: ApiTask;
  parentTaskId: number | null;
  children: TaskView[];
  hasChildren: boolean;
  depth: number;
  activities?: TaskActivity[];
};

export type ProjectGroup = {
  slug: string;
  name: string;
  tasks: TaskView[];
  total: number;
  active: number;
  completed: number;
  blocked: number;
  averageProgress: number;
};

export type TaskFormState = {
  projectSlug: string;
  title: string;
  description: string;
  state: string;
  priority: string;
  label: string;
  progress: number;
  assignees: string[];
  otherTags: string[];
  parentTaskNumber: number | null;
  dueDate: string | null;
  dependencies: number[];
  subTasks: LocalSubTask[];
};

export type LocalSubTask = {
  title: string;
  description: string;
  priority: string;
  label: string;
  assignees: string[];
};
