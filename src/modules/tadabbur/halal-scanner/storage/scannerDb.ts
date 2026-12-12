/**
 * Taffarus Tadabbur — Halal Scanner Versioned IndexedDB Cache & 50-Item Offline Scan History
 */

import type {
  CachedScannerPack,
  DualScanEvaluation,
  ScannerPackMeta,
  ScannerPackV1,
} from '../types/scanner.types';

export const SCANNER_DB_NAME = 'lawaih_tadabbur_halal_scanner_v1';
export const SCANNER_DB_VERSION = 1;
export const MAX_SCAN_HISTORY_ITEMS = 50;

const STORE_PACK = 'scanner_pack';
const STORE_META = 'scanner_meta';
const STORE_HISTORY = 'scan_history';

const ACTIVE_PACK_KEY = 'active_pack';
const ACTIVE_META_KEY = 'active_meta';
const HISTORY_LIST_KEY = 'recent_50';

export interface ScannerStorageAdapter {
  readActivePack(): Promise<CachedScannerPack | null>;
  writeActivePackAtomic(pack: ScannerPackV1, meta: ScannerPackMeta): Promise<void>;
  readScanHistory(): Promise<DualScanEvaluation[]>;
  saveScanHistory(evaluation: DualScanEvaluation): Promise<DualScanEvaluation[]>;
  findHistoryByBarcode(barcode: string): Promise<DualScanEvaluation | null>;
  clearScanHistory(): Promise<void>;
  clearAll(): Promise<void>;
  close(): void;
}

export async function computeScannerSha256Hex(input: string | Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable.');
  }
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  const digest = new Uint8Array(await subtle.digest('SHA-256', copy));
  let hex = '';
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function verifyScannerSha256(
  rawPayload: string | Uint8Array,
  expectedSha256: string
): Promise<boolean> {
  const norm = (expectedSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(norm)) return false;
  const actual = await computeScannerSha256Hex(rawPayload);
  if (actual.length !== norm.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ norm.charCodeAt(i);
  }
  return diff === 0;
}

function mergeHistoryCapped(
  existing: DualScanEvaluation[],
  incoming: DualScanEvaluation
): DualScanEvaluation[] {
  const deduped = existing.filter((item) => {
    if (incoming.barcode && item.barcode) {
      return item.barcode !== incoming.barcode;
    }
    return item.id !== incoming.id;
  });
  return [incoming, ...deduped].slice(0, MAX_SCAN_HISTORY_ITEMS);
}

export class IndexedDbScannerStorage implements ScannerStorageAdapter {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName: string = SCANNER_DB_NAME) {
    this.dbName = dbName;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof globalThis.indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = globalThis.indexedDB.open(this.dbName, SCANNER_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PACK)) db.createObjectStore(STORE_PACK);
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
        if (!db.objectStoreNames.contains(STORE_HISTORY)) db.createObjectStore(STORE_HISTORY);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error ?? new Error('Failed to open Scanner IndexedDB'));
      };
    });

    return this.dbPromise;
  }

  async readActivePack(): Promise<CachedScannerPack | null> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_PACK, STORE_META], 'readonly');
      let pack: ScannerPackV1 | undefined;
      let meta: ScannerPackMeta | undefined;

      const pReq = tx.objectStore(STORE_PACK).get(ACTIVE_PACK_KEY);
      const mReq = tx.objectStore(STORE_META).get(ACTIVE_META_KEY);

      pReq.onsuccess = () => {
        pack = pReq.result as ScannerPackV1 | undefined;
      };
      mReq.onsuccess = () => {
        meta = mReq.result as ScannerPackMeta | undefined;
      };

      tx.oncomplete = () => resolve(pack && meta ? { pack, meta } : null);
      tx.onerror = () => reject(tx.error ?? new Error('Failed reading Scanner pack'));
    });
  }

  async writeActivePackAtomic(pack: ScannerPackV1, meta: ScannerPackMeta): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_PACK, STORE_META], 'readwrite');
      tx.objectStore(STORE_PACK).put(pack, ACTIVE_PACK_KEY);
      tx.objectStore(STORE_META).put(meta, ACTIVE_META_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed writing Scanner pack'));
    });
  }

  async readScanHistory(): Promise<DualScanEvaluation[]> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_HISTORY], 'readonly');
      const req = tx.objectStore(STORE_HISTORY).get(HISTORY_LIST_KEY);
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as DualScanEvaluation[]) : []);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed reading scan history'));
    });
  }

  async saveScanHistory(evaluation: DualScanEvaluation): Promise<DualScanEvaluation[]> {
    const existing = await this.readScanHistory();
    const next = mergeHistoryCapped(existing, evaluation);
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_HISTORY], 'readwrite');
      tx.objectStore(STORE_HISTORY).put(next, HISTORY_LIST_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed saving scan history'));
    });
    return next;
  }

  async findHistoryByBarcode(barcode: string): Promise<DualScanEvaluation | null> {
    const norm = barcode.replace(/[\s-]+/g, '').trim();
    if (!norm) return null;
    const history = await this.readScanHistory();
    return history.find((entry) => entry.barcode === norm) ?? null;
  }

  async clearScanHistory(): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_HISTORY], 'readwrite');
      tx.objectStore(STORE_HISTORY).put([], HISTORY_LIST_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed clearing scan history'));
    });
  }

  async clearAll(): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_PACK, STORE_META, STORE_HISTORY], 'readwrite');
      tx.objectStore(STORE_PACK).clear();
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_HISTORY).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed clearing Scanner DB'));
    });
  }

  close(): void {
    if (this.dbPromise) {
      this.dbPromise.then((db) => db.close()).catch(() => {});
      this.dbPromise = null;
    }
  }
}

export function createMemoryScannerStorage(
  initialHistory: DualScanEvaluation[] = []
): ScannerStorageAdapter {
  let cachedPack: CachedScannerPack | null = null;
  let history: DualScanEvaluation[] = structuredClone(initialHistory).slice(
    0,
    MAX_SCAN_HISTORY_ITEMS
  );

  return {
    async readActivePack() {
      return cachedPack ? structuredClone(cachedPack) : null;
    },
    async writeActivePackAtomic(pack, meta) {
      cachedPack = { pack: structuredClone(pack), meta: structuredClone(meta) };
    },
    async readScanHistory() {
      return structuredClone(history);
    },
    async saveScanHistory(evaluation) {
      history = mergeHistoryCapped(history, structuredClone(evaluation));
      return structuredClone(history);
    },
    async findHistoryByBarcode(barcode) {
      const norm = barcode.replace(/[\s-]+/g, '').trim();
      const found = history.find((item) => item.barcode === norm);
      return found ? structuredClone(found) : null;
    },
    async clearScanHistory() {
      history = [];
    },
    async clearAll() {
      cachedPack = null;
      history = [];
    },
    close() {
      // No-op
    },
  };
}

export function createDefaultScannerStorage(
  dbName: string = SCANNER_DB_NAME
): ScannerStorageAdapter {
  if (typeof globalThis.indexedDB !== 'undefined') {
    return new IndexedDbScannerStorage(dbName);
  }
  return createMemoryScannerStorage();
}
