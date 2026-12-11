/**
 * Lawaih Tadabbur — Feature #4: Bulk Raw Names Dataset Importer & Hanafi Quarantine CLI
 * (`scripts/names/importRawNamesDatasets.ts`)
 *
 * Deterministic ingestion pipeline accepting raw CSV/JSON sources:
 *  - `mdanok/Arabic-Names` (male/female CSVs + Sahaba-Names CSV)
 *  - `moustaqim/muslim-names-dataset` (JSON/CSV)
 *  - Curated Tiers 1–4 & Roles/Origins JSON shards
 *  - Darul Ifta (`fatwaqa.com`) verified slug allowlist
 *
 * Security & Fiqh invariants:
 *  - Validates EVERY record through `hanafiNameAuditLock` (`validateNameEntry`)
 *  - Clean records deduplicate on `(gender, normalizedEnglish, normalizedArabic)` keeping the
 *    highest historical authority tier (`anbiya > righteous_pre_islam > ashab > awliya > general_dictionary`)
 *    and preserving `roleTag`, `origin`, and `darulIftaVerified`
 *  - Rejected records (unprefixed `"Rahman"`/`"Khaliq"`, negative meanings, astrology tags,
 *    incomplete scripts) are quarantined to `dist/names/quarantined_names.json` with exact reason
 *    codes for scholar review — NEVER leaked into production outputs.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EN_ALPHABET, UR_ALPHABET } from '../../src/modules/tadabbur/names/constants/alphabets';
import { GOLDEN_SEED_NAMES } from '../../src/modules/tadabbur/names/data/goldenSeedNames';
import { normalizeNamesSearchText } from '../../src/modules/tadabbur/names/search/namesOfflineSearch';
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
import {
  HanafiNameAuditError,
  validateNameEntry,
} from '../../src/modules/tadabbur/names/validators/hanafiNameAuditLock';

export interface RawNameRecord {
  id?: string;
  gender?: string;
  arabic?: string;
  urdu?: string;
  english?: string;
  name?: string;
  phonetic?: string;
  meaning?: string | { en?: string; ur?: string };
  meaning_en?: string;
  meaning_ur?: string;
  firstLetterEn?: string;
  firstLetterUr?: string;
  tier?: string;
  roleTag?: string;
  role_tag?: string;
  origin?: string;
  isQuranic?: boolean | number | string;
  is_quranic?: boolean | number | string;
  quranReference?: string;
  quran_reference?: string;
  historicalNote?: { en?: string; ur?: string };
  historical_note_en?: string;
  historical_note_ur?: string;
  darulIftaVerified?: boolean | number | string;
  darul_ifta_verified?: boolean | number | string;
  citationLabel?: string;
  citation_label?: string;
  sourceCitation?: { bookOrAuthority?: string; url?: string };
  metadataTags?: string[] | string;
  tags?: string[] | string;
  source?: string;
}

export interface QuarantinedNameRecord {
  rawId: string;
  english: string;
  arabic: string;
  gender: string;
  source: string;
  code: string;
  field: string;
  reason: string;
  matchedToken?: string;
}

export interface ImportRawNamesOptions {
  /** Raw JSON/CSV records passed programmatically (e.g., unit tests or merged pipelines). */
  rawRecords?: readonly RawNameRecord[];
  /** Optional file paths to CSV or JSON datasets (`mdanok`, `moustaqim`, curated shards). */
  inputFiles?: readonly string[];
  /** Optional verified slug list (e.g., from Darul Ifta `fatwaqa.com`). */
  verifiedSlugs?: ReadonlySet<string> | readonly string[];
  /** Include bundled verified `GOLDEN_SEED_NAMES` as baseline (default: true). */
  includeGoldenSeed?: boolean;
  /** Output path for quarantined records (default: `dist/names/quarantined_names.json`). */
  quarantineOutPath?: string;
  /** Optional output path for normalized clean entries JSON. */
  cleanOutPath?: string;
  /** When false, skips writing files to disk (useful for pure in-memory pipelines). */
  writeArtifacts?: boolean;
}

export interface ImportRawNamesResult {
  entries: NameEntry[];
  quarantined: QuarantinedNameRecord[];
  stats: {
    totalProcessed: number;
    acceptedBeforeDedupe: number;
    dedupedCleanCount: number;
    quarantinedCount: number;
  };
}

const TIER_PRIORITY: Record<NameHistoricalTier, number> = {
  anbiya: 5,
  righteous_pre_islam: 4,
  ashab: 3,
  awliya: 2,
  general_dictionary: 1,
};

const VALID_TIERS = new Set<string>(NAME_HISTORICAL_TIERS);
const VALID_ROLES = new Set<string>(NAME_ROLE_TAGS);
const VALID_ORIGINS = new Set<string>(NAME_ORIGINS);
const VALID_EN_SET = new Set<string>(EN_ALPHABET);
const VALID_UR_SET = new Set<string>(UR_ALPHABET);

/**
 * RFC-4180 compliant CSV line/document parser supporting quoted fields & embedded commas.
 */
export function parseCsvRecords(csvText: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.replace(/^\uFEFF/, '').trim());
  const out: Record<string, string>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) {
        record[headers[c]] = rows[r][c] ?? '';
      }
    }
    out.push(record);
  }
  return out;
}

function parseBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    return v === '1' || v === 'true' || v === 'yes';
  }
  return false;
}

function normalizeGender(raw?: string): NameGender | null {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'boy' || v === 'male' || v === 'm' || v === 'boys') return 'boy';
  if (v === 'girl' || v === 'female' || v === 'f' || v === 'girls') return 'girl';
  return null;
}

function deriveSlug(gender: NameGender, english: string): string {
  const clean = english
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${gender}_${clean || 'unnamed'}`;
}

export function deriveFirstLetterEn(english: string): string {
  const cleaned = english
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase();
  const first = cleaned[0] ?? '';
  return VALID_EN_SET.has(first) ? first : '';
}

export function deriveFirstLetterUr(urduOrArabic: string): string {
  const trimmed = urduOrArabic
    .trim()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu, '');
  if (!trimmed) return '';
  let ch = trimmed[0];
  // Map Arabic script forms cleanly onto canonical 36-letter UR_ALPHABET
  if (ch === 'أ' || ch === 'إ' || ch === 'ٱ') ch = 'ا';
  else if (ch === 'ك') ch = 'ک';
  else if (ch === 'ي' || ch === 'ى' || ch === 'ے') ch = 'ی';
  else if (ch === 'ه' || ch === 'ة' || ch === 'ھ') ch = 'ہ';
  return VALID_UR_SET.has(ch) ? ch : '';
}

function normalizeTags(raw: string[] | string | undefined): string[] | undefined {
  if (!raw) return undefined;
  if (Array.isArray(raw)) {
    const cleaned = raw.map((t) => String(t).trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  const split = raw
    .split(/[;|,]/)
    .map((t) => t.trim())
    .filter(Boolean);
  return split.length > 0 ? split : undefined;
}

function normalizeRawToCandidate(
  raw: RawNameRecord,
  verifiedSlugSet: ReadonlySet<string>,
  defaultSource: string
): { candidate: NameEntry | null; error?: QuarantinedNameRecord } {
  const source = raw.source?.trim() || defaultSource;
  const english = (raw.english ?? raw.name ?? '').trim();
  const arabic = (raw.arabic ?? '').trim();
  const urdu = (raw.urdu ?? arabic).trim();
  const gender = normalizeGender(raw.gender);
  const rawId = raw.id?.trim() || (gender && english ? deriveSlug(gender, english) : '<missing_id>');

  if (!gender) {
    return {
      candidate: null,
      error: {
        rawId,
        english,
        arabic,
        gender: String(raw.gender ?? ''),
        source,
        code: 'INVALID_SCHEMA',
        field: 'gender',
        reason: `Unrecognized gender "${String(raw.gender ?? '')}"`,
      },
    };
  }

  const meaningEn =
    typeof raw.meaning === 'object' && raw.meaning !== null
      ? (raw.meaning.en ?? '').trim()
      : (raw.meaning_en ?? (typeof raw.meaning === 'string' ? raw.meaning : '')).trim();
  const meaningUr =
    typeof raw.meaning === 'object' && raw.meaning !== null
      ? (raw.meaning.ur ?? '').trim()
      : (raw.meaning_ur ?? '').trim();

  const tierRaw = (raw.tier ?? 'general_dictionary').trim().toLowerCase();
  const roleRaw = (raw.roleTag ?? raw.role_tag ?? 'none').trim().toLowerCase();
  const originRaw = (raw.origin ?? 'arabic').trim().toLowerCase();

  const firstLetterEn = (raw.firstLetterEn?.trim().toUpperCase() || deriveFirstLetterEn(english));
  const firstLetterUr = (raw.firstLetterUr?.trim() || deriveFirstLetterUr(urdu || arabic));

  const canonicalId = raw.id?.trim() || deriveSlug(gender, english);
  const isVerifiedBySlug =
    verifiedSlugSet.has(canonicalId.toLowerCase()) ||
    verifiedSlugSet.has(english.toLowerCase());

  const metadataTags = normalizeTags(raw.metadataTags ?? raw.tags);

  const histEn = raw.historicalNote?.en?.trim() ?? raw.historical_note_en?.trim();
  const histUr = raw.historicalNote?.ur?.trim() ?? raw.historical_note_ur?.trim();

  const candidate: NameEntry = {
    id: canonicalId,
    gender,
    arabic,
    urdu,
    english,
    phonetic: (raw.phonetic?.trim() || english),
    meaning: {
      en: meaningEn,
      ur: meaningUr,
    },
    firstLetterEn,
    firstLetterUr,
    tier: (VALID_TIERS.has(tierRaw) ? tierRaw : tierRaw) as NameHistoricalTier,
    roleTag: (VALID_ROLES.has(roleRaw) ? roleRaw : roleRaw) as NameRoleTag,
    origin: (VALID_ORIGINS.has(originRaw) ? originRaw : originRaw) as NameOrigin,
    isQuranic: parseBool(raw.isQuranic ?? raw.is_quranic),
    ...(raw.quranReference || raw.quran_reference
      ? { quranReference: (raw.quranReference ?? raw.quran_reference ?? '').trim() }
      : {}),
    ...(histEn || histUr
      ? { historicalNote: { en: histEn ?? '', ur: histUr ?? '' } }
      : {}),
    darulIftaVerified:
      parseBool(raw.darulIftaVerified ?? raw.darul_ifta_verified) || isVerifiedBySlug,
    ...(raw.citationLabel || raw.citation_label
      ? { citationLabel: (raw.citationLabel ?? raw.citation_label ?? '').trim() }
      : isVerifiedBySlug
        ? { citationLabel: 'Darul Ifta Ahlesunnat · Verified Naming Fatwa' }
        : {}),
    ...(raw.sourceCitation?.bookOrAuthority
      ? {
          sourceCitation: {
            bookOrAuthority: raw.sourceCitation.bookOrAuthority.trim(),
            url: raw.sourceCitation.url?.trim(),
          },
        }
      : {}),
    ...(metadataTags ? { metadataTags } : {}),
  };

  // Validate canonical UR_ALPHABET membership in addition to Hanafi Audit Lock
  if (!VALID_UR_SET.has(candidate.firstLetterUr)) {
    return {
      candidate: null,
      error: {
        rawId: candidate.id,
        english: candidate.english,
        arabic: candidate.arabic,
        gender: candidate.gender,
        source,
        code: 'INVALID_SCHEMA',
        field: 'firstLetterUr',
        reason: `Urdu first letter "${candidate.firstLetterUr}" is not in canonical 36-letter UR_ALPHABET`,
      },
    };
  }

  try {
    validateNameEntry(candidate);
    return { candidate };
  } catch (err: unknown) {
    if (err instanceof HanafiNameAuditError) {
      return {
        candidate: null,
        error: {
          rawId: candidate.id,
          english: candidate.english,
          arabic: candidate.arabic,
          gender: candidate.gender,
          source,
          code: err.code,
          field: err.field,
          reason: err.message,
          matchedToken: err.matchedToken,
        },
      };
    }
    return {
      candidate: null,
      error: {
        rawId: candidate.id,
        english: candidate.english,
        arabic: candidate.arabic,
        gender: candidate.gender,
        source,
        code: 'INVALID_SCHEMA',
        field: 'unknown',
        reason: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

/**
 * Merges two clean records sharing the same deduplication key `(gender, normalizedEnglish, normalizedArabic)`,
 * always retaining the highest authority tier and preserving roleTag, origin, and verified citations.
 */
function mergeDuplicateCleanEntries(existing: NameEntry, incoming: NameEntry): NameEntry {
  const existingPrio = TIER_PRIORITY[existing.tier];
  const incomingPrio = TIER_PRIORITY[incoming.tier];

  const primary = incomingPrio > existingPrio ? incoming : existing;
  const secondary = incomingPrio > existingPrio ? existing : incoming;

  const mergedRoleTag: NameRoleTag =
    primary.roleTag !== 'none' ? primary.roleTag : secondary.roleTag;
  const mergedOrigin: NameOrigin =
    primary.origin !== 'arabic' || secondary.origin === 'arabic'
      ? primary.origin
      : secondary.origin;

  return {
    ...primary,
    roleTag: mergedRoleTag,
    origin: mergedOrigin,
    isQuranic: primary.isQuranic || secondary.isQuranic,
    quranReference: primary.quranReference ?? secondary.quranReference,
    historicalNote: primary.historicalNote ?? secondary.historicalNote,
    darulIftaVerified: primary.darulIftaVerified || secondary.darulIftaVerified,
    citationLabel: primary.citationLabel ?? secondary.citationLabel,
    sourceCitation: primary.sourceCitation ?? secondary.sourceCitation,
  };
}

function loadRawRecordsFromFile(filePath: string): RawNameRecord[] {
  const abs = resolve(filePath);
  const content = readFileSync(abs, 'utf8');
  if (abs.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(content) as unknown;
    const rows = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' &&
          parsed !== null &&
          Array.isArray((parsed as { entries?: unknown[] }).entries)
        ? (parsed as { entries: RawNameRecord[] }).entries
        : [];
    return rows.map((row) => ({ ...(row as RawNameRecord), source: filePath }));
  }

  // CSV ingestion (e.g., mdanok/Arabic-Names male/female/Sahaba CSVs)
  const inferredGender = /female|girl/i.test(filePath)
    ? 'girl'
    : /male|boy/i.test(filePath)
      ? 'boy'
      : undefined;
  const inferredTier = /sahaba/i.test(filePath) ? 'ashab' : undefined;

  return parseCsvRecords(content).map((rec) => ({
    ...rec,
    gender: rec.gender || inferredGender,
    tier: rec.tier || inferredTier,
    source: filePath,
  }));
}

export function importRawNamesDatasets(
  options: ImportRawNamesOptions = {}
): ImportRawNamesResult {
  const includeGoldenSeed = options.includeGoldenSeed ?? true;
  const writeArtifacts = options.writeArtifacts ?? true;
  const verifiedSlugSet = new Set<string>(
    Array.from(options.verifiedSlugs ?? []).map((s) => s.trim().toLowerCase())
  );

  const allRaw: Array<{ record: RawNameRecord; source: string }> = [];

  if (includeGoldenSeed) {
    for (const seed of GOLDEN_SEED_NAMES) {
      allRaw.push({ record: seed, source: 'golden_seed' });
    }
  }

  for (const filePath of options.inputFiles ?? []) {
    if (!existsSync(filePath)) continue;
    const loaded = loadRawRecordsFromFile(filePath);
    for (const rec of loaded) {
      allRaw.push({ record: rec, source: filePath });
    }
  }

  for (const rec of options.rawRecords ?? []) {
    allRaw.push({ record: rec, source: rec.source ?? 'inline_input' });
  }

  const dedupeMap = new Map<string, NameEntry>();
  const quarantined: QuarantinedNameRecord[] = [];
  let acceptedBeforeDedupe = 0;

  for (const item of allRaw) {
    const { candidate, error } = normalizeRawToCandidate(
      item.record,
      verifiedSlugSet,
      item.source
    );
    if (!candidate || error) {
      if (error) quarantined.push(error);
      continue;
    }

    acceptedBeforeDedupe += 1;
    const dedupeKey = `${candidate.gender}::${normalizeNamesSearchText(candidate.english)}::${normalizeNamesSearchText(candidate.arabic)}`;
    const prev = dedupeMap.get(dedupeKey);
    if (prev) {
      dedupeMap.set(dedupeKey, mergeDuplicateCleanEntries(prev, candidate));
    } else {
      dedupeMap.set(dedupeKey, candidate);
    }
  }

  // Ensure canonical ID uniqueness across the entire output corpus
  const seenIds = new Set<string>();
  const entries: NameEntry[] = [];
  for (const entry of dedupeMap.values()) {
    let finalId = entry.id;
    let suffix = 2;
    while (seenIds.has(finalId)) {
      finalId = `${entry.id}_${suffix++}`;
    }
    seenIds.add(finalId);
    entries.push(finalId === entry.id ? entry : { ...entry, id: finalId });
  }

  // Deterministic ordering: highest authority tier first, then English alphabetical, then id
  entries.sort((a, b) => {
    const tierDiff = TIER_PRIORITY[b.tier] - TIER_PRIORITY[a.tier];
    if (tierDiff !== 0) return tierDiff;
    const enDiff = a.english.localeCompare(b.english);
    if (enDiff !== 0) return enDiff;
    return a.id.localeCompare(b.id);
  });

  if (writeArtifacts) {
    const quarantinePath = resolve(
      options.quarantineOutPath ?? 'dist/names/quarantined_names.json'
    );
    mkdirSync(dirname(quarantinePath), { recursive: true });
    writeFileSync(
      quarantinePath,
      JSON.stringify(
        {
          generatedAtIso: new Date().toISOString(),
          quarantinedCount: quarantined.length,
          records: quarantined,
        },
        null,
        2
      ),
      'utf8'
    );

    if (options.cleanOutPath) {
      const cleanPath = resolve(options.cleanOutPath);
      mkdirSync(dirname(cleanPath), { recursive: true });
      writeFileSync(cleanPath, JSON.stringify(entries, null, 2), 'utf8');
    }
  }

  return {
    entries,
    quarantined,
    stats: {
      totalProcessed: allRaw.length,
      acceptedBeforeDedupe,
      dedupedCleanCount: entries.length,
      quarantinedCount: quarantined.length,
    },
  };
}

// CLI Entrypoint
const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const args = process.argv.slice(2);
  const inputFiles: string[] = [];
  let quarantineOutPath = 'dist/names/quarantined_names.json';
  let cleanOutPath = 'dist/names/clean_names_normalized.json';
  const verifiedSlugs: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--input' && args[i + 1]) {
      inputFiles.push(args[++i]);
    } else if (arg === '--quarantine-out' && args[i + 1]) {
      quarantineOutPath = args[++i];
    } else if (arg === '--clean-out' && args[i + 1]) {
      cleanOutPath = args[++i];
    } else if (arg === '--verified-slugs' && args[i + 1]) {
      const slugFile = resolve(args[++i]);
      if (existsSync(slugFile)) {
        const text = readFileSync(slugFile, 'utf8');
        for (const line of text.split(/\r?\n/)) {
          if (line.trim()) verifiedSlugs.push(line.trim());
        }
      }
    }
  }

  const res = importRawNamesDatasets({
    inputFiles,
    verifiedSlugs,
    quarantineOutPath,
    cleanOutPath,
    writeArtifacts: true,
  });

  console.log(
    `[importRawNamesDatasets] Processed ${res.stats.totalProcessed} raw rows -> ${res.stats.dedupedCleanCount} clean audited entries, ${res.stats.quarantinedCount} quarantined -> ${quarantineOutPath}`
  );
}
