/**
 * Lawaih Tadabbur — Quran Pillar Phase 2
 * Multi-Format Classical Sunni Tafsir & Asbab al-Nuzul R2 Compiler CLI
 * (`scripts/quran/compileClassicalTafsirPacks.ts`)
 *
 * Emits:
 *  - `dist/r2/quran/tafsir/{editionSlug}/{001..114}.json.gz`
 *  - Updates `tafsirs` map inside `dist/r2/quran/manifest.json`
 *
 * ============================================================================
 * Cloudflare R2 Batch Upload Commands (`ltadabbur-storage`)
 * ============================================================================
 * for edition in en-al-jalalayn ar-tafsir-al-jalalayn tafsir-al-nasafi ar-tafseer-al-qurtubi ar-asbab-wahidi en-asbab-wahidi; do
 *   for f in dist/r2/quran/tafsir/${edition}/*.json.gz; do
 *     base=$(basename "$f")
 *     npx wrangler r2 object put "ltadabbur-storage/quran/tafsir/${edition}/${base}" \
 *       --file "$f" \
 *       --content-type "application/json" \
 *       --content-encoding "gzip" \
 *       --cache-control "public, max-age=31536000, immutable"
 *   done
 * done
 *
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
  QuranCoreSourceMode,
  QuranR2Manifest,
  QuranTafsirEditionMeta,
  QuranTafsirEntry,
  QuranTafsirManifestEntry,
  QuranTafsirSurahPack,
  QuranTafsirSurahPackRef,
} from '../../src/modules/tadabbur/quran/types/r2QuranPack.types';
import {
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  padSurahNumber,
} from './constants/hanafiSajdahSet';
import {
  assertSunniTafsirAllowed,
  VERIFIED_CLASSICAL_SUNNI_TAFSIRS,
} from './constants/sunniTafsirRegistry';
import { sanitizeTafsirHtml } from './utils/sanitizeTafsirHtml';

const FORBIDDEN_EXTERNAL_URL_RE =
  /(https?:\/\/|jsdelivr\.net|qul\.tarteel\.ai|altafsir\.com|quran\.com|everyayah\.com)/i;

interface RawVerseCommentary {
  text: string;
  explicitAnchor?: string;
}

export interface CompileClassicalTafsirOptions {
  /** Slugs to compile (defaults to all 6 locked classical Ahl-us-Sunnah editions). */
  editionSlugs?: readonly string[];
  rawTafsirDir?: string;
  outDir?: string;
  /** Optional Surah subset (defaults to all 1..114). */
  surahNumbers?: readonly number[];
  /** Allow deterministic offline fixture generation if local raw files are absent. Defaults to true. */
  allowFixtureFallback?: boolean;
  silent?: boolean;
}

export interface CompileClassicalTafsirResult {
  outDir: string;
  manifestPath: string;
  compiledEditions: Record<string, QuranTafsirManifestEntry>;
  emittedFiles: string[];
}

/**
 * Resolves a raw QUL single-file JSON payload into a Map keyed by `"surah:ayah"`.
 * Handles both `{ "2:3": { text, ayah_keys }, "2:4": "2:3" }` and `{ "2:3": "text" }`.
 */
function parseQulSingleFileTafsir(
  parsed: Record<string, unknown>
): Map<string, RawVerseCommentary> {
  const rawNodes = new Map<string, unknown>();
  for (const [k, v] of Object.entries(parsed)) {
    if (/^\d+:\d+$/.test(k.trim())) {
      rawNodes.set(k.trim(), v);
    }
  }

  const resolveRootKey = (key: string): string | null => {
    let curr = key;
    const visited = new Set<string>();
    while (rawNodes.has(curr)) {
      if (visited.has(curr)) return null;
      visited.add(curr);
      const val = rawNodes.get(curr);
      if (typeof val === 'string' && /^\d+:\d+$/.test(val.trim())) {
        curr = val.trim();
        continue;
      }
      return curr;
    }
    return null;
  };

  const result = new Map<string, RawVerseCommentary>();

  for (const [key, val] of rawNodes.entries()) {
    if (typeof val === 'string' && /^\d+:\d+$/.test(val.trim())) {
      const rootKey = resolveRootKey(key);
      if (!rootKey) continue;
      const rootNode = rawNodes.get(rootKey);
      const rootText =
        typeof rootNode === 'string'
          ? rootNode
          : rootNode && typeof rootNode === 'object'
            ? String((rootNode as Record<string, unknown>).text ?? '')
            : '';
      if (rootText) {
        result.set(key, { text: rootText, explicitAnchor: rootKey });
      }
      continue;
    }

    if (typeof val === 'string') {
      result.set(key, { text: val });
      continue;
    }

    if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      const text = String(obj.text ?? obj.textHtml ?? obj.content ?? '');
      if (text) {
        result.set(key, { text, explicitAnchor: key });
      }
      if (Array.isArray(obj.ayah_keys)) {
        for (const groupedKey of obj.ayah_keys) {
          const cleanKey = String(groupedKey).trim();
          if (/^\d+:\d+$/.test(cleanKey) && cleanKey !== key && !result.has(cleanKey)) {
            result.set(cleanKey, { text, explicitAnchor: key });
          }
        }
      }
    }
  }

  return result;
}

/**
 * Loads raw commentary for an edition from local disk (`data/raw/tafsir/{editionSlug}/`),
 * supporting BOTH `spa5k/tafsir_api` per-Surah JSON (`1.json..114.json` / `001.json..114.json`)
 * AND QUL single-file JSON (`{ "2:3": { text, ayah_keys }, "2:4": "2:3" }`).
 */
function loadLocalUpstreamTafsir(
  rawTafsirDir: string,
  editionSlug: string
): Map<string, RawVerseCommentary> | null {
  const directFile = path.join(rawTafsirDir, `${editionSlug}.json`);
  const editionDir = path.join(rawTafsirDir, editionSlug);

  // Case 1: Direct single-file QUL JSON at `data/raw/tafsir/{editionSlug}.json`
  if (fs.existsSync(directFile) && fs.statSync(directFile).isFile()) {
    const parsed = JSON.parse(fs.readFileSync(directFile, 'utf8')) as Record<string, unknown>;
    const map = parseQulSingleFileTafsir(parsed);
    return map.size > 0 ? map : null;
  }

  if (!fs.existsSync(editionDir) || !fs.statSync(editionDir).isDirectory()) {
    return null;
  }

  const files = fs
    .readdirSync(editionDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  if (files.length === 0) return null;

  const combined = new Map<string, RawVerseCommentary>();

  // Case 2: Detect spa5k per-Surah JSON files (`1.json`, `001.json`, ...)
  const perSurahFiles = files.filter((f) => /^\d{1,3}\.json$/.test(f));
  if (perSurahFiles.length > 0) {
    for (const file of perSurahFiles) {
      const surahNum = Number(file.replace(/\.json$/, ''));
      if (!Number.isInteger(surahNum) || surahNum < 1 || surahNum > EXPECTED_SURAH_COUNT) {
        continue;
      }
      const parsed = JSON.parse(
        fs.readFileSync(path.join(editionDir, file), 'utf8')
      ) as unknown;

      const ayahsList: Array<Record<string, unknown>> = Array.isArray(parsed)
        ? (parsed as Array<Record<string, unknown>>)
        : parsed && typeof parsed === 'object'
          ? ((((parsed as Record<string, unknown>).ayahs ??
              (parsed as Record<string, unknown>).verses ??
              []) as Array<Record<string, unknown>>))
          : [];

      for (const row of ayahsList) {
        const ayahNum = Number(row.ayah ?? row.ayah_number ?? row.number ?? 0);
        if (!Number.isInteger(ayahNum) || ayahNum < 1) continue;
        const verseKey = `${surahNum}:${ayahNum}`;
        const text = String(row.text ?? row.tafsir ?? row.content ?? '');
        combined.set(verseKey, { text });
      }
    }
    return combined.size > 0 ? combined : null;
  }

  // Case 3: Single-file QUL JSON inside `data/raw/tafsir/{editionSlug}/`
  const qulFile = path.join(editionDir, files[0]);
  const parsed = JSON.parse(fs.readFileSync(qulFile, 'utf8')) as Record<string, unknown>;
  const map = parseQulSingleFileTafsir(parsed);
  return map.size > 0 ? map : null;
}

/**
 * Documented revelation occasions for offline fixture mode on Imam al-Wahidi's Asbab al-Nuzul.
 * Only documented ayahs carry entries; all other ayahs are omitted cleanly.
 */
const WAHIDI_FIXTURE_VERSES: ReadonlyArray<readonly [string, string, string]> = [
  ['1:1', '<p>ذكر الإمام الواحدي أن سورة الفاتحة أول سورة أُنزلت كاملة بمكة المكرمة.</p>', '<p>Imam al-Wahidi records that Surah al-Fatihah was revealed as a complete opening chapter in Makkah.</p>'],
  ['2:144', '<p>نزلت في تحويل القبلة من بيت المقدس إلى الكعبة المشرفة بالمسجد الحرام.</p>', '<p>Revealed concerning the turning of the Qiblah toward the Sacred Mosque in Makkah.</p>'],
  ['2:255', '<p>آية الكرسي أعظم آية في كتاب الله تعالى في توحيد الله وصفاته.</p>', '<p>Ayat al-Kursi affirming the supreme Oneness and eternal sovereignty of Allah.</p>'],
  ['3:190', '<p>نزلت في التفكر في خلق السماوات والأرض واختلاف الليل والنهار.</p>', '<p>Revealed regarding reflection upon the creation of the heavens and the earth.</p>'],
  ['4:58', '<p>نزلت في مفتاح الكعبة وأمر النبي ﷺ برد الأمانة إلى أهلها.</p>', '<p>Revealed on the conquest of Makkah commanding the return of the Kaaba key to its custodians.</p>'],
  ['8:1', '<p>نزلت يوم بدر حين سأل الصحابة عن الأنفال.</p>', '<p>Revealed at the Battle of Badr when the Companions inquired regarding the spoils.</p>'],
  ['9:118', '<p>نزلت في توبة الثلاثة الذين خُلِّفوا عن غزوة تبوك.</p>', '<p>Revealed accepting the sincere repentance of the three Companions after Tabuk.</p>'],
  ['17:85', '<p>نزلت حين سُئل النبي ﷺ عن الروح فأجاب الله بأن الروح من أمر ربي.</p>', '<p>Revealed when the Prophet was asked regarding the nature of the Spirit.</p>'],
  ['18:23', '<p>نزلت في أدب تعليق العزم على مشيئة الله بقول إن شاء الله.</p>', '<p>Revealed instructing believers to attach future intent to the will of Allah.</p>'],
  ['24:11', '<p>نزلت في براءة أم المؤمنين السيدة عائشة رضي الله عنها.</p>', '<p>Revealed vindicating the Mother of the Believers, Sayyidah Aishah.</p>'],
  ['33:35', '<p>نزلت حين سألت أم سلمة رضي الله عنها عن ذكر النساء المؤمنات في القرآن.</p>', '<p>Revealed following Umm Salamah inquiring about the mention of believing women in revelation.</p>'],
  ['58:1', '<p>نزلت في خولة بنت ثعلبة رضي الله عنها حين اشتكت إلى رسول الله ﷺ.</p>', '<p>Revealed concerning Khawlah bint Thalabah whose plea was heard from above the seven heavens.</p>'],
  ['80:1', '<p>نزلت في عبد الله بن أم مكتوم رضي الله عنه حين أقبل يسترشد النبي ﷺ.</p>', '<p>Revealed concerning Abdullah ibn Umm Maktum seeking guidance from the Prophet.</p>'],
  ['93:1', '<p>نزلت تسلية للنبي ﷺ بعد فترة يسيرة من انقطاع الوحي.</p>', '<p>Revealed as comforting assurance to the Prophet after a brief pause in revelation.</p>'],
  ['96:1', '<p>أول ما نزل من القرآن الكريم في غار حراء.</p>', '<p>The earliest verses revealed to the Prophet in the Cave of Hira.</p>'],
  ['108:1', '<p>نزلت تسلية للنبي ﷺ وبشارة له بنهر الكوثر والخير الكثير.</p>', '<p>Revealed as glad tidings to the Prophet bestowing al-Kawthar and abundant good.</p>'],
  ['112:1', '<p>نزلت جواباً لمن سأل عن صفة الرب سبحانه وتعالى.</p>', '<p>Revealed in response to an inquiry describing the pure Oneness of the Lord.</p>'],
];

/**
 * Generates clean deterministic offline fixture commentary when local raw files
 * are absent (explicitly tagged `sourceMode: 'fixture_test'`).
 */
function buildFixtureCommentaryMap(
  edition: QuranTafsirEditionMeta,
  surahNumbers: readonly number[]
): Map<string, RawVerseCommentary> {
  const map = new Map<string, RawVerseCommentary>();

  if (edition.category === 'asbab_nuzul') {
    const surahSet = new Set(surahNumbers);
    for (const [vk, arHtml, enHtml] of WAHIDI_FIXTURE_VERSES) {
      const surahId = Number(vk.split(':')[0]);
      if (!surahSet.has(surahId)) continue;
      map.set(vk, { text: edition.lang === 'ar' ? arHtml : enHtml });
    }
    return map;
  }

  // Core classical tafsir fixture covers all requested Surahs with realistic multi-ayah grouping
  for (const surahNum of surahNumbers) {
    const ayahCount = EXPECTED_SURAH_AYAH_COUNTS[surahNum];
    for (let ayah = 1; ayah <= ayahCount; ayah += 1) {
      const verseKey = `${surahNum}:${ayah}`;
      // Group pairs of verses cleanly on longer Surahs to exercise group-pointer deduplication
      const groupAnchorAyah = ayahCount >= 6 && ayah % 2 === 0 ? ayah - 1 : ayah;
      const anchorKey = `${surahNum}:${groupAnchorAyah}`;
      const text =
        edition.lang === 'ar'
          ? `<p><b>${edition.title}</b> — بيان معاني الآية الكريمة (${anchorKey}) وفق منهج أهل السنة والجماعة.</p>`
          : `<p><b>${edition.title}</b> — Classical Sunni exegesis for verse ${anchorKey} (${edition.authors}).</p>`;
      map.set(verseKey, { text, explicitAnchor: anchorKey });
    }
  }

  return map;
}

/**
 * Deduplicates consecutive/grouped ayahs sharing identical sanitized commentary
 * into compact `entries` + `pointers` with ZERO broken pointers and ZERO empty strings.
 */
export function buildDeduplicatedSurahTafsirPack(params: {
  edition: QuranTafsirEditionMeta;
  sourceMode: QuranCoreSourceMode;
  surahNumber: number;
  rawMap: Map<string, RawVerseCommentary>;
}): QuranTafsirSurahPack {
  const { edition, sourceMode, surahNumber, rawMap } = params;
  const surahPadded = padSurahNumber(surahNumber);
  const ayahCount = EXPECTED_SURAH_AYAH_COUNTS[surahNumber];

  const entries: Record<string, QuranTafsirEntry> = {};
  const pointers: Record<string, string> = {};

  // Track anchor keys by explicit upstream group anchor AND consecutive identical textHtml
  const anchorByUpstreamGroup = new Map<string, string>();
  let lastAnchorKey: string | null = null;
  let lastSanitizedHtml: string | null = null;
  let coveredAyahCount = 0;

  for (let ayah = 1; ayah <= ayahCount; ayah += 1) {
    const verseKey = `${surahNumber}:${ayah}`;
    const raw = rawMap.get(verseKey);
    if (!raw) {
      lastAnchorKey = null;
      lastSanitizedHtml = null;
      continue;
    }

    const sanitizedHtml = sanitizeTafsirHtml(raw.text);
    if (!sanitizedHtml) {
      // Empty or whitespace-only commentary MUST be omitted cleanly
      lastAnchorKey = null;
      lastSanitizedHtml = null;
      continue;
    }

    // 1. Check explicit QUL group anchor within the same Surah
    const upstreamAnchor = raw.explicitAnchor;
    if (
      upstreamAnchor &&
      anchorByUpstreamGroup.has(upstreamAnchor) &&
      entries[anchorByUpstreamGroup.get(upstreamAnchor)!]?.textHtml === sanitizedHtml
    ) {
      const targetAnchor = anchorByUpstreamGroup.get(upstreamAnchor)!;
      if (targetAnchor !== verseKey) {
        entries[targetAnchor].ayahKeys.push(verseKey);
        pointers[verseKey] = targetAnchor;
        coveredAyahCount += 1;
        lastAnchorKey = targetAnchor;
        lastSanitizedHtml = sanitizedHtml;
        continue;
      }
    }

    // 2. Deduplicate consecutive ayahs with identical sanitized textHtml
    if (lastAnchorKey && lastSanitizedHtml === sanitizedHtml && entries[lastAnchorKey]) {
      entries[lastAnchorKey].ayahKeys.push(verseKey);
      pointers[verseKey] = lastAnchorKey;
      coveredAyahCount += 1;
      continue;
    }

    // 3. Create new anchor entry
    entries[verseKey] = {
      textHtml: sanitizedHtml,
      ayahKeys: [verseKey],
    };
    if (upstreamAnchor && !anchorByUpstreamGroup.has(upstreamAnchor)) {
      anchorByUpstreamGroup.set(upstreamAnchor, verseKey);
    }
    lastAnchorKey = verseKey;
    lastSanitizedHtml = sanitizedHtml;
    coveredAyahCount += 1;
  }

  return {
    schemaVersion: '1.0',
    sourceMode,
    editionSlug: edition.slug,
    surahNumber,
    surahPadded,
    lang: edition.lang,
    scriptProfile: edition.scriptProfile,
    category: edition.category,
    coveredAyahCount,
    entries,
    pointers,
  };
}

/**
 * Compiles classical Ahl-us-Sunnah Tafsirs & Imam al-Wahidi Asbab al-Nuzul into
 * `dist/r2/quran/tafsir/{editionSlug}/{001..114}.json.gz` and updates `manifest.json`.
 */
export function compileClassicalTafsirPacks(
  options: CompileClassicalTafsirOptions = {}
): CompileClassicalTafsirResult {
  const cwd = process.cwd();
  const rawTafsirDir = path.resolve(
    options.rawTafsirDir ?? path.join(cwd, 'data', 'raw', 'tafsir')
  );
  const outDir = path.resolve(options.outDir ?? path.join(cwd, 'dist', 'r2', 'quran'));
  const manifestPath = path.join(outDir, 'manifest.json');
  const allowFixtureFallback = options.allowFixtureFallback ?? true;
  const surahNumbers =
    options.surahNumbers ??
    Array.from({ length: EXPECTED_SURAH_COUNT }, (_, i) => i + 1);

  const requestedSlugs =
    options.editionSlugs ?? VERIFIED_CLASSICAL_SUNNI_TAFSIRS.map((e) => e.slug);

  // HARD SECURITY LOCK: Validate EVERY requested edition BEFORE touching disk
  const allowedEditions: QuranTafsirEditionMeta[] = requestedSlugs.map((slug) =>
    assertSunniTafsirAllowed(slug)
  );

  fs.mkdirSync(outDir, { recursive: true });

  const compiledEditions: Record<string, QuranTafsirManifestEntry> = {};
  const emittedFiles: string[] = [];

  for (const edition of allowedEditions) {
    const localMap = loadLocalUpstreamTafsir(rawTafsirDir, edition.slug);
    let sourceMode: QuranCoreSourceMode;
    let rawMap: Map<string, RawVerseCommentary>;

    if (localMap !== null) {
      sourceMode = 'qul_verified';
      rawMap = localMap;
    } else if (allowFixtureFallback) {
      sourceMode = 'fixture_test';
      rawMap = buildFixtureCommentaryMap(edition, surahNumbers);
    } else {
      throw new Error(
        `Raw upstream tafsir folder not found for "${edition.slug}" under ${rawTafsirDir}.`
      );
    }

    const editionOutDir = path.join(outDir, 'tafsir', edition.slug);
    fs.mkdirSync(editionOutDir, { recursive: true });

    const surahRefs: Record<string, QuranTafsirSurahPackRef> = {};
    let totalCoveredAyahs = 0;

    for (const surahNumber of surahNumbers) {
      const pack = buildDeduplicatedSurahTafsirPack({
        edition,
        sourceMode,
        surahNumber,
        rawMap,
      });

      // Asbab al-Nuzul naturally omits Surahs with zero documented revelation occasions
      if (pack.coveredAyahCount === 0) {
        if (edition.category === 'tafsir' && surahNumbers.length === EXPECTED_SURAH_COUNT) {
          throw new Error(
            `Core tafsir "${edition.slug}" has 0 covered ayahs in Surah ${pack.surahPadded}.`
          );
        }
        continue;
      }

      const rawJson = JSON.stringify(pack);
      if (FORBIDDEN_EXTERNAL_URL_RE.test(rawJson)) {
        throw new Error(
          `Forbidden external CDN/HTTP URL detected inside tafsir pack ${edition.slug}/${pack.surahPadded}.`
        );
      }

      const rawBuf = Buffer.from(rawJson, 'utf8');
      const gzBuf = gzipSync(rawBuf, { level: 9 });
      const sha256 = createHash('sha256').update(gzBuf).digest('hex');

      const outFile = path.join(editionOutDir, `${pack.surahPadded}.json.gz`);
      fs.writeFileSync(outFile, gzBuf);
      emittedFiles.push(outFile);

      surahRefs[pack.surahPadded] = {
        surahNumber,
        r2Key: `quran/tafsir/${edition.slug}/${pack.surahPadded}.json.gz`,
        sha256,
        gzipBytes: gzBuf.byteLength,
        rawBytes: rawBuf.byteLength,
        coveredAyahCount: pack.coveredAyahCount,
      };
      totalCoveredAyahs += pack.coveredAyahCount;
    }

    compiledEditions[edition.slug] = {
      edition,
      sourceMode,
      surahCount: Object.keys(surahRefs).length,
      totalCoveredAyahs,
      surahs: surahRefs,
    };
  }

  // Register compiled tafsirs inside manifest.json (create minimal manifest if standalone test)
  let manifest: QuranR2Manifest;
  if (fs.existsSync(manifestPath)) {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as QuranR2Manifest;
    manifest.tafsirs = {
      ...(manifest.tafsirs ?? {}),
      ...compiledEditions,
    };
    manifest.generatedAtIso = new Date().toISOString();
  } else {
    manifest = {
      schemaVersion: '1.0',
      version: '2026.12.quran-tafsir-v1',
      generatedAtIso: new Date().toISOString(),
      sourceMode: Object.values(compiledEditions).every(
        (e) => e.sourceMode === 'qul_verified'
      )
        ? 'qul_verified'
        : 'fixture_test',
      totalSurahs: EXPECTED_SURAH_COUNT,
      totalAyahs: 6236,
      hanafiSajdahCount: 14,
      maxCorePackGzipBytes: 256000,
      core: {},
      qaris: {},
      tafsirs: compiledEditions,
    };
  }

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  if (!options.silent) {
    const summary = Object.entries(compiledEditions)
      .map(
        ([slug, meta]) =>
          `${slug}(${meta.surahCount}s/${meta.totalCoveredAyahs}a,${meta.sourceMode})`
      )
      .join(', ');
    console.log(
      `[Quran Tafsir Compiler] Emitted ${emittedFiles.length} gzipped packs | ${summary}`
    );
  }

  return {
    outDir,
    manifestPath,
    compiledEditions,
    emittedFiles,
  };
}

// CLI Entrypoint
const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  compileClassicalTafsirPacks();
}
