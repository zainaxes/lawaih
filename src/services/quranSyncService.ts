import AsyncStorage from '@react-native-async-storage/async-storage';
import { AyahSegment } from '../types/catalog';

const CACHE_PREFIX = 'lawaih_surah_kanz_v2_';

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

export async function getSurahWithKanzUlIman(
  surahNumber: number,
  totalDurationMillis: number
): Promise<AyahSegment[]> {
  const cacheKey = `${CACHE_PREFIX}${surahNumber}`;
  let rawAyahs: Array<{
    numberInSurah: number;
    arabic: string;
    urduKanz: string;
    englishKanz: string;
  }> = [];

  try {
    const cached = await AsyncStorage.getItem(cacheKey);
    if (cached) {
      rawAyahs = JSON.parse(cached);
    }
  } catch {
    // ignore
  }

  if (rawAyahs.length === 0) {
    // Fetch Arabic Uthmani + Kanz-ul-Iman (Urdu) + Ahmed Raza Khan (English)
    const url = `https://api.alquran.cloud/v1/surah/${surahNumber}/editions/quran-uthmani,ur.kanzuliman,en.ahmedraza`;
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error('Could not fetch Surah Ayahs');
    }
    const json = await resp.json();
    const editions = json?.data || [];
    const ar = editions[0]?.ayahs || [];
    const ur = editions[1]?.ayahs || [];
    const en = editions[2]?.ayahs || [];

    const stripLeadingBismillah = (text: string, sNum: number, ayahIdx: number): string => {
      if (ayahIdx !== 0 || sNum === 1 || sNum === 9 || !text) return text;
      // AlQuran.cloud prepends Uthmani Bismillah to Ayah 1 of Surahs 2..114 (except 9)
      const cleaned = text
        .replace(/^\uFEFF?\s*بِسْمِ\s+ٱ?للَّهِ\s+ٱ?لرَّحْمَ[\u0670ٰ]?نِ\s+ٱ?لرَّحِيمِ\s*/u, '')
        .trim();
      return cleaned || text;
    };

    rawAyahs = ar.map((a: any, idx: number) => ({
      numberInSurah: Number(a.numberInSurah || idx + 1),
      arabic: stripLeadingBismillah(a.text || '', surahNumber, idx),
      urduKanz: ur[idx]?.text || '',
      englishKanz: en[idx]?.text || '',
    }));

    try {
      await AsyncStorage.setItem(cacheKey, JSON.stringify(rawAyahs));
    } catch {
      // ignore cache limit
    }
  }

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
      ...a,
      startMillis,
      endMillis,
    };
  });
}

export function detectSurahNumber(
  track: { title: string; category?: { slug?: string } | null } | null | undefined
): number | null {
  if (!track) return null;
  const slug = track.category?.slug?.toLowerCase() || '';
  if (slug && !slug.includes('quran') && !slug.includes('tilawat') && !slug.includes('surah')) {
    // Only match explicit Surah titles outside Quran categories
    if (!/\bsurah\b|\bsurat\b/i.test(track.title)) return null;
  }
  return detectSurahNumberFromTitle(track.title);
}

export const loadSyncedSurahAyahs = getSurahWithKanzUlIman;

