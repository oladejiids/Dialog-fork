import { apiUrl } from "@/lib/api";
import { throwApiError } from "@/lib/error-handler";
import type {
  DiscordLinkStatus,
  DiscordTimeConverterMe,
  DiscordTimeConverterSettings,
} from "@/types/comms";

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(apiUrl(path), { credentials: "include", cache: "no-store" });
  if (!res.ok) await throwApiError(res, `Failed: ${path}`);
  return readJson<T>(res);
}

async function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) await throwApiError(res, `Failed: ${path}`);
  return readJson<T>(res);
}

export async function getDiscordLinkStatus(): Promise<DiscordLinkStatus> {
  return get<DiscordLinkStatus>("integrations/discord/link/status");
}

export async function getDiscordIntegrationStatus(): Promise<{
  userLinked: boolean;
  teamConnected: boolean;
  completeConnection: boolean;
  blockingStep?: string;
  blockingReason?: string;
}> {
  return get("integrations/discord/status");
}

export async function getDiscordInstallUrl(): Promise<{ url: string; expiresAt?: string }> {
  return get<{ url: string; expiresAt?: string }>("integrations/discord/install/url");
}

export async function getDiscordLinkUrl(): Promise<{ url: string; expiresAt?: string }> {
  return get<{ url: string; expiresAt?: string }>("integrations/discord/link/url");
}

export async function startDiscordLink(payload?: {
  discordUserId?: string;
  discordUsername?: string;
  discordAvatarUrl?: string;
  scopes?: string[];
}) {
  return send<{ url?: string; expiresAt?: string; link?: DiscordLinkStatus["link"] }>(
    "integrations/discord/link/start",
    "POST",
    payload ?? {},
  );
}

export async function unlinkDiscordLink(): Promise<void> {
  await send("integrations/discord/link", "DELETE");
}

export async function connectDiscordServer(payload: {
  discordServerId: string;
  discordServerName?: string;
  botInstalled?: boolean;
}) {
  return send("integrations/discord/connect", "POST", payload);
}

export async function getDiscordTimeConverterSettings(): Promise<DiscordTimeConverterSettings> {
  return get<DiscordTimeConverterSettings>("integrations/discord/time-converter/settings");
}

export async function patchDiscordTimeConverterSettings(payload: {
  enabled?: boolean;
  defaultTimezone?: string;
  maxMatches?: number;
}): Promise<DiscordTimeConverterSettings> {
  return send<DiscordTimeConverterSettings>("integrations/discord/time-converter/settings", "PATCH", payload);
}

export async function getDiscordTimeConverterMe(): Promise<DiscordTimeConverterMe> {
  return get<DiscordTimeConverterMe>("integrations/discord/time-converter/me");
}

export async function patchDiscordTimeConverterMe(payload: { timezone: string }): Promise<DiscordTimeConverterMe> {
  return send<DiscordTimeConverterMe>("integrations/discord/time-converter/me", "PATCH", payload);
}

export async function deleteDiscordTimeConverterMe(): Promise<void> {
  await send("integrations/discord/time-converter/me", "DELETE");
}
