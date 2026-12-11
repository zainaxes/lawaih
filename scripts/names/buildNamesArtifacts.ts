/**
 * Lawaih Tadabbur — Feature #4: Hybrid R2 Core Pack + Cloudflare D1 SQL Compiler CLI
 * (`scripts/names/buildNamesArtifacts.ts`)
 *
 * Emits production artifacts:
 *  - Artifact A (Offline R2 Core Pack):
 *      - `dist/names/names_core_v1.json`
 *      - `dist/names/names_core_v1.json.gz` (HARD-FAILS if > 750 KB / 768,000 bytes)
 *      - `dist/names/names_core_manifest.json` (SHA-256 hex digest, version, ISO timestamp, exact counts)
 *  - Artifact B (Cloudflare D1 Full Library Seed):
 *      - `dist/names/d1_seed_001.sql`, `d1_seed_002.sql`, ... (max 500 `INSERT OR REPLACE` per file)
 *      - Final chunk ends with `INSERT INTO names_fts(names_fts) VALUES('rebuild');`
 *
 * ============================================================================
 * CLOUDFLARE PRODUCTION DEPLOYMENT COMMANDS
 * ============================================================================
 * 1. Upload Offline Core Pack & Manifest to Cloudflare R2 (`ltadabbur-storage`):
 *    wrangler r2 object put ltadabbur-storage/names/names_core_v1.json \
 *      --file=dist/names/names_core_v1.json --content-type=application/json
 *    wrangler r2 object put ltadabbur-storage/names/names_core_v1.json.gz \
 *      --file=dist/names/names_core_v1.json.gz --content-type=application/gzip
 *    wrangler r2 object put ltadabbur-storage/names/names_core_manifest.json \
 *      --file=dist/names/names_core_manifest.json --content-type=application/json
 *
 * 2. Apply Schema & Seed Chunked SQL Batches into Cloudflare D1 (`lawaih-tadabbur-db`):
 *    wrangler d1 execute lawaih-tadabbur-db --remote --file=migrations/tadabbur_names_v1.sql
 *    for f in dist/names/d1_seed_*.sql; do
 *      wrangler d1 execute lawaih-tadabbur-db --remote --file="$f"
 *    done
 * ============================================================================
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import {
  NAME_HISTORICAL_TIERS,
  NAME_ORIGINS,
  NAME_ROLE_TAGS,
  type NameEntry,
  type NameHistoricalTier,
  type NameOrigin,
  type NameRoleTag,
  type NamesCorePackV1,
} from '../../src/modules/tadabbur/names/types/names.types';
import { validateNameEntry } from '../../src/modules/tadabbur/names/validators/hanafiNameAuditLock';
import {
  importRawNamesDatasets,
  type ImportRawNamesOptions,
} from './importRawNamesDatasets';

export const MAX_CORE_PACK_GZIP_BYTES = 750 * 1024; // 750 KB strict cap (768,000 bytes)
export const MAX_D1_STATEMENTS_PER_CHUNK = 500;
export const DEFAULT_GENERAL_CORE_CAP = 2500; // Balanced 50/50 Boys & Girls (1,250 each)

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu;

export interface NamesCoreManifestV1 {
  schemaVersion: '1.0';
  version: string;
  generatedAtIso: string;
  sha256: string;
  jsonBytes: number;
  gzipBytes: number;
  maxGzipBytes: number;
  totalCoreCount: number;
  totalD1Count: number;
  d1ChunkCount: number;
  countsByGender: { boy: number; girl: number };
  countsByTier: Record<NameHistoricalTier, number>;
  countsByRole: Record<NameRoleTag, number>;
  countsByOrigin: Record<NameOrigin, number>;
}

export interface BuildNamesArtifactsOptions {
  /** Pre-audited entries; if omitted, runs `importRawNamesDatasets(importOptions)`. */
  entries?: readonly NameEntry[];
  importOptions?: ImportRawNamesOptions;
  outDir?: string;
  packVersion?: string;
  /** Max general_dictionary names included in R2 Core Pack (balanced 50/50 boys & girls; default 2500). */
  generalCoreLimit?: number;
  /** Max gzip byte budget for names_core_v1.json.gz (default 750 KB). */
  maxGzipBytes?: number;
  /** Max INSERT statements per D1 SQL chunk (default 500). */
  maxStatementsPerSqlFile?: number;
}

export interface BuildNamesArtifactsResult {
  corePack: NamesCorePackV1;
  manifest: NamesCoreManifestV1;
  coreJsonPath: string;
  coreGzipPath: string;
  manifestPath: string;
  d1ChunkPaths: string[];
}

function normalizeArabicForD1(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ى/gu, 'ي')
    .replace(/ة/gu, 'ه')
    .replace(/ی/gu, 'ي')
    .replace(/ک/gu, 'ك')
    .trim();
}

function tierToOrderRank(tier: NameHistoricalTier): number {
  switch (tier) {
    case 'anbiya':
      return 100;
    case 'righteous_pre_islam':
      return 200;
    case 'ashab':
      return 300;
    case 'awliya':
      return 400;
    case 'general_dictionary':
      return 1000;
  }
}

/**
 * Safely quotes a string literal for SQLite/D1 SQL files (strips NUL bytes, doubles single quotes).
 */
export function sqlQuote(value: string | undefined | null): string {
  if (value === undefined || value === null || value === '') return 'NULL';
  const safe = String(value).replace(/\0/g, '').replace(/'/g, "''");
  return `'${safe}'`;
}

function sqlQuoteRequired(value: string): string {
  const safe = String(value).replace(/\0/g, '').replace(/'/g, "''");
  return `'${safe}'`;
}

/**
 * Selects the Offline R2 Core Pack:
 *  - 100% of Tiers 1–4 (`anbiya`, `righteous_pre_islam`, `ashab`, `awliya`)
 *  - 100% of Role-tagged entries (`scholar_muhaddith`, `commander_leader`, `pious_trader`)
 *  - Up to `generalCoreLimit` (default 2,500) audited `general_dictionary` entries balanced 50/50 Boys & Girls
 */
export function selectOfflineCoreEntries(
  allAudited: readonly NameEntry[],
  generalCoreLimit = DEFAULT_GENERAL_CORE_CAP
): NameEntry[] {
  const priorityEntries: NameEntry[] = [];
  const generalBoys: NameEntry[] = [];
  const generalGirls: NameEntry[] = [];

  for (const entry of allAudited) {
    const isPriority = entry.tier !== 'general_dictionary' || entry.roleTag !== 'none';
    if (isPriority) {
      priorityEntries.push(entry);
    } else if (entry.gender === 'boy') {
      generalBoys.push(entry);
    } else {
      generalGirls.push(entry);
    }
  }

  // Prioritize Darul Ifta verified & Quranic general names first when capping to 2,500
  const rankGeneral = (a: NameEntry, b: NameEntry) => {
    const scoreA = (a.darulIftaVerified ? 2 : 0) + (a.isQuranic ? 1 : 0);
    const scoreB = (b.darulIftaVerified ? 2 : 0) + (b.isQuranic ? 1 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return a.english.localeCompare(b.english);
  };
  generalBoys.sort(rankGeneral);
  generalGirls.sort(rankGeneral);

  const half = Math.floor(generalCoreLimit / 2);
  let boyQuota = Math.min(generalBoys.length, half);
  let girlQuota = Math.min(generalGirls.length, generalCoreLimit - half);

  // If one gender has fewer than half, allow remaining slots up to generalCoreLimit to fill cleanly
  const remaining = generalCoreLimit - (boyQuota + girlQuota);
  if (remaining > 0) {
    if (generalBoys.length > boyQuota) {
      boyQuota = Math.min(generalBoys.length, boyQuota + remaining);
    } else if (generalGirls.length > girlQuota) {
      girlQuota = Math.min(generalGirls.length, girlQuota + remaining);
    }
  }

  return [
    ...priorityEntries,
    ...generalBoys.slice(0, boyQuota),
    ...generalGirls.slice(0, girlQuota),
  ];
}

function buildD1InsertStatement(entry: NameEntry): string {
  const arabicNorm = normalizeArabicForD1(entry.arabic);
  const englishLen = entry.english.replace(/[^a-zA-Z]/g, '').length;
  const orderRank = tierToOrderRank(entry.tier);
  const citation = entry.sourceCitation?.bookOrAuthority ?? entry.citationLabel ?? null;

  return (
    `INSERT OR REPLACE INTO names_entries (` +
    `id, gender, arabic, arabic_norm, urdu, english, phonetic, meaning_en, meaning_ur, ` +
    `first_letter_en, first_letter_ur, tier, role_tag, origin, is_quranic, quran_reference, ` +
    `historical_note_en, historical_note_ur, darul_ifta_verified, citation_label, english_length, order_rank` +
    `) VALUES (` +
    `${sqlQuoteRequired(entry.id)}, ` +
    `${sqlQuoteRequired(entry.gender)}, ` +
    `${sqlQuoteRequired(entry.arabic)}, ` +
    `${sqlQuoteRequired(arabicNorm)}, ` +
    `${sqlQuoteRequired(entry.urdu)}, ` +
    `${sqlQuoteRequired(entry.english)}, ` +
    `${sqlQuoteRequired(entry.phonetic)}, ` +
    `${sqlQuoteRequired(entry.meaning.en)}, ` +
    `${sqlQuoteRequired(entry.meaning.ur)}, ` +
    `${sqlQuoteRequired(entry.firstLetterEn)}, ` +
    `${sqlQuoteRequired(entry.firstLetterUr)}, ` +
    `${sqlQuoteRequired(entry.tier)}, ` +
    `${sqlQuoteRequired(entry.roleTag)}, ` +
    `${sqlQuoteRequired(entry.origin)}, ` +
    `${entry.isQuranic ? 1 : 0}, ` +
    `${sqlQuote(entry.quranReference)}, ` +
    `${sqlQuote(entry.historicalNote?.en)}, ` +
    `${sqlQuote(entry.historicalNote?.ur)}, ` +
    `${entry.darulIftaVerified ? 1 : 0}, ` +
    `${sqlQuote(citation)}, ` +
    `${englishLen}, ` +
    `${orderRank}` +
    `);`
  );
}

export function buildNamesArtifacts(
  options: BuildNamesArtifactsOptions = {}
): BuildNamesArtifactsResult {
  const outDir = resolve(options.outDir ?? 'dist/names');
  const packVersion = options.packVersion ?? '1.0.0';
  const generalCoreLimit = options.generalCoreLimit ?? DEFAULT_GENERAL_CORE_CAP;
  const maxGzipBytes = options.maxGzipBytes ?? MAX_CORE_PACK_GZIP_BYTES;
  const maxPerChunk = Math.max(
    1,
    Math.min(MAX_D1_STATEMENTS_PER_CHUNK, options.maxStatementsPerSqlFile ?? MAX_D1_STATEMENTS_PER_CHUNK)
  );

  const sourceEntries =
    options.entries ??
    importRawNamesDatasets({
      ...(options.importOptions ?? {}),
      quarantineOutPath: resolve(outDir, 'quarantined_names.json'),
      writeArtifacts: true,
    }).entries;

  // Hard security/Fiqh gate: re-validate every single entry before emitting ANY artifact
  const seenIds = new Set<string>();
  const auditedEntries: NameEntry[] = [];
  for (const entry of sourceEntries) {
    validateNameEntry(entry);
    if (seenIds.has(entry.id)) {
      throw new Error(`[buildNamesArtifacts] Duplicate canonical NameEntry.id "${entry.id}"`);
    }
    seenIds.add(entry.id);
    auditedEntries.push(entry);
  }

  const coreEntries = selectOfflineCoreEntries(auditedEntries, generalCoreLimit);
  const generatedAtIso = new Date().toISOString();

  const corePack: NamesCorePackV1 = {
    schemaVersion: '1.0',
    version: packVersion,
    generatedAtIso,
    entries: coreEntries,
  };

  // Serialize minified JSON for optimal R2 transfer & gzip budget
  const coreJsonString = JSON.stringify(corePack);
  const coreJsonBuffer = Buffer.from(coreJsonString, 'utf8');
  const coreGzipBuffer = gzipSync(coreJsonBuffer, { level: 9 });

  if (coreGzipBuffer.byteLength > maxGzipBytes) {
    throw new Error(
      `[buildNamesArtifacts] HARD FAIL: names_core_v1.json.gz is ${coreGzipBuffer.byteLength} bytes, exceeding strict ${maxGzipBytes}-byte (750 KB) budget`
    );
  }

  const sha256 = createHash('sha256').update(coreJsonBuffer).digest('hex');

  const countsByGender = { boy: 0, girl: 0 };
  const countsByTier = Object.fromEntries(
    NAME_HISTORICAL_TIERS.map((t) => [t, 0])
  ) as Record<NameHistoricalTier, number>;
  const countsByRole = Object.fromEntries(
    NAME_ROLE_TAGS.map((r) => [r, 0])
  ) as Record<NameRoleTag, number>;
  const countsByOrigin = Object.fromEntries(
    NAME_ORIGINS.map((o) => [o, 0])
  ) as Record<NameOrigin, number>;

  for (const entry of coreEntries) {
    countsByGender[entry.gender] += 1;
    countsByTier[entry.tier] += 1;
    countsByRole[entry.roleTag] += 1;
    countsByOrigin[entry.origin] += 1;
  }

  mkdirSync(outDir, { recursive: true });

  // Clean stale d1_seed_*.sql chunks before writing fresh deterministic chunks
  if (existsSync(outDir)) {
    for (const file of readdirSync(outDir)) {
      if (/^d1_seed_\d+\.sql$/.test(file)) {
        rmSync(resolve(outDir, file), { force: true });
      }
    }
  }

  const coreJsonPath = resolve(outDir, 'names_core_v1.json');
  const coreGzipPath = resolve(outDir, 'names_core_v1.json.gz');
  const manifestPath = resolve(outDir, 'names_core_manifest.json');

  writeFileSync(coreJsonPath, coreJsonBuffer);
  writeFileSync(coreGzipPath, coreGzipBuffer);

  // Artifact B: Chunked Cloudflare D1 SQL batches (max 500 statements per file)
  const d1ChunkPaths: string[] = [];
  const totalChunks = Math.max(1, Math.ceil(auditedEntries.length / maxPerChunk));

  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
    const start = chunkIdx * maxPerChunk;
    const slice = auditedEntries.slice(start, start + maxPerChunk);
    const chunkNum = String(chunkIdx + 1).padStart(3, '0');
    const chunkPath = resolve(outDir, `d1_seed_${chunkNum}.sql`);
    const isFinalChunk = chunkIdx === totalChunks - 1;

    const lines: string[] = [
      `-- Lawaih Tadabbur Baby Names D1 Seed Batch ${chunkIdx + 1}/${totalChunks} (v${packVersion})`,
      `-- Generated: ${generatedAtIso} | Rows: ${slice.length}`,
      '',
      ...slice.map(buildD1InsertStatement),
    ];

    if (isFinalChunk) {
      lines.push('');
      lines.push('-- Rebuild FTS5 external-content search index after final seed chunk');
      lines.push("INSERT INTO names_fts(names_fts) VALUES('rebuild');");
    }

    writeFileSync(chunkPath, `${lines.join('\n')}\n`, 'utf8');
    d1ChunkPaths.push(chunkPath);
  }

  const manifest: NamesCoreManifestV1 = {
    schemaVersion: '1.0',
    version: packVersion,
    generatedAtIso,
    sha256,
    jsonBytes: coreJsonBuffer.byteLength,
    gzipBytes: coreGzipBuffer.byteLength,
    maxGzipBytes,
    totalCoreCount: coreEntries.length,
    totalD1Count: auditedEntries.length,
    d1ChunkCount: d1ChunkPaths.length,
    countsByGender,
    countsByTier,
    countsByRole,
    countsByOrigin,
  };

  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  return {
    corePack,
    manifest,
    coreJsonPath,
    coreGzipPath,
    manifestPath,
    d1ChunkPaths,
  };
}

// CLI Entrypoint
const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const args = process.argv.slice(2);
  let outDir = 'dist/names';
  let packVersion = '1.0.0';
  const inputFiles: string[] = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) {
      outDir = args[++i];
    } else if (args[i] === '--version' && args[i + 1]) {
      packVersion = args[++i];
    } else if (args[i] === '--input' && args[i + 1]) {
      inputFiles.push(args[++i]);
    }
  }

  const result = buildNamesArtifacts({
    outDir,
    packVersion,
    importOptions: inputFiles.length > 0 ? { inputFiles } : undefined,
  });

  console.log(
    `[buildNamesArtifacts] Built v${result.manifest.version}: ${result.manifest.totalCoreCount} core names (${result.manifest.gzipBytes} B gzipped / ${MAX_CORE_PACK_GZIP_BYTES} B cap) | ${result.manifest.totalD1Count} D1 names across ${result.manifest.d1ChunkCount} SQL chunks | SHA-256: ${result.manifest.sha256}`
  );
}
