const STORAGE_KEY_PREFIX = 'screen_recording_audio_prefs_';
const DEFAULT_EXPIRATION_DAYS = 30;

export interface AudioPreferences {
  microphoneEnabled: boolean;
  systemAudioEnabled: boolean;
  savedAt: number;
  expiresAt: number;
}

function getStorageKey(userId: string): string {
  return `${STORAGE_KEY_PREFIX}${userId}`;
}

function isExpired(prefs: AudioPreferences): boolean {
  return Date.now() > prefs.expiresAt;
}

export function loadAudioPreferences(userId: string | null | undefined): AudioPreferences | null {
  if (typeof window === 'undefined' || !userId) {
    return null;
  }

  try {
    const key = getStorageKey(userId);
    const stored = localStorage.getItem(key);
    
    if (!stored) {
      return null;
    }

    const prefs = JSON.parse(stored) as AudioPreferences;
    
    if (
      typeof prefs.microphoneEnabled !== 'boolean' ||
      typeof prefs.systemAudioEnabled !== 'boolean' ||
      typeof prefs.expiresAt !== 'number'
    ) {
      localStorage.removeItem(key);
      return null;
    }

    if (isExpired(prefs)) {
      localStorage.removeItem(key);
      return null;
    }

    return prefs;
  } catch (error) {
    console.warn('[AudioPreferences] Failed to load preferences:', error);
    return null;
  }
}

export function saveAudioPreferences(
  userId: string | null | undefined,
  microphoneEnabled: boolean,
  systemAudioEnabled: boolean,
  expirationDays: number = DEFAULT_EXPIRATION_DAYS
): void {
  if (typeof window === 'undefined' || !userId) {
    return;
  }

  try {
    const now = Date.now();
    const expiresAt = now + expirationDays * 24 * 60 * 60 * 1000;

    const prefs: AudioPreferences = {
      microphoneEnabled,
      systemAudioEnabled,
      savedAt: now,
      expiresAt,
    };

    const key = getStorageKey(userId);
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch (error) {
    console.warn('[AudioPreferences] Failed to save preferences:', error);
  }
}

export function clearAudioPreferences(userId: string | null | undefined): void {
  if (typeof window === 'undefined' || !userId) {
    return;
  }

  try {
    const key = getStorageKey(userId);
    localStorage.removeItem(key);
  } catch (error) {
    console.warn('[AudioPreferences] Failed to clear preferences:', error);
  }
}

export function clearAllAudioPreferences(): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STORAGE_KEY_PREFIX)) {
        keys.push(key);
      }
    }
    keys.forEach(key => localStorage.removeItem(key));
  } catch (error) {
    console.warn('[AudioPreferences] Failed to clear all preferences:', error);
  }
}

