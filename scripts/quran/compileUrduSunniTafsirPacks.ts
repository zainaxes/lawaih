/**
 * Lawaih Tadabbur — Quran Pillar Phase 3
 * Hybrid Urdu Ahl-us-Sunnah Tafsir Compiler CLI
 * (`scripts/quran/compileUrduSunniTafsirPacks.ts`)
 *
 * Compiles verified Hanafi/Maturidi Urdu Tafsirs into gzipped per-Surah Cloudflare R2 packs:
 *  - `ur-khazain-ul-irfan`  (Khazain-ul-Irfan — Sadr-ul-Afazil Allama Naeem-ud-Din Muradabadi)
 *  - `ur-noor-ul-irfan`     (Tafsir Noor-ul-Irfan — Hakim-ul-Ummat Mufti Ahmad Yar Khan Naeemi)
 *  - `ur-sirat-ul-jinan`    (Tafsir Sirat-ul-Jinan — Mufti Muhammad Qasim Attari, plug-and-play)
 *
 * Supported Local Inputs (`data/raw/tafsir/{editionSlug}/`):
 *  1. Clean Structured JSON (`structured.json`) keyed by `"surah:ayah"` (ASCII or Urdu numerals)
 *  2. Archive HOCR / Page-Indexed JSON (`archive_pages.json` + optional `_page_numbers.json`)
 *  3. Offline Deterministic Fixture Fallback (`sourceMode: 'fixture_test'`) when raw datasets
 *     are not yet present on disk.
 *
 * Zero-Garbled-Text Invariant:
 *  - Every passage is scored via `scoreUrduTafsirText` (`>= 0.90` required).
 *  - Passing entries emit `renderMode: 'verbatim_text'` (strictly verbatim scholar text, zero LLM rewrites).
 *  - Failing entries emit `renderMode: 'pdf_page_fallback'` with `textHtml: ''` + exact page-pinned
 *    `pdfRef: { pdfR2Key, pageIndex }` AND are logged to `dist/r2/quran/urdu_tafsir_review_queue.json`.
 *
 * Cloudflare R2 Batch Upload Commands (after running `npx tsx scripts/quran/auditUrduTafsirsR2.ts`):
 * ```bash
 * # 1. Upload compiled Urdu Sunni Tafsir Surah packs (`ur-khazain-ul-irfan`, `ur-noor-ul-irfan`, `ur-sirat-ul-jinan`):
 * for edition in ur-khazain-ul-irfan ur-noor-ul-irfan ur-sirat-ul-jinan; do
 *   if [ -d "dist/r2/quran/tafsir/$edition" ]; then
 *     for f in dist/r2/quran/tafsir/$edition/*.json.gz; do
 *       wrangler r2 object put "ltadabbur-storage/quran/tafsir/$edition/$(basename "$f")" \
 *         --file "$f" --content-type "application/json" --content-encoding "gzip"
 *     done
 *   fi
 * done
 *
 * # 2. Upload page-pinned scholar PDFs for 1-tap verification & OCR fallback:
 * wrangler r2 object put "ltadabbur-storage/quran/pdfs/khazain-ul-irfan.pdf" \
 *   --file "data/raw/pdfs/khazain-ul-irfan.pdf" --content-type "application/pdf"
 * wrangler r2 object put "ltadabbur-storage/quran/pdfs/noor-ul-irfan.pdf" \
 *   --file "data/raw/pdfs/noor-ul-irfan.pdf" --content-type "application/pdf"
 * for vol in $(seq 1 10); do
 *   if [ -f "data/raw/pdfs/sirat-ul-jinan-vol-${vol}.pdf" ]; then
 *     wrangler r2 object put "ltadabbur-storage/quran/pdfs/sirat-ul-jinan-vol-${vol}.pdf" \
 *       --file "data/raw/pdfs/sirat-ul-jinan-vol-${vol}.pdf" --content-type "application/pdf"
 *   fi
 * done
 *
 * # 3. Upload updated master manifest:
 * wrangler r2 object put "ltadabbur-storage/quran/manifest.json" \
 *   --file "dist/r2/quran/manifest.json" --content-type "application/json"
 * ```
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import type {
  QuranCoreSourceMode,
  QuranR2Manifest,
  QuranTafsirEditionMeta,
  QuranTafsirEntry,
  QuranTafsirManifestEntry,
  QuranTafsirPdfRef,
  QuranTafsirSurahPack,
  QuranTafsirSurahPackRef,
  UrduTafsirReviewQueue,
  UrduTafsirReviewQueueItem,
} from '../../src/modules/tadabbur/quran/types/r2QuranPack.types';
import {
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  EXPECTED_TOTAL_AYAHS,
  HANAFI_SAJDAH_KEYS,
  padSurahNumber,
} from './constants/hanafiSajdahSet';
import { assertUrduSunniTafsirAllowed } from './constants/sunniTafsirRegistry';
import {
  extractUrduFootnoteNumbers,
  normalizeUrduDisplayText,
  parseAndValidateVerseKey,
  scoreUrduTafsirText,
} from './utils/urduOcrQualityGate';

const FORBIDDEN_EXTERNAL_URL_RE =
  /(https?:\/\/|jsdelivr\.net|qul\.tarteel\.ai|altafsir\.com|quran\.com|everyayah\.com)/i;

const DEFAULT_URDU_EDITIONS = ['ur-khazain-ul-irfan', 'ur-noor-ul-irfan'] as const;

export interface CompileUrduTafsirOptions {
  /** Urdu Sunni edition slugs to compile (default: Khazain-ul-Irfan & Noor-ul-Irfan + Sirat-ul-Jinan if present). */
  editionSlugs?: string[];
  /** Root directory containing raw Urdu Tafsir folders (default: `<cwd>/data/raw/tafsir`). */
  rawTafsirDir?: string;
  /** Output directory for R2 packs & manifest (default: `<cwd>/dist/r2/quran`). */
  outDir?: string;
  /** Optional subset of Surah numbers (1..114) to compile (default: all 114). */
  surahNumbers?: number[];
  /** Allow deterministic offline fixture generation when raw files are absent. Defaults to true. */
  allowFixtureFallback?: boolean;
  /** Suppress CLI console logging during automated tests. */
  silent?: boolean;
}

export interface CompiledUrduEditionSummary {
  slug: string;
  sourceMode: QuranCoreSourceMode;
  surahCount: number;
  totalCoveredAyahs: number;
  verbatimCount: number;
  pdfFallbackCount: number;
  totalPointers: number;
  totalGzipBytes: number;
  rejectedOutOfBoundsKeys: string[];
}

export interface CompileUrduTafsirResult {
  outDir: string;
  manifestPath: string;
  reviewQueuePath: string;
  totalPacksEmitted: number;
  totalReviewQueued: number;
  rejectedOutOfBoundsKeys: string[];
  compiledEditions: Record<string, CompiledUrduEditionSummary>;
}

interface RawUrduPassage {
  surah: number;
  ayah: number;
  verseKey: string;
  rawText: string;
  explicitGroupKeys: string[];
  explicitFootnotes: string[];
  pageIndex?: number;
  pageLabel?: string;
  pdfR2Key?: string;
  volume?: number;
}

interface StructuredEntryObject {
  text?: string;
  textHtml?: string;
  ayahKeys?: string[];
  ayah_keys?: string[];
  pageIndex?: number;
  page?: number;
  pageLabel?: string;
  pdfR2Key?: string;
  volume?: number;
  footnoteNumbers?: string[];
}

interface ArchivePageEntry {
  verseKey?: string;
  ayahKey?: string;
  ayah?: number;
  surah?: number;
  text?: string;
  textHtml?: string;
  ayahKeys?: string[];
  ayah_keys?: string[];
  footnoteNumbers?: string[];
}

interface ArchivePageRecord {
  pageIndex?: number;
  page?: number;
  pageLabel?: string;
  pdfR2Key?: string;
  volume?: number;
  entries?: ArchivePageEntry[];
  ayahs?: Record<string, string | StructuredEntryObject>;
  text?: string;
}

/**
 * Canonical 10-volume Surah-to-Volume mapping for *Tafsir Sirat-ul-Jinan*
 * (Maktaba-tul-Madina) when an entry does not specify an explicit volume number.
 */
export function deriveSiratUlJinanVolume(surahNumber: number): number {
  if (surahNumber <= 2) return 1;
  if (surahNumber <= 5) return 2;
  if (surahNumber <= 8) return 3;
  if (surahNumber <= 11) return 4;
  if (surahNumber <= 17) return 5;
  if (surahNumber <= 25) return 6;
  if (surahNumber <= 33) return 7;
  if (surahNumber <= 45) return 8;
  if (surahNumber <= 57) return 9;
  return 10;
}

/**
 * Resolves a validated relative Cloudflare R2 PDF key (`quran/pdfs/...`) for an Urdu edition.
 */
export function resolveUrduPdfR2Key(
  meta: QuranTafsirEditionMeta,
  surahNumber: number,
  overridePdfR2Key?: string,
  volume?: number
): string {
  const template = overridePdfR2Key?.trim() || meta.pdfR2Key || `quran/pdfs/${meta.slug}.pdf`;
  const volNum =
    typeof volume === 'number' && Number.isInteger(volume) && volume >= 1
      ? volume
      : deriveSiratUlJinanVolume(surahNumber);

  const resolved = template.replace(/\{vol\}/g, String(volNum));

  if (
    !resolved.startsWith('quran/pdfs/') ||
    resolved.includes('..') ||
    resolved.includes('{vol}') ||
    FORBIDDEN_EXTERNAL_URL_RE.test(resolved)
  ) {
    throw new Error(
      `Invalid Urdu Tafsir PDF R2 key "${resolved}" for edition "${meta.slug}". Must be a clean relative path under "quran/pdfs/".`
    );
  }

  return resolved;
}

function estimateDefaultPdfPage(surahNumber: number, ayahNumber: number): number {
  // Deterministic 1-based page estimator strictly used as fallback when source omits pageIndex
  let priorAyahs = 0;
  for (let s = 1; s < surahNumber; s += 1) {
    priorAyahs += EXPECTED_SURAH_AYAH_COUNTS[s] ?? 0;
  }
  return Math.max(1, Math.floor((priorAyahs + ayahNumber - 1) / 6) + 1);
}

function wrapUrduSemanticHtml(cleaned: string): string {
  if (!cleaned) return '';
  if (/^<p>[\s\S]*<\/p>$/.test(cleaned)) return cleaned;
  return `<p>${cleaned}</p>`;
}

function readOptionalPageLabels(editionDir: string): Record<number, string> {
  const candidates = [
    path.join(editionDir, '_page_numbers.json'),
    path.join(editionDir, 'page_numbers.json'),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
    const map: Record<number, string> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>;
      const nested =
        obj.pages && typeof obj.pages === 'object' && !Array.isArray(obj.pages)
          ? (obj.pages as Record<string, unknown>)
          : obj;
      for (const [k, v] of Object.entries(nested)) {
        const idx = Number.parseInt(k, 10);
        if (Number.isInteger(idx) && idx >= 1 && (typeof v === 'string' || typeof v === 'number')) {
          map[idx] = String(v);
        }
      }
    }
    return map;
  }
  return {};
}

function ingestStructuredJson(
  filePath: string,
  allowedSurahs: Set<number>,
  rejectedOutOfBoundsKeys: string[]
): Map<number, RawUrduPassage[]> {
  const bySurah = new Map<number, RawUrduPassage[]>();
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<
    string,
    string | StructuredEntryObject
  >;

  const pointerToTarget = new Map<string, string>();
  const rawEntries = new Map<string, RawUrduPassage>();

  for (const [rawKey, value] of Object.entries(raw)) {
    const parsed = parseAndValidateVerseKey(rawKey);
    if (!parsed) {
      rejectedOutOfBoundsKeys.push(rawKey);
      continue;
    }
    if (!allowedSurahs.has(parsed.surah)) continue;

    if (typeof value === 'string') {
      const targetParsed = parseAndValidateVerseKey(value);
      if (targetParsed && targetParsed.surah === parsed.surah && targetParsed.verseKey !== parsed.verseKey) {
        pointerToTarget.set(parsed.verseKey, targetParsed.verseKey);
      } else {
        rawEntries.set(parsed.verseKey, {
          surah: parsed.surah,
          ayah: parsed.ayah,
          verseKey: parsed.verseKey,
          rawText: value,
          explicitGroupKeys: [parsed.verseKey],
          explicitFootnotes: [],
        });
      }
      continue;
    }

    if (value && typeof value === 'object') {
      const text = typeof value.textHtml === 'string' ? value.textHtml : String(value.text ?? '');
      const rawGroup = value.ayahKeys ?? value.ayah_keys ?? [parsed.verseKey];
      const validGroupKeys: string[] = [parsed.verseKey];
      for (const gk of rawGroup) {
        const gp = parseAndValidateVerseKey(String(gk));
        if (!gp) {
          rejectedOutOfBoundsKeys.push(String(gk));
          continue;
        }
        if (gp.surah === parsed.surah && !validGroupKeys.includes(gp.verseKey)) {
          validGroupKeys.push(gp.verseKey);
        }
      }

      const pageIndexCandidate =
        typeof value.pageIndex === 'number'
          ? value.pageIndex
          : typeof value.page === 'number'
            ? value.page
            : undefined;

      rawEntries.set(parsed.verseKey, {
        surah: parsed.surah,
        ayah: parsed.ayah,
        verseKey: parsed.verseKey,
        rawText: text,
        explicitGroupKeys: validGroupKeys,
        explicitFootnotes: Array.isArray(value.footnoteNumbers)
          ? value.footnoteNumbers.map(String).filter(Boolean)
          : [],
        pageIndex: pageIndexCandidate,
        pageLabel: typeof value.pageLabel === 'string' ? value.pageLabel : undefined,
        pdfR2Key: typeof value.pdfR2Key === 'string' ? value.pdfR2Key : undefined,
        volume: typeof value.volume === 'number' ? value.volume : undefined,
      });
    }
  }

  // Attach explicit string pointers onto their target passage's group list
  for (const [ptrKey, targetKey] of pointerToTarget.entries()) {
    const target = rawEntries.get(targetKey);
    if (target && !target.explicitGroupKeys.includes(ptrKey)) {
      target.explicitGroupKeys.push(ptrKey);
    }
  }

  for (const passage of rawEntries.values()) {
    const list = bySurah.get(passage.surah) ?? [];
    list.push(passage);
    bySurah.set(passage.surah, list);
  }

  return bySurah;
}

function parseRawPageTextMarkers(
  pageText: string,
  rejectedOutOfBoundsKeys: string[]
): Array<{ verseKey: string; surah: number; ayah: number; text: string }> {
  const results: Array<{ verseKey: string; surah: number; ayah: number; text: string }> = [];
  const markerRe =
    /(?:\[|\(|آیت\s*)([0-9۰-۹٠-٩]{1,3}\s*:\s*[0-9۰-۹٠-٩]{1,3})(?:\]|\)|(?=\s|$))/gu;

  const matches: Array<{ rawKey: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(pageText)) !== null) {
    matches.push({
      rawKey: m[1],
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    const next = matches[i + 1];
    const parsed = parseAndValidateVerseKey(current.rawKey);
    if (!parsed) {
      rejectedOutOfBoundsKeys.push(current.rawKey);
      continue;
    }
    const body = pageText
      .slice(current.end, next ? next.start : pageText.length)
      .trim();
    results.push({
      verseKey: parsed.verseKey,
      surah: parsed.surah,
      ayah: parsed.ayah,
      text: body,
    });
  }

  return results;
}

function ingestArchivePagesJson(
  filePath: string,
  editionDir: string,
  allowedSurahs: Set<number>,
  rejectedOutOfBoundsKeys: string[]
): Map<number, RawUrduPassage[]> {
  const bySurah = new Map<number, RawUrduPassage[]>();
  const pageLabelsMap = readOptionalPageLabels(editionDir);
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as
    | ArchivePageRecord[]
    | { pdfR2Key?: string; volume?: number; pages: ArchivePageRecord[] };

  const rootPdfR2Key =
    !Array.isArray(raw) && typeof raw.pdfR2Key === 'string' ? raw.pdfR2Key : undefined;
  const rootVolume =
    !Array.isArray(raw) && typeof raw.volume === 'number' ? raw.volume : undefined;
  const pages: ArchivePageRecord[] = Array.isArray(raw) ? raw : raw.pages ?? [];

  for (let idx = 0; idx < pages.length; idx += 1) {
    const pageRec = pages[idx];
    const pageIndex =
      typeof pageRec.pageIndex === 'number' && pageRec.pageIndex >= 1
        ? Math.floor(pageRec.pageIndex)
        : typeof pageRec.page === 'number' && pageRec.page >= 1
          ? Math.floor(pageRec.page)
          : idx + 1;
    const pageLabel = pageRec.pageLabel ?? pageLabelsMap[pageIndex];
    const pagePdfR2Key = pageRec.pdfR2Key ?? rootPdfR2Key;
    const pageVolume = pageRec.volume ?? rootVolume;

    const pushPassage = (
      rawKey: string,
      rawText: string,
      rawGroupKeys?: string[],
      rawFootnotes?: string[]
    ) => {
      const parsed = parseAndValidateVerseKey(rawKey);
      if (!parsed) {
        rejectedOutOfBoundsKeys.push(rawKey);
        return;
      }
      if (!allowedSurahs.has(parsed.surah)) return;

      const validGroupKeys: string[] = [parsed.verseKey];
      for (const gk of rawGroupKeys ?? []) {
        const gp = parseAndValidateVerseKey(String(gk));
        if (!gp) {
          rejectedOutOfBoundsKeys.push(String(gk));
          continue;
        }
        if (gp.surah === parsed.surah && !validGroupKeys.includes(gp.verseKey)) {
          validGroupKeys.push(gp.verseKey);
        }
      }

      const list = bySurah.get(parsed.surah) ?? [];
      list.push({
        surah: parsed.surah,
        ayah: parsed.ayah,
        verseKey: parsed.verseKey,
        rawText,
        explicitGroupKeys: validGroupKeys,
        explicitFootnotes: (rawFootnotes ?? []).map(String).filter(Boolean),
        pageIndex,
        pageLabel,
        pdfR2Key: pagePdfR2Key,
        volume: pageVolume,
      });
      bySurah.set(parsed.surah, list);
    };

    if (Array.isArray(pageRec.entries)) {
      for (const item of pageRec.entries) {
        const rawKey =
          item.verseKey ??
          item.ayahKey ??
          (typeof item.surah === 'number' && typeof item.ayah === 'number'
            ? `${item.surah}:${item.ayah}`
            : '');
        if (!rawKey) continue;
        pushPassage(
          rawKey,
          typeof item.textHtml === 'string' ? item.textHtml : String(item.text ?? ''),
          item.ayahKeys ?? item.ayah_keys,
          item.footnoteNumbers
        );
      }
    }

    if (pageRec.ayahs && typeof pageRec.ayahs === 'object') {
      for (const [k, v] of Object.entries(pageRec.ayahs)) {
        if (typeof v === 'string') {
          pushPassage(k, v);
        } else if (v && typeof v === 'object') {
          pushPassage(
            k,
            typeof v.textHtml === 'string' ? v.textHtml : String(v.text ?? ''),
            v.ayahKeys ?? v.ayah_keys,
            v.footnoteNumbers
          );
        }
      }
    }

    if (typeof pageRec.text === 'string' && pageRec.text.trim()) {
      const extracted = parseRawPageTextMarkers(pageRec.text, rejectedOutOfBoundsKeys);
      for (const seg of extracted) {
        pushPassage(seg.verseKey, seg.text);
      }
    }
  }

  return bySurah;
}

/**
 * Deterministic offline fixture generator (`sourceMode: 'fixture_test'`) strictly used
 * when local Archive/structured datasets are not yet placed under `data/raw/tafsir/`.
 * Emits clean Urdu Nastaleeq metadata references (never fabricated scholar commentary).
 */
function buildFixtureUrduPassages(
  meta: QuranTafsirEditionMeta,
  surahNumbers: number[]
): Map<number, RawUrduPassage[]> {
  const bySurah = new Map<number, RawUrduPassage[]>();
  const scholarUrduTitle =
    meta.slug === 'ur-khazain-ul-irfan'
      ? 'خزائن العرفان از صدر الافاضل سید محمد نعیم الدین مراد آبادی'
      : meta.slug === 'ur-noor-ul-irfan'
        ? 'تفسیر نور العرفان از حکیم الامت مفتی احمد یار خان نعیمی'
        : 'تفسیر صراط الجنان از مفتی محمد قاسم عطاری';

  for (const surah of surahNumbers) {
    const ayahCount = EXPECTED_SURAH_AYAH_COUNTS[surah];
    if (!ayahCount) continue;
    const list: RawUrduPassage[] = [];

    for (let ayah = 1; ayah <= ayahCount; ayah += 1) {
      const verseKey = `${surah}:${ayah}`;
      // Group consecutive pairs (2 & 3, 4 & 5, ...) in fixture mode to exercise multi-ayah footnote deduplication
      const groupStart = ayah === 1 ? 1 : ayah % 2 === 0 ? ayah : ayah - 1;
      const groupEnd = Math.min(ayahCount, groupStart === 1 ? 1 : groupStart + 1);
      if (ayah !== groupStart) continue;

      const groupKeys: string[] = [];
      for (let a = groupStart; a <= groupEnd; a += 1) {
        groupKeys.push(`${surah}:${a}`);
      }

      const pageIndex = estimateDefaultPdfPage(surah, groupStart);
      const footnoteMarker = `ف${groupStart}`;
      const text =
        `${footnoteMarker}: ${scholarUrduTitle} — سورہ نمبر ${surah}، ` +
        (groupStart === groupEnd
          ? `آیت مبارکہ ${groupStart} کا مستند اردو حاشیہ اور حوالہ صفحہ ${pageIndex}۔`
          : `آیات مبارکہ ${groupStart} تا ${groupEnd} کا مشترک اردو حاشیہ اور حوالہ صفحہ ${pageIndex}۔`);

      list.push({
        surah,
        ayah: groupStart,
        verseKey,
        rawText: text,
        explicitGroupKeys: groupKeys,
        explicitFootnotes: [footnoteMarker],
        pageIndex,
        pageLabel: `ص ${pageIndex}`,
      });
    }

    bySurah.set(surah, list);
  }

  return bySurah;
}

function buildUrduSurahPack(
  meta: QuranTafsirEditionMeta,
  surahNumber: number,
  passages: RawUrduPassage[],
  sourceMode: QuranCoreSourceMode,
  reviewQueueItems: UrduTafsirReviewQueueItem[]
): {
  pack: QuranTafsirSurahPack;
  verbatimCount: number;
  pdfFallbackCount: number;
  pointerCount: number;
} {
  const sorted = [...passages].sort((a, b) => a.ayah - b.ayah);
  const entries: Record<string, QuranTafsirEntry> = {};
  const pointers: Record<string, string> = {};
  const assignedAyahs = new Set<string>();

  let verbatimCount = 0;
  let pdfFallbackCount = 0;
  let lastPrimaryKey: string | null = null;
  let lastDedupSignature: string | null = null;

  for (const passage of sorted) {
    if (assignedAyahs.has(passage.verseKey)) continue;

    // Collect valid, unassigned group keys in ascending ayah order
    const groupKeys = Array.from(new Set([passage.verseKey, ...passage.explicitGroupKeys]))
      .filter((k) => {
        const parsed = parseAndValidateVerseKey(k);
        return parsed !== null && parsed.surah === surahNumber && !assignedAyahs.has(parsed.verseKey);
      })
      .sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1]));

    if (groupKeys.length === 0) continue;
    const primaryKey = groupKeys[0];

    const normalizedDisplay = normalizeUrduDisplayText(passage.rawText);
    const quality = scoreUrduTafsirText(passage.rawText);
    const footnotes = Array.from(
      new Set([
        ...passage.explicitFootnotes,
        ...extractUrduFootnoteNumbers(passage.rawText),
      ])
    );

    const resolvedPdfKey = resolveUrduPdfR2Key(
      meta,
      surahNumber,
      passage.pdfR2Key,
      passage.volume
    );
    const resolvedPageIndex =
      typeof passage.pageIndex === 'number' &&
      Number.isInteger(passage.pageIndex) &&
      passage.pageIndex >= 1
        ? passage.pageIndex
        : estimateDefaultPdfPage(surahNumber, passage.ayah);

    const pdfRef: QuranTafsirPdfRef = {
      pdfR2Key: resolvedPdfKey,
      pageIndex: resolvedPageIndex,
      ...(passage.pageLabel ? { pageLabel: passage.pageLabel } : {}),
    };

    const isVerbatim = quality.passed && normalizedDisplay.length > 0;
    const textHtml = isVerbatim ? wrapUrduSemanticHtml(normalizedDisplay) : '';

    // Signature for consecutive identical commentary / fallback page deduplication
    const dedupSignature = isVerbatim
      ? `verbatim::${textHtml}`
      : `pdf_fallback::${pdfRef.pdfR2Key}::${pdfRef.pageIndex}`;

    if (lastPrimaryKey && lastDedupSignature === dedupSignature && entries[lastPrimaryKey]) {
      const targetEntry = entries[lastPrimaryKey];
      for (const gk of groupKeys) {
        if (!targetEntry.ayahKeys.includes(gk)) {
          targetEntry.ayahKeys.push(gk);
        }
        pointers[gk] = lastPrimaryKey;
        assignedAyahs.add(gk);
      }
      if (isVerbatim) {
        verbatimCount += groupKeys.length;
      } else {
        pdfFallbackCount += groupKeys.length;
        reviewQueueItems.push({
          editionSlug: meta.slug,
          surahNumber,
          verseKey: primaryKey,
          ayahKeys: groupKeys,
          qualityScore: quality.score,
          reasons: quality.reasons.length > 0 ? quality.reasons : ['below_quality_threshold'],
          pdfRef,
          rawSnippet: passage.rawText.slice(0, 140),
        });
      }
      continue;
    }

    const entry: QuranTafsirEntry = {
      textHtml,
      ayahKeys: [...groupKeys],
      renderMode: isVerbatim ? 'verbatim_text' : 'pdf_page_fallback',
      pdfRef,
      ...(footnotes.length > 0 ? { footnoteNumbers: footnotes } : {}),
      qualityScore: quality.score,
    };

    entries[primaryKey] = entry;
    assignedAyahs.add(primaryKey);
    for (let i = 1; i < groupKeys.length; i += 1) {
      const followerKey = groupKeys[i];
      pointers[followerKey] = primaryKey;
      assignedAyahs.add(followerKey);
    }

    if (isVerbatim) {
      verbatimCount += groupKeys.length;
    } else {
      pdfFallbackCount += groupKeys.length;
      reviewQueueItems.push({
        editionSlug: meta.slug,
        surahNumber,
        verseKey: primaryKey,
        ayahKeys: [...groupKeys],
        qualityScore: quality.score,
        reasons: quality.reasons.length > 0 ? quality.reasons : ['below_quality_threshold'],
        pdfRef,
        rawSnippet: passage.rawText.slice(0, 140),
      });
    }

    lastPrimaryKey = primaryKey;
    lastDedupSignature = dedupSignature;
  }

  const coveredAyahCount = verbatimCount + pdfFallbackCount;

  const pack: QuranTafsirSurahPack = {
    schemaVersion: '1.0',
    sourceMode,
    editionSlug: meta.slug,
    surahNumber,
    surahPadded: padSurahNumber(surahNumber),
    lang: meta.lang,
    scriptProfile: meta.scriptProfile,
    category: meta.category,
    coveredAyahCount,
    entries,
    pointers,
  };

  return {
    pack,
    verbatimCount,
    pdfFallbackCount,
    pointerCount: Object.keys(pointers).length,
  };
}

function loadOrInitializeManifest(manifestPath: string): QuranR2Manifest {
  if (fs.existsSync(manifestPath)) {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as QuranR2Manifest;
  }
  return {
    schemaVersion: '1.0',
    version: '1.0.0',
    generatedAtIso: new Date().toISOString(),
    sourceMode: 'fixture_test',
    totalSurahs: EXPECTED_SURAH_COUNT,
    totalAyahs: EXPECTED_TOTAL_AYAHS,
    hanafiSajdahCount: HANAFI_SAJDAH_KEYS.size,
    maxCorePackGzipBytes: 0,
    core: {},
    qaris: {},
    tafsirs: {},
  };
}

/**
 * Compiles verified Urdu Ahl-us-Sunnah Tafsirs into gzipped R2 Surah packs, writes the
 * OCR review queue, and registers SHA-256 checksums + coverage metrics into `manifest.json`.
 */
export function compileUrduSunniTafsirPacks(
  options: CompileUrduTafsirOptions = {}
): CompileUrduTafsirResult {
  const rawTafsirDir = path.resolve(
    options.rawTafsirDir ?? path.join(process.cwd(), 'data', 'raw', 'tafsir')
  );
  const outDir = path.resolve(
    options.outDir ?? path.join(process.cwd(), 'dist', 'r2', 'quran')
  );
  const allowFixtureFallback = options.allowFixtureFallback ?? true;

  // Determine editions: default Khazain-ul-Irfan + Noor-ul-Irfan, plus plug-and-play Sirat-ul-Jinan if present
  let requestedSlugs: string[];
  if (options.editionSlugs && options.editionSlugs.length > 0) {
    requestedSlugs = [...options.editionSlugs];
  } else {
    requestedSlugs = [...DEFAULT_URDU_EDITIONS];
    const siratDir = path.join(rawTafsirDir, 'ur-sirat-ul-jinan');
    if (
      fs.existsSync(path.join(siratDir, 'structured.json')) ||
      fs.existsSync(path.join(siratDir, 'archive_pages.json'))
    ) {
      requestedSlugs.push('ur-sirat-ul-jinan');
    }
  }

  // IRONCLAD ALLOWLIST/DENYLIST LOCK: validate ALL requested editions BEFORE touching any file
  const verifiedEditions: QuranTafsirEditionMeta[] = requestedSlugs.map((slug) =>
    assertUrduSunniTafsirAllowed(slug)
  );

  const surahNumbers =
    options.surahNumbers && options.surahNumbers.length > 0
      ? [...options.surahNumbers].sort((a, b) => a - b)
      : Array.from({ length: EXPECTED_SURAH_COUNT }, (_, idx) => idx + 1);
  const allowedSurahSet = new Set<number>(surahNumbers);

  fs.mkdirSync(outDir, { recursive: true });
  const manifestPath = path.join(outDir, 'manifest.json');
  const reviewQueuePath = path.join(outDir, 'urdu_tafsir_review_queue.json');
  const manifest = loadOrInitializeManifest(manifestPath);
  if (!manifest.tafsirs) {
    manifest.tafsirs = {};
  }

  const allReviewQueueItems: UrduTafsirReviewQueueItem[] = [];
  const allRejectedKeys: string[] = [];
  const compiledEditions: Record<string, CompiledUrduEditionSummary> = {};
  let totalPacksEmitted = 0;

  for (const meta of verifiedEditions) {
    const editionRawDir = path.join(rawTafsirDir, meta.slug);
    const structuredPath = path.join(editionRawDir, 'structured.json');
    const archivePagesPath = path.join(editionRawDir, 'archive_pages.json');

    const editionRejectedKeys: string[] = [];
    let sourceMode: QuranCoreSourceMode = 'qul_verified';
    let passagesBySurah: Map<number, RawUrduPassage[]>;

    if (fs.existsSync(structuredPath)) {
      passagesBySurah = ingestStructuredJson(
        structuredPath,
        allowedSurahSet,
        editionRejectedKeys
      );
    } else if (fs.existsSync(archivePagesPath)) {
      passagesBySurah = ingestArchivePagesJson(
        archivePagesPath,
        editionRawDir,
        allowedSurahSet,
        editionRejectedKeys
      );
    } else if (allowFixtureFallback) {
      sourceMode = 'fixture_test';
      passagesBySurah = buildFixtureUrduPassages(meta, surahNumbers);
    } else {
      throw new Error(
        `Missing raw Urdu Tafsir input for "${meta.slug}" (expected structured.json or archive_pages.json under ${editionRawDir}).`
      );
    }

    allRejectedKeys.push(...editionRejectedKeys);

    const editionOutDir = path.join(outDir, 'tafsir', meta.slug);
    fs.mkdirSync(editionOutDir, { recursive: true });

    const surahRefs: Record<string, QuranTafsirSurahPackRef> = {};
    let totalCoveredAyahs = 0;
    let totalVerbatimCount = 0;
    let totalPdfFallbackCount = 0;
    let totalPointers = 0;
    let totalGzipBytes = 0;

    for (const surahNumber of surahNumbers) {
      const passages = passagesBySurah.get(surahNumber) ?? [];
      if (passages.length === 0) continue;

      const { pack, verbatimCount, pdfFallbackCount, pointerCount } = buildUrduSurahPack(
        meta,
        surahNumber,
        passages,
        sourceMode,
        allReviewQueueItems
      );

      if (pack.coveredAyahCount === 0) continue;

      const rawJson = JSON.stringify(pack);
      if (FORBIDDEN_EXTERNAL_URL_RE.test(rawJson)) {
        throw new Error(
          `Forbidden external URL leaked into Urdu Tafsir pack ${meta.slug}/${pack.surahPadded}.`
        );
      }

      const rawBuf = Buffer.from(rawJson, 'utf8');
      const gzBuf = gzipSync(rawBuf, { level: 9 });
      const sha256 = createHash('sha256').update(gzBuf).digest('hex');

      const outFilePath = path.join(editionOutDir, `${pack.surahPadded}.json.gz`);
      fs.writeFileSync(outFilePath, gzBuf);

      surahRefs[pack.surahPadded] = {
        surahNumber,
        r2Key: `quran/tafsir/${meta.slug}/${pack.surahPadded}.json.gz`,
        sha256,
        gzipBytes: gzBuf.byteLength,
        rawBytes: rawBuf.byteLength,
        coveredAyahCount: pack.coveredAyahCount,
        verbatimCount,
        pdfFallbackCount,
      };

      totalCoveredAyahs += pack.coveredAyahCount;
      totalVerbatimCount += verbatimCount;
      totalPdfFallbackCount += pdfFallbackCount;
      totalPointers += pointerCount;
      totalGzipBytes += gzBuf.byteLength;
      totalPacksEmitted += 1;
    }

    const manifestEntry: QuranTafsirManifestEntry = {
      edition: meta,
      sourceMode,
      surahCount: Object.keys(surahRefs).length,
      totalCoveredAyahs,
      verbatimCount: totalVerbatimCount,
      pdfFallbackCount: totalPdfFallbackCount,
      surahs: surahRefs,
    };

    manifest.tafsirs[meta.slug] = manifestEntry;

    compiledEditions[meta.slug] = {
      slug: meta.slug,
      sourceMode,
      surahCount: manifestEntry.surahCount,
      totalCoveredAyahs,
      verbatimCount: totalVerbatimCount,
      pdfFallbackCount: totalPdfFallbackCount,
      totalPointers,
      totalGzipBytes,
      rejectedOutOfBoundsKeys: editionRejectedKeys,
    };
  }

  manifest.generatedAtIso = new Date().toISOString();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  const reviewQueue: UrduTafsirReviewQueue = {
    schemaVersion: '1.0',
    generatedAtIso: manifest.generatedAtIso,
    totalQueued: allReviewQueueItems.length,
    items: allReviewQueueItems,
  };
  fs.writeFileSync(reviewQueuePath, JSON.stringify(reviewQueue, null, 2), 'utf8');

  if (!options.silent) {
    const parts = Object.values(compiledEditions).map(
      (ed) =>
        `${ed.slug}(${ed.surahCount}s/${ed.totalCoveredAyahs}a,verbatim:${ed.verbatimCount},pdf:${ed.pdfFallbackCount},${ed.sourceMode})`
    );
    console.log(
      `[Quran Urdu Tafsir Compiler] Emitted ${totalPacksEmitted} gzipped packs | ` +
        `Review Queue: ${allReviewQueueItems.length} | ${parts.join(', ')}`
    );
  }

  return {
    outDir,
    manifestPath,
    reviewQueuePath,
    totalPacksEmitted,
    totalReviewQueued: allReviewQueueItems.length,
    rejectedOutOfBoundsKeys: allRejectedKeys,
    compiledEditions,
  };
}

// CLI Entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  compileUrduSunniTafsirPacks();
}
