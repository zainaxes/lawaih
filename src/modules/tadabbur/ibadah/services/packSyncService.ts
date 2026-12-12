/**
 * Taffarus Tadabbur — Ibadah R2 Pack Sync Service (Offline-First / Stale-While-Revalidate)
 *
 * Guarantees:
 * 1. Offline boot from IndexedDB or goldenSeedPack in < 30ms with ZERO network calls.
 * 2. Background R2 manifest check with ETag (`If-None-Match`) + version/SHA-256 comparison.
 * 3. Strict Web Crypto SHA-256 verification + `validateIbadahPack()` (sunni_grading_lock)
 *    BEFORE any atomic IndexedDB write.
 * 4. Network failures, malformed JSON, checksum mismatches, or validation failures NEVER
 *    corrupt or overwrite an existing valid cached pack.
 */

import { GOLDEN_SEED_PACK } from '../data/goldenSeedPack';
import {
  createDefaultIbadahStorage,
  IbadahStorageAdapter,
  verifyPackSha256,
} from '../storage/ibadahDb';
import {
  CachedIbadahPackRecord,
  IbadahPackManifest,
  IbadahPackMeta,
  IbadahPackV1,
  PackSyncResult,
} from '../types/ibadah.types';
import {
  SunniValidationError,
  validateIbadahPack,
  validateIbadahPackManifest,
} from '../validators/sunniGradingLock';

export const DEFAULT_IBADAH_MANIFEST_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev/tadabbur/ibadah/manifest.json';

export interface IbadahPackSyncOptions {
  storage?: IbadahStorageAdapter;
  seedPack?: IbadahPackV1;
  manifestUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface BootOfflineResult {
  pack: IbadahPackV1;
  meta: IbadahPackMeta;
  result: PackSyncResult;
}

export interface SyncFromR2Result {
  pack: IbadahPackV1;
  meta: IbadahPackMeta;
  result: PackSyncResult;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function resolveDefaultManifestUrl(): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    const base =
      metaEnv?.VITE_TADABBUR_R2_BASE_URL ||
      metaEnv?.VITE_R2_PUBLIC_BASE_URL ||
      '';
    if (base.trim()) {
      return `${base.replace(/\/+$/, '')}/tadabbur/ibadah/manifest.json`;
    }
  } catch {
    // Non-Vite runtime (e.g. Node unit tests)
  }
  return DEFAULT_IBADAH_MANIFEST_URL;
}

export class IbadahPackSyncService {
  private readonly storage: IbadahStorageAdapter;
  private readonly seedPack: IbadahPackV1;
  private readonly manifestUrl: string;
  private readonly fetchImpl?: typeof fetch;
  private readonly timeoutMs: number;

  private activeRecord: CachedIbadahPackRecord | null = null;
  private inflightSync: Promise<SyncFromR2Result> | null = null;

  constructor(options: IbadahPackSyncOptions = {}) {
    this.storage = options.storage ?? createDefaultIbadahStorage();
    this.seedPack = options.seedPack ?? GOLDEN_SEED_PACK;
    this.manifestUrl = options.manifestUrl ?? resolveDefaultManifestUrl();
    this.fetchImpl = options.fetchImpl;
    this.timeoutMs = options.timeoutMs ?? 12_000;
  }

  /** Returns the currently booted pack in memory, if bootOffline() has run. */
  getActiveRecord(): CachedIbadahPackRecord | null {
    return this.activeRecord;
  }

  /**
   * Boots immediately from IndexedDB cache or falls back to the bundled goldenSeedPack.
   * Strictly makes ZERO network calls and completes in < 30ms.
   */
  async bootOffline(): Promise<BootOfflineResult> {
    const start = nowMs();

    let cached: CachedIbadahPackRecord | null = null;
    try {
      cached = await this.storage.readActivePack();
    } catch {
      cached = null;
    }

    if (
      cached &&
      cached.pack &&
      Array.isArray(cached.pack.duas) &&
      Array.isArray(cached.pack.guides) &&
      cached.meta?.packVersion
    ) {
      this.activeRecord = cached;
      const bootDurationMs = Number((nowMs() - start).toFixed(2));
      return {
        pack: cached.pack,
        meta: cached.meta,
        result: {
          status: 'booted_from_cache',
          packVersion: cached.meta.packVersion,
          sha256: cached.meta.sha256,
          source: cached.meta.source,
          bootDurationMs,
        },
      };
    }

    const seedMeta: IbadahPackMeta = {
      packVersion: this.seedPack.version,
      sha256: 'seed_bundled_golden_pack',
      source: 'golden_seed',
      storedAtIso: new Date().toISOString(),
      counts: {
        duas: this.seedPack.duas.length,
        guides: this.seedPack.guides.length,
      },
    };

    const record: CachedIbadahPackRecord = {
      pack: this.seedPack,
      meta: seedMeta,
    };
    this.activeRecord = record;

    // Seed storage cleanly without blocking offline boot on quota/private-mode errors
    try {
      await this.storage.writeActivePackAtomic(record.pack, record.meta);
    } catch {
      // In-memory activeRecord remains valid even if storage is read-only
    }

    const bootDurationMs = Number((nowMs() - start).toFixed(2));
    return {
      pack: record.pack,
      meta: record.meta,
      result: {
        status: 'booted_from_seed',
        packVersion: seedMeta.packVersion,
        sha256: seedMeta.sha256,
        source: 'golden_seed',
        bootDurationMs,
      },
    };
  }

  /**
   * Performs non-blocking background R2 manifest check & atomic cache refresh.
   * Deduplicates concurrent sync calls.
   */
  async syncFromR2(): Promise<SyncFromR2Result> {
    if (this.inflightSync) {
      return this.inflightSync;
    }
    this.inflightSync = this.executeSync().finally(() => {
      this.inflightSync = null;
    });
    return this.inflightSync;
  }

  private async fetchWithTimeout(url: string, headers: Record<string, string> = {}): Promise<Response> {
    const fn = this.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== 'function') {
      throw new Error('Fetch API is unavailable in this runtime.');
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && this.timeoutMs > 0
        ? setTimeout(() => controller.abort(), this.timeoutMs)
        : null;

    try {
      return await fn(url, {
        method: 'GET',
        headers,
        signal: controller?.signal,
      });
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  private async executeSync(): Promise<SyncFromR2Result> {
    if (!this.activeRecord) {
      await this.bootOffline();
    }
    const current = this.activeRecord!;

    // 1. Fetch R2 manifest with ETag revalidation
    const manifestHeaders: Record<string, string> = {
      Accept: 'application/json',
    };
    if (current.meta.etag) {
      manifestHeaders['If-None-Match'] = current.meta.etag;
    }

    let manifestResponse: Response;
    try {
      manifestResponse = await this.fetchWithTimeout(this.manifestUrl, manifestHeaders);
    } catch (err) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'network_error',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
          errorMessage: err instanceof Error ? err.message : 'Manifest network fetch failed',
        },
      };
    }

    if (manifestResponse.status === 304) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'up_to_date',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
        },
      };
    }

    if (!manifestResponse.ok) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'network_error',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
          errorMessage: `Manifest HTTP ${manifestResponse.status}`,
        },
      };
    }

    let manifest: IbadahPackManifest;
    try {
      const parsedManifest = (await manifestResponse.json()) as IbadahPackManifest;
      manifest = validateIbadahPackManifest(parsedManifest);
    } catch (err) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'rejected_validation',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
          errorMessage: err instanceof Error ? err.message : 'Invalid Ibadah manifest JSON',
        },
      };
    }

    const remoteEtag = manifestResponse.headers?.get?.('etag') ?? undefined;
    const normalizedRemoteHash = manifest.sha256.trim().toLowerCase();

    // 2. Skip download if local version & SHA-256 already match manifest
    if (
      current.meta.source === 'r2_synced' &&
      current.meta.packVersion === manifest.packVersion &&
      current.meta.sha256.toLowerCase() === normalizedRemoteHash
    ) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'up_to_date',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
        },
      };
    }

    // 3. Download remote pack as raw text for exact SHA-256 verification
    let rawPackText: string;
    try {
      const packResponse = await this.fetchWithTimeout(manifest.r2PackUrl, {
        Accept: 'application/json',
      });
      if (!packResponse.ok) {
        return {
          pack: current.pack,
          meta: current.meta,
          result: {
            status: 'network_error',
            packVersion: current.meta.packVersion,
            sha256: current.meta.sha256,
            source: current.meta.source,
            errorMessage: `Pack download HTTP ${packResponse.status}`,
          },
        };
      }
      rawPackText = await packResponse.text();
    } catch (err) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'network_error',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
          errorMessage: err instanceof Error ? err.message : 'Pack download failed',
        },
      };
    }

    // 4. Verify SHA-256 digest BEFORE parsing or touching IndexedDB
    const checksumValid = await verifyPackSha256(rawPackText, normalizedRemoteHash);
    if (!checksumValid) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'rejected_checksum',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
          errorMessage: `SHA-256 mismatch for remote pack ${manifest.packVersion}`,
        },
      };
    }

    // 5. Parse & run strict sunni_grading_lock validation BEFORE writing to IndexedDB
    let validatedPack: IbadahPackV1;
    try {
      const parsedPack = JSON.parse(rawPackText) as IbadahPackV1;
      validatedPack = validateIbadahPack(parsedPack);
    } catch (err) {
      const message =
        err instanceof SunniValidationError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Remote pack failed JSON parsing or Sunni validation';
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'rejected_validation',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
          errorMessage: message,
        },
      };
    }

    // 6. Both SHA-256 and sunni_grading_lock passed 100% — commit atomically
    const nextMeta: IbadahPackMeta = {
      packVersion: manifest.packVersion,
      sha256: normalizedRemoteHash,
      etag: remoteEtag,
      source: 'r2_synced',
      storedAtIso: new Date().toISOString(),
      counts: {
        duas: validatedPack.duas.length,
        guides: validatedPack.guides.length,
      },
    };

    await this.storage.writeActivePackAtomic(validatedPack, nextMeta);
    this.activeRecord = { pack: validatedPack, meta: nextMeta };

    return {
      pack: validatedPack,
      meta: nextMeta,
      result: {
        status: 'updated',
        packVersion: nextMeta.packVersion,
        sha256: nextMeta.sha256,
        source: 'r2_synced',
      },
    };
  }
}
