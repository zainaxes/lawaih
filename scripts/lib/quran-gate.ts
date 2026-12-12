/**
 * Lawaih Global 13-Language Strictly Ahl-us-Sunnah Quran R2 Ingestion Pipeline
 * Automated 6,236-Ayah, Surah Coverage, Aqeedah Checksum & SHA-256 Gate
 * (`scripts/lib/quran-gate.ts`)
 */

import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import {
  getEditionCanonicalId,
  getEditionR2BucketPrefix,
  type VerifiedGlobalQuranEdition,
  type VerifiedSpa5kEdition,
  type VerifiedTanzilEdition,
} from '../config/quran-verified-registry';
import {
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  EXPECTED_TOTAL_AYAHS,
} from '../quran/constants/hanafiSajdahSet';

export interface ParsedEditionSurahs {
  surahs: Map<number, Record<string, string>>;
  totalSurahs: number;
  totalEntries: number;
}

export interface AqeedahGateRule {
  readonly verseKey: '20:5';
  readonly expectedSubstring: string;
  readonly description: string;
}

/**
 * Live Aqeedah Checksum Gate on Surah Ta-Ha 20:5 preventing silent upstream
 * edition swaps toward anthropomorphic / non-Sunni translations.
 */
export const AQEEDAH_20_5_CHECKSUMS: Readonly<Record<string, AqeedahGateRule>> = Object.freeze({
  'ru.kalam': {
    verseKey: '20:5',
    expectedSubstring: 'возвышением овладения и власти',
    description: 'Kalam Sharif (DUM RT) Maturidi non-anthropomorphic 20:5',
  },
  'uz.sodik': {
    verseKey: '20:5',
    expectedSubstring: 'шакли ҳам йўқ',
    description: 'Tafsiri Hilol (Shaykh Muhammad Sadiq) Maturidi 20:5',
  },
  'bs.korkut': {
    verseKey: '20:5',
    expectedSubstring: 'upravlja svemirom',
    description: 'Besim Korkut Bosnian Maturidi 20:5',
  },
  'tr.yazir': {
    verseKey: '20:5',
    expectedSubstring: 'hakim oldu',
    description: 'Elmalılı Hamdi Yazır Hanafi/Maturidi 20:5',
  },
  'id.jalalayn': {
    verseKey: '20:5',
    expectedSubstring: 'berkuasa',
    description: "Tafsir al-Jalalayn Indonesian Ash'ari 20:5",
  },
});

export interface AqeedahGateResult {
  passed: boolean;
  verse20_5Preview: string;
  checkedRule: string | null;
  error?: string;
}

export interface GzippedPackResult {
  surah: number;
  gzBuffer: Buffer;
  bytesGz: number;
  sha256: string;
}

/**
 * Parses and strictly validates a Tanzil.net pipe-delimited UTF-8 translation/tafsir file:
 *  - Ignores blank lines and lines starting with `#`
 *  - Rejects invalid UTF-8 (`\uFFFD`), malformed rows, empty text, out-of-bounds keys, duplicates
 *  - Enforces EXACTLY 6,236 ayahs across all 114 Surahs matching canonical counts
 */
export function parseAndValidateTanzilText(
  edition: VerifiedTanzilEdition,
  rawText: string
): ParsedEditionSurahs {
  const id = edition.editionId;
  if (!rawText || typeof rawText !== 'string') {
    throw new Error(`[Tanzil Gate FAIL] ${id}: empty response body.`);
  }

  if (rawText.includes('\uFFFD')) {
    throw new Error(
      `[Tanzil Gate FAIL] ${id}: invalid UTF-8 replacement character (\\uFFFD) detected.`
    );
  }

  const surahs = new Map<number, Record<string, string>>();
  const seenKeys = new Set<string>();
  const lines = rawText.replace(/^\uFEFF/, '').split(/\r?\n/);

  let totalEntries = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const firstPipe = line.indexOf('|');
    const secondPipe = firstPipe >= 0 ? line.indexOf('|', firstPipe + 1) : -1;
    if (firstPipe < 0 || secondPipe < 0) {
      throw new Error(
        `[Tanzil Gate FAIL] ${id}: malformed pipe-delimited line #${i + 1}: "${trimmed.slice(0, 80)}".`
      );
    }

    const surahStr = line.slice(0, firstPipe).trim();
    const ayahStr = line.slice(firstPipe + 1, secondPipe).trim();
    const text = line.slice(secondPipe + 1).trim();

    const surah = Number.parseInt(surahStr, 10);
    const ayah = Number.parseInt(ayahStr, 10);

    if (
      !Number.isInteger(surah) ||
      !Number.isInteger(ayah) ||
      surah < 1 ||
      surah > EXPECTED_SURAH_COUNT
    ) {
      throw new Error(
        `[Tanzil Gate FAIL] ${id}: invalid surah/ayah coordinates "${surahStr}|${ayahStr}" at line #${i + 1}.`
      );
    }

    const maxAyahs = EXPECTED_SURAH_AYAH_COUNTS[surah];
    if (ayah < 1 || ayah > maxAyahs) {
      throw new Error(
        `[Tanzil Gate FAIL] ${id}: out-of-bounds ayah ${surah}:${ayah} (max ${maxAyahs}) at line #${i + 1}.`
      );
    }

    if (!text) {
      throw new Error(`[Tanzil Gate FAIL] ${id}: empty ayah text at ${surah}:${ayah}.`);
    }

    const verseKey = `${surah}:${ayah}`;
    if (seenKeys.has(verseKey)) {
      throw new Error(`[Tanzil Gate FAIL] ${id}: duplicate verse key ${verseKey}.`);
    }
    seenKeys.add(verseKey);

    let surahMap = surahs.get(surah);
    if (!surahMap) {
      surahMap = {};
      surahs.set(surah, surahMap);
    }
    surahMap[String(ayah)] = text;
    totalEntries += 1;
  }

  if (surahs.size !== EXPECTED_SURAH_COUNT) {
    throw new Error(
      `[Tanzil Gate FAIL] ${id}: expected exactly ${EXPECTED_SURAH_COUNT} Surahs, got ${surahs.size}.`
    );
  }

  if (totalEntries !== EXPECTED_TOTAL_AYAHS) {
    throw new Error(
      `[Tanzil Gate FAIL] ${id}: expected exactly ${EXPECTED_TOTAL_AYAHS} ayahs, got ${totalEntries}.`
    );
  }

  // Verify every single Surah 1..114 has every exact ayah 1..N
  for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
    const surahMap = surahs.get(s);
    const expectedCount = EXPECTED_SURAH_AYAH_COUNTS[s];
    const actualCount = surahMap ? Object.keys(surahMap).length : 0;
    if (actualCount !== expectedCount) {
      throw new Error(
        `[Tanzil Gate FAIL] ${id}: Surah ${s} expected ${expectedCount} ayahs, got ${actualCount}.`
      );
    }
  }

  return {
    surahs,
    totalSurahs: surahs.size,
    totalEntries,
  };
}

export interface Spa5kRawAyahRow {
  surah?: number;
  ayah?: number;
  text?: string;
}

/**
 * Normalizes both Arabic (`Array<Row>`) and English (`{ ayahs: Array<Row> }`)
 * `spa5k/tafsir_api@v1.2.3` Surah JSON responses into a clean ayah map.
 */
export function normalizeSpa5kSurahPayload(
  edition: VerifiedSpa5kEdition,
  surahNumber: number,
  raw: unknown
): Record<string, string> {
  const rows: Spa5kRawAyahRow[] = Array.isArray(raw)
    ? (raw as Spa5kRawAyahRow[])
    : Array.isArray((raw as { ayahs?: unknown })?.ayahs)
      ? ((raw as { ayahs: Spa5kRawAyahRow[] }).ayahs)
      : [];

  const maxAyahs = EXPECTED_SURAH_AYAH_COUNTS[surahNumber];
  const ayahMap: Record<string, string> = {};

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const ayahNum = Number(row.ayah);
    if (!Number.isInteger(ayahNum) || ayahNum < 1 || ayahNum > maxAyahs) {
      continue;
    }

    const rawText = typeof row.text === 'string' ? row.text.trim() : '';
    if (!rawText) {
      // Sparse empty ayahs (especially in Asbab al-Nuzul) are omitted cleanly
      continue;
    }

    if (rawText.includes('\uFFFD')) {
      throw new Error(
        `[spa5k Gate FAIL] ${edition.slug} Surah ${surahNumber}:${ayahNum}: invalid UTF-8 replacement character (\\uFFFD) detected.`
      );
    }

    const key = String(ayahNum);
    if (ayahMap[key]) {
      // If upstream splits a single ayah commentary across two records, preserve both cleanly
      if (ayahMap[key] !== rawText) {
        ayahMap[key] = `${ayahMap[key]}\n\n${rawText}`;
      }
    } else {
      ayahMap[key] = rawText;
    }
  }

  return ayahMap;
}

/**
 * Validates that all 114 Surah payloads were fetched cleanly for a `spa5k` edition
 * and counts total non-empty entries across all 114 Surahs.
 */
export function validateSpa5kEditionSurahs(
  edition: VerifiedSpa5kEdition,
  surahs: Map<number, Record<string, string>>
): ParsedEditionSurahs {
  if (surahs.size !== EXPECTED_SURAH_COUNT) {
    throw new Error(
      `[spa5k Gate FAIL] ${edition.slug}: expected all ${EXPECTED_SURAH_COUNT} Surah JSONs fetched, got ${surahs.size}.`
    );
  }

  let totalEntries = 0;
  for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
    const map = surahs.get(s);
    if (!map) {
      throw new Error(
        `[spa5k Gate FAIL] ${edition.slug}: missing Surah ${s} payload.`
      );
    }
    const entriesInSurah = Object.keys(map).length;
    totalEntries += entriesInSurah;
  }

  if (totalEntries === 0) {
    throw new Error(
      `[spa5k Gate FAIL] ${edition.slug}: zero non-empty entries found across all 114 Surahs.`
    );
  }

  return {
    surahs,
    totalSurahs: surahs.size,
    totalEntries,
  };
}

/**
 * Live Aqeedah Checksum Gate on Surah Ta-Ha 20:5.
 * Verifies 20:5 exists for all translations & core Tafsirs, and asserts expected
 * verified wording on monitored editions to catch silent upstream swaps.
 */
export function runAqeedahChecksumGate(
  edition: VerifiedGlobalQuranEdition,
  surahs: Map<number, Record<string, string>>
): AqeedahGateResult {
  const id = getEditionCanonicalId(edition);
  const surah20 = surahs.get(20);
  const verse20_5 = surah20?.['5']?.trim() ?? '';

  // Asbab al-Nuzul is sparse (not every verse has an occasion of revelation)
  if (edition.type === 'asbab') {
    return {
      passed: true,
      verse20_5Preview: verse20_5 ? verse20_5.slice(0, 90) : '(sparse asbab edition)',
      checkedRule: 'asbab-sparse-exempt',
    };
  }

  if (!verse20_5) {
    return {
      passed: false,
      verse20_5Preview: '',
      checkedRule: '20:5-presence',
      error: `[Aqeedah Gate FAIL] ${id}: Surah 20:5 is missing or empty.`,
    };
  }

  const rule = AQEEDAH_20_5_CHECKSUMS[id];
  if (!rule) {
    return {
      passed: true,
      verse20_5Preview: verse20_5.slice(0, 90),
      checkedRule: '20:5-presence-verified',
    };
  }

  const normalizedActual = verse20_5.toLocaleLowerCase();
  const normalizedExpected = rule.expectedSubstring.toLocaleLowerCase();

  if (!normalizedActual.includes(normalizedExpected)) {
    return {
      passed: false,
      verse20_5Preview: verse20_5.slice(0, 120),
      checkedRule: rule.description,
      error:
        `[Aqeedah Gate FAIL] ${id}: Surah 20:5 failed checksum ("${rule.expectedSubstring}" not found in "${verse20_5.slice(0, 140)}"). Upstream edition may have been swapped!`,
    };
  }

  return {
    passed: true,
    verse20_5Preview: verse20_5.slice(0, 90),
    checkedRule: rule.description,
  };
}

/**
 * Serializes a single normalized Surah payload and compresses with gzip level 9 + SHA-256 digest.
 */
export function gzipSurahPackWithSha256(
  edition: VerifiedGlobalQuranEdition,
  surah: number,
  ayahs: Record<string, string>
): GzippedPackResult {
  const canonicalId = getEditionCanonicalId(edition);
  const bucketPrefix = getEditionR2BucketPrefix(edition);
  const payload =
    bucketPrefix === 'translations'
      ? {
          editionId: canonicalId,
          lang: edition.lang,
          surah,
          ayahs,
        }
      : {
          slug: canonicalId,
          lang: edition.lang,
          surah,
          ayahs,
        };

  const jsonBuffer = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzBuffer = gzipSync(jsonBuffer, { level: 9 });
  const sha256 = createHash('sha256').update(gzBuffer).digest('hex');

  return {
    surah,
    gzBuffer,
    bytesGz: gzBuffer.byteLength,
    sha256,
  };
}
