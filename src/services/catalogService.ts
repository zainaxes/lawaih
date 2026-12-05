import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabaseClient';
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

const CACHE_KEY = 'lawaih_remote_catalog_v3';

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
  if (!val) return fallback;
  return (
    val
      .replace(/https?:\/\/\S+/gi, '')
      .replace(
        /\b(archive\.org|mp3quran\.net|quranicaudio\.com|islamic\.network|r2\.dev)\b/gi,
        ''
      )
      .replace(/\s+/g, ' ')
      .trim() || fallback
  );
}

function sanitizeTrack(
  raw: any,
  recitersById: Map<string, Reciter>,
  categoriesById: Map<string, Category>
): Track {
  const reciter =
    raw.reciter ||
    recitersById.get(raw.reciter_id) ||
    (raw.reciter_name
      ? {
          id: raw.reciter_id,
          name: raw.reciter_name,
          slug: raw.reciter_slug || '',
          avatar_url: raw.reciter_avatar_url || null,
          verified_badge: Boolean(raw.reciter_verified ?? true),
          monthly_listeners_display: raw.reciter_listeners || '150K monthly listeners',
        }
      : null);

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

  return {
    id: raw.id,
    title: cleanLabel(raw.title, 'Untitled Recitation'),
    reciter_id: raw.reciter_id,
    category_id: raw.category_id,
    genre_tags: Array.isArray(raw.genre_tags) ? raw.genre_tags : [],
    album_or_collection: cleanLabel(raw.album_or_collection, 'Lawaih Essentials'),
    cover_url: raw.cover_url || null,
    audio_64k_url: raw.audio_64k_url || null,
    audio_320k_url: raw.audio_320k_url || raw.audio_64k_url || null,
    video_480p_url: raw.video_480p_url || null,
    video_720p_url: raw.video_720p_url || null,
    duration_sec: Number(raw.duration_sec) || 240,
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
  const author =
    raw.author ||
    authorsById.get(raw.author_id) ||
    (raw.author_name
      ? {
          id: raw.author_id,
          name: raw.author_name,
          slug: raw.author_slug || '',
          era: (raw.author_era === 'Modern' ? 'Modern' : 'Classical') as 'Classical' | 'Modern',
          avatar_url: raw.author_avatar_url || null,
          is_verified_sunni: true,
        }
      : null);

  return {
    id: raw.id,
    title: cleanLabel(raw.title, 'Sunni Manuscript'),
    author_id: raw.author_id,
    language: raw.language || 'Urdu',
    category: raw.category || 'Aqidah & Kalam',
    cover_url: raw.cover_url || null,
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
  const reciters: Reciter[] = recRes.data || [];
  const authors: Author[] = authorsRes.data || [];

  const categoriesById = new Map(categories.map((c) => [c.id, c]));
  const recitersById = new Map(reciters.map((r) => [r.id, r]));
  const authorsById = new Map(authors.map((a) => [a.id, a]));

  const tracks: Track[] = (trackRes.data || [])
    .map((t: any) => sanitizeTrack(t, recitersById, categoriesById))
    .filter((t) => passesModerationRules(t, moderationRules));

  const books: Book[] = (booksRes.data || []).map((b: any) =>
    sanitizeBook(b, authorsById)
  );

  const liveStreams: LiveStream[] = liveRes.data || [];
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

export async function searchTracksPaginated(params: {
  query?: string;
  categorySlug?: string | null;
  reciterId?: string | null;
  limit?: number;
  offset?: number;
  snapshot?: CatalogSnapshot | null;
}): Promise<{ tracks: Track[]; hasMore: boolean }> {
  const limit = params.limit ?? 30;
  const offset = params.offset ?? 0;
  const rules = params.snapshot?.moderationRules || [];
  const categoriesById = new Map(
    (params.snapshot?.categories || []).map((c) => [c.id, c])
  );
  const recitersById = new Map(
    (params.snapshot?.reciters || []).map((r) => [r.id, r])
  );

  try {
    const { data, error } = await supabase.rpc('search_tracks_paginated', {
      p_query: params.query || '',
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
    const tracks = rows
      .map((r: any) => sanitizeTrack(r, recitersById, categoriesById))
      .filter((t) => passesModerationRules(t, rules));
    return {
      tracks,
      hasMore: rows.length >= limit,
    };
  } catch {
    if (!params.snapshot) return { tracks: [], hasMore: false };
    const local = searchCatalogLocal(
      params.snapshot,
      params.query || '',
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
  const { error } = await supabase.from('content_reports').insert({
    track_id: payload.trackId || null,
    track_title: payload.trackTitle || null,
    reason: payload.reason,
    details: payload.details || null,
    reporter_email: payload.reporterEmail || null,
  });
  if (error) throw error;
}

export async function fetchArticleCategories(): Promise<import('../types/catalog').ArticleCategory[]> {
  try {
    const { data, error } = await supabase
      .from('article_categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (!error && data && data.length > 0) {
      return data as import('../types/catalog').ArticleCategory[];
    }
  } catch {
    // Fallback to local catalog before cloud push
  }

  const localCatalog = require('../../data/alahazrat_articles_catalog.json');
  const cats = (localCatalog?.categories || []) as any[];
  const byId = new Map<number, string>(cats.map((c) => [c.id, c.slug]));
  return cats.map((c, idx) => ({
    id: c.id,
    source_id: c.id,
    name: c.name,
    slug: c.slug,
    parent_slug: c.parent_id ? byId.get(c.parent_id) || null : null,
    article_count: c.count ?? 0,
    sort_order: idx,
    is_active: true,
  }));
}

export async function fetchArticles(categorySlug?: string): Promise<import('../types/catalog').Article[]> {
  try {
    let query = supabase
      .from('articles')
      .select('*')
      .eq('is_verified_sunni', true)
      .order('published_at', { ascending: false });
    if (categorySlug && categorySlug !== 'all') {
      query = query.contains('category_slugs', [categorySlug]);
    }
    const { data, error } = await query;
    if (!error && data && data.length > 0) {
      return data as import('../types/catalog').Article[];
    }
  } catch {
    // Fallback to local catalog before cloud push
  }

  const localCatalog = require('../../data/alahazrat_articles_catalog.json');
  const items = (localCatalog?.articles || []) as any[];
  const mapped: import('../types/catalog').Article[] = items.map((a) => ({
    id: String(a.id),
    source_id: a.id,
    title: a.title,
    slug: a.slug,
    url: a.url,
    category_slugs: a.category_slugs || ['uncategorized'],
    category_names: a.category_names || ['Uncategorized'],
    excerpt: a.excerpt || '',
    content_html: a.content_html || '',
    published_at: a.published_at || null,
    is_featured: false,
    is_verified_sunni: true,
  }));
  if (categorySlug && categorySlug !== 'all') {
    return mapped.filter((a) => a.category_slugs.includes(categorySlug));
  }
  return mapped;
}
