import {
  CandidateTrack,
  TasteProfile,
  SIGNAL_WEIGHTS,
  computeSessionVector,
  getHijriContext,
  l2Normalize,
  rankAndDiversify,
  updateLongTermEma,
} from './ranker';

export interface EnvLike {
  AI?: { run: (model: string, input: { text: string[] }) => Promise<{ data?: number[][] }> };
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  ADMIN_API_KEY?: string;
  LAWAIH_ADMIN_EMAIL?: string;
  LAWAIH_KV?: {
    get: (key: string, type?: string) => Promise<unknown>;
    put: (key: string, value: string, opts?: { expirationTtl?: number }) => Promise<void>;
  };
}

function jsonResp(body: unknown, status = 200, cors: Record<string, string> = {}, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json',
      ...extra,
    },
  });
}

async function sbFetch(env: EnvLike, path: string, init: RequestInit = {}): Promise<Response> {
  const url = `${env.SUPABASE_URL}/rest/v1/${path}`;
  const headers = new Headers(init.headers || {});
  headers.set('apikey', env.SUPABASE_SERVICE_ROLE_KEY || '');
  headers.set('Authorization', `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY || ''}`);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(url, { ...init, headers });
}

function parseVector(raw: unknown): number[] | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw.map(Number);
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/^\[|\]$/g, '');
    if (!trimmed) return null;
    return trimmed.split(',').map((n) => Number(n));
  }
  return null;
}

function formatVector(vec: number[] | null): string | null {
  if (!vec || !vec.length) return null;
  return `[${vec.map((x) => (Number.isFinite(x) ? x.toFixed(6) : '0')).join(',')}]`;
}

async function embedText(env: EnvLike, text: string): Promise<number[] | null> {
  if (!env.AI) return null;
  const out = await env.AI.run('@cf/baai/bge-small-en-v1.5', { text: [text] });
  const raw = out?.data?.[0];
  if (!Array.isArray(raw) || !raw.length) return null;
  return l2Normalize(raw.map(Number));
}

async function handleEmbedTrack(request: Request, env: EnvLike, cors: Record<string, string>): Promise<Response> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResp({ error: 'Supabase env unconfigured' }, 500, cors);
  }
  const body = (await request.json().catch(() => ({}))) as {
    track_id?: string;
    title?: string;
    scholar_name?: string;
    category?: string;
    language?: string;
    tags?: string[];
    transcript?: string;
    audio_dna?: Record<string, unknown>;
    duration_seconds?: number;
  };
  if (!body.track_id) return jsonResp({ error: 'track_id required' }, 400, cors);

  let title = body.title || '';
  let language = body.language || 'ur';
  let category = body.category || 'General';
  let tags = body.tags || [];
  let durationSec = Number(body.duration_seconds || 0);

  if (!title) {
    const r = await sbFetch(env, `tracks?id=eq.${encodeURIComponent(body.track_id)}&select=title,language,album_or_collection,tags,duration_seconds,duration_sec&limit=1`);
    const rows = (await r.json().catch(() => [])) as Array<Record<string, unknown>>;
    if (rows[0]) {
      title = String(rows[0].title || '');
      language = String(rows[0].language || language);
      category = String(rows[0].album_or_collection || category);
      tags = Array.isArray(rows[0].tags) ? (rows[0].tags as string[]) : tags;
      durationSec = Number(rows[0].duration_seconds || rows[0].duration_sec || durationSec);
    }
  }

  const richText = `${title} | Scholar: ${body.scholar_name || 'Verified'} | Category: ${category} | Language: ${language} | Tags: ${tags.join(', ')} | Excerpt: ${(body.transcript || '').slice(0, 500)}`;
  const vec = await embedText(env, richText);

  const dnaPeak = Number((body.audio_dna as { peak_start_sec?: number })?.peak_start_sec || 0);
  const startSec = dnaPeak > 0 ? dnaPeak : Math.round(durationSec * 0.2);
  const endSec = Math.min(Math.max(durationSec, 40), startSec + 35);

  const patch: Record<string, unknown> = {
    audio_dna: body.audio_dna || {},
    highlight_start_sec: Math.max(0, startSec),
    highlight_end_sec: Math.max(35, endSec),
    language,
    tags,
  };
  if (vec) patch.embedding = formatVector(vec);

  await sbFetch(env, `tracks?id=eq.${encodeURIComponent(body.track_id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });

  return jsonResp({ ok: true, track_id: body.track_id, embedded: Boolean(vec), highlight_start_sec: startSec, highlight_end_sec: endSec }, 200, cors);
}

async function handleBackfillEmbeddings(request: Request, env: EnvLike, cors: Record<string, string>): Promise<Response> {
  const adminKey = request.headers.get('X-Admin-Key') || request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (env.ADMIN_API_KEY && adminKey !== env.ADMIN_API_KEY) {
    return jsonResp({ error: 'Unauthorized admin backfill' }, 401, cors);
  }
  const body = (await request.json().catch(() => ({}))) as { limit?: number };
  const limit = Math.min(50, Math.max(1, Number(body.limit || 20)));

  const r = await sbFetch(env, `tracks?embedding=is.null&select=id,title,language,album_or_collection,tags,duration_seconds,duration_sec&limit=${limit}`);
  const rows = (await r.json().catch(() => [])) as Array<Record<string, unknown>>;
  let updated = 0;

  for (const row of rows) {
    const text = `${row.title || ''} | Scholar: Lawaih | Category: ${row.album_or_collection || 'General'} | Language: ${row.language || 'ur'} | Tags: ${Array.isArray(row.tags) ? row.tags.join(', ') : ''}`;
    const vec = await embedText(env, text);
    if (!vec) continue;
    const dur = Number(row.duration_seconds || row.duration_sec || 0);
    const startSec = Math.round(dur * 0.2);
    await sbFetch(env, `tracks?id=eq.${encodeURIComponent(String(row.id))}`, {
      method: 'PATCH',
      body: JSON.stringify({
        embedding: formatVector(vec),
        highlight_start_sec: startSec,
        highlight_end_sec: Math.min(Math.max(dur, 40), startSec + 35),
      }),
    });
    updated += 1;
  }

  return jsonResp({ ok: true, scanned: rows.length, updated }, 200, cors);
}

interface TelemetryEventIn {
  actor_id: string;
  user_id?: string | null;
  track_id: string;
  surface: string;
  event_type: string;
  position_sec?: number;
  duration_sec?: number;
  completion_ratio?: number;
  replay_count?: number;
  context_bucket?: string;
}

async function processTelemetryBackground(
  events: TelemetryEventIn[],
  env: EnvLike,
  country: string | null,
  city: string | null
): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !events.length) return;

  // 1. Insert batch into telemetry_events
  const insertRows = events.map((ev) => ({
    actor_id: ev.actor_id,
    user_id: ev.user_id || null,
    track_id: ev.track_id,
    surface: ev.surface,
    event_type: ev.event_type,
    position_sec: Math.max(0, Math.round(ev.position_sec || 0)),
    duration_sec: Math.max(0, Math.round(ev.duration_sec || 0)),
    completion_ratio: Number(ev.completion_ratio || 0),
    replay_count: Math.max(0, Math.round(ev.replay_count || 0)),
    context_bucket: ev.context_bucket || getHijriContext().contextBucket,
    country,
    city,
  }));

  await sbFetch(env, 'telemetry_events', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(insertRows),
  });

  // 2. Fetch involved track vectors & metadata
  const trackIds = [...new Set(events.map((e) => e.track_id))];
  const trRes = await sbFetch(
    env,
    `tracks?id=in.(${trackIds.map(encodeURIComponent).join(',')})&select=id,embedding,album_or_collection,reciter_id,uploaded_by,language`
  );
  const trackRows = (await trRes.json().catch(() => [])) as Array<Record<string, unknown>>;
  const trackMap = new Map(trackRows.map((r) => [String(r.id), r]));

  // 3. Upsert actor_seen_items
  const seenRows = events.map((ev) => ({
    actor_id: ev.actor_id,
    track_id: ev.track_id,
    surface: ev.surface,
    seen_at: new Date().toISOString(),
  }));
  await sbFetch(env, 'actor_seen_items?on_conflict=actor_id,track_id,surface', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(seenRows),
  });

  // 4. Incremental Layer 1-4 updates per actor
  const byActor = new Map<string, TelemetryEventIn[]>();
  for (const ev of events) {
    const arr = byActor.get(ev.actor_id) || [];
    arr.push(ev);
    byActor.set(ev.actor_id, arr);
  }

  for (const [actorId, actorEvents] of byActor.entries()) {
    const profRes = await sbFetch(env, `user_taste_profiles?actor_id=eq.${encodeURIComponent(actorId)}&limit=1`);
    const profRows = (await profRes.json().catch(() => [])) as Array<Record<string, unknown>>;
    const existing = profRows[0] || {};

    let longVec = parseVector(existing.long_term_vector);
    let recentIds: string[] = Array.isArray(existing.recent_track_ids) ? [...(existing.recent_track_ids as string[])] : [];
    let skipIds: string[] = Array.isArray(existing.recent_skip_ids) ? [...(existing.recent_skip_ids as string[])] : [];
    const catWeights: Record<string, number> = { ...(existing.category_weights as Record<string, number> || {}) };
    const schWeights: Record<string, number> = { ...(existing.scholar_weights as Record<string, number> || {}) };
    let totalInt = Number(existing.total_interactions || 0);
    let userId = (existing.user_id as string | null) || null;

    for (const ev of actorEvents) {
      if (ev.user_id) userId = ev.user_id;
      const weight = SIGNAL_WEIGHTS[ev.event_type] ?? 0;
      if (weight === 0) continue;
      totalInt += 1;

      const tInfo = trackMap.get(ev.track_id);
      const tVec = parseVector(tInfo?.embedding);

      if (tVec) {
        if (weight > 0 || ev.event_type === 'skip_fast' || ev.event_type === 'dislike') {
          longVec = updateLongTermEma(longVec, tVec, weight);
        }
      }

      if (weight > 0) {
        recentIds = [ev.track_id, ...recentIds.filter((id) => id !== ev.track_id)].slice(0, 10);
      } else if (ev.event_type === 'skip_fast') {
        skipIds = [ev.track_id, ...skipIds.filter((id) => id !== ev.track_id)].slice(0, 10);
      }

      if (tInfo) {
        const catKey = String(tInfo.album_or_collection || 'naat').toLowerCase();
        const normCat = /quran/.test(catKey) ? 'quran' : /bayan/.test(catKey) ? 'bayan' : 'naat';
        catWeights[normCat] = Math.max(0.05, Math.min(1, (catWeights[normCat] ?? 0.33) * 0.9 + (weight > 0 ? 0.1 : 0)));
        const schId = String(tInfo.reciter_id || tInfo.uploaded_by || '');
        if (schId) {
          schWeights[schId] = Math.max(0, Math.min(1, (schWeights[schId] ?? 0.5) * 0.9 + (weight > 0 ? 0.1 : -0.05)));
        }
      }

      // Layer 4: Contextual Bandit stats update (context_bucket + global)
      const ctxBucket = ev.context_bucket || getHijriContext().contextBucket;
      for (const bucket of [ctxBucket, 'global']) {
        const bsRes = await sbFetch(
          env,
          `track_bandit_stats?track_id=eq.${encodeURIComponent(ev.track_id)}&context_bucket=eq.${encodeURIComponent(bucket)}&limit=1`
        );
        const bsRows = (await bsRes.json().catch(() => [])) as Array<{ alpha: number; beta: number; impressions: number }>;
        const cur = bsRows[0] || { alpha: 2.0, beta: 2.0, impressions: 0 };
        const newAlpha = weight > 0 ? cur.alpha + Math.min(2.0, weight / 3.0) : cur.alpha;
        const newBeta = weight < 0 ? cur.beta + Math.min(2.0, Math.abs(weight) / 3.0) : cur.beta;
        await sbFetch(env, 'track_bandit_stats?on_conflict=track_id,context_bucket', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            track_id: ev.track_id,
            context_bucket: bucket,
            alpha: newAlpha,
            beta: newBeta,
            impressions: Number(cur.impressions || 0) + 1,
            updated_at: new Date().toISOString(),
          }),
        });
      }

      // 5-second Moment Heatmap
      if (['replay', 'like', 'share', 'seek_to', 'jump_to_full'].includes(ev.event_type)) {
        const bucketIdx = Math.max(0, Math.floor((ev.position_sec || 0) / 5));
        const hmRes = await sbFetch(
          env,
          `track_moment_heatmap?track_id=eq.${encodeURIComponent(ev.track_id)}&bucket_idx=eq.${bucketIdx}&limit=1`
        );
        const hmRows = (await hmRes.json().catch(() => [])) as Array<Record<string, number>>;
        const curHm = hmRows[0] || { replay_hits: 0, like_hits: 0, seek_hits: 0, share_hits: 0, heat_score: 0 };
        const addScore = Math.max(1, weight);
        await sbFetch(env, 'track_moment_heatmap?on_conflict=track_id,bucket_idx', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            track_id: ev.track_id,
            bucket_idx: bucketIdx,
            replay_hits: (curHm.replay_hits || 0) + (ev.event_type === 'replay' ? 1 : 0),
            like_hits: (curHm.like_hits || 0) + (ev.event_type === 'like' ? 1 : 0),
            seek_hits: (curHm.seek_hits || 0) + (ev.event_type === 'seek_to' ? 1 : 0),
            share_hits: (curHm.share_hits || 0) + (ev.event_type === 'share' ? 1 : 0),
            heat_score: Number(curHm.heat_score || 0) + addScore,
            updated_at: new Date().toISOString(),
          }),
        });
      }
    }

    // Recompute Layer 3 real-time session vector from last 5 positive & recent skip vectors
    const topPosIds = recentIds.slice(0, 5);
    const posVecs: number[][] = [];
    for (const id of topPosIds) {
      let v = parseVector(trackMap.get(id)?.embedding);
      if (!v) {
        const rr = await sbFetch(env, `tracks?id=eq.${encodeURIComponent(id)}&select=embedding&limit=1`);
        const rrows = (await rr.json().catch(() => [])) as Array<{ embedding: unknown }>;
        v = parseVector(rrows[0]?.embedding);
      }
      if (v) posVecs.push(v);
    }
    const skipVecs: number[][] = [];
    for (const id of skipIds.slice(0, 5)) {
      const v = parseVector(trackMap.get(id)?.embedding);
      if (v) skipVecs.push(v);
    }
    const sessionVec = computeSessionVector(posVecs, skipVecs);

    await sbFetch(env, 'user_taste_profiles?on_conflict=actor_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        actor_id: actorId,
        user_id: userId,
        long_term_vector: formatVector(longVec),
        session_vector: formatVector(sessionVec),
        recent_track_ids: recentIds,
        recent_skip_ids: skipIds,
        category_weights: catWeights,
        scholar_weights: schWeights,
        total_interactions: totalInt,
        updated_at: new Date().toISOString(),
      }),
    });
  }
}

async function fetchCandidatesAndProfile(
  env: EnvLike,
  actorId: string,
  surface: string,
  contextBucket: string,
  limit = 160
): Promise<{ candidates: CandidateTrack[]; profile: TasteProfile | null }> {
  const [candRes, profRes] = await Promise.all([
    sbFetch(env, 'rpc/get_recommendation_candidates', {
      method: 'POST',
      body: JSON.stringify({
        p_actor_id: actorId,
        p_surface: surface,
        p_context_bucket: contextBucket,
        p_limit: limit,
      }),
    }),
    sbFetch(
      env,
      `user_taste_profiles?actor_id=eq.${encodeURIComponent(actorId)}&select=actor_id,total_interactions,category_weights,scholar_weights,recent_track_ids,recent_skip_ids&limit=1`
    ),
  ]);

  const candidates = (await candRes.json().catch(() => [])) as CandidateTrack[];
  const profRows = (await profRes.json().catch(() => [])) as TasteProfile[];
  return {
    candidates: Array.isArray(candidates) ? candidates : [],
    profile: profRows[0] || null,
  };
}

export async function handleRecommenderRoutes(
  request: Request,
  env: EnvLike,
  ctx: ExecutionContext,
  url: URL,
  cors: Record<string, string>
): Promise<Response | null> {
  const { pathname } = url;

  if (request.method === 'POST' && pathname === '/api/ai/embed-track') {
    return handleEmbedTrack(request, env, cors);
  }

  if (request.method === 'POST' && pathname === '/api/ai/backfill-embeddings') {
    return handleBackfillEmbeddings(request, env, cors);
  }

  if (request.method === 'POST' && pathname === '/api/telemetry/batch') {
    const body = (await request.json().catch(() => ({}))) as { events?: TelemetryEventIn[] };
    const events = Array.isArray(body?.events) ? body.events.slice(0, 50) : [];
    if (!events.length) return jsonResp({ ok: true, ingested: 0 }, 200, cors);
    const cf = (request as Request & { cf?: { country?: string; city?: string } }).cf;
    ctx.waitUntil(processTelemetryBackground(events, env, cf?.country || null, cf?.city || null));
    return jsonResp({ ok: true, ingested: events.length }, 202, cors);
  }

  if (request.method === 'GET' && pathname === '/api/feed/lamhat') {
    const actorId = url.searchParams.get('actor_id') || 'device:guest';
    const limit = Math.min(40, Math.max(1, Number(url.searchParams.get('limit') || 15)));
    const categoryFilter = url.searchParams.get('category') || undefined;
    const hijri = getHijriContext();

    const { candidates, profile } = await fetchCandidatesAndProfile(env, actorId, 'lamhat', hijri.contextBucket, 160);
    const ranked = rankAndDiversify(candidates, profile, hijri, {
      surface: 'lamhat',
      limit,
      filterCategory: categoryFilter,
    });

    return jsonResp({ ok: true, actor_id: actorId, context: hijri.contextBucket, items: ranked }, 200, cors);
  }

  if (request.method === 'GET' && pathname === '/api/feed/home') {
    const actorId = url.searchParams.get('actor_id') || 'device:guest';
    const tzOffset = Number(url.searchParams.get('tz_offset') || 0);
    const hijri = getHijriContext(new Date(), tzOffset);

    const { candidates, profile } = await fetchCandidatesAndProfile(env, actorId, 'home', hijri.contextBucket, 160);
    const ranked = rankAndDiversify(candidates, profile, hijri, { surface: 'home', limit: 60 });

    const shelves = [
      { id: 'replays', title: 'Because You Replayed...', items: ranked.filter((i) => i.session_sim > 0.25 || i.collab_score > 0.15).slice(0, 12) },
      { id: 'most_replayed', title: 'Most Replayed Moments', items: ranked.filter((i) => i.highlight_start_sec > 0 || i.is_virtual_highlight).slice(0, 12) },
      { id: 'trending', title: 'Trending Across Lawaih', items: [...ranked].sort((a, b) => b.trend_score - a.trend_score).slice(0, 12) },
      { id: 'contextual', title: hijri.isFridayWindow ? 'Jumuah Essential Listening' : `Selected for ${hijri.contextBucket}`, items: ranked.slice(0, 12) },
      { id: 'discover', title: 'Discover New Scholars', items: [...ranked].sort((a, b) => b.thompson_sample - a.thompson_sample).slice(0, 12) },
    ];

    return jsonResp({ ok: true, actor_id: actorId, context: hijri, shelves }, 200, cors);
  }

  if (request.method === 'GET' && pathname === '/api/feed/autoplay') {
    const actorId = url.searchParams.get('actor_id') || 'device:guest';
    const currentTrackId = url.searchParams.get('current_track_id') || '';
    const limit = Math.min(25, Math.max(1, Number(url.searchParams.get('limit') || 10)));
    const hijri = getHijriContext();

    const { candidates, profile } = await fetchCandidatesAndProfile(env, actorId, 'autoplay', hijri.contextBucket, 120);
    const filtered = candidates.filter((c) => c.track_id !== current_trackId);
    const queue = rankAndDiversify(filtered, profile, hijri, { surface: 'autoplay', limit });

    return jsonResp({ ok: true, current_track_id: currentTrackId, items: queue }, 200, cors);
  }

  if (request.method === 'POST' && pathname === '/api/search/log') {
    const body = (await request.json().catch(() => ({}))) as {
      actor_id?: string;
      query?: string;
      results_count?: number;
      clicked_track_id?: string | null;
    };
    const qRaw = String(body.query || '').trim();
    if (!qRaw) return jsonResp({ ok: false, error: 'query required' }, 400, cors);
    const cf = (request as Request & { cf?: { country?: string } }).cf;
    ctx.waitUntil(
      sbFetch(env, 'search_events', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          actor_id: body.actor_id || 'device:guest',
          query_raw: qRaw,
          query_normalized: qRaw.toLowerCase().replace(/\s+/g, ' '),
          results_count: Number(body.results_count || 0),
          clicked_track_id: body.clicked_track_id || null,
          country: cf?.country || null,
        }),
      }).then(() => {})
    );
    return jsonResp({ ok: true }, 202, cors);
  }

  if (request.method === 'GET' && pathname === '/api/search/trending') {
    const actorId = url.searchParams.get('actor_id') || 'device:guest';
    const [trendRes, { candidates, profile }] = await Promise.all([
      sbFetch(env, 'trending_topics?order=velocity_score.desc&limit=10'),
      fetchCandidatesAndProfile(env, actorId, 'search', getHijriContext().contextBucket, 40),
    ]);
    const trending = await trendRes.json().catch(() => []);
    const recommended = rankAndDiversify(candidates, profile, getHijriContext(), { surface: 'home', limit: 6 }).map((t) => ({
      track_id: t.track_id,
      term: t.title,
      reason: t.reason_label,
    }));

    return jsonResp({ ok: true, top_searches: Array.isArray(trending) ? trending : [], recommended_for_you: recommended }, 200, cors);
  }

  const heatmapMatch = pathname.match(/^\/api\/tracks\/([^/]+)\/heatmap$/);
  if (request.method === 'GET' && heatmapMatch) {
    const trackId = decodeURIComponent(heatmapMatch[1]);
    const cacheKey = `heatmap:${trackId}`;
    if (env.LAWAIH_KV) {
      const cached = await env.LAWAIH_KV.get(cacheKey, 'json');
      if (cached) return jsonResp(cached, 200, cors, { 'Cache-Control': 'public, max-age=900' });
    }
    const hmRes = await sbFetch(
      env,
      `track_moment_heatmap?track_id=eq.${encodeURIComponent(trackId)}&select=bucket_idx,heat_score&order=bucket_idx.asc`
    );
    const rows = (await hmRes.json().catch(() => [])) as Array<{ bucket_idx: number; heat_score: number }>;
    const maxHeat = Math.max(1, ...rows.map((r) => Number(r.heat_score || 0)));
    const maxBucket = rows.length ? Math.max(...rows.map((r) => r.bucket_idx)) : 0;
    const normalized = new Array<number>(Math.max(1, maxBucket + 1)).fill(0);
    for (const r of rows) {
      normalized[r.bucket_idx] = Number((Number(r.heat_score || 0) / maxHeat).toFixed(3));
    }
    const payload = { ok: true, track_id: trackId, bucket_seconds: 5, heatmap: normalized };
    if (env.LAWAIH_KV) {
      ctx.waitUntil(env.LAWAIH_KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: 900 }));
    }
    return jsonResp(payload, 200, cors, { 'Cache-Control': 'public, max-age=900' });
  }

  return null;
}
