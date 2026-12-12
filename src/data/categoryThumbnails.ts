import { Track } from '../types/catalog';
import { LAWAIH_TOKENS } from '../theme/tokens';

/**
 * Cohesive Taffarus dark editorial palette for 24/7 Haramain & Scholar Radio cards
 * (Deep Ceramic Teal, Deep Slate Teal, Dull Matte Charcoal & restrained warm gold accents).
 */
export const RADIO_CARD_PALETTE: string[] = [
  LAWAIH_TOKENS.bgEditorial, // Deep Ceramic Teal
  LAWAIH_TOKENS.bgElevated, // Deep Slate Teal
  LAWAIH_TOKENS.bgCharcoal, // Dull Matte Charcoal
  '#1A2B2B', // Muted Lagoon Teal
  '#1B252B', // Deep Nocturne Slate
  '#212726', // Charcoal Pine
  '#26231F', // Smoked Umber
];

export const RADIO_CARD_ACCENTS: string[] = [
  LAWAIH_TOKENS.accentPrimary, // Deep Ceramic Teal
  LAWAIH_TOKENS.accentWarm, // Restrained Warm Gold
  LAWAIH_TOKENS.accentPrimaryHover, // Mist Teal
  LAWAIH_TOKENS.accentWarm, // Restrained Warm Gold
  LAWAIH_TOKENS.accentPrimary, // Deep Ceramic Teal
  LAWAIH_TOKENS.accentPrimaryHover, // Mist Teal
  LAWAIH_TOKENS.accentWarm, // Restrained Warm Gold
];

const CAT_IMG = {
  QURAN: '/categories/quran-tilawat.jpg',
  BAYAN: '/categories/bayan-lectures.jpg',
  NAAT_MADINAH: '/categories/naat-madinah.jpg',
  HARAMAIN_HAJJ: '/categories/haramain-hajj.jpg',
  KUTUB: '/categories/sunni-kutub.jpg',
  DUA_RAMZAN: '/categories/dua-ramzan.jpg',
  MERAJ_AQSA: '/categories/meraj-aqsa.jpg',
  AZAN_MINARET: '/categories/azan-minaret.jpg',
  NAMAZ_PRAYER: '/categories/namaz-prayer.jpg',
  TAFSIR_MANUSCRIPT: '/categories/tafsir-manuscript.jpg',
  AULIA_ARCH: '/categories/aulia-architecture.jpg',
  ISLAMIC_NIGHT: '/categories/islamic-arch.jpg',
  MADINAH_COURTYARD: '/categories/madinah-courtyard.jpg',
} as const;

export const DISTINCT_QUICK_PICK_IMAGES: string[] = [
  CAT_IMG.HARAMAIN_HAJJ,
  CAT_IMG.QURAN,
  CAT_IMG.BAYAN,
  CAT_IMG.NAAT_MADINAH,
  CAT_IMG.KUTUB,
  CAT_IMG.DUA_RAMZAN,
  CAT_IMG.TAFSIR_MANUSCRIPT,
  CAT_IMG.MADINAH_COURTYARD,
  CAT_IMG.AULIA_ARCH,
  CAT_IMG.AZAN_MINARET,
  CAT_IMG.MERAJ_AQSA,
  CAT_IMG.ISLAMIC_NIGHT,
  CAT_IMG.NAMAZ_PRAYER,
];

/**
 * Exact slug-to-stock-thumbnail registry covering all 53+ Supabase categories
 * and primary browse routes. Every path is a crisp, locally-bundled 600x600 JPEG
 * with zero external hotlink dependency.
 */
const EXACT_CATEGORY_THUMBNAILS: Record<string, string> = {
  // Primary canonical routes
  quran: CAT_IMG.QURAN,
  'quran-tilawat': CAT_IMG.QURAN,
  quran_tilawat: CAT_IMG.QURAN,
  tilawat: CAT_IMG.QURAN,

  bayans: CAT_IMG.BAYAN,
  bayan: CAT_IMG.BAYAN,
  'bayan-lectures': CAT_IMG.BAYAN,
  lectures: CAT_IMG.BAYAN,

  naats: CAT_IMG.NAAT_MADINAH,
  naat: CAT_IMG.NAAT_MADINAH,
  'naat-sharif': CAT_IMG.NAAT_MADINAH,
  nasheeds: CAT_IMG.MADINAH_COURTYARD,
  nasheed: CAT_IMG.MADINAH_COURTYARD,
  nasheed_naat: CAT_IMG.NAAT_MADINAH,
  'vocals-only-nasheed': CAT_IMG.MADINAH_COURTYARD,

  books: CAT_IMG.KUTUB,
  kutub: CAT_IMG.KUTUB,
  pdf_books: CAT_IMG.KUTUB,
  'sunni-audiobooks': CAT_IMG.KUTUB,
  offline: CAT_IMG.KUTUB,

  radios: CAT_IMG.HARAMAIN_HAJJ,
  radio: CAT_IMG.HARAMAIN_HAJJ,
  'live-radios': CAT_IMG.HARAMAIN_HAJJ,
  'hajj-umrah': CAT_IMG.HARAMAIN_HAJJ,
  qurbani: CAT_IMG.HARAMAIN_HAJJ,

  azkar: CAT_IMG.DUA_RAMZAN,
  dua: CAT_IMG.DUA_RAMZAN,
  'morning-evening-azkar': CAT_IMG.DUA_RAMZAN,
  manajaat: CAT_IMG.DUA_RAMZAN,

  // Specific thematic Sunni categories
  'meraj-un-nabi': CAT_IMG.MERAJ_AQSA,
  'qasida-meraj': CAT_IMG.MERAJ_AQSA,
  'ambia-e-kiram': CAT_IMG.MERAJ_AQSA,

  azan: CAT_IMG.AZAN_MINARET,
  namaz: CAT_IMG.NAMAZ_PRAYER,
  'dars-e-taraveeh': CAT_IMG.NAMAZ_PRAYER,

  'tafsir-dars': CAT_IMG.TAFSIR_MANUSCRIPT,
  'learn-arabic': CAT_IMG.TAFSIR_MANUSCRIPT,
  'dars-e-hadees': CAT_IMG.TAFSIR_MANUSCRIPT,

  'aulia-e-kiram': CAT_IMG.AULIA_ARCH,
  manqabat: CAT_IMG.AULIA_ARCH,
  'sahaba-e-kiram': CAT_IMG.MADINAH_COURTYARD,

  'milad-un-nabi': CAT_IMG.NAAT_MADINAH,
  'seerah-durood': CAT_IMG.MADINAH_COURTYARD,
  salam: CAT_IMG.NAAT_MADINAH,
  'qasida-burda-shareef': CAT_IMG.MADINAH_COURTYARD,
  hamd: CAT_IMG.AZAN_MINARET,

  ramzan: CAT_IMG.DUA_RAMZAN,
  roza: CAT_IMG.DUA_RAMZAN,
  'royat-e-hilal': CAT_IMG.ISLAMIC_NIGHT,
  'islamic-events': CAT_IMG.ISLAMIC_NIGHT,

  aqaaid: CAT_IMG.BAYAN,
  aqaid: CAT_IMG.BAYAN,
  'dars-bahar-e-shariat': CAT_IMG.KUTUB,
  'dars-e-fiqah': CAT_IMG.KUTUB,
  'ilmi-muzakrah': CAT_IMG.BAYAN,
  manazrah: CAT_IMG.BAYAN,
  'halal-o-haram': CAT_IMG.KUTUB,
  banking: CAT_IMG.KUTUB,
  zakat: CAT_IMG.HARAMAIN_HAJJ,
  'nikah-talaq': CAT_IMG.NAMAZ_PRAYER,
  khawateen: CAT_IMG.DUA_RAMZAN,
  'kids-tarbiyah': CAT_IMG.QURAN,
  mutafariq: CAT_IMG.BAYAN,
  tasveer: CAT_IMG.AULIA_ARCH,
};

/**
 * Returns a high-resolution, locally-served category stock thumbnail
 * accurately matched to the category slug or display name.
 */
export function getCategoryThumbnail(
  slug?: string | null,
  name?: string | null
): string {
  const s = (slug || '').trim().toLowerCase();
  if (s && EXACT_CATEGORY_THUMBNAILS[s]) {
    return EXACT_CATEGORY_THUMBNAILS[s];
  }

  const combined = `${s} ${(name || '').toLowerCase()}`;

  if (/hamara[\s_-]*islam/.test(combined)) return CAT_IMG.KUTUB;
  if (/quran|tilawat|surah|mushaf/.test(combined)) return CAT_IMG.QURAN;
  if (/tafsir|arabic|hadees|hadith|manuscript/.test(combined)) return CAT_IMG.TAFSIR_MANUSCRIPT;
  if (/meraj|aqsa|ambia|anbiya|prophet/.test(combined)) return CAT_IMG.MERAJ_AQSA;
  if (/hajj|umrah|haram|makkah|kaaba|radio|live|qurbani|zakat/.test(combined)) return CAT_IMG.HARAMAIN_HAJJ;
  if (/azan|adhan|minaret|hamd/.test(combined)) return CAT_IMG.AZAN_MINARET;
  if (/namaz|salah|prayer|taraveeh|taraweeh|nikah/.test(combined)) return CAT_IMG.NAMAZ_PRAYER;
  if (/naat|milad|salam|madinah/.test(combined)) return CAT_IMG.NAAT_MADINAH;
  if (/nasheed|seerah|durood|qasida|burda|sahaba/.test(combined)) return CAT_IMG.MADINAH_COURTYARD;
  if (/aulia|awliya|manqabat|sufi|tasawwuf/.test(combined)) return CAT_IMG.AULIA_ARCH;
  if (/ramzan|ramadan|roza|azkar|dua|manajaat|wazaif|tasbih/.test(combined)) return CAT_IMG.DUA_RAMZAN;
  if (/hilal|event|history|night/.test(combined)) return CAT_IMG.ISLAMIC_NIGHT;
  if (/book|kutub|fiqh|fiqah|shariat|audiobook|offline|halal|banking/.test(combined)) return CAT_IMG.KUTUB;
  if (/bayan|lecture|dars|aqaid|aqaaid|muzakrah|manazrah/.test(combined)) return CAT_IMG.BAYAN;

  return CAT_IMG.BAYAN;
}

/**
 * Filters out raw test/garbage filenames and placeholder uploads (e.g., "n1", "Greentech",
 * "Track 2", titles <= 3 chars) so Home shelves always display clean authentic content.
 */
const GARBAGE_TITLE_RE =
  /^(?:n\d+|t\d+|track\s*\d+|audio\s*\d+|test(?:\s*\d*)?|sample(?:\s*\d*)?|untitled(?:\s*\d*)?|clip\s*\d+|file\s*\d+|rec\s*\d+|new\s*recording.*)$/i;
const GARBAGE_SCHOLAR_RE = /^(?:greentech|test|unknown|admin|demo|sample)$/i;

export function isGarbageTrack(track?: Track | null): boolean {
  if (!track) return true;
  const title = (track.title || '').trim();
  if (title.length <= 3) return true;
  if (GARBAGE_TITLE_RE.test(title)) return true;
  const scholar = (track.reciter?.name || '').trim();
  if (scholar && GARBAGE_SCHOLAR_RE.test(scholar)) return true;
  return false;
}

/**
 * Round-robin scholar diversity interleaver: guarantees at most 1 item per scholar
 * in a Home carousel (never 2+ identical portraits back-to-back or repeated in a row).
 * Items with real covers/portraits are prioritized ahead of items without artwork.
 */
export function selectDiverseByScholar<T>(
  items: T[],
  getScholarKey: (item: T) => string,
  hasArtwork: (item: T) => boolean,
  maxItems = 10
): T[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const key = getScholarKey(item) || 'unattributed';
    const list = buckets.get(key);
    if (list) list.push(item);
    else buckets.set(key, [item]);
  }

  // Sort each scholar's bucket so tracks with real artwork come first
  const entries = Array.from(buckets.entries()).map(([key, list]) => {
    const sorted = [...list].sort((a, b) => Number(hasArtwork(b)) - Number(hasArtwork(a)));
    return { key, first: sorted[0], hasArt: hasArtwork(sorted[0]) };
  });

  // Prioritize distinct scholars that have real artwork first so carousels look lush
  entries.sort((a, b) => Number(b.hasArt) - Number(a.hasArt));

  const out: T[] = [];
  for (const entry of entries) {
    if (out.length >= maxItems) break;
    out.push(entry.first);
  }
  return out;
}
