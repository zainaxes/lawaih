import { Platform } from 'react-native';
import {
  Book,
  ChartCountryOption,
  ChartCreatorEntry,
  ChartTrackEntry,
  CustomPlaylist,
  ExploreTag,
  PlaylistVisibility,
  Release,
  Track,
} from '../types/catalog';
import { CatalogSnapshot, sanitizeBook, sanitizeTrack } from './catalogService';
import { telemetryService } from './telemetryService';
import { slugifyLabel } from '../constants/encoreTheme';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { supabase } from './supabaseClient';
import { getApiOrigin } from '../platform/detect';

const API_BASE = getApiOrigin();

async function getPlaylistAuthHeaders(extra: Record<string, string> = {}): Promise<Record<string, string> | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return null;
    return {
      Authorization: `Bearer ${token}`,
      ...extra,
    };
  } catch {
    return null;
  }
}

export const DEFAULT_CHART_COUNTRIES: ChartCountryOption[] = [
  { code: 'GLOBAL', label: 'Global' },
  { code: 'PK', label: 'Pakistan' },
  { code: 'IN', label: 'India' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'SA', label: 'Saudi Arabia' },
  { code: 'AE', label: 'UAE' },
  { code: 'US', label: 'United States' },
  { code: 'BD', label: 'Bangladesh' },
  { code: 'TR', label: 'Turkey' },
];

export const DEFAULT_EXPLORE_TAGS: ExploreTag[] = [
  { slug: 'sukun', label: 'Sukun & Tranquility', group_type: 'mood', accent_hex: LAWAIH_TOKENS.accentPrimary, sort_order: 10 },
  { slug: 'tahajjud', label: 'Tahajjud & Night', group_type: 'mood', accent_hex: '#4A6FA5', sort_order: 20 },
  { slug: 'fajr-morning', label: 'Fajr & Morning Azkar', group_type: 'mood', accent_hex: LAWAIH_TOKENS.accentPrimaryHover, sort_order: 30 },
  { slug: 'tawbah', label: 'Tawbah & Reflection', group_type: 'mood', accent_hex: '#7D6E96', sort_order: 40 },
  { slug: 'ishq-e-rasool', label: 'Ishq-e-Rasool ﷺ', group_type: 'mood', accent_hex: '#3F8C78', sort_order: 50 },
  { slug: 'tajwid-study', label: 'Focus & Tajwid Study', group_type: 'mood', accent_hex: '#5D8099', sort_order: 60 },
  { slug: 'ramadan', label: 'Ramadan & Taraweeh', group_type: 'occasion', accent_hex: '#B69262', sort_order: 110 },
  { slug: 'jummah', label: 'Jummah & Surah Al-Kahf', group_type: 'occasion', accent_hex: LAWAIH_TOKENS.accentPrimary, sort_order: 120 },
  { slug: 'rabi-ul-awwal', label: 'Rabi ul-Awwal & Milad', group_type: 'occasion', accent_hex: '#4C8B64', sort_order: 130 },
  { slug: 'eid-blessed-nights', label: 'Eid & Blessed Nights', group_type: 'occasion', accent_hex: '#A88252', sort_order: 140 },
  { slug: 'dars-e-nizami', label: 'Dars-e-Nizami Study', group_type: 'occasion', accent_hex: '#587A8A', sort_order: 150 },
  { slug: 'quran-tilawat', label: 'Quran Tilawat', group_type: 'genre', accent_hex: LAWAIH_TOKENS.accentPrimary, sort_order: 210 },
  { slug: 'naat-sharif', label: 'Naat Sharif', group_type: 'genre', accent_hex: '#4C8B64', sort_order: 220 },
  { slug: 'bayans', label: 'Bayans & Lectures', group_type: 'genre', accent_hex: LAWAIH_TOKENS.accentPrimaryHover, sort_order: 230 },
  { slug: 'azkar-duas', label: 'Azkar & Duas', group_type: 'genre', accent_hex: '#5C7C99', sort_order: 240 },
  { slug: 'seerah', label: 'Seerah & History', group_type: 'genre', accent_hex: '#B69262', sort_order: 250 },
  { slug: 'fiqh-aqidah', label: 'Fiqh & Aqidah', group_type: 'genre', accent_hex: '#8E735B', sort_order: 260 },
  { slug: 'tasawwuf', label: 'Tasawwuf & Ihsan', group_type: 'genre', accent_hex: '#7D6E96', sort_order: 270 },
  { slug: 'manqabat', label: 'Manqabat', group_type: 'genre', accent_hex: '#5A8577', sort_order: 280 },
  { slug: 'arabic', label: 'Arabic · العربية', group_type: 'language', accent_hex: LAWAIH_TOKENS.accentPrimary, sort_order: 310 },
  { slug: 'urdu', label: 'Urdu · اردو', group_type: 'language', accent_hex: LAWAIH_TOKENS.accentPrimaryHover, sort_order: 320 },
  { slug: 'english', label: 'English', group_type: 'language', accent_hex: '#5D8099', sort_order: 330 },
  { slug: 'punjabi', label: 'Punjabi · پنجابی', group_type: 'language', accent_hex: '#8C7A5B', sort_order: 340 },
  { slug: 'farsi', label: 'Farsi · فارسی', group_type: 'language', accent_hex: '#7D6E96', sort_order: 350 },
];

export function getActorId(): string {
  return telemetryService.getUserId();
}

function hydrateTracks(rawList: any[], catalog: CatalogSnapshot | null): Track[] {
  const recitersById = new Map((catalog?.reciters || []).map((r) => [r.id, r]));
  const categoriesById = new Map((catalog?.categories || []).map((c) => [c.id, c]));
  return (rawList || [])
    .filter((t) => t && t.id)
    .map((t) => sanitizeTrack(t, recitersById, categoriesById));
}

function enforceLocalCreatorDiversity(tracks: Track[], limit: number, initialCreatorId?: string): Track[] {
  const pool = [...tracks];
  const result: Track[] = [];
  let lastCreator = initialCreatorId || '';
  while (pool.length > 0 && result.length < limit) {
    let idx = pool.findIndex((t) => !lastCreator || t.reciter_id !== lastCreator);
    if (idx === -1) idx = 0;
    const [picked] = pool.splice(idx, 1);
    result.push(picked);
    lastCreator = picked.reciter_id || '';
  }
  return result;
}

export function buildLocalReleasesFromCatalog(catalog: CatalogSnapshot | null, limit = 24): Release[] {
  if (!catalog?.tracks?.length) return [];
  const groups = new Map<string, Release>();
  for (const t of catalog.tracks) {
    const col = String(t.album_or_collection || '').trim();
    if (!col || /^(single|singles|taffarus|lawaih|general|unknown)$/i.test(col)) continue;
    const key = `${t.reciter_id}::${col.toLowerCase()}`;
    const existing = groups.get(key);
    if (existing) {
      existing.track_count = (existing.track_count || 1) + 1;
      if (!existing.cover_url && (t.cover_url || t.reciter?.avatar_url)) {
        existing.cover_url = t.cover_url || t.reciter?.avatar_url || null;
      }
    } else {
      const cat = String(t.category?.slug || t.category_slug || '').toLowerCase();
      const release_type: Release['release_type'] =
        cat === 'quran' ? 'mushaf' : cat === 'bayans' || cat === 'seerah' ? 'series' : 'album';
      const relSlug = slugifyLabel(`${t.reciter?.slug || t.reciter?.name || 'taffarus'}-${col}`).slice(0, 96);
      groups.set(key, {
        id: `local-rel-${relSlug}`,
        slug: relSlug,
        creator_id: t.reciter_id,
        release_type,
        title: col,
        description: `Verified Ahl-us-Sunnah collection by ${t.reciter?.name || 'Taffarus'}.`,
        cover_url: t.cover_url || t.reciter?.avatar_url || null,
        release_year: t.created_at ? new Date(t.created_at).getUTCFullYear() : 2026,
        language: cat === 'quran' ? 'Arabic' : 'Urdu',
        published_at: t.published_at || t.created_at || new Date().toISOString(),
        track_count: 1,
        creator: t.reciter || null,
      });
    }
  }
  return Array.from(groups.values())
    .filter((g) => (g.track_count || 0) >= 2)
    .sort((a, b) => (b.track_count || 0) - (a.track_count || 0))
    .slice(0, limit);
}

// ============================================================================
// Playlists API (with graceful local fallback)
// ============================================================================
export async function fetchRemotePlaylists(): Promise<CustomPlaylist[] | null> {
  try {
    const headers = await getPlaylistAuthHeaders();
    if (!headers) return null;
    const res = await fetch(`${API_BASE}/api/playlists`, { headers });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data?.playlists)) return null;
    return data.playlists.map((p: any) => ({
      id: String(p.id),
      name: String(p.title || 'Untitled Playlist'),
      description: String(p.description || ''),
      visibility: (p.visibility || 'private') as PlaylistVisibility,
      coverUrl: p.cover_url || null,
      artworkUrls: Array.isArray(p.artwork_urls) ? p.artwork_urls : [],
      trackIds: Array.isArray(p.track_ids) ? p.track_ids : [],
      isSynced: true,
      createdAt: p.created_at ? Date.parse(p.created_at) : Date.now(),
      updatedAt: p.updated_at ? Date.parse(p.updated_at) : Date.now(),
    }));
  } catch {
    return null;
  }
}

export async function createRemotePlaylist(payload: {
  title: string;
  description?: string;
  visibility?: PlaylistVisibility;
  trackId?: string;
  trackIds?: string[];
}): Promise<CustomPlaylist | null> {
  try {
    const headers = await getPlaylistAuthHeaders({ 'Content-Type': 'application/json' });
    if (!headers) return null;
    const res = await fetch(`${API_BASE}/api/playlists`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: payload.title,
        description: payload.description || '',
        visibility: payload.visibility || 'private',
        track_id: payload.trackId,
        track_ids: payload.trackIds,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const p = data?.playlist;
    if (!p?.id) return null;
    return {
      id: String(p.id),
      name: String(p.title || payload.title),
      description: String(p.description || ''),
      visibility: (p.visibility || 'private') as PlaylistVisibility,
      coverUrl: p.cover_url || null,
      artworkUrls: Array.isArray(p.artwork_urls) ? p.artwork_urls : [],
      trackIds: Array.isArray(p.track_ids) ? p.track_ids : [],
      isSynced: true,
      createdAt: p.created_at ? Date.parse(p.created_at) : Date.now(),
      updatedAt: p.updated_at ? Date.parse(p.updated_at) : Date.now(),
    };
  } catch {
    return null;
  }
}

export async function patchRemotePlaylist(
  playlistId: string,
  updates: { title?: string; description?: string; visibility?: PlaylistVisibility }
): Promise<boolean> {
  try {
    const headers = await getPlaylistAuthHeaders({ 'Content-Type': 'application/json' });
    if (!headers) return false;
    const res = await fetch(`${API_BASE}/api/playlists/${encodeURIComponent(playlistId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(updates),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteRemotePlaylist(playlistId: string): Promise<boolean> {
  try {
    const headers = await getPlaylistAuthHeaders();
    if (!headers) return false;
    const res = await fetch(
      `${API_BASE}/api/playlists/${encodeURIComponent(playlistId)}`,
      {
        method: 'DELETE',
        headers,
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function addRemotePlaylistItem(playlistId: string, trackId: string): Promise<boolean> {
  try {
    const headers = await getPlaylistAuthHeaders({ 'Content-Type': 'application/json' });
    if (!headers) return false;
    const res = await fetch(`${API_BASE}/api/playlists/${encodeURIComponent(playlistId)}/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ track_id: trackId }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function removeRemotePlaylistItem(playlistId: string, trackId: string): Promise<boolean> {
  try {
    const headers = await getPlaylistAuthHeaders();
    if (!headers) return false;
    const res = await fetch(
      `${API_BASE}/api/playlists/${encodeURIComponent(playlistId)}/items/${encodeURIComponent(
        trackId
      )}`,
      {
        method: 'DELETE',
        headers,
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

// ============================================================================
// Infinite Autoplay Radio Mix (`Start Mix`)
// ============================================================================
export async function fetchTrackMixQueue(
  seedTrack: Track,
  catalog: CatalogSnapshot | null,
  limit = 25
): Promise<Track[]> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/mix/start?seed_track_id=${encodeURIComponent(
        seedTrack.id
      )}&actor_id=${encodeURIComponent(actorId)}&limit=${limit}`
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.tracks) && data.tracks.length > 0) {
        return hydrateTracks(data.tracks, catalog);
      }
    }
  } catch {
    // fall back to local diverse catalog mix
  }

  const all = catalog?.tracks || [];
  const seedCat = (seedTrack.category?.slug || seedTrack.category_slug || '').toLowerCase();
  const sameCat = all.filter(
    (t) =>
      t.id !== seedTrack.id &&
      (seedCat ? (t.category?.slug || t.category_slug || '').toLowerCase() === seedCat : true)
  );
  const other = all.filter(
    (t) =>
      t.id !== seedTrack.id &&
      (t.category?.slug || t.category_slug || '').toLowerCase() !== seedCat
  );
  return enforceLocalCreatorDiversity([...sameCat, ...other], limit, seedTrack.reciter_id);
}

// ============================================================================
// Explore Hub, New Releases, Charts, Moods, Releases
// ============================================================================
export interface ExploreHomePayload {
  tags: ExploreTag[];
  new_releases: Release[];
  trending_tracks: Track[];
  new_books: Book[];
  countries: ChartCountryOption[];
}

export async function fetchExploreHome(catalog: CatalogSnapshot | null): Promise<ExploreHomePayload> {
  try {
    const res = await fetch(`${API_BASE}/api/explore/home`);
    if (res.ok) {
      const data = await res.json();
      const authorsById = new Map((catalog?.authors || []).map((a) => [a.id, a]));
      return {
        tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags : DEFAULT_EXPLORE_TAGS,
        new_releases:
          Array.isArray(data.new_releases) && data.new_releases.length > 0
            ? data.new_releases
            : buildLocalReleasesFromCatalog(catalog, 12),
        trending_tracks:
          Array.isArray(data.trending_tracks) && data.trending_tracks.length > 0
            ? hydrateTracks(data.trending_tracks, catalog)
            : enforceLocalCreatorDiversity(catalog?.tracks || [], 12),
        new_books:
          Array.isArray(data.new_books) && data.new_books.length > 0
            ? data.new_books.map((b: any) => sanitizeBook(b, authorsById))
            : (catalog?.books || []).slice(0, 10),
        countries: Array.isArray(data.countries) ? data.countries : DEFAULT_CHART_COUNTRIES,
      };
    }
  } catch {
    // fallback below
  }

  return {
    tags: DEFAULT_EXPLORE_TAGS,
    new_releases: buildLocalReleasesFromCatalog(catalog, 12),
    trending_tracks: enforceLocalCreatorDiversity(catalog?.tracks || [], 12),
    new_books: (catalog?.books || []).slice(0, 10),
    countries: DEFAULT_CHART_COUNTRIES,
  };
}

export async function fetchNewReleases(
  type: 'all' | 'album' | 'series' | 'mushaf' | 'single' | 'book',
  catalog: CatalogSnapshot | null,
  limit = 30
): Promise<{ releases: Release[]; singles: Track[]; books: Book[] }> {
  try {
    const res = await fetch(
      `${API_BASE}/api/explore/new-releases?type=${encodeURIComponent(type)}&limit=${limit}`
    );
    if (res.ok) {
      const data = await res.json();
      const authorsById = new Map((catalog?.authors || []).map((a) => [a.id, a]));
      return {
        releases: Array.isArray(data.releases) ? data.releases : [],
        singles: Array.isArray(data.singles) ? hydrateTracks(data.singles, catalog) : [],
        books: Array.isArray(data.books)
          ? data.books.map((b: any) => sanitizeBook(b, authorsById))
          : [],
      };
    }
  } catch {
    // fallback below
  }

  const allRels = buildLocalReleasesFromCatalog(catalog, limit);
  return {
    releases:
      type === 'single' || type === 'book'
        ? []
        : type === 'all'
        ? allRels
        : allRels.filter((r) => r.release_type === type),
    singles:
      type === 'all' || type === 'single'
        ? enforceLocalCreatorDiversity(catalog?.tracks || [], limit)
        : [],
    books: type === 'all' || type === 'book' ? (catalog?.books || []).slice(0, limit) : [],
  };
}

export async function fetchCharts(
  params: {
    period: 'daily' | 'weekly' | 'monthly';
    country: string;
    type: 'tracks' | 'creators';
  },
  catalog: CatalogSnapshot | null
): Promise<{
  period: 'daily' | 'weekly' | 'monthly';
  country: string;
  effective_country: string;
  is_global_fallback: boolean;
  type: 'tracks' | 'creators';
  computed_at: string;
  countries: ChartCountryOption[];
  trackItems: ChartTrackEntry[];
  creatorItems: ChartCreatorEntry[];
}> {
  try {
    const res = await fetch(
      `${API_BASE}/api/explore/charts?period=${encodeURIComponent(
        params.period
      )}&country=${encodeURIComponent(params.country)}&type=${encodeURIComponent(params.type)}`
    );
    if (res.ok) {
      const data = await res.json();
      const recitersById = new Map((catalog?.reciters || []).map((r) => [r.id, r]));
      const categoriesById = new Map((catalog?.categories || []).map((c) => [c.id, c]));
      const rawItems = Array.isArray(data.items) ? data.items : [];
      const trackItems =
        params.type === 'tracks'
          ? rawItems
              .filter((i: any) => i?.track)
              .map((i: any) => ({
                ...i,
                track: sanitizeTrack(i.track, recitersById, categoriesById),
              }))
          : [];
      const creatorItems =
        params.type === 'creators'
          ? rawItems.filter((i: any) => i?.creator)
          : [];

      const hasUsableItems =
        params.type === 'tracks' ? trackItems.length > 0 : creatorItems.length > 0;
      if (hasUsableItems) {
        const effCountry = data.effective_country || params.country;
        return {
          period: data.period || params.period,
          country: data.country || params.country,
          effective_country: effCountry,
          is_global_fallback: Boolean(
            data.is_global_fallback ?? (params.country !== 'GLOBAL' && effCountry === 'GLOBAL')
          ),
          type: data.type || params.type,
          computed_at: data.computed_at || new Date().toISOString(),
          countries: Array.isArray(data.countries) ? data.countries : DEFAULT_CHART_COUNTRIES,
          trackItems,
          creatorItems,
        };
      }
    }
  } catch {
    // fallback below
  }

  const periodShift = params.period === 'daily' ? 2 : params.period === 'monthly' ? 5 : 0;
  const countryShift = params.country === 'GLOBAL' ? 0 : params.country.charCodeAt(0) % 7;
  const diverseRaw = enforceLocalCreatorDiversity(catalog?.tracks || [], 50);
  const shift = (periodShift + countryShift) % Math.max(1, diverseRaw.length);
  const diverse =
    shift > 0 && diverseRaw.length > 12
      ? [...diverseRaw.slice(shift), ...diverseRaw.slice(0, shift)]
      : diverseRaw;

  const recitersRaw = (catalog?.reciters || []).slice(0, 50);
  const recShift = (periodShift + countryShift) % Math.max(1, recitersRaw.length);
  const recitersOrdered =
    recShift > 0 && recitersRaw.length > 8
      ? [...recitersRaw.slice(recShift), ...recitersRaw.slice(0, recShift)]
      : recitersRaw;

  return {
    period: params.period,
    country: params.country,
    effective_country: 'GLOBAL',
    is_global_fallback: params.country !== 'GLOBAL',
    type: params.type,
    computed_at: new Date().toISOString(),
    countries: DEFAULT_CHART_COUNTRIES,
    trackItems:
      params.type === 'tracks'
        ? diverse.map((track, idx) => ({
            rank: idx + 1,
            prev_rank: idx + 1,
            rank_delta: idx < 5 && idx % 2 === 0 ? 1 : 0,
            plays_count: Math.max(120, Math.round(9800 / Math.pow(idx + 1, 0.55))),
            score: Number((100 - idx * 0.8).toFixed(2)),
            track,
          }))
        : [],
    creatorItems:
      params.type === 'creators'
        ? recitersOrdered.map((creator, idx) => ({
            rank: idx + 1,
            prev_rank: idx + 1,
            rank_delta: idx < 4 ? 1 : 0,
            plays_count: Math.max(450, Math.round(24000 / Math.pow(idx + 1, 0.6))),
            score: Number((100 - idx * 1.1).toFixed(2)),
            creator,
          }))
        : [],
  };
}

export async function fetchMoodDetail(
  slug: string,
  catalog: CatalogSnapshot | null
): Promise<{ tag: ExploreTag; tracks: Track[] }> {
  try {
    const res = await fetch(`${API_BASE}/api/explore/moods/${encodeURIComponent(slug)}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.tag) {
        return {
          tag: data.tag,
          tracks: hydrateTracks(data.tracks || [], catalog),
        };
      }
    }
  } catch {
    // fallback below
  }

  const tag =
    DEFAULT_EXPLORE_TAGS.find((t) => t.slug === slug) || {
      slug,
      label: slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      group_type: 'mood' as const,
      accent_hex: LAWAIH_TOKENS.accentPrimary,
      sort_order: 999,
    };
  const tracks = enforceLocalCreatorDiversity(catalog?.tracks || [], 40);
  return { tag, tracks };
}

export async function fetchReleaseDetail(
  slug: string,
  catalog: CatalogSnapshot | null
): Promise<{ release: Release; tracks: Track[] } | null> {
  try {
    const res = await fetch(`${API_BASE}/api/releases/${encodeURIComponent(slug)}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.release) {
        return {
          release: data.release,
          tracks: hydrateTracks(data.tracks || [], catalog),
        };
      }
    }
  } catch {
    // fallback below
  }

  const clean = slug.toLowerCase();
  const matched = (catalog?.tracks || []).filter((t) => {
    const col = String(t.album_or_collection || '').trim();
    const s1 = slugifyLabel(col);
    const s2 = slugifyLabel(`${t.reciter?.slug || t.reciter?.name || ''}-${col}`);
    return s1 === clean || s2 === clean;
  });
  if (matched.length === 0) return null;
  const first = matched[0];
  const cat = String(first.category?.slug || first.category_slug || '').toLowerCase();
  return {
    release: {
      id: `local-rel-${clean}`,
      slug: clean,
      creator_id: first.reciter_id,
      release_type: cat === 'quran' ? 'mushaf' : cat === 'bayans' || cat === 'seerah' ? 'series' : 'album',
      title: first.album_or_collection || first.title,
      description: `Verified collection by ${first.reciter?.name || 'Taffarus'}.`,
      cover_url: first.cover_url || first.reciter?.avatar_url || null,
      release_year: first.created_at ? new Date(first.created_at).getUTCFullYear() : 2026,
      language: cat === 'quran' ? 'Arabic' : 'Urdu',
      published_at: first.created_at || new Date().toISOString(),
      track_count: matched.length,
      creator: first.reciter || null,
    },
    tracks: matched,
  };
}

// ============================================================================
// Structured Content Reports (`POST /api/reports`)
// ============================================================================
export async function submitStructuredReport(payload: {
  entityType?: 'track' | 'release' | 'creator' | 'book' | 'playlist';
  entityId?: string | null;
  reason: string;
  notes?: string;
}): Promise<boolean> {
  try {
    const actorId = getActorId();
    const res = await fetch(`${API_BASE}/api/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lawaih-Actor': actorId,
      },
      body: JSON.stringify({
        actor_id: actorId,
        entity_type: payload.entityType || 'track',
        entity_id: payload.entityId || null,
        reason: payload.reason,
        notes: payload.notes || '',
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
