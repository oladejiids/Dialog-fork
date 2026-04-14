import { apiUrl } from "@/lib/api";
import { throwApiError } from "@/lib/error-handler";
import type {
  TeamMember,
  Meeting,
  OrgPulseStats,
  ReflectionDay,
  BroadcastMessage,
  BroadcastReply,
  BroadcastMessageType,
  TaskItem,
  LiveActivity,
} from "@/components/pages/home-view/types";

// ---------- Helpers ----------

async function json<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

function get(path: string, signal?: AbortSignal) {
  return fetch(apiUrl(path), { credentials: "include", signal });
}

function post(path: string, body: unknown) {
  return fetch(apiUrl(path), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patch(path: string, body: unknown) {
  return fetch(apiUrl(path), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ---------- Presence ----------

export async function fetchPresence(
  signal?: AbortSignal,
): Promise<TeamMember[]> {
  const r = await get("home/presence", signal);
  if (!r.ok) await throwApiError(r, "Failed to load presence");
  const members = await json<TeamMember[]>(r);
  return members.map((member) => {
    const lat = member.latitude;
    const lng = member.longitude;
    const hasUsableCoords =
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      !(Math.abs(lat ?? 0) < 0.0001 && Math.abs(lng ?? 0) < 0.0001);

    return hasUsableCoords
      ? member
      : {
          ...member,
          latitude: undefined,
          longitude: undefined,
        };
  });
}

// ---------- Pulse ----------

export async function fetchPulse(
  project?: string,
  signal?: AbortSignal,
): Promise<OrgPulseStats> {
  const q = project && project !== "all" ? `?project=${project}` : "";
  const r = await get(`home/pulse${q}`, signal);
  if (!r.ok) await throwApiError(r, "Failed to load pulse stats");
  return json<OrgPulseStats>(r);
}

// ---------- Reflections ----------

export async function fetchReflections(
  days?: number,
  signal?: AbortSignal,
): Promise<ReflectionDay[]> {
  const q = days ? `?days=${days}` : "";
  const r = await get(`home/reflections${q}`, signal);
  if (!r.ok) await throwApiError(r, "Failed to load reflections");
  return json<ReflectionDay[]>(r);
}

// ---------- Meetings ----------

export async function fetchHomeMeetings(
  signal?: AbortSignal,
): Promise<Meeting[]> {
  const r = await get("home/meetings", signal);
  if (!r.ok) await throwApiError(r, "Failed to load meetings");
  return json<Meeting[]>(r);
}

// ---------- Activities ----------

export async function fetchActivities(
  limit?: number,
  signal?: AbortSignal,
): Promise<LiveActivity[]> {
  const q = limit ? `?limit=${limit}` : "";
  const r = await get(`home/activities${q}`, signal);
  if (!r.ok) await throwApiError(r, "Failed to load activities");
  return json<LiveActivity[]>(r);
}

// ---------- Tasks (uses existing /tasks endpoint) ----------

export async function fetchMyTasks(
  signal?: AbortSignal,
): Promise<TaskItem[]> {
  const r = await get("tasks?sort=dueDate&direction=asc&limit=100", signal);
  if (!r.ok) await throwApiError(r, "Failed to load tasks");
  const data = await json<{ items: Record<string, unknown>[]; total: number }>(
    r,
  );
  return (data.items || []).map((t) => ({
    id: String(t.id),
    title: t.title as string,
    description: t.description as string | undefined,
    dueDate: t.dueDate as string | undefined,
    projectSlug: t.projectSlug as string | undefined,
    projectName: t.projectSlug as string | undefined,
    taskNumber: t.number as number | undefined,
    status: t.state as string | undefined,
    assigneeIds: ((t.assignees as { userId?: string }[]) || [])
      .map((assignee) => assignee.userId)
      .filter((value): value is string => Boolean(value)),
    assigneeId: (t.assignees as { userId?: string }[])?.[0]?.userId,
    assigneeName: (t.assignees as { userName?: string }[])?.[0]?.userName,
  }));
}

// ---------- Projects (uses existing /me/projects endpoint) ----------

export async function fetchProjectList(
  signal?: AbortSignal,
): Promise<{ slug: string; name: string }[]> {
  const r = await get("me/projects", signal);
  if (!r.ok) await throwApiError(r, "Failed to load projects");
  const data = await json<unknown>(r);
  const items = Array.isArray(data)
    ? data
    : (data as { items?: unknown[] })?.items || [];
  return items.map((p: Record<string, unknown>) => ({
    slug: p.slug as string,
    name: p.name as string,
  }));
}

// ---------- Broadcasts ----------

export async function fetchBroadcasts(
  signal?: AbortSignal,
): Promise<BroadcastMessage[]> {
  const r = await get("broadcasts", signal);
  if (!r.ok) await throwApiError(r, "Failed to load broadcasts");
  const data = await json<{ items: BroadcastMessage[]; total: number }>(r);
  return data.items || [];
}

export async function createBroadcast(
  content: string,
  type: BroadcastMessageType,
  relatedItem?: string,
  relatedItemIcon?: string,
): Promise<BroadcastMessage> {
  const r = await post("broadcasts", {
    content,
    type,
    relatedItem,
    relatedItemIcon,
  });
  if (!r.ok) await throwApiError(r, "Failed to create broadcast");
  return json<BroadcastMessage>(r);
}

export async function fetchBroadcastThread(
  id: string,
): Promise<BroadcastMessage> {
  const r = await get(`broadcasts/${id}`);
  if (!r.ok) await throwApiError(r, "Failed to load broadcast");
  return json<BroadcastMessage>(r);
}

export async function addBroadcastReply(
  broadcastId: string,
  content: string,
): Promise<BroadcastReply> {
  const r = await post(`broadcasts/${broadcastId}/replies`, { content });
  if (!r.ok) await throwApiError(r, "Failed to add reply");
  return json<BroadcastReply>(r);
}

export async function closeBroadcast(
  broadcastId: string,
  isClosed: boolean,
): Promise<void> {
  const r = await patch(`broadcasts/${broadcastId}/close`, { isClosed });
  if (!r.ok) await throwApiError(r, "Failed to update broadcast");
}
