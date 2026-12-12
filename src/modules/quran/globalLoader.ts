/**
 * Lawaih Global 13-Language Strictly R2-Only Quran Runtime Loader
 * (`src/modules/quran/globalLoader.ts`)
 */

import { R2_QURAN_PUBLIC_BASE_URL } from './scriptTokens';
import {
  assertNotBannedRuntimeEdition,
  BANNED_EDITION_PATTERNS,
  DEFAULT_TRANSLATION_BY_LANG,
  GLOBAL_QURAN_LANGUAGES,
  type GlobalManifestEditionEntry,
  type GlobalQuranLanguageCode,
  type GlobalQuranManifest,
  type GlobalQuranPackKind,
} from './verifiedRegistryShared';

export const GLOBAL_QURAN_IDB_NAME = 'lawaih_quran_global_v1';
export const GLOBAL_QURAN_IDB_VERSION = 1;
export const STORE_MANIFESTS = 'quran_manifests';
export const STORE_PACKS = 'quran_packs';
export const MANIFEST_CACHE_KEY = 'global-manifest';

const GLOBAL_QURAN_PREFS_STORAGE_KEY = 'lawaih_quran_global_prefs_v1';

const FORBIDDEN_EXTERNAL_HOSTS = [
  'tanzil.net',
  'jsdelivr.net',
  'quran.com',
  'api.quran.com',
  'everyayah.com',
  'altafsir.com',
  'tarteel.io',
  'alquran.cloud',
] as const;

export interface GlobalQuranReaderPrefs {
  readonly primaryEditionId: string;
  readonly secondaryEditionId: string | null;
  readonly preferredTafsirId: string;
  readonly preferredAsbabId: string;
}

export const DEFAULT_GLOBAL_QURAN_PREFS: GlobalQuranReaderPrefs = Object.freeze({
  primaryEditionId: 'en.ahmedraza',
  secondaryEditionId: null,
  preferredTafsirId: 'en-al-jalalayn',
  preferredAsbabId: 'en-asbab-al-nuzul-by-al-wahidi',
});

export interface EditionDownloadProgress {
  readonly editionId: string;
  readonly kind: GlobalQuranPackKind;
  readonly downloadedSurahs: number;
  readonly totalSurahs: number;
  readonly status: 'not_downloaded' | 'downloading' | 'offline_ready' | 'cancelled' | 'error';
  readonly errorMessage?: string;
}

export interface StorageEstimateSummary {
  readonly usageBytes: number;
  readonly quotaBytes: number;
  readonly supported: boolean;
}

export interface GlobalQuranStorageAdapter {
  getManifest(key: string): Promise<GlobalQuranManifest | null>;
  putManifest(key: string, value: GlobalQuranManifest): Promise<void>;
  getPack(packKey: string): Promise<Record<string, string> | null>;
  putPack(packKey: string, value: Record<string, string>): Promise<void>;
  listPackKeysByPrefix(prefix: string): Promise<string[]>;
  deletePacksByPrefix(prefix: string): Promise<number>;
}

export function createMemoryQuranStorageAdapter(): GlobalQuranStorageAdapter {
  const manifests = new Map<string, GlobalQuranManifest>();
  const packs = new Map<string, Record<string, string>>();
  return {
    async getManifest(key) {
      return manifests.get(key) ?? null;
    },
    async putManifest(key, value) {
      manifests.set(key, value);
    },
    async getPack(packKey) {
      return packs.get(packKey) ?? null;
    },
    async putPack(packKey, value) {
      packs.set(packKey, value);
    },
    async listPackKeysByPrefix(prefix) {
      const out: string[] = [];
      for (const k of packs.keys()) {
        if (k.startsWith(prefix)) out.push(k);
      }
      return out;
    },
    async deletePacksByPrefix(prefix) {
      let removed = 0;
      for (const k of Array.from(packs.keys())) {
        if (k.startsWith(prefix)) {
          packs.delete(k);
          removed += 1;
        }
      }
      return removed;
    },
  };
}

export function createIndexedDbQuranStorageAdapter(): GlobalQuranStorageAdapter {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const fallback = createMemoryQuranStorageAdapter();

  const openDb = (): Promise<IDBDatabase | null> => {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (!dbPromise) {
      dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(GLOBAL_QURAN_IDB_NAME, GLOBAL_QURAN_IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_MANIFESTS)) {
            db.createObjectStore(STORE_MANIFESTS);
          }
          if (!db.objectStoreNames.contains(STORE_PACKS)) {
            db.createObjectStore(STORE_PACKS);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('Failed to open Quran IndexedDB'));
      });
    }
    return dbPromise.catch(() => null);
  };

  const withStore = async <T>(
    storeName: string,
    mode: IDBTransactionMode,
    runner: (store: IDBObjectStore) => Promise<T>,
    fallbackFn: () => Promise<T>
  ): Promise<T> => {
    const db = await openDb();
    if (!db) return fallbackFn();
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      return await runner(store);
    } catch {
      return fallbackFn();
    }
  };

  return {
    getManifest(key) {
      return withStore(
        STORE_MANIFESTS,
        'readonly',
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.get(key);
            req.onsuccess = () => resolve((req.result as GlobalQuranManifest) ?? null);
            req.onerror = () => reject(req.error);
          }),
        () => fallback.getManifest(key)
      );
    },
    putManifest(key, value) {
      return withStore(
        STORE_MANIFESTS,
        'readwrite',
        (store) =>
          new Promise<void>((resolve, reject) => {
            const req = store.put(value, key);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
          }),
        () => fallback.putManifest(key, value)
      );
    },
    getPack(packKey) {
      return withStore(
        STORE_PACKS,
        'readonly',
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.get(packKey);
            req.onsuccess = () => resolve((req.result as Record<string, string>) ?? null);
            req.onerror = () => reject(req.error);
          }),
        () => fallback.getPack(packKey)
      );
    },
    putPack(packKey, value) {
      return withStore(
        STORE_PACKS,
        'readwrite',
        (store) =>
          new Promise<void>((resolve, reject) => {
            const req = store.put(value, packKey);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
          }),
        () => fallback.putPack(packKey, value)
      );
    },
    listPackKeysByPrefix(prefix) {
      return withStore(
        STORE_PACKS,
        'readonly',
        (store) =>
          new Promise<string[]>((resolve, reject) => {
            const req = store.getAllKeys();
            req.onsuccess = () => {
              const all = (req.result ?? []).map((k) => String(k));
              resolve(all.filter((k) => k.startsWith(prefix)));
            };
            req.onerror = () => reject(req.error);
          }),
        () => fallback.listPackKeysByPrefix(prefix)
      );
    },
    deletePacksByPrefix(prefix) {
      return withStore(
        STORE_PACKS,
        'readwrite',
        (store) =>
          new Promise<number>((resolve, reject) => {
            const req = store.getAllKeys();
            req.onsuccess = () => {
              const keys = (req.result ?? [])
                .map((k) => String(k))
                .filter((k) => k.startsWith(prefix));
              if (keys.length === 0) {
                resolve(0);
                return;
              }
              let done = 0;
              for (const k of keys) {
                const del = store.delete(k);
                del.onsuccess = () => {
                  done += 1;
                  if (done === keys.length) resolve(done);
                };
                del.onerror = () => reject(del.error);
              }
            };
            req.onerror = () => reject(req.error);
          }),
        () => fallback.deletePacksByPrefix(prefix)
      );
    },
  };
}

export const PHASE3_URDU_TAFSIR_ENTRIES: readonly GlobalManifestEditionEntry[] = [
  {
    id: 'ur-khazain-ul-irfan',
    source: 'r2_urdu_phase3',
    lang: 'ur',
    dir: 'rtl',
    script: 'nastaleeq',
    type: 'tafsir',
    title: 'خزائن العرفان',
    scholar: 'Allama Naeem-ud-Din Muradabadi',
    school: 'Hanafi/Sunni',
    surahsAvailable: 114,
    totalAyahs: 6236,
    totalBytesGz: 0,
    surahs: {},
  },
  {
    id: 'ur-noor-ul-irfan',
    source: 'r2_urdu_phase3',
    lang: 'ur',
    dir: 'rtl',
    script: 'nastaleeq',
    type: 'tafsir',
    title: 'تفسیر نور العرفان',
    scholar: 'Mufti Ahmad Yar Khan Naeemi',
    school: 'Hanafi/Sunni',
    surahsAvailable: 114,
    totalAyahs: 6236,
    totalBytesGz: 0,
    surahs: {},
  },
] as const;

export const PHASE2_ARABIC_ASBAB_ENTRY: GlobalManifestEditionEntry = {
  id: 'ar-asbab-wahidi',
  source: 'r2_qul_phase2',
  lang: 'ar',
  dir: 'rtl',
  script: 'arabic',
  type: 'asbab',
  title: 'أسباب النزول للإمام الواحدي',
  scholar: 'Imam Abu al-Hasan al-Wahidi (QUL #1575)',
  school: "Shafi'i/Ash'ari",
  surahsAvailable: 83,
  totalAyahs: 650,
  totalBytesGz: 0,
  surahs: {},
};

export function buildStrictR2Url(r2BaseUrl: string, relativePath: string): string {
  const cleanBase = r2BaseUrl.replace(/\/+$/, '');
  const cleanRel = relativePath.replace(/^\/+/, '');
  if (cleanRel.includes('..') || cleanRel.includes('\\') || /^[a-z]+:\/\//i.test(cleanRel)) {
    throw new Error(`Blocked invalid R2 relative path: "${relativePath}".`);
  }
  const full = `${cleanBase}/${cleanRel}`;
  const lower = full.toLowerCase();
  for (const forbiddenHost of FORBIDDEN_EXTERNAL_HOSTS) {
    if (lower.includes(forbiddenHost)) {
      throw new Error(
        `STRICT R2-ONLY VIOLATION: attempted runtime fetch to forbidden third-party host "${forbiddenHost}".`
      );
    }
  }
  return full;
}

async function decodeJsonOrGzipResponse<T>(response: Response): Promise<T> {
  const buf = await response.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const isRawGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

  if (isRawGzip) {
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const text = await new Response(stream).text();
      return JSON.parse(text) as T;
    }
    throw new Error('Browser does not support DecompressionStream for raw gzip R2 pack.');
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  return JSON.parse(text) as T;
}

function normalizePackAyahMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;

  if (obj.ayahs && typeof obj.ayahs === 'object' && !Array.isArray(obj.ayahs)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj.ayahs as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        out[String(k)] = v;
      }
    }
    return out;
  }

  if (obj.entries && typeof obj.entries === 'object' && !Array.isArray(obj.entries)) {
    const out: Record<string, string> = {};
    for (const [key, val] of Object.entries(obj.entries as Record<string, unknown>)) {
      const ayahNum = key.includes(':') ? key.split(':')[1] : key;
      if (typeof val === 'string' && val.trim()) {
        out[ayahNum] = val;
      } else if (val && typeof val === 'object') {
        const entry = val as Record<string, unknown>;
        const text =
          (typeof entry.textPlain === 'string' && entry.textPlain) ||
          (typeof entry.text === 'string' && entry.text) ||
          (typeof entry.urduText === 'string' && entry.urduText) ||
          '';
        if (text.trim()) {
          out[ayahNum] = text;
        }
      }
    }
    return out;
  }

  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (/^\d+$/.test(k) && typeof v === 'string' && v.trim()) {
      flat[k] = v;
    }
  }
  return flat;
}

/**
 * Match BANNED_EDITION_PATTERNS strictly against `ed.id.toLowerCase()` so verified
 * editions such as Swahili `sw.barwani` ("Ali Muhsin Al-Barwani") are never
 * accidentally filtered out by substring matching `'muhsin'` in scholar names.
 */
function sanitizeManifest(raw: GlobalQuranManifest): GlobalQuranManifest {
  const isClean = (ed: GlobalManifestEditionEntry): boolean => {
    const idLower = String(ed.id ?? '').trim().toLowerCase();
    return Boolean(idLower) && !BANNED_EDITION_PATTERNS.some((banned) => idLower.includes(banned));
  };

  return {
    ...raw,
    languages: raw.languages?.length ? raw.languages : GLOBAL_QURAN_LANGUAGES,
    translations: (raw.translations ?? []).filter(isClean),
    tafsirs: (raw.tafsirs ?? []).filter(isClean),
    asbab: (raw.asbab ?? []).filter(isClean),
  };
}

export interface GlobalQuranLoaderOptions {
  readonly r2BaseUrl?: string;
  readonly storage?: GlobalQuranStorageAdapter;
  readonly fetchImpl?: typeof fetch;
  readonly scheduleIdle?: (cb: () => void) => void;
}

export interface GlobalQuranLoader {
  readonly r2BaseUrl: string;
  getManifest(options?: { forceRefresh?: boolean }): Promise<GlobalQuranManifest>;
  getAllTafsirOptions(manifest: GlobalQuranManifest): GlobalManifestEditionEntry[];
  getAllAsbabOptions(manifest: GlobalQuranManifest): GlobalManifestEditionEntry[];
  resolveEditionMeta(
    kind: GlobalQuranPackKind,
    id: string,
    manifest: GlobalQuranManifest
  ): GlobalManifestEditionEntry | null;
  loadTranslationSurah(editionId: string, surah: number): Promise<Record<number, string>>;
  loadTafsirSurah(slug: string, surah: number): Promise<Record<number, string>>;
  loadAsbabSurah(slug: string, surah: number): Promise<Record<number, string>>;
  getOfflinePackStatus(
    kind: GlobalQuranPackKind,
    editionId: string,
    manifest?: GlobalQuranManifest
  ): Promise<EditionDownloadProgress>;
  downloadEditionOffline(
    kind: GlobalQuranPackKind,
    editionId: string,
    options?: {
      concurrency?: number;
      signal?: AbortSignal;
      onProgress?: (progress: EditionDownloadProgress) => void;
    }
  ): Promise<EditionDownloadProgress>;
  deleteEditionOffline(kind: GlobalQuranPackKind, editionId: string): Promise<number>;
  getStorageEstimate(): Promise<StorageEstimateSummary>;
}

function defaultIdleScheduler(cb: () => void): void {
  if (typeof globalThis !== 'undefined' && typeof (globalThis as { requestIdleCallback?: (fn: () => void) => void }).requestIdleCallback === 'function') {
    (globalThis as { requestIdleCallback: (fn: () => void) => void }).requestIdleCallback(cb);
  } else {
    setTimeout(cb, 250);
  }
}

function toNumberKeyedRecord(map: Record<string, string>): Record<number, string> {
  const out: Record<number, string> = {};
  for (const [k, v] of Object.entries(map)) {
    const n = Number(k);
    if (Number.isInteger(n) && n >= 1) {
      out[n] = v;
    }
  }
  return out;
}

function assertValidSurahNumber(surah: number): number {
  const n = Math.floor(Number(surah));
  if (!Number.isInteger(n) || n < 1 || n > 114) {
    throw new Error(`Invalid Surah number: ${surah}. Must be 1..114.`);
  }
  return n;
}

export function createGlobalQuranLoader(options?: GlobalQuranLoaderOptions): GlobalQuranLoader {
  const r2BaseUrl = (options?.r2BaseUrl || R2_QURAN_PUBLIC_BASE_URL).replace(/\/+$/, '');
  const storage = options?.storage ?? createIndexedDbQuranStorageAdapter();
  const fetchFn: typeof fetch =
    options?.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const scheduleIdle = options?.scheduleIdle ?? defaultIdleScheduler;

  let memoryManifest: GlobalQuranManifest | null = null;
  let manifestInflight: Promise<GlobalQuranManifest> | null = null;
  let backgroundRevalidateStarted = false;
  const packMemoryCache = new Map<string, Record<string, string>>();
  const packInflight = new Map<string, Promise<Record<string, string>>>();

  const fetchNetworkManifest = async (): Promise<GlobalQuranManifest> => {
    const url = buildStrictR2Url(r2BaseUrl, 'quran/global-manifest.json');
    const res = await fetchFn(url, { method: 'GET', cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`Failed to fetch R2 global-manifest.json (HTTP ${res.status})`);
    }
    const raw = await decodeJsonOrGzipResponse<GlobalQuranManifest>(res);
    const cleaned = sanitizeManifest(raw);
    memoryManifest = cleaned;
    await storage.putManifest(MANIFEST_CACHE_KEY, cleaned);
    return cleaned;
  };

  const getManifest = async (opts?: { forceRefresh?: boolean }): Promise<GlobalQuranManifest> => {
    if (opts?.forceRefresh) {
      return fetchNetworkManifest();
    }
    if (memoryManifest) {
      return memoryManifest;
    }
    if (manifestInflight) {
      return manifestInflight;
    }

    manifestInflight = (async () => {
      const cached = await storage.getManifest(MANIFEST_CACHE_KEY);
      if (cached) {
        const cleaned = sanitizeManifest(cached);
        memoryManifest = cleaned;
        if (!backgroundRevalidateStarted) {
          backgroundRevalidateStarted = true;
          scheduleIdle(() => {
            void fetchNetworkManifest().catch(() => {});
          });
        }
        return cleaned;
      }
      return fetchNetworkManifest();
    })();

    try {
      return await manifestInflight;
    } finally {
      manifestInflight = null;
    }
  };

  const getAllTafsirOptions = (manifest: GlobalQuranManifest): GlobalManifestEditionEntry[] => {
    const byId = new Map<string, GlobalManifestEditionEntry>();
    for (const item of manifest.tafsirs) {
      byId.set(item.id, item);
    }
    for (const item of manifest.translations) {
      if (item.type === 'translation_tafsir' && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    for (const urItem of PHASE3_URDU_TAFSIR_ENTRIES) {
      if (!byId.has(urItem.id)) {
        byId.set(urItem.id, urItem);
      }
    }
    return Array.from(byId.values());
  };

  const getAllAsbabOptions = (manifest: GlobalQuranManifest): GlobalManifestEditionEntry[] => {
    const byId = new Map<string, GlobalManifestEditionEntry>();
    for (const item of manifest.asbab) {
      byId.set(item.id, item);
    }
    if (!byId.has(PHASE2_ARABIC_ASBAB_ENTRY.id)) {
      byId.set(PHASE2_ARABIC_ASBAB_ENTRY.id, PHASE2_ARABIC_ASBAB_ENTRY);
    }
    return Array.from(byId.values());
  };

  const resolveEditionMeta = (
    kind: GlobalQuranPackKind,
    id: string,
    manifest: GlobalQuranManifest
  ): GlobalManifestEditionEntry | null => {
    const cleanId = assertNotBannedRuntimeEdition(id);
    if (kind === 'translations') {
      return manifest.translations.find((e) => e.id === cleanId) ?? null;
    }
    if (kind === 'tafsir') {
      return getAllTafsirOptions(manifest).find((e) => e.id === cleanId) ?? null;
    }
    return getAllAsbabOptions(manifest).find((e) => e.id === cleanId) ?? null;
  };

  const buildPackStorageKey = (kind: GlobalQuranPackKind, editionId: string, surah: number) =>
    `${kind}:${editionId}:${surah}`;

  const resolveRelativeR2Path = (
    kind: GlobalQuranPackKind,
    edition: GlobalManifestEditionEntry,
    surah: number
  ): string | null => {
    const surahEntry = edition.surahs?.[String(surah)];
    if (surahEntry?.key) {
      return surahEntry.key;
    }
    if (edition.source === 'r2_urdu_phase3' || edition.source === 'r2_qul_phase2') {
      const padded = String(surah).padStart(3, '0');
      return `quran/tafsir/${edition.id}/${padded}.json.gz`;
    }
    if (kind === 'asbab') {
      if (edition.surahs && Object.keys(edition.surahs).length > 0 && !surahEntry) {
        return null;
      }
      return `quran/asbab/${edition.id}/${surah}.json.gz`;
    }
    if (kind === 'tafsir' && edition.type === 'translation_tafsir') {
      return `quran/translations/${edition.id}/${surah}.json.gz`;
    }
    return `quran/${kind}/${edition.id}/${surah}.json.gz`;
  };

  const fetchAndCacheSurahPack = async (
    kind: GlobalQuranPackKind,
    rawId: string,
    rawSurah: number,
    options?: { skipPrefetch?: boolean; signal?: AbortSignal }
  ): Promise<Record<string, string>> => {
    const editionId = assertNotBannedRuntimeEdition(rawId);
    const surah = assertValidSurahNumber(rawSurah);
    const manifest = await getManifest();
    const edition = resolveEditionMeta(kind, editionId, manifest);

    if (!edition) {
      throw new Error(
        `Blocked unverified Quran ${kind} edition "${editionId}" (not listed in R2 global-manifest.json).`
      );
    }

    const storageKey = buildPackStorageKey(kind, edition.id, surah);
    const mem = packMemoryCache.get(storageKey);
    if (mem) {
      if (!options?.skipPrefetch) scheduleNextSurahPrefetch(kind, edition.id, surah);
      return mem;
    }

    const cached = await storage.getPack(storageKey);
    if (cached) {
      packMemoryCache.set(storageKey, cached);
      if (!options?.skipPrefetch) scheduleNextSurahPrefetch(kind, edition.id, surah);
      return cached;
    }

    const relPath = resolveRelativeR2Path(kind, edition, surah);
    if (!relPath) {
      return {};
    }

    const existing = packInflight.get(storageKey);
    if (existing) {
      return existing;
    }

    const job = (async () => {
      const url = buildStrictR2Url(r2BaseUrl, relPath);
      const res = await fetchFn(url, { method: 'GET', signal: options?.signal });
      if (res.status === 404 && kind === 'asbab') {
        await storage.putPack(storageKey, {});
        packMemoryCache.set(storageKey, {});
        return {};
      }
      if (!res.ok) {
        throw new Error(`R2 pack fetch failed for ${relPath} (HTTP ${res.status})`);
      }
      const decoded = await decodeJsonOrGzipResponse<unknown>(res);
      const ayahMap = normalizePackAyahMap(decoded);
      packMemoryCache.set(storageKey, ayahMap);
      await storage.putPack(storageKey, ayahMap);
      return ayahMap;
    })();

    packInflight.set(storageKey, job);
    try {
      const result = await job;
      if (!options?.skipPrefetch) {
        scheduleNextSurahPrefetch(kind, edition.id, surah);
      }
      return result;
    } finally {
      packInflight.delete(storageKey);
    }
  };

  const scheduleNextSurahPrefetch = (
    kind: GlobalQuranPackKind,
    editionId: string,
    currentSurah: number
  ): void => {
    const nextSurah = currentSurah + 1;
    if (nextSurah > 114 || kind === 'asbab') return;
    const nextKey = buildPackStorageKey(kind, editionId, nextSurah);
    if (packMemoryCache.has(nextKey) || packInflight.has(nextKey)) return;
    scheduleIdle(() => {
      void fetchAndCacheSurahPack(kind, editionId, nextSurah, { skipPrefetch: true }).catch(
        () => {}
      );
    });
  };

  const getEditionSurahNumbers = (
    kind: GlobalQuranPackKind,
    edition: GlobalManifestEditionEntry
  ): number[] => {
    const manifestKeys = Object.keys(edition.surahs ?? {})
      .map((k) => Number(k))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 114)
      .sort((a, b) => a - b);
    if (manifestKeys.length > 0) return manifestKeys;
    if (kind === 'asbab') return [];
    return Array.from({ length: 114 }, (_, i) => i + 1);
  };

  const getOfflinePackStatus = async (
    kind: GlobalQuranPackKind,
    rawId: string,
    passedManifest?: GlobalQuranManifest
  ): Promise<EditionDownloadProgress> => {
    const editionId = assertNotBannedRuntimeEdition(rawId);
    const manifest = passedManifest ?? (await getManifest());
    const edition = resolveEditionMeta(kind, editionId, manifest);
    const totalSurahs = edition ? Math.max(1, getEditionSurahNumbers(kind, edition).length) : 114;
    const prefix = `${kind}:${editionId}:`;
    const storedKeys = await storage.listPackKeysByPrefix(prefix);
    const downloadedSurahs = Math.min(totalSurahs, storedKeys.length);
    return {
      editionId,
      kind,
      downloadedSurahs,
      totalSurahs,
      status: downloadedSurahs >= totalSurahs ? 'offline_ready' : 'not_downloaded',
    };
  };

  const downloadEditionOffline = async (
    kind: GlobalQuranPackKind,
    rawId: string,
    opts?: {
      concurrency?: number;
      signal?: AbortSignal;
      onProgress?: (progress: EditionDownloadProgress) => void;
    }
  ): Promise<EditionDownloadProgress> => {
    const editionId = assertNotBannedRuntimeEdition(rawId);
    const manifest = await getManifest();
    const edition = resolveEditionMeta(kind, editionId, manifest);
    if (!edition) {
      throw new Error(`Blocked unverified offline download request for "${editionId}".`);
    }

    const targetSurahs = getEditionSurahNumbers(kind, edition);
    const totalSurahs = targetSurahs.length;
    const prefix = `${kind}:${edition.id}:`;
    const alreadyCached = new Set(await storage.listPackKeysByPrefix(prefix));

    let downloadedSurahs = 0;
    const remaining: number[] = [];
    for (const s of targetSurahs) {
      if (alreadyCached.has(buildPackStorageKey(kind, edition.id, s))) {
        downloadedSurahs += 1;
      } else {
        remaining.push(s);
      }
    }

    const emit = (status: EditionDownloadProgress['status'], errorMessage?: string) => {
      opts?.onProgress?.({
        editionId: edition.id,
        kind,
        downloadedSurahs,
        totalSurahs,
        status,
        errorMessage,
      });
    };

    if (remaining.length === 0) {
      const done: EditionDownloadProgress = {
        editionId: edition.id,
        kind,
        downloadedSurahs,
        totalSurahs,
        status: 'offline_ready',
      };
      opts?.onProgress?.(done);
      return done;
    }

    emit('downloading');

    const concurrency = Math.max(1, Math.min(4, opts?.concurrency ?? 4));
    let cursor = 0;
    const errors: Error[] = [];

    const worker = async () => {
      while (cursor < remaining.length) {
        if (opts?.signal?.aborted || errors.length > 0) return;
        const surah = remaining[cursor++];
        try {
          await fetchAndCacheSurahPack(kind, edition.id, surah, {
            skipPrefetch: true,
            signal: opts?.signal,
          });
          downloadedSurahs += 1;
          emit('downloading');
        } catch (err) {
          if (opts?.signal?.aborted) return;
          errors.push(err instanceof Error ? err : new Error(String(err)));
          return;
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, remaining.length) }, () => worker())
    );

    if (opts?.signal?.aborted) {
      const cancelled: EditionDownloadProgress = {
        editionId: edition.id,
        kind,
        downloadedSurahs,
        totalSurahs,
        status: 'cancelled',
      };
      opts?.onProgress?.(cancelled);
      return cancelled;
    }

    if (errors.length > 0) {
      const failed: EditionDownloadProgress = {
        editionId: edition.id,
        kind,
        downloadedSurahs,
        totalSurahs,
        status: 'error',
        errorMessage: errors[0].message,
      };
      opts?.onProgress?.(failed);
      return failed;
    }

    const complete: EditionDownloadProgress = {
      editionId: edition.id,
      kind,
      downloadedSurahs,
      totalSurahs,
      status: 'offline_ready',
    };
    opts?.onProgress?.(complete);
    return complete;
  };

  const deleteEditionOffline = async (
    kind: GlobalQuranPackKind,
    rawId: string
  ): Promise<number> => {
    const editionId = assertNotBannedRuntimeEdition(rawId);
    const prefix = `${kind}:${editionId}:`;
    for (const k of Array.from(packMemoryCache.keys())) {
      if (k.startsWith(prefix)) packMemoryCache.delete(k);
    }
    return storage.deletePacksByPrefix(prefix);
  };

  const getStorageEstimate = async (): Promise<StorageEstimateSummary> => {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.estimate === 'function'
    ) {
      try {
        const est = await navigator.storage.estimate();
        return {
          usageBytes: Number(est.usage ?? 0),
          quotaBytes: Number(est.quota ?? 0),
          supported: true,
        };
      } catch {
        return { usageBytes: 0, quotaBytes: 0, supported: false };
      }
    }
    return { usageBytes: 0, quotaBytes: 0, supported: false };
  };

  return {
    r2BaseUrl,
    getManifest,
    getAllTafsirOptions,
    getAllAsbabOptions,
    resolveEditionMeta,
    async loadTranslationSurah(editionId: string, surah: number) {
      const map = await fetchAndCacheSurahPack('translations', editionId, surah);
      return toNumberKeyedRecord(map);
    },
    async loadTafsirSurah(slug: string, surah: number) {
      const map = await fetchAndCacheSurahPack('tafsir', slug, surah);
      return toNumberKeyedRecord(map);
    },
    async loadAsbabSurah(slug: string, surah: number) {
      const map = await fetchAndCacheSurahPack('asbab', slug, surah);
      return toNumberKeyedRecord(map);
    },
    getOfflinePackStatus,
    downloadEditionOffline,
    deleteEditionOffline,
    getStorageEstimate,
  };
}

export const globalQuranLoader: GlobalQuranLoader = createGlobalQuranLoader();

export function readGlobalQuranReaderPrefs(): GlobalQuranReaderPrefs {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_GLOBAL_QURAN_PREFS;
  }
  try {
    const raw = window.localStorage.getItem(GLOBAL_QURAN_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_GLOBAL_QURAN_PREFS;
    const parsed = JSON.parse(raw) as Partial<GlobalQuranReaderPrefs>;
    const primary = parsed.primaryEditionId
      ? assertNotBannedRuntimeEdition(parsed.primaryEditionId)
      : DEFAULT_GLOBAL_QURAN_PREFS.primaryEditionId;
    const secondary = parsed.secondaryEditionId
      ? assertNotBannedRuntimeEdition(parsed.secondaryEditionId)
      : null;
    const tafsir = parsed.preferredTafsirId
      ? assertNotBannedRuntimeEdition(parsed.preferredTafsirId)
      : DEFAULT_GLOBAL_QURAN_PREFS.preferredTafsirId;
    const asbab = parsed.preferredAsbabId
      ? assertNotBannedRuntimeEdition(parsed.preferredAsbabId)
      : DEFAULT_GLOBAL_QURAN_PREFS.preferredAsbabId;
    return {
      primaryEditionId: primary,
      secondaryEditionId: secondary === primary ? null : secondary,
      preferredTafsirId: tafsir,
      preferredAsbabId: asbab,
    };
  } catch {
    return DEFAULT_GLOBAL_QURAN_PREFS;
  }
}

export function writeGlobalQuranReaderPrefs(prefs: GlobalQuranReaderPrefs): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    assertNotBannedRuntimeEdition(prefs.primaryEditionId);
    if (prefs.secondaryEditionId) assertNotBannedRuntimeEdition(prefs.secondaryEditionId);
    assertNotBannedRuntimeEdition(prefs.preferredTafsirId);
    assertNotBannedRuntimeEdition(prefs.preferredAsbabId);
    window.localStorage.setItem(GLOBAL_QURAN_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export function getDefaultTranslationForLanguage(lang: GlobalQuranLanguageCode): string {
  return DEFAULT_TRANSLATION_BY_LANG[lang] ?? 'en.ahmedraza';
}
