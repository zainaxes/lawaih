/**
 * Lawaih Tadabbur — Quran Pillar Phase 1
 * Automated 6,236-Ayah Integrity, SHA-256 Manifest & R2 Readiness Audit CLI
 * (`scripts/quran/auditQuranCoreR2.ts`)
 *
 * Hard-fails immediately if ANY invariant is violated:
 *  - Missing or tampered SHA-256 on any of the 114 core packs or Qari segment packs
 *  - Surah count !== 114 or Ayah count !== 6,236 or mismatch with EXPECTED_SURAH_AYAH_COUNTS
 *  - Hanafi Sajdah count !== 14, or `38:24` not marked, or `22:77` falsely marked
 *  - Empty `textUthmani`, `textIndopak`, `translationUr`, `translationEn`, or `words.length < 1`
 *  - Any unattributed WBW translation/meaning/gloss field leaked on any word token
 *  - Any external HTTP/HTTPS/CDN URL inside any emitted R2 pack
 *  - Any Surah core pack > 250 KB (256,000 bytes) gzipped
 *  - Any non-monotonic Qari audio segment (`endMs <= startMs`, `startMs < 0`, `wordPos < 1`)
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type {
  QuranAudioSegmentPack,
  QuranCoreSurahPack,
  QuranR2Manifest,
} from '../../src/modules/tadabbur/quran/types/r2QuranPack.types';
import {
  EXPECTED_HANAFI_SAJDAH_COUNT,
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  EXPECTED_TOTAL_AYAHS,
  HANAFI_SAJDAH_KEYS,
  MAX_CORE_SURAH_GZIP_BYTES,
  NON_HANAFI_EXCLUDED_SAJDAH_KEYS,
  padSurahNumber,
} from './constants/hanafiSajdahSet';

const FORBIDDEN_EXTERNAL_URL_RE =
  /(https?:\/\/|quran\.com|everyayah\.com|jsdelivr\.net|tarteel\.ai)/i;

const ALLOWED_WORD_TOKEN_KEYS = new Set<string>([
  'position',
  'location',
  'textUthmani',
  'textIndopak',
  'lineIndopak15',
]);

const FORBIDDEN_WBW_FIELDS = new Set<string>([
  'meaning',
  'translation',
  'translations',
  'gloss',
  'transliteration',
  'meaningEn',
  'meaningUr',
  'meaning_en',
  'meaning_ur',
  'word_translation',
]);

export interface QuranCoreAuditResult {
  passed: boolean;
  outDir: string;
  surahsVerified: number;
  ayahsVerified: number;
  hanafiSajdahsVerified: number;
  qarisVerified: number;
  qariSegmentPacksVerified: number;
  maxCoreGzipBytes: number;
  totalCoreGzipBytes: number;
  errors: string[];
}

/**
 * Runs complete 6,236-ayah hash-integrity and R2 readiness audit against `outDir`.
 */
export function auditQuranCoreR2(outDirInput?: string): QuranCoreAuditResult {
  const outDir = path.resolve(
    outDirInput ?? path.join(process.cwd(), 'dist', 'r2', 'quran')
  );
  const manifestPath = path.join(outDir, 'manifest.json');
  const errors: string[] = [];

  if (!fs.existsSync(manifestPath)) {
    return {
      passed: false,
      outDir,
      surahsVerified: 0,
      ayahsVerified: 0,
      hanafiSajdahsVerified: 0,
      qarisVerified: 0,
      qariSegmentPacksVerified: 0,
      maxCoreGzipBytes: 0,
      totalCoreGzipBytes: 0,
      errors: [`Master manifest not found: ${manifestPath}`],
    };
  }

  const manifestRaw = fs.readFileSync(manifestPath, 'utf8');
  if (FORBIDDEN_EXTERNAL_URL_RE.test(manifestRaw)) {
    errors.push('Forbidden external HTTP/CDN URL found inside manifest.json.');
  }

  const manifest = JSON.parse(manifestRaw) as QuranR2Manifest;
  if (manifest.totalSurahs !== EXPECTED_SURAH_COUNT) {
    errors.push(
      `Manifest totalSurahs must be ${EXPECTED_SURAH_COUNT}, got ${manifest.totalSurahs}.`
    );
  }
  if (manifest.totalAyahs !== EXPECTED_TOTAL_AYAHS) {
    errors.push(
      `Manifest totalAyahs must be ${EXPECTED_TOTAL_AYAHS}, got ${manifest.totalAyahs}.`
    );
  }
  if (manifest.hanafiSajdahCount !== EXPECTED_HANAFI_SAJDAH_COUNT) {
    errors.push(
      `Manifest hanafiSajdahCount must be ${EXPECTED_HANAFI_SAJDAH_COUNT}, got ${manifest.hanafiSajdahCount}.`
    );
  }

  const coreKeys = Object.keys(manifest.core ?? {});
  if (coreKeys.length !== EXPECTED_SURAH_COUNT) {
    errors.push(
      `Manifest core map must contain exactly ${EXPECTED_SURAH_COUNT} entries, got ${coreKeys.length}.`
    );
  }

  let surahsVerified = 0;
  let ayahsVerified = 0;
  let maxCoreGzipBytes = 0;
  let totalCoreGzipBytes = 0;
  const seenVerseKeys = new Set<string>();
  const observedSajdahKeys = new Set<string>();

  for (let surahId = 1; surahId <= EXPECTED_SURAH_COUNT; surahId += 1) {
    const surahPadded = padSurahNumber(surahId);
    const ref = manifest.core?.[surahPadded];
    if (!ref) {
      errors.push(`Missing manifest.core entry for Surah ${surahPadded}.`);
      continue;
    }

    const expectedR2Key = `quran/core/${surahPadded}.json.gz`;
    if (ref.r2Key !== expectedR2Key) {
      errors.push(
        `Surah ${surahPadded} manifest r2Key mismatch: expected "${expectedR2Key}", got "${ref.r2Key}".`
      );
    }

    const packPath = path.join(outDir, 'core', `${surahPadded}.json.gz`);
    if (!fs.existsSync(packPath)) {
      errors.push(`Missing core pack file: core/${surahPadded}.json.gz`);
      continue;
    }

    const gzBuf = fs.readFileSync(packPath);
    if (gzBuf.byteLength > MAX_CORE_SURAH_GZIP_BYTES) {
      errors.push(
        `Surah ${surahPadded} gzip size ${gzBuf.byteLength} bytes exceeds 250 KB (${MAX_CORE_SURAH_GZIP_BYTES} bytes).`
      );
    }
    if (gzBuf.byteLength !== ref.gzipBytes) {
      errors.push(
        `Surah ${surahPadded} gzipBytes mismatch: disk=${gzBuf.byteLength}, manifest=${ref.gzipBytes}.`
      );
    }

    const actualSha = createHash('sha256').update(gzBuf).digest('hex');
    if (actualSha !== ref.sha256) {
      errors.push(
        `SHA-256 verification FAILED for core/${surahPadded}.json.gz (expected ${ref.sha256}, got ${actualSha}).`
      );
      continue;
    }

    maxCoreGzipBytes = Math.max(maxCoreGzipBytes, gzBuf.byteLength);
    totalCoreGzipBytes += gzBuf.byteLength;

    let rawJsonText = '';
    try {
      rawJsonText = gunzipSync(gzBuf).toString('utf8');
    } catch (err) {
      errors.push(`Failed to gunzip core/${surahPadded}.json.gz: ${String(err)}`);
      continue;
    }

    if (FORBIDDEN_EXTERNAL_URL_RE.test(rawJsonText)) {
      errors.push(
        `Forbidden external HTTP/CDN URL detected inside core/${surahPadded}.json.gz.`
      );
    }

    const pack = JSON.parse(rawJsonText) as QuranCoreSurahPack;
    const expectedAyahCount = EXPECTED_SURAH_AYAH_COUNTS[surahId];
    if (pack.id !== surahId) {
      errors.push(`Surah ${surahPadded} pack.id mismatch: expected ${surahId}, got ${pack.id}.`);
    }
    if (!Array.isArray(pack.ayahs) || pack.ayahs.length !== expectedAyahCount) {
      errors.push(
        `Surah ${surahPadded} ayah count mismatch: expected ${expectedAyahCount}, got ${pack.ayahs?.length ?? 0}.`
      );
      continue;
    }

    surahsVerified += 1;

    for (let idx = 0; idx < pack.ayahs.length; idx += 1) {
      const ayah = pack.ayahs[idx];
      const expectedVerseKey = `${surahId}:${idx + 1}`;
      if (ayah.ayahNumber !== idx + 1 || ayah.verseKey !== expectedVerseKey) {
        errors.push(
          `Surah ${surahPadded} verseKey/number mismatch at index ${idx}: expected ${expectedVerseKey}, got ${ayah.verseKey}.`
        );
      }
      if (seenVerseKeys.has(ayah.verseKey)) {
        errors.push(`Duplicate verseKey detected across corpus: ${ayah.verseKey}`);
      }
      seenVerseKeys.add(ayah.verseKey);

      if (!String(ayah.textUthmani ?? '').trim()) {
        errors.push(`Empty textUthmani at ${ayah.verseKey}.`);
      }
      if (!String(ayah.textIndopak ?? '').trim()) {
        errors.push(`Empty textIndopak at ${ayah.verseKey}.`);
      }
      if (!String(ayah.translationUr ?? '').trim()) {
        errors.push(`Empty Kanz-ul-Iman translationUr at ${ayah.verseKey}.`);
      }
      if (!String(ayah.translationEn ?? '').trim()) {
        errors.push(`Empty Kanz-ul-Iman translationEn at ${ayah.verseKey}.`);
      }
      if (!Array.isArray(ayah.words) || ayah.words.length < 1) {
        errors.push(`Missing or empty words[] array at ${ayah.verseKey}.`);
      } else {
        for (const wordObj of ayah.words as unknown as Array<Record<string, unknown>>) {
          for (const key of Object.keys(wordObj)) {
            if (FORBIDDEN_WBW_FIELDS.has(key) || !ALLOWED_WORD_TOKEN_KEYS.has(key)) {
              errors.push(
                `Forbidden unattributed WBW field "${key}" leaked on word token at ${ayah.verseKey}.`
              );
              break;
            }
          }
          if (!String(wordObj.textUthmani ?? '').trim() || !String(wordObj.textIndopak ?? '').trim()) {
            errors.push(`Empty Arabic word text at ${ayah.verseKey}:${String(wordObj.position)}.`);
          }
        }
      }

      // Hanafi Sajdah Verification
      const shouldBeHanafiSajdah = HANAFI_SAJDAH_KEYS.has(ayah.verseKey);
      if (ayah.isHanafiSajdah) {
        observedSajdahKeys.add(ayah.verseKey);
      }
      if (NON_HANAFI_EXCLUDED_SAJDAH_KEYS.has(ayah.verseKey) && ayah.isHanafiSajdah) {
        errors.push(
          `Non-Hanafi Sajdah marker falsely flagged true at ${ayah.verseKey} (Hanafi fiqh excludes 22:77).`
        );
      } else if (Boolean(ayah.isHanafiSajdah) !== shouldBeHanafiSajdah) {
        errors.push(
          `Hanafi Sajdah flag mismatch at ${ayah.verseKey}: expected ${shouldBeHanafiSajdah}, got ${Boolean(ayah.isHanafiSajdah)}.`
        );
      }

      ayahsVerified += 1;
    }
  }

  if (ayahsVerified !== EXPECTED_TOTAL_AYAHS) {
    errors.push(
      `Total verified ayahs ${ayahsVerified} !== expected ${EXPECTED_TOTAL_AYAHS}.`
    );
  }
  if (observedSajdahKeys.size !== EXPECTED_HANAFI_SAJDAH_COUNT) {
    errors.push(
      `Observed Hanafi Sajdah markers ${observedSajdahKeys.size} !== expected ${EXPECTED_HANAFI_SAJDAH_COUNT}.`
    );
  }
  for (const requiredSajdah of HANAFI_SAJDAH_KEYS) {
    if (!observedSajdahKeys.has(requiredSajdah)) {
      errors.push(`Required Hanafi Sajdah marker missing: ${requiredSajdah}`);
    }
  }

  // Audit Qari audio segment packs registered in manifest.qaris
  let qarisVerified = 0;
  let qariSegmentPacksVerified = 0;

  for (const [qariSlug, qariEntry] of Object.entries(manifest.qaris ?? {})) {
    qarisVerified += 1;
    for (const [surahPadded, segRef] of Object.entries(qariEntry.segments ?? {})) {
      const expectedAudioKey = `quran/audio/${qariSlug}/${surahPadded}.mp3`;
      if (segRef.audioR2Key !== expectedAudioKey) {
        errors.push(
          `Qari ${qariSlug}/${surahPadded} audioR2Key mismatch: expected "${expectedAudioKey}", got "${segRef.audioR2Key}".`
        );
      }

      const segFilePath = path.join(
        outDir,
        'audio',
        qariSlug,
        'segments',
        `${surahPadded}.json.gz`
      );
      if (!fs.existsSync(segFilePath)) {
        errors.push(`Missing Qari segment pack: audio/${qariSlug}/segments/${surahPadded}.json.gz`);
        continue;
      }

      const segGz = fs.readFileSync(segFilePath);
      const actualSegSha = createHash('sha256').update(segGz).digest('hex');
      if (actualSegSha !== segRef.sha256) {
        errors.push(
          `SHA-256 verification FAILED for audio/${qariSlug}/segments/${surahPadded}.json.gz.`
        );
        continue;
      }

      const segJsonText = gunzipSync(segGz).toString('utf8');
      if (FORBIDDEN_EXTERNAL_URL_RE.test(segJsonText)) {
        errors.push(
          `Forbidden external URL leaked into audio/${qariSlug}/segments/${surahPadded}.json.gz.`
        );
      }

      const segPack = JSON.parse(segJsonText) as QuranAudioSegmentPack;
      if (segPack.audioR2Key !== expectedAudioKey) {
        errors.push(
          `Segment pack audioR2Key mismatch in ${qariSlug}/${surahPadded}: got "${segPack.audioR2Key}".`
        );
      }

      for (const [vk, timing] of Object.entries(segPack.ayahs ?? {})) {
        if (timing.timestampFromMs < 0 || timing.timestampToMs <= timing.timestampFromMs) {
          errors.push(`Non-monotonic ayah timing in ${qariSlug}/${surahPadded} at ${vk}.`);
        }
        for (const [wordPos, startMs, endMs] of timing.segments ?? []) {
          if (wordPos < 1 || startMs < 0 || endMs <= startMs) {
            errors.push(
              `Non-monotonic word segment [${wordPos}, ${startMs}, ${endMs}] in ${qariSlug}/${surahPadded} at ${vk}.`
            );
            break;
          }
        }
      }

      qariSegmentPacksVerified += 1;
    }
  }

  return {
    passed: errors.length === 0,
    outDir,
    surahsVerified,
    ayahsVerified,
    hanafiSajdahsVerified: observedSajdahKeys.size,
    qarisVerified,
    qariSegmentPacksVerified,
    maxCoreGzipBytes,
    totalCoreGzipBytes,
    errors,
  };
}

// CLI Entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const result = auditQuranCoreR2();
  if (!result.passed) {
    console.error('[Quran Core R2 Audit] FAILED with errors:');
    for (const err of result.errors.slice(0, 25)) {
      console.error(`  - ${err}`);
    }
    if (result.errors.length > 25) {
      console.error(`  ... and ${result.errors.length - 25} more error(s).`);
    }
    process.exit(1);
  }
  console.log(
    `[Quran Core R2 Audit] PASSED | Surahs: ${result.surahsVerified}/114 | Ayahs: ${result.ayahsVerified}/6236 | ` +
      `Hanafi Sajdahs: ${result.hanafiSajdahsVerified}/14 | Max Surah gz: ${(
        result.maxCoreGzipBytes / 1024
      ).toFixed(1)} KB | Total Core gz: ${(result.totalCoreGzipBytes / 1024).toFixed(1)} KB | ` +
      `Qaris: ${result.qarisVerified} (${result.qariSegmentPacksVerified} segment packs)`
  );
}
