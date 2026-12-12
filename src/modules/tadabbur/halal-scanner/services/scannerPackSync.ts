/**
 * Taffarus Tadabbur — Halal Scanner Offline-First Pack Boot & R2 Sync Service
 *
 * Guarantees <30ms instant boot from IndexedDB or bundled Golden Seed Pack with ZERO
 * blocking network calls in Airplane Mode.
 */

import { GOLDEN_SCANNER_SEED_PACK } from '../data/goldenSeedPack';
import {
  createDefaultScannerStorage,
  type ScannerStorageAdapter,
  verifyScannerSha256,
} from '../storage/scannerDb';
import type {
  CachedScannerPack,
  ScannerPackV1,
} from '../types/scanner.types';

export interface ScannerPackBootResult {
  pack: ScannerPackV1;
  source: 'indexeddb' | 'golden_seed';
  version: string;
}

export async function loadScannerPackOfflineFirst(
  storage: ScannerStorageAdapter = createDefaultScannerStorage()
): Promise<ScannerPackBootResult> {
  try {
    const cached: CachedScannerPack | null = await storage.readActivePack();
    if (
      cached &&
      cached.pack &&
      cached.pack.schemaVersion === '1.0' &&
      Array.isArray(cached.pack.eCodes) &&
      cached.pack.eCodes.length > 0 &&
      Array.isArray(cached.pack.boycottBrands) &&
      cached.pack.boycottBrands.length > 0
    ) {
      return {
        pack: cached.pack,
        source: 'indexeddb',
        version: cached.meta.packVersion,
      };
    }
  } catch {
    // Fall back silently to bundled Golden Seed Pack
  }

  return {
    pack: GOLDEN_SCANNER_SEED_PACK,
    source: 'golden_seed',
    version: GOLDEN_SCANNER_SEED_PACK.version,
  };
}

export async function syncScannerPackFromR2(params: {
  manifestUrl: string;
  storage?: ScannerStorageAdapter;
  fetchImpl?: typeof fetch;
}): Promise<{ updated: boolean; version?: string; reason?: string }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { updated: false, reason: 'offline' };
  }

  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { updated: false, reason: 'no_fetch' };
  }

  const storage = params.storage ?? createDefaultScannerStorage();

  try {
    const manifestRes = await fetchImpl(params.manifestUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!manifestRes.ok) {
      return { updated: false, reason: `manifest_http_${manifestRes.status}` };
    }

    const manifest = (await manifestRes.json()) as {
      version?: string;
      packUrl?: string;
      sha256?: string;
    };

    if (!manifest.version || !manifest.packUrl || !manifest.sha256) {
      return { updated: false, reason: 'invalid_manifest' };
    }

    const existing = await storage.readActivePack();
    if (existing && existing.meta.packVersion === manifest.version) {
      return { updated: false, version: manifest.version, reason: 'up_to_date' };
    }

    const packRes = await fetchImpl(manifest.packUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!packRes.ok) {
      return { updated: false, reason: `pack_http_${packRes.status}` };
    }

    const rawText = await packRes.text();
    const validHash = await verifyScannerSha256(rawText, manifest.sha256);
    if (!validHash) {
      return { updated: false, reason: 'sha256_mismatch' };
    }

    const parsed = JSON.parse(rawText) as ScannerPackV1;
    if (
      parsed.schemaVersion !== '1.0' ||
      !Array.isArray(parsed.eCodes) ||
      !Array.isArray(parsed.boycottBrands)
    ) {
      return { updated: false, reason: 'invalid_pack_schema' };
    }

    await storage.writeActivePackAtomic(parsed, {
      packVersion: manifest.version,
      sha256: manifest.sha256,
      source: 'r2_synced',
      storedAtIso: new Date().toISOString(),
    });

    return { updated: true, version: manifest.version };
  } catch {
    return { updated: false, reason: 'network_error' };
  }
}
