/**
 * Taffarus Tadabbur — Ibadah Versioned IndexedDB Cache & Web Crypto SHA-256 Engine
 *
 * Version 2 stores:
 *  - `packs` & `meta` (Phase 1): atomic single-transaction persistence of R2 packs
 *  - `saved_duas` (Phase 2): bookmarked Dua IDs persisted offline
 *  - `daily_progress` (Phase 2): date-keyed (`YYYY-MM-DD`) Tasbih counter state
 *  - `prefs` (Phase 2): reading preferences (`fontSizePx`, `showUrdu`, `showEnglish`, `showPhonetics`)
 */

import {
  CachedIbadahPackRecord,
  IbadahPackMeta,
  IbadahPackV1,
} from '../types/ibadah.types';

export const IBADAH_DB_NAME = 'lawaih_tadabbur_ibadah_v1';
export const IBADAH_DB_VERSION = 2;

const STORE_PACKS = 'packs';
const STORE_META = 'meta';
export const STORE_SAVED_DUAS = 'saved_duas';
export const STORE_DAILY_PROGRESS = 'daily_progress';
export const STORE_PREFS = 'prefs';

const ACTIVE_PACK_KEY = 'active_pack';
const ACTIVE_META_KEY = 'active_meta';
const SAVED_DUAS_KEY = 'saved_dua_ids';
const PREFS_KEY = 'reader_prefs';

export interface IbadahReaderPrefs {
  fontSizePx: number;
  showUrdu: boolean;
  showEnglish: boolean;
  showPhonetics: boolean;
}

export const DEFAULT_IBADAH_READER_PREFS: IbadahReaderPrefs = {
  fontSizePx: 28,
  showUrdu: true,
  showEnglish: true,
  showPhonetics: false,
};

/** Maps canonical duaId -> remaining count (0 means completed for today). */
export type DailyProgressMap = Record<string, number>;

export interface IbadahStorageAdapter {
  readActivePack(): Promise<CachedIbadahPackRecord | null>;
  writeActivePackAtomic(pack: IbadahPackV1, meta: IbadahPackMeta): Promise<void>;
  readSavedDuaIds?(): Promise<string[]>;
  writeSavedDuaIds?(ids: string[]): Promise<void>;
  readDailyProgress?(dateKey: string): Promise<DailyProgressMap>;
  writeDailyProgress?(dateKey: string, progress: DailyProgressMap): Promise<void>;
  readReaderPrefs?(): Promise<IbadahReaderPrefs | null>;
  writeReaderPrefs?(prefs: IbadahReaderPrefs): Promise<void>;
  clear(): Promise<void>;
  close(): void;
}

/**
 * Computes lowercase hexadecimal SHA-256 digest using standard Web Crypto API.
 * Works natively in Browser, Capacitor Android WebView, Tauri WebView, and Node 20+.
 */
export async function computeSha256Hex(input: string | Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this runtime.');
  }

  const bytes: Uint8Array =
    typeof input === 'string' ? new TextEncoder().encode(input) : input;

  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);

  const hashBuffer = await subtle.digest('SHA-256', buffer);
  const hashBytes = new Uint8Array(hashBuffer);

  let hex = '';
  for (let i = 0; i < hashBytes.length; i++) {
    hex += hashBytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Verifies raw UTF-8 pack payload bytes against an expected 64-char hex SHA-256 digest.
 */
export async function verifyPackSha256(
  rawPayload: string | Uint8Array,
  expectedSha256: string
): Promise<boolean> {
  const normalizedExpected = (expectedSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    return false;
  }

  const actual = await computeSha256Hex(rawPayload);
  if (actual.length !== normalizedExpected.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ normalizedExpected.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Production IndexedDB storage implementation using atomic multi-store transactions.
 */
export class IndexedDbIbadahStorage implements IbadahStorageAdapter {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName: string = IBADAH_DB_NAME) {
    this.dbName = dbName;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    if (typeof globalThis.indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB is unavailable in this environment.'));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = globalThis.indexedDB.open(this.dbName, IBADAH_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS);
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
        if (!db.objectStoreNames.contains(STORE_SAVED_DUAS)) {
          db.createObjectStore(STORE_SAVED_DUAS);
        }
        if (!db.objectStoreNames.contains(STORE_DAILY_PROGRESS)) {
          db.createObjectStore(STORE_DAILY_PROGRESS);
        }
        if (!db.objectStoreNames.contains(STORE_PREFS)) {
          db.createObjectStore(STORE_PREFS);
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error('Failed to open Ibadah IndexedDB database.'));
      };

      request.onblocked = () => {
        this.dbPromise = null;
        reject(new Error('Ibadah IndexedDB upgrade blocked by another open tab/context.'));
      };
    });

    return this.dbPromise;
  }

  async readActivePack(): Promise<CachedIbadahPackRecord | null> {
    const db = await this.openDb();
    return new Promise<CachedIbadahPackRecord | null>((resolve, reject) => {
      const tx = db.transaction([STORE_PACKS, STORE_META], 'readonly');
      const packReq = tx.objectStore(STORE_PACKS).get(ACTIVE_PACK_KEY);
      const metaReq = tx.objectStore(STORE_META).get(ACTIVE_META_KEY);

      let packValue: IbadahPackV1 | undefined;
      let metaValue: IbadahPackMeta | undefined;

      packReq.onsuccess = () => {
        packValue = packReq.result as IbadahPackV1 | undefined;
      };
      metaReq.onsuccess = () => {
        metaValue = metaReq.result as IbadahPackMeta | undefined;
      };

      tx.oncomplete = () => {
        if (!packValue || !metaValue) {
          resolve(null);
          return;
        }
        resolve({ pack: packValue, meta: metaValue });
      };

      tx.onerror = () => {
        reject(tx.error ?? new Error('Failed to read Ibadah pack from IndexedDB.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('Ibadah IndexedDB read transaction aborted.'));
      };
    });
  }

  async writeActivePackAtomic(pack: IbadahPackV1, meta: IbadahPackMeta): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PACKS, STORE_META], 'readwrite');
      tx.objectStore(STORE_PACKS).put(pack, ACTIVE_PACK_KEY);
      tx.objectStore(STORE_META).put(meta, ACTIVE_META_KEY);

      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        reject(tx.error ?? new Error('Failed to write Ibadah pack atomically to IndexedDB.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('Atomic Ibadah IndexedDB write transaction aborted.'));
      };
    });
  }

  async readSavedDuaIds(): Promise<string[]> {
    const db = await this.openDb();
    return new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_DUAS], 'readonly');
      const req = tx.objectStore(STORE_SAVED_DUAS).get(SAVED_DUAS_KEY);
      req.onsuccess = () => {
        const res = req.result;
        resolve(Array.isArray(res) ? res.filter((x): x is string => typeof x === 'string') : []);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read saved_duas.'));
    });
  }

  async writeSavedDuaIds(ids: string[]): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_DUAS], 'readwrite');
      tx.objectStore(STORE_SAVED_DUAS).put(ids, SAVED_DUAS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write saved_duas.'));
    });
  }

  async readDailyProgress(dateKey: string): Promise<DailyProgressMap> {
    const db = await this.openDb();
    return new Promise<DailyProgressMap>((resolve, reject) => {
      const tx = db.transaction([STORE_DAILY_PROGRESS], 'readonly');
      const req = tx.objectStore(STORE_DAILY_PROGRESS).get(dateKey);
      req.onsuccess = () => {
        const res = req.result;
        resolve(res && typeof res === 'object' ? (res as DailyProgressMap) : {});
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read daily_progress.'));
    });
  }

  async writeDailyProgress(dateKey: string, progress: DailyProgressMap): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_DAILY_PROGRESS], 'readwrite');
      tx.objectStore(STORE_DAILY_PROGRESS).put(progress, dateKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write daily_progress.'));
    });
  }

  async readReaderPrefs(): Promise<IbadahReaderPrefs | null> {
    const db = await this.openDb();
    return new Promise<IbadahReaderPrefs | null>((resolve, reject) => {
      const tx = db.transaction([STORE_PREFS], 'readonly');
      const req = tx.objectStore(STORE_PREFS).get(PREFS_KEY);
      req.onsuccess = () => {
        const res = req.result;
        resolve(res && typeof res === 'object' ? (res as IbadahReaderPrefs) : null);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read reader prefs.'));
    });
  }

  async writeReaderPrefs(prefs: IbadahReaderPrefs): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PREFS], 'readwrite');
      tx.objectStore(STORE_PREFS).put(prefs, PREFS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write reader prefs.'));
    });
  }

  async clear(): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const stores = [
        STORE_PACKS,
        STORE_META,
        STORE_SAVED_DUAS,
        STORE_DAILY_PROGRESS,
        STORE_PREFS,
      ].filter((name) => db.objectStoreNames.contains(name));
      const tx = db.transaction(stores, 'readwrite');
      for (const name of stores) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear Ibadah IndexedDB stores.'));
      tx.onabort = () => reject(tx.error ?? new Error('Clear Ibadah IndexedDB transaction aborted.'));
    });
  }

  close(): void {
    if (this.dbPromise) {
      this.dbPromise
        .then((db) => db.close())
        .catch(() => {
          // Ignore close errors if DB failed to open
        });
      this.dbPromise = null;
    }
  }
}

/**
 * Deterministic in-memory atomic adapter used for unit tests, Node runtimes,
 * and restricted browser contexts where IndexedDB is unavailable.
 */
export function createMemoryIbadahStorage(
  initial?: CachedIbadahPackRecord | null
): IbadahStorageAdapter {
  let snapshot: CachedIbadahPackRecord | null = initial ? structuredClone(initial) : null;
  let savedIds: string[] = [];
  const dailyProgressByDate = new Map<string, DailyProgressMap>();
  let readerPrefs: IbadahReaderPrefs | null = null;

  return {
    async readActivePack(): Promise<CachedIbadahPackRecord | null> {
      return snapshot ? structuredClone(snapshot) : null;
    },
    async writeActivePackAtomic(pack: IbadahPackV1, meta: IbadahPackMeta): Promise<void> {
      snapshot = {
        pack: structuredClone(pack),
        meta: structuredClone(meta),
      };
    },
    async readSavedDuaIds(): Promise<string[]> {
      return [...savedIds];
    },
    async writeSavedDuaIds(ids: string[]): Promise<void> {
      savedIds = [...ids];
    },
    async readDailyProgress(dateKey: string): Promise<DailyProgressMap> {
      return { ...(dailyProgressByDate.get(dateKey) ?? {}) };
    },
    async writeDailyProgress(dateKey: string, progress: DailyProgressMap): Promise<void> {
      dailyProgressByDate.set(dateKey, { ...progress });
    },
    async readReaderPrefs(): Promise<IbadahReaderPrefs | null> {
      return readerPrefs ? { ...readerPrefs } : null;
    },
    async writeReaderPrefs(prefs: IbadahReaderPrefs): Promise<void> {
      readerPrefs = { ...prefs };
    },
    async clear(): Promise<void> {
      snapshot = null;
      savedIds = [];
      dailyProgressByDate.clear();
      readerPrefs = null;
    },
    close(): void {
      // No-op for memory storage
    },
  };
}

/**
 * Selects native IndexedDB when available, otherwise falls back cleanly to memory storage.
 */
export function createDefaultIbadahStorage(
  dbName: string = IBADAH_DB_NAME
): IbadahStorageAdapter {
  if (typeof globalThis.indexedDB !== 'undefined') {
    return new IndexedDbIbadahStorage(dbName);
  }
  return createMemoryIbadahStorage();
}
