/**
 * Taffarus Tadabbur — Quran Pillar Phase 4 (Final)
 * Versioned IndexedDB Offline Surah Cache (`lawaih_tadabbur_quran_r2_v1`)
 * (`src/modules/tadabbur/quran/storage/quranOfflineDb.ts`)
 *
 * Vault-Safety & Isolation Contract:
 *  - Dedicated IndexedDB database strictly isolated from user vaults
 *    (`saved_ayahs`, `continue_quran`, `saved_hadiths`, `saved_masail`, notes, and auth).
 *  - Object stores: `manifest`, `core_packs`, `tafsir_packs`, `audio_segments`.
 *  - `clearQuranPackCacheOnly()` ONLY clears those 4 pack stores—never touches user vaults.
 *  - Automatically falls back to a clean in-memory store in SSR or non-IndexedDB runtimes.
 */

import type {
  QuranAudioSegmentPack,
  QuranCoreSurahPack,
  QuranR2Manifest,
  QuranTafsirSurahPack,
} from '../types/r2QuranPack.types';

export const QURAN_OFFLINE_DB_NAME = 'lawaih_tadabbur_quran_r2_v1';
export const QURAN_OFFLINE_DB_VERSION = 1;

export const QURAN_OFFLINE_STORES = Object.freeze({
  MANIFEST: 'manifest',
  CORE_PACKS: 'core_packs',
  TAFSIR_PACKS: 'tafsir_packs',
  AUDIO_SEGMENTS: 'audio_segments',
} as const);

export type QuranOfflineStoreName =
  (typeof QURAN_OFFLINE_STORES)[keyof typeof QURAN_OFFLINE_STORES];

const MANIFEST_RECORD_KEY = 'master';

export function makeTafsirCacheKey(editionSlug: string, surahNumber: number): string {
  return `${editionSlug.trim().toLowerCase()}:${surahNumber}`;
}

export function makeAudioSegmentsCacheKey(qariSlug: string, surahNumber: number): string {
  return `${qariSlug.trim().toLowerCase()}:${surahNumber}`;
}

export interface QuranOfflineDb {
  readonly dbName: string;
  readonly isIndexedDbBacked: boolean;
  getManifest(): Promise<QuranR2Manifest | null>;
  putManifest(manifest: QuranR2Manifest): Promise<void>;
  getCorePack(surahNumber: number): Promise<QuranCoreSurahPack | null>;
  putCorePack(pack: QuranCoreSurahPack): Promise<void>;
  getTafsirPack(editionSlug: string, surahNumber: number): Promise<QuranTafsirSurahPack | null>;
  putTafsirPack(pack: QuranTafsirSurahPack): Promise<void>;
  getAudioSegments(qariSlug: string, surahNumber: number): Promise<QuranAudioSegmentPack | null>;
  putAudioSegments(pack: QuranAudioSegmentPack): Promise<void>;
  getCachedSurahNumbers(): Promise<number[]>;
  getCachedTafsirKeys(): Promise<string[]>;
  getCachedAudioSegmentKeys(): Promise<string[]>;
  isSurahCached(surahNumber: number): Promise<boolean>;
  /** Strictly clears ONLY Quran R2 pack stores; leaves `saved_ayahs` & `continue_quran` untouched. */
  clearQuranPackCacheOnly(): Promise<void>;
}

interface MemoryStoreBacking {
  manifest: QuranR2Manifest | null;
  core_packs: Map<number, QuranCoreSurahPack>;
  tafsir_packs: Map<string, QuranTafsirSurahPack>;
  audio_segments: Map<string, QuranAudioSegmentPack>;
}

function createMemoryBacking(): MemoryStoreBacking {
  return {
    manifest: null,
    core_packs: new Map<number, QuranCoreSurahPack>(),
    tafsir_packs: new Map<string, QuranTafsirSurahPack>(),
    audio_segments: new Map<string, QuranAudioSegmentPack>(),
  };
}

function hasBrowserIndexedDb(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof (globalThis as { indexedDB?: IDBFactory }).indexedDB !== 'undefined' &&
    (globalThis as { indexedDB?: IDBFactory }).indexedDB !== null
  );
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionCompletePromise(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () =>
      reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

export interface CreateQuranOfflineDbOptions {
  /** Force in-memory mode (useful for isolated unit tests). */
  forceMemory?: boolean;
  /** Optional custom IndexedDB database name (defaults to `lawaih_tadabbur_quran_r2_v1`). */
  dbName?: string;
}

/**
 * Creates a versioned IndexedDB-backed Quran offline store with automatic in-memory fallback.
 */
export function createQuranOfflineDb(
  options: CreateQuranOfflineDbOptions = {}
): QuranOfflineDb {
  const dbName = options.dbName ?? QURAN_OFFLINE_DB_NAME;
  const useIdb = !options.forceMemory && hasBrowserIndexedDb();
  const memory = createMemoryBacking();
  let dbPromise: Promise<IDBDatabase> | null = null;

  const openDb = (): Promise<IDBDatabase> => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const idbFactory = (globalThis as { indexedDB: IDBFactory }).indexedDB;
        const req = idbFactory.open(dbName, QURAN_OFFLINE_DB_VERSION);

        req.onupgradeneeded = () => {
          const db = req.result;
          for (const storeName of Object.values(QURAN_OFFLINE_STORES)) {
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName);
            }
          }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          dbPromise = null;
          reject(req.error ?? new Error(`Failed to open IndexedDB "${dbName}".`));
        };
      } catch (err) {
        dbPromise = null;
        reject(err);
      }
    });
    return dbPromise;
  };

  const withStoreRead = async <T>(
    storeName: QuranOfflineStoreName,
    key: IDBValidKey
  ): Promise<T | null> => {
    const db = await openDb();
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const value = await requestToPromise<T | undefined>(store.get(key));
    return value ?? null;
  };

  const withStoreWrite = async <T>(
    storeName: QuranOfflineStoreName,
    key: IDBValidKey,
    value: T
  ): Promise<void> => {
    const db = await openDb();
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value, key);
    await transactionCompletePromise(tx);
  };

  const withStoreKeys = async (
    storeName: QuranOfflineStoreName
  ): Promise<IDBValidKey[]> => {
    const db = await openDb();
    const tx = db.transaction(storeName, 'readonly');
    return requestToPromise<IDBValidKey[]>(tx.objectStore(storeName).getAllKeys());
  };

  return {
    dbName,
    isIndexedDbBacked: useIdb,

    async getManifest(): Promise<QuranR2Manifest | null> {
      if (!useIdb) return memory.manifest;
      try {
        return await withStoreRead<QuranR2Manifest>(
          QURAN_OFFLINE_STORES.MANIFEST,
          MANIFEST_RECORD_KEY
        );
      } catch {
        return memory.manifest;
      }
    },

    async putManifest(manifest: QuranR2Manifest): Promise<void> {
      memory.manifest = manifest;
      if (!useIdb) return;
      try {
        await withStoreWrite(QURAN_OFFLINE_STORES.MANIFEST, MANIFEST_RECORD_KEY, manifest);
      } catch {
        // Keep in-memory copy if quota/private-mode blocks IndexedDB write
      }
    },

    async getCorePack(surahNumber: number): Promise<QuranCoreSurahPack | null> {
      if (!useIdb) return memory.core_packs.get(surahNumber) ?? null;
      try {
        return await withStoreRead<QuranCoreSurahPack>(
          QURAN_OFFLINE_STORES.CORE_PACKS,
          surahNumber
        );
      } catch {
        return memory.core_packs.get(surahNumber) ?? null;
      }
    },

    async putCorePack(pack: QuranCoreSurahPack): Promise<void> {
      memory.core_packs.set(pack.id, pack);
      if (!useIdb) return;
      try {
        await withStoreWrite(QURAN_OFFLINE_STORES.CORE_PACKS, pack.id, pack);
      } catch {
        // Graceful fallback to memory cache
      }
    },

    async getTafsirPack(
      editionSlug: string,
      surahNumber: number
    ): Promise<QuranTafsirSurahPack | null> {
      const key = makeTafsirCacheKey(editionSlug, surahNumber);
      if (!useIdb) return memory.tafsir_packs.get(key) ?? null;
      try {
        return await withStoreRead<QuranTafsirSurahPack>(
          QURAN_OFFLINE_STORES.TAFSIR_PACKS,
          key
        );
      } catch {
        return memory.tafsir_packs.get(key) ?? null;
      }
    },

    async putTafsirPack(pack: QuranTafsirSurahPack): Promise<void> {
      const key = makeTafsirCacheKey(pack.editionSlug, pack.surahNumber);
      memory.tafsir_packs.set(key, pack);
      if (!useIdb) return;
      try {
        await withStoreWrite(QURAN_OFFLINE_STORES.TAFSIR_PACKS, key, pack);
      } catch {
        // Graceful fallback to memory cache
      }
    },

    async getAudioSegments(
      qariSlug: string,
      surahNumber: number
    ): Promise<QuranAudioSegmentPack | null> {
      const key = makeAudioSegmentsCacheKey(qariSlug, surahNumber);
      if (!useIdb) return memory.audio_segments.get(key) ?? null;
      try {
        return await withStoreRead<QuranAudioSegmentPack>(
          QURAN_OFFLINE_STORES.AUDIO_SEGMENTS,
          key
        );
      } catch {
        return memory.audio_segments.get(key) ?? null;
      }
    },

    async putAudioSegments(pack: QuranAudioSegmentPack): Promise<void> {
      const key = makeAudioSegmentsCacheKey(pack.qariSlug, pack.surahNumber);
      memory.audio_segments.set(key, pack);
      if (!useIdb) return;
      try {
        await withStoreWrite(QURAN_OFFLINE_STORES.AUDIO_SEGMENTS, key, pack);
      } catch {
        // Graceful fallback to memory cache
      }
    },

    async getCachedSurahNumbers(): Promise<number[]> {
      if (!useIdb) {
        return Array.from(memory.core_packs.keys()).sort((a, b) => a - b);
      }
      try {
        const keys = await withStoreKeys(QURAN_OFFLINE_STORES.CORE_PACKS);
        return keys
          .map((k) => Number(k))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= 114)
          .sort((a, b) => a - b);
      } catch {
        return Array.from(memory.core_packs.keys()).sort((a, b) => a - b);
      }
    },

    async getCachedTafsirKeys(): Promise<string[]> {
      if (!useIdb) {
        return Array.from(memory.tafsir_packs.keys()).sort();
      }
      try {
        const keys = await withStoreKeys(QURAN_OFFLINE_STORES.TAFSIR_PACKS);
        return keys.map(String).sort();
      } catch {
        return Array.from(memory.tafsir_packs.keys()).sort();
      }
    },

    async getCachedAudioSegmentKeys(): Promise<string[]> {
      if (!useIdb) {
        return Array.from(memory.audio_segments.keys()).sort();
      }
      try {
        const keys = await withStoreKeys(QURAN_OFFLINE_STORES.AUDIO_SEGMENTS);
        return keys.map(String).sort();
      } catch {
        return Array.from(memory.audio_segments.keys()).sort();
      }
    },

    async isSurahCached(surahNumber: number): Promise<boolean> {
      const pack = await this.getCorePack(surahNumber);
      return pack !== null;
    },

    async clearQuranPackCacheOnly(): Promise<void> {
      // Strictly clears ONLY the 4 Quran R2 pack stores; never touches localStorage or user vaults.
      memory.manifest = null;
      memory.core_packs.clear();
      memory.tafsir_packs.clear();
      memory.audio_segments.clear();

      if (!useIdb) return;
      try {
        const db = await openDb();
        const storeNames = Object.values(QURAN_OFFLINE_STORES);
        const tx = db.transaction(storeNames, 'readwrite');
        for (const name of storeNames) {
          tx.objectStore(name).clear();
        }
        await transactionCompletePromise(tx);
      } catch {
        // Never throw during cache reset recovery
      }
    },
  };
}

/** Singleton default Quran Offline DB instance (`lawaih_tadabbur_quran_r2_v1`). */
export const quranOfflineDb: QuranOfflineDb = createQuranOfflineDb();
