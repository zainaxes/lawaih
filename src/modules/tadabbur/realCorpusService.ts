/**
 * Lawaih Tadabbur & Guide — Real Verbatim Corpus Service
 *
 * Strictly isolated inside `src/modules/tadabbur/` (zero host internals).
 * Serves ONLY real, verbatim religious texts from verified open-access sources
 * documented in RESOURCES.md & sources.csv:
 *  - Tanzil Uthmani Script (`quran-uthmani`)
 *  - Kanzul Iman Urdu (`ur.kanzuliman` — Imam Ahmad Raza Khan Barelvi)
 *  - Kanzul Iman English (`en.ahmedraza` — Imam Ahmad Raza Khan)
 *  - Word-by-Word Uthmani/IndoPak + EN/UR lexical glosses & audio (`api.quran.com/api/v4`)
 *  - Classical Sunni Tafsirs (`spa5k/tafsir_api`: Tafsir al-Jalalayn EN & AR,
 *    Tafsir al-Nasafi AR [Hanafi/Maturidi], Tafsir al-Qurtubi AR, Tafsir al-Baydawi AR)
 *  - EveryAyah Per-Ayah Recitation Audio (Alafasy, Al-Husary, Abdul Basit)
 *  - Six Authentic Sunni Hadith Collections (Sihah Sittah, pinned `hadith-json` v1.2.0)
 *
 * Zero synthetic fixtures, zero fabricated translations, zero invented fatwas.
 */

import type { TadabburBridge } from './bridge';
import type {
  AyahRecord,
  CommentaryLayerEntry,
  SurahPackContent,
  WordToken,
} from './types';
import {
  normalizeDigits,
  normalizeRomanUrdu,
  parseAyahReference,
  type GuideCorpusSnapshot,
  type GuideEvidenceRecord,
} from './guideEngine';

export interface SurahMeta {
  surah: number;
  name_ar: string;
  name_en: string;
  meaning_en: string;
  revelation_type: string;
  ayah_count: number;
  juz_start: number;
  juz_end: number;
  sajdah_ayahs: number[];
  requires_bismillah_header: boolean;
  bismillah_counted_as_ayah_1: boolean;
}

export interface CompactAyahRow {
  a: number;
  j: number;
  s: number;
  ar: string;
  ur: string;
  en: string;
}

export interface FullQuranBundle {
  version: string;
  surahs: Array<{
    surah: number;
    ayahs: CompactAyahRow[];
  }>;
}

export interface SurahEnrichment {
  surah: number;
  words_by_ayah: Record<string, WordToken[]>;
  indopak_by_ayah: Record<string, string>;
  tafsirs: Record<string, Record<string, string>>;
}

export interface ReciterOption {
  id: string;
  label: string;
  style: string;
  baseUrl: string;
}

export const EVERYAYAH_RECITERS: ReadonlyArray<ReciterOption> = [
  {
    id: 'Alafasy_128kbps',
    label: 'Mishary Rashid Alafasy',
    style: 'Murattal (128 kbps)',
    baseUrl: 'https://everyayah.com/data/Alafasy_128kbps',
  },
  {
    id: 'Husary_128kbps',
    label: 'Mahmoud Khalil Al-Husary',
    style: 'Murattal (128 kbps)',
    baseUrl: 'https://everyayah.com/data/Husary_128kbps',
  },
  {
    id: 'Abdul_Basit_Murattal_192kbps',
    label: 'Abdul Basit Abdus Samad',
    style: 'Murattal (192 kbps)',
    baseUrl: 'https://everyayah.com/data/Abdul_Basit_Murattal_192kbps',
  },
];

export interface ClassicalTafsirMeta {
  slug: string;
  label: string;
  author: string;
  language: 'en' | 'ar';
}

/**
 * Strictly pre-modern classical Sunni (Ash'ari / Maturidi / Hanafi) authorities
 * listed in sources.csv.
 */
export const CLASSICAL_SUNNI_TAFSIRS: ReadonlyArray<ClassicalTafsirMeta> = [
  {
    slug: 'tafsir-al-jalalayn',
    label: 'Tafsir al-Jalalayn (English)',
    author: 'Imam Jalal al-Din al-Mahalli & Imam Jalal al-Din al-Suyuti',
    language: 'en',
  },
  {
    slug: 'ar-tafsir-al-jalalayn',
    label: 'تفسير الجلالين (Arabic)',
    author: 'الإمام جلال الدين المحلي والإمام جلال الدين السيوطي',
    language: 'ar',
  },
  {
    slug: 'tafsir-al-nasafi',
    label: 'تفسير النسفي — مدارك التنزيل (Hanafi/Maturidi)',
    author: 'الإمام أبو البركات حافظ الدين النسفي الحنفي',
    language: 'ar',
  },
  {
    slug: 'ar-tafseer-al-qurtubi',
    label: 'الجامع لأحكام القرآن — تفسير القرطبي (Arabic)',
    author: 'الإمام أبو عبد الله شمس الدين القرطبي',
    language: 'ar',
  },
];

export interface HadithBookMeta {
  slug: 'bukhari' | 'muslim' | 'abudawud' | 'tirmidhi' | 'nasai' | 'ibnmajah';
  title_en: string;
  title_ar: string;
  author_en: string;
  tier: 'Sahihayn' | 'Sunan Arbaah';
}

export const SIHAH_SITTAH_BOOKS: ReadonlyArray<HadithBookMeta> = [
  {
    slug: 'bukhari',
    title_en: 'Sahih al-Bukhari',
    title_ar: 'صحيح البخاري',
    author_en: 'Imam Muhammad ibn Ismail al-Bukhari',
    tier: 'Sahihayn',
  },
  {
    slug: 'muslim',
    title_en: 'Sahih Muslim',
    title_ar: 'صحيح مسلم',
    author_en: 'Imam Muslim ibn al-Hajjaj al-Naysaburi',
    tier: 'Sahihayn',
  },
  {
    slug: 'abudawud',
    title_en: 'Sunan Abi Dawud',
    title_ar: 'سنن أبي داود',
    author_en: 'Imam Abu Dawud al-Sijistani',
    tier: 'Sunan Arbaah',
  },
  {
    slug: 'tirmidhi',
    title_en: "Jami' at-Tirmidhi",
    title_ar: 'جامع الترمذي',
    author_en: 'Imam Abu Isa al-Tirmidhi',
    tier: 'Sunan Arbaah',
  },
  {
    slug: 'nasai',
    title_en: "Sunan an-Nasa'i",
    title_ar: 'سنن النسائي',
    author_en: "Imam Ahmad ibn Shu'ayb an-Nasa'i",
    tier: 'Sunan Arbaah',
  },
  {
    slug: 'ibnmajah',
    title_en: 'Sunan Ibn Majah',
    title_ar: 'سنن ابن ماجه',
    author_en: 'Imam Muhammad ibn Yazid Ibn Majah',
    tier: 'Sunan Arbaah',
  },
];

export interface HadithChapter {
  id: number;
  arabic: string;
  english: string;
}

export interface HadithEntry {
  id: number;
  idInBook: number;
  chapterId: number;
  arabic: string;
  englishNarrator?: string;
  englishText?: string;
}

export interface LoadedHadithBook {
  meta: HadithBookMeta;
  totalHadiths: number;
  chapters: HadithChapter[];
  hadiths: HadithEntry[];
}

export const BISMILLAH_UTHMANI = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';
export const BISMILLAH_INDOPAK = 'بِسۡمِ اللهِ الرَّحۡمٰنِ الرَّحِيۡمِ';

let cachedSurahsMeta: SurahMeta[] | null = null;
let cachedFullQuran: FullQuranBundle | null = null;
let fullQuranPromise: Promise<FullQuranBundle> | null = null;
const enrichmentCache = new Map<number, SurahEnrichment>();
const hadithBookCache = new Map<string, LoadedHadithBook>();

export function getAyahAudioUrl(reciterId: string, surah: number, ayah: number): string {
  const reciter = EVERYAYAH_RECITERS.find((r) => r.id === reciterId) || EVERYAYAH_RECITERS[0];
  const sss = String(surah).padStart(3, '0');
  const aaa = String(ayah).padStart(3, '0');
  return `${reciter.baseUrl}/${sss}${aaa}.mp3`;
}

async function fetchJsonSafe<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading ${url}`);
  }
  return (await res.json()) as T;
}

export async function loadSurahsMeta(): Promise<SurahMeta[]> {
  if (cachedSurahsMeta) return cachedSurahsMeta;
  const data = await fetchJsonSafe<{ surahs: SurahMeta[] }>('/tadabbur-data/surahs-meta.json');
  cachedSurahsMeta = data.surahs;
  return cachedSurahsMeta;
}

export async function loadFullQuranBundle(): Promise<FullQuranBundle> {
  if (cachedFullQuran) return cachedFullQuran;
  if (!fullQuranPromise) {
    fullQuranPromise = fetchJsonSafe<FullQuranBundle>('/tadabbur-data/quran-kanzuliman-all.json')
      .then((bundle) => {
        cachedFullQuran = bundle;
        return bundle;
      })
      .catch((err) => {
        fullQuranPromise = null;
        throw err;
      });
  }
  return fullQuranPromise;
}

function tokenizeArabicFallback(ayahKey: string, arabicText: string): WordToken[] {
  const tokens = arabicText.trim().split(/\s+/).filter(Boolean);
  return tokens.map((tok, idx) => ({
    id: `${ayahKey}:${idx + 1}`,
    position: idx + 1,
    text_uthmani: tok,
  }));
}

function buildCommentariesForAyah(
  ayahKey: string,
  tafsirs?: Record<string, Record<string, string>>
): CommentaryLayerEntry[] {
  if (!tafsirs) return [];
  const entries: CommentaryLayerEntry[] = [];
  for (const meta of CLASSICAL_SUNNI_TAFSIRS) {
    const text = tafsirs[meta.slug]?.[ayahKey];
    if (text && text.trim()) {
      entries.push({
        edition_id: meta.slug,
        edition_label: meta.label,
        author: meta.author,
        language: meta.language,
        text: text.trim(),
        revision_id: `spa5k-${meta.slug}-v1`,
      });
    }
  }
  return entries;
}

export function composeSurahPack(
  meta: SurahMeta,
  rows: CompactAyahRow[],
  enrichment: SurahEnrichment | null,
  reciterId = EVERYAYAH_RECITERS[0].id
): SurahPackContent {
  const reciter = EVERYAYAH_RECITERS.find((r) => r.id === reciterId) || EVERYAYAH_RECITERS[0];
  const hasIndopak = Boolean(enrichment && Object.keys(enrichment.indopak_by_ayah).length > 0);
  const hasTafsir = Boolean(enrichment && Object.keys(enrichment.tafsirs).length > 0);

  const ayahs: AyahRecord[] = rows.map((row) => {
    const key = `${meta.surah}:${row.a}`;
    const enrichedWords = enrichment?.words_by_ayah?.[key];
    const words =
      enrichedWords && enrichedWords.length > 0
        ? enrichedWords
        : tokenizeArabicFallback(key, row.ar);

    return {
      key,
      surah: meta.surah,
      ayah: row.a,
      juz: row.j,
      sajdah_hanafi: row.s === 1,
      text_uthmani: row.ar,
      text_indopak: enrichment?.indopak_by_ayah?.[key],
      words,
      translations: [
        {
          edition_id: 'ur.kanzuliman',
          language: 'ur',
          edition_label: 'Kanzul Iman (Urdu)',
          translator: 'Imam Ahmad Raza Khan Barelvi (Ala Hazrat)',
          text: row.ur,
          revision_id: 'tanzil-ur.kanzuliman-v1',
        },
        {
          edition_id: 'en.ahmedraza',
          language: 'en',
          edition_label: 'Kanzul Iman (English)',
          translator: 'Imam Ahmad Raza Khan (en.ahmedraza)',
          text: row.en,
          revision_id: 'tanzil-en.ahmedraza-v1',
        },
      ],
      commentaries: buildCommentariesForAyah(key, enrichment?.tafsirs),
      shan_e_nuzul: {
        disposition: 'incomplete_review',
      },
      revision_id: `lawaih-quran-s${String(meta.surah).padStart(3, '0')}-v1`,
    };
  });

  return {
    surah: meta.surah,
    name_ar: meta.name_ar,
    name_en: meta.name_en,
    ayah_count: meta.ayah_count,
    revelation_place: meta.revelation_type,
    reviewed_brief: `${meta.name_en} (${meta.meaning_en}) · ${meta.revelation_type} · ${meta.ayah_count} Ayahs · Juz ${
      meta.juz_start === meta.juz_end ? meta.juz_start : `${meta.juz_start}–${meta.juz_end}`
    }. Script: Tanzil Uthmani${hasIndopak ? ' & IndoPak' : ''}. Translation: Kanzul Iman (Imam Ahmad Raza Khan Barelvi).`,
    trust_root: 'release',
    release_sequence: 1,
    revision_id: `lawaih-quran-s${String(meta.surah).padStart(3, '0')}-v1`,
    requires_bismillah_header: meta.requires_bismillah_header,
    bismillah_counted_as_ayah_1: meta.bismillah_counted_as_ayah_1,
    available_scripts: hasIndopak ? ['uthmani', 'indopak'] : ['uthmani'],
    available_editions: [
      {
        edition_id: 'quran-uthmani',
        label: 'Tanzil Uthmani Mushaf (114 Surahs / 6,236 Ayahs)',
        translator: 'Tanzil Project (verbatim license)',
        available: true,
      },
      {
        edition_id: 'ur.kanzuliman',
        label: 'Kanzul Iman (Urdu)',
        translator: 'Imam Ahmad Raza Khan Barelvi (Ala Hazrat)',
        available: true,
      },
      {
        edition_id: 'en.ahmedraza',
        label: 'Kanzul Iman (English)',
        translator: 'Imam Ahmad Raza Khan (en.ahmedraza)',
        available: true,
      },
      {
        edition_id: 'classical-sunni-tafsir',
        label: 'Classical Sunni Tafsir (Jalalayn EN/AR, Nasafi Hanafi, Qurtubi)',
        translator: 'Classical Sunni Authorities (spa5k/tafsir_api)',
        available: hasTafsir,
        unavailable_reason: hasTafsir ? undefined : 'Loading on demand for this Surah',
      },
      {
        edition_id: 'everyayah-recitation',
        label: `Per-Ayah Recitation (${reciter.label})`,
        translator: 'EveryAyah.com',
        available: true,
      },
      {
        edition_id: 'dawateislami-en-2022',
        label: 'Kanzul Iman (Dawat-e-Islami 2022 English PDF) & Khazain-ul-Irfan',
        translator: 'Maktaba-tul-Madina',
        available: false,
        unavailable_reason: 'Requires prior written publisher permission (not auto-scraped)',
      },
    ],
    recitation: {
      reciter_label: reciter.label,
      edition_id: reciter.id,
      stream_allowed: true,
      offline_allowed: false,
      word_repeat_allowed: true,
    },
    ayahs,
  };
}

/**
 * Instant base Surah loader — reads from verified local `public/tadabbur-data/` bundle
 * (plus pre-bundled Surah 1 word-by-word & classical Tafsir).
 */
export async function loadRealSurahBase(
  surahNumber: number,
  reciterId = EVERYAYAH_RECITERS[0].id
): Promise<SurahPackContent> {
  const safeNum = Math.max(1, Math.min(114, Math.floor(surahNumber || 1)));
  const [metas, bundle] = await Promise.all([loadSurahsMeta(), loadFullQuranBundle()]);
  const meta = metas.find((m) => m.surah === safeNum);
  const surahRows = bundle.surahs.find((s) => s.surah === safeNum);
  if (!meta || !surahRows) {
    throw new Error(`Surah ${safeNum} missing from verified Quran bundle`);
  }

  let enrichment = enrichmentCache.get(safeNum) ?? null;
  if (!enrichment && safeNum === 1) {
    try {
      enrichment = await fetchJsonSafe<SurahEnrichment>('/tadabbur-data/surah-001-enriched.json');
      enrichmentCache.set(1, enrichment);
    } catch {
      enrichment = null;
    }
  }

  return composeSurahPack(meta, surahRows.ayahs, enrichment, reciterId);
}

function extractTafsirMap(raw: unknown, surahNumber: number): Record<string, string> {
  const out: Record<string, string> = {};
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as any)?.ayahs)
      ? (raw as any).ayahs
      : [];
  for (const item of list) {
    const ayahNum = Number(item?.ayah ?? item?.ayah_number ?? item?.numberInSurah);
    const txt = String(item?.text || '').trim();
    if (Number.isInteger(ayahNum) && ayahNum >= 1 && txt) {
      out[`${surahNumber}:${ayahNum}`] = txt;
    }
  }
  return out;
}

/**
 * Fetches live word-by-word (Uthmani + IndoPak + EN/UR meanings + WBW audio)
 * and classical Sunni Tafsirs (Jalalayn EN/AR, Nasafi Hanafi, Qurtubi) for any Surah 1..114.
 */
export async function enrichRealSurah(
  surahNumber: number,
  reciterId = EVERYAYAH_RECITERS[0].id
): Promise<SurahPackContent> {
  const safeNum = Math.max(1, Math.min(114, Math.floor(surahNumber || 1)));
  if (enrichmentCache.has(safeNum)) {
    return loadRealSurahBase(safeNum, reciterId);
  }

  if (safeNum === 1) {
    return loadRealSurahBase(1, reciterId);
  }

  const [metas, bundle] = await Promise.all([loadSurahsMeta(), loadFullQuranBundle()]);
  const meta = metas.find((m) => m.surah === safeNum);
  const surahRows = bundle.surahs.find((s) => s.surah === safeNum);
  if (!meta || !surahRows) {
    throw new Error(`Surah ${safeNum} not found`);
  }

  const wordsByAyah: Record<string, WordToken[]> = {};
  const indopakByAyah: Record<string, string> = {};
  const tafsirs: Record<string, Record<string, string>> = {};

  // Paginate Quran.com v4 word-by-word (50 verses per page max)
  const totalPages = Math.ceil(meta.ayah_count / 50);
  const wbwTasks = [];
  for (let page = 1; page <= totalPages; page += 1) {
    wbwTasks.push(
      Promise.all([
        fetchJsonSafe<any>(
          `https://api.quran.com/api/v4/verses/by_chapter/${safeNum}?language=en&words=true&word_fields=text_uthmani,text_indopak&per_page=50&page=${page}`
        ),
        fetchJsonSafe<any>(
          `https://api.quran.com/api/v4/verses/by_chapter/${safeNum}?language=ur&words=true&word_fields=text_uthmani,text_indopak&per_page=50&page=${page}`
        ),
      ]).catch(() => null)
    );
  }

  const tafsirTasks = CLASSICAL_SUNNI_TAFSIRS.map((t) =>
    fetchJsonSafe<unknown>(
      `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${t.slug}/${safeNum}.json`
    )
      .then((raw) => ({ slug: t.slug, map: extractTafsirMap(raw, safeNum) }))
      .catch(() => ({ slug: t.slug, map: {} as Record<string, string> }))
  );

  const [wbwPages, tafsirResults] = await Promise.all([
    Promise.all(wbwTasks),
    Promise.all(tafsirTasks),
  ]);

  for (const pagePair of wbwPages) {
    if (!pagePair) continue;
    const [enRes, urRes] = pagePair;
    const enVerses = enRes?.verses || [];
    const urVerses = urRes?.verses || [];
    for (let i = 0; i < enVerses.length; i += 1) {
      const vEn = enVerses[i];
      const vUr = urVerses[i];
      const key = String(vEn.verse_key || '');
      if (!key) continue;
      const wEn = (vEn.words || []).filter((w: any) => w.char_type_name === 'word');
      const wUr = (vUr?.words || []).filter((w: any) => w.char_type_name === 'word');
      wordsByAyah[key] = wEn.map((w: any, idx: number) => ({
        id: `${key}:${idx + 1}`,
        position: idx + 1,
        text_uthmani: String(w.text_uthmani || w.text || '').trim(),
        text_indopak: String(w.text_indopak || w.text_uthmani || w.text || '').trim(),
        meaning_en: String(w.translation?.text || '').trim() || undefined,
        meaning_ur: String(wUr[idx]?.translation?.text || '').trim() || undefined,
        transliteration: String(w.transliteration?.text || '').trim() || undefined,
        audio_url: w.audio_url ? `https://verses.quran.com/${w.audio_url}` : undefined,
      }));
      indopakByAyah[key] = wEn
        .map((w: any) => String(w.text_indopak || w.text_uthmani || w.text || '').trim())
        .join(' ');
    }
  }

  for (const res of tafsirResults) {
    if (Object.keys(res.map).length > 0) {
      tafsirs[res.slug] = res.map;
    }
  }

  const enrichment: SurahEnrichment = {
    surah: safeNum,
    words_by_ayah: wordsByAyah,
    indopak_by_ayah: indopakByAyah,
    tafsirs,
  };
  enrichmentCache.set(safeNum, enrichment);
  return composeSurahPack(meta, surahRows.ayahs, enrichment, reciterId);
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Stages, SHA-256 verifies, and commits a real Surah pack to offline IndexedDB via TadabburBridge.
 */
export async function installRealSurahOffline(
  bridge: TadabburBridge,
  surahNumber: number,
  reciterId = EVERYAYAH_RECITERS[0].id
): Promise<{ packId: string; bytes: number; pack: SurahPackContent }> {
  const pack = await enrichRealSurah(surahNumber, reciterId);
  const packId = `surah-${String(pack.surah).padStart(3, '0')}-core`;
  const objectKey = `packs/${packId}/v1.json`;
  const encoded = new TextEncoder().encode(JSON.stringify(pack));
  const digest = await sha256HexBytes(encoded);

  const handle = await bridge.storage.beginInstall(packId, 1, encoded.byteLength);
  try {
    await bridge.storage.stage(handle, objectKey, encoded);
    const verified = await bridge.storage.verify(handle, { [objectKey]: digest });
    if (!verified) {
      await bridge.storage.abort(handle);
      throw new Error(`SHA-256 verification failed for ${packId}`);
    }
    await bridge.storage.commit(handle, {
      packId,
      editionSlug: 'kanzul-iman-uthmani-tafsir',
      layerKind: 'core',
      releaseSequence: 1,
      revisionId: pack.revision_id,
      manifestDigest: digest,
      installedAt: new Date().toISOString(),
      bytesInstalled: encoded.byteLength,
    });
    return { packId, bytes: encoded.byteLength, pack };
  } catch (err) {
    await bridge.storage.abort(handle);
    throw err;
  }
}

export async function readOfflineSurahPack(
  bridge: TadabburBridge,
  surahNumber: number
): Promise<SurahPackContent | null> {
  const packId = `surah-${String(surahNumber).padStart(3, '0')}-core`;
  const objectKey = `packs/${packId}/v1.json`;
  const bytes = await bridge.storage.read(objectKey);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as SurahPackContent;
  } catch {
    return null;
  }
}

/**
 * Loads an authentic Sunni Hadith collection (Sihah Sittah) from pinned v1.2.0.
 * Strictly strips unverified third-party grade overlays; Arabic Matn & Isnad are primary.
 */
export async function loadHadithBook(
  slug: HadithBookMeta['slug']
): Promise<LoadedHadithBook> {
  const cached = hadithBookCache.get(slug);
  if (cached) return cached;

  const meta = SIHAH_SITTAH_BOOKS.find((b) => b.slug === slug);
  if (!meta) throw new Error(`Unsupported Hadith collection: ${slug}`);

  const url = `https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@v1.2.0/db/by_book/the_9_books/${slug}.json`;
  const raw = await fetchJsonSafe<any>(url);

  const chapters: HadithChapter[] = (raw.chapters || []).map((c: any) => ({
    id: Number(c.id),
    arabic: String(c.arabic || '').trim(),
    english: String(c.english || '').trim(),
  }));

  const hadiths: HadithEntry[] = (raw.hadiths || []).map((h: any) => ({
    id: Number(h.id),
    idInBook: Number(h.idInBook ?? h.id),
    chapterId: Number(h.chapterId ?? 0),
    arabic: String(h.arabic || '').trim(),
    englishNarrator: h.english?.narrator ? String(h.english.narrator).trim() : undefined,
    englishText: h.english?.text ? String(h.english.text).trim() : undefined,
  }));

  const loaded: LoadedHadithBook = {
    meta,
    totalHadiths: hadiths.length,
    chapters,
    hadiths,
  };
  hadithBookCache.set(slug, loaded);
  return loaded;
}

/**
 * Builds a live closed-book GuideCorpusSnapshot from ALL 6,236 real Quran ayahs
 * (Tanzil Uthmani + Kanzul Iman Urdu + Kanzul Iman English) plus loaded Classical Sunni Tafsir
 * for the queried reference or keywords.
 */
export async function buildLiveGuideSnapshotForQuery(
  query: string,
  selectedAnchor?: string | null
): Promise<GuideCorpusSnapshot> {
  const [metas, bundle] = await Promise.all([loadSurahsMeta(), loadFullQuranBundle()]);
  const evidence: GuideEvidenceRecord[] = [];
  const metaBySurah = new Map(metas.map((m) => [m.surah, m]));

  const pushAyahEvidence = (surahNum: number, row: CompactAyahRow, tags: string[]) => {
    const key = `${surahNum}:${row.a}`;
    const meta = metaBySurah.get(surahNum);
    const surahTitle = meta ? `${meta.name_en} (${meta.name_ar})` : `Surah ${surahNum}`;
    evidence.push(
      {
        id: `ev_quran_ar_${surahNum}_${row.a}`,
        kind: 'quran',
        locator: key,
        edition_id: 'quran-uthmani',
        edition_label: `Tanzil Uthmani · ${surahTitle}`,
        revision_id: 'tanzil-uthmani-v1',
        status: 'published',
        language: 'ar',
        text: row.ar,
        topic_tags: tags,
      },
      {
        id: `ev_quran_ur_${surahNum}_${row.a}`,
        kind: 'quran',
        locator: key,
        edition_id: 'ur.kanzuliman',
        edition_label: 'Kanzul Iman (Urdu — Imam Ahmad Raza Khan)',
        revision_id: 'tanzil-ur.kanzuliman-v1',
        status: 'published',
        language: 'ur',
        text: row.ur,
        topic_tags: tags,
      },
      {
        id: `ev_quran_en_${surahNum}_${row.a}`,
        kind: 'quran',
        locator: key,
        edition_id: 'en.ahmedraza',
        edition_label: 'Kanzul Iman (English — en.ahmedraza)',
        revision_id: 'tanzil-en.ahmedraza-v1',
        status: 'published',
        language: 'en',
        text: row.en,
        topic_tags: tags,
      }
    );

    const enr = enrichmentCache.get(surahNum);
    if (enr?.tafsirs) {
      const jalEn = enr.tafsirs['tafsir-al-jalalayn']?.[key];
      if (jalEn) {
        evidence.push({
          id: `ev_tafsir_jalalayn_en_${surahNum}_${row.a}`,
          kind: 'tafsir',
          locator: key,
          edition_id: 'tafsir-al-jalalayn',
          edition_label: 'Tafsir al-Jalalayn (Classical Sunni — EN)',
          revision_id: 'spa5k-jalalayn-v1',
          status: 'published',
          language: 'en',
          text: jalEn,
          topic_tags: tags,
        });
      }
      const nasafiAr = enr.tafsirs['tafsir-al-nasafi']?.[key];
      if (nasafiAr) {
        evidence.push({
          id: `ev_tafsir_nasafi_ar_${surahNum}_${row.a}`,
          kind: 'tafsir',
          locator: key,
          edition_id: 'tafsir-al-nasafi',
          edition_label: 'Tafsir al-Nasafi (Classical Hanafi/Maturidi — AR)',
          revision_id: 'spa5k-nasafi-v1',
          status: 'published',
          language: 'ar',
          text: nasafiAr.slice(0, 700),
          topic_tags: tags,
        });
      }
    }
  };

  // 1. Exact reference in query (e.g. "2:255" or "۱:۵" or "36:1")
  const parsed = parseAyahReference(query);
  if (parsed && parsed.valid) {
    const s = bundle.surahs.find((x) => x.surah === parsed.surah);
    const row = s?.ayahs.find((a) => a.a === parsed.ayah);
    if (row) {
      // Load classical Sunni tafsir for that surah if not cached yet (best-effort)
      if (!enrichmentCache.has(parsed.surah)) {
        try {
          await enrichRealSurah(parsed.surah);
        } catch {
          // keep base verified Quran even if offline
        }
      }
      pushAyahEvidence(parsed.surah, row, ['exact']);
    }
  }

  // 2. Also include currently selected anchor if present
  if (selectedAnchor) {
    const anc = parseAyahReference(selectedAnchor);
    if (anc && anc.valid && (!parsed || anc.canonical !== parsed.canonical)) {
      const s = bundle.surahs.find((x) => x.surah === anc.surah);
      const row = s?.ayahs.find((a) => a.a === anc.ayah);
      if (row) pushAyahEvidence(anc.surah, row, ['anchor']);
    }
  }

  // 3. Full-text lexical search across all 6,236 verified ayahs (EN, UR, AR)
  const norm = normalizeRomanUrdu(query);
  const rawTokens = normalizeDigits(query)
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06FF]+/u)
    .filter((t) => t.length >= 3 && !['the', 'and', 'what', 'does', 'quran', 'say', 'about', 'surah', 'ayah', 'verse', 'explain', 'meaning'].includes(t));

  const searchTokens = Array.from(
    new Set([
      ...rawTokens,
      ...norm
        .split(/[^a-z0-9\u0600-\u06FF]+/u)
        .filter((t) => t.length >= 3 && !['the', 'and', 'what', 'does', 'quran', 'say', 'about', 'surah', 'ayah', 'verse', 'explain', 'meaning'].includes(t)),
    ])
  );

  if (searchTokens.length > 0) {
    const scored: Array<{ surah: number; row: CompactAyahRow; score: number; matchedTokens: string[] }> = [];
    for (const s of bundle.surahs) {
      for (const row of s.ayahs) {
        const hayEn = row.en.toLowerCase();
        const hayUr = row.ur;
        const hayAr = row.ar;
        let score = 0;
        const matched: string[] = [];
        for (const tok of searchTokens) {
          if (hayEn.includes(tok) || hayUr.includes(tok) || hayAr.includes(tok)) {
            score += 1;
            matched.push(tok);
          }
        }
        if (score > 0) {
          scored.push({ surah: s.surah, row, score, matchedTokens: matched });
        }
      }
    }
    scored.sort((a, b) => b.score - a.score);
    const topMatches = scored.slice(0, 4);
    for (const m of topMatches) {
      const already = evidence.some((e) => e.locator === `${m.surah}:${m.row.a}`);
      if (!already) {
        pushAyahEvidence(m.surah, m.row, m.matchedTokens);
      }
    }
  }

  return {
    corpus_version: 'lawaih-real-quran-v1 (114 Surahs · 6,236 Ayahs)',
    coverage_summary:
      'Complete Quran (114 Surahs / 6,236 Ayahs): Tanzil Uthmani + Kanzul Iman Urdu & English + Classical Sunni Tafsir (Jalalayn, Nasafi, Qurtubi). Personal Fiqh Masail require a qualified Sunni Hanafi Mufti.',
    offline_freshness_label: 'Verified local 114-Surah Quran bundle',
    fiqh_enabled: false,
    hadith_enabled: false,
    evidence,
    approved_answers: [],
    queued_topics: ['masail:fasting', 'masail:zakat', 'masail:prayer'],
  };
}
