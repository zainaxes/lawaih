/**
 * Taffarus Tadabbur — Feature #3: Halal Scanner R2 Pack Sync Service (Offline-First / SWR)
 *
 * Guarantees:
 * 1. Offline boot from IndexedDB or GOLDEN_HALAL_SEED_PACK in <30ms with ZERO network calls.
 * 2. Background R2 manifest check with ETag (`If-None-Match`) + version/SHA-256 comparison.
 * 3. Strict Web Crypto SHA-256 verification + `validateHalalPack()` (`hanafi_halal_lock`)
 *    BEFORE any atomic IndexedDB write.
 * 4. Network failures, malformed JSON, checksum mismatches, or doctrinal validation failures
 *    NEVER corrupt or overwrite an existing valid cached pack.
 */

import { GOLDEN_HALAL_SEED_PACK } from '../data/goldenHalalSeedPack';
import {
  createDefaultHalalStorage,
  HalalStorageAdapter,
  verifyHalalPackSha256,
} from '../storage/halalDb';
import {
  CachedHalalPackRecord,
  HalalPackManifest,
  HalalPackMeta,
  HalalPackSyncResult,
  HalalPackV1,
} from '../types/halal.types';
import {
  HanafiHalalValidationError,
  validateHalalPack,
  validateHalalPackManifest,
} from '../validators/hanafiHalalLock';

export const DEFAULT_HALAL_MANIFEST_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev/tadabbur/halal/manifest.json';

export interface HalalPackSyncOptions {
  storage?: HalalStorageAdapter;
  seedPack?: HalalPackV1;
  manifestUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface HalalBootOfflineResult {
  pack: HalalPackV1;
  meta: HalalPackMeta;
  result: HalalPackSyncResult;
}

export interface HalalSyncFromR2Result {
  pack: HalalPackV1;
  meta: HalalPackMeta;
  result: HalalPackSyncResult;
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
      return `${base.replace(/\/+$/, '')}/tadabbur/halal/manifest.json`;
    }
  } catch {
    // Non-Vite runtime
  }
  return DEFAULT_HALAL_MANIFEST_URL;
}

export class HalalPackSyncService {
  private readonly storage: HalalStorageAdapter;
  private readonly seedPack: HalalPackV1;
  private readonly manifestUrl: string;
  private readonly fetchImpl?: typeof fetch;
  private readonly timeoutMs: number;

  private activeRecord: CachedHalalPackRecord | null = null;
  private inflightSync: Promise<HalalSyncFromR2Result> | null = null;

  constructor(options: HalalPackSyncOptions = {}) {
    this.storage = options.storage ?? createDefaultHalalStorage();
    this.seedPack = options.seedPack ?? GOLDEN_HALAL_SEED_PACK;
    this.manifestUrl = options.manifestUrl ?? resolveDefaultManifestUrl();
    this.fetchImpl = options.fetchImpl;
    this.timeoutMs = options.timeoutMs ?? 12_000;
  }

  getActiveRecord(): CachedHalalPackRecord | null {
    return this.activeRecord;
  }

  getStorage(): HalalStorageAdapter {
    return this.storage;
  }

  /**
   * Boots immediately from IndexedDB cache or bundled GOLDEN_HALAL_SEED_PACK.
   * Makes ZERO network calls and completes in <30ms.
   */
  async bootOffline(): Promise<HalalBootOfflineResult> {
    const start = nowMs();

    let cached: CachedHalalPackRecord | null = null;
    try {
      cached = await this.storage.readActivePack();
    } catch {
      cached = null;
    }

    if (
      cached &&
      cached.pack &&
      Array.isArray(cached.pack.additives) &&
      cached.pack.additives.length > 0 &&
      Array.isArray(cached.pack.certifiers) &&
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

    const seedMeta: HalalPackMeta = {
      packVersion: this.seedPack.version,
      sha256: 'seed_bundled_golden_halal_pack',
      source: 'golden_seed',
      storedAtIso: new Date().toISOString(),
      counts: {
        additives: this.seedPack.additives.length,
        certifiers: this.seedPack.certifiers.length,
      },
    };

    const record: CachedHalalPackRecord = {
      pack: this.seedPack,
      meta: seedMeta,
    };
    this.activeRecord = record;

    try {
      await this.storage.writeActivePackAtomic(record.pack, record.meta);
    } catch {
      // Remain functional in-memory if storage is read-only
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
   * Non-blocking background R2 manifest check & atomic cache refresh.
   * Deduplicates concurrent sync invocations.
   */
  async syncFromR2(): Promise<HalalSyncFromR2Result> {
    if (this.inflightSync) {
      return this.inflightSync;
    }
    this.inflightSync = this.executeSync().finally(() => {
      this.inflightSync = null;
    });
    return this.inflightSync;
  }

  private async fetchWithTimeout(
    url: string,
    headers: Record<string, string> = {}
  ): Promise<Response> {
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

  private async executeSync(): Promise<HalalSyncFromR2Result> {
    if (!this.activeRecord) {
      await this.bootOffline();
    }
    const current = this.activeRecord!;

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
          errorMessage: err instanceof Error ? err.message : 'Halal manifest fetch failed',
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

    let manifest: HalalPackManifest;
    try {
      const parsed = (await manifestResponse.json()) as HalalPackManifest;
      manifest = validateHalalPackManifest(parsed);
    } catch (err) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'rejected_validation',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
          errorMessage: err instanceof Error ? err.message : 'Invalid Halal manifest JSON',
        },
      };
    }

    const remoteEtag = manifestResponse.headers?.get?.('etag') ?? undefined;
    const normalizedRemoteHash = manifest.sha256.trim().toLowerCase();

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
          errorMessage: err instanceof Error ? err.message : 'Halal pack download failed',
        },
      };
    }

    // 1. Strict SHA-256 check BEFORE parsing or touching IndexedDB
    const checksumValid = await verifyHalalPackSha256(rawPackText, normalizedRemoteHash);
    if (!checksumValid) {
      return {
        pack: current.pack,
        meta: current.meta,
        result: {
          status: 'rejected_checksum',
          packVersion: current.meta.packVersion,
          sha256: current.meta.sha256,
          source: current.meta.source,
          errorMessage: `SHA-256 mismatch for remote Halal pack ${manifest.packVersion}`,
        },
      };
    }

    // 2. Strict hanafi_halal_lock doctrinal & schema validation BEFORE writing
    let validatedPack: HalalPackV1;
    try {
      const parsedPack = JSON.parse(rawPackText) as HalalPackV1;
      validatedPack = validateHalalPack(parsedPack);
    } catch (err) {
      const message =
        err instanceof HanafiHalalValidationError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Remote Halal pack failed validation';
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

    const nextMeta: HalalPackMeta = {
      packVersion: manifest.packVersion,
      sha256: normalizedRemoteHash,
      etag: remoteEtag,
      source: 'r2_synced',
      storedAtIso: new Date().toISOString(),
      counts: {
        additives: validatedPack.additives.length,
        certifiers: validatedPack.certifiers.length,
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
