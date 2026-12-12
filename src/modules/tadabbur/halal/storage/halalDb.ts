/**
 * Taffarus Tadabbur — Feature #3: Halal Scanner Versioned IndexedDB & Web Crypto SHA-256 Engine
 *
 * Stores:
 *  - `packs` & `meta`: atomic single-transaction persistence of verified R2 Halal packs
 *  - `scan_history`: offline cache of barcode & manual ingredient scans (newest first, capped at 100)
 *  - `saved_additives`: user-bookmarked E-numbers / ingredients persisted offline
 */

import {
  CachedHalalPackRecord,
  HalalPackMeta,
  HalalPackV1,
  ScannedProductRecord,
} from '../types/halal.types';

export const HALAL_DB_NAME = 'lawaih_tadabbur_halal_v1';
export const HALAL_DB_VERSION = 1;

const STORE_PACKS = 'packs';
const STORE_META = 'meta';
const STORE_SCAN_HISTORY = 'scan_history';
const STORE_SAVED_ADDITIVES = 'saved_additives';

const ACTIVE_PACK_KEY = 'active_pack';
const ACTIVE_META_KEY = 'active_meta';
const SCAN_HISTORY_KEY = 'recent_scans';
const SAVED_ADDITIVES_KEY = 'saved_additive_ids';

const MAX_SCAN_HISTORY = 100;

export interface HalalStorageAdapter {
  readActivePack(): Promise<CachedHalalPackRecord | null>;
  writeActivePackAtomic(pack: HalalPackV1, meta: HalalPackMeta): Promise<void>;
  readScanHistory(): Promise<ScannedProductRecord[]>;
  upsertScanRecord(record: ScannedProductRecord): Promise<ScannedProductRecord[]>;
  findCachedProductByBarcode(barcode: string): Promise<ScannedProductRecord | null>;
  readSavedAdditiveIds(): Promise<string[]>;
  writeSavedAdditiveIds(ids: string[]): Promise<void>;
  clear(): Promise<void>;
  close(): void;
}

/**
 * Computes lowercase hexadecimal SHA-256 digest using standard Web Crypto API.
 */
export async function computeHalalSha256Hex(input: string | Uint8Array): Promise<string> {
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
 * Constant-time SHA-256 comparison verifying raw UTF-8 pack payload bytes.
 */
export async function verifyHalalPackSha256(
  rawPayload: string | Uint8Array,
  expectedSha256: string
): Promise<boolean> {
  const normalizedExpected = (expectedSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    return false;
  }

  const actual = await computeHalalSha256Hex(rawPayload);
  if (actual.length !== normalizedExpected.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ normalizedExpected.charCodeAt(i);
  }
  return diff === 0;
}

function mergeScanHistory(
  existing: ScannedProductRecord[],
  incoming: ScannedProductRecord
): ScannedProductRecord[] {
  const filtered = existing.filter((item) => {
    if (incoming.barcode && item.barcode) {
      return item.barcode !== incoming.barcode;
    }
    return item.id !== incoming.id;
  });
  return [incoming, ...filtered].slice(0, MAX_SCAN_HISTORY);
}

/**
 * Production IndexedDB storage implementation using atomic transactions.
 */
export class IndexedDbHalalStorage implements HalalStorageAdapter {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName: string = HALAL_DB_NAME) {
    this.dbName = dbName;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    if (typeof globalThis.indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB is unavailable in this environment.'));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = globalThis.indexedDB.open(this.dbName, HALAL_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS);
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
        if (!db.objectStoreNames.contains(STORE_SCAN_HISTORY)) {
          db.createObjectStore(STORE_SCAN_HISTORY);
        }
        if (!db.objectStoreNames.contains(STORE_SAVED_ADDITIVES)) {
          db.createObjectStore(STORE_SAVED_ADDITIVES);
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
        reject(request.error ?? new Error('Failed to open Halal Scanner IndexedDB.'));
      };

      request.onblocked = () => {
        this.dbPromise = null;
        reject(new Error('Halal Scanner IndexedDB upgrade blocked by another open tab.'));
      };
    });

    return this.dbPromise;
  }

  async readActivePack(): Promise<CachedHalalPackRecord | null> {
    const db = await this.openDb();
    return new Promise<CachedHalalPackRecord | null>((resolve, reject) => {
      const tx = db.transaction([STORE_PACKS, STORE_META], 'readonly');
      const packReq = tx.objectStore(STORE_PACKS).get(ACTIVE_PACK_KEY);
      const metaReq = tx.objectStore(STORE_META).get(ACTIVE_META_KEY);

      let packValue: HalalPackV1 | undefined;
      let metaValue: HalalPackMeta | undefined;

      packReq.onsuccess = () => {
        packValue = packReq.result as HalalPackV1 | undefined;
      };
      metaReq.onsuccess = () => {
        metaValue = metaReq.result as HalalPackMeta | undefined;
      };

      tx.oncomplete = () => {
        if (!packValue || !metaValue) {
          resolve(null);
          return;
        }
        resolve({ pack: packValue, meta: metaValue });
      };
      tx.onerror = () => reject(tx.error ?? new Error('Failed to read Halal pack.'));
      tx.onabort = () => reject(tx.error ?? new Error('Halal IndexedDB read aborted.'));
    });
  }

  async writeActivePackAtomic(pack: HalalPackV1, meta: HalalPackMeta): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PACKS, STORE_META], 'readwrite');
      tx.objectStore(STORE_PACKS).put(pack, ACTIVE_PACK_KEY);
      tx.objectStore(STORE_META).put(meta, ACTIVE_META_KEY);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write Halal pack atomically.'));
      tx.onabort = () => reject(tx.error ?? new Error('Atomic Halal IndexedDB write aborted.'));
    });
  }

  async readScanHistory(): Promise<ScannedProductRecord[]> {
    const db = await this.openDb();
    return new Promise<ScannedProductRecord[]>((resolve, reject) => {
      const tx = db.transaction([STORE_SCAN_HISTORY], 'readonly');
      const req = tx.objectStore(STORE_SCAN_HISTORY).get(SCAN_HISTORY_KEY);
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as ScannedProductRecord[]) : []);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read scan history.'));
    });
  }

  async upsertScanRecord(record: ScannedProductRecord): Promise<ScannedProductRecord[]> {
    const current = await this.readScanHistory();
    const updated = mergeScanHistory(current, record);
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_SCAN_HISTORY], 'readwrite');
      tx.objectStore(STORE_SCAN_HISTORY).put(updated, SCAN_HISTORY_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to persist scan history.'));
    });
    return updated;
  }

  async findCachedProductByBarcode(barcode: string): Promise<ScannedProductRecord | null> {
    const normalized = barcode.replace(/[\s-]+/g, '').trim();
    if (!normalized) return null;
    const history = await this.readScanHistory();
    return history.find((item) => item.barcode === normalized) ?? null;
  }

  async readSavedAdditiveIds(): Promise<string[]> {
    const db = await this.openDb();
    return new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_ADDITIVES], 'readonly');
      const req = tx.objectStore(STORE_SAVED_ADDITIVES).get(SAVED_ADDITIVES_KEY);
      req.onsuccess = () => {
        const res = req.result;
        resolve(Array.isArray(res) ? res.filter((x): x is string => typeof x === 'string') : []);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read saved additives.'));
    });
  }

  async writeSavedAdditiveIds(ids: string[]): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_SAVED_ADDITIVES], 'readwrite');
      tx.objectStore(STORE_SAVED_ADDITIVES).put(ids, SAVED_ADDITIVES_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write saved additives.'));
    });
  }

  async clear(): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const stores = [
        STORE_PACKS,
        STORE_META,
        STORE_SCAN_HISTORY,
        STORE_SAVED_ADDITIVES,
      ].filter((name) => db.objectStoreNames.contains(name));
      const tx = db.transaction(stores, 'readwrite');
      for (const name of stores) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear Halal IndexedDB.'));
    });
  }

  close(): void {
    if (this.dbPromise) {
      this.dbPromise
        .then((db) => db.close())
        .catch(() => {
          // Ignore close errors
        });
      this.dbPromise = null;
    }
  }
}

/**
 * Deterministic in-memory adapter for unit tests, Node runtimes, and private browser tabs.
 */
export function createMemoryHalalStorage(
  initial?: CachedHalalPackRecord | null
): HalalStorageAdapter {
  let snapshot: CachedHalalPackRecord | null = initial ? structuredClone(initial) : null;
  let history: ScannedProductRecord[] = [];
  let savedIds: string[] = [];

  return {
    async readActivePack(): Promise<CachedHalalPackRecord | null> {
      return snapshot ? structuredClone(snapshot) : null;
    },
    async writeActivePackAtomic(pack: HalalPackV1, meta: HalalPackMeta): Promise<void> {
      snapshot = {
        pack: structuredClone(pack),
        meta: structuredClone(meta),
      };
    },
    async readScanHistory(): Promise<ScannedProductRecord[]> {
      return structuredClone(history);
    },
    async upsertScanRecord(record: ScannedProductRecord): Promise<ScannedProductRecord[]> {
      history = mergeScanHistory(history, structuredClone(record));
      return structuredClone(history);
    },
    async findCachedProductByBarcode(barcode: string): Promise<ScannedProductRecord | null> {
      const normalized = barcode.replace(/[\s-]+/g, '').trim();
      const found = history.find((item) => item.barcode === normalized);
      return found ? structuredClone(found) : null;
    },
    async readSavedAdditiveIds(): Promise<string[]> {
      return [...savedIds];
    },
    async writeSavedAdditiveIds(ids: string[]): Promise<void> {
      savedIds = [...ids];
    },
    async clear(): Promise<void> {
      snapshot = null;
      history = [];
      savedIds = [];
    },
    close(): void {
      // No-op
    },
  };
}

export function createDefaultHalalStorage(dbName: string = HALAL_DB_NAME): HalalStorageAdapter {
  if (typeof globalThis.indexedDB !== 'undefined') {
    return new IndexedDbHalalStorage(dbName);
  }
  return createMemoryHalalStorage();
}
