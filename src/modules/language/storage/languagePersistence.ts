/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Offline-First Persistence & Non-Blocking Cloud Sync
 * (`src/modules/language/storage/languagePersistence.ts`)
 *
 * Guarantees:
 *  - Zero flash of wrong language on cold Web boot via synchronous `readLanguagePrefsSync()`
 *  - Cross-platform async storage adapter (`AsyncStorage` / Tauri Store / Web `localStorage`)
 *  - Corrupted JSON or invalid language codes recover safely with ZERO thrown errors
 *  - Non-blocking background Supabase last-write-wins reconciliation by ISO `updatedAt`
 */

import {
  DEFAULT_APP_LANGUAGE,
  DEFAULT_CONTENT_LANGUAGE,
  isValidAppLanguage,
  isValidContentLanguage,
} from '../registry/languageRegistry';
import type {
  AsyncLanguageStorageAdapter,
  CloudLanguageSyncAdapter,
  CloudSyncMergeResult,
  LanguagePreferencesState,
} from '../types/language.types';

export const LAWAIH_LANG_PREFS_STORAGE_KEY = 'lawaih_lang_prefs_v1';

/** Fixed epoch fallback so default un-customized state always yields to real synced prefs. */
export const DEFAULT_PREFS_EPOCH_ISO = '1970-01-01T00:00:00.000Z';

export function createDefaultLanguagePrefs(
  updatedAt: string = DEFAULT_PREFS_EPOCH_ISO
): LanguagePreferencesState {
  return {
    appLanguage: DEFAULT_APP_LANGUAGE,
    contentLanguage: DEFAULT_CONTENT_LANGUAGE,
    hasCompletedLanguageOnboarding: false,
    updatedAt,
  };
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

/**
 * Defensively sanitizes any untrusted/persisted object into a valid `LanguagePreferencesState`.
 * Never throws, even on malformed or partially corrupted payloads.
 */
export function sanitizeLanguagePrefs(raw: unknown): LanguagePreferencesState {
  const fallback = createDefaultLanguagePrefs();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }

  const record = raw as Record<string, unknown>;
  const appLanguage = isValidAppLanguage(record.appLanguage)
    ? record.appLanguage
    : fallback.appLanguage;
  const contentLanguage = isValidContentLanguage(record.contentLanguage)
    ? record.contentLanguage
    : fallback.contentLanguage;
  const hasCompletedLanguageOnboarding =
    typeof record.hasCompletedLanguageOnboarding === 'boolean'
      ? record.hasCompletedLanguageOnboarding
      : false;
  const updatedAt = isValidIsoTimestamp(record.updatedAt)
    ? record.updatedAt
    : fallback.updatedAt;

  return {
    appLanguage,
    contentLanguage,
    hasCompletedLanguageOnboarding,
    updatedAt,
  };
}

function getSafeWebLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Restricted iframe / private browsing mode
  }
  return null;
}

/**
 * Synchronous cold-boot hydration for Web/Tauri (`lawaih_lang_prefs_v1`).
 * Recovers cleanly from malformed JSON or storage errors with zero exceptions.
 */
export function readLanguagePrefsSync(
  storageOverride?: Pick<Storage, 'getItem'> | null
): LanguagePreferencesState {
  const storage = storageOverride === undefined ? getSafeWebLocalStorage() : storageOverride;
  if (!storage) {
    return createDefaultLanguagePrefs();
  }

  try {
    const rawText = storage.getItem(LAWAIH_LANG_PREFS_STORAGE_KEY);
    if (!rawText) {
      return createDefaultLanguagePrefs();
    }
    const parsed: unknown = JSON.parse(rawText);
    return sanitizeLanguagePrefs(parsed);
  } catch {
    return createDefaultLanguagePrefs();
  }
}

/**
 * Persists preferences synchronously to `localStorage` when available, and asynchronously
 * to any cross-platform adapter (Expo `AsyncStorage` / Tauri store / custom storage).
 */
export async function writeLanguagePrefs(
  prefs: LanguagePreferencesState,
  adapter?: AsyncLanguageStorageAdapter | null,
  storageOverride?: Pick<Storage, 'setItem'> | null
): Promise<boolean> {
  const safe = sanitizeLanguagePrefs(prefs);
  const serialized = JSON.stringify(safe);
  let persisted = false;

  const webStorage = storageOverride === undefined ? getSafeWebLocalStorage() : storageOverride;
  if (webStorage) {
    try {
      webStorage.setItem(LAWAIH_LANG_PREFS_STORAGE_KEY, serialized);
      persisted = true;
    } catch {
      // Ignore quota / security errors cleanly
    }
  }

  if (adapter) {
    try {
      await adapter.setItem(LAWAIH_LANG_PREFS_STORAGE_KEY, serialized);
      persisted = true;
    } catch {
      // Ignore adapter errors cleanly
    }
  }

  return persisted;
}

/**
 * Async hydration helper for React Native / Tauri / custom async storage adapters.
 */
export async function readLanguagePrefsAsync(
  adapter?: AsyncLanguageStorageAdapter | null
): Promise<LanguagePreferencesState> {
  if (!adapter) {
    return readLanguagePrefsSync();
  }
  try {
    const rawText = await adapter.getItem(LAWAIH_LANG_PREFS_STORAGE_KEY);
    if (!rawText) {
      return readLanguagePrefsSync();
    }
    const parsed: unknown = JSON.parse(rawText);
    return sanitizeLanguagePrefs(parsed);
  } catch {
    return createDefaultLanguagePrefs();
  }
}

export interface MemoryLanguageStorage extends AsyncLanguageStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  dump(): Record<string, string>;
}

/**
 * Deterministic in-memory storage adapter for SSR, React Native fallback, and unit tests.
 */
export function createMemoryLanguageStorage(
  initialEntries?: Record<string, string>
): MemoryLanguageStorage {
  const map = new Map<string, string>(Object.entries(initialEntries ?? {}));
  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(map.entries());
    },
  };
}

function parseTimestampMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Non-blocking background cloud reconciliation (Supabase last-write-wins by ISO `updatedAt`).
 * Resolves cleanly offline or on network failure without ever throwing.
 */
export async function syncLanguagePrefsWithCloud(
  localPrefs: LanguagePreferencesState,
  cloudAdapter?: CloudLanguageSyncAdapter | null,
  localAdapter?: AsyncLanguageStorageAdapter | null,
  storageOverride?: Pick<Storage, 'setItem'> | null
): Promise<CloudSyncMergeResult> {
  const safeLocal = sanitizeLanguagePrefs(localPrefs);

  if (!cloudAdapter) {
    return {
      prefs: safeLocal,
      source: 'offline_local',
      didPushRemote: false,
      didUpdateLocal: false,
    };
  }

  let remoteRaw: Partial<LanguagePreferencesState> | null = null;
  try {
    remoteRaw = await cloudAdapter.fetchRemotePrefs();
  } catch {
    return {
      prefs: safeLocal,
      source: 'offline_local',
      didPushRemote: false,
      didUpdateLocal: false,
    };
  }

  if (remoteRaw && typeof remoteRaw === 'object') {
    const safeRemote = sanitizeLanguagePrefs(remoteRaw);
    const localMs = parseTimestampMs(safeLocal.updatedAt);
    const remoteMs = parseTimestampMs(safeRemote.updatedAt);

    if (remoteMs > localMs) {
      await writeLanguagePrefs(safeRemote, localAdapter, storageOverride);
      return {
        prefs: safeRemote,
        source: 'remote',
        didPushRemote: false,
        didUpdateLocal: true,
      };
    }

    if (localMs === remoteMs) {
      return {
        prefs: safeLocal,
        source: 'local',
        didPushRemote: false,
        didUpdateLocal: false,
      };
    }
  }

  // Local is strictly newer (or remote is absent): push local snapshot to cloud non-blockingly
  try {
    await cloudAdapter.pushRemotePrefs(safeLocal);
    return {
      prefs: safeLocal,
      source: 'local',
      didPushRemote: true,
      didUpdateLocal: false,
    };
  } catch {
    return {
      prefs: safeLocal,
      source: 'offline_local',
      didPushRemote: false,
      didUpdateLocal: false,
    };
  }
}
