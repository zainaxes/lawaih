import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabaseClient';
import { sendReportViaFormSubmit } from './formSubmitService';
import {
  cleanTrackTitle,
  enforceUniqueCovers,
  resolveBookCoverUrl,
  resolveTrackCoverUrl,
  sanitizeAvatarUrl,
} from './artworkResolver';
import { resolveVerifiedDurationSec } from '../utils/formatDuration';
import { getCategoryThumbnail, isGarbageTrack } from '../data/categoryThumbnails';
import khadimRizviCatalogData from '../data/khadimRizviCatalog.json';
import zainaxesArchiveBayansData from '../data/zainaxesArchiveBayans.json';
import dedupRulesData from '../data/dedupRules.json';
import bookMetadataFixesData from '../data/bookMetadataFixes.json';
import {
  Author,
  Book,
  Category,
  HomeSection,
  LiveStream,
  ModerationRule,
  Reciter,
  RemoteAppConfig,
  ResolvedHomeSection,
  Track,
} from '../types/catalog';

const CACHE_KEY = 'lawaih_remote_catalog_v12';

function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Request timed out')), ms);
    Promise.resolve(promise).then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function normalizeCategoryDedupKey(slug?: string | null, name?: string | null): string {
  const raw = (name || slug || '')
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, '')
    .replace(/([aeiou])\1+/g, '$1');
  return raw;
}

type BookMetadataFixEntry = {
  title: string;
  authorName?: string;
  language?: string;
  pdfUrl?: string;
  coverUrl?: string;
  publisher?: string;
};

const BOOK_METADATA_FIXES = bookMetadataFixesData as {
  excludedBookIds?: string[];
  byId?: Record<string, BookMetadataFixEntry>;
};
const EXCLUDED_BOOK_IDS = new Set<string>(BOOK_METADATA_FIXES.excludedBookIds || []);
const BOOK_FIX_BY_ID: Record<string, BookMetadataFixEntry> = BOOK_METADATA_FIXES.byId || {};

function cleanBookTitle(val?: string | null, fallback = 'Sunni Manuscript'): string {
  if (!val) return fallback;
  let s = String(val)
    .replace(/^\[PDF\]\s*/i, '')
    .replace(/\.pdf$/i, '')
    .replace(/\(\s*ت_\s*/g, '(ت: ')
    .replace(/ويليه_\s*/g, 'ويليه: ')
    .replace(/([ا-ي])_\s+/g, '$1: ')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalize volume suffixes like "old-12vol", "12vol", "vol-3"
  s = s
    .replace(/\bold[-\s_]*(\d+)\s*vols?\b/gi, '($1 Volumes)')
    .replace(/\b(\d+)\s*vols?\b/gi, '($1 Volumes)')
    .replace(/\bold\b(?=\s*\(\d+\s+Volumes\))/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Turn hyphen-slug or all-lowercase raw English filenames into readable Title Case
  if (/^[a-z0-9]+(?:-[a-z0-9]+){2,}$/.test(s)) {
    s = s
      .split('-')
      .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
  } else if (/^[a-z0-9\s\-()]+$/.test(s) && s === s.toLowerCase() && /[a-z]{3,}/.test(s)) {
    s = s
      .replace(/-/g, ' ')
      .replace(/\b([a-z])/g, (_, ch: string) => ch.toUpperCase())
      .replace(/\s+/g, ' ')
      .trim();
  }
  return s || fallback;
}

const DEDUP_RULES = dedupRulesData as {
  reciterIdRedirect?: Record<string, string>;
  dropReciterIds?: string[];
};
const RECITER_ID_REDIRECT = DEDUP_RULES.reciterIdRedirect || {};
const DROP_RECITER_IDS = new Set<string>(DEDUP_RULES.dropReciterIds || []);

const SCHOLAR_HONORIFICS_RE =
  /\b(hazrat|hadrat|allama|allamah|alama|maulana|molana|mawlana|moulana|mufti|haji|al-haj|alhaj|dr|doctor|prof|professor|peer|pir|shaykh|sheikh|shaikh|qari|qaari|hafiz|haafiz|syed|sayyid|sayed|imam|ustadh|ustad|sahab|sahib|saheb)\b/gi;

function normalizeScholarKey(name: string): string {
  return String(name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(SCHOLAR_HONORIFICS_RE, ' ')
    .replace(/\b(muhammad|mohammad|mohammed|muhammed|mohd|md)\b/g, 'muhammad')
    .replace(/\b(abdul|abdel)\b/g, 'abdul')
    .replace(/\b(al|el|ul)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDedupTitle(title: string): string {
  return String(title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/[يىئ]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[ةهہ]/g, 'ہ')
    .toLowerCase()
    .replace(/\.(mp3|m4a|ogg|wav|flac|mp4|pdf|epub)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMediaUrlKey(url?: string | null): string {
  if (!url) return '';
  return url.trim().replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase();
}

function deduplicateRecitersList(reciters: Reciter[]): {
  reciters: Reciter[];
  redirectMap: Record<string, string>;
} {
  const redirectMap: Record<string, string> = { ...RECITER_ID_REDIRECT };
  const byId = new Map<string, Reciter>();
  const byNorm = new Map<string, Reciter>();
  const out: Reciter[] = [];

  for (const r of reciters) {
    if (DROP_RECITER_IDS.has(r.id)) continue;
    if (byId.has(r.id)) continue;
    const norm = normalizeScholarKey(r.name);
    if (norm.length >= 4 && byNorm.has(norm)) {
      const existing = byNorm.get(norm)!;
      // Prefer whichever has a verified portrait photo
      if (!existing.avatar_url && r.avatar_url) {
        const idx = out.findIndex((item) => item.id === existing.id);
        if (idx >= 0) out[idx] = r;
        byId.delete(existing.id);
        byId.set(r.id, r);
        byNorm.set(norm, r);
        redirectMap[existing.id] = r.id;
      } else {
        redirectMap[r.id] = existing.id;
      }
      continue;
    }
    byId.set(r.id, r);
    if (norm.length >= 4) byNorm.set(norm, r);
    out.push(r);
  }

  return { reciters: out, redirectMap };
}

function deduplicateTracksList(
  tracks: Track[],
  recitersById: Map<string, Reciter>,
  redirectMap: Record<string, string> = RECITER_ID_REDIRECT
): Track[] {
  const seenUrls = new Set<string>();
  const seenMeta = new Set<string>();
  const deduped: Track[] = [];

  for (const raw of tracks) {
    if (isGarbageTrack(raw)) continue;
    const canonicalReciterId = redirectMap[raw.reciter_id] || raw.reciter_id;
    const track: Track =
      canonicalReciterId !== raw.reciter_id
        ? {
            ...raw,
            reciter_id: canonicalReciterId,
            reciter: recitersById.get(canonicalReciterId) || raw.reciter,
          }
        : raw;

    const urlKey = normalizeMediaUrlKey(track.audio_320k_url || track.audio_64k_url);
    if (urlKey && seenUrls.has(urlKey)) continue;

    const metaKey = `${normalizeDedupTitle(track.title)}::${track.reciter_id}::${track.category_id}`;
    if (seenMeta.has(metaKey)) continue;

    if (urlKey) seenUrls.add(urlKey);
    seenMeta.add(metaKey);
    deduped.push(track);
  }

  return enforceUniqueCovers(deduped);
}

export function deduplicateBooksList(books: Book[]): Book[] {
  const seenPdf = new Set<string>();
  const seenTitle = new Set<string>();
  const deduped: Book[] = [];

  for (const b of books) {
    if (EXCLUDED_BOOK_IDS.has(b.id)) continue;
    if (/^Marfat Book [0-9a-f]{6,}/i.test(b.title || '')) continue;
    if (/\.aspx(\?|$)/i.test(b.pdf_url || '')) continue;
    const cleanTitle = normalizeDedupTitle(b.title);
    if (cleanTitle.length <= 2 || !b.pdf_url) continue;
    const pdfKey = normalizeMediaUrlKey(b.pdf_url);
    if (pdfKey && seenPdf.has(pdfKey)) continue;
    if (seenTitle.has(cleanTitle)) continue;

    if (pdfKey) seenPdf.add(pdfKey);
    seenTitle.add(cleanTitle);
    deduped.push(b);
  }

  return enforceUniqueCovers(deduped);
}

type LocalScholarBundle = {
  scholar: {
    id: string;
    name: string;
    slug: string;
    bio: string;
    avatar_url: string;
    track_count: number;
    monthly_listeners_display: string;
  };
  tracks: Array<{
    id: string;
    title: string;
    slug: string;
    media_url: string;
    duration_sec: number;
  }>;
};

type ArchiveBayanBundleData = {
  scholars: Array<{
    id: string;
    name: string;
    slug: string;
    altSlugs?: string[];
    bio: string;
    avatar_url: string | null;
    track_count: number;
    monthly_listeners_display: string;
  }>;
  tracks: Array<{
    id: string;
    title: string;
    slug: string;
    scholar_id: string;
    scholar_name: string;
    scholar_slug: string;
    media_url: string;
    duration_sec: number;
  }>;
};

const KHR_DATA = khadimRizviCatalogData as LocalScholarBundle;
const ARCHIVE_BAYANS_DATA = zainaxesArchiveBayansData as ArchiveBayanBundleData;

function buildLocalBayanBundles(categories: Category[]): {
  reciters: Reciter[];
  tracks: Track[];
  tracksByReciterId: Map<string, Track[]>;
  reciterBySlugOrId: Map<string, Reciter>;
  slugByTrackId: Map<string, string>;
} {
  const bayanCat =
    categories.find((c) => c.slug === 'bayans' || c.slug === 'bayan') || {
      id: 'bayan-category-local',
      name: 'Bayans',
      slug: 'bayans',
      gradient_colors: ['#0D6E4C', '#062E20'],
      sort_order: 2,
      is_active: true,
    };

  const recitersMap = new Map<string, Reciter>();
  const reciterBySlugOrId = new Map<string, Reciter>();
  const tracksByReciterId = new Map<string, Track[]>();
  const slugByTrackId = new Map<string, string>();
  const seenMediaUrls = new Set<string>();
  const allTracks: Track[] = [];

  const registerReciter = (r: Reciter, altSlugs: string[] = []) => {
    recitersMap.set(r.id, r);
    reciterBySlugOrId.set(r.id, r);
    reciterBySlugOrId.set(r.slug.toLowerCase(), r);
    for (const alt of altSlugs) {
      reciterBySlugOrId.set(alt.toLowerCase(), r);
    }
  };

  // 1. Allama Khadim Hussain Rizvi (rehmani.net + Archive.org bayans combined cleanly)
  const khrArchiveCount = (ARCHIVE_BAYANS_DATA.tracks || []).filter(
    (t) => t.scholar_id === KHR_DATA.scholar.id
  ).length;
  const khrTotalCount = (KHR_DATA.tracks || []).length + khrArchiveCount;
  const khrReciter: Reciter = {
    id: KHR_DATA.scholar.id,
    name: KHR_DATA.scholar.name,
    slug: KHR_DATA.scholar.slug,
    bio: KHR_DATA.scholar.bio,
    avatar_url: sanitizeAvatarUrl(
      KHR_DATA.scholar.avatar_url,
      KHR_DATA.scholar.id,
      KHR_DATA.scholar.slug
    ),
    banner_url: null,
    verified_badge: true,
    is_verified_sunni: true,
    monthly_listeners_display: `${khrTotalCount} Bayans · Verified Ahl-us-Sunnah`,
  };
  registerReciter(khrReciter);

  // 2. Register all active scholars from audiobayansbyzainaxes Archive.org collection
  for (const s of ARCHIVE_BAYANS_DATA.scholars || []) {
    if (s.track_count <= 0) continue;
    if (recitersMap.has(s.id)) continue;
    const rec: Reciter = {
      id: s.id,
      name: s.name,
      slug: s.slug,
      bio: s.bio,
      avatar_url: sanitizeAvatarUrl(s.avatar_url, s.id, s.slug),
      banner_url: null,
      verified_badge: true,
      is_verified_sunni: true,
      monthly_listeners_display:
        s.monthly_listeners_display || `${s.track_count} Bayans · Verified Ahl-us-Sunnah`,
    };
    registerReciter(rec, s.altSlugs || []);
  }

  const pushTrack = (t: Track, slug?: string) => {
    const key = (t.audio_320k_url || t.audio_64k_url || t.id).toLowerCase();
    if (seenMediaUrls.has(key)) return;
    seenMediaUrls.add(key);
    allTracks.push(t);
    if (slug) slugByTrackId.set(t.id, slug);
    const list = tracksByReciterId.get(t.reciter_id);
    if (list) list.push(t);
    else tracksByReciterId.set(t.reciter_id, [t]);
  };

  // Add Archive.org audiobayansbyzainaxes tracks first (176 verified bayans across 6 scholars)
  for (const item of ARCHIVE_BAYANS_DATA.tracks || []) {
    const reciter = recitersMap.get(item.scholar_id);
    if (!reciter) continue;
    pushTrack(
      {
        id: item.id,
        title: cleanTrackTitle(item.title, 'Bayan'),
        reciter_id: reciter.id,
        category_id: bayanCat.id,
        genre_tags: ['Bayan', 'Urdu', 'Ahl-us-Sunnah'],
        album_or_collection: `${reciter.name} Bayans`,
        cover_url: null,
        audio_64k_url: item.media_url,
        audio_320k_url: item.media_url,
        video_480p_url: null,
        video_720p_url: null,
        duration_sec: resolveVerifiedDurationSec(item.id, item.duration_sec),
        lyrics_or_translation: null,
        is_featured: false,
        is_verified_sunni: true,
        is_verified_partner: true,
        related_book_id: null,
        reciter,
        category: bayanCat,
      },
      item.slug
    );
  }

  // Add rehmani.net Allama Khadim Hussain Rizvi bayans
  for (const item of KHR_DATA.tracks || []) {
    pushTrack(
      {
        id: item.id,
        title: cleanTrackTitle(item.title, 'Bayan'),
        reciter_id: khrReciter.id,
        category_id: bayanCat.id,
        genre_tags: ['Bayan', 'Urdu', 'Pakistan', 'Ahl-us-Sunnah'],
        album_or_collection: 'Allama Khadim Hussain Rizvi Bayans',
        cover_url: null,
        audio_64k_url: item.media_url,
        audio_320k_url: item.media_url,
        video_480p_url: null,
        video_720p_url: null,
        duration_sec: resolveVerifiedDurationSec(item.id, item.duration_sec),
        lyrics_or_translation: null,
        is_featured: false,
        is_verified_sunni: true,
        is_verified_partner: true,
        related_book_id: null,
        reciter: khrReciter,
        category: bayanCat,
      },
      item.slug
    );
  }

  return {
    reciters: Array.from(recitersMap.values()),
    tracks: allTracks,
    tracksByReciterId,
    reciterBySlugOrId,
    slugByTrackId,
  };
}

export interface CatalogSnapshot {
  categories: Category[];
  reciters: Reciter[];
  tracks: Track[];
  authors: Author[];
  books: Book[];
  liveStreams: LiveStream[];
  homeSections: HomeSection[];
  moderationRules: ModerationRule[];
  appConfig: RemoteAppConfig | null;
  updatedAt: number;
}

function normalizeForFilter(val?: string | null): string {
  if (!val) return '';
  return val
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checkpoint C: Frontend Moderation Guardrail using ONLY remote rules from Supabase.
 */
export function passesModerationRules(
  track: Pick<Track, 'title' | 'album_or_collection' | 'genre_tags'> & {
    reciter?: { name?: string } | null;
  },
  rules: ModerationRule[]
): boolean {
  if (!rules || rules.length === 0) return true;
  const hay = normalizeForFilter(
    `${track.title} ${track.album_or_collection} ${track.reciter?.name || ''} ${(track.genre_tags || []).join(' ')}`
  );

  for (const rule of rules) {
    if (
      rule.rule_type === 'BLOCK_SPEAKER' ||
      rule.rule_type === 'BLOCK_KEYWORD' ||
      rule.rule_type === 'BLOCK_SOURCE_TAG'
    ) {
      const pat = normalizeForFilter(rule.pattern);
      if (pat && hay.includes(pat)) {
        return false;
      }
    }
  }
  return true;
}

function cleanLabel(val?: string | null, fallback = 'Lawaih Selection') {
  return cleanTrackTitle(val, fallback);
}


function inferCanonicalCategorySlug(title: string, currentSlug?: string | null): string | null {
  const t = (title || '').toLowerCase();
  const s = (currentSlug || '').toLowerCase();

  if (/\b(surah|surat|tilawat|qirat|recitation|juz\s*\d+|para\s*\d+|al-fatiha|al-baqarah|al-mulk|al-kahf|al-ikhlas|al-waqiah|ar-rahman|ash-shu|ya-?sin)\b/i.test(t)) {
    return 'quran';
  }
  if (/\b(tadabbur|tafsir|tafseer|dars[-\s]?e[-\s]?quran)\b/i.test(t)) {
    return 'tafsir-dars';
  }
  if (/\b(naat|kalam|kalaam|sabz\s*gumbad|ya\s*nabi|mustafa|madina|madinah|sarkar\s*ki|bul\s*hawas|owais\s*qadri|nasheed|hamd|salam|durood|qasida|manqabat)\b/i.test(t) &&
      !/\b(bayan|speech|khutbah|lecture|dars|sawal\s*o\s*jawab)\b/i.test(t)) {
    return 'naats';
  }
  if (/\b(bahar[-\s]?e[-\s]?shariat|dars[-\s]?e[-\s]?fiqah|fiqh|masail|fatawa|sawal\s*o\s*jawab)\b/i.test(t)) {
    return 'dars-e-fiqah';
  }
  if (/\b(dars[-\s]?e[-\s]?hadees|hadith|bukhari|muslim\s*sharif)\b/i.test(t)) {
    return 'dars-e-hadees';
  }
  if (/\b(dua|azkar|wazaif|manajaat|wazifa)\b/i.test(t) && !/\b(bayan|speech|lecture)\b/i.test(t)) {
    return 'azkar';
  }
  if (s) return s;
  return 'bayans';
}

function normalizeCollectionName(
  rawAlbum: string | null | undefined,
  title: string,
  categorySlug: string,
  reciterName?: string | null
): string {
  const existing = (rawAlbum || '').trim();
  const cleanReciter = (reciterName || '').trim();
  if (
    existing.length >= 4 &&
    existing.toLowerCase() !== title.toLowerCase() &&
    !/^(unknown|misc|default|single|audio|track|mp3|uploads?|lawaih essentials)$/i.test(existing)
  ) {
    return existing;
  }

  const slug = (categorySlug || '').toLowerCase();
  if (slug.includes('quran') || slug.includes('tilawat')) {
    return cleanReciter ? `Quran Tilawat — ${cleanReciter}` : 'Complete Quran Tilawat';
  }
  if (slug.includes('tafsir')) {
    if (/tadabbur/i.test(title)) return 'Tadabbur-e-Quran Series';
    return cleanReciter ? `Tafsir & Dars — ${cleanReciter}` : 'Tafsir & Quran Dars';
  }
  if (slug.includes('fiqah') || slug.includes('shariat')) {
    if (/bahar/i.test(title)) return 'Dars Bahar-e-Shariat';
    if (/sawal\s*o\s*jawab/i.test(title)) return cleanReciter ? `Sawal o Jawab — ${cleanReciter}` : 'Islamic Q&A Series';
    return cleanReciter ? `Fiqh & Masail — ${cleanReciter}` : 'Fiqh & Masail';
  }
  if (slug.includes('hadees') || slug.includes('hadith')) {
    return cleanReciter ? `Dars-e-Hadees — ${cleanReciter}` : 'Dars-e-Hadees';
  }
  if (slug.includes('naat') || slug.includes('nasheed') || slug.includes('hamd') || slug.includes('manqabat')) {
    return cleanReciter ? `Naat & Kalam — ${cleanReciter}` : 'Naat Sharif Collection';
  }
  if (slug.includes('azkar') || slug.includes('dua')) {
    return 'Dua & Daily Azkar';
  }
  if (/ramzan|ramadan/i.test(title)) {
    return cleanReciter ? `Ramzan Bayans — ${cleanReciter}` : 'Ramzan Bayans';
  }
  if (/urs|data\s*darbar|rabi\s*ul\s*awwal|milad/i.test(title)) {
    return cleanReciter ? `Urs & Mehfil Speeches — ${cleanReciter}` : 'Urs & Mehfil Speeches';
  }
  return cleanReciter ? `Selected Bayans — ${cleanReciter}` : 'Ahl-us-Sunnah Bayans';
}

export function sanitizeTrack(
  raw: any,
  recitersById: Map<string, Reciter>,
  categoriesById: Map<string, Category>
): Track {
  const reciterRaw =
    raw.reciter ||
    recitersById.get(raw.reciter_id) ||
    (raw.reciter_name
      ? {
          id: raw.reciter_id,
          name: raw.reciter_name,
          slug: raw.reciter_slug || '',
          avatar_url: sanitizeAvatarUrl(raw.reciter_avatar_url, raw.reciter_id, raw.reciter_slug),
          verified_badge: Boolean(raw.reciter_verified ?? true),
          monthly_listeners_display: raw.reciter_listeners || '150K monthly listeners',
        }
      : null);

  const reciter = reciterRaw
    ? {
        ...reciterRaw,
        avatar_url: sanitizeAvatarUrl(reciterRaw.avatar_url, reciterRaw.id, reciterRaw.slug),
      }
    : null;

  const baseCategory =
    raw.category ||
    categoriesById.get(raw.category_id) ||
    (raw.category_name
      ? {
          id: raw.category_id,
          name: raw.category_name,
          slug: raw.category_slug || '',
          gradient_colors: ['#0D6E4C', '#062E20'],
          sort_order: 0,
          is_active: true,
        }
      : null);

  const cleanedTitle = cleanTrackTitle(raw.title, 'Untitled Recitation');
  const inferredSlug = inferCanonicalCategorySlug(
    cleanedTitle,
    baseCategory?.slug || raw.category_slug
  );
  let matchedBySlug: Category | undefined;
  if (inferredSlug) {
    for (const cat of categoriesById.values()) {
      const cs = (cat.slug || '').toLowerCase();
      if (
        cs === inferredSlug ||
        (inferredSlug === 'quran' && cs.includes('quran')) ||
        (inferredSlug === 'naats' && (cs === 'naats' || cs === 'naat-sharif' || cs === 'naat')) ||
        (inferredSlug === 'bayans' && (cs === 'bayans' || cs === 'bayan-lectures' || cs === 'bayan'))
      ) {
        matchedBySlug = cat;
        break;
      }
    }
  }
  const category = matchedBySlug || baseCategory;

  const resolvedCover = resolveTrackCoverUrl(
    raw.cover_url,
    [
      raw.audio_64k_url,
      raw.audio_320k_url,
      raw.video_480p_url,
      raw.video_720p_url,
    ],
    reciter?.avatar_url
  );

  return {
    id: raw.id,
    title: cleanedTitle,
    reciter_id: raw.reciter_id,
    category_id: category?.id || raw.category_id,
    genre_tags: Array.isArray(raw.genre_tags) ? raw.genre_tags : [],
    album_or_collection: normalizeCollectionName(
      cleanTrackTitle(raw.album_or_collection, ''),
      cleanedTitle,
      category?.slug || inferredSlug || 'bayans',
      reciter?.name
    ),
    cover_url: resolvedCover,
    audio_64k_url: raw.audio_64k_url || null,
    audio_320k_url: raw.audio_320k_url || raw.audio_64k_url || null,
    video_480p_url: raw.video_480p_url || null,
    video_720p_url: raw.video_720p_url || null,
    duration_sec: resolveVerifiedDurationSec(raw.id, raw.duration_sec, cleanTrackTitle(raw.title), category?.slug || raw.category_slug),
    lyrics_or_translation: raw.lyrics_or_translation || null,
    is_featured: Boolean(raw.is_featured),
    is_verified_sunni: Boolean(raw.is_verified_sunni ?? true),
    is_verified_partner: Boolean(raw.is_verified_partner ?? false),
    related_book_id: raw.related_book_id || null,
    created_at: raw.created_at,
    reciter,
    category,
  };
}

export function sanitizeBook(raw: any, authorsById: Map<string, Author>): Book {
  const fix = raw?.id ? BOOK_FIX_BY_ID[raw.id] : undefined;
  const effectivePdfUrl = fix?.pdfUrl || raw.pdf_url;
  const effectiveTitle = cleanBookTitle(fix?.title || raw.title, 'Sunni Manuscript');
  let effectiveLanguage = (fix?.language || raw.language || 'Urdu').trim();
  // Correct Urdu books mistakenly tagged Arabic (e.g. Kanz Ul Iman, Tibyan ul Quran, Urdu script chars)
  if (
    effectiveLanguage.toLowerCase() === 'arabic' &&
    (/kanz\s*ul\s*iman|کنز\s*الایمان|تبیان\s*القرآن|جلدیں|مکمل|بہار\s*شریعت|فتاوی\s*رضویہ/i.test(effectiveTitle) ||
      /[پٹڈڑژگںھہے]/.test(effectiveTitle))
  ) {
    effectiveLanguage = 'Urdu';
  }

  const authorRaw =
    raw.author ||
    authorsById.get(raw.author_id) ||
    (raw.author_name || fix?.authorName
      ? {
          id: raw.author_id,
          name: fix?.authorName || raw.author_name,
          slug: raw.author_slug || '',
          era: (raw.author_era === 'Modern' ? 'Modern' : 'Classical') as 'Classical' | 'Modern',
          avatar_url: sanitizeAvatarUrl(raw.author_avatar_url, raw.author_id, raw.author_slug),
          is_verified_sunni: true,
        }
      : null);

  const author = authorRaw
    ? {
        ...authorRaw,
        name: fix?.authorName || authorRaw.name,
        avatar_url: sanitizeAvatarUrl(authorRaw.avatar_url, authorRaw.id, authorRaw.slug),
      }
    : null;

  const resolvedCover = resolveBookCoverUrl(
    fix?.coverUrl || raw.cover_url,
    effectivePdfUrl,
    raw.epub_or_text_url,
    author?.avatar_url,
    raw.id
  );

  return {
    id: raw.id,
    title: effectiveTitle,
    author_id: raw.author_id,
    language: effectiveLanguage,
    category: raw.category || 'Aqidah & Kalam',
    cover_url: resolvedCover,
    pdf_url: effectivePdfUrl,
    epub_or_text_url: raw.epub_or_text_url || null,
    page_count: Number(raw.page_count) > 0 && Number(raw.page_count) !== 100 && Number(raw.page_count) !== 120 ? Number(raw.page_count) : 0,
    file_size_mb: Number(raw.file_size_mb) || 4.0,
    description: cleanLabel(raw.description || fix?.publisher, ''),
    is_featured: Boolean(raw.is_featured),
    is_verified_sunni: Boolean(raw.is_verified_sunni ?? true),
    is_verified_partner: Boolean(raw.is_verified_partner ?? false),
    related_track_id: raw.related_track_id || null,
    author,
  };
}

export async function getCachedCatalog(): Promise<CatalogSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CatalogSnapshot;
  } catch {
    return null;
  }
}

export async function fetchRemoteCatalog(): Promise<CatalogSnapshot> {
  const [
    catRes,
    recRes,
    trackRes,
    secRes,
    rulesRes,
    cfgRes,
    authorsRes,
    booksRes,
    liveRes,
  ] = await Promise.all([
    supabase
      .from('categories')
      .select('id, name, slug, gradient_colors, cover_icon_url, sort_order, is_active')
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    supabase
      .from('public_verified_reciters')
      .select('id, name, slug, bio, avatar_url, banner_url, verified_badge, is_verified_sunni, monthly_listeners_display')
      .order('name', { ascending: true })
      .limit(200),
    supabase
      .from('public_verified_tracks')
      .select('*')
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200),
    supabase
      .from('home_sections')
      .select('id, title, subtitle, section_type, filter_query, sort_order, is_active')
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    supabase
      .from('moderation_rules')
      .select('id, rule_type, pattern, notes')
      .eq('is_active', true),
    supabase
      .from('remote_app_config')
      .select('id, announcement_banner, seasonal_theme, featured_collection_id, contact_email, r2_manifest_url, store_update_url')
      .eq('id', 'default')
      .maybeSingle(),
    supabase
      .from('public_verified_authors')
      .select('id, name, slug, era, bio, avatar_url, is_verified_sunni')
      .order('name', { ascending: true })
      .limit(100),
    supabase
      .from('public_verified_books')
      .select('*')
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(120),
    supabase
      .from('public_verified_live_streams')
      .select('*')
      .order('sort_order', { ascending: true }),
  ]);

  if (catRes.error) throw catRes.error;
  if (recRes.error) throw recRes.error;
  if (trackRes.error) throw trackRes.error;
  if (secRes.error) throw secRes.error;

  const seenCatKeys = new Set<string>();
  const categories: Category[] = [];
  for (const c of (catRes.data || []) as any[]) {
    const key = normalizeCategoryDedupKey(c.slug, c.name);
    if (key && seenCatKeys.has(key)) continue;
    if (key) seenCatKeys.add(key);
    categories.push({
      ...c,
      cover_icon_url: getCategoryThumbnail(c.slug, c.name),
      gradient_colors: Array.isArray(c.gradient_colors)
        ? c.gradient_colors
        : ['#1DB954', '#121212'],
    });
  }

  const moderationRules: ModerationRule[] = rulesRes.data || [];
  const rawReciters: Reciter[] = (recRes.data || []).map((r: any) => ({
    ...r,
    avatar_url: sanitizeAvatarUrl(r.avatar_url, r.id, r.slug),
    banner_url: sanitizeAvatarUrl(r.banner_url),
  }));

  const localBundle = buildLocalBayanBundles(categories);
  const localById = new Map(localBundle.reciters.map((r) => [r.id, r]));
  const mergedReciterIds = new Set<string>();

  const updatedRemoteReciters: Reciter[] = rawReciters.map((r) => {
    const localMatch =
      localById.get(r.id) || localBundle.reciterBySlugOrId.get(r.slug.toLowerCase());
    if (!localMatch) return r;
    mergedReciterIds.add(localMatch.id);
    return {
      ...r,
      name: localMatch.name,
      avatar_url: r.avatar_url || localMatch.avatar_url,
      bio: r.bio || localMatch.bio,
      monthly_listeners_display: localMatch.monthly_listeners_display,
    };
  });

  const newLocalReciters = localBundle.reciters.filter((r) => !mergedReciterIds.has(r.id));
  const { reciters, redirectMap } = deduplicateRecitersList([
    ...newLocalReciters,
    ...updatedRemoteReciters,
  ]);

  const authors: Author[] = (authorsRes.data || []).map((a: any) => ({
    ...a,
    avatar_url: sanitizeAvatarUrl(a.avatar_url, a.id, a.slug),
  }));

  const categoriesById = new Map(categories.map((c) => [c.id, c]));
  const recitersById = new Map(reciters.map((r) => [r.id, r]));
  const authorsById = new Map(authors.map((a) => [a.id, a]));

  const remoteTracks: Track[] = (trackRes.data || [])
    .map((t: any) => sanitizeTrack(t, recitersById, categoriesById))
    .filter((t) => passesModerationRules(t, moderationRules) && !isGarbageTrack(t));

  const tracks: Track[] = deduplicateTracksList(
    [...remoteTracks, ...localBundle.tracks],
    recitersById,
    redirectMap
  );

  const books: Book[] = deduplicateBooksList(
    (booksRes.data || []).map((b: any) => sanitizeBook(b, authorsById))
  );

  const liveStreams: LiveStream[] = (liveRes.data || []).map((s: any) => {
    const clean = sanitizeAvatarUrl(s.cover_url);
    const lower = `${s.title || ''} ${s.subtitle || ''}`.toLowerCase();
    const fallbackHint = lower.includes('madinah') || lower.includes('nabawi')
      ? 'naats'
      : lower.includes('quran')
      ? 'quran'
      : 'radios';
    return {
      ...s,
      cover_url: clean || getCategoryThumbnail(fallbackHint, s.title),
    };
  });
  const homeSections: HomeSection[] = secRes.data || [];
  const appConfig: RemoteAppConfig | null = cfgRes.data || null;

  const snapshot: CatalogSnapshot = {
    categories,
    reciters,
    tracks,
    authors,
    books,
    liveStreams,
    homeSections,
    moderationRules,
    appConfig,
    updatedAt: Date.now(),
  };

  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }

  return snapshot;
}

export async function loadCatalogSWR(
  onData: (snapshot: CatalogSnapshot, isFromCache: boolean) => void
): Promise<void> {
  const cached = await getCachedCatalog();
  if (cached && cached.tracks.length > 0) {
    onData(cached, true);
  }
  try {
    const fresh = await fetchRemoteCatalog();
    onData(fresh, false);
  } catch (err) {
    if (!cached) {
      throw err;
    }
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sanitizePostgrestPattern(val: string): string {
  return val.replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function searchTracksPaginated(params: {
  query?: string;
  categorySlug?: string | null;
  reciterId?: string | null;
  limit?: number;
  offset?: number;
  snapshot?: CatalogSnapshot | null;
}): Promise<{ tracks: Track[]; hasMore: boolean }> {
  const limit = Math.max(1, Math.min(params.limit ?? 30, 100));
  const offset = Math.max(0, params.offset ?? 0);
  const rules = params.snapshot?.moderationRules || [];
  const categoriesById = new Map(
    (params.snapshot?.categories || []).map((c) => [c.id, c])
  );
  const recitersById = new Map(
    (params.snapshot?.reciters || []).map((r) => [r.id, r])
  );
  const cleanQuery = (params.query || '').trim();
  const localBundle = buildLocalBayanBundles(params.snapshot?.categories || []);

  // Direct fast-path for dedicated synced bayan scholar pages (e.g. KHR, Saqib Raza, Ajmal Raza, Imran Attari, Suleman Misbahi, Ilyas Qadri)
  if (params.reciterId && localBundle.tracksByReciterId.has(params.reciterId)) {
    const scholarTracks = localBundle.tracksByReciterId.get(params.reciterId) || [];
    const qLower = cleanQuery.toLowerCase();
    const filtered = qLower
      ? scholarTracks.filter((t) => t.title.toLowerCase().includes(qLower))
      : scholarTracks;
    const slice = filtered.slice(offset, offset + limit);
    return {
      tracks: slice,
      hasMore: offset + limit < filtered.length,
    };
  }

  const getLocalBayanMatches = (): Track[] => {
    if (params.reciterId && !localBundle.tracksByReciterId.has(params.reciterId)) return [];
    const catSlug = (params.categorySlug || '').toLowerCase();
    if (catSlug && catSlug !== 'all' && catSlug !== 'bayans' && catSlug !== 'bayan') {
      return [];
    }
    if (!cleanQuery) {
      return catSlug === 'bayans' || catSlug === 'bayan' ? localBundle.tracks.slice(0, 36) : [];
    }
    const qLower = cleanQuery.toLowerCase();
    return localBundle.tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(qLower) ||
        (t.reciter?.name || '').toLowerCase().includes(qLower) ||
        (t.reciter?.slug || '').toLowerCase().includes(qLower)
    );
  };

  const mergeKhrIfOffsetZero = (base: Track[]): Track[] => {
    if (offset > 0) return base;
    const extra = getLocalBayanMatches();
    if (extra.length === 0) return base;
    const seen = new Set(base.map((t) => (t.audio_320k_url || t.id).toLowerCase()));
    const fresh = extra.filter((t) => !seen.has((t.audio_320k_url || t.id).toLowerCase()));
    return [...fresh.slice(0, 36), ...base];
  };

  // Tier 1: Fast PostgreSQL RPC
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('search_tracks_paginated', {
        p_query: cleanQuery,
        p_category_slug:
          params.categorySlug && params.categorySlug !== 'all'
            ? params.categorySlug
            : null,
        p_reciter_id: params.reciterId || null,
        p_limit: limit,
        p_offset: offset,
      }),
      4500
    );
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    const tracks = deduplicateTracksList(
      mergeKhrIfOffsetZero(
        rows
          .map((r: any) => sanitizeTrack(r, recitersById, categoriesById))
          .filter((t) => passesModerationRules(t, rules))
      ),
      recitersById
    );
    return {
      tracks,
      hasMore: rows.length >= limit,
    };
  } catch {
    // Tier 2: Direct indexed PostgREST query across all 33,246+ tracks
    try {
      let qb = supabase
        .from('public_verified_tracks')
        .select('*')
        .order('is_featured', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (params.categorySlug && params.categorySlug !== 'all') {
        qb = qb.eq('category_slug', params.categorySlug);
      }
      if (params.reciterId && UUID_REGEX.test(params.reciterId)) {
        qb = qb.eq('reciter_id', params.reciterId);
      }
      if (cleanQuery) {
        const safe = sanitizePostgrestPattern(cleanQuery);
        if (safe) {
          qb = qb.or(
            `title.ilike.%${safe}%,reciter_name.ilike.%${safe}%,album_or_collection.ilike.%${safe}%`
          );
        }
      }

      const { data, error } = await withTimeout(qb, 4500);
      if (!error && Array.isArray(data)) {
        const tracks = deduplicateTracksList(
          mergeKhrIfOffsetZero(
            data
              .map((r: any) => sanitizeTrack(r, recitersById, categoriesById))
              .filter((t) => passesModerationRules(t, rules))
          ),
          recitersById
        );
        return { tracks, hasMore: data.length >= limit };
      }
    } catch {
      // fall through to local snapshot
    }

    // Tier 3: Offline / cached snapshot fallback
    if (!params.snapshot) return { tracks: [], hasMore: false };
    const local = searchCatalogLocal(
      params.snapshot,
      cleanQuery,
      params.categorySlug || null,
      params.reciterId || null
    ).tracks;
    const slice = local.slice(offset, offset + limit);
    return {
      tracks: slice,
      hasMore: offset + limit < local.length,
    };
  }
}

export async function searchBooksPaginated(params: {
  query?: string;
  subject?: string | null;
  language?: string | null;
  limit?: number;
  offset?: number;
  snapshot?: CatalogSnapshot | null;
}): Promise<{ books: Book[]; hasMore: boolean }> {
  const limit = Math.max(1, Math.min(params.limit ?? 40, 100));
  const offset = Math.max(0, params.offset ?? 0);
  const authorsById = new Map(
    (params.snapshot?.authors || []).map((a) => [a.id, a])
  );
  const cleanQuery = (params.query || '').trim();
  const cleanSubject =
    params.subject && params.subject !== 'All' ? params.subject.trim() : null;
  const cleanLang =
    params.language && params.language !== 'All' ? params.language.trim() : null;

  try {
    const { data, error } = await withTimeout(
      supabase.rpc('search_books_paginated', {
        p_query: cleanQuery,
        p_subject: cleanSubject,
        p_language: cleanLang,
        p_limit: limit,
        p_offset: offset,
      }),
      4500
    );
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    return {
      books: deduplicateBooksList(rows.map((b: any) => sanitizeBook(b, authorsById))),
      hasMore: rows.length >= limit,
    };
  } catch {
    try {
      let qb = supabase
        .from('public_verified_books')
        .select('*')
        .order('is_featured', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (cleanLang) {
        qb = qb.ilike('language', cleanLang);
      }
      if (cleanSubject) {
        const safeSub = sanitizePostgrestPattern(cleanSubject);
        if (safeSub) {
          qb = qb.or(`category.ilike.%${safeSub}%,title.ilike.%${safeSub}%`);
        }
      }
      if (cleanQuery) {
        const safeQ = sanitizePostgrestPattern(cleanQuery);
        if (safeQ) {
          qb = qb.or(
            `title.ilike.%${safeQ}%,author_name.ilike.%${safeQ}%,category.ilike.%${safeQ}%`
          );
        }
      }

      const { data, error } = await withTimeout(qb, 4500);
      if (!error && Array.isArray(data)) {
        return {
          books: deduplicateBooksList(data.map((b: any) => sanitizeBook(b, authorsById))),
          hasMore: data.length >= limit,
        };
      }
    } catch {
      // fall back to snapshot
    }

    const all = params.snapshot?.books || [];
    const q = cleanQuery.toLowerCase();
    const filtered = all.filter((b) => {
      if (
        cleanSubject &&
        !`${b.category} ${b.title} ${b.description || ''}`
          .toLowerCase()
          .includes(cleanSubject.toLowerCase())
      ) {
        return false;
      }
      if (cleanLang && b.language.toLowerCase() !== cleanLang.toLowerCase()) {
        return false;
      }
      if (
        q &&
        !(
          b.title.toLowerCase().includes(q) ||
          (b.author?.name || '').toLowerCase().includes(q) ||
          b.category.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
    const slice = filtered.slice(offset, offset + limit);
    return { books: slice, hasMore: offset + limit < filtered.length };
  }
}

export async function fetchReciterBySlug(
  slugOrId: string,
  snapshot?: CatalogSnapshot | null
): Promise<Reciter | null> {
  const clean = slugOrId.trim();
  if (!clean) return null;

  const localBundle = buildLocalBayanBundles(snapshot?.categories || []);
  const localReciter =
    localBundle.reciterBySlugOrId.get(clean) ||
    localBundle.reciterBySlugOrId.get(clean.toLowerCase());
  if (localReciter) {
    return localReciter;
  }

  try {
    let qb = supabase
      .from('public_verified_reciters')
      .select('id, name, slug, bio, avatar_url, banner_url, verified_badge, is_verified_sunni, monthly_listeners_display')
      .limit(1);

    qb = UUID_REGEX.test(clean) ? qb.eq('id', clean) : qb.eq('slug', clean);

    const { data, error } = await qb.maybeSingle();
    if (!error && data) {
      return {
        ...data,
        avatar_url: sanitizeAvatarUrl(data.avatar_url, data.id, data.slug),
        banner_url: sanitizeAvatarUrl(data.banner_url),
      } as Reciter;
    }
  } catch {
    // fallback to snapshot
  }

  return (
    snapshot?.reciters.find(
      (r) => r.slug.toLowerCase() === clean.toLowerCase() || r.id === clean
    ) || null
  );
}

export async function fetchTrackByIdOrSlug(
  idOrSlug: string,
  snapshot?: CatalogSnapshot | null
): Promise<Track | null> {
  const clean = idOrSlug.trim();
  if (!clean) return null;

  const localBundle = buildLocalBayanBundles(snapshot?.categories || []);
  const localMatch = localBundle.tracks.find(
    (t) => t.id === clean || localBundle.slugByTrackId.get(t.id) === clean
  );
  if (localMatch) return localMatch;

  const categoriesById = new Map((snapshot?.categories || []).map((c) => [c.id, c]));
  const recitersById = new Map((snapshot?.reciters || []).map((r) => [r.id, r]));

  if (UUID_REGEX.test(clean)) {
    try {
      const { data, error } = await supabase
        .from('public_verified_tracks')
        .select('*')
        .eq('id', clean)
        .maybeSingle();
      if (!error && data) {
        return sanitizeTrack(data, recitersById, categoriesById);
      }
    } catch {
      // fallback
    }
  }

  return snapshot?.tracks.find((t) => t.id === clean) || null;
}

export async function fetchBookByIdOrSlug(
  idOrSlug: string,
  snapshot?: CatalogSnapshot | null
): Promise<Book | null> {
  const clean = idOrSlug.trim();
  if (!clean) return null;

  const authorsById = new Map((snapshot?.authors || []).map((a) => [a.id, a]));

  if (UUID_REGEX.test(clean)) {
    try {
      const { data, error } = await supabase
        .from('public_verified_books')
        .select('*')
        .eq('id', clean)
        .maybeSingle();
      if (!error && data) {
        return sanitizeBook(data, authorsById);
      }
    } catch {
      // fallback
    }
  }

  return snapshot?.books.find((b) => b.id === clean) || null;
}

export function resolveHomeSections(
  snapshot: CatalogSnapshot,
  selectedCategorySlug?: string | null
): ResolvedHomeSection[] {
  const catSlugById = new Map(snapshot.categories.map((c) => [c.id, c.slug]));

  return snapshot.homeSections
    .map((sec) => {
      const q = sec.filter_query || {};
      let filtered = snapshot.tracks.filter((t) =>
        passesModerationRules(t, snapshot.moderationRules || [])
      );

      if (selectedCategorySlug && selectedCategorySlug !== 'all') {
        filtered = filtered.filter(
          (t) => catSlugById.get(t.category_id) === selectedCategorySlug
        );
      }

      if (q.featured) {
        const feat = filtered.filter((t) => t.is_featured);
        if (feat.length > 0) filtered = feat;
      }

      if (q.category_slug) {
        filtered = filtered.filter(
          (t) => catSlugById.get(t.category_id) === q.category_slug
        );
      } else if (Array.isArray(q.category_slugs) && q.category_slugs.length > 0) {
        const allowed = new Set(q.category_slugs);
        filtered = filtered.filter((t) =>
          allowed.has(catSlugById.get(t.category_id) || '')
        );
      }

      const limit = typeof q.limit === 'number' ? q.limit : 12;
      return {
        ...sec,
        tracks: filtered.slice(0, limit),
      };
    })
    .filter((sec) => sec.tracks.length > 0);
}

export function searchCatalogLocal(
  snapshot: CatalogSnapshot,
  query: string,
  categorySlug?: string | null,
  reciterId?: string | null
): { tracks: Track[]; reciters: Reciter[] } {
  const q = query.trim().toLowerCase();
  const catSlugById = new Map(snapshot.categories.map((c) => [c.id, c.slug]));

  let tracks = snapshot.tracks.filter((t) =>
    passesModerationRules(t, snapshot.moderationRules || [])
  );
  if (categorySlug && categorySlug !== 'all') {
    tracks = tracks.filter((t) => catSlugById.get(t.category_id) === categorySlug);
  }
  if (reciterId) {
    tracks = tracks.filter((t) => t.reciter_id === reciterId);
  }

  if (!q) {
    return {
      tracks,
      reciters: snapshot.reciters.slice(0, 24),
    };
  }

  const matchedTracks = tracks.filter((t) => {
    const reciterName = t.reciter?.name?.toLowerCase() || '';
    const catName = t.category?.name?.toLowerCase() || '';
    return (
      t.title.toLowerCase().includes(q) ||
      t.album_or_collection.toLowerCase().includes(q) ||
      reciterName.includes(q) ||
      catName.includes(q) ||
      t.genre_tags.some((tag) => tag.toLowerCase().includes(q))
    );
  });

  const matchedReciters = snapshot.reciters.filter((r) =>
    r.name.toLowerCase().includes(q)
  );

  return { tracks: matchedTracks, reciters: matchedReciters };
}

export async function submitContentReport(payload: {
  trackId?: string | null;
  trackTitle?: string | null;
  itemUrl?: string | null;
  reason: string;
  details?: string;
  reporterEmail?: string;
}): Promise<void> {
  const safeTrackId =
    payload.trackId && UUID_REGEX.test(payload.trackId) ? payload.trackId : null;
  const safeReason = (payload.reason || 'Content report').trim().slice(0, 160);
  const safeTitle = payload.trackTitle ? payload.trackTitle.trim().slice(0, 300) : null;
  const safeDetails = payload.details ? payload.details.trim().slice(0, 2000) : null;
  const safeEmail = payload.reporterEmail
    ? payload.reporterEmail.trim().slice(0, 160)
    : null;

  // Primary delivery via FormSubmit to report@zainaxes.com
  await sendReportViaFormSubmit({
    trackId: payload.trackId || null,
    trackTitle: safeTitle,
    itemUrl: payload.itemUrl || null,
    reason: safeReason,
    details: safeDetails || undefined,
    reporterEmail: safeEmail || undefined,
  });

  // Best-effort secondary record in Supabase (non-blocking if unavailable)
  try {
    await supabase.from('content_reports').insert({
      track_id: safeTrackId,
      track_title: safeTitle,
      reason: safeReason,
      details: safeDetails,
      reporter_email: safeEmail,
    });
  } catch {
    // Email already delivered via FormSubmit
  }
}

