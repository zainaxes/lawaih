/**
 * Cloudflare Pages Function: GET /api/search/trending
 * Proxies personalized trending search from the recommendation worker and guarantees
 * a populated global fallback (curated queries + live verified tracks) with edge caching
 * for anonymous or new visitors.
 */

import { getDomainConfig } from '../../../shared/domains.js';

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const CURATED_TOP_SEARCHES = [
  { term: 'Surah Al-Kahf', velocity_score: 98, source: 'global_trending' },
  { term: 'Surah Ar-Rahman', velocity_score: 95, source: 'global_trending' },
  { term: 'Surah Yaseen', velocity_score: 93, source: 'global_trending' },
  { term: 'Owais Raza Qadri', velocity_score: 90, source: 'global_trending' },
  { term: 'Mufti Akmal', velocity_score: 88, source: 'global_trending' },
  { term: 'Durood Shareef', velocity_score: 86, source: 'global_trending' },
  { term: 'Bahar-e-Shariat', velocity_score: 84, source: 'global_trending' },
  { term: 'Subah Sham Azkar', velocity_score: 82, source: 'global_trending' },
];

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPopularVerifiedTracks(env) {
  const base = (env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL;
  const key = (env && env.SUPABASE_ANON_KEY) || DEFAULT_SUPABASE_ANON_KEY;
  try {
    const res = await fetchWithTimeout(
      `${base}/rest/v1/public_verified_tracks?select=id,title,reciter_name,category_name&is_featured=eq.true&order=created_at.desc&limit=8`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
        },
      },
      2500
    );
    let rows = res.ok ? await res.json() : [];
    if (!Array.isArray(rows) || rows.length < 4) {
      const fallbackRes = await fetchWithTimeout(
        `${base}/rest/v1/public_verified_tracks?select=id,title,reciter_name,category_name&order=created_at.desc&limit=8`,
        {
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            Accept: 'application/json',
          },
        },
        2500
      );
      if (fallbackRes.ok) {
        const extra = await fallbackRes.json();
        if (Array.isArray(extra)) rows = extra;
      }
    }
    if (!Array.isArray(rows)) return [];
    const seen = new Set();
    const out = [];
    for (const r of rows) {
      const id = String(r?.id || '').trim();
      const title = String(r?.title || '').trim();
      if (!id || !title || seen.has(id)) continue;
      seen.add(id);
      out.push({
        track_id: id,
        term: title,
        reason: r?.reciter_name ? `Popular · ${r.reciter_name}` : 'Popular on Taffarus',
      });
      if (out.length >= 6) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const actorId = (url.searchParams.get('actor_id') || '').trim();
  const isAnonymous = !actorId || actorId === 'anonymous' || actorId.startsWith('anon');

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const edgeCacheKey = new Request(
    `${url.origin}/__edge_cache/api/search/trending/v1${isAnonymous ? '?anon=1' : `?actor=${encodeURIComponent(actorId)}`}`,
    { method: 'GET' }
  );

  if (cache && isAnonymous) {
    try {
      const hit = await cache.match(edgeCacheKey);
      if (hit) return hit;
    } catch {
      // ignore cache errors
    }
  }

  let topSearches = [];
  let recommendedForYou = [];
  let personalized = false;

  try {
    const { workerOrigin } = getDomainConfig(env);
    const upstreamUrl = `${workerOrigin}/api/search/trending${url.search}`;
    const upRes = await fetchWithTimeout(
      upstreamUrl,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      2800
    );
    if (upRes.ok) {
      const data = await upRes.json().catch(() => null);
      if (Array.isArray(data?.top_searches) && data.top_searches.length > 0) {
        topSearches = data.top_searches;
      }
      if (Array.isArray(data?.recommended_for_you) && data.recommended_for_you.length > 0) {
        recommendedForYou = data.recommended_for_you;
        personalized = !isAnonymous;
      }
    }
  } catch {
    // Fall through to global curated + Supabase popular fallback
  }

  if (topSearches.length === 0) {
    topSearches = CURATED_TOP_SEARCHES;
  }
  if (recommendedForYou.length === 0) {
    recommendedForYou = await fetchPopularVerifiedTracks(env);
  }

  const cacheControl = personalized
    ? 'private, max-age=60'
    : 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

  const body = JSON.stringify({
    top_searches: topSearches,
    recommended_for_you: recommendedForYou,
    source: personalized ? 'personalized' : 'global_fallback',
  });

  const response = new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });

  if (cache && !personalized && typeof context.waitUntil === 'function') {
    context.waitUntil(cache.put(edgeCacheKey, response.clone()));
  }

  return response;
}
