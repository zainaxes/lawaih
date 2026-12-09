import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabaseClient';
import { sendReportViaFormSubmit } from './formSubmitService';
import {
  cleanTrackTitle,
  enforceUniqueCovers,
  ensureBookCoversLoaded,
  resolveBookCoverUrl,
  resolveTrackCoverUrl,
  sanitizeAvatarUrl,
} from './artworkResolver';
import { resolveVerifiedDurationSec } from '../utils/formatDuration';
import {
  expandIslamicQueryVariants,
  normalizeIslamicText,
  scoreIslamicMatch,
} from '../utils/islamicTextNormalize';
import {
  enforceTrackCategoryGuardrail,
  enforceUniqueScholarAvatars,
  isExcludedScholar,
  isQuarantinedTrackTitle,
  normalizeAuthorName,
  normalizeBookTitle,
  resolveScholarRole,
} from '../utils/catalogHygiene';
import { getCategoryThumbnail, isGarbageTrack } from '../data/categoryThumbnails';
import {
  isCanonicalCategorySlug,
  normalizeRouteCategorySlug,
} from '../constants/canonicalCategories';
import dedupRulesData from '../data/dedupRules.json';
import {
  Article,
  ArticleCategory,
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
import { LAWAIH_TOKENS } from '../theme/tokens';

const CACHE_KEY = 'lawaih_remote_catalog_v16';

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
  const s = (slug || '').toLowerCase().trim();
  const n = (name || '').toLowerCase().trim();
  if (
    s === 'radios' ||
    s === 'radio' ||
    s === 'live' ||
    s === 'live-radios' ||
    s === '24-7-live-radios' ||
    /\b(live\s*radios?|24\/?7\s*live\s*radios?)\b/i.test(n)
  ) {
    return 'radios';
  }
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

let EXCLUDED_BOOK_IDS = new Set<string>();
let BOOK_FIX_BY_ID: Record<string, BookMetadataFixEntry> = {};
let bookDatasetsLoadPromise: Promise<void> | null = null;

export function ensureBookDatasetsLoaded(): Promise<void> {
  if (bookDatasetsLoadPromise) return bookDatasetsLoadPromise;
  const fixesUrl =
    Platform.OS === 'web'
      ? '/data/bookMetadataFixes.json'
      : 'https://lawaih.zainaxes.com/data/bookMetadataFixes.json';
  const loadFixes = fetch(fixesUrl)
    .then((res) => (res.ok ? res.json() : null))
    .then(
      (
        data: {
          excludedBookIds?: string[];
          byId?: Record<string, BookMetadataFixEntry>;
        } | null
      ) => {
        if (!data) return;
        if (Array.isArray(data.excludedBookIds)) {
          EXCLUDED_BOOK_IDS = new Set<string>(data.excludedBookIds);
        }
        if (data.byId && typeof data.byId === 'object') {
          BOOK_FIX_BY_ID = data.byId;
        }
      }
    )
    .catch(() => {
      // Non-fatal fallback
    });
  bookDatasetsLoadPromise = Promise.all([ensureBookCoversLoaded(), loadFixes]).then(() => undefined);
  return bookDatasetsLoadPromise;
}

function cleanBookTitle(val?: string | null, fallback = 'Sunni Manuscript'): string {
  return normalizeBookTitle(val, fallback);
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
    .replace(/\b(abdul\s*rahman|abdur\s*rahman|abdel\s*rahman|abdulrahman|abdurrahman)\b/g, 'abdurrahman')
    .replace(/\b(abdul|abdel)\b/g, 'abdul')
    .replace(/\b(alsudaes|assudais|sudaes|sudays|sudais)\b/g, 'sudais')
    .replace(/\b(johany|juhany|juhani)\b/g, 'juhani')
    .replace(/\b(abdullah)\s+awad\s+(juhani)\b/g, '$1 $2')
    .replace(/\b(mishari|mishary|meshary)\b/g, 'mishary')
    .replace(/\b(alafasi|alafasy|afasi|afasy)\b/g, 'alafasy')
    .replace(/\b(minshavi|minshawi)\b/g, 'minshawi')
    .replace(/\b(shuraym|shuraim)\b/g, 'shuraim')
    .replace(/\b(alhuthaifi|huthaifi|hudaifi|huthaify)\b/g, 'huthaify')
    .replace(/\b(khaled|khalid)\b/g, 'khalid')
    .replace(/\b(hassan|hasan|hasn)\b/g, 'hasan')
    .replace(/\b(al|el|ul|as|ash|ar|ad|an|at|az)\b/g, ' ')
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

function normalizeFuzzyTrackTitle(title: string): string {
  return normalizeDedupTitle(title)
    .replace(/^(?:naat|kalam|nasheed|hamd|manqabat|tilawat|bayan|speech)\s+/i, '')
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

  for (const raw of reciters) {
    if (DROP_RECITER_IDS.has(raw.id)) continue;
    if (isExcludedScholar(raw.name, raw.slug)) continue;
    if (byId.has(raw.id)) continue;

    const r: Reciter = {
      ...raw,
      role: resolveScholarRole(raw),
    };

    const norm = normalizeScholarKey(r.name);
    if (norm.length >= 4 && byNorm.has(norm)) {
      const existing = byNorm.get(norm)!;
      // Prefer whichever has a verified portrait photo (or more canonical name when tied)
      const preferNew =
        (!existing.avatar_url && Boolean(r.avatar_url)) ||
        (Boolean(existing.avatar_url) === Boolean(r.avatar_url) &&
          r.name.length > existing.name.length);
      if (preferNew) {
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

  return { reciters: enforceUniqueScholarAvatars(out), redirectMap };
}

function deduplicateTracksList(
  tracks: Track[],
  recitersById: Map<string, Reciter>,
  redirectMap: Record<string, string> = RECITER_ID_REDIRECT
): Track[] {
  const seenUrls = new Set<string>();
  const seenMeta = new Set<string>();
  const seenFuzzyByReciter = new Map<string, number[]>();
  const deduped: Track[] = [];

  for (const raw of tracks) {
    if (isGarbageTrack(raw)) continue;
    if (isQuarantinedTrackTitle(raw.title)) continue;
    const canonicalReciterId = redirectMap[raw.reciter_id] || raw.reciter_id;
    const resolvedReciter = recitersById.get(canonicalReciterId) || raw.reciter || null;
    if (resolvedReciter && isExcludedScholar(resolvedReciter.name, resolvedReciter.slug)) {
      continue;
    }

    const track: Track =
      canonicalReciterId !== raw.reciter_id
        ? {
            ...raw,
            reciter_id: canonicalReciterId,
            reciter: resolvedReciter,
          }
        : raw;

    const urlKey = normalizeMediaUrlKey(track.audio_320k_url || track.audio_64k_url);
    if (urlKey && seenUrls.has(urlKey)) continue;

    const exactNormTitle = normalizeDedupTitle(track.title);
    const metaKey = `${exactNormTitle}::${track.reciter_id}::${track.category_id}`;
    if (seenMeta.has(metaKey)) continue;

    // Normalized-title (stripping leading "Naat "/"Kalam ") + reciter + duration (±3s) dedup
    const fuzzyTitle = normalizeFuzzyTrackTitle(track.title);
    if (fuzzyTitle.length >= 4) {
      const fuzzyKey = `${fuzzyTitle}::${track.reciter_id}`;
      const existingDurations = seenFuzzyByReciter.get(fuzzyKey);
      const dur = Number(track.duration_sec) || 0;
      if (
        existingDurations &&
        existingDurations.some(
          (prevDur) =>
            (prevDur > 0 && dur > 0 && Math.abs(prevDur - dur) <= 3) ||
            (prevDur === 0 && dur === 0)
        )
      ) {
        continue;
      }
      if (existingDurations) {
        existingDurations.push(dur);
      } else {
        seenFuzzyByReciter.set(fuzzyKey, [dur]);
      }
    }

    if (urlKey) seenUrls.add(urlKey);
    seenMeta.add(metaKey);
    deduped.push(track);
  }

  return enforceUniqueCovers(deduped);
}

function normalizeBookDedupKey(title: string): string {
  return normalizeDedupTitle(title)
    .replace(/\b(?:v|vol|volume|jild)\.?\s*(\d{1,3})\b/gi, 'vol $1')
    .replace(/\b(?:text|pdf|scan|scanned|complete|full|ebook|book|copy|edition|ed|revised)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function deduplicateBooksList(books: Book[]): Book[] {
  const seenPdf = new Set<string>();
  const byTitleIdx = new Map<string, number>();
  const deduped: Book[] = [];

  for (const b of books) {
    if (EXCLUDED_BOOK_IDS.has(b.id)) continue;
    if (/^Marfat Book [0-9a-f]{6,}/i.test(b.title || '')) continue;
    if (/\.aspx(\?|$)/i.test(b.pdf_url || '')) continue;
    const cleanTitle = normalizeBookDedupKey(b.title);
    if (cleanTitle.length <= 2 || !b.pdf_url) continue;
    const pdfKey = normalizeMediaUrlKey(b.pdf_url);
    if (pdfKey && seenPdf.has(pdfKey)) continue;

    if (byTitleIdx.has(cleanTitle)) {
      // Prefer the cleaner title (e.g. without raw "text" suffix, or with higher cover/page quality)
      const existingIdx = byTitleIdx.get(cleanTitle)!;
      const existing = deduped[existingIdx];
      const existingHasText = /\btext\b/i.test(existing.title);
      const nextHasText = /\btext\b/i.test(b.title);
      const preferNext =
        (existingHasText && !nextHasText) ||
        (!existing.cover_url && Boolean(b.cover_url) && existingHasText === nextHasText);
      if (preferNext) {
        deduped[existingIdx] = b;
        if (pdfKey) seenPdf.add(pdfKey);
      }
      continue;
    }

    if (pdfKey) seenPdf.add(pdfKey);
    byTitleIdx.set(cleanTitle, deduped.length);
    deduped.push(b);
  }

  return enforceUniqueCovers(deduped);
}

// All audio tracks and scholars are sourced strictly from Supabase (zero hardcoded audio arrays).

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
    category_slug?: string | null;
    surah_number?: number | null;
    clip_source?: string | null;
    category?: { slug?: string | null } | null;
    reciter?: { name?: string } | null;
  },
  rules: ModerationRule[]
): boolean {
  if (track.clip_source === 'native_clip') return false;
  if (!rules || rules.length === 0) return true;
  const isQuran =
    (track.category_slug || track.category?.slug || '').toLowerCase() === 'quran' ||
    (typeof track.surah_number === 'number' && track.surah_number >= 1 && track.surah_number <= 114);
  const reciterName = normalizeForFilter(track.reciter?.name || '');
  const hay = normalizeForFilter(
    `${track.title} ${track.album_or_collection} ${track.reciter?.name || ''} ${(track.genre_tags || []).join(' ')}`
  );

  for (const rule of rules) {
    if (isQuran) {
      if (rule.rule_type === 'BLOCK_SPEAKER') {
        const pat = normalizeForFilter(rule.pattern);
        if (pat && reciterName.includes(pat)) {
          return false;
        }
      }
      continue;
    }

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

// Strict category isolation: NEVER guess or mutate a track's category on the client.
// Every track trusts its database category_slug exclusively.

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
          gradient_colors: [LAWAIH_TOKENS.bgElevated, LAWAIH_TOKENS.bgVoid],
          sort_order: 0,
          is_active: true,
        }
      : null);

  const cleanedTitle = cleanTrackTitle(raw.title, 'Untitled Recitation');
  const rawTitleStr = String(raw.title || '');
  const dbCategorySlug = (raw.category_slug || baseCategory?.slug || '').toLowerCase().trim();
  const guardedSlug = enforceTrackCategoryGuardrail(cleanedTitle, dbCategorySlug);

  // Repair known misattributed Azkar tracks (Hasan Saleh sabah/masaa & Mishary mojibake)
  let effectiveReciter = reciter;
  let effectiveReciterId = raw.reciter_id;
  let effectiveSlug = guardedSlug;

  if (/\b(hasn|hassan|hasan)\s+saleh\b/i.test(`${rawTitleStr} ${cleanedTitle}`)) {
    const matchedHasan = Array.from(recitersById.values()).find((r) =>
      /\b(hasan|hassan)\s+saleh\b/i.test(r.name)
    );
    effectiveReciter = matchedHasan || {
      id: 'reciter-hasan-saleh',
      name: 'Sheikh Hasan Saleh',
      slug: 'hasan-saleh',
      role: 'qari',
      avatar_url: sanitizeAvatarUrl(null, null, 'hasan-saleh'),
      verified_badge: true,
      is_verified_sunni: true,
      monthly_listeners_display: '180K monthly listeners',
    };
    effectiveReciterId = effectiveReciter.id;
    if (!effectiveSlug || effectiveSlug === 'bayans') effectiveSlug = 'azkar';
  } else if (
    /ãÔÇÑí[\s\S]*ÇáÚÝÇÓí|مشاري\s+بن\s+راشد\s+العفاسي/.test(`${rawTitleStr} ${cleanedTitle}`) &&
    (!effectiveReciter || !/alafasy|alafasi|afasy/i.test(`${effectiveReciter.name} ${effectiveReciter.slug}`))
  ) {
    const matchedMishary = Array.from(recitersById.values()).find((r) =>
      /alafasy|alafasi|afasy/i.test(`${r.name} ${r.slug}`)
    );
    if (matchedMishary) {
      effectiveReciter = matchedMishary;
      effectiveReciterId = matchedMishary.id;
    }
    if (!effectiveSlug || effectiveSlug === 'bayans') effectiveSlug = 'azkar';
  }

  const category =
    (effectiveSlug && effectiveSlug !== dbCategorySlug
      ? Array.from(categoriesById.values()).find(
          (c) => (c.slug || '').toLowerCase() === effectiveSlug
        ) || baseCategory
      : baseCategory) ||
    (effectiveSlug
      ? Array.from(categoriesById.values()).find(
          (c) => (c.slug || '').toLowerCase() === effectiveSlug
        ) || null
      : null);
  const resolvedSlug = effectiveSlug || (category?.slug || '').toLowerCase();

  if (effectiveReciter) {
    effectiveReciter = {
      ...effectiveReciter,
      role: resolveScholarRole(effectiveReciter, resolvedSlug ? [resolvedSlug] : undefined),
    };
  }

  let effectiveCoverRaw = raw.cover_url;
  let effectiveAudio64 = raw.audio_64k_url || null;
  let effectiveAudio320 = raw.audio_320k_url || raw.audio_64k_url || null;

  if (raw.is_live_stream) {
    if (
      raw.id === 'fdc6d81d-4431-42e1-ae0c-a4c91fd8ffc2' ||
      /\bmakkah\b/i.test(cleanedTitle)
    ) {
      effectiveCoverRaw =
        'https://images.unsplash.com/photo-1564769625905-50e93615e769?auto=format&fit=crop&w=800&q=80';
      if (effectiveAudio64 && /radiojar\.com/i.test(effectiveAudio64)) {
        effectiveAudio64 = 'https://qurango.net/radio/abdulrahman_alsudaes';
      }
      if (effectiveAudio320 && /radiojar\.com/i.test(effectiveAudio320)) {
        effectiveAudio320 = 'https://qurango.net/radio/abdulrahman_alsudaes';
      }
    } else if (
      raw.id === 'dbc22eb3-cee9-45a2-bc3a-ee69a9397d2f' ||
      /\bmadinah\b/i.test(cleanedTitle)
    ) {
      effectiveCoverRaw =
        'https://images.unsplash.com/photo-1591604129939-f1efa4d9f7fa?auto=format&fit=crop&w=800&q=80';
    }
  }

  const resolvedCover = resolveTrackCoverUrl(
    effectiveCoverRaw,
    [
      effectiveAudio64,
      effectiveAudio320,
      raw.video_480p_url,
      raw.video_720p_url,
    ],
    effectiveReciter?.avatar_url
  );

  return {
    id: raw.id,
    title: cleanedTitle,
    reciter_id: effectiveReciterId,
    category_id: category?.id || raw.category_id,
    category_slug: resolvedSlug || null,
    surah_number:
      typeof raw.surah_number === 'number' && Number.isFinite(raw.surah_number)
        ? raw.surah_number
        : null,
    quran_com_reciter_id:
      typeof raw.quran_com_reciter_id === 'number' && Number.isFinite(raw.quran_com_reciter_id)
        ? raw.quran_com_reciter_id
        : null,
    ayah_timestamps: raw.ayah_timestamps ?? null,
    status: raw.status || 'live',
    genre_tags: Array.isArray(raw.genre_tags) ? raw.genre_tags : [],
    album_or_collection: normalizeCollectionName(
      cleanTrackTitle(raw.album_or_collection, ''),
      cleanedTitle,
      resolvedSlug || 'bayans',
      effectiveReciter?.name
    ),
    cover_url: resolvedCover,
    audio_64k_url: effectiveAudio64,
    audio_320k_url: effectiveAudio320,
    video_480p_url: raw.video_480p_url || null,
    video_720p_url: raw.video_720p_url || null,
    media_type: raw.media_type === 'video' ? 'video' : 'audio',
    clip_source: raw.clip_source === 'native_clip' ? 'native_clip' : 'virtual_extract',
    source_track_id: raw.source_track_id || null,
    video_url: raw.video_url || null,
    video_poster_url: raw.video_poster_url || null,
    duration_sec: resolveVerifiedDurationSec(raw.id, raw.duration_sec, cleanedTitle, resolvedSlug),
    lyrics_or_translation: raw.lyrics_or_translation || null,
    is_featured: Boolean(raw.is_featured),
    is_verified_sunni: raw.is_verified_sunni === true,
    is_verified_partner: raw.is_verified_partner === true,
    related_book_id: raw.related_book_id || null,
    is_live_stream: Boolean(raw.is_live_stream ?? resolvedSlug === 'radios'),
    created_at: raw.created_at,
    reciter: effectiveReciter,
    category,
  };
}

export function sanitizeBook(raw: any, authorsById: Map<string, Author>): Book {
  const fix = raw?.id ? BOOK_FIX_BY_ID[raw.id] : undefined;
  const effectivePdfUrl = fix?.pdfUrl || raw.pdf_url;
  const effectiveTitle = cleanBookTitle(fix?.title || raw.title, 'Sunni Manuscript');
  const rawLang = (fix?.language || raw.language || 'Urdu').trim();
  const rawLangLower = rawLang.toLowerCase();
  let effectiveLanguage: 'Arabic' | 'Urdu' | 'English' = 'Urdu';
  if (rawLangLower.startsWith('ar') || rawLangLower.includes('arabic')) {
    effectiveLanguage = 'Arabic';
  } else if (rawLangLower.startsWith('en') || rawLangLower.includes('english')) {
    effectiveLanguage = 'English';
  } else if (rawLangLower.startsWith('ur') || rawLangLower.includes('urdu')) {
    effectiveLanguage = 'Urdu';
  }

  const isTibyanUlQuran = /تبیان\s*القرآن|tibyan[\s-]*ul[\s-]*quran/i.test(effectiveTitle);
  const isUrduSignature =
    /fatawa\s*razawiyya|fatawa\s*ridawiyyah|فتاوی\s*رضویہ|bahar[\s-]*e[\s-]*shariat|بہار\s*شریعت|kanz\s*ul\s*iman|کنز\s*الایمان|تبیان\s*القرآن|tibyan[\s-]*ul[\s-]*quran|\bjild\b|جلدیں|جلد|مکمل/i.test(
      effectiveTitle
    ) || /[پٹڈڑژگںھہے]/.test(effectiveTitle);

  if (isUrduSignature) {
    effectiveLanguage = 'Urdu';
  } else if (
    effectiveLanguage === 'English' &&
    /[\u0600-\u06FF]/.test(effectiveTitle) &&
    !/\benglish\b/i.test(effectiveTitle)
  ) {
    effectiveLanguage = 'Arabic';
  }

  const authorRaw =
    raw.author ||
    authorsById.get(raw.author_id) ||
    (raw.author_name || fix?.authorName || isTibyanUlQuran
      ? {
          id: raw.author_id,
          name: isTibyanUlQuran
            ? 'Allama Ghulam Rasool Saeedi'
            : fix?.authorName || raw.author_name,
          slug: isTibyanUlQuran ? 'allama-ghulam-rasool-saeedi' : raw.author_slug || '',
          era: (raw.author_era === 'Modern' || isTibyanUlQuran ? 'Modern' : 'Classical') as
            | 'Classical'
            | 'Modern',
          avatar_url: sanitizeAvatarUrl(raw.author_avatar_url, raw.author_id, raw.author_slug),
          is_verified_sunni: raw.author_is_verified_sunni === true,
        }
      : null);

  const author = authorRaw
    ? {
        ...authorRaw,
        name: isTibyanUlQuran
          ? 'Allama Ghulam Rasool Saeedi'
          : normalizeAuthorName(fix?.authorName || authorRaw.name, 'Classical Sunni Scholar'),
        slug: isTibyanUlQuran ? 'allama-ghulam-rasool-saeedi' : authorRaw.slug,
        avatar_url: sanitizeAvatarUrl(authorRaw.avatar_url, authorRaw.id, authorRaw.slug),
      }
    : null;

  const resolvedCover = resolveBookCoverUrl(
    fix?.coverUrl || raw.cover_url,
    effectivePdfUrl,
    raw.epub_or_text_url,
    author?.avatar_url,
    raw.id,
    effectiveTitle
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
    is_verified_sunni: raw.is_verified_sunni === true,
    is_verified_partner: raw.is_verified_partner === true,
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
      .select('*')
      .order('name', { ascending: true })
      .limit(1000),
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
        : [LAWAIH_TOKENS.accentPrimary, LAWAIH_TOKENS.bgBase],
    });
  }

  const moderationRules: ModerationRule[] = rulesRes.data || [];
  const rawReciters: Reciter[] = (recRes.data || []).map((r: any) => ({
    ...r,
    avatar_url: sanitizeAvatarUrl(r.avatar_url, r.id, r.slug),
    banner_url: sanitizeAvatarUrl(r.banner_url),
  }));

  const { reciters: dedupedReciters, redirectMap } = deduplicateRecitersList(rawReciters);

  const authors: Author[] = (authorsRes.data || []).map((a: any) => ({
    ...a,
    avatar_url: sanitizeAvatarUrl(a.avatar_url, a.id, a.slug),
  }));

  const categoriesById = new Map(categories.map((c) => [c.id, c]));
  const recitersById = new Map(dedupedReciters.map((r) => [r.id, r]));
  const authorsById = new Map(authors.map((a) => [a.id, a]));

  const remoteTracks: Track[] = (trackRes.data || [])
    .map((t: any) => sanitizeTrack(t, recitersById, categoriesById))
    .filter((t) => passesModerationRules(t, moderationRules) && !isGarbageTrack(t));

  // Ensure every verified creator appearing on tracks (including Qaris like Mishary Alafasy)
  // is present in reciters and has their role refined from their actual track categories
  const trackCatsByReciter = new Map<string, string[]>();
  const synthesizedReciters: Reciter[] = [...dedupedReciters];
  for (const t of remoteTracks) {
    const rid = redirectMap[t.reciter_id] || t.reciter_id;
    const catSlug = (t.category_slug || t.category?.slug || '').toLowerCase();
    if (rid && catSlug) {
      const list = trackCatsByReciter.get(rid);
      if (list) list.push(catSlug);
      else trackCatsByReciter.set(rid, [catSlug]);
    }
    if (rid && !recitersById.has(rid) && t.reciter && !isExcludedScholar(t.reciter.name, t.reciter.slug)) {
      const synth: Reciter = {
        ...t.reciter,
        id: rid,
        role: resolveScholarRole(t.reciter, catSlug ? [catSlug] : undefined),
        creator_role: resolveScholarRole(t.reciter, catSlug ? [catSlug] : undefined),
        avatar_url: sanitizeAvatarUrl(t.reciter.avatar_url, rid, t.reciter.slug),
      };
      recitersById.set(rid, synth);
      synthesizedReciters.push(synth);
    }
  }

  const reciters: Reciter[] = synthesizedReciters.map((r) => {
    const resolvedRole = resolveScholarRole(r, trackCatsByReciter.get(r.id));
    return {
      ...r,
      role: resolvedRole,
      creator_role: resolvedRole,
    };
  });
  const finalRecitersById = new Map(reciters.map((r) => [r.id, r]));

  const tracks: Track[] = deduplicateTracksList(
    remoteTracks,
    finalRecitersById,
    redirectMap
  );

  const books: Book[] = deduplicateBooksList(
    (booksRes.data || []).map((b: any) => sanitizeBook(b, authorsById))
  );

  const MAKKAH_COVER_URL =
    'https://images.unsplash.com/photo-1564769625905-50e93615e769?auto=format&fit=crop&w=800&q=80';
  const MADINAH_COVER_URL =
    'https://images.unsplash.com/photo-1591604129939-f1efa4d9f7fa?auto=format&fit=crop&w=800&q=80';
  const MAKKAH_STREAM_FALLBACK = 'https://qurango.net/radio/abdulrahman_alsudaes';

  const liveStreams: LiveStream[] = (liveRes.data || []).map((s: any) => {
    const clean = sanitizeAvatarUrl(s.cover_url);
    const lower = `${s.title || ''} ${s.subtitle || ''}`.toLowerCase();
    const isMakkah = lower.includes('makkah') || lower.includes('haram') || lower.includes('kaaba');
    const isMadinah = lower.includes('madinah') || lower.includes('nabawi');
    let coverUrl = clean;
    if (isMakkah && !isMadinah) {
      if (!coverUrl || coverUrl.includes('photo-1591604129939')) {
        coverUrl = MAKKAH_COVER_URL;
      }
    } else if (isMadinah) {
      if (!coverUrl || coverUrl.includes('photo-1564769625905')) {
        coverUrl = MADINAH_COVER_URL;
      }
    }
    const fallbackHint = isMadinah
      ? 'naats'
      : lower.includes('quran')
      ? 'quran'
      : 'radios';
    const rawStream = typeof s.stream_url === 'string' ? s.stream_url : '';
    const streamUrl =
      isMakkah && !isMadinah && rawStream.includes('radiojar.com')
        ? MAKKAH_STREAM_FALLBACK
        : rawStream;
    return {
      ...s,
      stream_url: streamUrl,
      cover_url: coverUrl || getCategoryThumbnail(fallbackHint, s.title),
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

const SURAH_SEARCH_ALIAS_GROUPS: string[][] = [
  ['fatiha', 'fatihah', 'fateha', 'al-fatihah', 'al-fatiha', 'الفاتحة', 'فاتحہ'],
  ['baqarah', 'baqara', 'al-baqarah', 'البقرة', 'بقرہ'],
  ['imran', 'ali imran', 'aal imran', 'al-imran', 'آل عمران'],
  ['kahf', 'kahaf', 'al-kahf', 'الكهف', 'کہف'],
  ['maryam', 'mariam', 'مريم', 'مریم'],
  ['taha', 'ta-ha', 'ta ha', 'طه'],
  ['yusuf', 'yousuf', 'يوسف'],
  ['yasin', 'yaseen', 'ya-sin', 'ya sin', 'ya-seen', 'يس', 'یسین'],
  ['rahman', 'rehman', 'ar-rahman', 'الرحمن'],
  ['waqiah', 'waqia', 'al-waqiah', "al-waqi'ah", 'الواقعة', 'واقعہ'],
  ['mulk', 'al-mulk', 'الملك', 'ملک'],
  ['muzzammil', 'muzammil', 'al-muzzammil', 'المزمل'],
  ['muddaththir', 'mudassir', 'al-muddaththir', 'المدثر'],
  ['naba', 'an-naba', 'النبأ'],
  ['qadr', 'al-qadr', 'القدر'],
  ['kawthar', 'kausar', 'al-kawthar', 'الكوثر'],
  ['ikhlas', 'al-ikhlas', 'الإخلاص'],
  ['falaq', 'al-falaq', 'الفلق'],
  ['nas', 'naas', 'an-nas', 'الناس'],
  ['luqman', 'لقمان'],
  ['sajdah', 'sajda', 'as-sajdah', 'السجدة'],
  ['nur', 'noor', 'an-nur', 'النور'],
  ['fath', 'al-fath', 'الفتح'],
];

export function expandCategorySearchVariants(query: string): string[] {
  const clean = query.trim();
  if (!clean) return [];
  const norm = clean
    .toLowerCase()
    .replace(/^surah\s+/i, '')
    .replace(/^sura\s+/i, '')
    .replace(/^al[-\s]+/i, '')
    .replace(/['’`]/g, '')
    .trim();
  const islamicNorm = normalizeIslamicText(clean);

  // Put canonical normalized & transliterated variants FIRST so PostgREST slice always includes them
  const variants = new Set<string>();
  if (islamicNorm) variants.add(islamicNorm);
  for (const v of expandIslamicQueryVariants(clean)) {
    if (v) variants.add(v);
  }
  for (const group of SURAH_SEARCH_ALIAS_GROUPS) {
    const matched = group.some((alias) => {
      const aNorm = normalizeIslamicText(alias);
      return (
        alias === norm ||
        alias.replace(/[-\s]/g, '') === norm.replace(/[-\s]/g, '') ||
        (islamicNorm && aNorm === islamicNorm)
      );
    });
    if (matched) {
      for (const alias of group) {
        variants.add(alias);
      }
      break;
    }
  }
  variants.add(clean);
  return Array.from(variants);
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
  const queryVariants = cleanQuery ? expandCategorySearchVariants(cleanQuery) : [];
  const normalizedCategorySlug =
    params.categorySlug && params.categorySlug !== 'all'
      ? normalizeRouteCategorySlug(params.categorySlug) || params.categorySlug.trim().toLowerCase()
      : null;

  const enforceExactCategory = (items: Track[]): Track[] => {
    if (!normalizedCategorySlug) return items;
    return items.filter((t) => {
      const tSlug = (t.category_slug || t.category?.slug || '').toLowerCase();
      return tSlug === normalizedCategorySlug;
    });
  };

  // Tier 1: Fast PostgreSQL RPC (strict category_slug lock)
  // If a Quran/Surah/Urdu alias or typo query (e.g. "فاتحہ", "Quraan", "Yasin") returns 0 or sparse
  // literal rows from an older RPC, supplement via Tier 2 multi-variant PostgREST lookup.
  let tier1Tracks: Track[] = [];
  const normalizedClean = normalizeIslamicText(cleanQuery);
  const hasExpandedAliases =
    Boolean(cleanQuery) &&
    queryVariants.some((v) => v.toLowerCase() !== cleanQuery.toLowerCase());

  try {
    const { data, error } = await withTimeout(
      supabase.rpc('search_tracks_paginated', {
        p_query: cleanQuery,
        p_category_slug: normalizedCategorySlug,
        p_reciter_id: params.reciterId || null,
        p_limit: limit,
        p_offset: offset,
      }),
      4500
    );
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    const tracks = enforceExactCategory(
      deduplicateTracksList(
        rows
          .map((r: any) => sanitizeTrack(r, recitersById, categoriesById))
          .filter((t) => passesModerationRules(t, rules)),
        recitersById
      )
    );
    tier1Tracks = tracks;
    const isSparseAliasHit =
      offset === 0 &&
      hasExpandedAliases &&
      tracks.length < Math.min(limit, 12);

    if ((!isSparseAliasHit && tracks.length > 0) || !cleanQuery) {
      return {
        tracks,
        hasMore: rows.length >= limit,
      };
    }
    throw new Error('Supplement with normalized/transliteration variants');
  } catch {
    // Tier 2: Direct indexed PostgREST query with strict category_slug equality + Surah/Urdu/typo variants
    try {
      let qb = supabase
        .from('public_verified_tracks')
        .select('*')
        .order('is_featured', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (normalizedCategorySlug) {
        qb = qb.eq('category_slug', normalizedCategorySlug);
      }
      if (params.reciterId && UUID_REGEX.test(params.reciterId)) {
        qb = qb.eq('reciter_id', params.reciterId);
      }
      if (cleanQuery) {
        const orClauses: string[] = [];
        const uniqueVariants = Array.from(
          new Set(queryVariants.map((v) => sanitizePostgrestPattern(v)).filter(Boolean))
        ).slice(0, 8);
        for (const safe of uniqueVariants) {
          orClauses.push(
            `title.ilike.%${safe}%`,
            `album_or_collection.ilike.%${safe}%`
          );
        }
        const primarySafe = sanitizePostgrestPattern(normalizedClean || cleanQuery);
        if (primarySafe) {
          orClauses.push(
            `reciter_name.ilike.%${primarySafe}%`,
            `category_slug.ilike.%${primarySafe}%`
          );
        }
        if (orClauses.length > 0) {
          qb = qb.or(orClauses.join(','));
        }
      }

      const { data, error } = await withTimeout(qb, 4500);
      if (!error && Array.isArray(data) && (data.length > 0 || tier1Tracks.length > 0 || !cleanQuery)) {
        const tier2Tracks = enforceExactCategory(
          deduplicateTracksList(
            data
              .map((r: any) => sanitizeTrack(r, recitersById, categoriesById))
              .filter((t) => passesModerationRules(t, rules)),
            recitersById
          )
        );
        const merged = deduplicateTracksList(
          [...tier1Tracks, ...tier2Tracks],
          recitersById
        );
        if (cleanQuery && merged.length > 1) {
          merged.sort((a, b) => rankTrackForSearch(b, cleanQuery) - rankTrackForSearch(a, cleanQuery));
        }
        if (merged.length > 0 || !cleanQuery) {
          return {
            tracks: merged.slice(0, limit),
            hasMore: data.length >= limit,
          };
        }
      }
    } catch {
      if (tier1Tracks.length > 0) {
        return { tracks: tier1Tracks, hasMore: tier1Tracks.length >= limit };
      }
      // fall through to local snapshot
    }

    // Tier 3: Offline / cached snapshot fallback (normalized + fuzzy + alias-aware)
    if (!params.snapshot) return { tracks: [], hasMore: false };
    const matchedMap = new Map<string, Track>();
    const queriesToCheck = Array.from(new Set([cleanQuery, ...queryVariants])).filter(Boolean);
    for (const qv of queriesToCheck) {
      const localRes = searchCatalogLocal(
        params.snapshot,
        qv,
        params.categorySlug || null,
        params.reciterId || null
      ).tracks;
      for (const t of localRes) {
        if (!matchedMap.has(t.id)) matchedMap.set(t.id, t);
      }
    }
    const local = Array.from(matchedMap.values());
    const slice = local.slice(offset, offset + limit);
    return {
      tracks: slice,
      hasMore: offset + limit < local.length,
    };
  }
}

export async function fetchExactReciterTrackCount(reciterId: string): Promise<number | null> {
  if (!reciterId || !UUID_REGEX.test(reciterId)) return null;
  try {
    const { count, error } = await withTimeout(
      supabase
        .from('public_verified_tracks')
        .select('id', { count: 'exact', head: true })
        .eq('reciter_id', reciterId),
      4000
    );
    if (!error && typeof count === 'number') return count;
  } catch {
    // ignore
  }
  return null;
}

interface BooksSearchResult {
  books: Book[];
  hasMore: boolean;
  totalCount?: number;
}

const booksSearchCache = new Map<string, { result: BooksSearchResult; ts: number }>();
const BOOKS_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
let lastKnownUnfilteredBookTotal: number | null = null;

function buildBooksCacheKey(params: {
  query?: string;
  subject?: string | null;
  language?: string | null;
  limit: number;
  offset: number;
}): string {
  return [
    (params.query || '').trim().toLowerCase(),
    (params.subject && params.subject !== 'All' ? params.subject.trim().toLowerCase() : ''),
    (params.language && params.language !== 'All' ? params.language.trim().toLowerCase() : ''),
    params.limit,
    params.offset,
  ].join('|');
}

export function getCachedBooksSearch(params: {
  query?: string;
  subject?: string | null;
  language?: string | null;
  limit?: number;
  offset?: number;
}): BooksSearchResult | null {
  const limit = Math.max(1, Math.min(params.limit ?? 40, 100));
  const offset = Math.max(0, params.offset ?? 0);
  const key = buildBooksCacheKey({ ...params, limit, offset });
  const hit = booksSearchCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > BOOKS_SEARCH_CACHE_TTL_MS) {
    booksSearchCache.delete(key);
    return null;
  }
  return hit.result;
}

export async function fetchExactBooksCount(params: {
  query?: string;
  subject?: string | null;
  language?: string | null;
}): Promise<number | null> {
  const cleanQuery = (params.query || '').trim();
  const cleanSubject =
    params.subject && params.subject !== 'All' ? params.subject.trim() : null;
  const cleanLang =
    params.language && params.language !== 'All' ? params.language.trim() : null;

  try {
    let qb = supabase
      .from('public_verified_books')
      .select('id', { count: 'exact', head: true });
    if (cleanLang) {
      const safeLang = sanitizePostgrestPattern(cleanLang);
      if (safeLang) {
        qb = qb.ilike('language', safeLang);
      }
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
    const { count, error } = await withTimeout(qb, 8000);
    if (!error && typeof count === 'number') return count;
  } catch {
    // ignore
  }
  return null;
}

export async function searchBooksPaginated(params: {
  query?: string;
  subject?: string | null;
  language?: string | null;
  limit?: number;
  offset?: number;
  snapshot?: CatalogSnapshot | null;
}): Promise<BooksSearchResult> {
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
  const isUnfiltered = !cleanQuery && !cleanSubject && !cleanLang;

  const cacheKey = buildBooksCacheKey({
    query: cleanQuery,
    subject: cleanSubject,
    language: cleanLang,
    limit,
    offset,
  });
  const cached = booksSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts <= BOOKS_SEARCH_CACHE_TTL_MS) {
    return cached.result;
  }

  const filterLanguageStrict = (list: Book[]) =>
    cleanLang
      ? list.filter((b) => (b.language || '').trim().toLowerCase() === cleanLang.toLowerCase())
      : list;

  // Tier 1: Direct public_verified_books query with inline exact count and strict language filter
  try {
    let qb = supabase
      .from('public_verified_books')
      .select('*', { count: offset === 0 ? 'exact' : undefined })
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (cleanLang) {
      const safeLang = sanitizePostgrestPattern(cleanLang);
      if (safeLang) {
        qb = qb.ilike('language', safeLang);
      }
    }
    if (cleanSubject) {
      const safeSub = sanitizePostgrestPattern(cleanSubject);
      if (safeSub) {
        qb = qb.or(`category.ilike.%${safeSub}%,title.ilike.%${safeSub}%`);
      }
    }
    if (cleanQuery) {
      const bookVariants = Array.from(
        new Set(
          expandCategorySearchVariants(cleanQuery)
            .map((v) => sanitizePostgrestPattern(v))
            .filter(Boolean)
        )
      ).slice(0, 8);
      const orClauses: string[] = [];
      for (const v of bookVariants) {
        orClauses.push(`title.ilike.%${v}%`, `author_name.ilike.%${v}%`, `category.ilike.%${v}%`);
      }
      if (orClauses.length > 0) {
        qb = qb.or(orClauses.join(','));
      }
    }

    const [qbRes] = await Promise.all([withTimeout(qb, 8000), ensureBookDatasetsLoaded()]);
    const { data, error, count } = qbRes;
    if (!error && Array.isArray(data) && (data.length > 0 || !cleanQuery)) {
      const books = filterLanguageStrict(
        deduplicateBooksList(data.map((b: any) => sanitizeBook(b, authorsById)))
      );
      const hasMore = data.length >= limit;
      const resolvedTotal =
        offset === 0
          ? !hasMore
            ? books.length
            : typeof count === 'number' && count > 0
            ? count
            : books.length
          : undefined;
      if (isUnfiltered && typeof resolvedTotal === 'number' && resolvedTotal > 0) {
        lastKnownUnfilteredBookTotal = resolvedTotal;
      }
      const result: BooksSearchResult = {
        books,
        hasMore,
        totalCount: resolvedTotal,
      };
      if (books.length > 0 || !hasMore) {
        booksSearchCache.set(cacheKey, { result, ts: Date.now() });
      }
      return result;
    }
  } catch {
    // fall through to RPC fallback for fuzzy query variants
  }

  // Tier 2: RPC fallback (principally for multi-variant search terms)
  try {
    const [rpcRes, exactCount] = await Promise.all([
      withTimeout(
        supabase.rpc('search_books_paginated', {
          p_query: cleanQuery,
          p_subject: cleanSubject,
          p_language: cleanLang,
          p_limit: limit,
          p_offset: offset,
        }),
        6000
      ),
      offset === 0
        ? fetchExactBooksCount({ query: cleanQuery, subject: cleanSubject, language: cleanLang })
        : Promise.resolve(null),
    ]);
    const { data, error } = rpcRes;
    if (!error && Array.isArray(data)) {
      const books = filterLanguageStrict(
        deduplicateBooksList(data.map((b: any) => sanitizeBook(b, authorsById)))
      );
      const hasMore = data.length >= limit;
      const resolvedTotal =
        offset === 0
          ? !hasMore
            ? books.length
            : typeof exactCount === 'number' && exactCount > 0
            ? exactCount
            : isUnfiltered && lastKnownUnfilteredBookTotal
            ? lastKnownUnfilteredBookTotal
            : undefined
          : undefined;
      const result: BooksSearchResult = {
        books,
        hasMore,
        totalCount: resolvedTotal,
      };
      if (books.length > 0 || !hasMore) {
        booksSearchCache.set(cacheKey, { result, ts: Date.now() });
      }
      return result;
    }
  } catch {
    // fall back to local snapshot
  }

  // Tier 3: In-memory snapshot fallback (preserve lastKnownUnfilteredBookTotal instead of clamping to 120)
  const all = params.snapshot?.books || [];
  const scored = all
    .map((b) => {
      if (
        cleanSubject &&
        !`${b.category} ${b.title} ${b.description || ''}`
          .toLowerCase()
          .includes(cleanSubject.toLowerCase())
      ) {
        return { book: b, score: 0 };
      }
      if (cleanLang && b.language.toLowerCase() !== cleanLang.toLowerCase()) {
        return { book: b, score: 0 };
      }
      if (!cleanQuery) return { book: b, score: 1 };
      const score = scoreIslamicMatch(
        `${b.title} ${b.author?.name || ''} ${b.category || ''} ${b.language || ''}`,
        cleanQuery
      );
      return { book: b, score };
    })
    .filter((item) => item.score > 0);
  if (cleanQuery) scored.sort((a, b) => b.score - a.score);
  const filtered = scored.map((item) => item.book);
  const slice = filtered.slice(offset, offset + limit);
  return {
    books: slice,
    hasMore: offset + limit < filtered.length,
    totalCount:
      isUnfiltered && typeof lastKnownUnfilteredBookTotal === 'number'
        ? lastKnownUnfilteredBookTotal
        : filtered.length,
  };
}

export async function fetchReciterBySlug(
  slugOrId: string,
  snapshot?: CatalogSnapshot | null
): Promise<Reciter | null> {
  const clean = slugOrId.trim();
  if (!clean) return null;

  try {
    let qb = supabase
      .from('public_verified_reciters')
      .select('*')
      .limit(1);

    qb = UUID_REGEX.test(clean) ? qb.eq('id', clean) : qb.eq('slug', clean);

    const { data, error } = await qb.maybeSingle();
    if (!error && data && !isExcludedScholar(data.name, data.slug)) {
      return {
        ...data,
        role: resolveScholarRole(data),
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
      const [bookRes] = await Promise.all([
        supabase
          .from('public_verified_books')
          .select('*')
          .eq('id', clean)
          .maybeSingle(),
        ensureBookDatasetsLoaded(),
      ]);
      const { data, error } = bookRes;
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

export function rankTrackForSearch(track: Track, rawQuery: string): number {
  const cleanQ = (rawQuery || '').trim();
  if (!cleanQ) return 0;

  const titleScore = scoreIslamicMatch(track.title || '', cleanQ);
  const reciterScore = scoreIslamicMatch(
    `${track.reciter?.name || ''} ${(track.reciter?.slug || '').replace(/-/g, ' ')}`,
    cleanQ
  );
  const albumScore = scoreIslamicMatch(track.album_or_collection || '', cleanQ);
  const catSlug = (track.category_slug || track.category?.slug || '').toLowerCase();
  const catName = (track.category?.name || '').toLowerCase();
  const tagsText = Array.isArray(track.genre_tags) ? track.genre_tags.join(' ') : '';
  const metaScore = scoreIslamicMatch(`${catName} ${catSlug} ${tagsText}`, cleanQ);

  const normQ = normalizeIslamicText(cleanQ);
  const wantsNaat = /\b(naat|nat|hamd|manqabat|kalam|salam|nasheed|naats)\b/i.test(cleanQ) || normQ === 'nat';
  const wantsQuran =
    /\b(quran|quraan|qur'an|koran|surah|sura|tilawat|parah|juz|mushaf|fatiha|fatihah|fateha|yasin|rahman|kahf|mulk|baqarah)\b/i.test(cleanQ) ||
    /\b(quran|fatiha|fatihah|فاتحه|قران)\b/i.test(normQ);
  const wantsBayan = /\b(bayan|bayans|bayaan|taqreer|lecture|lectures|waaz|dars|tafsir)\b/i.test(cleanQ);
  const wantsAzkar = /\b(azkar|adhkar|dua|duas|tasbih|zikr|dhikr)\b/i.test(cleanQ);

  let categoryBoost = 0;
  if (wantsNaat && (catSlug === 'naats' || catSlug === 'nasheeds')) categoryBoost += 22;
  if (wantsQuran && catSlug === 'quran') categoryBoost += 22;
  if (wantsBayan && (catSlug === 'bayans' || catSlug === 'tafsir-dars')) categoryBoost += 22;
  if (wantsAzkar && catSlug === 'azkar') categoryBoost += 22;

  const baseField = Math.max(
    titleScore * 2.2,
    reciterScore * 1.95,
    albumScore * 1.4,
    metaScore * 1.15
  );
  const boundaryBonus =
    titleScore >= 90 ? 18 : titleScore >= 82 ? 12 : reciterScore >= 90 ? 10 : 0;

  // Demote off-category mid-word false positives (e.g., "Sunnat" / "Jannat" when searching "Naat")
  if (wantsNaat && catSlug !== 'naats' && catSlug !== 'nasheeds' && titleScore < 82 && reciterScore < 82) {
    return -1;
  }

  if (baseField <= 0 && categoryBoost <= 0) return 0;

  return categoryBoost + baseField + boundaryBonus + (track.is_featured ? 1.5 : 0);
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
    const target = normalizeRouteCategorySlug(categorySlug) || categorySlug.toLowerCase();
    tracks = tracks.filter(
      (t) => (t.category_slug || catSlugById.get(t.category_id) || '').toLowerCase() === target
    );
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

  const matchedTracks = tracks
    .map((t) => {
      const rank = rankTrackForSearch(t, query);
      return { track: t, score: rank };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.track);

  const matchedReciters = snapshot.reciters
    .map((r) => ({
      reciter: r,
      score: scoreIslamicMatch(`${r.name} ${(r.slug || '').replace(/-/g, ' ')} ${r.bio || ''}`, query),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.reciter);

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

export async function fetchArticleCategories(): Promise<ArticleCategory[]> {
  try {
    const { data, error } = await supabase
      .from('article_categories')
      .select('id, slug, name, sort_order')
      .order('sort_order', { ascending: true });
    if (error || !Array.isArray(data)) return [];
    return data.map((row: any) => ({
      id: String(row.id ?? row.slug ?? ''),
      slug: String(row.slug ?? ''),
      name: String(row.name ?? ''),
      sort_order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    }));
  } catch {
    return [];
  }
}

export async function fetchArticles(): Promise<Article[]> {
  try {
    const { data, error } = await supabase
      .from('articles')
      .select('id, slug, title, excerpt, content, author_name, source_url, category_slugs, category_names, published_at')
      .order('published_at', { ascending: false })
      .limit(200);
    if (error || !Array.isArray(data)) return [];
    return data.map((row: any) => ({
      id: String(row.id ?? row.slug ?? ''),
      slug: row.slug ? String(row.slug) : undefined,
      title: String(row.title ?? ''),
      excerpt: row.excerpt ? String(row.excerpt) : null,
      content: row.content ? String(row.content) : null,
      author_name: row.author_name ? String(row.author_name) : null,
      source_url: row.source_url ? String(row.source_url) : null,
      category_slugs: Array.isArray(row.category_slugs) ? row.category_slugs.map(String) : [],
      category_names: Array.isArray(row.category_names) ? row.category_names.map(String) : [],
      published_at: row.published_at ? String(row.published_at) : null,
    }));
  } catch {
    return [];
  }
}


