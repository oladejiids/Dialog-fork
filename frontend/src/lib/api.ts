import { extractErrorMessage } from "./error-handler";

const DEFAULT_API_BASE = "/api/v1/";

function ensureTrailingSlash(value: string): string {
  if (!value) {
    return DEFAULT_API_BASE;
  }
  return value.endsWith("/") ? value : `${value}/`;
}

function normalizeBase(raw?: string | null): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    return DEFAULT_API_BASE;
  }
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return ensureTrailingSlash(trimmed);
  }
  if (trimmed.startsWith("/")) {
    return ensureTrailingSlash(trimmed);
  }
  return ensureTrailingSlash(`/${trimmed}`);
}

export function getApiBase(): string {
  const env = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return normalizeBase(env);
}

export function apiUrl(path = ""): string {
  const base = getApiBase();
  if (!path) {
    return base;
  }
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  if (path.startsWith("/")) {
    return `${base.replace(/\/$/, "")}${path}`;
  }
  return `${base}${path}`;
}

export function withApiBase(paths: string[]): string[] {
  return paths.map((p) => apiUrl(p));
}

export function ensureApiBaseTrailingSlash(): string {
  return getApiBase();
}

type ItemsPayload<T> = {
  items?: T[];
};

export function coerceArrayResponse<T = unknown>(payload: unknown): T[] {
  if (Array.isArray(payload)) {
    return payload as T[];
  }
  if (payload && typeof payload === "object") {
    const cast = payload as ItemsPayload<T>;
    if (Array.isArray(cast.items)) {
      return cast.items;
    }
  }
  return [];
}

export async function apiRequest<T = unknown>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const url = apiUrl(path);

  const response = await fetch(url, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });

  if (!response.ok) {
    let errorData;
    try {
      errorData = await response.json();
    } catch {
      throw new Error(
        `Request failed: ${response.statusText || response.status}`,
      );
    }

    const message = extractErrorMessage(errorData);
    throw new Error(message);
  }

  if (response.status === 204) {
    return {} as T;
  }

  const text = await response.text();
  return text ? JSON.parse(text) : ({} as T);
}

export { DEFAULT_API_BASE };
