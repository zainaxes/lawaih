/**
 * Cloudflare Worker Route: GET /api/categories/:category/feed?limit=24
 * Unified Track-First Category Browse API with Cloudflare Cache API (s-maxage=300, swr=600).
 * Calls Postgres RPC `get_category_browse_feed` and falls back to direct Supabase REST shaping if RPC is not yet applied.
 */

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const QURAN_RECITATION_RE = /\b(surah|sura|tilawat|tilawah|qirat|qiraat|juz|para|ayat)\b/i;
const LECTURE_MARKER_RE = /\b(tafseer|tafsir|bayan|lecture|dars|khutbah|explanation|sharah|fazail|saboot|ahmiat|parhne|ikhtitaam)\b/i;

export function normalizeCategoryFeedSlug(rawSlug) {
  const s = String(rawSlug || '').trim().toLowerCase();
  if (s === 'quran' || s === 'quran-tilawat' || s === 'tilawat') return 'quran';
  if (
    s === 'bayan' ||
    s === 'bayans' ||
    s === 'bayan-lectures' ||
    s === 'lecture' ||
    s === 'lectures' ||
    s === 'tafsir-dars'
  ) {
    return 'bayans';
  }
  if (
    s === 'naat' ||
    s === 'naats' ||
    s === 'naat-sharif' ||
    s === 'nasheed' ||
    s === 'nasheeds' ||
    s === 'naats_nasheeds' ||
    s === 'naats-nasheeds' ||
    s === 'vocals-only-nasheed'
  ) {
    return 'naats';
  }
  return s || 'quran';
}

function dailyHashScore(id, dayKey) {
  const str = `${id}:${dayKey}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hydrateTrackRow(row) {
  return {
    id: row.id,
    title: row.title,
    reciter_id: row.reciter_id,
    category_id: row.category_id,
    category_slug: row.category_slug,
    surah_number: row.surah_number ?? null,
    quran_com_reciter_id: row.quran_com_reciter_id ?? null,
    ayah_timestamps: row.ayah_timestamps ?? null,
    is_live_stream: Boolean(row.is_live_stream),
    status: row.status || 'published',
    genre_tags: Array.isArray(row.genre_tags) ? row.genre_tags : [],
    album_or_collection: row.album_or_collection || null,
    cover_url: row.cover_url || row.reciter_avatar_url || null,
    audio_64k_url: row.audio_64k_url || '',
    audio_320k_url: row.audio_320k_url || null,
    duration_sec: Number(row.duration_sec) || 0,
    is_featured: Boolean(row.is_featured),
    is_verified_sunni: row.is_verified_sunni !== false,
    created_at: row.created_at,
    play_count: Number(row.hot_plays ?? row.play_count ?? row.hot_play_count ?? 0) || undefined,
    reciter: row.reciter_name
      ? {
          id: row.reciter_id,
          name: row.reciter_name,
          slug: row.reciter_slug || row.reciter_id,
          avatar_url: row.reciter_avatar_url || null,
          verified_badge: Boolean(row.reciter_verified),
          monthly_listeners_display: row.reciter_listeners ? `${row.reciter_listeners}` : undefined,
        }
      : undefined,
    category: row.category_slug
      ? {
          id: row.category_id,
          slug: row.category_slug,
          name: row.category_name || row.category_slug,
        }
      : undefined,
  };
}

function pickDiverseTracks(list, limit, options = {}) {
  const { maxPerReciter = 2, uniqueSurahInTop = 0 } = options;
  const picked = [];
  const reciterCounts = new Map();
  const seenIds = new Set();
  const usedSurahs = new Set();

  for (const item of list) {
    if (picked.length >= limit) break;
    if (!item || !item.id || seenIds.has(item.id)) continue;

    const rid = item.reciter_id || 'unknown';
    const rCount = reciterCounts.get(rid) || 0;
    if (rCount >= maxPerReciter) continue;

    if (
      uniqueSurahInTop > 0 &&
      picked.length < uniqueSurahInTop &&
      item.surah_number != null
    ) {
      if (usedSurahs.has(item.surah_number)) continue;
      usedSurahs.add(item.surah_number);
    }

    seenIds.add(item.id);
    reciterCounts.set(rid, rCount + 1);
    picked.push(item);
  }

  // Backfill if diversity caps left fewer than limit
  if (picked.length < limit) {
    for (const item of list) {
      if (picked.length >= limit) break;
      if (!item || !item.id || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      picked.push(item);
    }
  }

  return picked;
}

function interleaveByReciter(list, limit, maxPerReciter = 2) {
  const byReciter = new Map();
  for (const item of list) {
    if (!item || !item.id) continue;
    const rid = item.reciter_id || 'unknown';
    const bucket = byReciter.get(rid);
    if (bucket) bucket.push(item);
    else byReciter.set(rid, [item]);
  }
  const out = [];
  const seen = new Set();
  for (let round = 0; round < maxPerReciter && out.length < limit; round += 1) {
    for (const bucket of byReciter.values()) {
      if (out.length >= limit) break;
      if (bucket[round] && !seen.has(bucket[round].id)) {
        seen.add(bucket[round].id);
        out.push(bucket[round]);
      }
    }
  }
  if (out.length < limit) {
    for (const item of list) {
      if (out.length >= limit) break;
      if (!seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
      }
    }
  }
  return out;
}

async function fetchFallbackFeed(baseUrl, apiKey, category, limit) {
  const headers = {
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  const selectCols =
    'id,title,reciter_id,category_id,category_slug,surah_number,is_live_stream,status,genre_tags,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,is_verified_sunni,created_at,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,reciter_listeners,category_name';

  let filterPath = `public_verified_tracks?select=${selectCols}&is_live_stream=is.false&limit=400`;
  if (category === 'quran') {
    filterPath += `&or=(category_slug.in.(quran,quran-tilawat,tilawat),surah_number.not.is.null)&order=created_at.desc`;
  } else if (category === 'bayans') {
    filterPath += `&category_slug=in.(bayan,bayans,bayan-lectures,lecture,lectures,tafsir-dars)&order=created_at.desc`;
  } else if (category === 'naats') {
    filterPath += `&category_slug=in.(naat,naats,naat-sharif,nasheed,nasheeds,naats-nasheeds,vocals-only-nasheed,hamd,manqabat,salam)&order=created_at.desc`;
  } else {
    filterPath += `&category_slug=eq.${encodeURIComponent(category)}&order=created_at.desc`;
  }

  let res = await fetch(`${baseUrl}/rest/v1/${filterPath}&clip_source=neq.native_clip`, { headers });
  if (!res.ok && res.status === 400) {
    res = await fetch(`${baseUrl}/rest/v1/${filterPath}`, { headers });
  }
  const rawRows = res.ok ? await res.json() : [];
  let rows = (Array.isArray(rawRows) ? rawRows : []).filter((r) => r?.clip_source !== 'native_clip');

  if (category === 'quran') {
    rows = rows.filter((r) => !LECTURE_MARKER_RE.test(r.title || ''));
  } else if (category === 'bayans') {
    rows = rows.filter((r) => {
      if ((r.category_slug || '').toLowerCase() === 'quran') return false;
      const isPureQuran =
        (r.surah_number != null || QURAN_RECITATION_RE.test(r.title || '')) &&
        !LECTURE_MARKER_RE.test(r.title || '');
      return !isPureQuran;
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  const hydrated = rows.map(hydrateTrackRow);

  // 1. Trending: featured + reciter popularity + daily hash mix
  const trendingSorted = [...hydrated].sort((a, b) => {
    const scoreA = (a.is_featured ? 100000 : 0) + (a.play_count || 0) * 10;
    const scoreB = (b.is_featured ? 100000 : 0) + (b.play_count || 0) * 10;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return dailyHashScore(a.id, today) - dailyHashScore(b.id, today);
  });
  const trending = pickDiverseTracks(trendingSorted, limit, {
    maxPerReciter: 2,
    uniqueSurahInTop: category === 'quran' ? 12 : 0,
  });

  // 2. New Releases: newest created_at with daily hash tie-breaker + reciter interleaving
  const newestSorted = [...hydrated].sort((a, b) => {
    const dayA = (a.created_at || '').slice(0, 10);
    const dayB = (b.created_at || '').slice(0, 10);
    if (dayB !== dayA) return dayB.localeCompare(dayA);
    return dailyHashScore(a.id, today) - dailyHashScore(b.id, today);
  });
  const new_releases = interleaveByReciter(newestSorted, limit, 2);

  // 3. Most Listened: reciter listeners + featured + play count, max 2 per reciter in top 12
  const popularSorted = [...hydrated].sort((a, b) => {
    const la = Number(a.reciter?.monthly_listeners_display || 0) + (a.play_count || 0) * 10;
    const lb = Number(b.reciter?.monthly_listeners_display || 0) + (b.play_count || 0) * 10;
    if (lb !== la) return lb - la;
    return (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0);
  });
  const most_listened = pickDiverseTracks(popularSorted, limit, { maxPerReciter: 2 });

  // 4. Creators derived from matched tracks
  const creatorMap = new Map();
  for (const r of rows) {
    if (!r.reciter_id || !r.reciter_name) continue;
    const existing = creatorMap.get(r.reciter_id);
    if (existing) {
      existing.category_track_count += 1;
    } else {
      creatorMap.set(r.reciter_id, {
        id: r.reciter_id,
        name: r.reciter_name,
        slug: r.reciter_slug || r.reciter_id,
        avatar_url: r.reciter_avatar_url || null,
        verified_badge: Boolean(r.reciter_verified),
        monthly_listeners: Number(r.reciter_listeners) || 0,
        category_track_count: 1,
      });
    }
  }
  const creators = Array.from(creatorMap.values())
    .sort((a, b) => b.monthly_listeners - a.monthly_listeners || b.category_track_count - a.category_track_count)
    .slice(0, 20);

  return {
    category,
    trending,
    new_releases,
    most_listened,
    creators,
  };
}

export async function handleCategoryFeedApi(request, env, ctx, url, corsHeaders = {}) {
  const match = url.pathname.match(/^\/api\/categories\/([^/]+)\/feed$/);
  if (!match || request.method !== 'GET') return null;

  const rawCat = decodeURIComponent(match[1] || '');
  const category = normalizeCategoryFeedSlug(rawCat);
  const limitParam = Number.parseInt(url.searchParams.get('limit') || '24', 10);
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(limitParam, 48)) : 24;

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(
    `https://lawaih.help-zyd.workers.dev/__cat_feed_v1/${encodeURIComponent(category)}?limit=${limit}`,
    { method: 'GET' }
  );
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch {
      // ignore cache errors
    }
  }

  const baseUrl = env?.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const apiKey = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;

  let payload = null;
  try {
    const rpcRes = await fetch(`${baseUrl}/rest/v1/rpc/get_category_browse_feed`, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_category: category, p_limit: limit }),
    });
    if (rpcRes.ok) {
      const rpcJson = await rpcRes.json();
      if (rpcJson && typeof rpcJson === 'object' && Array.isArray(rpcJson.trending)) {
        payload = {
          category: rpcJson.category || category,
          trending: rpcJson.trending.filter((r) => r?.clip_source !== 'native_clip').map(hydrateTrackRow),
          new_releases: (rpcJson.new_releases || []).filter((r) => r?.clip_source !== 'native_clip').map(hydrateTrackRow),
          most_listened: (rpcJson.most_listened || []).filter((r) => r?.clip_source !== 'native_clip').map(hydrateTrackRow),
          creators: Array.isArray(rpcJson.creators) ? rpcJson.creators : [],
        };
      }
    }
  } catch {
    // fall through to REST fallback
  }

  if (!payload) {
    payload = await fetchFallbackFeed(baseUrl, apiKey, category, limit);
  }

  const response = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      ...corsHeaders,
    },
  });

  if (cache) {
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
    } else {
      cache.put(cacheKey, response.clone()).catch(() => {});
    }
  }
  return response;
}
