/**
 * Lawaih Tadabbur — 25,000+ Verified Muslim Baby Names Production Release Gate Auditor
 * (`scripts/names/audit25kReleaseGate.ts`)
 *
 * Hard-fails (non-zero exit in CLI / `passed: false` programmatically) if ANY
 * invariant is violated across the compiled D1 SQL chunks, R2 Core Pack, or
 * Truth Audit Report.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { EN_ALPHABET } from '../../src/modules/tadabbur/names/constants/alphabets';
import type {
  NameGender,
  NameHistoricalTier,
  NameOrigin,
  NameRoleTag,
} from '../../src/modules/tadabbur/names/types/names.types';
import {
  CORE_MIN_DARUL_IFTA_VERIFIED,
  CORE_PACK_MAX_GZIP_BYTES,
  CORE_PACK_TARGET_COUNT,
  D1_MIN_BOYS,
  D1_MIN_GIRLS,
  D1_MIN_TOTAL_NAMES,
  type SerializedCoreEntry,
} from './ingest25kNamesPipeline';
import {
  VALID_MEANING_SOURCES,
  type MeaningProvenanceSource,
  type NamesCoreManifest,
  type TruthAuditReport,
} from './types/pipeline.types';
import {
  isDisobedientAasiyahScript,
  isUnprefixedAllahExclusive,
  normalizeLatin,
  verifyTrueMeaningLock,
} from './verifyTrueMeaningLock';

/**
 * All 33 canonical Urdu name-starting letters (excludes retroflex `ٹ / ڈ / ڑ`
 * which do not start classical Arabic/Persian/Turkish Islamic names).
 */
export const CANONICAL_URDU_NAME_LETTERS: readonly string[] = [
  'آ',
  'ا',
  'ب',
  'پ',
  'ت',
  'ث',
  'ج',
  'چ',
  'ح',
  'خ',
  'د',
  'ذ',
  'ر',
  'ز',
  'ژ',
  'س',
  'ش',
  'ص',
  'ض',
  'ط',
  'ظ',
  'ع',
  'غ',
  'ف',
  'ق',
  'ک',
  'گ',
  'ل',
  'م',
  'ن',
  'و',
  'ہ',
  'ی',
] as const;

export interface ReleaseGateAuditResult {
  passed: boolean;
  distDir: string;
  d1TotalRows: number;
  d1BoysCount: number;
  d1GirlsCount: number;
  d1ChunkCount: number;
  coreCount: number;
  coreGzipBytes: number;
  coreDarulIftaVerifiedCount: number;
  enLettersCoveredCount: number;
  urCanonicalLettersCoveredCount: number;
  errors: string[];
}

/**
 * Parses SQL VALUES(...) tuples produced by `buildD1InsertSql`.
 */
function parseSqlValuesTuple(valuesContent: string): (string | number | null)[] {
  const result: (string | number | null)[] = [];
  let i = 0;
  const len = valuesContent.length;

  while (i < len) {
    while (i < len && /[\s,]/.test(valuesContent[i])) i += 1;
    if (i >= len) break;

    if (valuesContent[i] === "'") {
      i += 1;
      let str = '';
      while (i < len) {
        if (valuesContent[i] === "'" && valuesContent[i + 1] === "'") {
          str += "'";
          i += 2;
        } else if (valuesContent[i] === "'") {
          i += 1;
          break;
        } else {
          str += valuesContent[i];
          i += 1;
        }
      }
      result.push(str);
    } else {
      let token = '';
      while (i < len && valuesContent[i] !== ',') {
        token += valuesContent[i];
        i += 1;
      }
      const trimmed = token.trim();
      if (trimmed.toUpperCase() === 'NULL') {
        result.push(null);
      } else if (/^-?\d+$/.test(trimmed)) {
        result.push(Number(trimmed));
      } else {
        result.push(trimmed);
      }
    }
  }

  return result;
}

/**
 * Audits all compiled D1 SQL chunks, R2 Core Pack artifacts, and Truth Audit Report.
 */
export function audit25kReleaseGate(
  distDirInput?: string
): ReleaseGateAuditResult {
  const distDir = path.resolve(
    distDirInput ?? path.join(process.cwd(), 'dist', 'names')
  );
  const errors: string[] = [];

  const coreJsonPath = path.join(distDir, 'names_core_v1.json');
  const coreGzPath = path.join(distDir, 'names_core_v1.json.gz');
  const manifestPath = path.join(distDir, 'names_core_manifest.json');
  const reportPath = path.join(distDir, 'truth_audit_report.json');
  const quarantinePath = path.join(distDir, 'quarantined_names.json');

  for (const required of [
    coreJsonPath,
    coreGzPath,
    manifestPath,
    reportPath,
    quarantinePath,
  ]) {
    if (!fs.existsSync(required)) {
      errors.push(`Missing required artifact: ${path.basename(required)}`);
    }
  }

  const d1Files = fs.existsSync(distDir)
    ? fs
        .readdirSync(distDir)
        .filter((f) => /^d1_seed_\d+\.sql$/.test(f))
        .sort()
    : [];

  if (d1Files.length === 0) {
    errors.push('No D1 SQL seed chunk files (`d1_seed_*.sql`) found.');
  }

  if (errors.length > 0) {
    return {
      passed: false,
      distDir,
      d1TotalRows: 0,
      d1BoysCount: 0,
      d1GirlsCount: 0,
      d1ChunkCount: d1Files.length,
      coreCount: 0,
      coreGzipBytes: 0,
      coreDarulIftaVerifiedCount: 0,
      enLettersCoveredCount: 0,
      urCanonicalLettersCoveredCount: 0,
      errors,
    };
  }

  // ================= 1. AUDIT D1 SQL CHUNKS =================
  let d1TotalRows = 0;
  let d1BoysCount = 0;
  let d1GirlsCount = 0;
  const seenD1Ids = new Set<string>();
  const d1Tier1To4Ids = new Set<string>();
  const d1SpecialRoleIds = new Set<string>();
  const d1EnLetters = new Set<string>();
  const d1UrLetters = new Set<string>();
  let d1RowFailureCount = 0;

  for (let idx = 0; idx < d1Files.length; idx += 1) {
    const filename = d1Files[idx];
    const content = fs.readFileSync(path.join(distDir, filename), 'utf8');
    const lines = content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('--'));

    if (idx === d1Files.length - 1) {
      const lastLine = lines[lines.length - 1];
      if (lastLine !== `INSERT INTO names_fts(names_fts) VALUES('rebuild');`) {
        errors.push(
          `Final D1 SQL chunk (${filename}) must end with INSERT INTO names_fts(names_fts) VALUES('rebuild');`
        );
      }
    }

    for (const line of lines) {
      if (line.startsWith('INSERT INTO names_fts')) continue;
      const match = line.match(
        /^INSERT OR REPLACE INTO names_entries \([^)]+\) VALUES \((.+)\);$/
      );
      if (!match) {
        errors.push(`Unrecognized SQL statement in ${filename}: ${line.slice(0, 80)}`);
        continue;
      }

      const cols = parseSqlValuesTuple(match[1]);
      if (cols.length !== 22) {
        errors.push(
          `Expected 22 D1 columns in ${filename}, got ${cols.length} for row ${String(cols[0])}`
        );
        continue;
      }

      const id = String(cols[0] ?? '');
      const gender = String(cols[1] ?? '') as NameGender;
      const arabic = String(cols[2] ?? '');
      const urdu = String(cols[4] ?? '');
      const english = String(cols[5] ?? '');
      const meaningEn = String(cols[7] ?? '');
      const meaningUr = String(cols[8] ?? '');
      const firstLetterEn = String(cols[9] ?? '');
      const firstLetterUr = String(cols[10] ?? '');
      const tier = String(cols[11] ?? '') as NameHistoricalTier;
      const roleTag = String(cols[12] ?? '') as NameRoleTag;
      const origin = String(cols[13] ?? '') as NameOrigin;
      const historicalNoteEn = cols[16] ? String(cols[16]) : undefined;
      const citationLabel = cols[19] ? String(cols[19]) : undefined;

      d1TotalRows += 1;
      if (gender === 'boy') d1BoysCount += 1;
      if (gender === 'girl') d1GirlsCount += 1;
      if (seenD1Ids.has(id)) {
        errors.push(`Duplicate D1 primary key id detected: "${id}"`);
      }
      seenD1Ids.add(id);

      if (tier !== 'general_dictionary') d1Tier1To4Ids.add(id);
      if (roleTag !== 'none') d1SpecialRoleIds.add(id);
      d1EnLetters.add(firstLetterEn);
      d1UrLetters.add(firstLetterUr);

      // Re-run Truth Lock on every single D1 SQL row
      const check = verifyTrueMeaningLock({
        id,
        gender,
        english,
        arabic,
        urdu,
        meaningEn,
        meaningUr,
        meaningSource: 'arabic_lexicon',
        tier,
        roleTag,
        origin,
        shortBioEn: historicalNoteEn,
        citationLabel,
      });

      if (!check.passed) {
        d1RowFailureCount += 1;
        if (d1RowFailureCount <= 10) {
          errors.push(
            `D1 truth-gate failure on "${english}" (${id}): ${check.reasons.join(', ')}`
          );
        }
      }

      // Explicit anti-leak checks
      if (
        isUnprefixedAllahExclusive(english, arabic) ||
        isDisobedientAasiyahScript(arabic, urdu) ||
        normalizeLatin(english) === 'yazeed' ||
        normalizeLatin(english) === 'yazid'
      ) {
        errors.push(`Quarantined name leaked into D1 SQL: "${english}" (${arabic})`);
      }
    }
  }

  if (d1RowFailureCount > 10) {
    errors.push(`Total D1 truth-gate row failures: ${d1RowFailureCount}`);
  }
  if (d1TotalRows < D1_MIN_TOTAL_NAMES) {
    errors.push(
      `D1 total verified rows ${d1TotalRows} < required minimum ${D1_MIN_TOTAL_NAMES}.`
    );
  }
  if (d1BoysCount < D1_MIN_BOYS) {
    errors.push(
      `D1 Boys count ${d1BoysCount} < required minimum ${D1_MIN_BOYS}.`
    );
  }
  if (d1GirlsCount < D1_MIN_GIRLS) {
    errors.push(
      `D1 Girls count ${d1GirlsCount} < required minimum ${D1_MIN_GIRLS}.`
    );
  }

  // Alphabet coverage checks
  const missingEnLetters = EN_ALPHABET.filter((l) => !d1EnLetters.has(l));
  if (missingEnLetters.length > 0) {
    errors.push(`Missing English A-Z coverage in D1: ${missingEnLetters.join(', ')}`);
  }
  const missingUrLetters = CANONICAL_URDU_NAME_LETTERS.filter(
    (l) => !d1UrLetters.has(l)
  );
  if (missingUrLetters.length > 0) {
    errors.push(
      `Missing canonical Urdu letter coverage in D1: ${missingUrLetters.join(', ')}`
    );
  }

  // ================= 2. AUDIT R2 CORE PACK + GZIP + MANIFEST =================
  const rawCoreBuf = fs.readFileSync(coreJsonPath);
  const gzCoreBuf = fs.readFileSync(coreGzPath);
  const manifest = JSON.parse(
    fs.readFileSync(manifestPath, 'utf8')
  ) as NamesCoreManifest;
  const report = JSON.parse(
    fs.readFileSync(reportPath, 'utf8')
  ) as TruthAuditReport;

  if (gzCoreBuf.byteLength > CORE_PACK_MAX_GZIP_BYTES) {
    errors.push(
      `R2 Core Pack gzip size ${gzCoreBuf.byteLength} bytes exceeds 750 KB (${CORE_PACK_MAX_GZIP_BYTES} bytes).`
    );
  }

  const decompressed = gunzipSync(gzCoreBuf);
  if (!decompressed.equals(rawCoreBuf)) {
    errors.push('names_core_v1.json.gz does not decompress identically to names_core_v1.json.');
  }

  const actualShaJson = createHash('sha256').update(rawCoreBuf).digest('hex');
  const actualShaGz = createHash('sha256').update(gzCoreBuf).digest('hex');
  if (manifest.sha256Json !== actualShaJson) {
    errors.push('Manifest sha256Json mismatch.');
  }
  if (manifest.sha256Gzip !== actualShaGz) {
    errors.push('Manifest sha256Gzip mismatch.');
  }

  const coreParsed = JSON.parse(rawCoreBuf.toString('utf8')) as {
    schemaVersion: string;
    entries: SerializedCoreEntry[];
  };
  const coreEntries = Array.isArray(coreParsed?.entries) ? coreParsed.entries : [];
  if (coreEntries.length !== CORE_PACK_TARGET_COUNT) {
    errors.push(
      `R2 Core Pack count must be strictly ${CORE_PACK_TARGET_COUNT}, got ${coreEntries.length}.`
    );
  }

  const coreIds = new Set<string>();
  let coreDarulIftaVerifiedCount = 0;
  let coreFailureCount = 0;

  for (const entry of coreEntries) {
    coreIds.add(entry.id);
    if (entry.darulIftaVerified) coreDarulIftaVerifiedCount += 1;

    if (
      !VALID_MEANING_SOURCES.includes(
        entry.meaningSource as MeaningProvenanceSource
      )
    ) {
      coreFailureCount += 1;
      if (coreFailureCount <= 10) {
        errors.push(
          `R2 Core entry "${entry.english}" missing valid meaningSource ("${String(entry.meaningSource)}").`
        );
      }
      continue;
    }

    const check = verifyTrueMeaningLock({
      id: entry.id,
      gender: entry.gender,
      english: entry.english,
      arabic: entry.arabic,
      urdu: entry.urdu,
      meaningEn: entry.meaning?.en ?? '',
      meaningUr: entry.meaning?.ur ?? '',
      meaningSource: entry.meaningSource,
      tier: entry.tier,
      roleTag: entry.roleTag,
      origin: entry.origin,
      shortBioEn: entry.historicalNote?.en,
      citationLabel: entry.citationLabel,
    });

    if (!check.passed) {
      coreFailureCount += 1;
      if (coreFailureCount <= 10) {
        errors.push(
          `R2 Core truth-gate failure on "${entry.english}": ${check.reasons.join(', ')}`
        );
      }
    }
  }

  if (coreDarulIftaVerifiedCount < CORE_MIN_DARUL_IFTA_VERIFIED) {
    errors.push(
      `R2 Core Darul Ifta verified count ${coreDarulIftaVerifiedCount} < required minimum ${CORE_MIN_DARUL_IFTA_VERIFIED}.`
    );
  }

  // Verify 100% of Tiers 1-4 and Scholars/Commanders/Traders made it into Core Pack
  for (const id of d1Tier1To4Ids) {
    if (!coreIds.has(id)) {
      errors.push(`Tier 1-4 record "${id}" is missing from R2 Core Pack.`);
    }
  }
  for (const id of d1SpecialRoleIds) {
    if (!coreIds.has(id)) {
      errors.push(`Special role (Scholar/Commander/Trader) "${id}" is missing from R2 Core Pack.`);
    }
  }

  // ================= 3. AUDIT REPORT CONSISTENCY =================
  const provenanceSum = Object.values(report.byMeaningSource ?? {}).reduce(
    (acc, n) => acc + Number(n || 0),
    0
  );
  if (report.totalVerifiedD1 !== d1TotalRows) {
    errors.push(
      `Report totalVerifiedD1 (${report.totalVerifiedD1}) !== parsed D1 SQL rows (${d1TotalRows}).`
    );
  }
  if (provenanceSum !== d1TotalRows) {
    errors.push(
      `Provenance source sum (${provenanceSum}) !== D1 total rows (${d1TotalRows}).`
    );
  }
  if (report.meaningCoveragePct !== 100) {
    errors.push(`Expected 100% meaning coverage, got ${report.meaningCoveragePct}%.`);
  }

  const urCanonicalCovered = CANONICAL_URDU_NAME_LETTERS.filter((l) =>
    d1UrLetters.has(l)
  ).length;

  return {
    passed: errors.length === 0,
    distDir,
    d1TotalRows,
    d1BoysCount,
    d1GirlsCount,
    d1ChunkCount: d1Files.length,
    coreCount: coreEntries.length,
    coreGzipBytes: gzCoreBuf.byteLength,
    coreDarulIftaVerifiedCount,
    enLettersCoveredCount: EN_ALPHABET.filter((l) => d1EnLetters.has(l)).length,
    urCanonicalLettersCoveredCount: urCanonicalCovered,
    errors,
  };
}

// CLI Entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const result = audit25kReleaseGate();
  if (!result.passed) {
    console.error('[Names 25K Release Gate] FAILED with errors:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `[Names 25K Release Gate] PASSED | D1: ${result.d1TotalRows} (Boys: ${result.d1BoysCount}, Girls: ${result.d1GirlsCount}) | ` +
      `Chunks: ${result.d1ChunkCount} | Core: ${result.coreCount} (${(
        result.coreGzipBytes / 1024
      ).toFixed(1)} KB gz, Darul Ifta: ${result.coreDarulIftaVerifiedCount}) | ` +
      `EN A-Z: ${result.enLettersCoveredCount}/26 | UR Canonical: ${result.urCanonicalLettersCoveredCount}/${CANONICAL_URDU_NAME_LETTERS.length}`
  );
}
