/**
 * Lawaih Tadabbur — Quran Pillar Phase 3
 * Automated Urdu Ahl-us-Sunnah Tafsir R2 QA Gate CLI
 * (`scripts/quran/auditUrduTafsirsR2.ts`)
 *
 * Hard-fails immediately if ANY invariant is violated:
 *  - Any denylisted Urdu edition (e.g., `ur-tafsir-bayan-ul-quran`) appears in `manifest.json`
 *  - Any Surah pack fails SHA-256 or gzipBytes verification against `manifest.json`
 *  - Any `verbatim_text` entry fails `scoreUrduTafsirText` (`< 0.90`), contains `\uFFFD` or
 *    mojibake, or leaks unsafe HTML (`<script>`, `style=`, `on*`, etc.)
 *  - Any `pdf_page_fallback` entry lacks a valid relative `pdfR2Key` starting with `quran/pdfs/`,
 *    has `pageIndex < 1`, or stores non-empty garbled `textHtml`
 *  - Any out-of-bounds `verseKey` (`EXPECTED_SURAH_AYAH_COUNTS`), broken `pointers`, or
 *    external `http(s)://` URL appears in any emitted pack
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type {
  QuranR2Manifest,
  QuranTafsirSurahPack,
} from '../../src/modules/tadabbur/quran/types/r2QuranPack.types';
import {
  EXPECTED_SURAH_COUNT,
  padSurahNumber,
} from './constants/hanafiSajdahSet';
import {
  assertSunniTafsirAllowed,
  assertUrduSunniTafsirAllowed,
  VERIFIED_URDU_SUNNI_TAFSIRS_BY_SLUG,
} from './constants/sunniTafsirRegistry';
import { containsUnsafeTafsirHtml } from './utils/sanitizeTafsirHtml';
import {
  parseAndValidateVerseKey,
  scoreUrduTafsirText,
  URDU_OCR_MIN_PASS_SCORE,
} from './utils/urduOcrQualityGate';

const FORBIDDEN_EXTERNAL_URL_RE =
  /(https?:\/\/|jsdelivr\.net|qul\.tarteel\.ai|altafsir\.com|quran\.com|everyayah\.com)/i;

export interface AuditUrduTafsirsOptions {
  outDir?: string;
  /** Require all 114 Surahs for every compiled Urdu Sunni Tafsir. Defaults to true. */
  requireAll114Surahs?: boolean;
}

export interface UrduTafsirAuditResult {
  passed: boolean;
  outDir: string;
  editionsVerified: number;
  packsVerified: number;
  totalCoveredAyahs: number;
  totalVerbatimAyahs: number;
  totalPdfFallbackAyahs: number;
  totalPointersVerified: number;
  totalGzipBytes: number;
  errors: string[];
}

function validatePdfRef(
  pdfRef: { pdfR2Key?: string; pageIndex?: number } | undefined,
  contextLabel: string,
  errors: string[]
): void {
  if (!pdfRef || typeof pdfRef !== 'object') {
    errors.push(`Missing pdfRef on ${contextLabel}.`);
    return;
  }

  const key = String(pdfRef.pdfR2Key ?? '');
  if (
    !key.startsWith('quran/pdfs/') ||
    key.includes('..') ||
    key.includes('{vol}') ||
    FORBIDDEN_EXTERNAL_URL_RE.test(key)
  ) {
    errors.push(
      `Invalid pdfR2Key "${key}" on ${contextLabel} (must start with "quran/pdfs/" and contain no external URLs or unresolved placeholders).`
    );
  }

  if (
    typeof pdfRef.pageIndex !== 'number' ||
    !Number.isInteger(pdfRef.pageIndex) ||
    pdfRef.pageIndex < 1
  ) {
    errors.push(
      `Invalid pdfRef.pageIndex "${String(pdfRef.pageIndex)}" on ${contextLabel} (must be integer >= 1).`
    );
  }
}

/**
 * Audits every Urdu Ahl-us-Sunnah Tafsir edition registered in `manifest.json`.
 */
export function auditUrduTafsirsR2(
  options: AuditUrduTafsirsOptions | string = {}
): UrduTafsirAuditResult {
  const normalizedOpts: AuditUrduTafsirsOptions =
    typeof options === 'string' ? { outDir: options } : options;

  const outDir = path.resolve(
    normalizedOpts.outDir ?? path.join(process.cwd(), 'dist', 'r2', 'quran')
  );
  const requireAll114Surahs = normalizedOpts.requireAll114Surahs ?? true;
  const manifestPath = path.join(outDir, 'manifest.json');
  const errors: string[] = [];

  if (!fs.existsSync(manifestPath)) {
    return {
      passed: false,
      outDir,
      editionsVerified: 0,
      packsVerified: 0,
      totalCoveredAyahs: 0,
      totalVerbatimAyahs: 0,
      totalPdfFallbackAyahs: 0,
      totalPointersVerified: 0,
      totalGzipBytes: 0,
      errors: [`Master manifest not found: ${manifestPath}`],
    };
  }

  const manifestRaw = fs.readFileSync(manifestPath, 'utf8');
  if (FORBIDDEN_EXTERNAL_URL_RE.test(manifestRaw)) {
    errors.push('Forbidden external HTTP/CDN URL found inside manifest.json.');
  }

  const manifest = JSON.parse(manifestRaw) as QuranR2Manifest;
  const tafsirsMap = manifest.tafsirs ?? {};

  // First ensure NO denylisted or unauthorized edition exists anywhere in manifest.tafsirs
  const urduEditionSlugs: string[] = [];
  for (const [slug, entry] of Object.entries(tafsirsMap)) {
    try {
      assertSunniTafsirAllowed(slug);
      if (entry?.edition?.slug && entry.edition.slug !== slug) {
        assertSunniTafsirAllowed(entry.edition.slug);
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      continue;
    }

    if (
      VERIFIED_URDU_SUNNI_TAFSIRS_BY_SLUG[slug] ||
      entry?.edition?.lang === 'ur' ||
      slug.startsWith('ur-')
    ) {
      urduEditionSlugs.push(slug);
    }
  }

  if (urduEditionSlugs.length === 0) {
    errors.push('manifest.json contains no compiled Phase 3 Urdu Sunni Tafsir editions.');
  }

  let editionsVerified = 0;
  let packsVerified = 0;
  let totalCoveredAyahs = 0;
  let totalVerbatimAyahs = 0;
  let totalPdfFallbackAyahs = 0;
  let totalPointersVerified = 0;
  let totalGzipBytes = 0;

  for (const slug of urduEditionSlugs) {
    const manifestEntry = tafsirsMap[slug];
    try {
      assertUrduSunniTafsirAllowed(slug);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      continue;
    }

    const surahRefs = manifestEntry?.surahs ?? {};
    const surahKeys = Object.keys(surahRefs).sort();

    if (requireAll114Surahs) {
      if (surahKeys.length !== EXPECTED_SURAH_COUNT) {
        errors.push(
          `Urdu Tafsir "${slug}" must cover all ${EXPECTED_SURAH_COUNT} Surahs, got ${surahKeys.length}.`
        );
      }
      for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
        const padded = padSurahNumber(s);
        if (!surahRefs[padded]) {
          errors.push(`Urdu Tafsir "${slug}" missing Surah ${padded} in manifest.json.`);
        }
      }
    }

    let editionVerbatim = 0;
    let editionPdfFallback = 0;

    for (const surahPadded of surahKeys) {
      const ref = surahRefs[surahPadded];
      const expectedR2Key = `quran/tafsir/${slug}/${surahPadded}.json.gz`;
      if (ref.r2Key !== expectedR2Key) {
        errors.push(
          `Urdu Tafsir ${slug}/${surahPadded} r2Key mismatch: expected "${expectedR2Key}", got "${ref.r2Key}".`
        );
      }

      const packPath = path.join(outDir, 'tafsir', slug, `${surahPadded}.json.gz`);
      if (!fs.existsSync(packPath)) {
        errors.push(`Missing Urdu Tafsir pack file: tafsir/${slug}/${surahPadded}.json.gz`);
        continue;
      }

      const gzBuf = fs.readFileSync(packPath);
      if (gzBuf.byteLength !== ref.gzipBytes) {
        errors.push(
          `Urdu Tafsir ${slug}/${surahPadded} gzipBytes mismatch: disk=${gzBuf.byteLength}, manifest=${ref.gzipBytes}.`
        );
      }

      const actualSha = createHash('sha256').update(gzBuf).digest('hex');
      if (actualSha !== ref.sha256) {
        errors.push(
          `SHA-256 verification FAILED for tafsir/${slug}/${surahPadded}.json.gz (expected ${ref.sha256}, got ${actualSha}).`
        );
        continue;
      }

      let rawJsonText = '';
      try {
        rawJsonText = gunzipSync(gzBuf).toString('utf8');
      } catch (err) {
        errors.push(`Failed to gunzip tafsir/${slug}/${surahPadded}.json.gz: ${String(err)}`);
        continue;
      }

      if (FORBIDDEN_EXTERNAL_URL_RE.test(rawJsonText)) {
        errors.push(
          `Forbidden external HTTP/CDN URL leaked into tafsir/${slug}/${surahPadded}.json.gz.`
        );
      }

      const pack = JSON.parse(rawJsonText) as QuranTafsirSurahPack;
      if (pack.editionSlug !== slug) {
        errors.push(
          `Pack editionSlug mismatch in ${slug}/${surahPadded}: got "${pack.editionSlug}".`
        );
      }
      if (pack.lang !== 'ur' || pack.scriptProfile !== 'urdu_nastaleeq') {
        errors.push(
          `Pack script/lang mismatch in ${slug}/${surahPadded}: lang=${pack.lang}, scriptProfile=${pack.scriptProfile}.`
        );
      }

      const entries = pack.entries ?? {};
      const pointers = pack.pointers ?? {};
      let surahVerbatim = 0;
      let surahPdfFallback = 0;

      for (const [entryKey, entry] of Object.entries(entries)) {
        const parsedKey = parseAndValidateVerseKey(entryKey);
        if (!parsedKey || parsedKey.surah !== pack.surahNumber) {
          errors.push(
            `Out-of-bounds verseKey "${entryKey}" in ${slug}/${surahPadded} (Surah ${pack.surahNumber}).`
          );
          continue;
        }

        if (!Array.isArray(entry.ayahKeys) || !entry.ayahKeys.includes(entryKey)) {
          errors.push(
            `Entry "${entryKey}" in ${slug}/${surahPadded} missing self reference in ayahKeys.`
          );
        } else {
          for (const ak of entry.ayahKeys) {
            const parsedAk = parseAndValidateVerseKey(ak);
            if (!parsedAk || parsedAk.surah !== pack.surahNumber) {
              errors.push(
                `Out-of-bounds grouped ayahKey "${ak}" in ${slug}/${surahPadded} (${entryKey}).`
              );
            }
          }
        }

        const mode = entry.renderMode ?? 'verbatim_text';
        const groupSize = Array.isArray(entry.ayahKeys) ? entry.ayahKeys.length : 1;

        if (mode === 'pdf_page_fallback') {
          if (String(entry.textHtml ?? '').trim() !== '') {
            errors.push(
              `pdf_page_fallback entry "${entryKey}" in ${slug}/${surahPadded} MUST have empty textHtml (zero garbled text leakage).`
            );
          }
          validatePdfRef(entry.pdfRef, `${slug}/${surahPadded} (${entryKey})`, errors);
          surahPdfFallback += groupSize;
        } else if (mode === 'verbatim_text') {
          const html = String(entry.textHtml ?? '').trim();
          if (!html) {
            errors.push(
              `Empty verbatim_text textHtml at ${slug}/${surahPadded} (${entryKey}).`
            );
            continue;
          }

          const htmlViolations = containsUnsafeTafsirHtml(html);
          if (htmlViolations.length > 0) {
            errors.push(
              `Unsafe HTML detected in ${slug}/${surahPadded} (${entryKey}): ${htmlViolations.join(' ')}`
            );
          }

          const ocr = scoreUrduTafsirText(html);
          if (!ocr.passed || ocr.score < URDU_OCR_MIN_PASS_SCORE) {
            errors.push(
              `Urdu OCR Quality Gate FAILED for verbatim_text at ${slug}/${surahPadded} (${entryKey}): score=${ocr.score}, reasons=[${ocr.reasons.join(', ')}].`
            );
          }

          if (entry.pdfRef) {
            validatePdfRef(entry.pdfRef, `${slug}/${surahPadded} (${entryKey})`, errors);
          }

          surahVerbatim += groupSize;
        } else {
          errors.push(
            `Unknown renderMode "${String(mode)}" in ${slug}/${surahPadded} (${entryKey}).`
          );
        }
      }

      // Verify zero broken or out-of-bounds pointers
      for (const [ptrKey, targetKey] of Object.entries(pointers)) {
        const parsedPtr = parseAndValidateVerseKey(ptrKey);
        if (!parsedPtr || parsedPtr.surah !== pack.surahNumber) {
          errors.push(
            `Out-of-bounds pointer key "${ptrKey}" in ${slug}/${surahPadded}.`
          );
          continue;
        }
        if (!targetKey || targetKey === ptrKey || !entries[targetKey]) {
          errors.push(
            `Broken group pointer in ${slug}/${surahPadded}: "${ptrKey}" -> "${String(targetKey)}" not found in entries.`
          );
        } else if (!entries[targetKey].ayahKeys?.includes(ptrKey)) {
          errors.push(
            `Pointer "${ptrKey}" -> "${targetKey}" missing from entries["${targetKey}"].ayahKeys in ${slug}/${surahPadded}.`
          );
        } else {
          totalPointersVerified += 1;
        }
      }

      if (typeof ref.verbatimCount === 'number' && ref.verbatimCount !== surahVerbatim) {
        errors.push(
          `Manifest verbatimCount mismatch for ${slug}/${surahPadded}: manifest=${ref.verbatimCount}, pack=${surahVerbatim}.`
        );
      }
      if (typeof ref.pdfFallbackCount === 'number' && ref.pdfFallbackCount !== surahPdfFallback) {
        errors.push(
          `Manifest pdfFallbackCount mismatch for ${slug}/${surahPadded}: manifest=${ref.pdfFallbackCount}, pack=${surahPdfFallback}.`
        );
      }

      editionVerbatim += surahVerbatim;
      editionPdfFallback += surahPdfFallback;
      totalCoveredAyahs += pack.coveredAyahCount;
      totalGzipBytes += gzBuf.byteLength;
      packsVerified += 1;
    }

    totalVerbatimAyahs += editionVerbatim;
    totalPdfFallbackAyahs += editionPdfFallback;
    editionsVerified += 1;
  }

  return {
    passed: errors.length === 0,
    outDir,
    editionsVerified,
    packsVerified,
    totalCoveredAyahs,
    totalVerbatimAyahs,
    totalPdfFallbackAyahs,
    totalPointersVerified,
    totalGzipBytes,
    errors,
  };
}

// CLI Entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const result = auditUrduTafsirsR2();
  if (!result.passed) {
    console.error('[Quran Urdu Tafsir R2 Audit] FAILED with errors:');
    for (const err of result.errors.slice(0, 25)) {
      console.error(`  - ${err}`);
    }
    if (result.errors.length > 25) {
      console.error(`  ... and ${result.errors.length - 25} more error(s).`);
    }
    process.exit(1);
  }
  console.log(
    `[Quran Urdu Tafsir R2 Audit] PASSED | Editions: ${result.editionsVerified} | Packs: ${result.packsVerified} | ` +
      `Covered Ayahs: ${result.totalCoveredAyahs} (Verbatim: ${result.totalVerbatimAyahs}, PDF Fallback: ${result.totalPdfFallbackAyahs}) | ` +
      `Pointers: ${result.totalPointersVerified} | Total gz: ${(result.totalGzipBytes / 1024).toFixed(1)} KB`
  );
}
