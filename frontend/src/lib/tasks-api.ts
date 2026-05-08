import { apiUrl } from "@/lib/api";
import { throwApiError } from "@/lib/error-handler";
import type {
  ApiTask,
  ApiTaskListResponse,
  ProjectMilestoneSummary,
  ProjectMember,
  ProjectOption,
  ProjectProgressSnapshot,
  ProjectVerticalStateCard,
  ProjectVerticalStateHistoryEntry,
  ProjectWorkstream,
  TaskSource,
  TaskActivity,
} from "@/types/tasks";

export type TaskSortKey =
  | "number"
  | "title"
  | "state"
  | "progress"
  | "updatedAt"
  | "createdAt"
  | "dueDate";
export type TaskSortDirection = "asc" | "desc";

export type FetchTasksParams = {
  projectSlug?: string;
  state?: string;
  assignee?: string[];
  search?: string;
  limit?: number;
  offset?: number;
  sort?: TaskSortKey;
  direction?: TaskSortDirection;
  includeChildren?: boolean;
};

function buildQuery(params: FetchTasksParams): string {
  const query = new URLSearchParams();
  if (params.projectSlug && params.projectSlug !== "all") {
    query.set("project", params.projectSlug);
  }
  if (params.state && params.state !== "all") {
    query.append("state", params.state);
  }
  if (params.assignee?.length) {
    for (const assigneeID of params.assignee) {
      if (assigneeID) {
        query.append("assignee", assigneeID);
      }
    }
  }
  if (params.search) {
    query.set("q", params.search);
  }
  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }
  if (params.sort) {
    query.set("sort", params.sort);
  }
  if (params.direction) {
    query.set("direction", params.direction);
  }
  if (params.includeChildren) {
    query.set("includeChildren", "true");
  }
  return query.toString();
}

async function parseJSON<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) {
    return {} as T;
  }
  return JSON.parse(text) as T;
}

export async function fetchTasks(
  params: FetchTasksParams = {},
  signal?: AbortSignal
): Promise<ApiTaskListResponse> {
  const query = buildQuery(params);
  const url = query ? apiUrl(`tasks?${query}`) : apiUrl("tasks");
  const response = await fetch(url, {
    credentials: "include",
    signal,
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load tasks");
  }
  return parseJSON<ApiTaskListResponse>(response);
}

export async function fetchTaskByNumber(
  projectSlug: string,
  number: string | number
): Promise<ApiTask> {
  const response = await fetch(
    apiUrl(`projects/${projectSlug}/tasks/${number}`),
    {
      credentials: "include",
      cache: "no-store",
    }
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to load task");
  }
  return parseJSON<ApiTask>(response);
}

export type CreateTaskPayload = {
  title: string;
  description?: string;
  projectSlug: string;
  subproject?: string | null;
  state: string;
  progress: number;
  tags?: string[];
  dueDate?: string | null;
  assignees?: string[];
  dependencies?: number[];
  parentTaskNumber?: number | null;
  source?: TaskSource | null;
};

export async function createTask(payload: CreateTaskPayload): Promise<ApiTask> {
  const response = await fetch(apiUrl("tasks"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to create task");
  }
  return parseJSON<ApiTask>(response);
}

export type UpdateTaskPayload = {
  title?: string;
  description?: string | null;
  state?: string;
  progress?: number;
  tags?: string[];
  dueDate?: string | null;
  assignees?: string[];
  dependencies?: number[];
  subproject?: string | null;
  parentTaskNumber?: number | null;
  // Accountability Dashboard scoring (manager-only on the backend).
  // Either field can be cleared by sending null. Values must be 1–5.
  qualityScore?: number | null;
  impactScore?: number | null;
};

export async function updateTask(
  projectSlug: string,
  number: number,
  payload: UpdateTaskPayload
): Promise<ApiTask> {
  const response = await fetch(
    apiUrl(`projects/${projectSlug}/tasks/${number}`),
    {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to update task");
  }
  return parseJSON<ApiTask>(response);
}

export async function deleteTask(
  projectSlug: string,
  number: number
): Promise<void> {
  const response = await fetch(
    apiUrl(`projects/${projectSlug}/tasks/${number}`),
    {
      method: "DELETE",
      credentials: "include",
    }
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to delete task");
  }
}

export async function fetchProjectMembers(
  slug: string,
  signal?: AbortSignal
): Promise<ProjectMember[]> {
  const response = await fetch(apiUrl(`projects/${slug}/members`), {
    credentials: "include",
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load project members");
  }
  return parseJSON<ProjectMember[]>(response);
}

export async function fetchTaskActivity(
  projectSlug: string,
  number: number,
  params: { limit?: number; offset?: number } = {}
): Promise<{ items: TaskActivity[]; total: number }> {
  const query = new URLSearchParams();
  if (params.limit) query.set("limit", String(params.limit));
  if (params.offset) query.set("offset", String(params.offset));

  const url = query.toString()
    ? apiUrl(`projects/${projectSlug}/tasks/${number}/activity?${query}`)
    : apiUrl(`projects/${projectSlug}/tasks/${number}/activity`);

  const response = await fetch(url, {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load activities");
  }
  return parseJSON<{ items: TaskActivity[]; total: number }>(response);
}

export async function addTaskComment(
  projectSlug: string,
  number: number,
  comment: string
): Promise<TaskActivity> {
  const response = await fetch(
    apiUrl(`projects/${projectSlug}/tasks/${number}/comments`),
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comment }),
    }
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to add comment");
  }
  return parseJSON<TaskActivity>(response);
}

export async function fetchProjects(): Promise<{
  items: ProjectOption[];
  total: number;
}> {
  const response = await fetch(apiUrl("projects"), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load projects");
  }
  return parseJSON<{ items: ProjectOption[]; total: number }>(response);
}

export type TaskReflectionVideo = {
  id: string;
  title: string;
  createdAt: string;
  projectSlug: string;
  thumbnailUrl: string;
};

export async function fetchTaskReflectionVideos(
  projectSlug: string,
  number: number
): Promise<{ items: TaskReflectionVideo[] }> {
  const response = await fetch(
    apiUrl(`projects/${projectSlug}/tasks/${number}/reflection-videos`),
    {
      credentials: "include",
      cache: "no-store",
    }
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to load reflection videos");
  }
  return parseJSON<{ items: TaskReflectionVideo[] }>(response);
}

export async function fetchProjectProgressSnapshots(
  projectSlugs?: string[]
): Promise<{ items: ProjectProgressSnapshot[] }> {
  const response = await fetch(apiUrl("projects/progress-snapshots"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectSlugs: projectSlugs || [] }),
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load project progress snapshots");
  }
  return parseJSON<{ items: ProjectProgressSnapshot[] }>(response);
}

export async function listProjectMilestones(
  projectSlug: string
): Promise<{ items: ProjectMilestoneSummary[] }> {
  const response = await fetch(apiUrl(`projects/${projectSlug}/milestones`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load milestones");
  }
  return parseJSON<{ items: ProjectMilestoneSummary[] }>(response);
}

export async function upsertProjectMilestones(
  projectSlug: string,
  items: Array<{
    name: string;
    description?: string;
    orderIndex?: number;
    requiredTaskNumbers: number[];
  }>
): Promise<{ items: ProjectMilestoneSummary[] }> {
  const response = await fetch(apiUrl(`projects/${projectSlug}/milestones`), {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to save milestones");
  }
  return parseJSON<{ items: ProjectMilestoneSummary[] }>(response);
}

export async function listProjectWorkstreams(
  projectSlug: string
): Promise<{ items: ProjectWorkstream[] }> {
  const response = await fetch(apiUrl(`projects/${projectSlug}/workstreams`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load workstreams");
  }
  return parseJSON<{ items: ProjectWorkstream[] }>(response);
}

export async function upsertProjectWorkstreams(
  projectSlug: string,
  items: Array<{
    name: string;
    orderIndex?: number;
  }>
): Promise<{ items: ProjectWorkstream[] }> {
  const response = await fetch(apiUrl(`projects/${projectSlug}/workstreams`), {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to save workstreams");
  }
  return parseJSON<{ items: ProjectWorkstream[] }>(response);
}

export async function confirmProjectVerticalState(
  projectSlug: string,
  payload: {
    vertical: string;
    state?: string;
    nextAction?: string;
    blockerNote?: string;
    ownerUserId?: string;
    clearConfirmation?: boolean;
  }
): Promise<ProjectVerticalStateCard> {
  const response = await fetch(
    apiUrl(`projects/${projectSlug}/vertical-states/confirm`),
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to save workstream state");
  }
  return parseJSON<ProjectVerticalStateCard>(response);
}

export async function listProjectVerticalStateHistory(
  projectSlug: string,
  params: { limit?: number; offset?: number; vertical?: string } = {}
): Promise<{
  items: ProjectVerticalStateHistoryEntry[];
  total: number;
  limit: number;
  offset: number;
}> {
  const query = new URLSearchParams();
  if (typeof params.limit === "number") query.set("limit", String(params.limit));
  if (typeof params.offset === "number") query.set("offset", String(params.offset));
  if (params.vertical) query.set("vertical", params.vertical);

  const url = query.toString()
    ? apiUrl(`projects/${projectSlug}/vertical-states/history?${query}`)
    : apiUrl(`projects/${projectSlug}/vertical-states/history`);

  const response = await fetch(url, {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load workstream state history");
  }
  return parseJSON<{
    items: ProjectVerticalStateHistoryEntry[];
    total: number;
    limit: number;
    offset: number;
  }>(response);
}
