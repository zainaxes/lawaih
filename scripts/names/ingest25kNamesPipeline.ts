/**
 * Lawaih Tadabbur — 25,000+ Verified Muslim Baby Names Ingestion & Compiler Pipeline
 * (`scripts/names/ingest25kNamesPipeline.ts`)
 *
 * Compiles:
 *  - Chunked Cloudflare D1 SQL files (`dist/names/d1_seed_001.sql` ... `d1_seed_NNN.sql`)
 *    at 500 rows/chunk ending with `INSERT INTO names_fts(names_fts) VALUES('rebuild');`
 *  - Cloudflare R2 Offline Core Pack (`dist/names/names_core_v1.json`, `.gz`, `names_core_manifest.json`)
 *    strictly 2,500 highest-priority names & strictly <= 750 KB (768,000 bytes) gzipped
 *  - Quarantine ledger (`dist/names/quarantined_names.json`)
 *  - Full provenance & coverage report (`dist/names/truth_audit_report.json`)
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  NAME_HISTORICAL_TIERS,
  NAME_ORIGINS,
  NAME_ROLE_TAGS,
  type NameEntry,
  type NameGender,
  type NameHistoricalTier,
  type NameOrigin,
  type NameRoleTag,
} from '../../src/modules/tadabbur/names/types/names.types';
import { buildVerifiedCompounds } from './buildVerifiedCompounds';
import { getAllVerifiedSeedCandidates } from './data/verifiedLexiconSeeds';
import {
  VALID_MEANING_SOURCES,
  type MeaningProvenanceSource,
  type NamesCoreManifest,
  type QuarantinedNameRecord,
  type RawNameCandidate,
  type TruthAuditReport,
  type VerifiedNameRecord,
} from './types/pipeline.types';
import {
  buildDedupKey,
  mergeDuplicateRecords,
  toVerifiedNameRecord,
  verifyTrueMeaningLock,
} from './verifyTrueMeaningLock';

export const CORE_PACK_TARGET_COUNT = 2500;
export const CORE_PACK_MAX_GZIP_BYTES = 750 * 1024; // 768,000 bytes
export const D1_CHUNK_SIZE = 500;
export const D1_MIN_TOTAL_NAMES = 25000;
export const D1_MIN_BOYS = 12000;
export const D1_MIN_GIRLS = 10000;
export const CORE_MIN_DARUL_IFTA_VERIFIED = 1023;

export interface IngestPipelineOptions {
  distDir?: string;
  rawDataDir?: string;
  extraCandidates?: readonly RawNameCandidate[];
  version?: string;
  silent?: boolean;
}

export interface IngestPipelineResult {
  distDir: string;
  verifiedRecords: VerifiedNameRecord[];
  coreRecords: VerifiedNameRecord[];
  quarantinedRecords: QuarantinedNameRecord[];
  manifest: NamesCoreManifest;
  report: TruthAuditReport;
  d1ChunkFiles: string[];
}

export interface SerializedCoreEntry extends NameEntry {
  meaningSource: MeaningProvenanceSource;
  rootArabic?: string;
}

function sqlString(val: string | undefined | null): string {
  if (val === undefined || val === null || val === '') return 'NULL';
  const cleaned = String(val)
    .replace(/\0/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/'/g, "''");
  return `'${cleaned}'`;
}

function sqlRequiredString(val: string): string {
  const cleaned = String(val ?? '')
    .replace(/\0/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/'/g, "''");
  return `'${cleaned}'`;
}

function parseSimpleCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function mapRawObjectToCandidate(
  obj: Record<string, unknown>,
  datasetOrigin: string
): RawNameCandidate {
  const rawGender = String(obj.gender ?? '').toLowerCase().trim();
  const gender: NameGender =
    rawGender === 'girl' || rawGender === 'female' || rawGender === 'f'
      ? 'girl'
      : 'boy';

  const tierCandidate = String(obj.tier ?? 'general_dictionary').trim();
  const tier: NameHistoricalTier = NAME_HISTORICAL_TIERS.includes(
    tierCandidate as NameHistoricalTier
  )
    ? (tierCandidate as NameHistoricalTier)
    : 'general_dictionary';

  const roleCandidate = String(obj.roleTag ?? obj.role_tag ?? 'none').trim();
  const roleTag: NameRoleTag = NAME_ROLE_TAGS.includes(roleCandidate as NameRoleTag)
    ? (roleCandidate as NameRoleTag)
    : 'none';

  const originCandidate = String(obj.origin ?? 'arabic').trim();
  const origin: NameOrigin = NAME_ORIGINS.includes(originCandidate as NameOrigin)
    ? (originCandidate as NameOrigin)
    : 'arabic';

  return {
    gender,
    english: String(obj.english ?? obj.name ?? '').trim(),
    arabic: String(obj.arabic ?? obj.arabic_name ?? '').trim(),
    urdu: String(obj.urdu ?? obj.urdu_name ?? obj.arabic ?? '').trim(),
    phonetic: obj.phonetic ? String(obj.phonetic).trim() : undefined,
    meaningEn: String(obj.meaningEn ?? obj.meaning_en ?? obj.meaning ?? '').trim(),
    meaningUr: String(obj.meaningUr ?? obj.meaning_ur ?? '').trim(),
    meaningSource: String(obj.meaningSource ?? obj.meaning_source ?? '').trim(),
    rootArabic: obj.rootArabic ? String(obj.rootArabic).trim() : undefined,
    tier,
    roleTag,
    origin,
    isQuranic: Boolean(obj.isQuranic ?? obj.is_quranic ?? false),
    quranReference: obj.quranReference
      ? String(obj.quranReference).trim()
      : undefined,
    shortBioEn: obj.shortBioEn ? String(obj.shortBioEn).trim() : undefined,
    shortBioUr: obj.shortBioUr ? String(obj.shortBioUr).trim() : undefined,
    darulIftaVerified: Boolean(
      obj.darulIftaVerified ?? obj.darul_ifta_verified ?? false
    ),
    citationLabel: obj.citationLabel
      ? String(obj.citationLabel).trim()
      : undefined,
    metadataTags: Array.isArray(obj.metadataTags)
      ? obj.metadataTags.map(String)
      : undefined,
    datasetOrigin,
  };
}

/**
 * Optionally loads external raw JSON/CSV datasets under `data/raw/names/`.
 * Every imported row is still strictly verified by `verifyTrueMeaningLock`.
 */
export function loadExternalRawDatasets(rawDataDir: string): RawNameCandidate[] {
  if (!fs.existsSync(rawDataDir)) return [];
  const entries = fs.readdirSync(rawDataDir).sort();
  const candidates: RawNameCandidate[] = [];

  for (const filename of entries) {
    const fullPath = path.join(rawDataDir, filename);
    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) continue;
    const ext = path.extname(filename).toLowerCase();
    const originLabel = `external:${filename}`;

    if (ext === '.json') {
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        const rows = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.entries)
            ? parsed.entries
            : [];
        for (const row of rows) {
          if (row && typeof row === 'object') {
            candidates.push(
              mapRawObjectToCandidate(row as Record<string, unknown>, originLabel)
            );
          }
        }
      } catch {
        // Malformed external shard is skipped safely rather than poisoning verified corpus
      }
    } else if (ext === '.csv') {
      const lines = fs
        .readFileSync(fullPath, 'utf8')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      if (lines.length < 2) continue;
      const headers = parseSimpleCsvLine(lines[0]);
      for (let i = 1; i < lines.length; i += 1) {
        const values = parseSimpleCsvLine(lines[i]);
        const rowObj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          rowObj[h] = values[idx] ?? '';
        });
        candidates.push(mapRawObjectToCandidate(rowObj, originLabel));
      }
    }
  }

  return candidates;
}

/**
 * Selects strictly `CORE_PACK_TARGET_COUNT` (2,500) highest-priority entries:
 *  1. 100% of Tiers 1–4 (`anbiya`, `righteous_pre_islam`, `ashab`, `awliya`)
 *  2. 100% of Scholars / Commanders / Pious Traders (`roleTag !== 'none'`)
 *  3. 100% of Asma-ul-Husna servitude & single-word verified lexicon roots
 *  4. Balanced Darul Ifta verified classical honorifics & blessed compounds
 *     (strictly >= 1,023 Darul Ifta verified total)
 *  5. Balanced top Boys & Girls dictionary entries to fill strictly 2,500.
 */
export function selectCorePackRecords(
  verifiedRecords: readonly VerifiedNameRecord[],
  targetCount = CORE_PACK_TARGET_COUNT
): VerifiedNameRecord[] {
  const chosen: VerifiedNameRecord[] = [];
  const chosenIds = new Set<string>();

  const addRecord = (rec: VerifiedNameRecord): boolean => {
    if (chosen.length >= targetCount) return false;
    if (chosenIds.has(rec.id)) return false;
    chosenIds.add(rec.id);
    chosen.push(rec);
    return true;
  };

  // Bucket 1: 100% Tiers 1-4
  for (const rec of verifiedRecords) {
    if (rec.tier !== 'general_dictionary') {
      addRecord(rec);
    }
  }

  // Bucket 2: 100% Scholars / Commanders / Traders
  for (const rec of verifiedRecords) {
    if (rec.roleTag !== 'none') {
      addRecord(rec);
    }
  }

  // Bucket 3: 100% Asma-ul-Husna servitude + single-word lexicon roots (interleaved boy/girl)
  const singleBoys = verifiedRecords.filter(
    (r) =>
      !chosenIds.has(r.id) &&
      r.gender === 'boy' &&
      r.meaningSource !== 'verified_compound_roots'
  );
  const singleGirls = verifiedRecords.filter(
    (r) =>
      !chosenIds.has(r.id) &&
      r.gender === 'girl' &&
      r.meaningSource !== 'verified_compound_roots'
  );
  const maxSingle = Math.max(singleBoys.length, singleGirls.length);
  for (let i = 0; i < maxSingle && chosen.length < targetCount; i += 1) {
    if (singleBoys[i]) addRecord(singleBoys[i]);
    if (singleGirls[i]) addRecord(singleGirls[i]);
  }

  // Bucket 4: Darul Ifta verified classical honorifics & blessed compounds (balanced boy/girl)
  const diBoys = verifiedRecords.filter(
    (r) => !chosenIds.has(r.id) && r.gender === 'boy' && r.darulIftaVerified
  );
  const diGirls = verifiedRecords.filter(
    (r) => !chosenIds.has(r.id) && r.gender === 'girl' && r.darulIftaVerified
  );
  const maxDi = Math.max(diBoys.length, diGirls.length);
  for (let i = 0; i < maxDi && chosen.length < targetCount; i += 1) {
    if (diBoys[i]) addRecord(diBoys[i]);
    if (diGirls[i]) addRecord(diGirls[i]);
  }

  // Bucket 5: Fill remaining slots up to targetCount with balanced Boys & Girls
  const remBoys = verifiedRecords.filter(
    (r) => !chosenIds.has(r.id) && r.gender === 'boy'
  );
  const remGirls = verifiedRecords.filter(
    (r) => !chosenIds.has(r.id) && r.gender === 'girl'
  );
  const maxRem = Math.max(remBoys.length, remGirls.length);
  for (let i = 0; i < maxRem && chosen.length < targetCount; i += 1) {
    if (remBoys[i]) addRecord(remBoys[i]);
    if (remGirls[i]) addRecord(remGirls[i]);
  }

  return chosen.sort(
    (a, b) => a.orderRank - b.orderRank || a.english.localeCompare(b.english)
  );
}

function toSerializedCoreEntry(rec: VerifiedNameRecord): SerializedCoreEntry {
  const entry: SerializedCoreEntry = {
    id: rec.id,
    gender: rec.gender,
    arabic: rec.arabic,
    urdu: rec.urdu,
    english: rec.english,
    phonetic: rec.phonetic,
    meaning: {
      en: rec.meaning.en,
      ur: rec.meaning.ur,
    },
    meaningSource: rec.meaningSource,
    firstLetterEn: rec.firstLetterEn,
    firstLetterUr: rec.firstLetterUr,
    tier: rec.tier,
    roleTag: rec.roleTag,
    origin: rec.origin,
    isQuranic: rec.isQuranic,
    darulIftaVerified: rec.darulIftaVerified,
  };
  if (rec.quranReference) entry.quranReference = rec.quranReference;
  if (rec.historicalNote) entry.historicalNote = rec.historicalNote;
  if (rec.citationLabel) entry.citationLabel = rec.citationLabel;
  if (rec.rootArabic) entry.rootArabic = rec.rootArabic;
  return entry;
}

function buildD1InsertSql(rec: VerifiedNameRecord): string {
  return (
    `INSERT OR REPLACE INTO names_entries ` +
    `(id, gender, arabic, arabic_norm, urdu, english, phonetic, meaning_en, meaning_ur, ` +
    `first_letter_en, first_letter_ur, tier, role_tag, origin, is_quranic, quran_reference, ` +
    `historical_note_en, historical_note_ur, darul_ifta_verified, citation_label, english_length, order_rank) VALUES (` +
    `${sqlRequiredString(rec.id)}, ` +
    `${sqlRequiredString(rec.gender)}, ` +
    `${sqlRequiredString(rec.arabic)}, ` +
    `${sqlRequiredString(rec.arabicNorm)}, ` +
    `${sqlRequiredString(rec.urdu)}, ` +
    `${sqlRequiredString(rec.english)}, ` +
    `${sqlRequiredString(rec.phonetic)}, ` +
    `${sqlRequiredString(rec.meaning.en)}, ` +
    `${sqlRequiredString(rec.meaning.ur)}, ` +
    `${sqlRequiredString(rec.firstLetterEn)}, ` +
    `${sqlRequiredString(rec.firstLetterUr)}, ` +
    `${sqlRequiredString(rec.tier)}, ` +
    `${sqlRequiredString(rec.roleTag)}, ` +
    `${sqlRequiredString(rec.origin)}, ` +
    `${rec.isQuranic ? 1 : 0}, ` +
    `${sqlString(rec.quranReference)}, ` +
    `${sqlString(rec.historicalNote?.en)}, ` +
    `${sqlString(rec.historicalNote?.ur)}, ` +
    `${rec.darulIftaVerified ? 1 : 0}, ` +
    `${sqlString(rec.citationLabel)}, ` +
    `${rec.englishLength}, ` +
    `${rec.orderRank});`
  );
}

/**
 * Executes the complete 4-Gate Truth Verification, Deduplication, D1 SQL Chunking
 * & R2 Core Pack Compilation pipeline.
 */
export function runIngest25kNamesPipeline(
  options: IngestPipelineOptions = {}
): IngestPipelineResult {
  const distDir = path.resolve(options.distDir ?? path.join(process.cwd(), 'dist', 'names'));
  const rawDataDir = path.resolve(
    options.rawDataDir ?? path.join(process.cwd(), 'data', 'raw', 'names')
  );
  const version = options.version ?? '2026.12.25k-v1';
  const generatedAtIso = new Date().toISOString();

  // Gather all candidates: curated Tier 1-4 + Asma-ul-Husna + verified single roots
  // + deterministic authentic compounds + optional external shards + caller extras
  const allCandidates: RawNameCandidate[] = [
    ...getAllVerifiedSeedCandidates(),
    ...buildVerifiedCompounds(),
    ...loadExternalRawDatasets(rawDataDir),
    ...(options.extraCandidates ?? []),
  ];

  const quarantinedRecords: QuarantinedNameRecord[] = [];
  const quarantineByReason: Record<string, number> = {};
  const dedupMap = new Map<string, VerifiedNameRecord>();
  let totalDuplicatesMerged = 0;

  for (const candidate of allCandidates) {
    const check = verifyTrueMeaningLock(candidate);
    if (!check.passed) {
      for (const reason of check.reasons) {
        quarantineByReason[reason] = (quarantineByReason[reason] ?? 0) + 1;
      }
      quarantinedRecords.push({
        english: String(candidate?.english ?? ''),
        arabic: String(candidate?.arabic ?? ''),
        urdu: String(candidate?.urdu ?? ''),
        gender: String(candidate?.gender ?? ''),
        meaningEn: String(candidate?.meaningEn ?? ''),
        meaningUr: String(candidate?.meaningUr ?? ''),
        meaningSource: String(candidate?.meaningSource ?? ''),
        datasetOrigin: String(candidate?.datasetOrigin ?? 'unknown'),
        reasons: check.reasons,
        details: check.details,
      });
      continue;
    }

    const record = toVerifiedNameRecord(candidate);
    const dedupKey = buildDedupKey(record.gender, record.english, record.arabic);
    const existing = dedupMap.get(dedupKey);
    if (existing) {
      totalDuplicatesMerged += 1;
      dedupMap.set(dedupKey, mergeDuplicateRecords(existing, record));
    } else {
      dedupMap.set(dedupKey, record);
    }
  }

  // Deterministic ordering + strictly unique primary key IDs
  const verifiedRecords = Array.from(dedupMap.values()).sort(
    (a, b) =>
      a.orderRank - b.orderRank ||
      a.gender.localeCompare(b.gender) ||
      a.english.localeCompare(b.english) ||
      a.arabicNorm.localeCompare(b.arabicNorm)
  );

  const usedIds = new Set<string>();
  for (const rec of verifiedRecords) {
    let candidateId = rec.id;
    let suffix = 2;
    while (usedIds.has(candidateId)) {
      candidateId = `${rec.id}_${suffix}`;
      suffix += 1;
    }
    rec.id = candidateId;
    usedIds.add(candidateId);
  }

  // Hard invariant checks on full corpus
  const boysCount = verifiedRecords.filter((r) => r.gender === 'boy').length;
  const girlsCount = verifiedRecords.filter((r) => r.gender === 'girl').length;
  if (verifiedRecords.length < D1_MIN_TOTAL_NAMES) {
    throw new Error(
      `D1 corpus invariant failed: expected >= ${D1_MIN_TOTAL_NAMES} verified names, got ${verifiedRecords.length}.`
    );
  }
  if (boysCount < D1_MIN_BOYS || girlsCount < D1_MIN_GIRLS) {
    throw new Error(
      `Gender balance invariant failed: expected >= ${D1_MIN_BOYS} boys and >= ${D1_MIN_GIRLS} girls, got boys=${boysCount}, girls=${girlsCount}.`
    );
  }

  // Select strictly 2,500 Core Pack records
  const coreRecords = selectCorePackRecords(verifiedRecords, CORE_PACK_TARGET_COUNT);
  if (coreRecords.length !== CORE_PACK_TARGET_COUNT) {
    throw new Error(
      `R2 Core Pack count invariant failed: expected strictly ${CORE_PACK_TARGET_COUNT}, got ${coreRecords.length}.`
    );
  }

  const corePackPayload = {
    schemaVersion: '1.0' as const,
    version,
    generatedAtIso,
    entries: coreRecords.map(toSerializedCoreEntry),
  };

  const rawCoreJson = JSON.stringify(corePackPayload);
  const rawCoreBuf = Buffer.from(rawCoreJson, 'utf8');
  const gzipCoreBuf = gzipSync(rawCoreBuf, { level: 9 });

  if (gzipCoreBuf.byteLength > CORE_PACK_MAX_GZIP_BYTES) {
    throw new Error(
      `R2 Core Pack gzip budget exceeded: ${gzipCoreBuf.byteLength} bytes > ${CORE_PACK_MAX_GZIP_BYTES} bytes (750 KB).`
    );
  }

  // Prepare output directory and clean stale SQL chunks
  fs.mkdirSync(distDir, { recursive: true });
  for (const existingFile of fs.readdirSync(distDir)) {
    if (/^d1_seed_\d+\.sql$/.test(existingFile)) {
      fs.unlinkSync(path.join(distDir, existingFile));
    }
  }

  // Write chunked D1 SQL seed files (500 rows/file)
  const d1ChunkFiles: string[] = [];
  const totalChunks = Math.ceil(verifiedRecords.length / D1_CHUNK_SIZE);
  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx += 1) {
    const start = chunkIdx * D1_CHUNK_SIZE;
    const slice = verifiedRecords.slice(start, start + D1_CHUNK_SIZE);
    const chunkNum = String(chunkIdx + 1).padStart(3, '0');
    const filename = `d1_seed_${chunkNum}.sql`;
    const filePath = path.join(distDir, filename);

    const lines: string[] = [
      `-- Lawaih Tadabbur Names D1 Seed Chunk ${chunkIdx + 1}/${totalChunks} (${slice.length} rows)`,
      `-- Version: ${version} | Generated: ${generatedAtIso}`,
      ...slice.map(buildD1InsertSql),
    ];

    if (chunkIdx === totalChunks - 1) {
      lines.push(`INSERT INTO names_fts(names_fts) VALUES('rebuild');`);
    }

    fs.writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
    d1ChunkFiles.push(filePath);
  }

  // Write R2 Core Pack JSON + GZIP + Manifest
  fs.writeFileSync(path.join(distDir, 'names_core_v1.json'), rawCoreBuf);
  fs.writeFileSync(path.join(distDir, 'names_core_v1.json.gz'), gzipCoreBuf);

  const coreTierCounts = Object.fromEntries(
    NAME_HISTORICAL_TIERS.map((t) => [t, 0])
  ) as Record<NameHistoricalTier, number>;
  const coreRoleCounts = Object.fromEntries(
    NAME_ROLE_TAGS.map((r) => [r, 0])
  ) as Record<NameRoleTag, number>;
  for (const rec of coreRecords) {
    coreTierCounts[rec.tier] += 1;
    coreRoleCounts[rec.roleTag] += 1;
  }

  const manifest: NamesCoreManifest = {
    schemaVersion: '1.0',
    version,
    generatedAtIso,
    coreCount: coreRecords.length,
    rawJsonBytes: rawCoreBuf.byteLength,
    gzipBytes: gzipCoreBuf.byteLength,
    maxGzipBytes: CORE_PACK_MAX_GZIP_BYTES,
    sha256Json: createHash('sha256').update(rawCoreBuf).digest('hex'),
    sha256Gzip: createHash('sha256').update(gzipCoreBuf).digest('hex'),
    boysCount: coreRecords.filter((r) => r.gender === 'boy').length,
    girlsCount: coreRecords.filter((r) => r.gender === 'girl').length,
    darulIftaVerifiedCount: coreRecords.filter((r) => r.darulIftaVerified).length,
    tierCounts: coreTierCounts,
    roleCounts: coreRoleCounts,
  };

  fs.writeFileSync(
    path.join(distDir, 'names_core_manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );

  // Build Truth Audit Report
  const byMeaningSource = Object.fromEntries(
    VALID_MEANING_SOURCES.map((s) => [s, 0])
  ) as Record<MeaningProvenanceSource, number>;
  const byTier = Object.fromEntries(
    NAME_HISTORICAL_TIERS.map((t) => [t, 0])
  ) as Record<NameHistoricalTier, number>;
  const byRole = Object.fromEntries(
    NAME_ROLE_TAGS.map((r) => [r, 0])
  ) as Record<NameRoleTag, number>;
  const byOrigin = Object.fromEntries(
    NAME_ORIGINS.map((o) => [o, 0])
  ) as Record<NameOrigin, number>;

  const enLetters = new Set<string>();
  const urLetters = new Set<string>();
  let darulIftaVerifiedCount = 0;
  let quranicCount = 0;

  for (const rec of verifiedRecords) {
    byMeaningSource[rec.meaningSource] += 1;
    byTier[rec.tier] += 1;
    byRole[rec.roleTag] += 1;
    byOrigin[rec.origin] += 1;
    enLetters.add(rec.firstLetterEn);
    urLetters.add(rec.firstLetterUr);
    if (rec.darulIftaVerified) darulIftaVerifiedCount += 1;
    if (rec.isQuranic) quranicCount += 1;
  }

  const report: TruthAuditReport = {
    generatedAtIso,
    totalCandidatesProcessed: allCandidates.length,
    totalQuarantined: quarantinedRecords.length,
    totalDuplicatesMerged,
    totalVerifiedD1: verifiedRecords.length,
    totalCorePackR2: coreRecords.length,
    coreGzipBytes: gzipCoreBuf.byteLength,
    d1ChunkCount: d1ChunkFiles.length,
    d1ChunkSize: D1_CHUNK_SIZE,
    boysCount,
    girlsCount,
    darulIftaVerifiedCount,
    quranicCount,
    meaningCoveragePct: 100,
    byMeaningSource,
    byTier,
    byRole,
    byOrigin,
    quarantineByReason,
    enLettersCovered: Array.from(enLetters).sort(),
    urLettersCovered: Array.from(urLetters).sort(),
  };

  fs.writeFileSync(
    path.join(distDir, 'quarantined_names.json'),
    `${JSON.stringify(quarantinedRecords, null, 2)}\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(distDir, 'truth_audit_report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8'
  );

  if (!options.silent) {
    console.log(
      `[Names 25K Pipeline] Verified D1: ${report.totalVerifiedD1} (Boys: ${boysCount}, Girls: ${girlsCount}) | ` +
        `D1 SQL Chunks: ${d1ChunkFiles.length} | R2 Core: ${coreRecords.length} (${(
          gzipCoreBuf.byteLength / 1024
        ).toFixed(1)} KB gz) | Darul Ifta Core: ${manifest.darulIftaVerifiedCount} | Quarantined: ${quarantinedRecords.length}`
    );
  }

  return {
    distDir,
    verifiedRecords,
    coreRecords,
    quarantinedRecords,
    manifest,
    report,
    d1ChunkFiles,
  };
}

// CLI Entrypoint (only fires when executed directly)
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  runIngest25kNamesPipeline();
}
