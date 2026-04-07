import { apiUrl } from "@/lib/api";
import { throwApiError } from "@/lib/error-handler";
import type {
  ApiTask,
  ApiTaskListResponse,
  ProjectMember,
  ProjectOption,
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
