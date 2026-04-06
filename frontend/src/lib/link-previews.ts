import { apiUrl } from "@/lib/api";
import type { LinkPreview } from "@/types/link-previews";

export function linkPreviewsEnabled(): boolean {
  return import.meta.env.VITE_ENABLE_LINK_PREVIEWS !== "false";
}

function normalizePreview(value: unknown): LinkPreview | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;

  const url = typeof input.url === "string" ? input.url.trim() : "";
  const normalizedUrl =
    typeof input.normalizedUrl === "string" ? input.normalizedUrl.trim() : "";
  if (!url || !normalizedUrl) return null;

  const getString = (key: string): string | undefined => {
    const raw = input[key];
    if (typeof raw !== "string") return undefined;
    const trimmed = raw.trim();
    return trimmed ? trimmed : undefined;
  };

  return {
    url,
    normalizedUrl,
    title: getString("title"),
    description: getString("description"),
    siteName: getString("siteName"),
    thumbnailUrl: getString("thumbnailUrl"),
    faviconUrl: getString("faviconUrl"),
    contentType: getString("contentType"),
    provider: getString("provider"),
    fetchedAt: getString("fetchedAt"),
    expiresAt: getString("expiresAt"),
  };
}

export function mergeLinkPreviews(
  previews: LinkPreview[],
  max = 3,
): LinkPreview[] {
  if (max <= 0) return [];
  const out: LinkPreview[] = [];
  const seen = new Set<string>();

  for (const preview of previews) {
    const key = (preview.normalizedUrl || preview.url || "").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(preview);
    if (out.length >= max) break;
  }
  return out;
}

export async function resolveLinkPreviews(
  params: { text?: string; urls?: string[]; timeoutMs?: number },
): Promise<LinkPreview[]> {
  if (!linkPreviewsEnabled()) return [];

  const { text, urls, timeoutMs = 1200 } = params;
  const hasText = typeof text === "string" && text.trim().length > 0;
  const hasURLs = Array.isArray(urls) && urls.length > 0;
  if (!hasText && !hasURLs) return [];

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(apiUrl("link-previews/resolve"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: hasText ? text : undefined,
        urls: hasURLs ? urls : undefined,
      }),
      signal: controller.signal,
    });

    if (!response.ok) return [];
    const payload = await response.json();
    const items = Array.isArray(payload?.items) ? payload.items : [];
    return mergeLinkPreviews(
      items
        .map((item: unknown) => normalizePreview(item))
        .filter((item: LinkPreview | null): item is LinkPreview => item !== null),
      3,
    );
  } catch {
    return [];
  } finally {
    window.clearTimeout(timeoutId);
  }
}

