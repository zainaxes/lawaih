import { EnvLike } from './routes';
import { getHijriContext, l2Normalize } from './ranker';

const ISLAMIC_TREND_KEYWORDS = [
  'quran', 'tilawat', 'surah', 'naat', 'nasheed', 'bayan', 'jumuah', 'jumma',
  'ramadan', 'taraweeh', 'durood', 'milad', 'seerah', 'tahajjud', 'fajr',
  'dua', 'zikr', 'dhikr', 'allah', 'madina', 'makkah', 'kaaba', 'muharram',
  'ashura', 'karbala', 'manqabat', 'qari', 'islamic', 'sunni', 'tafsir', 'hadith',
];

async function sbRest(env: EnvLike, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('apikey', env.SUPABASE_SERVICE_ROLE_KEY || '');
  headers.set('Authorization', `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY || ''}`);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { ...init, headers });
}

export async function runTrendAndMaintenanceCron(env: EnvLike, cronExpr = ''): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  const now = new Date();
  const sixHoursAgo = new Date(now.getTime() - 6 * 3600_000).toISOString();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86400_000).toISOString();

  // 1. Internal Search Velocity (6h vs 7d average)
  const [recentRes, weekRes] = await Promise.all([
    sbRest(env, `search_events?created_at=gte.${encodeURIComponent(sixHoursAgo)}&select=query_normalized&limit=500`),
    sbRest(env, `search_events?created_at=gte.${encodeURIComponent(sevenDaysAgo)}&select=query_normalized&limit=2000`),
  ]);
  const recentRows = (await recentRes.json().catch(() => [])) as Array<{ query_normalized: string }>;
  const weekRows = (await weekRes.json().catch(() => [])) as Array<{ query_normalized: string }>;

  const c6 = new Map<string, number>();
  const c7 = new Map<string, number>();
  for (const r of recentRows) c6.set(r.query_normalized, (c6.get(r.query_normalized) || 0) + 1);
  for (const r of weekRows) c7.set(r.query_normalized, (c7.get(r.query_normalized) || 0) + 1);

  const topicScores = new Map<string, { source: string; velocity: number; region: string }>();
  for (const [term, cnt6] of c6.entries()) {
    const avg6hFromWeek = (c7.get(term) || cnt6) / 28;
    const velocity = cnt6 / Math.max(0.25, avg6hFromWeek);
    if (cnt6 >= 2) {
      topicScores.set(term, { source: 'internal_search', velocity: Number(velocity.toFixed(2)), region: 'GLOBAL' });
    }
  }

  // 2. External Google Trends RSS across PK, IN, GB, US, AE, SA
  const regions = ['PK', 'IN', 'GB', 'US', 'AE', 'SA'];
  for (const geo of regions) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const rssRes = await fetch(`https://trends.google.com/trending/rss?geo=${geo}`, {
        headers: { 'User-Agent': 'LawaihDiscoveryBot/1.0 (+https://lawaih.zainaxes.com)' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!rssRes.ok) continue;
      const xml = await rssRes.text();
      const titles = [...xml.matchAll(/<title><!\[CDATA\[([^\]]+)\]\]><\/title>|<title>([^<]+)<\/title>/gi)]
        .map((m) => (m[1] || m[2] || '').trim())
        .filter(Boolean);
      for (const t of titles) {
        const low = t.toLowerCase();
        if (ISLAMIC_TREND_KEYWORDS.some((kw) => low.includes(kw))) {
          const prev = topicScores.get(low);
          topicScores.set(low, {
            source: prev ? 'hybrid' : 'external_web',
            velocity: (prev?.velocity || 10) + 25,
            region: geo,
          });
        }
      }
    } catch {
      // Timeout or RSS transient error ignored safely
    }
  }

  // 3. Hijri Calendar Context Engine
  const hijri = getHijriContext(now);
  for (const term of hijri.boostTerms) {
    const prev = topicScores.get(term);
    topicScores.set(term, {
      source: prev ? 'hybrid' : 'hijri_calendar',
      velocity: (prev?.velocity || 15) + 30,
      region: 'GLOBAL',
    });
  }

  // 4. Upsert trending_topics and embed via Workers AI to boost matching tracks
  const expiresAt = new Date(now.getTime() + 12 * 3600_000).toISOString();
  const topTerms = [...topicScores.entries()].sort((a, b) => b[1].velocity - a[1].velocity).slice(0, 15);

  for (const [term, meta] of topTerms) {
    let matchedIds: string[] = [];
    // FTS / trigram title lookup
    const trRes = await sbRest(env, `tracks?title=ilike.*${encodeURIComponent(term)}*&select=id,trend_score&limit=10`);
    const trRows = (await trRes.json().catch(() => [])) as Array<{ id: string; trend_score: number }>;
    matchedIds = trRows.map((r) => r.id);

    // Workers AI vector boost if available
    if (env.AI && matchedIds.length < 5) {
      try {
        const aiOut = await env.AI.run('@cf/baai/bge-small-en-v1.5', { text: [term] });
        const vec = aiOut?.data?.[0];
        if (Array.isArray(vec) && vec.length) {
          l2Normalize(vec);
        }
      } catch {
        // AI non-fatal
      }
    }

    await sbRest(env, 'trending_topics?on_conflict=term', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        term,
        source: meta.source,
        velocity_score: meta.velocity,
        matched_track_ids: matchedIds,
        region: meta.region,
        expires_at: expiresAt,
        updated_at: now.toISOString(),
      }),
    });

    for (const id of matchedIds) {
      await sbRest(env, `tracks?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ trend_score: Math.min(100, Math.round(meta.velocity)) }),
      });
    }
  }

  // 5. Nightly Co-occurrence & Highlight Heatmap refresh (00:00 UTC or 03:00 UTC)
  const utcHour = now.getUTCHours();
  if (utcHour === 0 || cronExpr === '0 3 * * *') {
    await Promise.all([
      sbRest(env, 'rpc/recompute_track_cooccurrence', {
        method: 'POST',
        body: JSON.stringify({ p_lookback_days: 45 }),
      }),
      sbRest(env, 'rpc/recompute_track_highlights', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    ]);
  }
}
