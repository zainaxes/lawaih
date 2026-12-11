/**
 * Lawaih Tadabbur — Quran Pillar Phase 2
 * Automated Classical Sunni Tafsir & Asbab al-Nuzul R2 QA Gate CLI
 * (`scripts/quran/auditClassicalTafsirsR2.ts`)
 *
 * Hard-fails immediately if ANY invariant is violated:
 *  - Any denylisted or unlisted edition appears in `manifest.json`
 *  - Any Surah pack fails SHA-256 or gzipBytes verification against `manifest.json`
 *  - Any pack leaks `<script>`, `<iframe>`, `on*`, `style=`, `class=`, or non-allowlisted HTML
 *  - Any broken group pointer (`pointers[k]` missing from `entries`) or empty commentary entry
 *  - Any external `http(s)://` CDN URL inside a pack
 *  - Any of the 4 core classical Tafsirs has missing Surahs (< 114) or 0 covered ayahs in a Surah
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
import { assertSunniTafsirAllowed } from './constants/sunniTafsirRegistry';
import { containsUnsafeTafsirHtml } from './utils/sanitizeTafsirHtml';

const FORBIDDEN_EXTERNAL_URL_RE =
  /(https?:\/\/|jsdelivr\.net|qul\.tarteel\.ai|altafsir\.com|quran\.com|everyayah\.com)/i;

export interface AuditClassicalTafsirsOptions {
  outDir?: string;
  /** Require all 114 Surahs for every `category === 'tafsir'` edition. Defaults to true. */
  requireAll114ForCoreTafsirs?: boolean;
}

export interface ClassicalTafsirAuditResult {
  passed: boolean;
  outDir: string;
  editionsVerified: number;
  packsVerified: number;
  totalCoveredAyahs: number;
  totalPointersVerified: number;
  totalGzipBytes: number;
  errors: string[];
}

/**
 * Audits every classical Tafsir & Asbab al-Nuzul edition registered in `manifest.json`.
 */
export function auditClassicalTafsirsR2(
  options: AuditClassicalTafsirsOptions | string = {}
): ClassicalTafsirAuditResult {
  const normalizedOpts: AuditClassicalTafsirsOptions =
    typeof options === 'string' ? { outDir: options } : options;

  const outDir = path.resolve(
    normalizedOpts.outDir ?? path.join(process.cwd(), 'dist', 'r2', 'quran')
  );
  const requireAll114ForCoreTafsirs =
    normalizedOpts.requireAll114ForCoreTafsirs ?? true;
  const manifestPath = path.join(outDir, 'manifest.json');
  const errors: string[] = [];

  if (!fs.existsSync(manifestPath)) {
    return {
      passed: false,
      outDir,
      editionsVerified: 0,
      packsVerified: 0,
      totalCoveredAyahs: 0,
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
  const editionSlugs = Object.keys(tafsirsMap);

  if (editionSlugs.length === 0) {
    errors.push('manifest.json contains no compiled Phase 2 `tafsirs` editions.');
  }

  let editionsVerified = 0;
  let packsVerified = 0;
  let totalCoveredAyahs = 0;
  let totalPointersVerified = 0;
  let totalGzipBytes = 0;

  for (const slug of editionSlugs) {
    const manifestEntry = tafsirsMap[slug];

    // 1. Ironclad Sunni Allowlist/Denylist Check
    let canonicalMeta;
    try {
      canonicalMeta = assertSunniTafsirAllowed(slug);
      if (manifestEntry?.edition?.slug && manifestEntry.edition.slug !== slug) {
        assertSunniTafsirAllowed(manifestEntry.edition.slug);
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      continue;
    }

    const surahRefs = manifestEntry?.surahs ?? {};
    const surahKeys = Object.keys(surahRefs).sort();

    if (canonicalMeta.category === 'tafsir' && requireAll114ForCoreTafsirs) {
      if (surahKeys.length !== EXPECTED_SURAH_COUNT) {
        errors.push(
          `Core tafsir "${slug}" must cover all ${EXPECTED_SURAH_COUNT} Surahs, got ${surahKeys.length}.`
        );
      }
      for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
        const padded = padSurahNumber(s);
        if (!surahRefs[padded]) {
          errors.push(`Core tafsir "${slug}" missing Surah ${padded} in manifest.json.`);
        }
      }
    }

    let editionCoveredAyahs = 0;

    for (const surahPadded of surahKeys) {
      const ref = surahRefs[surahPadded];
      const expectedR2Key = `quran/tafsir/${slug}/${surahPadded}.json.gz`;
      if (ref.r2Key !== expectedR2Key) {
        errors.push(
          `Tafsir ${slug}/${surahPadded} r2Key mismatch: expected "${expectedR2Key}", got "${ref.r2Key}".`
        );
      }

      const packPath = path.join(outDir, 'tafsir', slug, `${surahPadded}.json.gz`);
      if (!fs.existsSync(packPath)) {
        errors.push(`Missing tafsir pack file: tafsir/${slug}/${surahPadded}.json.gz`);
        continue;
      }

      const gzBuf = fs.readFileSync(packPath);
      if (gzBuf.byteLength !== ref.gzipBytes) {
        errors.push(
          `Tafsir ${slug}/${surahPadded} gzipBytes mismatch: disk=${gzBuf.byteLength}, manifest=${ref.gzipBytes}.`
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

      const entryKeys = Object.keys(pack.entries ?? {});
      const pointerKeys = Object.keys(pack.pointers ?? {});

      if (canonicalMeta.category === 'tafsir' && pack.coveredAyahCount <= 0) {
        errors.push(`Core tafsir ${slug}/${surahPadded} has 0 covered ayahs.`);
      }

      // Verify every entry is non-empty and passes XSS/theme HTML safety audit
      for (const entryKey of entryKeys) {
        const entry = pack.entries[entryKey];
        const html = String(entry?.textHtml ?? '').trim();
        if (!html) {
          errors.push(
            `Empty commentary textHtml stored at ${slug}/${surahPadded} (${entryKey}).`
          );
          continue;
        }
        const htmlViolations = containsUnsafeTafsirHtml(html);
        if (htmlViolations.length > 0) {
          errors.push(
            `Unsafe HTML detected in ${slug}/${surahPadded} (${entryKey}): ${htmlViolations.join(' ')}`
          );
        }
        if (!Array.isArray(entry.ayahKeys) || !entry.ayahKeys.includes(entryKey)) {
          errors.push(
            `Entry ${entryKey} in ${slug}/${surahPadded} missing self reference in ayahKeys.`
          );
        }
      }

      // Verify zero broken group pointers
      for (const ptrKey of pointerKeys) {
        const targetKey = pack.pointers[ptrKey];
        if (!targetKey || targetKey === ptrKey || !pack.entries?.[targetKey]) {
          errors.push(
            `Broken group pointer in ${slug}/${surahPadded}: "${ptrKey}" -> "${String(targetKey)}" not found in entries.`
          );
        } else if (!pack.entries[targetKey].ayahKeys?.includes(ptrKey)) {
          errors.push(
            `Pointer "${ptrKey}" -> "${targetKey}" missing from entries["${targetKey}"].ayahKeys in ${slug}/${surahPadded}.`
          );
        } else {
          totalPointersVerified += 1;
        }
      }

      editionCoveredAyahs += pack.coveredAyahCount;
      totalCoveredAyahs += pack.coveredAyahCount;
      totalGzipBytes += gzBuf.byteLength;
      packsVerified += 1;
    }

    if (editionCoveredAyahs <= 0) {
      errors.push(`Edition "${slug}" has zero total covered ayahs.`);
    }

    editionsVerified += 1;
  }

  return {
    passed: errors.length === 0,
    outDir,
    editionsVerified,
    packsVerified,
    totalCoveredAyahs,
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
  const result = auditClassicalTafsirsR2();
  if (!result.passed) {
    console.error('[Quran Tafsir R2 Audit] FAILED with errors:');
    for (const err of result.errors.slice(0, 25)) {
      console.error(`  - ${err}`);
    }
    if (result.errors.length > 25) {
      console.error(`  ... and ${result.errors.length - 25} more error(s).`);
    }
    process.exit(1);
  }
  console.log(
    `[Quran Tafsir R2 Audit] PASSED | Editions: ${result.editionsVerified} | Packs: ${result.packsVerified} | ` +
      `Covered Ayahs: ${result.totalCoveredAyahs} | Group Pointers: ${result.totalPointersVerified} | ` +
      `Total gz: ${(result.totalGzipBytes / 1024).toFixed(1)} KB`
  );
}
