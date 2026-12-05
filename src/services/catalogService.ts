import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabaseClient';
import {
  cleanTrackTitle,
  resolveBookCoverUrl,
  resolveTrackCoverUrl,
  sanitizeAvatarUrl,
} from './artworkResolver';
import { resolveVerifiedDurationSec } from '../utils/formatDuration';
import khadimRizviCatalogData from '../data/khadimRizviCatalog.json';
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

const CACHE_KEY = 'lawaih_remote_catalog_v6';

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

const KHR_DATA = khadimRizviCatalogData as LocalScholarBundle;

function buildKhadimRizviBundle(categories: Category[]): {
  reciter: Reciter;
  tracks: Track[];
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

  const reciter: Reciter = {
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
    monthly_listeners_display:
      KHR_DATA.scholar.monthly_listeners_display ||
      `${KHR_DATA.tracks.length} Bayans · Verified Ahl-us-Sunnah`,
  };

  const tracks: Track[] = (KHR_DATA.tracks || []).map((item) => ({
    id: item.id,
    title: cleanTrackTitle(item.title, 'Bayan'),
    reciter_id: reciter.id,
    category_id: bayanCat.id,
    genre_tags: ['Bayan', 'Urdu', 'Pakistan', 'Ahl-us-Sunnah'],
    album_or_collection: 'Allama Khadim Hussain Rizvi Bayans',
    cover_url: reciter.avatar_url || null,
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
  }));

  return { reciter, tracks };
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

function sanitizeTrack(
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

  const category =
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
    title: cleanTrackTitle(raw.title, 'Untitled Recitation'),
    reciter_id: raw.reciter_id,
    category_id: raw.category_id,
    genre_tags: Array.isArray(raw.genre_tags) ? raw.genre_tags : [],
    album_or_collection: cleanTrackTitle(raw.album_or_collection, 'Lawaih Essentials'),
    cover_url: resolvedCover,
    audio_64k_url: raw.audio_64k_url || null,
    audio_320k_url: raw.audio_320k_url || raw.audio_64k_url || null,
    video_480p_url: raw.video_480p_url || null,
    video_720p_url: raw.video_720p_url || null,
    duration_sec: resolveVerifiedDurationSec(raw.id, raw.duration_sec),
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

function sanitizeBook(raw: any, authorsById: Map<string, Author>): Book {
  const authorRaw =
    raw.author ||
    authorsById.get(raw.author_id) ||
    (raw.author_name
      ? {
          id: raw.author_id,
          name: raw.author_name,
          slug: raw.author_slug || '',
          era: (raw.author_era === 'Modern' ? 'Modern' : 'Classical') as 'Classical' | 'Modern',
          avatar_url: sanitizeAvatarUrl(raw.author_avatar_url, raw.author_id, raw.author_slug),
          is_verified_sunni: true,
        }
      : null);

  const author = authorRaw
    ? {
        ...authorRaw,
        avatar_url: sanitizeAvatarUrl(authorRaw.avatar_url, authorRaw.id, authorRaw.slug),
      }
    : null;

  const resolvedCover = resolveBookCoverUrl(
    raw.cover_url,
    raw.pdf_url,
    raw.epub_or_text_url,
    author?.avatar_url
  );

  return {
    id: raw.id,
    title: cleanLabel(raw.title, 'Sunni Manuscript'),
    author_id: raw.author_id,
    language: raw.language || 'Urdu',
    category: raw.category || 'Aqidah & Kalam',
    cover_url: resolvedCover,
    pdf_url: raw.pdf_url,
    epub_or_text_url: raw.epub_or_text_url || null,
    page_count: Number(raw.page_count) || 100,
    file_size_mb: Number(raw.file_size_mb) || 4.0,
    description: cleanLabel(raw.description, ''),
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

  const categories: Category[] = (catRes.data || []).map((c: any) => ({
    ...c,
    gradient_colors: Array.isArray(c.gradient_colors)
      ? c.gradient_colors
      : ['#1DB954', '#121212'],
  }));

  const moderationRules: ModerationRule[] = rulesRes.data || [];
  const rawReciters: Reciter[] = (recRes.data || []).map((r: any) => ({
    ...r,
    avatar_url: sanitizeAvatarUrl(r.avatar_url, r.id, r.slug),
    banner_url: sanitizeAvatarUrl(r.banner_url),
  }));

  const khrBundle = buildKhadimRizviBundle(categories);
  const hasKhrReciter = rawReciters.some(
    (r) =>
      r.slug.toLowerCase() === khrBundle.reciter.slug ||
      r.id === khrBundle.reciter.id
  );
  const reciters: Reciter[] = hasKhrReciter
    ? rawReciters.map((r) =>
        r.slug.toLowerCase() === khrBundle.reciter.slug || r.id === khrBundle.reciter.id
          ? {
              ...r,
              avatar_url: r.avatar_url || khrBundle.reciter.avatar_url,
              bio: r.bio || khrBundle.reciter.bio,
              monthly_listeners_display: khrBundle.reciter.monthly_listeners_display,
            }
          : r
      )
    : [khrBundle.reciter, ...rawReciters];

  const authors: Author[] = (authorsRes.data || []).map((a: any) => ({
    ...a,
    avatar_url: sanitizeAvatarUrl(a.avatar_url, a.id, a.slug),
  }));

  const categoriesById = new Map(categories.map((c) => [c.id, c]));
  const recitersById = new Map(reciters.map((r) => [r.id, r]));
  const authorsById = new Map(authors.map((a) => [a.id, a]));

  const remoteTracks: Track[] = (trackRes.data || [])
    .map((t: any) => sanitizeTrack(t, recitersById, categoriesById))
    .filter((t) => passesModerationRules(t, moderationRules));

  const seenTrackUrls = new Set(
    remoteTracks.map((t) => (t.audio_320k_url || t.audio_64k_url || t.id).toLowerCase())
  );
  const extraKhrTracks = khrBundle.tracks.filter(
    (t) => !seenTrackUrls.has((t.audio_320k_url || t.id).toLowerCase())
  );
  const tracks: Track[] = [...remoteTracks, ...extraKhrTracks];

  const books: Book[] = (booksRes.data || []).map((b: any) =>
    sanitizeBook(b, authorsById)
  );

  const liveStreams: LiveStream[] = (liveRes.data || []).map((s: any) => ({
    ...s,
    cover_url: sanitizeAvatarUrl(s.cover_url),
  }));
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
  const khrBundle = buildKhadimRizviBundle(params.snapshot?.categories || []);

  // Direct fast-path for Allama Khadim Hussain Rizvi dedicated scholar page (all 195 bayans)
  if (params.reciterId && params.reciterId === khrBundle.reciter.id) {
    const qLower = cleanQuery.toLowerCase();
    const filtered = qLower
      ? khrBundle.tracks.filter((t) => t.title.toLowerCase().includes(qLower))
      : khrBundle.tracks;
    const slice = filtered.slice(offset, offset + limit);
    return {
      tracks: slice,
      hasMore: offset + limit < filtered.length,
    };
  }

  const getLocalKhrMatches = (): Track[] => {
    if (params.reciterId && params.reciterId !== khrBundle.reciter.id) return [];
    const catSlug = (params.categorySlug || '').toLowerCase();
    if (catSlug && catSlug !== 'all' && catSlug !== 'bayans' && catSlug !== 'bayan') {
      return [];
    }
    if (!cleanQuery) {
      return catSlug === 'bayans' || catSlug === 'bayan' ? khrBundle.tracks.slice(0, 12) : [];
    }
    const qLower = cleanQuery.toLowerCase();
    return khrBundle.tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(qLower) ||
        khrBundle.reciter.name.toLowerCase().includes(qLower) ||
        'khadim hussain rizvi'.includes(qLower)
    );
  };

  const mergeKhrIfOffsetZero = (base: Track[]): Track[] => {
    if (offset > 0) return base;
    const extra = getLocalKhrMatches();
    if (extra.length === 0) return base;
    const seen = new Set(base.map((t) => (t.audio_320k_url || t.id).toLowerCase()));
    const fresh = extra.filter((t) => !seen.has((t.audio_320k_url || t.id).toLowerCase()));
    return [...fresh.slice(0, 20), ...base];
  };

  // Tier 1: Fast PostgreSQL RPC
  try {
    const { data, error } = await supabase.rpc('search_tracks_paginated', {
      p_query: cleanQuery,
      p_category_slug:
        params.categorySlug && params.categorySlug !== 'all'
          ? params.categorySlug
          : null,
      p_reciter_id: params.reciterId || null,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    const tracks = mergeKhrIfOffsetZero(
      rows
        .map((r: any) => sanitizeTrack(r, recitersById, categoriesById))
        .filter((t) => passesModerationRules(t, rules))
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

      const { data, error } = await qb;
      if (!error && Array.isArray(data)) {
        const tracks = mergeKhrIfOffsetZero(
          data
            .map((r: any) => sanitizeTrack(r, recitersById, categoriesById))
            .filter((t) => passesModerationRules(t, rules))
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
    const { data, error } = await supabase.rpc('search_books_paginated', {
      p_query: cleanQuery,
      p_subject: cleanSubject,
      p_language: cleanLang,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    return {
      books: rows.map((b: any) => sanitizeBook(b, authorsById)),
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

      const { data, error } = await qb;
      if (!error && Array.isArray(data)) {
        return {
          books: data.map((b: any) => sanitizeBook(b, authorsById)),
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

  const khrBundle = buildKhadimRizviBundle(snapshot?.categories || []);
  if (
    clean.toLowerCase() === khrBundle.reciter.slug ||
    clean === khrBundle.reciter.id
  ) {
    return khrBundle.reciter;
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

  const khrBundle = buildKhadimRizviBundle(snapshot?.categories || []);
  const khrMatch = khrBundle.tracks.find(
    (t) => t.id === clean || KHR_DATA.tracks.some((k) => k.id === t.id && k.slug === clean)
  );
  if (khrMatch) return khrMatch;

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

  const { error } = await supabase.from('content_reports').insert({
    track_id: safeTrackId,
    track_title: safeTitle,
    reason: safeReason,
    details: safeDetails,
    reporter_email: safeEmail,
  });
  if (error) throw error;
}

