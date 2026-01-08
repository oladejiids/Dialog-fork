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
