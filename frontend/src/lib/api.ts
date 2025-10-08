const DEFAULT_API_BASE = '/api/v1/';

function ensureTrailingSlash(value: string): string {
  if (!value) {
    return DEFAULT_API_BASE;
  }
  return value.endsWith('/') ? value : `${value}/`;
}

function normalizeBase(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return DEFAULT_API_BASE;
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return ensureTrailingSlash(trimmed);
  }
  if (trimmed.startsWith('/')) {
    return ensureTrailingSlash(trimmed);
  }
  return ensureTrailingSlash(`/${trimmed}`);
}

export function getApiBase(): string {
  const env = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return normalizeBase(env);
}

export function apiUrl(path = ''): string {
  const base = getApiBase();
  if (!path) {
    return base;
  }
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  if (path.startsWith('/')) {
    return `${base.replace(/\/$/, '')}${path}`;
  }
  return `${base}${path}`;
}

export function withApiBase(paths: string[]): string[] {
  return paths.map((p) => apiUrl(p));
}

export function ensureApiBaseTrailingSlash(): string {
  return getApiBase();
}

export { DEFAULT_API_BASE };
