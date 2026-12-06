import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

/**
 * Incrementing this version purges stale audio catalog, category, Quran, and
 * lyrics snapshots on boot WITHOUT touching user auth sessions, likes,
 * playlists, followed scholars, onboarding, book progress, or offline downloads.
 */
export const LAWAIH_CACHE_VERSION = 2;

const VERSION_STORAGE_KEY = 'lawaih_cache_schema_version';

const STALE_KEY_PREFIXES = [
  'lawaih_remote_catalog_',
  'lawaih_surah_kanz_',
  'lawaih_lyrics_cache_',
  'lawaih_category_snapshot_',
];

const STALE_IDB_NAMES = [
  'lawaih_lyrics_cache_v1',
  'lawaih_lyrics_cache_v2',
  'lawaih_lyrics_cache_v3',
  'lawaih_catalog_cache_v1',
];

function isStaleCacheKey(key: string): boolean {
  return STALE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function deleteIndexedDbSafe(dbName: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve();
      return;
    }
    try {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

let bootCheckPromise: Promise<boolean> | null = null;

/**
 * Runs once per app boot. Returns true if a cache purge was performed.
 */
export function ensureCacheVersionFresh(): Promise<boolean> {
  if (bootCheckPromise) return bootCheckPromise;

  bootCheckPromise = (async () => {
    try {
      let storedRaw: string | null = null;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        storedRaw = window.localStorage.getItem(VERSION_STORAGE_KEY);
      } else {
        storedRaw = await AsyncStorage.getItem(VERSION_STORAGE_KEY);
      }

      const storedVersion = Number(storedRaw || '0');
      if (storedVersion >= LAWAIH_CACHE_VERSION) {
        return false;
      }

      // 1. Purge stale catalog / Quran / lyrics snapshots from web localStorage
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          const keysToRemove: string[] = [];
          for (let i = 0; i < window.localStorage.length; i += 1) {
            const k = window.localStorage.key(i);
            if (k && isStaleCacheKey(k)) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => {
            try {
              window.localStorage.removeItem(k);
            } catch {
              // ignore
            }
          });
        } catch {
          // ignore
        }

        // 2. Purge stale IndexedDB lyrics / catalog databases (never touches auth or offline files)
        await Promise.all(STALE_IDB_NAMES.map((db) => deleteIndexedDbSafe(db)));
      }

      // 3. Purge stale AsyncStorage snapshot keys
      try {
        const allKeys = await AsyncStorage.getAllKeys();
        const staleAsyncKeys = allKeys.filter((k) => isStaleCacheKey(k));
        if (staleAsyncKeys.length > 0) {
          await AsyncStorage.multiRemove(staleAsyncKeys);
        }
      } catch {
        // ignore
      }

      // 4. Persist new schema version
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(VERSION_STORAGE_KEY, String(LAWAIH_CACHE_VERSION));
        } catch {
          // ignore
        }
      }
      try {
        await AsyncStorage.setItem(VERSION_STORAGE_KEY, String(LAWAIH_CACHE_VERSION));
      } catch {
        // ignore
      }

      return true;
    } catch {
      return false;
    }
  })();

  return bootCheckPromise;
}
