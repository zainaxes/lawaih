/**
 * Lawaih Tadabbur — Deterministic R2 Ibadah Pack Compiler & Sanitizer CLI
 *
 * Production Cloudflare R2 Deploy Commands:
 *   wrangler r2 object put lawaih-cdn/ibadah/ibadah_pack_v1.json --file=dist/ibadah/ibadah_pack_v1.json --content-type="application/json; charset=utf-8" --cache-control="public, max-age=31536000, immutable"
 *   wrangler r2 object put lawaih-cdn/ibadah/ibadah_manifest.json --file=dist/ibadah/ibadah_manifest.json --content-type="application/json; charset=utf-8" --cache-control="public, max-age=300"
 *
 * Pipeline:
 *  1. Reads modular JSON shards from `src/modules/tadabbur/ibadah/data/shards/duas/*.json`
 *     and `src/modules/tadabbur/ibadah/data/shards/guides/*.json` (merging cleanly with
 *     `GOLDEN_SEED_PACK` when `includeGoldenSeed !== false`).
 *  2. Enforces `sunni_grading_lock` (`validateDuaItem`, `validateGuideRecord`, `validateIbadahPack`)
 *     AND 114-Surah `validateQuranPointerBounds` on every `quranPointers` entry.
 *     Hard-fails immediately on any Albani/Salafi/Shafi'i-only marker, duplicate Quranic text,
 *     missing translation, out-of-bounds Ayah, or duplicate canonical `id`.
 *  3. Emits:
 *       - `dist/ibadah/ibadah_pack_v1.json`    (minified, sorted deterministically by orderIndex)
 *       - `dist/ibadah/ibadah_pack_v1.json.gz` (gzipped, asserted <= 1.8 MB)
 *       - `dist/ibadah/ibadah_manifest.json`   (exact Node crypto SHA-256 hex digest of raw JSON)
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { GOLDEN_SEED_PACK } from '../../src/modules/tadabbur/ibadah/data/goldenSeedPack';
import type {
  DuaItem,
  GuideRecord,
  IbadahPackManifest,
  IbadahPackV1,
} from '../../src/modules/tadabbur/ibadah/types/ibadah.types';
import {
  SunniValidationError,
  validateDuaItem,
  validateGuideRecord,
  validateIbadahPack,
} from '../../src/modules/tadabbur/ibadah/validators/sunniGradingLock';
import { validateQuranPointerBounds } from './quranBounds';

export const MAX_PACK_GZIP_BYTES = Math.floor(1.8 * 1024 * 1024); // 1.8 MB budget
export const DEFAULT_R2_PACK_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev/tadabbur/ibadah/ibadah_pack_v1.json';
export const DEFAULT_PACK_VERSION = '1.0.0';

export interface CompileIbadahPackOptions {
  duasDir?: string;
  guidesDir?: string;
  outDir?: string;
  packVersion?: string;
  r2PackUrl?: string;
  generatedAtIso?: string;
  includeGoldenSeed?: boolean;
  maxGzipBytes?: number;
}

export interface CompileIbadahPackResult {
  pack: IbadahPackV1;
  manifest: IbadahPackManifest;
  packPath: string;
  gzipPath: string;
  manifestPath: string;
  rawBytes: number;
  gzipBytes: number;
}

function readJsonShards<T>(dirPath: string, keyName: 'duas' | 'guides'): T[] {
  if (!dirPath || !existsSync(dirPath)) {
    return [];
  }

  const files = readdirSync(dirPath)
    .filter((name) => name.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b));

  const items: T[] = [];
  for (const file of files) {
    const fullPath = join(dirPath, file);
    const raw = readFileSync(fullPath, 'utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Invalid JSON in shard ${fullPath}: ${(err as Error).message}`);
    }

    if (Array.isArray(parsed)) {
      items.push(...(parsed as T[]));
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as Record<string, unknown>)[keyName])
    ) {
      items.push(...((parsed as Record<string, unknown>)[keyName] as T[]));
    } else {
      throw new Error(
        `Shard ${fullPath} must export either a JSON array or an object with a "${keyName}" array`
      );
    }
  }

  return items;
}

function deterministicSortByOrder<T extends { id: string; orderIndex: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.orderIndex !== b.orderIndex) {
      return a.orderIndex - b.orderIndex;
    }
    return a.id.localeCompare(b.id);
  });
}

function assertUniqueIds<T extends { id: string }>(items: readonly T[], kind: 'DuaItem' | 'GuideRecord'): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) {
      throw new SunniValidationError({
        code: 'INVALID_SCHEMA',
        itemId: item.id,
        field: 'id',
        message: `Duplicate ${kind}.id "${item.id}" detected during pack compilation`,
      });
    }
    seen.add(item.id);
  }
}

export function compileIbadahPack(options: CompileIbadahPackOptions = {}): CompileIbadahPackResult {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(scriptDir, '../..');

  const duasDir =
    options.duasDir ?? join(repoRoot, 'src/modules/tadabbur/ibadah/data/shards/duas');
  const guidesDir =
    options.guidesDir ?? join(repoRoot, 'src/modules/tadabbur/ibadah/data/shards/guides');
  const outDir = options.outDir ?? join(repoRoot, 'dist/ibadah');
  const packVersion = options.packVersion ?? DEFAULT_PACK_VERSION;
  const r2PackUrl = options.r2PackUrl ?? DEFAULT_R2_PACK_URL;
  const includeGoldenSeed = options.includeGoldenSeed ?? true;
  const maxGzipBytes = options.maxGzipBytes ?? MAX_PACK_GZIP_BYTES;
  const generatedAtIso = options.generatedAtIso ?? new Date().toISOString();

  const shardDuas = readJsonShards<DuaItem>(duasDir, 'duas');
  const shardGuides = readJsonShards<GuideRecord>(guidesDir, 'guides');

  const combinedDuas: DuaItem[] = includeGoldenSeed
    ? [...GOLDEN_SEED_PACK.duas, ...shardDuas]
    : [...shardDuas];

  const combinedGuides: GuideRecord[] = includeGoldenSeed
    ? [...GOLDEN_SEED_PACK.guides, ...shardGuides]
    : [...shardGuides];

  // Enforce strict uniqueness across base + shards (never silently overwrite duplicates)
  assertUniqueIds(combinedDuas, 'DuaItem');
  assertUniqueIds(combinedGuides, 'GuideRecord');

  // Validate every Dua against sunni_grading_lock AND 114-Surah Quran pointer bounds
  for (const dua of combinedDuas) {
    validateDuaItem(dua);
    if (Array.isArray(dua.quranPointers)) {
      dua.quranPointers.forEach((ptr, idx) => {
        validateQuranPointerBounds(ptr, dua.id, `quranPointers[${idx}]`);
      });
    }
  }

  // Validate every Guide against sunni_grading_lock
  for (const guide of combinedGuides) {
    validateGuideRecord(guide);
  }

  const pack: IbadahPackV1 = {
    version: packVersion,
    duas: deterministicSortByOrder(combinedDuas),
    guides: deterministicSortByOrder(combinedGuides),
  };

  // Full pack invariant check
  validateIbadahPack(pack);

  const minifiedJson = JSON.stringify(pack);
  const rawBuffer = Buffer.from(minifiedJson, 'utf8');
  const gzipBuffer = gzipSync(rawBuffer, { level: 9 });

  if (gzipBuffer.byteLength > maxGzipBytes) {
    throw new Error(
      `Compiled pack gzipped size (${gzipBuffer.byteLength} bytes) exceeds strict budget (${maxGzipBytes} bytes / 1.8 MB)`
    );
  }

  const sha256 = createHash('sha256').update(rawBuffer).digest('hex');

  const manifest: IbadahPackManifest = {
    packVersion,
    generatedAtIso,
    sha256,
    r2PackUrl,
    counts: {
      duas: pack.duas.length,
      guides: pack.guides.length,
    },
  };

  mkdirSync(outDir, { recursive: true });
  const packPath = join(outDir, 'ibadah_pack_v1.json');
  const gzipPath = join(outDir, 'ibadah_pack_v1.json.gz');
  const manifestPath = join(outDir, 'ibadah_manifest.json');

  writeFileSync(packPath, rawBuffer);
  writeFileSync(gzipPath, gzipBuffer);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  return {
    pack,
    manifest,
    packPath,
    gzipPath,
    manifestPath,
    rawBytes: rawBuffer.byteLength,
    gzipBytes: gzipBuffer.byteLength,
  };
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return resolve(entry) === resolve(fileURLToPath(import.meta.url));
}

if (isExecutedDirectly()) {
  try {
    const result = compileIbadahPack();
    const rawKb = (result.rawBytes / 1024).toFixed(1);
    const gzKb = (result.gzipBytes / 1024).toFixed(1);
    console.log(
      `[buildIbadahPack] Built v${result.manifest.packVersion} — ` +
        `${result.manifest.counts.duas} duas, ${result.manifest.counts.guides} guides ` +
        `(${rawKb} KB raw / ${gzKb} KB gzip, sha256=${result.manifest.sha256.slice(0, 16)}...)`
    );
    console.log(`  pack:     ${result.packPath}`);
    console.log(`  gzip:     ${result.gzipPath}`);
    console.log(`  manifest: ${result.manifestPath}`);
  } catch (err) {
    console.error(`[buildIbadahPack] FAILED: ${(err as Error).message}`);
    process.exit(1);
  }
}
