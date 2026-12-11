/**
 * Lawaih Tadabbur — Quran Pillar Phase 1
 * Deterministic Qari Word-Audio Segment Pack Compiler CLI
 * (`scripts/quran/compileQariAudioSegments.ts`)
 *
 * Emits:
 *  - `dist/r2/quran/audio/{qariSlug}/segments/{001..114}.json.gz`
 *  - Updates `qaris` registry inside `dist/r2/quran/manifest.json`
 *
 * ============================================================================
 * Cloudflare R2 Batch Upload Commands (`ltadabbur-storage`)
 * ============================================================================
 * for qari in al-husary-murattal abdul-basit-murattal; do
 *   for f in dist/r2/quran/audio/${qari}/segments/*.json.gz; do
 *     base=$(basename "$f")
 *     npx wrangler r2 object put "ltadabbur-storage/quran/audio/${qari}/segments/${base}" \
 *       --file "$f" \
 *       --content-type "application/json" \
 *       --content-encoding "gzip" \
 *       --cache-control "public, max-age=31536000, immutable"
 *   done
 * done
 * ============================================================================
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import type {
  QuranAudioSegmentPack,
  QuranAyahAudioTiming,
  QuranCoreSourceMode,
  QuranCoreSurahPack,
  QuranQariRegistryEntry,
  QuranQariSegmentRef,
  QuranR2Manifest,
  QuranWordSegmentTuple,
} from '../../src/modules/tadabbur/quran/types/r2QuranPack.types';
import {
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  padSurahNumber,
} from './constants/hanafiSajdahSet';

export interface QariConfig {
  qariSlug: string;
  displayNameEn: string;
  displayNameUr: string;
  displayNameAr: string;
  style: 'Murattal' | 'Mujawwad';
  bitrateKbps: number;
}

export const DEFAULT_QARI_CONFIGS: readonly QariConfig[] = [
  {
    qariSlug: 'al-husary-murattal',
    displayNameEn: 'Mahmoud Khalil Al-Husary',
    displayNameUr: 'قاری محمود خلیل الحصری',
    displayNameAr: 'محمود خليل الحصري',
    style: 'Murattal',
    bitrateKbps: 128,
  },
  {
    qariSlug: 'abdul-basit-murattal',
    displayNameEn: 'Abdul Basit Abdus Samad',
    displayNameUr: 'قاری عبدالباسط عبدالصمد',
    displayNameAr: 'عبد الباسط عبد الصمد',
    style: 'Murattal',
    bitrateKbps: 192,
  },
] as const;

export interface RawQulAyahSegmentInput {
  verse_key?: string;
  verseKey?: string;
  timestamp_from?: number;
  timestampFromMs?: number;
  timestamp_to?: number;
  timestampToMs?: number;
  /** Upstream audio_url is intentionally ignored and rewritten to relative R2 key. */
  audio_url?: string;
  segments?: Array<readonly [number, number, number] | number[]>;
}

export interface CompileQariAudioOptions {
  outDir?: string;
  rawAudioDir?: string;
  qaris?: readonly QariConfig[];
  /** Optional targeted Surah subset (defaults to all 1..114). */
  surahNumbers?: readonly number[];
  silent?: boolean;
}

export interface CompileQariAudioResult {
  outDir: string;
  manifestPath: string;
  qarisCompiled: Record<string, QuranQariRegistryEntry>;
  emittedFiles: string[];
}

const FORBIDDEN_EXTERNAL_URL_RE =
  /(https?:\/\/|quran\.com|everyayah\.com|jsdelivr\.net|tarteel\.ai)/i;

/**
 * Constructs the strictly canonical relative Cloudflare R2 audio key.
 * NEVER emits any third-party domain or HTTP/HTTPS URL.
 */
export function buildRelativeAudioR2Key(
  qariSlug: string,
  surahNumber: number
): string {
  const cleanSlug = String(qariSlug).trim().replace(/^\/+|\/+$/g, '');
  if (!cleanSlug || FORBIDDEN_EXTERNAL_URL_RE.test(cleanSlug)) {
    throw new Error(`Invalid qariSlug: "${qariSlug}"`);
  }
  return `quran/audio/${cleanSlug}/${padSurahNumber(surahNumber)}.mp3`;
}

/**
 * Strictly validates a single `[wordPos, startMs, endMs]` tuple.
 * Hard-fails on `wordPos < 1`, `startMs < 0`, or inverted/zero-length `endMs <= startMs`.
 */
export function validateWordSegmentTuple(
  tuple: readonly number[],
  contextLabel: string
): QuranWordSegmentTuple {
  if (!Array.isArray(tuple) || tuple.length < 3) {
    throw new Error(`Malformed segment tuple at ${contextLabel}: expected [wordPos, startMs, endMs].`);
  }
  const wordPos = Number(tuple[0]);
  const startMs = Number(tuple[1]);
  const endMs = Number(tuple[2]);

  if (!Number.isInteger(wordPos) || wordPos < 1) {
    throw new Error(`Invalid wordPos (${wordPos}) at ${contextLabel}: must be integer >= 1.`);
  }
  if (!Number.isFinite(startMs) || startMs < 0) {
    throw new Error(`Invalid startMs (${startMs}) at ${contextLabel}: must be finite >= 0.`);
  }
  if (!Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error(
      `Non-monotonic segment timestamp at ${contextLabel}: endMs (${endMs}) must be strictly > startMs (${startMs}).`
    );
  }
  return [wordPos, Math.round(startMs), Math.round(endMs)] as const;
}

/**
 * Validates and normalizes an ayah's word-timing segments.
 */
export function normalizeAndValidateAyahTiming(
  verseKey: string,
  raw: RawQulAyahSegmentInput
): QuranAyahAudioTiming {
  const rawSegments = Array.isArray(raw.segments) ? raw.segments : [];
  if (rawSegments.length === 0) {
    throw new Error(`Missing word segments array for ${verseKey}.`);
  }

  const segments: QuranWordSegmentTuple[] = rawSegments.map((seg, idx) =>
    validateWordSegmentTuple(seg, `${verseKey}[seg ${idx}]`)
  );

  // Enforce non-decreasing segment starts across sequential word indices
  for (let i = 1; i < segments.length; i += 1) {
    if (segments[i][1] < segments[i - 1][1]) {
      throw new Error(
        `Out-of-order segment startMs at ${verseKey}[seg ${i}]: ${segments[i][1]} < ${segments[i - 1][1]}.`
      );
    }
  }

  const derivedFrom = segments[0][1];
  const derivedTo = segments[segments.length - 1][2];

  const timestampFromMs =
    raw.timestampFromMs ?? raw.timestamp_from ?? derivedFrom;
  const timestampToMs =
    raw.timestampToMs ?? raw.timestamp_to ?? derivedTo;

  if (!Number.isFinite(timestampFromMs) || timestampFromMs < 0) {
    throw new Error(`Invalid timestampFromMs (${timestampFromMs}) at ${verseKey}.`);
  }
  if (!Number.isFinite(timestampToMs) || timestampToMs <= timestampFromMs) {
    throw new Error(
      `Invalid ayah range at ${verseKey}: timestampToMs (${timestampToMs}) must be > timestampFromMs (${timestampFromMs}).`
    );
  }

  return {
    timestampFromMs: Math.round(timestampFromMs),
    timestampToMs: Math.round(timestampToMs),
    segments,
  };
}

/**
 * Parses local QUL `surah.json` duration metadata (ignores any external `audio_url`).
 */
function loadQulSurahDurations(
  surahJsonPath: string
): Map<number, number> | null {
  if (!fs.existsSync(surahJsonPath)) return null;
  const parsed = JSON.parse(fs.readFileSync(surahJsonPath, 'utf8')) as unknown;
  const durations = new Map<number, number>();

  const recordDuration = (surahNum: number, obj: Record<string, unknown>) => {
    const dur = Number(obj.durationSec ?? obj.duration_sec ?? obj.duration ?? 0);
    if (Number.isInteger(surahNum) && surahNum >= 1 && surahNum <= EXPECTED_SURAH_COUNT && dur > 0) {
      durations.set(surahNum, Math.round(dur));
    }
  };

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        recordDuration(Number(rec.surah_number ?? rec.surahNumber ?? rec.chapter_id ?? rec.id), rec);
      }
    }
  } else if (parsed && typeof parsed === 'object') {
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        recordDuration(Number(k), v as Record<string, unknown>);
      }
    }
  }

  return durations;
}

/**
 * Parses local QUL `segments.json` into a Map keyed by `verseKey` (`"surah:ayah"`).
 */
function loadQulSegmentsMap(
  segmentsJsonPath: string
): Map<string, RawQulAyahSegmentInput> | null {
  if (!fs.existsSync(segmentsJsonPath)) return null;
  const parsed = JSON.parse(fs.readFileSync(segmentsJsonPath, 'utf8')) as unknown;
  const map = new Map<string, RawQulAyahSegmentInput>();

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (item && typeof item === 'object') {
        const rec = item as RawQulAyahSegmentInput;
        const vk = String(rec.verseKey ?? rec.verse_key ?? '').trim();
        if (vk.includes(':')) map.set(vk, rec);
      }
    }
  } else if (parsed && typeof parsed === 'object') {
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      if (key.includes(':')) {
        map.set(key.trim(), val as RawQulAyahSegmentInput);
      } else {
        // Nested by surah number: { "1": { "1:1": { ... } } }
        for (const [innerKey, innerVal] of Object.entries(val as Record<string, unknown>)) {
          if (innerKey.includes(':') && innerVal && typeof innerVal === 'object') {
            map.set(innerKey.trim(), innerVal as RawQulAyahSegmentInput);
          }
        }
      }
    }
  }

  return map.size > 0 ? map : null;
}

/**
 * Generates deterministic monotonic word-level timings when local QUL audio
 * segment JSON is absent (explicitly tagged `sourceMode: 'fixture_test'`).
 */
function buildFixtureSurahTimings(
  surahNumber: number,
  coreOutDir: string
): { ayahs: Record<string, QuranAyahAudioTiming>; durationSec: number } {
  const surahPadded = padSurahNumber(surahNumber);
  const corePackPath = path.join(coreOutDir, `${surahPadded}.json.gz`);

  let wordCountsByAyah: number[] = [];
  if (fs.existsSync(corePackPath)) {
    const corePack = JSON.parse(
      gunzipSync(fs.readFileSync(corePackPath)).toString('utf8')
    ) as QuranCoreSurahPack;
    wordCountsByAyah = corePack.ayahs.map((a) => Math.max(1, a.words.length));
  } else {
    const expectedAyahs = EXPECTED_SURAH_AYAH_COUNTS[surahNumber];
    wordCountsByAyah = Array.from({ length: expectedAyahs }, () => 4);
  }

  const ayahs: Record<string, QuranAyahAudioTiming> = {};
  let cursorMs = 0;

  for (let i = 0; i < wordCountsByAyah.length; i += 1) {
    const ayahNum = i + 1;
    const verseKey = `${surahNumber}:${ayahNum}`;
    const wordCount = wordCountsByAyah[i];
    const fromMs = cursorMs;
    const segments: QuranWordSegmentTuple[] = [];

    for (let w = 1; w <= wordCount; w += 1) {
      const wStart = cursorMs;
      const wEnd = wStart + 420;
      segments.push([w, wStart, wEnd] as const);
      cursorMs = wEnd + 30;
    }

    const toMs = segments[segments.length - 1][2];
    ayahs[verseKey] = {
      timestampFromMs: fromMs,
      timestampToMs: toMs,
      segments,
    };
    cursorMs = toMs + 250;
  }

  const durationSec = Math.max(1, Math.ceil(cursorMs / 1000));
  return { ayahs, durationSec };
}

/**
 * Compiles Qari word-level audio segment packs to
 * `dist/r2/quran/audio/{qariSlug}/segments/{001..114}.json.gz`
 * and updates `dist/r2/quran/manifest.json`.
 */
export function compileQariAudioSegments(
  options: CompileQariAudioOptions = {}
): CompileQariAudioResult {
  const cwd = process.cwd();
  const outDir = path.resolve(options.outDir ?? path.join(cwd, 'dist', 'r2', 'quran'));
  const coreOutDir = path.join(outDir, 'core');
  const rawAudioDir = path.resolve(
    options.rawAudioDir ?? path.join(cwd, 'data', 'raw', 'quran', 'audio')
  );
  const manifestPath = path.join(outDir, 'manifest.json');
  const qaris = options.qaris ?? DEFAULT_QARI_CONFIGS;
  const surahNumbers =
    options.surahNumbers ??
    Array.from({ length: EXPECTED_SURAH_COUNT }, (_, i) => i + 1);

  fs.mkdirSync(outDir, { recursive: true });

  const qarisCompiled: Record<string, QuranQariRegistryEntry> = {};
  const emittedFiles: string[] = [];

  for (const qari of qaris) {
    const qariRawDir = path.join(rawAudioDir, qari.qariSlug);
    const surahJsonPath = path.join(qariRawDir, 'surah.json');
    const segmentsJsonPath = path.join(qariRawDir, 'segments.json');

    const qulDurations = loadQulSurahDurations(surahJsonPath);
    const qulSegmentsMap = loadQulSegmentsMap(segmentsJsonPath);
    const hasQulRaw = qulSegmentsMap !== null;
    const sourceMode: QuranCoreSourceMode = hasQulRaw ? 'qul_verified' : 'fixture_test';

    const segOutDir = path.join(outDir, 'audio', qari.qariSlug, 'segments');
    fs.mkdirSync(segOutDir, { recursive: true });

    const manifestSegments: Record<string, QuranQariSegmentRef> = {};

    for (const surahNumber of surahNumbers) {
      const surahPadded = padSurahNumber(surahNumber);
      const expectedAyahCount = EXPECTED_SURAH_AYAH_COUNTS[surahNumber];
      const audioR2Key = buildRelativeAudioR2Key(qari.qariSlug, surahNumber);

      let ayahsTiming: Record<string, QuranAyahAudioTiming> = {};
      let durationSec = 0;

      if (hasQulRaw && qulSegmentsMap) {
        let maxEndMs = 0;
        for (let ayahNum = 1; ayahNum <= expectedAyahCount; ayahNum += 1) {
          const verseKey = `${surahNumber}:${ayahNum}`;
          const rawEntry = qulSegmentsMap.get(verseKey);
          if (!rawEntry) {
            throw new Error(
              `Missing QUL audio timing entry for ${verseKey} in ${segmentsJsonPath}.`
            );
          }
          const validated = normalizeAndValidateAyahTiming(verseKey, rawEntry);
          ayahsTiming[verseKey] = validated;
          if (validated.timestampToMs > maxEndMs) {
            maxEndMs = validated.timestampToMs;
          }
        }
        durationSec =
          qulDurations?.get(surahNumber) ?? Math.max(1, Math.ceil(maxEndMs / 1000));
      } else {
        const fixture = buildFixtureSurahTimings(surahNumber, coreOutDir);
        ayahsTiming = fixture.ayahs;
        durationSec = fixture.durationSec;
      }

      const segmentPack: QuranAudioSegmentPack = {
        schemaVersion: '1.0',
        sourceMode,
        surahNumber,
        qariSlug: qari.qariSlug,
        audioR2Key,
        durationSec,
        ayahs: ayahsTiming,
      };

      const rawJson = JSON.stringify(segmentPack);
      if (FORBIDDEN_EXTERNAL_URL_RE.test(rawJson)) {
        throw new Error(
          `Forbidden external CDN/HTTP URL leaked into audio segment pack ${qari.qariSlug}/${surahPadded}.`
        );
      }

      const gzBuf = gzipSync(Buffer.from(rawJson, 'utf8'), { level: 9 });
      const sha256 = createHash('sha256').update(gzBuf).digest('hex');
      const outFile = path.join(segOutDir, `${surahPadded}.json.gz`);
      fs.writeFileSync(outFile, gzBuf);
      emittedFiles.push(outFile);

      manifestSegments[surahPadded] = {
        surahNumber,
        segmentsR2Key: `quran/audio/${qari.qariSlug}/segments/${surahPadded}.json.gz`,
        audioR2Key,
        sha256,
        gzipBytes: gzBuf.byteLength,
        durationSec,
      };
    }

    qarisCompiled[qari.qariSlug] = {
      qariSlug: qari.qariSlug,
      displayNameEn: qari.displayNameEn,
      displayNameUr: qari.displayNameUr,
      displayNameAr: qari.displayNameAr,
      style: qari.style,
      bitrateKbps: qari.bitrateKbps,
      sourceMode,
      surahCount: surahNumbers.length,
      segments: manifestSegments,
    };
  }

  // Register compiled Qaris inside manifest.json (if manifest exists, update in-place)
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(
      fs.readFileSync(manifestPath, 'utf8')
    ) as QuranR2Manifest;
    manifest.qaris = {
      ...(manifest.qaris ?? {}),
      ...qarisCompiled,
    };
    manifest.generatedAtIso = new Date().toISOString();
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  if (!options.silent) {
    const slugs = Object.keys(qarisCompiled).join(', ');
    console.log(
      `[Quran Audio Segments Compiler] Compiled ${emittedFiles.length} segment packs across Qaris: ${slugs}`
    );
  }

  return {
    outDir,
    manifestPath,
    qarisCompiled,
    emittedFiles,
  };
}

// CLI Entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  compileQariAudioSegments();
}
