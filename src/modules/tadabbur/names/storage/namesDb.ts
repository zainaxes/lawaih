/**
 * Taffarus Tadabbur — Feature #4: Versioned IndexedDB Storage Wrapper (`namesDb.ts`)
 *
 * Database: `lawaih_tadabbur_names_v1` (Version 1)
 * Object Stores:
 *  - `core_pack`     : Bundled / synced offline core pack + metadata
 *  - `letter_cache`  : Cached D1 edge pages per `gender:script:letter` bucket for offline revisits
 *  - `shortlist`     : Independent Boys & Girls persisted shortlist IDs
 *
 * Includes `createMemoryNamesStorage()` for deterministic SSR and unit tests.
 */

import type {
  CachedLetterBucket,
  CachedNamesCorePack,
  NameEntry,
  NameGender,
  NamesCorePackMeta,
  NamesCorePackV1,
  NamesShortlistState,
} from '../types/names.types';

export const NAMES_DB_NAME = 'lawaih_tadabbur_names_v1';
export const NAMES_DB_VERSION = 1;

export const NAMES_STORE_CORE_PACK = 'core_pack';
export const NAMES_STORE_LETTER_CACHE = 'letter_cache';
export const NAMES_STORE_SHORTLIST = 'shortlist';

const ACTIVE_PACK_KEY = 'active_core_pack_v1';
const SHORTLIST_KEY = 'user_shortlist_v1';

export function buildLetterCacheKey(
  gender: NameGender,
  script: 'en' | 'ur',
  letter: string
): string {
  const normalizedLetter = script === 'en' ? letter.trim().toUpperCase() : letter.trim();
  return `${gender}:${script}:${normalizedLetter}`;
}

export function createEmptyShortlistState(): NamesShortlistState {
  return {
    boy: [],
    girl: [],
    updatedAtIso: new Date().toISOString(),
  };
}

export interface NamesStorageAdapter {
  readCorePack(): Promise<CachedNamesCorePack | null>;
  writeCorePack(pack: NamesCorePackV1, meta: NamesCorePackMeta): Promise<void>;
  readLetterBucket(
    gender: NameGender,
    script: 'en' | 'ur',
    letter: string
  ): Promise<CachedLetterBucket | null>;
  writeLetterBucket(bucket: CachedLetterBucket): Promise<void>;
  readAllCachedEntries(): Promise<NameEntry[]>;
  readShortlist(): Promise<NamesShortlistState>;
  writeShortlist(state: NamesShortlistState): Promise<void>;
  toggleShortlistName(
    gender: NameGender,
    nameId: string
  ): Promise<{ state: NamesShortlistState; isSaved: boolean }>;
  /** Clears ONLY `core_pack` and `letter_cache` while strictly preserving user `shortlist`. */
  clearCachePreservingShortlist(): Promise<void>;
  clearAll(): Promise<void>;
}

function toggleShortlistPure(
  current: NamesShortlistState,
  gender: NameGender,
  nameId: string
): { state: NamesShortlistState; isSaved: boolean } {
  const list = current[gender];
  const exists = list.includes(nameId);
  const nextList = exists ? list.filter((id) => id !== nameId) : [...list, nameId];
  return {
    isSaved: !exists,
    state: {
      boy: gender === 'boy' ? nextList : [...current.boy],
      girl: gender === 'girl' ? nextList : [...current.girl],
      updatedAtIso: new Date().toISOString(),
    },
  };
}

/**
 * In-memory storage adapter for SSR, fallback environments, and deterministic automated testing.
 */
export function createMemoryNamesStorage(): NamesStorageAdapter {
  let corePack: CachedNamesCorePack | null = null;
  const letterCache = new Map<string, CachedLetterBucket>();
  let shortlist: NamesShortlistState = createEmptyShortlistState();

  return {
    async readCorePack() {
      return corePack ? structuredClone(corePack) : null;
    },
    async writeCorePack(pack, meta) {
      corePack = structuredClone({ pack, meta });
    },
    async readLetterBucket(gender, script, letter) {
      const key = buildLetterCacheKey(gender, script, letter);
      const found = letterCache.get(key);
      return found ? structuredClone(found) : null;
    },
    async writeLetterBucket(bucket) {
      letterCache.set(bucket.cacheKey, structuredClone(bucket));
    },
    async readAllCachedEntries() {
      const byId = new Map<string, NameEntry>();
      if (corePack) {
        for (const entry of corePack.pack.entries) {
          byId.set(entry.id, entry);
        }
      }
      for (const bucket of letterCache.values()) {
        for (const entry of bucket.items) {
          byId.set(entry.id, entry);
        }
      }
      return Array.from(byId.values());
    },
    async readShortlist() {
      return structuredClone(shortlist);
    },
    async writeShortlist(state) {
      shortlist = structuredClone(state);
    },
    async toggleShortlistName(gender, nameId) {
      const result = toggleShortlistPure(shortlist, gender, nameId);
      shortlist = structuredClone(result.state);
      return result;
    },
    async clearCachePreservingShortlist() {
      corePack = null;
      letterCache.clear();
    },
    async clearAll() {
      corePack = null;
      letterCache.clear();
      shortlist = createEmptyShortlistState();
    },
  };
}

function openNamesIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this runtime'));
      return;
    }

    const request = indexedDB.open(NAMES_DB_NAME, NAMES_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(NAMES_STORE_CORE_PACK)) {
        db.createObjectStore(NAMES_STORE_CORE_PACK);
      }
      if (!db.objectStoreNames.contains(NAMES_STORE_LETTER_CACHE)) {
        db.createObjectStore(NAMES_STORE_LETTER_CACHE);
      }
      if (!db.objectStoreNames.contains(NAMES_STORE_SHORTLIST)) {
        db.createObjectStore(NAMES_STORE_SHORTLIST);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error(`Failed to open IndexedDB ${NAMES_DB_NAME}`));
  });
}

function runIdbTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openNamesIndexedDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = op(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction failed'));
        };
      })
  );
}

/**
 * Production IndexedDB-backed `NamesStorageAdapter` with automatic memory fallback in non-browser runtimes.
 */
export function createIndexedDbNamesStorage(): NamesStorageAdapter {
  if (typeof indexedDB === 'undefined') {
    return createMemoryNamesStorage();
  }

  return {
    async readCorePack() {
      const record = await runIdbTx<CachedNamesCorePack | undefined>(
        NAMES_STORE_CORE_PACK,
        'readonly',
        (store) => store.get(ACTIVE_PACK_KEY)
      );
      return record ?? null;
    },
    async writeCorePack(pack, meta) {
      await runIdbTx(NAMES_STORE_CORE_PACK, 'readwrite', (store) =>
        store.put({ pack, meta } satisfies CachedNamesCorePack, ACTIVE_PACK_KEY)
      );
    },
    async readLetterBucket(gender, script, letter) {
      const key = buildLetterCacheKey(gender, script, letter);
      const record = await runIdbTx<CachedLetterBucket | undefined>(
        NAMES_STORE_LETTER_CACHE,
        'readonly',
        (store) => store.get(key)
      );
      return record ?? null;
    },
    async writeLetterBucket(bucket) {
      await runIdbTx(NAMES_STORE_LETTER_CACHE, 'readwrite', (store) =>
        store.put(bucket, bucket.cacheKey)
      );
    },
    async readAllCachedEntries() {
      const [corePack, buckets] = await Promise.all([
        this.readCorePack(),
        runIdbTx<CachedLetterBucket[]>(NAMES_STORE_LETTER_CACHE, 'readonly', (store) =>
          store.getAll()
        ),
      ]);
      const byId = new Map<string, NameEntry>();
      if (corePack) {
        for (const entry of corePack.pack.entries) {
          byId.set(entry.id, entry);
        }
      }
      for (const bucket of buckets ?? []) {
        for (const entry of bucket.items) {
          byId.set(entry.id, entry);
        }
      }
      return Array.from(byId.values());
    },
    async readShortlist() {
      const record = await runIdbTx<NamesShortlistState | undefined>(
        NAMES_STORE_SHORTLIST,
        'readonly',
        (store) => store.get(SHORTLIST_KEY)
      );
      return record ?? createEmptyShortlistState();
    },
    async writeShortlist(state) {
      await runIdbTx(NAMES_STORE_SHORTLIST, 'readwrite', (store) =>
        store.put(state, SHORTLIST_KEY)
      );
    },
    async toggleShortlistName(gender, nameId) {
      const current = await this.readShortlist();
      const result = toggleShortlistPure(current, gender, nameId);
      await this.writeShortlist(result.state);
      return result;
    },
    async clearCachePreservingShortlist() {
      const db = await openNamesIndexedDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(
          [NAMES_STORE_CORE_PACK, NAMES_STORE_LETTER_CACHE],
          'readwrite'
        );
        tx.objectStore(NAMES_STORE_CORE_PACK).clear();
        tx.objectStore(NAMES_STORE_LETTER_CACHE).clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('Failed to clear names cache stores'));
        };
      });
    },
    async clearAll() {
      const db = await openNamesIndexedDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(
          [NAMES_STORE_CORE_PACK, NAMES_STORE_LETTER_CACHE, NAMES_STORE_SHORTLIST],
          'readwrite'
        );
        tx.objectStore(NAMES_STORE_CORE_PACK).clear();
        tx.objectStore(NAMES_STORE_LETTER_CACHE).clear();
        tx.objectStore(NAMES_STORE_SHORTLIST).clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('Failed to clear IndexedDB stores'));
        };
      });
    },
  };
}
