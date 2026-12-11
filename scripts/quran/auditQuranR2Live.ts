/**
 * Lawaih Tadabbur — Quran Pillar Phase 4 (Final)
 * Final Pre-Launch R2 Deployment & Live HTTP HEAD Audit CLI
 * (`scripts/quran/auditQuranR2Live.ts`)
 *
 * Usage:
 *  - Local pre-launch manifest + 114-Surah / 6,236-Ayah / Tafsir integrity check:
 *      npx tsx scripts/quran/auditQuranR2Live.ts
 *  - Live Cloudflare R2 (`ltadabbur-storage`) HTTP HEAD + `Accept-Ranges: bytes` verification:
 *      npx tsx scripts/quran/auditQuranR2Live.ts --check-r2-head --r2-base-url=https://ltadabbur-storage.lawaih.zainaxes.com
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildSafeR2Url,
  getR2PublicBaseUrl,
} from '../../src/modules/tadabbur/quran/services/quranR2Loader';
import type { QuranR2Manifest } from '../../src/modules/tadabbur/quran/types/r2QuranPack.types';
import {
  EXPECTED_HANAFI_SAJDAH_COUNT,
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  EXPECTED_TOTAL_AYAHS,
  padSurahNumber,
} from './constants/hanafiSajdahSet';
import { assertSunniTafsirAllowed } from './constants/sunniTafsirRegistry';

const FORBIDDEN_EXTERNAL_URL_RE =
  /(https?:\/\/|quran\.com|qurancdn\.com|everyayah\.com|jsdelivr\.net|tarteel\.ai|altafsir\.com)/i;

export interface AuditQuranR2LiveOptions {
  /** Local R2 build output directory (default: `<cwd>/dist/r2/quran`). */
  outDir?: string;
  /** When true, runs live HTTP HEAD checks against `r2BaseUrl`. */
  checkR2Head?: boolean;
  /** Cloudflare R2 public endpoint URL (default: `R2_PUBLIC_BASE_URL` env or `ltadabbur-storage`). */
  r2BaseUrl?: string;
  /** Injectable fetch implementation for deterministic unit testing. */
  fetchImpl?: typeof fetch;
}

export interface LiveHeadCheckRecord {
  r2Key: string;
  url: string;
  status: number;
  acceptRanges: string | null;
  requiresByteRanges: boolean;
  ok: boolean;
}

export interface AuditQuranR2LiveResult {
  passed: boolean;
  outDir: string;
  surahsVerified: number;
  totalAyahsVerified: number;
  qariCount: number;
  tafsirEditionCount: number;
  localPacksVerified: number;
  headChecks: LiveHeadCheckRecord[];
  errors: string[];
}

function verifyLocalPackFile(
  outDir: string,
  r2Key: string,
  expectedSha256: string,
  expectedGzipBytes: number,
  errors: string[]
): boolean {
  if (!r2Key.startsWith('quran/')) {
    errors.push(`Invalid relative r2Key "${r2Key}" (must start with "quran/").`);
    return false;
  }
  const relFromQuranDir = r2Key.slice('quran/'.length);
  const fullPath = path.join(outDir, relFromQuranDir);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing local R2 artifact on disk: ${r2Key}`);
    return false;
  }
  const buf = fs.readFileSync(fullPath);
  if (buf.byteLength !== expectedGzipBytes) {
    errors.push(
      `Artifact size mismatch for ${r2Key}: disk=${buf.byteLength}, manifest=${expectedGzipBytes}.`
    );
    return false;
  }
  const sha = createHash('sha256').update(buf).digest('hex');
  if (sha !== expectedSha256) {
    errors.push(`SHA-256 mismatch for ${r2Key}: expected ${expectedSha256}, got ${sha}.`);
    return false;
  }
  return true;
}

async function runLiveR2HeadChecks(
  manifest: QuranR2Manifest,
  r2BaseUrl: string,
  fetchImpl: typeof fetch,
  errors: string[]
): Promise<LiveHeadCheckRecord[]> {
  // Validate base URL against R2-only domain policy
  const safeBase = getR2PublicBaseUrl(r2BaseUrl);

  const targets: Array<{ r2Key: string; requiresByteRanges: boolean }> = [
    { r2Key: 'quran/manifest.json', requiresByteRanges: false },
    { r2Key: 'quran/core/001.json.gz', requiresByteRanges: false },
    { r2Key: 'quran/core/036.json.gz', requiresByteRanges: false },
    { r2Key: 'quran/core/114.json.gz', requiresByteRanges: false },
  ];

  // Sample every enabled Tafsir edition (first available Surah pack)
  for (const [slug, tafsirEntry] of Object.entries(manifest.tafsirs ?? {})) {
    const sampleSurah = Object.keys(tafsirEntry.surahs ?? {}).sort()[0];
    if (sampleSurah) {
      targets.push({
        r2Key: `quran/tafsir/${slug}/${sampleSurah}.json.gz`,
        requiresByteRanges: false,
      });
    }
    if (tafsirEntry.edition?.pdfR2Key && !tafsirEntry.edition.pdfR2Key.includes('{vol}')) {
      targets.push({
        r2Key: tafsirEntry.edition.pdfR2Key,
        requiresByteRanges: true,
      });
    }
  }

  // Sample every registered Qari MP3 stream (requires Accept-Ranges: bytes for seeking)
  for (const [qariSlug, qariEntry] of Object.entries(manifest.qaris ?? {})) {
    const sampleSeg = qariEntry.segments?.['001'];
    if (sampleSeg?.audioR2Key) {
      targets.push({
        r2Key: sampleSeg.audioR2Key,
        requiresByteRanges: true,
      });
    } else {
      targets.push({
        r2Key: `quran/audio/${qariSlug}/001.mp3`,
        requiresByteRanges: true,
      });
    }
  }

  const results: LiveHeadCheckRecord[] = [];

  for (const target of targets) {
    const url = buildSafeR2Url(target.r2Key, safeBase);
    try {
      const response = await fetchImpl(url, { method: 'HEAD' });
      const acceptRanges = response.headers.get('accept-ranges');
      const rangeOk =
        !target.requiresByteRanges ||
        (acceptRanges !== null && acceptRanges.toLowerCase().includes('bytes'));
      const ok = response.status === 200 && rangeOk;

      if (response.status !== 200) {
        errors.push(`Live R2 HEAD failed (${response.status}) for ${target.r2Key} (${url}).`);
      } else if (!rangeOk) {
        errors.push(
          `Live R2 HEAD missing "Accept-Ranges: bytes" on streamable asset ${target.r2Key} (got "${String(acceptRanges)}").`
        );
      }

      results.push({
        r2Key: target.r2Key,
        url,
        status: response.status,
        acceptRanges,
        requiresByteRanges: target.requiresByteRanges,
        ok,
      });
    } catch (err) {
      errors.push(
        `Live R2 HEAD network error for ${target.r2Key}: ${err instanceof Error ? err.message : String(err)}`
      );
      results.push({
        r2Key: target.r2Key,
        url,
        status: 0,
        acceptRanges: null,
        requiresByteRanges: target.requiresByteRanges,
        ok: false,
      });
    }
  }

  return results;
}

/**
 * Runs complete local pre-launch verification of `dist/r2/quran/manifest.json` and
 * all referenced packs, plus optional live Cloudflare R2 HTTP HEAD + Range checks.
 */
export async function auditQuranR2Live(
  options: AuditQuranR2LiveOptions = {}
): Promise<AuditQuranR2LiveResult> {
  const outDir = path.resolve(
    options.outDir ?? path.join(process.cwd(), 'dist', 'r2', 'quran')
  );
  const manifestPath = path.join(outDir, 'manifest.json');
  const errors: string[] = [];

  if (!fs.existsSync(manifestPath)) {
    return {
      passed: false,
      outDir,
      surahsVerified: 0,
      totalAyahsVerified: 0,
      qariCount: 0,
      tafsirEditionCount: 0,
      localPacksVerified: 0,
      headChecks: [],
      errors: [`Master manifest not found: ${manifestPath}`],
    };
  }

  const manifestRaw = fs.readFileSync(manifestPath, 'utf8');
  if (FORBIDDEN_EXTERNAL_URL_RE.test(manifestRaw)) {
    errors.push('Forbidden external third-party URL detected inside dist/r2/quran/manifest.json.');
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

  let surahsVerified = 0;
  let totalAyahsVerified = 0;
  let localPacksVerified = 0;

  // 1. Verify all 114 Core Surah packs & exact 6,236 ayah sum
  for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
    const padded = padSurahNumber(s);
    const ref = manifest.core?.[padded];
    if (!ref) {
      errors.push(`Missing Surah ${padded} in manifest.core.`);
      continue;
    }
    const expectedAyahs = EXPECTED_SURAH_AYAH_COUNTS[s];
    if (ref.ayahCount !== expectedAyahs) {
      errors.push(
        `Surah ${padded} ayahCount mismatch in manifest.core: expected ${expectedAyahs}, got ${ref.ayahCount}.`
      );
    }
    if (verifyLocalPackFile(outDir, ref.r2Key, ref.sha256, ref.gzipBytes, errors)) {
      localPacksVerified += 1;
      surahsVerified += 1;
      totalAyahsVerified += ref.ayahCount;
    }
  }

  if (totalAyahsVerified !== EXPECTED_TOTAL_AYAHS) {
    errors.push(
      `Verified core Surah ayah total must be ${EXPECTED_TOTAL_AYAHS}, got ${totalAyahsVerified}.`
    );
  }

  // 2. Verify Qari audio segment packs
  const qaris = manifest.qaris ?? {};
  const qariSlugs = Object.keys(qaris);
  if (qariSlugs.length === 0) {
    errors.push('Manifest contains zero registered Qari audio segment profiles.');
  }
  for (const qariSlug of qariSlugs) {
    const qari = qaris[qariSlug];
    for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
      const padded = padSurahNumber(s);
      const seg = qari.segments?.[padded];
      if (!seg) {
        errors.push(`Missing Qari ${qariSlug} segment pack for Surah ${padded}.`);
        continue;
      }
      if (FORBIDDEN_EXTERNAL_URL_RE.test(seg.audioR2Key)) {
        errors.push(`Forbidden external audio URL in ${qariSlug}/${padded}: ${seg.audioR2Key}`);
      }
      if (verifyLocalPackFile(outDir, seg.segmentsR2Key, seg.sha256, seg.gzipBytes, errors)) {
        localPacksVerified += 1;
      }
    }
  }

  // 3. Verify all enabled Sunni Tafsir & Asbab al-Nuzul packs
  const tafsirs = manifest.tafsirs ?? {};
  const tafsirSlugs = Object.keys(tafsirs);
  if (tafsirSlugs.length === 0) {
    errors.push('Manifest contains zero compiled Tafsir editions.');
  }
  for (const slug of tafsirSlugs) {
    try {
      assertSunniTafsirAllowed(slug);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      continue;
    }
    const entry = tafsirs[slug];
    for (const ref of Object.values(entry.surahs ?? {})) {
      if (verifyLocalPackFile(outDir, ref.r2Key, ref.sha256, ref.gzipBytes, errors)) {
        localPacksVerified += 1;
      }
    }
  }

  // 4. Optional Live R2 HTTP HEAD + Accept-Ranges check
  let headChecks: LiveHeadCheckRecord[] = [];
  if (options.checkR2Head) {
    const fetchFn = options.fetchImpl ?? globalThis.fetch;
    headChecks = await runLiveR2HeadChecks(
      manifest,
      options.r2BaseUrl ?? getR2PublicBaseUrl(),
      fetchFn,
      errors
    );
  }

  return {
    passed: errors.length === 0,
    outDir,
    surahsVerified,
    totalAyahsVerified,
    qariCount: qariSlugs.length,
    tafsirEditionCount: tafsirSlugs.length,
    localPacksVerified,
    headChecks,
    errors,
  };
}

// CLI Entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const args = process.argv.slice(2);
  const checkR2Head = args.includes('--check-r2-head');
  const baseUrlArg = args.find((a) => a.startsWith('--r2-base-url='));
  const r2BaseUrl = baseUrlArg ? baseUrlArg.slice('--r2-base-url='.length) : undefined;

  void auditQuranR2Live({ checkR2Head, r2BaseUrl }).then((result) => {
    if (!result.passed) {
      console.error('[Quran R2 Live Audit] FAILED with errors:');
      for (const err of result.errors.slice(0, 25)) {
        console.error(`  - ${err}`);
      }
      if (result.errors.length > 25) {
        console.error(`  ... and ${result.errors.length - 25} more error(s).`);
      }
      process.exit(1);
    }
    console.log(
      `[Quran R2 Live Audit] PASSED | Surahs: ${result.surahsVerified}/114 | Ayahs: ${result.totalAyahsVerified}/6236 | ` +
        `Qaris: ${result.qariCount} | Tafsirs: ${result.tafsirEditionCount} | Local Packs: ${result.localPacksVerified}` +
        (checkR2Head ? ` | Live HEAD Checks: ${result.headChecks.length}` : '')
    );
  });
}
