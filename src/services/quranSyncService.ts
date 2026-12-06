import AsyncStorage from '@react-native-async-storage/async-storage';
import { AyahSegment } from '../types/catalog';
import { supabase } from './supabaseClient';

const CACHE_PREFIX = 'lawaih_surah_kanz_v3_';

export interface VerifiedQuranVerse {
  surahNumber: number;
  numberInSurah: number;
  verseKey: string;
  arabic: string;
  urduKanz: string;
  englishKanz: string;
}

const SURAH_NAMES_MAP: Array<[number, string[]]> = [
  [1, ['fatihah', 'fatiha']],
  [2, ['baqarah', 'baqara']],
  [3, ['imran']],
  [12, ['yusuf']],
  [18, ['kahf']],
  [19, ['maryam']],
  [36, ['ya-sin', 'yasin', 'yaseen']],
  [55, ['rahman']],
  [56, ['waqiah', 'waqia']],
  [67, ['mulk']],
  [73, ['muzzammil', 'muzammil']],
  [78, ['naba']],
  [87, ['ala', "a'la"]],
  [93, ['duha']],
  [94, ['sharh', 'inshirah']],
  [97, ['qadr']],
  [108, ['kawthar', 'kausar']],
  [109, ['kafirun']],
  [112, ['ikhlas']],
  [113, ['falaq']],
  [114, ['nas', 'naas']],
];

function stripLeadingBismillah(text: string, sNum: number, ayahNum: number): string {
  if (ayahNum !== 1 || sNum === 1 || sNum === 9 || !text) return text;
  const cleaned = text
    .replace(/^\uFEFF?\s*بِسْمِ\s+ٱ?للَّهِ\s+ٱ?لرَّحْمَ[\u0670ٰ]?نِ\s+ٱ?لرَّحِيمِ\s*/u, '')
    .trim();
  return cleaned || text;
}

export function detectSurahNumberFromTitle(title: string): number | null {
  const lower = title.toLowerCase();
  const numMatch = lower.match(/\b(\d{1,3})\b/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (n >= 1 && n <= 114) return n;
  }
  for (const [num, keys] of SURAH_NAMES_MAP) {
    if (keys.some((k) => lower.includes(k))) return num;
  }
  return null;
}

/**
 * Loads immutable, zero-AI Quran Uthmani Arabic + Kanz-ul-Iman (Urdu + English).
 * Priority 1: Read-only Supabase `public.quran_verses` table.
 * Priority 2: Static read-only AlQuran.cloud editions (`quran-uthmani`, `ur.kanzuliman`, `en.ahmedraza`).
 */
export async function fetchVerifiedQuranVerses(surahNumber: number): Promise<VerifiedQuranVerse[]> {
  if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
    return [];
  }

  const cacheKey = `${CACHE_PREFIX}${surahNumber}`;
  try {
    const cached = await AsyncStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as VerifiedQuranVerse[];
      }
    }
  } catch {
    // ignore storage errors
  }

  // Tier 1: Immutable Supabase public.quran_verses table
  try {
    const { data, error } = await supabase
      .from('quran_verses')
      .select('surah_number, ayah_number, verse_key, text_uthmani, translation_ur_kanzuliman, translation_en_kanzuliman')
      .eq('surah_number', surahNumber)
      .order('ayah_number', { ascending: true });

    if (!error && Array.isArray(data) && data.length > 0) {
      const verses: VerifiedQuranVerse[] = data.map((row: any) => ({
        surahNumber: Number(row.surah_number),
        numberInSurah: Number(row.ayah_number),
        verseKey: String(row.verse_key || `${surahNumber}:${row.ayah_number}`),
        arabic: String(row.text_uthmani || '').trim(),
        urduKanz: String(row.translation_ur_kanzuliman || '').trim(),
        englishKanz: String(row.translation_en_kanzuliman || '').trim(),
      }));
      AsyncStorage.setItem(cacheKey, JSON.stringify(verses)).catch(() => {});
      return verses;
    }
  } catch {
    // Fall through to static AlQuran.cloud dataset
  }

  // Tier 2: Static verified AlQuran.cloud dataset (zero AI, immutable classical editions)
  const url = `https://api.alquran.cloud/v1/surah/${surahNumber}/editions/quran-uthmani,ur.kanzuliman,en.ahmedraza`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error('Could not load verified Surah verses');
  }
  const json = await resp.json();
  const editions = json?.data || [];
  const ar = editions[0]?.ayahs || [];
  const ur = editions[1]?.ayahs || [];
  const en = editions[2]?.ayahs || [];

  const verses: VerifiedQuranVerse[] = ar.map((a: any, idx: number) => {
    const num = Number(a.numberInSurah || idx + 1);
    return {
      surahNumber,
      numberInSurah: num,
      verseKey: `${surahNumber}:${num}`,
      arabic: stripLeadingBismillah(String(a.text || '').trim(), surahNumber, num),
      urduKanz: String(ur[idx]?.text || '').trim(),
      englishKanz: String(en[idx]?.text || '').trim(),
    };
  });

  if (verses.length > 0) {
    AsyncStorage.setItem(cacheKey, JSON.stringify(verses)).catch(() => {});
  }
  return verses;
}

export async function getSurahWithKanzUlIman(
  surahNumber: number,
  totalDurationMillis: number
): Promise<AyahSegment[]> {
  const rawAyahs = await fetchVerifiedQuranVerses(surahNumber);
  if (rawAyahs.length === 0) return [];

  const dur =
    totalDurationMillis > 0
      ? totalDurationMillis
      : Math.max(15000, rawAyahs.length * 7000);
  const totalWeight = rawAyahs.reduce(
    (sum, a) => sum + Math.max(12, a.arabic.length),
    0
  );

  let cursor = 0;
  return rawAyahs.map((a) => {
    const weight = Math.max(12, a.arabic.length);
    const span = (weight / Math.max(1, totalWeight)) * dur;
    const startMillis = Math.round(cursor);
    cursor += span;
    const endMillis = Math.round(cursor);
    return {
      numberInSurah: a.numberInSurah,
      arabic: a.arabic,
      urduKanz: a.urduKanz,
      englishKanz: a.englishKanz,
      startMillis,
      endMillis,
    };
  });
}

export function detectSurahNumber(
  track: {
    title: string;
    category_slug?: string | null;
    surah_number?: number | null;
    category?: { slug?: string } | null;
  } | null | undefined
): number | null {
  if (!track) return null;
  if (typeof track.surah_number === 'number' && track.surah_number >= 1 && track.surah_number <= 114) {
    return track.surah_number;
  }
  const slug = (track.category_slug || track.category?.slug || '').toLowerCase();
  if (slug !== 'quran' && !slug.includes('quran')) {
    return null;
  }
  return detectSurahNumberFromTitle(track.title);
}

export const loadSyncedSurahAyahs = getSurahWithKanzUlIman;
