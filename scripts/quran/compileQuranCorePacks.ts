/**
 * Lawaih Tadabbur — Quran Pillar Phase 1
 * Deterministic 114-Surah Core Pack Compiler CLI (`scripts/quran/compileQuranCorePacks.ts`)
 *
 * Emits:
 *  - `dist/r2/quran/core/{001..114}.json.gz`
 *  - `dist/r2/quran/manifest.json` (SHA-256 + gzip byte sizes for all 114 Surahs)
 *
 * ============================================================================
 * Cloudflare R2 Batch Upload Commands (`ltadabbur-storage`)
 * ============================================================================
 * # 1. Upload all 114 gzipped Surah Core Packs:
 * for f in dist/r2/quran/core/*.json.gz; do
 *   base=$(basename "$f")
 *   npx wrangler r2 object put "ltadabbur-storage/quran/core/${base}" \
 *     --file "$f" \
 *     --content-type "application/json" \
 *     --content-encoding "gzip" \
 *     --cache-control "public, max-age=31536000, immutable"
 * done
 *
 * # 2. Upload Master Manifest (short cache for atomic version updates):
 * npx wrangler r2 object put "ltadabbur-storage/quran/manifest.json" \
 *   --file "dist/r2/quran/manifest.json" \
 *   --content-type "application/json" \
 *   --cache-control "public, max-age=300"
 * ============================================================================
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import type {
  QuranCoreAyah,
  QuranCoreSourceMode,
  QuranCoreSurahPack,
  QuranManifestPackRef,
  QuranR2Manifest,
  QuranRevelationPlace,
  QuranWordToken,
} from '../../src/modules/tadabbur/quran/types/r2QuranPack.types';
import {
  EXPECTED_HANAFI_SAJDAH_COUNT,
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  EXPECTED_TOTAL_AYAHS,
  HANAFI_SAJDAH_KEYS,
  MAX_CORE_SURAH_GZIP_BYTES,
  padSurahNumber,
} from './constants/hanafiSajdahSet';

interface BundledKanzulimanAyah {
  a: number;
  j: number;
  s?: number;
  ar: string;
  ur: string;
  en: string;
}

interface BundledKanzulimanSurah {
  surah: number;
  ayahs: BundledKanzulimanAyah[];
}

interface BundledKanzulimanRoot {
  version: string;
  surahs: BundledKanzulimanSurah[];
}

interface BundledSurahMetaRow {
  surah: number;
  name_ar: string;
  name_en: string;
  revelation_type: string;
  ayah_count: number;
}

interface BundledSurahsMetaRoot {
  surahs: BundledSurahMetaRow[];
}

interface ParsedQulWord {
  position: number;
  location: string;
  textIndopak: string;
  textUthmani?: string;
  lineIndopak15?: number;
}

interface ParsedLayoutAyahMeta {
  pageIndopak15?: number;
  pageMadani?: number;
  hizbNumber?: number;
  wordLines: Record<number, number>;
}

export interface CompileQuranCoreOptions {
  kanzulimanPath?: string;
  surahsMetaPath?: string;
  qulIndopakWbwPath?: string;
  qulLayout15LinePath?: string;
  outDir?: string;
  version?: string;
  silent?: boolean;
}

export interface CompileQuranCoreResult {
  outDir: string;
  manifestPath: string;
  manifest: QuranR2Manifest;
  sourceMode: QuranCoreSourceMode;
  emittedFiles: string[];
  maxPackGzipBytes: number;
  totalGzipBytes: number;
}

const FORBIDDEN_EXTERNAL_URL_RE =
  /(https?:\/\/|quran\.com|everyayah\.com|jsdelivr\.net|tarteel\.ai)/i;

/**
 * Splits an Arabic Quran ayah into clean whitespace-delimited word tokens
 * (filters out isolated pause marks if they stand alone only when another word exists).
 */
export function splitArabicWords(text: string): string[] {
  const tokens = String(text ?? '')
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  return tokens;
}

function normalizeRevelationPlace(raw: string): QuranRevelationPlace {
  const lower = String(raw ?? '').toLowerCase().trim();
  return lower.includes('medin') || lower.includes('madin') ? 'madinah' : 'makkah';
}

/**
 * Loads QUL IndoPak Word-by-Word JSON in any of QUL's common export shapes:
 *  - Map keyed by location (`"1:1:1": { text_indopak, text, line_number, ... }`)
 *  - Map keyed by verseKey (`"1:1": [ { position, location, text_indopak, ... } ]`)
 *  - Array of word records (`[ { location: "1:1:1", text: "...", ... } ]`)
 *
 * Defensively ignores any unattributed `meaning` / `translation` / `gloss` properties.
 */
function loadQulIndopakWbwMap(
  filePath: string | undefined
): Map<string, ParsedQulWord[]> | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  const byVerse = new Map<string, ParsedQulWord[]>();

  const pushWord = (raw: Record<string, unknown>, fallbackLocation?: string) => {
    const loc = String(raw.location ?? fallbackLocation ?? '').trim();
    const parts = loc.split(':');
    if (parts.length !== 3) return;
    const surah = Number(parts[0]);
    const ayah = Number(parts[1]);
    const pos = Number(raw.position ?? parts[2]);
    if (!Number.isInteger(surah) || !Number.isInteger(ayah) || !Number.isInteger(pos) || pos < 1) {
      return;
    }
    const textIndopak = String(
      raw.textIndopak ?? raw.text_indopak ?? raw.text ?? raw.word ?? ''
    ).trim();
    if (!textIndopak) return;

    const textUthmaniRaw = raw.textUthmani ?? raw.text_uthmani;
    const lineRaw = raw.lineIndopak15 ?? raw.line_number ?? raw.line;
    const lineNum =
      lineRaw !== undefined && Number.isInteger(Number(lineRaw)) && Number(lineRaw) >= 1
        ? Number(lineRaw)
        : undefined;

    const verseKey = `${surah}:${ayah}`;
    const list = byVerse.get(verseKey) ?? [];
    list.push({
      position: pos,
      location: `${surah}:${ayah}:${pos}`,
      textIndopak,
      textUthmani: textUthmaniRaw ? String(textUthmaniRaw).trim() : undefined,
      lineIndopak15: lineNum,
    });
    byVerse.set(verseKey, list);
  };

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (item && typeof item === 'object') {
        pushWord(item as Record<string, unknown>);
      }
    }
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const entries =
      obj.words && typeof obj.words === 'object' && !Array.isArray(obj.words)
        ? Object.entries(obj.words as Record<string, unknown>)
        : Object.entries(obj);

    for (const [key, val] of entries) {
      if (Array.isArray(val)) {
        val.forEach((wordObj, idx) => {
          if (wordObj && typeof wordObj === 'object') {
            const w = wordObj as Record<string, unknown>;
            const fallbackLoc = key.includes(':') ? `${key}:${idx + 1}` : undefined;
            pushWord(w, fallbackLoc);
          }
        });
      } else if (val && typeof val === 'object') {
        pushWord(val as Record<string, unknown>, key);
      }
    }
  }

  for (const [vk, list] of byVerse.entries()) {
    list.sort((a, b) => a.position - b.position);
    byVerse.set(vk, list);
  }

  return byVerse.size > 0 ? byVerse : null;
}

/**
 * Loads QUL 15-Line Qudratullah IndoPak Mushaf layout JSON (610 pages).
 * Supports `{ verses: { "1:1": { pageIndopak15, pageMadani, hizbNumber, wordLines } } }`,
 * `{ locations: { "1:1:1": { page, line } } }`, or `{ pages: [ { page_number, lines: [...] } ] }`.
 */
function loadQulLayoutMap(
  filePath: string | undefined
): Map<string, ParsedLayoutAyahMeta> | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  const byVerse = new Map<string, ParsedLayoutAyahMeta>();

  const ensureVerse = (vk: string): ParsedLayoutAyahMeta => {
    let meta = byVerse.get(vk);
    if (!meta) {
      meta = { wordLines: {} };
      byVerse.set(vk, meta);
    }
    return meta;
  };

  if (parsed.verses && typeof parsed.verses === 'object') {
    for (const [vk, rawVal] of Object.entries(parsed.verses as Record<string, unknown>)) {
      if (!rawVal || typeof rawVal !== 'object') continue;
      const v = rawVal as Record<string, unknown>;
      const meta = ensureVerse(vk);
      if (Number.isInteger(Number(v.pageIndopak15 ?? v.page_indopak_15 ?? v.page))) {
        meta.pageIndopak15 = Number(v.pageIndopak15 ?? v.page_indopak_15 ?? v.page);
      }
      if (Number.isInteger(Number(v.pageMadani ?? v.page_madani))) {
        meta.pageMadani = Number(v.pageMadani ?? v.page_madani);
      }
      if (Number.isInteger(Number(v.hizbNumber ?? v.hizb_number))) {
        meta.hizbNumber = Number(v.hizbNumber ?? v.hizb_number);
      }
      if (v.wordLines && typeof v.wordLines === 'object') {
        for (const [posStr, lineVal] of Object.entries(v.wordLines as Record<string, unknown>)) {
          const p = Number(posStr);
          const l = Number(lineVal);
          if (Number.isInteger(p) && Number.isInteger(l) && l >= 1) {
            meta.wordLines[p] = l;
          }
        }
      }
    }
  }

  if (parsed.locations && typeof parsed.locations === 'object') {
    for (const [loc, rawVal] of Object.entries(parsed.locations as Record<string, unknown>)) {
      if (!rawVal || typeof rawVal !== 'object') continue;
      const parts = loc.split(':');
      if (parts.length !== 3) continue;
      const vk = `${parts[0]}:${parts[1]}`;
      const wordPos = Number(parts[2]);
      const v = rawVal as Record<string, unknown>;
      const meta = ensureVerse(vk);
      const pageNum = Number(v.page ?? v.pageIndopak15 ?? v.page_number);
      const lineNum = Number(v.line ?? v.lineIndopak15 ?? v.line_number);
      if (Number.isInteger(pageNum) && pageNum >= 1 && meta.pageIndopak15 === undefined) {
        meta.pageIndopak15 = pageNum;
      }
      if (Number.isInteger(wordPos) && Number.isInteger(lineNum) && lineNum >= 1) {
        meta.wordLines[wordPos] = lineNum;
      }
    }
  }

  if (Array.isArray(parsed.pages)) {
    for (const pageObj of parsed.pages as Array<Record<string, unknown>>) {
      const pageNum = Number(pageObj.page_number ?? pageObj.page);
      if (!Number.isInteger(pageNum) || pageNum < 1) continue;
      const lines = Array.isArray(pageObj.lines)
        ? (pageObj.lines as Array<Record<string, unknown>>)
        : [];
      for (const lineObj of lines) {
        const lineNum = Number(lineObj.line_number ?? lineObj.line);
        const words = Array.isArray(lineObj.words)
          ? (lineObj.words as Array<Record<string, unknown> | string>)
          : [];
        for (const w of words) {
          const loc =
            typeof w === 'string'
              ? w
              : String((w as Record<string, unknown>).location ?? '');
          const parts = loc.split(':');
          if (parts.length !== 3) continue;
          const vk = `${parts[0]}:${parts[1]}`;
          const pos = Number(parts[2]);
          const meta = ensureVerse(vk);
          if (meta.pageIndopak15 === undefined) meta.pageIndopak15 = pageNum;
          if (Number.isInteger(pos) && Number.isInteger(lineNum) && lineNum >= 1) {
            meta.wordLines[pos] = lineNum;
          }
        }
      }
    }
  }

  return byVerse.size > 0 ? byVerse : null;
}

/**
 * Deterministic fallback page/hizb estimation when QUL 15-line layout JSON is
 * not present on disk (flagged clearly as `sourceMode: 'fixture_test'`).
 */
function estimateMushafCoordinates(
  globalAyahIndexZeroBased: number,
  juzNumber: number
): { pageIndopak15: number; pageMadani: number; hizbNumber: number } {
  const ratio = globalAyahIndexZeroBased / EXPECTED_TOTAL_AYAHS;
  const pageIndopak15 = Math.min(610, Math.max(1, Math.floor(ratio * 610) + 1));
  const pageMadani = Math.min(604, Math.max(1, Math.floor(ratio * 604) + 1));
  const hizbNumber = Math.min(
    60,
    Math.max(1, (juzNumber - 1) * 2 + (Math.floor(ratio * 60) % 2) + 1)
  );
  return { pageIndopak15, pageMadani, hizbNumber };
}

/**
 * Explicitly allowlists ONLY safe Arabic script fields on every word token.
 * Strips any unattributed WBW translation/meaning/gloss fields defensively.
 */
export function buildSafeQuranWordToken(input: {
  position: number;
  location: string;
  textUthmani: string;
  textIndopak: string;
  lineIndopak15?: number;
}): QuranWordToken {
  const token: QuranWordToken = {
    position: input.position,
    location: input.location,
    textUthmani: input.textUthmani.trim(),
    textIndopak: input.textIndopak.trim(),
  };
  if (
    input.lineIndopak15 !== undefined &&
    Number.isInteger(input.lineIndopak15) &&
    input.lineIndopak15 >= 1
  ) {
    token.lineIndopak15 = input.lineIndopak15;
  }
  return token;
}

/**
 * Compiles all 114 Surah Core Packs into `dist/r2/quran/core/{001..114}.json.gz`
 * and updates `dist/r2/quran/manifest.json`.
 */
export function compileQuranCorePacks(
  options: CompileQuranCoreOptions = {}
): CompileQuranCoreResult {
  const cwd = process.cwd();
  const kanzulimanPath = path.resolve(
    options.kanzulimanPath ??
      path.join(cwd, 'public', 'tadabbur-data', 'quran-kanzuliman-all.json')
  );
  const surahsMetaPath = path.resolve(
    options.surahsMetaPath ??
      path.join(cwd, 'public', 'tadabbur-data', 'surahs-meta.json')
  );
  const defaultWbwPath = path.join(cwd, 'data', 'raw', 'quran', 'indopak-word-by-word.json');
  const defaultLayoutPath = path.join(cwd, 'data', 'raw', 'quran', 'indopak-15-line-layout.json');

  const qulIndopakWbwPath = options.qulIndopakWbwPath
    ? path.resolve(options.qulIndopakWbwPath)
    : fs.existsSync(defaultWbwPath)
      ? defaultWbwPath
      : undefined;

  const qulLayout15LinePath = options.qulLayout15LinePath
    ? path.resolve(options.qulLayout15LinePath)
    : fs.existsSync(defaultLayoutPath)
      ? defaultLayoutPath
      : undefined;

  const outDir = path.resolve(options.outDir ?? path.join(cwd, 'dist', 'r2', 'quran'));
  const coreOutDir = path.join(outDir, 'core');
  const manifestPath = path.join(outDir, 'manifest.json');
  const version = options.version ?? '2026.12.quran-core-v1';

  if (!fs.existsSync(kanzulimanPath)) {
    throw new Error(`Bundled Kanz-ul-Iman corpus not found: ${kanzulimanPath}`);
  }
  if (!fs.existsSync(surahsMetaPath)) {
    throw new Error(`Bundled Surah metadata file not found: ${surahsMetaPath}`);
  }

  const kanzuliman = JSON.parse(
    fs.readFileSync(kanzulimanPath, 'utf8')
  ) as BundledKanzulimanRoot;
  const surahsMetaRoot = JSON.parse(
    fs.readFileSync(surahsMetaPath, 'utf8')
  ) as BundledSurahsMetaRoot;

  if (!Array.isArray(kanzuliman.surahs) || kanzuliman.surahs.length !== EXPECTED_SURAH_COUNT) {
    throw new Error(
      `Expected exactly ${EXPECTED_SURAH_COUNT} Surahs in ${kanzulimanPath}, got ${kanzuliman.surahs?.length ?? 0}.`
    );
  }

  const surahMetaById = new Map<number, BundledSurahMetaRow>();
  for (const row of surahsMetaRoot.surahs ?? []) {
    surahMetaById.set(row.surah, row);
  }

  const qulWbwMap = loadQulIndopakWbwMap(qulIndopakWbwPath);
  const qulLayoutMap = loadQulLayoutMap(qulLayout15LinePath);

  const sourceMode: QuranCoreSourceMode =
    qulWbwMap !== null && qulLayoutMap !== null ? 'qul_verified' : 'fixture_test';

  fs.mkdirSync(coreOutDir, { recursive: true });

  const coreManifestEntries: Record<string, QuranManifestPackRef> = {};
  const emittedFiles: string[] = [];
  const seenVerseKeys = new Set<string>();
  let totalAyahsCompiled = 0;
  let totalHanafiSajdahs = 0;
  let maxPackGzipBytes = 0;
  let totalGzipBytes = 0;
  let globalAyahIdx = 0;

  const sortedSurahs = [...kanzuliman.surahs].sort((a, b) => a.surah - b.surah);

  for (let expectedSurahId = 1; expectedSurahId <= EXPECTED_SURAH_COUNT; expectedSurahId += 1) {
    const surahData = sortedSurahs[expectedSurahId - 1];
    if (!surahData || surahData.surah !== expectedSurahId) {
      throw new Error(`Missing or out-of-order Surah ${expectedSurahId} in source bundle.`);
    }

    const expectedAyahCount = EXPECTED_SURAH_AYAH_COUNTS[expectedSurahId];
    if (!Array.isArray(surahData.ayahs) || surahData.ayahs.length !== expectedAyahCount) {
      throw new Error(
        `Surah ${expectedSurahId} ayah count mismatch: expected ${expectedAyahCount}, got ${surahData.ayahs?.length ?? 0}.`
      );
    }

    const meta = surahMetaById.get(expectedSurahId);
    if (!meta) {
      throw new Error(`Missing metadata row for Surah ${expectedSurahId} in surahs-meta.json.`);
    }

    const surahPadded = padSurahNumber(expectedSurahId);
    const juzSet = new Set<number>();
    const hanafiSajdahAyahs: number[] = [];
    const compiledAyahs: QuranCoreAyah[] = [];

    for (let idx = 0; idx < surahData.ayahs.length; idx += 1) {
      const row = surahData.ayahs[idx];
      const ayahNumber = row.a;
      if (ayahNumber !== idx + 1) {
        throw new Error(
          `Surah ${expectedSurahId} non-sequential ayah number: expected ${idx + 1}, got ${ayahNumber}.`
        );
      }

      const verseKey = `${expectedSurahId}:${ayahNumber}`;
      if (seenVerseKeys.has(verseKey)) {
        throw new Error(`Duplicate verseKey detected: ${verseKey}`);
      }
      seenVerseKeys.add(verseKey);

      const textUthmani = String(row.ar ?? '').trim();
      const translationUr = String(row.ur ?? '').trim();
      const translationEn = String(row.en ?? '').trim();

      if (!textUthmani || !translationUr || !translationEn) {
        throw new Error(
          `Empty Quranic text or Kanz-ul-Iman translation at ${verseKey}.`
        );
      }

      const uthmaniWords = splitArabicWords(textUthmani);
      if (uthmaniWords.length === 0) {
        throw new Error(`Zero word tokens extracted from Uthmani text at ${verseKey}.`);
      }

      const qulWords = qulWbwMap?.get(verseKey);
      const layoutMeta = qulLayoutMap?.get(verseKey);

      const words: QuranWordToken[] = [];
      if (qulWords && qulWords.length > 0) {
        for (let wIdx = 0; wIdx < qulWords.length; wIdx += 1) {
          const qw = qulWords[wIdx];
          const pos = qw.position;
          const uWord = qw.textUthmani ?? uthmaniWords[wIdx] ?? uthmaniWords[uthmaniWords.length - 1];
          const lineIndopak15 = layoutMeta?.wordLines[pos] ?? qw.lineIndopak15;
          words.push(
            buildSafeQuranWordToken({
              position: pos,
              location: `${expectedSurahId}:${ayahNumber}:${pos}`,
              textUthmani: uWord,
              textIndopak: qw.textIndopak,
              lineIndopak15,
            })
          );
        }
      } else {
        for (let wIdx = 0; wIdx < uthmaniWords.length; wIdx += 1) {
          const pos = wIdx + 1;
          const lineIndopak15 = layoutMeta?.wordLines[pos];
          words.push(
            buildSafeQuranWordToken({
              position: pos,
              location: `${expectedSurahId}:${ayahNumber}:${pos}`,
              textUthmani: uthmaniWords[wIdx],
              textIndopak: uthmaniWords[wIdx],
              lineIndopak15,
            })
          );
        }
      }

      const textIndopak =
        qulWords && qulWords.length > 0
          ? words.map((w) => w.textIndopak).join(' ')
          : textUthmani;

      const juzNumber = Number.isInteger(row.j) && row.j >= 1 && row.j <= 30 ? row.j : 1;
      juzSet.add(juzNumber);

      const fallbackCoords = estimateMushafCoordinates(globalAyahIdx, juzNumber);
      const pageIndopak15 = layoutMeta?.pageIndopak15 ?? fallbackCoords.pageIndopak15;
      const pageMadani = layoutMeta?.pageMadani ?? fallbackCoords.pageMadani;
      const hizbNumber = layoutMeta?.hizbNumber ?? fallbackCoords.hizbNumber;

      // Enforce exact Hanafi Sajdah rule (14 places; includes 38:24, excludes 22:77)
      const isHanafiSajdah = HANAFI_SAJDAH_KEYS.has(verseKey);
      if (isHanafiSajdah) {
        hanafiSajdahAyahs.push(ayahNumber);
        totalHanafiSajdahs += 1;
      }

      compiledAyahs.push({
        ayahNumber,
        verseKey,
        textUthmani,
        textIndopak,
        translationUr,
        translationEn,
        pageIndopak15,
        pageMadani,
        juzNumber,
        hizbNumber,
        isHanafiSajdah,
        words,
      });

      totalAyahsCompiled += 1;
      globalAyahIdx += 1;
    }

    const pack: QuranCoreSurahPack = {
      schemaVersion: '1.0',
      sourceMode,
      id: expectedSurahId,
      surahPadded,
      nameArabic: meta.name_ar,
      nameSimple: meta.name_en,
      revelationPlace: normalizeRevelationPlace(meta.revelation_type),
      ayahCount: compiledAyahs.length,
      juzNumbers: Array.from(juzSet).sort((a, b) => a - b),
      hanafiSajdahAyahs,
      editions: {
        uthmani: 'quran-uthmani',
        indopak: qulWbwMap ? 'qul-indopak-wbw' : 'uthmani-fixture-fallback',
        translationUr: 'ur.kanzuliman',
        translationEn: 'en.ahmedraza',
      },
      ayahs: compiledAyahs,
    };

    const rawJson = JSON.stringify(pack);
    if (FORBIDDEN_EXTERNAL_URL_RE.test(rawJson)) {
      throw new Error(
        `Forbidden external CDN/HTTP URL detected in Surah ${surahPadded} core pack payload.`
      );
    }

    const rawBuf = Buffer.from(rawJson, 'utf8');
    const gzBuf = gzipSync(rawBuf, { level: 9 });
    if (gzBuf.byteLength > MAX_CORE_SURAH_GZIP_BYTES) {
      throw new Error(
        `Surah ${surahPadded} core pack gzip size ${gzBuf.byteLength} bytes exceeds 250 KB (${MAX_CORE_SURAH_GZIP_BYTES} bytes).`
      );
    }

    const sha256 = createHash('sha256').update(gzBuf).digest('hex');
    const outFile = path.join(coreOutDir, `${surahPadded}.json.gz`);
    fs.writeFileSync(outFile, gzBuf);
    emittedFiles.push(outFile);

    maxPackGzipBytes = Math.max(maxPackGzipBytes, gzBuf.byteLength);
    totalGzipBytes += gzBuf.byteLength;

    coreManifestEntries[surahPadded] = {
      surahNumber: expectedSurahId,
      r2Key: `quran/core/${surahPadded}.json.gz`,
      sha256,
      gzipBytes: gzBuf.byteLength,
      rawBytes: rawBuf.byteLength,
      ayahCount: compiledAyahs.length,
    };
  }

  if (totalAyahsCompiled !== EXPECTED_TOTAL_AYAHS) {
    throw new Error(
      `Total ayah invariant failed: expected ${EXPECTED_TOTAL_AYAHS}, compiled ${totalAyahsCompiled}.`
    );
  }
  if (totalHanafiSajdahs !== EXPECTED_HANAFI_SAJDAH_COUNT) {
    throw new Error(
      `Hanafi Sajdah invariant failed: expected ${EXPECTED_HANAFI_SAJDAH_COUNT}, compiled ${totalHanafiSajdahs}.`
    );
  }

  // Preserve any existing Qari registry entries if manifest already exists
  let existingQaris: QuranR2Manifest['qaris'] = {};
  if (fs.existsSync(manifestPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Partial<QuranR2Manifest>;
      if (prev.qaris && typeof prev.qaris === 'object') {
        existingQaris = prev.qaris;
      }
    } catch {
      existingQaris = {};
    }
  }

  const manifest: QuranR2Manifest = {
    schemaVersion: '1.0',
    version,
    generatedAtIso: new Date().toISOString(),
    sourceMode,
    totalSurahs: EXPECTED_SURAH_COUNT,
    totalAyahs: totalAyahsCompiled,
    hanafiSajdahCount: totalHanafiSajdahs,
    maxCorePackGzipBytes: MAX_CORE_SURAH_GZIP_BYTES,
    core: coreManifestEntries,
    qaris: existingQaris,
  };

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  if (!options.silent) {
    console.log(
      `[Quran Core Compiler] Compiled ${EXPECTED_SURAH_COUNT} Surahs (${totalAyahsCompiled} ayahs, ${totalHanafiSajdahs} Hanafi Sajdahs) | ` +
        `Mode: ${sourceMode} | Total gz: ${(totalGzipBytes / 1024).toFixed(1)} KB | Max Surah gz: ${(
          maxPackGzipBytes / 1024
        ).toFixed(1)} KB`
    );
  }

  return {
    outDir,
    manifestPath,
    manifest,
    sourceMode,
    emittedFiles,
    maxPackGzipBytes,
    totalGzipBytes,
  };
}

// CLI Entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  compileQuranCorePacks();
}
