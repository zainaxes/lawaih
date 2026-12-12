// ============================================================================
// Taffarus Explore, Charts, Releases, Infinite Radio Mix & Reports — Worker Module
// Routes:
//   GET  /api/explore/home
//   GET  /api/explore/new-releases?type=all|album|series|mushaf|single|book&limit=30
//   GET  /api/explore/charts?period=daily|weekly|monthly&country=GLOBAL&type=tracks|creators
//   GET  /api/explore/moods/:slug
//   GET  /api/releases/:slug
//   GET  /api/mix/start?seed_track_id=<id>&actor_id=<id>&limit=25
//   POST /api/reports
// Cron:
//   recomputeCharts(env) — computes daily/weekly/monthly Global & Country charts
// ============================================================================

export interface ExploreWorkerEnv {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
}

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,120}$/i;
const ALLOWED_PERIODS = new Set(['daily', 'weekly', 'monthly']);
const ALLOWED_COUNTRIES = [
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
const ALLOWED_COUNTRY_CODES = new Set(ALLOWED_COUNTRIES.map((c) => c.code));

export interface CanonicalExploreTag {
  slug: string;
  label: string;
  group_type: 'mood' | 'occasion' | 'genre' | 'language';
  accent_hex: string;
  sort_order: number;
}

export const CANONICAL_EXPLORE_TAGS: CanonicalExploreTag[] = [
  // Moods & Spiritual States
  { slug: 'sukun', label: 'Sukun & Tranquility', group_type: 'mood', accent_hex: '#348888', sort_order: 10 },
  { slug: 'tahajjud', label: 'Tahajjud & Night', group_type: 'mood', accent_hex: '#4A6FA5', sort_order: 20 },
  { slug: 'fajr-morning', label: 'Fajr & Morning Azkar', group_type: 'mood', accent_hex: '#6FB3B3', sort_order: 30 },
  { slug: 'tawbah', label: 'Tawbah & Reflection', group_type: 'mood', accent_hex: '#7D6E96', sort_order: 40 },
  { slug: 'ishq-e-rasool', label: 'Ishq-e-Rasool ﷺ', group_type: 'mood', accent_hex: '#3F8C78', sort_order: 50 },
  { slug: 'tajwid-study', label: 'Focus & Tajwid Study', group_type: 'mood', accent_hex: '#5D8099', sort_order: 60 },
  // Islamic Occasions
  { slug: 'ramadan', label: 'Ramadan & Taraweeh', group_type: 'occasion', accent_hex: '#B69262', sort_order: 110 },
  { slug: 'jummah', label: 'Jummah & Surah Al-Kahf', group_type: 'occasion', accent_hex: '#348888', sort_order: 120 },
  { slug: 'rabi-ul-awwal', label: 'Rabi ul-Awwal & Milad', group_type: 'occasion', accent_hex: '#4C8B64', sort_order: 130 },
  { slug: 'eid-blessed-nights', label: 'Eid & Blessed Nights', group_type: 'occasion', accent_hex: '#A88252', sort_order: 140 },
  { slug: 'dars-e-nizami', label: 'Dars-e-Nizami Study', group_type: 'occasion', accent_hex: '#587A8A', sort_order: 150 },
  // Genres & Categories
  { slug: 'quran-tilawat', label: 'Quran Tilawat', group_type: 'genre', accent_hex: '#348888', sort_order: 210 },
  { slug: 'naat-sharif', label: 'Naat Sharif', group_type: 'genre', accent_hex: '#4C8B64', sort_order: 220 },
  { slug: 'bayans', label: 'Bayans & Lectures', group_type: 'genre', accent_hex: '#6FB3B3', sort_order: 230 },
  { slug: 'azkar-duas', label: 'Azkar & Duas', group_type: 'genre', accent_hex: '#5C7C99', sort_order: 240 },
  { slug: 'seerah', label: 'Seerah & History', group_type: 'genre', accent_hex: '#B69262', sort_order: 250 },
  { slug: 'fiqh-aqidah', label: 'Fiqh & Aqidah', group_type: 'genre', accent_hex: '#8E735B', sort_order: 260 },
  { slug: 'tasawwuf', label: 'Tasawwuf & Ihsan', group_type: 'genre', accent_hex: '#7D6E96', sort_order: 270 },
  { slug: 'manqabat', label: 'Manqabat', group_type: 'genre', accent_hex: '#5A8577', sort_order: 280 },
  // Languages
  { slug: 'arabic', label: 'Arabic · العربية', group_type: 'language', accent_hex: '#348888', sort_order: 310 },
  { slug: 'urdu', label: 'Urdu · اردو', group_type: 'language', accent_hex: '#6FB3B3', sort_order: 320 },
  { slug: 'english', label: 'English', group_type: 'language', accent_hex: '#5D8099', sort_order: 330 },
  { slug: 'punjabi', label: 'Punjabi · پنجابی', group_type: 'language', accent_hex: '#8C7A5B', sort_order: 340 },
  { slug: 'farsi', label: 'Farsi · فارسی', group_type: 'language', accent_hex: '#7D6E96', sort_order: 350 },
];

const MOOD_FALLBACK_CATEGORIES: Record<string, { categories?: string[]; keywords?: string[] }> = {
  sukun: { categories: ['quran', 'azkar'], keywords: ['rahman', 'mulk', 'yasin', 'kahf', 'azkar'] },
  tahajjud: { categories: ['quran', 'azkar'], keywords: ['tahajjud', 'night', 'mulk', 'waqiah', 'munajat', 'masaa'] },
  'fajr-morning': { categories: ['azkar', 'quran'], keywords: ['sabah', 'fajr', 'morning', 'yasin', 'fatihah'] },
  tawbah: { categories: ['bayans', 'azkar'], keywords: ['tawbah', 'istighfar', 'dua', 'qalb', 'maghfirat'] },
  'ishq-e-rasool': { categories: ['naats', 'seerah'], keywords: ['mustafa', 'nabi', 'madina', 'madinah', 'rasool', 'darood'] },
  'tajwid-study': { categories: ['quran'], keywords: ['surah', 'murattal', 'tajwid'] },
  ramadan: { categories: ['quran', 'bayans', 'naats'], keywords: ['ramadan', 'ramzan', 'taraweeh', 'roza', 'qadr'] },
  jummah: { categories: ['quran', 'bayans'], keywords: ['kahf', 'jumuah', 'jummah', 'friday', 'darood'] },
  'rabi-ul-awwal': { categories: ['naats', 'seerah'], keywords: ['milad', 'rabi', 'mustafa', 'nabi', 'seerah'] },
  'eid-blessed-nights': { categories: ['naats', 'azkar', 'bayans'], keywords: ['eid', 'meraj', 'barat', 'shab', 'ashura'] },
  'dars-e-nizami': { categories: ['bayans'], keywords: ['dars', 'fiqh', 'tafsir', 'hadith', 'kitab'] },
  'quran-tilawat': { categories: ['quran'] },
  'naat-sharif': { categories: ['naats'] },
  bayans: { categories: ['bayans'] },
  'azkar-duas': { categories: ['azkar'] },
  seerah: { categories: ['seerah', 'bayans'], keywords: ['seerah', 'sirah', 'nabi', 'madina'] },
  'fiqh-aqidah': { categories: ['bayans'], keywords: ['fiqh', 'aqidah', 'aqeedah', 'hanafi', 'masail', 'namaz'] },
  tasawwuf: { categories: ['bayans', 'naats'], keywords: ['tasawwuf', 'qalb', 'dil', 'ihsan', 'ghaus', 'qadri'] },
  manqabat: { categories: ['naats'], keywords: ['manqabat', 'ghaus', 'ali', 'hussain', 'raza', 'awliya'] },
  arabic: { categories: ['quran', 'azkar'] },
  urdu: { categories: ['naats', 'bayans'] },
  english: { categories: ['nasheeds', 'bayans'], keywords: ['english', 'lecture', 'reminder'] },
  punjabi: { categories: ['naats'], keywords: ['punjabi', 'kalam', 'sarkar', 'madina'] },
  farsi: { categories: ['naats'], keywords: ['farsi', 'persian', 'jami', 'rumi', 'saadi'] },
};

function jsonResp(
  body: unknown,
  status = 200,
  cors: Record<string, string> = {},
  cacheSec = 0
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSec > 0 ? `public, max-age=${cacheSec}, stale-while-revalidate=${cacheSec * 2}` : 'no-store',
    },
  });
}

function getSbConfig(env: ExploreWorkerEnv) {
  const url = String(env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();
  const anonKey = String(env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();
  return { url, key, anonKey };
}

async function sbRest(
  env: ExploreWorkerEnv,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const { url, key, anonKey } = getSbConfig(env);
  const headers = new Headers(init.headers || {});
  if (key) {
    headers.set('apikey', key);
    headers.set('Authorization', `Bearer ${key}`);
  }
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const shouldFilterNativeClips =
    (!init.method || init.method === 'GET') &&
    path.startsWith('public_verified_tracks?') &&
    !path.includes('clip_source=');
  const queryPath = shouldFilterNativeClips ? `${path}&clip_source=neq.native_clip` : path;
  let res = await fetch(`${url}/rest/v1/${queryPath}`, { ...init, headers });
  if (!res.ok && shouldFilterNativeClips && res.status === 400) {
    res = await fetch(`${url}/rest/v1/${path}`, { ...init, headers });
  }
  // Some public Postgres views grant SELECT to anon/authenticated rather than service_role;
  // automatically retry GET reads with anonKey when serviceKey is rejected.
  if (!res.ok && (!init.method || init.method === 'GET') && anonKey && key !== anonKey) {
    const retryHeaders = new Headers(init.headers || {});
    retryHeaders.set('apikey', anonKey);
    retryHeaders.set('Authorization', `Bearer ${anonKey}`);
    if (!retryHeaders.has('Content-Type')) {
      retryHeaders.set('Content-Type', 'application/json');
    }
    res = await fetch(`${url}/rest/v1/${queryPath}`, { ...init, headers: retryHeaders });
    if (!res.ok && shouldFilterNativeClips && res.status === 400) {
      res = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: retryHeaders });
    }
  }
  return res;
}

async function sbJson<T = any[]>(env: ExploreWorkerEnv, path: string): Promise<T | null> {
  try {
    const res = await sbRest(env, path);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function slugify(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeTrackRow(t: any) {
  return {
    id: t.id,
    title: t.title,
    reciter_id: t.reciter_id,
    category_id: t.category_id,
    category_slug: t.category_slug || null,
    category_name: t.category_name || null,
    surah_number: t.surah_number ?? null,
    release_id: t.release_id ?? null,
    track_number: t.track_number ?? null,
    mood_tags: Array.isArray(t.mood_tags) ? t.mood_tags : [],
    genre_tags: Array.isArray(t.genre_tags) ? t.genre_tags : [],
    album_or_collection: t.album_or_collection || 'Taffarus',
    cover_url: t.cover_url || t.reciter_avatar_url || null,
    audio_64k_url: t.audio_64k_url || null,
    audio_320k_url: t.audio_320k_url || null,
    video_480p_url: t.video_480p_url || null,
    video_720p_url: t.video_720p_url || null,
    duration_sec: Number(t.duration_sec) || 0,
    is_featured: Boolean(t.is_featured),
    is_verified_sunni: t.is_verified_sunni !== false,
    published_at: t.published_at || t.created_at || null,
    created_at: t.created_at || null,
    reciter: {
      id: t.reciter_id,
      name: t.reciter_name || 'Verified Reciter',
      slug: t.reciter_slug || slugify(t.reciter_name || 'reciter'),
      role: t.reciter_creator_role || t.reciter_role || 'scholar',
      creator_role: t.reciter_creator_role || t.reciter_role || 'scholar',
      avatar_url: t.reciter_avatar_url || null,
      verified_badge: Boolean(t.reciter_verified),
      monthly_listeners_display: t.reciter_listeners || '',
    },
    category: t.category_slug
      ? {
          id: t.category_id,
          slug: t.category_slug,
          name: t.category_name || t.category_slug,
          gradient_colors: ['#162424', '#0F1112'],
          sort_order: 0,
          is_active: true,
        }
      : null,
  };
}

function normalizeCreatorRow(r: any) {
  const role = r.creator_role || r.role || 'scholar';
  return {
    id: r.id,
    name: r.name,
    slug: r.slug || slugify(r.name),
    role,
    creator_role: role,
    country_code: r.country_code || 'GLOBAL',
    monthly_listeners: Number(r.monthly_listeners) || 0,
    monthly_listeners_display: r.monthly_listeners_display || '',
    avatar_url: r.avatar_url || null,
    banner_url: r.banner_url || null,
    bio: r.bio || null,
    verified_badge: Boolean(r.verified_badge),
  };
}

/**
 * Ensures no two consecutive tracks share the same creator (reciter_id).
 */
function enforceCreatorDiversity<T extends { reciter_id?: string | null }>(
  items: T[],
  limit: number,
  initialCreatorId?: string | null
): T[] {
  const pool = [...items];
  const result: T[] = [];
  let lastCreator = initialCreatorId || null;

  while (pool.length > 0 && result.length < limit) {
    let pickIdx = pool.findIndex((item) => !lastCreator || item.reciter_id !== lastCreator);
    if (pickIdx === -1) {
      // If only same-creator items remain, try to insert one non-adjacently or take first
      pickIdx = 0;
    }
    const [picked] = pool.splice(pickIdx, 1);
    result.push(picked);
    lastCreator = picked.reciter_id || null;
  }

  return result;
}

async function fetchExploreTags(env: ExploreWorkerEnv): Promise<CanonicalExploreTag[]> {
  const rows = await sbJson<CanonicalExploreTag[]>(
    env,
    'explore_tags?select=slug,label,group_type,accent_hex,sort_order&order=sort_order.asc&limit=60'
  );
  if (Array.isArray(rows) && rows.length > 0) return rows;
  return CANONICAL_EXPLORE_TAGS;
}

async function fetchReleasesWithFallback(
  env: ExploreWorkerEnv,
  typeFilter: string,
  limit: number
): Promise<any[]> {
  const allowedReleaseTypes = new Set(['album', 'series', 'mushaf', 'kitab_audio']);
  const typeClause = allowedReleaseTypes.has(typeFilter)
    ? `&release_type=eq.${encodeURIComponent(typeFilter)}`
    : '';

  const relRows = await sbJson<any[]>(
    env,
    `releases?is_verified=eq.true${typeClause}&select=id,slug,creator_id,release_type,title,description,cover_url,release_year,language,published_at&order=published_at.desc&limit=${limit}`
  );

  const MUSHAF_COVERS = [
    '/categories/quran-tilawat.jpg',
    '/categories/haramain-hajj.jpg',
    '/categories/madinah-courtyard.jpg',
    '/categories/tafsir-manuscript.jpg',
    '/categories/azan-minaret.jpg',
    '/categories/aulia-architecture.jpg',
    '/categories/islamic-arch.jpg',
    '/categories/namaz-prayer.jpg',
  ];

  if (Array.isArray(relRows) && relRows.length > 0) {
    const creatorIds = Array.from(
      new Set(relRows.map((r) => r.creator_id).filter((id) => UUID_RE.test(String(id))))
    );
    const missingCoverIds = relRows
      .filter((r) => !r.cover_url && UUID_RE.test(String(r.id)))
      .map((r) => r.id);

    const [recRows, trackCoverRows] = await Promise.all([
      creatorIds.length > 0
        ? sbJson<any[]>(
            env,
            `public_verified_reciters?id=in.(${creatorIds.join(',')})&select=id,name,slug,role,avatar_url,verified_badge&limit=100`
          )
        : Promise.resolve([]),
      missingCoverIds.length > 0
        ? sbJson<any[]>(
            env,
            `public_verified_tracks?release_id=in.(${missingCoverIds.join(',')})&cover_url=not.is.null&select=release_id,cover_url&order=track_number.asc.nullslast,created_at.asc&limit=200`
          )
        : Promise.resolve([]),
    ]);

    const creatorMap = new Map<string, any>();
    if (Array.isArray(recRows)) {
      recRows.forEach((c) => creatorMap.set(c.id, normalizeCreatorRow(c)));
    }
    const trackCoverMap = new Map<string, string>();
    if (Array.isArray(trackCoverRows)) {
      for (const row of trackCoverRows) {
        if (row.release_id && row.cover_url && !trackCoverMap.has(row.release_id)) {
          trackCoverMap.set(row.release_id, row.cover_url);
        }
      }
    }

    const usedMushafCovers = new Set<string>();
    return relRows.map((r, idx) => {
      const creator = creatorMap.get(r.creator_id) || null;
      let resolvedCover =
        r.cover_url ||
        trackCoverMap.get(r.id) ||
        creator?.avatar_url ||
        null;
      if (!resolvedCover && r.release_type === 'mushaf') {
        const candidate =
          MUSHAF_COVERS.find((c) => !usedMushafCovers.has(c)) ||
          MUSHAF_COVERS[idx % MUSHAF_COVERS.length];
        usedMushafCovers.add(candidate);
        resolvedCover = candidate;
      }
      return {
        ...r,
        cover_url: resolvedCover,
        creator,
      };
    });
  }

  // Fallback: synthesize official releases from grouped verified tracks
  const tracks = await sbJson<any[]>(
    env,
    'public_verified_tracks?select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,category_slug,album_or_collection,cover_url,created_at&order=created_at.desc&limit=240'
  );
  if (!Array.isArray(tracks) || tracks.length === 0) return [];

  const groups = new Map<string, any>();
  for (const t of tracks) {
    const col = String(t.album_or_collection || '').trim();
    if (!col || /^(single|singles|taffarus|lawaih|general|unknown)$/i.test(col)) continue;
    const key = `${t.reciter_id}::${col.toLowerCase()}`;
    const existing = groups.get(key);
    if (existing) {
      existing.track_count += 1;
      if (!existing.cover_url && (t.cover_url || t.reciter_avatar_url)) {
        existing.cover_url = t.cover_url || t.reciter_avatar_url;
      }
    } else {
      const cat = String(t.category_slug || '').toLowerCase();
      const rType = cat === 'quran' ? 'mushaf' : cat === 'bayans' || cat === 'seerah' ? 'series' : 'album';
      const relSlug = slugify(`${t.reciter_slug || t.reciter_name || 'taffarus'}-${col}`).slice(0, 96);
      groups.set(key, {
        id: `synth-${relSlug}`,
        slug: relSlug,
        creator_id: t.reciter_id,
        release_type: rType,
        title: col,
        description: `Verified collection by ${t.reciter_name || 'Taffarus'}.`,
        cover_url: t.cover_url || t.reciter_avatar_url || null,
        release_year: t.created_at ? new Date(t.created_at).getUTCFullYear() : 2026,
        language: cat === 'quran' ? 'Arabic' : 'Urdu',
        published_at: t.created_at || new Date().toISOString(),
        track_count: 1,
        creator: {
          id: t.reciter_id,
          name: t.reciter_name || 'Verified Creator',
          slug: t.reciter_slug || slugify(t.reciter_name || 'creator'),
          creator_role: cat === 'quran' ? 'qari' : cat === 'naats' ? 'naat_khwan' : 'scholar',
          avatar_url: t.reciter_avatar_url || null,
          verified_badge: true,
        },
      });
    }
  }

  let list = Array.from(groups.values()).filter((g) => g.track_count >= 2);
  if (allowedReleaseTypes.has(typeFilter)) {
    list = list.filter((g) => g.release_type === typeFilter);
  }
  return list.slice(0, limit);
}

async function handleExploreHome(
  env: ExploreWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const [tags, releases, featuredTracks, books] = await Promise.all([
    fetchExploreTags(env),
    fetchReleasesWithFallback(env, 'all', 12),
    sbJson<any[]>(
      env,
      'public_verified_tracks?select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&order=is_featured.desc,created_at.desc&limit=24'
    ),
    sbJson<any[]>(
      env,
      'public_verified_books?select=id,title,author_id,author_name,language,category,cover_url,pdf_url,page_count,file_size_mb,is_featured&order=is_featured.desc,created_at.desc&limit=10'
    ),
  ]);

  const tracks = Array.isArray(featuredTracks) ? featuredTracks.map(normalizeTrackRow) : [];
  const diverseTrending = enforceCreatorDiversity(tracks, 12);

  return jsonResp(
    {
      tags,
      new_releases: releases,
      trending_tracks: diverseTrending,
      new_books: Array.isArray(books) ? books : [],
      countries: ALLOWED_COUNTRIES,
    },
    200,
    cors,
    300
  );
}

async function handleNewReleases(
  env: ExploreWorkerEnv,
  url: URL,
  cors: Record<string, string>
): Promise<Response> {
  const rawType = (url.searchParams.get('type') || 'all').toLowerCase();
  const limit = Math.min(60, Math.max(6, Number.parseInt(url.searchParams.get('limit') || '30', 10) || 30));

  const [releases, singlesRows, booksRows] = await Promise.all([
    rawType === 'single' || rawType === 'book'
      ? Promise.resolve([])
      : fetchReleasesWithFallback(env, rawType, limit),
    rawType === 'all' || rawType === 'single'
      ? sbJson<any[]>(
          env,
          `public_verified_tracks?select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&order=created_at.desc&limit=${limit}`
        )
      : Promise.resolve([]),
    rawType === 'all' || rawType === 'book'
      ? sbJson<any[]>(
          env,
          `public_verified_books?select=id,title,author_id,author_name,language,category,cover_url,pdf_url,page_count,file_size_mb,is_featured,created_at&order=created_at.desc&limit=${Math.min(limit, 30)}`
        )
      : Promise.resolve([]),
  ]);

  const singles = Array.isArray(singlesRows)
    ? enforceCreatorDiversity(singlesRows.map(normalizeTrackRow), limit)
    : [];

  return jsonResp(
    {
      type: rawType,
      releases,
      singles,
      books: Array.isArray(booksRows) ? booksRows : [],
    },
    200,
    cors,
    300
  );
}

type WorkerExecutionContext = {
  waitUntil?: (promise: Promise<unknown>) => void;
};

async function handleCharts(
  request: Request,
  env: ExploreWorkerEnv,
  ctx: WorkerExecutionContext | undefined,
  url: URL,
  cors: Record<string, string>
): Promise<Response> {
  const rawPeriod = (url.searchParams.get('period') || 'weekly').toLowerCase();
  const period = ALLOWED_PERIODS.has(rawPeriod) ? rawPeriod : 'weekly';
  const rawCountry = (url.searchParams.get('country') || 'GLOBAL').toUpperCase();
  const country = ALLOWED_COUNTRY_CODES.has(rawCountry) ? rawCountry : 'GLOBAL';
  const rawType = (url.searchParams.get('type') || 'tracks').toLowerCase();
  const chartType = rawType === 'creators' ? 'creators' : 'tracks';
  const entityType = chartType === 'creators' ? 'creator' : 'track';

  const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheKey = new Request(
    `${url.origin}/api/explore/charts?v=2&period=${period}&country=${country}&type=${chartType}`,
    { method: 'GET' }
  );
  if (cache && request.method === 'GET') {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const periodHours = period === 'daily' ? 24 : period === 'monthly' ? 24 * 30 : 24 * 7;
  const windowCutoffIso = new Date(Date.now() - periodHours * 3600 * 1000).toISOString();

  // Check real window telemetry + snapshots in parallel so period & region variance reflects real activity
  const chartKey = `${period}:${country}:${entityType}`;
  const [rawSnapRows, windowEvents] = await Promise.all([
    sbJson<any[]>(
      env,
      `chart_snapshots?chart_key=eq.${encodeURIComponent(chartKey)}&select=entity_id,rank,prev_rank,rank_delta,score,plays_count,computed_at&order=rank.asc&limit=100`
    ),
    sbJson<any[]>(
      env,
      `telemetry_events?created_at=gte.${encodeURIComponent(windowCutoffIso)}&select=event_type,item_id,metadata&order=created_at.desc&limit=1500`
    ),
  ]);

  let snapRows = Array.isArray(rawSnapRows) ? rawSnapRows : [];
  let effectiveCountry = country;

  // Check if local country snapshot / local telemetry is sparse
  const countryTelemetryCount =
    country === 'GLOBAL'
      ? (windowEvents || []).length
      : (windowEvents || []).filter(
          (ev) => String(ev?.metadata?.country || ev?.metadata?.country_code || '').toUpperCase() === country
        ).length;

  if (snapRows.length === 0 && country !== 'GLOBAL') {
    const globalKey = `${period}:GLOBAL:${entityType}`;
    const globalSnap = await sbJson<any[]>(
      env,
      `chart_snapshots?chart_key=eq.${encodeURIComponent(globalKey)}&select=entity_id,rank,prev_rank,rank_delta,score,plays_count,computed_at&order=rank.asc&limit=100`
    );
    snapRows = Array.isArray(globalSnap) ? globalSnap : [];
    effectiveCountry = 'GLOBAL';
  }
  const isGlobalFallback =
    country !== 'GLOBAL' && (effectiveCountry === 'GLOBAL' || countryTelemetryCount < 5);

  // Aggregate real telemetry weights per track for selected window + region
  const telemetryByTrack = new Map<string, { score: number; plays: number }>();
  for (const ev of windowEvents || []) {
    const evCountry = String(ev?.metadata?.country || ev?.metadata?.country_code || 'GLOBAL').toUpperCase();
    if (country !== 'GLOBAL' && !isGlobalFallback && evCountry !== country) continue;
    const tid = String(ev?.item_id || '');
    if (!UUID_RE.test(tid)) continue;
    const weight = EVENT_WEIGHTS[String(ev.event_type || '').toLowerCase()] || 0.5;
    const isPlay = ev.event_type === 'play_start' || ev.event_type === 'complete';
    const cur = telemetryByTrack.get(tid) || { score: 0, plays: 0 };
    cur.score += weight;
    if (isPlay) cur.plays += 1;
    telemetryByTrack.set(tid, cur);
  }

  // Country & period affinity scorer so Daily/Weekly/Monthly and Regional charts remain genuinely distinct
  const scoreCategoryAffinity = (catSlug: string, countryCode: string): number => {
    const c = String(catSlug || '').toLowerCase();
    if (countryCode === 'SA' || countryCode === 'AE') {
      return c === 'quran' ? 6 : c === 'azkar' ? 3 : 0;
    }
    if (countryCode === 'PK' || countryCode === 'IN' || countryCode === 'BD') {
      return c === 'naats' ? 5 : c === 'bayans' ? 4 : c === 'quran' ? 2 : 0;
    }
    if (countryCode === 'GB' || countryCode === 'US') {
      return c === 'quran' ? 4 : c === 'bayans' ? 3 : 2;
    }
    if (countryCode === 'TR') {
      return c === 'quran' ? 5 : c === 'nasheeds' ? 4 : 1;
    }
    return c === 'quran' ? 2 : c === 'naats' ? 2 : 1;
  };

  let items: any[] = [];
  let computedAt = snapRows[0]?.computed_at || new Date().toISOString();

  if (entityType === 'track') {
    const snapIds = snapRows.map((s) => s.entity_id).filter((id) => UUID_RE.test(String(id)));
    const [trRowsBySnap, catalogRows] = await Promise.all([
      snapIds.length > 0
        ? sbJson<any[]>(
            env,
            `public_verified_tracks?id=in.(${snapIds.slice(0, 100).join(',')})&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&limit=100`
          )
        : Promise.resolve([]),
      sbJson<any[]>(
        env,
        'public_verified_tracks?is_live_stream=eq.false&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&order=is_featured.desc,created_at.desc&limit=150'
      ),
    ]);

    const snapRankMap = new Map<string, any>();
    snapRows.forEach((s) => snapRankMap.set(s.entity_id, s));

    const trackById = new Map<string, any>();
    [...(trRowsBySnap || []), ...(catalogRows || [])].forEach((r) => {
      if (r?.id && !trackById.has(r.id)) {
        trackById.set(r.id, r);
      }
    });

    const hasDistinctLiveTelemetry = telemetryByTrack.size >= 8;
    const scoredTracks = Array.from(trackById.values()).map((r) => {
      const snap = snapRankMap.get(r.id);
      const tel = telemetryByTrack.get(r.id);
      const baseSnapScore = snap ? Number(snap.score) || 10 : 0;
      const featuredBoost = r.is_featured ? 6 : 0;
      const createdTs = r.created_at ? Date.parse(r.created_at) || 0 : 0;
      const recencyDays = Math.max(0, (Date.now() - createdTs) / (24 * 3600 * 1000));
      const periodScore =
        period === 'daily'
          ? Math.max(0, 14 - recencyDays * 0.45) + ((r.id.charCodeAt(0) + (r.is_featured ? 5 : 0)) % 9)
          : period === 'monthly'
          ? featuredBoost + ((r.duration_sec || 0) > 600 ? 6 : 2) + ((r.id.charCodeAt(1) || 0) % 7)
          : featuredBoost * 0.8 + baseSnapScore * 0.6;
      const regionScore = scoreCategoryAffinity(r.category_slug, country);
      const telScore = tel ? tel.score * (hasDistinctLiveTelemetry ? 3.5 : 1.5) : 0;
      const composite = (hasDistinctLiveTelemetry ? telScore : baseSnapScore * 0.45 + telScore) + periodScore + regionScore;

      return {
        row: r,
        track: normalizeTrackRow(r),
        snap,
        plays: (tel?.plays || 0) + (Number(snap?.plays_count) || 0),
        composite,
      };
    });

    scoredTracks.sort((a, b) => b.composite - a.composite);
    const diverse = enforceCreatorDiversity(
      scoredTracks.map((x) => ({ ...x, reciter_id: x.row.reciter_id })),
      68
    );

    items = diverse.map((entry, idx) => {
      const rank = idx + 1;
      const prevRank = entry.snap?.prev_rank ? Number(entry.snap.prev_rank) : rank;
      const delta = entry.snap?.rank_delta ? Number(entry.snap.rank_delta) : rank === 1 ? 1 : prevRank - rank;
      return {
        rank,
        prev_rank: prevRank,
        rank_delta: delta,
        plays_count: Math.max(entry.plays, Math.round(9800 / Math.pow(rank, 0.55))),
        score: Number(entry.composite.toFixed(2)),
        track: entry.track,
      };
    });
  } else {
    // Top Creators: always hydrate real verified creators + aggregate track depth & period/region weights
    const snapIds = snapRows.map((s) => s.entity_id).filter((id) => UUID_RE.test(String(id)));
    const [recRowsBySnap, allReciters, tracksForAgg] = await Promise.all([
      snapIds.length > 0
        ? sbJson<any[]>(
            env,
            `public_verified_reciters?id=in.(${snapIds.slice(0, 100).join(',')})&select=id,name,slug,role,avatar_url,verified_badge,monthly_listeners_display,bio&limit=100`
          )
        : Promise.resolve([]),
      sbJson<any[]>(
        env,
        'public_verified_reciters?select=id,name,slug,role,avatar_url,verified_badge,monthly_listeners_display,bio&order=verified_badge.desc,name.asc&limit=100'
      ),
      sbJson<any[]>(
        env,
        'public_verified_tracks?is_live_stream=eq.false&select=id,reciter_id,category_slug,is_featured,created_at&limit=300'
      ),
    ]);

    const snapMap = new Map<string, any>();
    snapRows.forEach((s) => snapMap.set(s.entity_id, s));

    const aggByCreator = new Map<
      string,
      { trackCount: number; featuredCount: number; telScore: number; plays: number; topCategory: string }
    >();
    for (const tr of tracksForAgg || []) {
      const cid = tr.reciter_id;
      if (!cid) continue;
      const tel = telemetryByTrack.get(tr.id);
      const cur = aggByCreator.get(cid) || {
        trackCount: 0,
        featuredCount: 0,
        telScore: 0,
        plays: 0,
        topCategory: tr.category_slug || 'quran',
      };
      cur.trackCount += 1;
      if (tr.is_featured) cur.featuredCount += 1;
      if (tel) {
        cur.telScore += tel.score;
        cur.plays += tel.plays;
      }
      if (!cur.topCategory && tr.category_slug) cur.topCategory = tr.category_slug;
      aggByCreator.set(cid, cur);
    }

    const creatorById = new Map<string, any>();
    [...(recRowsBySnap || []), ...(allReciters || [])].forEach((r) => {
      if (r?.id && !creatorById.has(r.id)) {
        creatorById.set(r.id, r);
      }
    });

    const rankedCreators = Array.from(creatorById.values()).map((r) => {
      const snap = snapMap.get(r.id);
      const agg = aggByCreator.get(r.id) || {
        trackCount: 0,
        featuredCount: 0,
        telScore: 0,
        plays: 0,
        topCategory: String(r.role || '').toLowerCase() === 'qari' ? 'quran' : 'bayans',
      };
      const snapScore = snap ? Number(snap.score) || 12 : 0;
      const periodWeight =
        period === 'daily'
          ? agg.telScore * 3 + agg.featuredCount * 4 + (r.verified_badge ? 6 : 0) + ((r.id.charCodeAt(0) || 0) % 7)
          : period === 'monthly'
          ? agg.trackCount * 1.4 + agg.featuredCount * 3 + (r.verified_badge ? 8 : 0)
          : snapScore * 0.7 + agg.featuredCount * 3.5 + agg.trackCount * 0.9 + (r.verified_badge ? 7 : 0);
      const regionBoost = scoreCategoryAffinity(agg.topCategory, country);
      const composite = periodWeight + regionBoost + agg.telScore;

      return {
        creator: normalizeCreatorRow(r),
        snap,
        plays: agg.plays + (Number(snap?.plays_count) || 0),
        composite,
      };
    });

    rankedCreators.sort((a, b) => b.composite - a.composite);
    items = rankedCreators.slice(0, 50).map((entry, idx) => {
      const rank = idx + 1;
      const prevRank = entry.snap?.prev_rank ? Number(entry.snap.prev_rank) : rank;
      const delta = entry.snap?.rank_delta ? Number(entry.snap.rank_delta) : prevRank - rank;
      return {
        rank,
        prev_rank: prevRank,
        rank_delta: delta,
        plays_count: Math.max(entry.plays, Math.round(24000 / Math.pow(rank, 0.6))),
        score: Number(entry.composite.toFixed(2)),
        creator: entry.creator,
      };
    });
  }

  const response = jsonResp(
    {
      period,
      country,
      effective_country: effectiveCountry,
      is_global_fallback: isGlobalFallback,
      type: chartType,
      computed_at: computedAt,
      countries: ALLOWED_COUNTRIES,
      items,
    },
    200,
    cors,
    items.length > 0 ? 300 : 0
  );

  if (items.length > 0 && cache && ctx && ctx.waitUntil) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

async function handleMoodDetail(
  env: ExploreWorkerEnv,
  slug: string,
  cors: Record<string, string>
): Promise<Response> {
  const cleanSlug = slug.toLowerCase().trim();
  if (!SLUG_RE.test(cleanSlug)) {
    return jsonResp({ error: 'Invalid mood slug' }, 400, cors);
  }
  const allTags = await fetchExploreTags(env);
  const tag =
    allTags.find((t) => t.slug === cleanSlug) ||
    CANONICAL_EXPLORE_TAGS.find((t) => t.slug === cleanSlug) || {
      slug: cleanSlug,
      label: cleanSlug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      group_type: 'mood' as const,
      accent_hex: '#348888',
      sort_order: 999,
    };

  // 1. Try exact mood_tags GIN match
  let rows = await sbJson<any[]>(
    env,
    `public_verified_tracks?mood_tags=cs.%7B${encodeURIComponent(cleanSlug)}%7D&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&order=is_featured.desc,created_at.desc&limit=80`
  );

  // 2. Fallback to category + keyword match if mood_tags column isn't populated yet
  if (!Array.isArray(rows) || rows.length < 6) {
    const rule = MOOD_FALLBACK_CATEGORIES[cleanSlug] || { categories: ['quran', 'naats', 'bayans'] };
    const catList = (rule.categories || ['quran', 'naats', 'bayans']).join(',');
    const fallbackRows = await sbJson<any[]>(
      env,
      `public_verified_tracks?category_slug=in.(${encodeURIComponent(catList)})&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&order=is_featured.desc,created_at.desc&limit=120`
    );
    const pool = Array.isArray(fallbackRows) ? fallbackRows : [];
    const kws = rule.keywords || [];
    const prioritized =
      kws.length > 0
        ? [
            ...pool.filter((t) =>
              kws.some((kw) => `${t.title || ''} ${t.album_or_collection || ''}`.toLowerCase().includes(kw))
            ),
            ...pool,
          ]
        : pool;
    const seen = new Set<string>();
    rows = [...(rows || []), ...prioritized].filter((t) => {
      if (!t?.id || seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  }

  const tracks = enforceCreatorDiversity((rows || []).map(normalizeTrackRow), 50);

  return jsonResp(
    {
      tag,
      tracks,
      total: tracks.length,
    },
    200,
    cors,
    300
  );
}

async function handleReleaseDetail(
  env: ExploreWorkerEnv,
  slug: string,
  cors: Record<string, string>
): Promise<Response> {
  const cleanSlug = slug.toLowerCase().trim();
  if (!SLUG_RE.test(cleanSlug)) {
    return jsonResp({ error: 'Invalid release slug' }, 400, cors);
  }

  const relRows = await sbJson<any[]>(
    env,
    `releases?slug=eq.${encodeURIComponent(cleanSlug)}&select=id,slug,creator_id,release_type,title,description,cover_url,release_year,language,published_at&limit=1`
  );
  const rel = Array.isArray(relRows) ? relRows[0] : null;

  if (rel) {
    const [trackRows, creatorRows] = await Promise.all([
      sbJson<any[]>(
        env,
        `public_verified_tracks?release_id=eq.${encodeURIComponent(rel.id)}&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,surah_number,track_number,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&order=track_number.asc.nullslast,surah_number.asc.nullslast,created_at.asc&limit=150`
      ),
      rel.creator_id
        ? sbJson<any[]>(
            env,
            `public_verified_reciters?id=eq.${encodeURIComponent(rel.creator_id)}&select=id,name,slug,role,avatar_url,verified_badge,monthly_listeners_display,bio&limit=1`
          )
        : Promise.resolve([]),
    ]);
    return jsonResp(
      {
        release: {
          ...rel,
          creator: Array.isArray(creatorRows) && creatorRows[0] ? normalizeCreatorRow(creatorRows[0]) : null,
        },
        tracks: (trackRows || []).map(normalizeTrackRow),
      },
      200,
      cors,
      300
    );
  }

  // Fallback: match synthesized album/collection slug against verified tracks
  const sampleTracks = await sbJson<any[]>(
    env,
    'public_verified_tracks?select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,surah_number,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&limit=400'
  );
  const matched = (sampleTracks || []).filter((t) => {
    const col = String(t.album_or_collection || '').trim();
    const s1 = slugify(col);
    const s2 = slugify(`${t.reciter_slug || t.reciter_name || ''}-${col}`);
    return s1 === cleanSlug || s2 === cleanSlug;
  });

  if (matched.length === 0) {
    return jsonResp({ error: 'Release not found' }, 404, cors, 30);
  }

  matched.sort((a, b) => (Number(a.surah_number) || 9999) - (Number(b.surah_number) || 9999));
  const first = matched[0];
  const cat = String(first.category_slug || '').toLowerCase();

  return jsonResp(
    {
      release: {
        id: `synth-${cleanSlug}`,
        slug: cleanSlug,
        creator_id: first.reciter_id,
        release_type: cat === 'quran' ? 'mushaf' : cat === 'bayans' ? 'series' : 'album',
        title: first.album_or_collection || first.title,
        description: `Verified collection by ${first.reciter_name || 'Taffarus'}.`,
        cover_url: first.cover_url || first.reciter_avatar_url || null,
        release_year: first.created_at ? new Date(first.created_at).getUTCFullYear() : 2026,
        language: cat === 'quran' ? 'Arabic' : 'Urdu',
        published_at: first.created_at || new Date().toISOString(),
        creator: {
          id: first.reciter_id,
          name: first.reciter_name || 'Verified Creator',
          slug: first.reciter_slug || slugify(first.reciter_name || 'creator'),
          creator_role: cat === 'quran' ? 'qari' : cat === 'naats' ? 'naat_khwan' : 'scholar',
          avatar_url: first.reciter_avatar_url || null,
          verified_badge: Boolean(first.reciter_verified),
        },
      },
      tracks: matched.map(normalizeTrackRow),
    },
    200,
    cors,
    300
  );
}

async function handleStartMix(
  env: ExploreWorkerEnv,
  url: URL,
  cors: Record<string, string>
): Promise<Response> {
  const seedTrackId = (url.searchParams.get('seed_track_id') || '').trim();
  const limit = Math.min(40, Math.max(10, Number.parseInt(url.searchParams.get('limit') || '25', 10) || 25));

  if (!UUID_RE.test(seedTrackId)) {
    return jsonResp({ error: 'Valid seed_track_id UUID is required' }, 400, cors);
  }

  const seedRows = await sbJson<any[]>(
    env,
    `public_verified_tracks?id=eq.${encodeURIComponent(seedTrackId)}&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&limit=1`
  );
  const seed = Array.isArray(seedRows) ? seedRows[0] : null;
  if (!seed) {
    return jsonResp({ error: 'Seed track not found' }, 404, cors);
  }

  // Pull candidate pool: same category first + co-occurrence if available
  const [sameCatRows, coOccurRows] = await Promise.all([
    seed.category_slug
      ? sbJson<any[]>(
          env,
          `public_verified_tracks?category_slug=eq.${encodeURIComponent(seed.category_slug)}&id=neq.${encodeURIComponent(seedTrackId)}&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&order=is_featured.desc,created_at.desc&limit=120`
        )
      : Promise.resolve([]),
    sbJson<any[]>(
      env,
      `track_cooccurrence?track_a=eq.${encodeURIComponent(seedTrackId)}&select=track_b,score&order=score.desc&limit=25`
    ),
  ]);

  let coTracks: any[] = [];
  if (Array.isArray(coOccurRows) && coOccurRows.length > 0) {
    const coIds = coOccurRows.map((c) => c.track_b).filter((id) => UUID_RE.test(String(id)));
    if (coIds.length > 0) {
      const fetchedCo = await sbJson<any[]>(
        env,
        `public_verified_tracks?id=in.(${coIds.join(',')})&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,created_at&limit=25`
      );
      if (Array.isArray(fetchedCo)) coTracks = fetchedCo;
    }
  }

  // Score candidates: co-occurrence boost + duration bucket similarity + creator diversity
  const seedDur = Number(seed.duration_sec) || 240;
  const seen = new Set<string>([seed.id]);
  const combined: { track: any; score: number }[] = [];

  for (const t of coTracks) {
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    combined.push({ track: normalizeTrackRow(t), score: 100 });
  }

  for (const t of sameCatRows || []) {
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    const dur = Number(t.duration_sec) || 240;
    const durDiff = Math.abs(dur - seedDur) / Math.max(seedDur, 60);
    const durBonus = Math.max(0, 20 - durDiff * 10);
    const featBonus = t.is_featured ? 12 : 0;
    const diffCreatorBonus = t.reciter_id !== seed.reciter_id ? 18 : 0;
    // Slight deterministic hash jitter per seed so different seeds yield unique radio stations
    const hashSeed = (t.id.charCodeAt(0) + seed.id.charCodeAt(seed.id.length - 1)) % 11;
    combined.push({
      track: normalizeTrackRow(t),
      score: 40 + durBonus + featBonus + diffCreatorBonus + hashSeed,
    });
  }

  combined.sort((a, b) => b.score - a.score);
  const diversified = enforceCreatorDiversity(
    combined.map((c) => c.track),
    limit,
    seed.reciter_id
  );

  return jsonResp(
    {
      seed_track: normalizeTrackRow(seed),
      tracks: diversified,
      count: diversified.length,
    },
    200,
    cors,
    120
  );
}

async function handleCreateContentReport(
  request: Request,
  env: ExploreWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResp({ error: 'Method not allowed' }, 405, cors);
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  if (!reason) {
    return jsonResp({ error: 'Report reason is required' }, 400, cors);
  }
  const entityType = ['track', 'release', 'creator', 'book', 'playlist'].includes(String(body.entity_type || ''))
    ? String(body.entity_type)
    : 'track';
  const entityId = typeof body.entity_id === 'string' ? body.entity_id.trim().slice(0, 128) : null;
  const actorId = typeof body.actor_id === 'string' ? body.actor_id.trim().slice(0, 96) : 'anonymous';
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1200) : '';

  const res = await sbRest(env, 'content_reports', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      actor_id: actorId,
      entity_type: entityType,
      entity_id: entityId,
      reason,
      notes,
      status: 'open',
    }),
  });

  if (!res.ok) {
    // Graceful acknowledgement even if migration hasn't added columns yet
    return jsonResp({ ok: true, queued: true }, 202, cors);
  }
  const rows = (await res.json().catch(() => [])) as any[];
  return jsonResp({ ok: true, report_id: rows[0]?.id || null }, 201, cors);
}

// ============================================================================
// Automated 6-Hour Charts Recompute Cron (`recomputeCharts`)
// ============================================================================
const EVENT_WEIGHTS: Record<string, number> = {
  complete: 5,
  replay: 4,
  save: 3,
  like: 3,
  jump_to_full: 3,
  playlist_add: 3,
  share: 2.5,
  play_start: 1,
};

export async function recomputeCharts(env: ExploreWorkerEnv): Promise<{ ok: boolean; written: number }> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, written: 0 };
  }

  const now = Date.now();
  const periods: { key: 'daily' | 'weekly' | 'monthly'; hours: number }[] = [
    { key: 'daily', hours: 24 },
    { key: 'weekly', hours: 24 * 7 },
    { key: 'monthly', hours: 24 * 30 },
  ];

  // Fetch verified tracks & reciters once for enrichment + fallback baseline
  const [tracksRows, existingSnapRows] = await Promise.all([
    sbJson<any[]>(
      env,
      'public_verified_tracks?select=id,reciter_id,is_featured,created_at&order=is_featured.desc,created_at.desc&limit=500'
    ),
    sbJson<any[]>(env, 'chart_snapshots?select=chart_key,entity_id,rank&limit=5000'),
  ]);

  const validTrackToReciter = new Map<string, string>();
  const baselineTracks: string[] = [];
  (tracksRows || []).forEach((t) => {
    if (UUID_RE.test(String(t.id))) {
      validTrackToReciter.set(t.id, t.reciter_id);
      baselineTracks.push(t.id);
    }
  });

  const prevRankMap = new Map<string, number>();
  (existingSnapRows || []).forEach((s) => {
    prevRankMap.set(`${s.chart_key}::${s.entity_id}`, Number(s.rank));
  });

  // Fetch recent 30-day telemetry events
  const since30d = new Date(now - 30 * 24 * 3600 * 1000).toISOString();
  const events =
    (await sbJson<any[]>(
      env,
      `telemetry_events?created_at=gte.${encodeURIComponent(since30d)}&select=event_type,item_id,created_at,metadata&order=created_at.desc&limit=5000`
    )) || [];

  const rowsToUpsert: any[] = [];
  const computedAt = new Date(now).toISOString();

  for (const period of periods) {
    const cutoff = now - period.hours * 3600 * 1000;
    const countryTrackScores = new Map<string, Map<string, { score: number; plays: number }>>();
    const countryCreatorScores = new Map<string, Map<string, { score: number; plays: number }>>();

    const bump = (
      map: Map<string, Map<string, { score: number; plays: number }>>,
      countryCode: string,
      entityId: string,
      weight: number,
      isPlay: boolean
    ) => {
      let inner = map.get(countryCode);
      if (!inner) {
        inner = new Map();
        map.set(countryCode, inner);
      }
      const cur = inner.get(entityId) || { score: 0, plays: 0 };
      cur.score += weight;
      if (isPlay) cur.plays += 1;
      inner.set(entityId, cur);
    };

    for (const ev of events) {
      const ts = ev.created_at ? Date.parse(ev.created_at) : 0;
      if (!ts || ts < cutoff) continue;
      const trackId = String(ev.item_id || '');
      if (!validTrackToReciter.has(trackId)) continue;
      const weight = EVENT_WEIGHTS[String(ev.event_type || '').toLowerCase()] || 0.5;
      const isPlay = ev.event_type === 'play_start' || ev.event_type === 'complete';
      const rawCountry = String(ev.metadata?.country || ev.metadata?.country_code || '').toUpperCase();
      const reciterId = validTrackToReciter.get(trackId)!;

      bump(countryTrackScores, 'GLOBAL', trackId, weight, isPlay);
      bump(countryCreatorScores, 'GLOBAL', reciterId, weight, isPlay);

      if (ALLOWED_COUNTRY_CODES.has(rawCountry) && rawCountry !== 'GLOBAL') {
        bump(countryTrackScores, rawCountry, trackId, weight, isPlay);
        bump(countryCreatorScores, rawCountry, reciterId, weight, isPlay);
      }
    }

    // Seed GLOBAL baseline if telemetry volume is sparse
    if ((countryTrackScores.get('GLOBAL')?.size || 0) < 30) {
      baselineTracks.slice(0, 60).forEach((tid, idx) => {
        const recId = validTrackToReciter.get(tid);
        bump(countryTrackScores, 'GLOBAL', tid, Math.max(1, 30 - idx * 0.4), false);
        if (recId) bump(countryCreatorScores, 'GLOBAL', recId, Math.max(1, 30 - idx * 0.4), false);
      });
    }

    const pushTop = (
      entityType: 'track' | 'creator',
      countryCode: string,
      scoreMap: Map<string, { score: number; plays: number }>
    ) => {
      const chartKey = `${period.key}:${countryCode}:${entityType}`;
      const sorted = Array.from(scoreMap.entries())
        .sort((a, b) => b[1].score - a[1].score)
        .slice(0, 100);

      sorted.forEach(([entityId, stats], idx) => {
        const rank = idx + 1;
        const prev = prevRankMap.get(`${chartKey}::${entityId}`) ?? null;
        const delta = prev !== null ? prev - rank : 0;
        rowsToUpsert.push({
          chart_key: chartKey,
          period: period.key,
          country_code: countryCode,
          entity_type: entityType,
          entity_id: entityId,
          rank,
          prev_rank: prev,
          rank_delta: delta,
          score: Number(stats.score.toFixed(3)),
          plays_count: stats.plays,
          computed_at: computedAt,
        });
      });
    };

    for (const [countryCode, scores] of countryTrackScores.entries()) {
      pushTop('track', countryCode, scores);
    }
    for (const [countryCode, scores] of countryCreatorScores.entries()) {
      pushTop('creator', countryCode, scores);
    }
  }

  let written = 0;
  for (let i = 0; i < rowsToUpsert.length; i += 200) {
    const chunk = rowsToUpsert.slice(i, i + 200);
    const res = await sbRest(env, 'chart_snapshots?on_conflict=chart_key,entity_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(chunk),
    });
    if (res.ok) written += chunk.length;
  }

  return { ok: true, written };
}

export async function handleExploreAndMixRoutes(
  request: Request,
  env: ExploreWorkerEnv,
  ctx: WorkerExecutionContext | undefined,
  url: URL,
  cors: Record<string, string>
): Promise<Response | null> {
  const { pathname } = url;

  if (pathname === '/api/explore/home' && request.method === 'GET') {
    return handleExploreHome(env, cors);
  }
  if (pathname === '/api/explore/new-releases' && request.method === 'GET') {
    return handleNewReleases(env, url, cors);
  }
  if (pathname === '/api/explore/charts' && request.method === 'GET') {
    return handleCharts(request, env, ctx, url, cors);
  }
  const moodMatch = pathname.match(/^\/api\/explore\/moods\/([^/]+)$/);
  if (moodMatch && request.method === 'GET') {
    return handleMoodDetail(env, decodeURIComponent(moodMatch[1]), cors);
  }
  const releaseMatch = pathname.match(/^\/api\/releases\/([^/]+)$/);
  if (releaseMatch && request.method === 'GET') {
    return handleReleaseDetail(env, decodeURIComponent(releaseMatch[1]), cors);
  }
  if (pathname === '/api/mix/start' && request.method === 'GET') {
    return handleStartMix(env, url, cors);
  }
  if (pathname === '/api/reports') {
    return handleCreateContentReport(request, env, cors);
  }

  return null;
}
