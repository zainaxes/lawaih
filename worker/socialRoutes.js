/**
 * Taffarus Phase 3 — Social Lock-In, Viral Sharing & Creator Studio Routes
 * Cloudflare Worker Module (`worker/socialRoutes.js`)
 *
 * Routes:
 *  - POST /api/halqah/rooms              : Create a live Halqah room (supports Friday Surah Al-Kahf template)
 *  - GET  /api/halqah/:code              : Read Halqah room metadata + live Durable Object state
 *  - GET  /api/halqah/:code/ws           : Upgrade WebSocket into `env.HALQAH_ROOMS` Durable Object
 *  - POST /api/halqah/:code/colisten     : Record co-listening social-affinity edge into `item_cooccurrence`
 *  - POST /api/blend/invite              : Generate a 1-to-1 viral Blend invite link (`/blend/:token`)
 *  - POST /api/blend/accept              : Accept a Blend invite & fuse 50/50 vector playlist via `generate_blend_playlist`
 *  - GET  /api/blend/:token              : Fetch Blend playlist, Spiritual Harmony % & shared scholar badge
 *  - GET  /api/recap/:period             : Fetch Monthly / Ramadan / Annual Reflection Recap (`compute_user_recap`)
 *  - GET  /api/studio/diagnostics        : Scholar Algorithmic Tier Status, quality metrics & Rewind Heatmap
 *  - POST /api/studio/lamhat-clip        : Authenticated One-Tap Official Lamhat Clip Publisher
 */

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const ROOM_CODE_RE = /^[a-zA-Z0-9_-]{4,24}$/;
const TOKEN_RE = /^[a-zA-Z0-9_-]{6,48}$/;

const PHASE3_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Lawaih-User',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function p3Json(data, status = 200, cacheSec = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSec > 0 ? `public, max-age=${cacheSec}` : 'no-store',
      ...PHASE3_CORS_HEADERS,
    },
  });
}

function getSupabaseConfig(env) {
  return {
    url: (env?.SUPABASE_URL || env?.EXPO_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, ''),
    anonKey: env?.SUPABASE_ANON_KEY || env?.EXPO_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY,
    serviceKey: env?.SUPABASE_SERVICE_ROLE_KEY || '',
  };
}

async function sbFetch(env, pathAndQuery, { method = 'GET', body = null, useService = false, prefer = '' } = {}) {
  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const key = useService && serviceKey ? serviceKey : anonKey;
  if (useService && !serviceKey) {
    return { ok: false, status: 503, data: null, error: 'SUPABASE_SERVICE_ROLE_KEY not configured' };
  }
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
  if (prefer) headers.Prefer = prefer;
  try {
    const res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { ok: res.ok, status: res.status, data, error: res.ok ? null : text.slice(0, 300) };
  } catch (err) {
    return { ok: false, status: 502, data: null, error: err?.message || 'Supabase fetch failed' };
  }
}

function sanitizeUserId(raw) {
  const s = String(raw || '').trim();
  return s && SAFE_USER_ID_RE.test(s) ? s : null;
}

function sanitizeLabel(raw, maxLen = 64, fallback = '') {
  const s = String(raw || '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, maxLen);
  return s || fallback;
}

function randomShortCode(len = 8) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

// ============================================================================
// PURE EXPORTED HELPERS (TESTED BY PHASE 3 AUTOMATED VERIFICATION SUITE)
// ============================================================================

/**
 * Compute blended unit vector v_blend = normalize(0.5 * v_A + 0.5 * v_B)
 * and Spiritual Harmony % from cosine similarity.
 */
export function computeBlendVectorAndHarmony(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return { blendedVector: null, cosineSim: 0.72, harmonyPct: 81 };
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const sum = new Array(vecA.length);
  for (let i = 0; i < vecA.length; i += 1) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
    sum[i] = 0.5 * a + 0.5 * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  const cosineSim = denom > 1e-8 ? Math.max(-1, Math.min(1, dot / denom)) : 0;
  const harmonyPct = Math.max(52, Math.min(99, Math.round((Math.max(0, cosineSim) * 0.65 + 0.35) * 100)));

  let sumNormSq = 0;
  for (let i = 0; i < sum.length; i += 1) sumNormSq += sum[i] * sum[i];
  const sumNorm = Math.sqrt(sumNormSq);
  const blendedVector = sumNorm > 1e-8 ? sum.map((v) => Number((v / sumNorm).toFixed(6))) : sum;

  return {
    blendedVector,
    cosineSim: Number(cosineSim.toFixed(4)),
    harmonyPct,
  };
}

/**
 * Interleave 50/50 fair contribution Blend slate (15 from A, 15 from B).
 */
export function buildFairBlendSlate(tracksA = [], tracksB = [], limit = 30) {
  const half = Math.floor(limit / 2);
  const out = [];
  const used = new Set();
  const pickA = [];
  const pickB = [];

  for (const t of tracksA) {
    if (pickA.length >= half) break;
    if (t?.track_id && !used.has(t.track_id)) {
      used.add(t.track_id);
      pickA.push({ ...t, contributor: 'A' });
    }
  }
  for (const t of tracksB) {
    if (pickB.length >= half) break;
    if (t?.track_id && !used.has(t.track_id)) {
      used.add(t.track_id);
      pickB.push({ ...t, contributor: 'B' });
    }
  }

  const maxLen = Math.max(pickA.length, pickB.length);
  for (let i = 0; i < maxLen && out.length < limit; i += 1) {
    if (pickA[i]) out.push(pickA[i]);
    if (pickB[i] && out.length < limit) out.push(pickB[i]);
  }
  return out;
}

/**
 * Compute Scholar Algorithmic Tier from quality metrics (Stage 1 -> Stage 4).
 */
export function computeScholarAlgorithmicTier({ totalPlays = 0, completionRate = 0.6, earlySkipRate = 0.15 }) {
  if (totalPlays >= 500 && completionRate >= 0.65 && earlySkipRate < 0.22) {
    return { tier: 4, label: 'Stage 4 · Trending & Featured' };
  }
  if (totalPlays >= 150 && completionRate >= 0.55 && earlySkipRate < 0.28) {
    return { tier: 3, label: 'Stage 3 · Weekly Noor Discovery' };
  }
  if (totalPlays >= 25 && earlySkipRate < 0.32) {
    return { tier: 2, label: 'Stage 2 · Radio & Autoplay Rotation' };
  }
  return { tier: 1, label: 'Stage 1 · Seed Cohort Exploration' };
}

// ============================================================================
// 1. HALQAH ROUTES (/api/halqah/*)
// ============================================================================
export async function handleHalqahApi(request, env, pathname) {
  // POST /api/halqah/rooms -> Create a room (with Friday Surah Al-Kahf template support)
  if (pathname === '/api/halqah/rooms' && request.method === 'POST') {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return p3Json({ error: 'Invalid JSON body' }, 400);
    }

    const hostUserId = sanitizeUserId(body.userId || body.host_user_id || request.headers.get('X-Lawaih-User')) || `host_${randomShortCode(6)}`;
    const hostName = sanitizeLabel(body.hostName || body.host_name, 40, 'Host');
    const templateType = ['custom', 'friday_kahf', 'tahajjud_mulk', 'seerah_circle', 'naat_mehfil'].includes(body.template_type)
      ? body.template_type
      : 'custom';
    const defaultTitles = {
      friday_kahf: 'Jumu’ah Halqah · Surah Al-Kahf',
      tahajjud_mulk: 'Night Halqah · Surah Al-Mulk & Calm Tilawat',
      seerah_circle: 'Seerah & Sunnah Study Circle',
      naat_mehfil: 'Mehfil-e-Naat & Durood Sharif',
      custom: `${hostName}'s Taffarus Halqah`,
    };
    const title = sanitizeLabel(body.title, 80, defaultTitles[templateType]);
    const queueMode = body.queue_mode === 'collaborative' ? 'collaborative' : 'host_only';
    const roomCode = randomShortCode(7);

    // Resolve initial track (for Friday Al-Kahf / Night Al-Mulk templates if no track passed)
    let trackMeta = body.track && typeof body.track === 'object' ? body.track : null;
    if (!trackMeta && (templateType === 'friday_kahf' || templateType === 'tahajjud_mulk')) {
      const targetSurah = templateType === 'friday_kahf' ? 18 : 67;
      const tRes = await sbFetch(
        env,
        `public_verified_tracks?category_slug=eq.quran&surah_number=eq.${targetSurah}&select=id,title,reciter_name,category_slug,cover_url,reciter_avatar_url,audio_320k_url,audio_64k_url,duration_sec,surah_number,quran_com_reciter_id&limit=1`
      );
      if (tRes.ok && Array.isArray(tRes.data) && tRes.data[0]) {
        const t = tRes.data[0];
        trackMeta = {
          id: t.id,
          title: t.title,
          reciter_name: t.reciter_name || 'Verified Qari',
          category_slug: t.category_slug || 'quran',
          cover_url: t.cover_url || t.reciter_avatar_url,
          audio_url: t.audio_320k_url || t.audio_64k_url,
          duration_sec: t.duration_sec || 300,
          surah_number: t.surah_number,
          quran_com_reciter_id: t.quran_com_reciter_id,
        };
      }
    }

    const trackId = UUID_RE.test(String(trackMeta?.id || '')) ? String(trackMeta.id) : null;

    if (env.SUPABASE_SERVICE_ROLE_KEY) {
      await sbFetch(env, 'halqah_rooms', {
        method: 'POST',
        body: [
          {
            room_code: roomCode,
            title,
            template_type: templateType,
            host_user_id: hostUserId,
            host_name: hostName,
            queue_mode: queueMode,
            current_track_id: trackId,
            playback_state: trackId ? 'playing' : 'paused',
          },
        ],
        useService: true,
        prefer: 'return=minimal',
      });
    }

    // Initialize Durable Object state if binding is active
    if (env.HALQAH_ROOMS) {
      const stub = env.HALQAH_ROOMS.get(env.HALQAH_ROOMS.idFromName(roomCode));
      await stub.fetch('https://halqah.internal/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room_code: roomCode,
          title,
          template_type: templateType,
          host_id: hostUserId,
          host_name: hostName,
          queue_mode: queueMode,
          track_id: trackId,
          track_meta: trackMeta,
          playback_state: trackId ? 'playing' : 'paused',
          position_ms: 0,
        }),
      });
    }

    return p3Json({
      ok: true,
      room_code: roomCode,
      title,
      template_type: templateType,
      host_id: hostUserId,
      host_name: hostName,
      queue_mode: queueMode,
      track_meta: trackMeta,
      share_url: `https://taffarus.com/halqah/${roomCode}`,
    });
  }

  // Match /api/halqah/:code(/ws|/colisten)?
  const parts = pathname.split('/').filter(Boolean); // ['api', 'halqah', code, sub?]
  const code = parts[2] || '';
  const sub = parts[3] || '';
  if (!ROOM_CODE_RE.test(code)) {
    return p3Json({ error: 'Invalid Halqah room code' }, 400);
  }

  // WebSocket Upgrade -> Durable Object HalqahRoomDO
  if (sub === 'ws') {
    if (!env.HALQAH_ROOMS) {
      return p3Json({ error: 'HALQAH_ROOMS Durable Object binding not configured' }, 503);
    }
    const stub = env.HALQAH_ROOMS.get(env.HALQAH_ROOMS.idFromName(code));
    const reqUrl = new URL(request.url);
    reqUrl.searchParams.set('code', code);
    return stub.fetch(new Request(reqUrl.toString(), request));
  }

  // POST /api/halqah/:code/colisten -> Write high-weight co-listening edge into item_cooccurrence
  if (sub === 'colisten' && request.method === 'POST') {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return p3Json({ error: 'Invalid JSON' }, 400);
    }
    const sourceId = String(body.source_track_id || '').trim();
    const targetId = String(body.target_track_id || '').trim();
    if (!UUID_RE.test(sourceId) || !UUID_RE.test(targetId) || sourceId === targetId) {
      return p3Json({ ok: true, skipped: true });
    }
    if (env.SUPABASE_SERVICE_ROLE_KEY) {
      await sbFetch(env, 'item_cooccurrence?on_conflict=source_item_id,target_item_id,edge_type', {
        method: 'POST',
        body: [
          {
            source_item_id: sourceId,
            target_item_id: targetId,
            edge_type: 'session_cooccur',
            weight: 2.4,
            transition_count: 1,
            updated_at: new Date().toISOString(),
          },
        ],
        useService: true,
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    }
    return p3Json({ ok: true });
  }

  // GET /api/halqah/:code -> Room snapshot
  if (request.method === 'GET' && !sub) {
    if (env.HALQAH_ROOMS) {
      const stub = env.HALQAH_ROOMS.get(env.HALQAH_ROOMS.idFromName(code));
      const doRes = await stub.fetch('https://halqah.internal/state');
      if (doRes.ok) {
        const state = await doRes.json();
        return p3Json({ ok: true, room: state });
      }
    }
    const dbRes = await sbFetch(env, `halqah_rooms?room_code=eq.${encodeURIComponent(code)}&limit=1`);
    const row = Array.isArray(dbRes.data) ? dbRes.data[0] : null;
    if (!row) return p3Json({ error: 'Halqah room not found' }, 404);
    return p3Json({ ok: true, room: row });
  }

  return p3Json({ error: 'Not found' }, 404);
}

// ============================================================================
// 2. TAFFARUS BLEND ROUTES (/api/blend/*)
// ============================================================================
export async function handleBlendApi(request, env, pathname) {
  // POST /api/blend/invite -> Create 1-to-1 invite link
  if (pathname === '/api/blend/invite' && request.method === 'POST') {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return p3Json({ error: 'Invalid JSON body' }, 400);
    }
    const creatorUserId = sanitizeUserId(body.userId || request.headers.get('X-Lawaih-User'));
    if (!creatorUserId) return p3Json({ error: 'Valid userId is required' }, 400);
    const creatorName = sanitizeLabel(body.creatorName, 40, 'A Friend');
    const token = `bld_${randomShortCode(10)}`;

    if (env.SUPABASE_SERVICE_ROLE_KEY) {
      await sbFetch(env, 'blend_invites', {
        method: 'POST',
        body: [
          {
            invite_token: token,
            creator_user_id: creatorUserId,
            creator_name: creatorName,
            status: 'pending',
          },
        ],
        useService: true,
        prefer: 'return=minimal',
      });
    }

    return p3Json({
      ok: true,
      invite_token: token,
      creator_name: creatorName,
      share_url: `https://taffarus.com/blend/${token}`,
    });
  }

  // POST /api/blend/accept -> Accept invite & fuse 50/50 vector playlist
  if (pathname === '/api/blend/accept' && request.method === 'POST') {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return p3Json({ error: 'Invalid JSON body' }, 400);
    }
    const token = String(body.invite_token || body.token || '').trim();
    const userB = sanitizeUserId(body.userId || request.headers.get('X-Lawaih-User'));
    if (!TOKEN_RE.test(token) || !userB) {
      return p3Json({ error: 'Valid invite_token and userId are required' }, 400);
    }
    const userBName = sanitizeLabel(body.userName, 40, 'You');

    let userA = sanitizeUserId(body.creatorUserId) || 'lawaih_seed_a';
    let userAName = sanitizeLabel(body.creatorName, 40, 'Your Friend');

    if (env.SUPABASE_SERVICE_ROLE_KEY) {
      const invRes = await sbFetch(env, `blend_invites?invite_token=eq.${encodeURIComponent(token)}&limit=1`, {
        useService: true,
      });
      const inv = Array.isArray(invRes.data) ? invRes.data[0] : null;
      if (inv) {
        userA = inv.creator_user_id;
        userAName = inv.creator_name || userAName;
      }

      const blendRes = await sbFetch(env, 'rpc/generate_blend_playlist', {
        method: 'POST',
        body: {
          p_user_a: userA,
          p_user_b: userB,
          p_user_a_name: userAName,
          p_user_b_name: userBName,
          p_invite_token: token,
        },
        useService: true,
      });

      if (blendRes.ok && blendRes.data) {
        await sbFetch(env, `blend_invites?invite_token=eq.${encodeURIComponent(token)}`, {
          method: 'PATCH',
          body: {
            accepted_by_user_id: userB,
            accepted_by_name: userBName,
            blend_playlist_id: blendRes.data.id || null,
            status: 'accepted',
            accepted_at: new Date().toISOString(),
          },
          useService: true,
          prefer: 'return=minimal',
        });
        return p3Json({ ok: true, blend: blendRes.data });
      }
    }

    return p3Json({
      ok: true,
      blend: {
        invite_token: token,
        user_a: userA,
        user_b: userB,
        user_a_name: userAName,
        user_b_name: userBName,
        harmony_pct: 84,
        shared_top_reciter_name: 'Verified Sunni Voices',
        tracks: [],
      },
    });
  }

  // GET /api/blend/:token -> Fetch existing invite or live Blend playlist
  const parts = pathname.split('/').filter(Boolean);
  const token = parts[2] || '';
  if (request.method === 'GET' && TOKEN_RE.test(token)) {
    if (env.SUPABASE_SERVICE_ROLE_KEY) {
      const plRes = await sbFetch(env, `blend_playlists?invite_token=eq.${encodeURIComponent(token)}&limit=1`, {
        useService: true,
      });
      const pl = Array.isArray(plRes.data) ? plRes.data[0] : null;
      if (pl) {
        return p3Json({
          ok: true,
          status: 'accepted',
          blend: {
            ...pl,
            tracks: Array.isArray(pl.track_entries) ? pl.track_entries : [],
          },
        });
      }

      const invRes = await sbFetch(env, `blend_invites?invite_token=eq.${encodeURIComponent(token)}&limit=1`, {
        useService: true,
      });
      const inv = Array.isArray(invRes.data) ? invRes.data[0] : null;
      if (inv) {
        return p3Json({
          ok: true,
          status: inv.status,
          invite: {
            invite_token: inv.invite_token,
            creator_name: inv.creator_name,
            created_at: inv.created_at,
          },
        });
      }
    }
    return p3Json({
      ok: true,
      status: 'pending',
      invite: { invite_token: token, creator_name: 'A Taffarus Listener' },
    });
  }

  return p3Json({ error: 'Not found' }, 404);
}

// ============================================================================
// 3. REFLECTION RECAP ROUTE (GET /api/recap/:period)
// ============================================================================
export async function handleRecapApi(request, env, pathname) {
  if (request.method !== 'GET') return p3Json({ error: 'Method not allowed' }, 405);

  const reqUrl = new URL(request.url);
  const parts = pathname.split('/').filter(Boolean); // ['api', 'recap', period]
  const rawPeriod = (parts[2] || 'monthly').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'monthly';
  const userId = sanitizeUserId(reqUrl.searchParams.get('userId') || request.headers.get('X-Lawaih-User'));
  if (!userId) return p3Json({ error: 'Valid userId is required' }, 400);

  if (env.SUPABASE_SERVICE_ROLE_KEY) {
    const res = await sbFetch(env, 'rpc/compute_user_recap', {
      method: 'POST',
      body: { p_user_id: userId, p_period_key: rawPeriod },
      useService: true,
    });
    if (res.ok && res.data) {
      return p3Json({ ok: true, recap: res.data });
    }
  }

  return p3Json({
    ok: true,
    recap: {
      user_id: userId,
      period_key: rawPeriod,
      total_minutes: 0,
      format_minutes: { quran: 0, lecture: 0, naat: 0, book: 0 },
      temporal_badge: 'Daily Seeker of Light',
      temporal_badge_subtitle: 'Weaving Quran and authentic Sunni knowledge into your day',
      longest_streak_days: 1,
    },
  });
}

// ============================================================================
// 4. SCHOLAR & CREATOR STUDIO ROUTES (/api/studio/*)
// ============================================================================
async function authorizeStudioRequest(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return false;
  if (env.REC_ADMIN_SECRET && bearer === env.REC_ADMIN_SECRET) return true;
  if (env.SUPABASE_SERVICE_ROLE_KEY && bearer === env.SUPABASE_SERVICE_ROLE_KEY) return true;

  const { url, anonKey } = getSupabaseConfig(env);
  try {
    const uRes = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${bearer}` },
    });
    if (!uRes.ok) return false;
    const user = await uRes.json();
    if (!user?.id || !UUID_RE.test(user.id)) return false;
    const cpRes = await sbFetch(env, `creator_profiles?id=eq.${user.id}&select=role,is_verified,is_banned&limit=1`, {
      useService: true,
    });
    const cp = Array.isArray(cpRes.data) ? cpRes.data[0] : null;
    if (!cp || cp.is_banned) return false;
    return cp.role === 'admin' || Boolean(cp.is_verified);
  } catch {
    return false;
  }
}

async function authorizeStudioDiagnosticsRequest(request, env, scholarId) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return { status: 401, error: 'Unauthorized: creator or admin sign-in required' };
  if (env.REC_ADMIN_SECRET && bearer === env.REC_ADMIN_SECRET) return { status: 200 };
  if (env.SUPABASE_SERVICE_ROLE_KEY && bearer === env.SUPABASE_SERVICE_ROLE_KEY) return { status: 200 };

  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const apiKey = serviceKey || anonKey;
  if (!apiKey) return { status: 401, error: 'Unauthorized' };

  try {
    const uRes = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: apiKey, Authorization: `Bearer ${bearer}` },
    });
    if (!uRes.ok) return { status: 401, error: 'Invalid or expired session token' };
    const user = await uRes.json();
    if (!user?.id || !UUID_RE.test(user.id)) {
      return { status: 401, error: 'Invalid user identity' };
    }

    const [cpRes, upRes] = await Promise.all([
      sbFetch(
        env,
        `creator_profiles?id=eq.${encodeURIComponent(user.id)}&select=role,is_verified,is_banned,linked_reciter_id&limit=1`,
        { useService: true }
      ),
      sbFetch(
        env,
        `user_profiles?id=eq.${encodeURIComponent(user.id)}&select=role,verified_scholar_id&limit=1`,
        { useService: true }
      ),
    ]);

    const cp = Array.isArray(cpRes.data) ? cpRes.data[0] : null;
    const up = Array.isArray(upRes.data) ? upRes.data[0] : null;

    if (cp?.is_banned) {
      return { status: 403, error: 'Forbidden: creator account is suspended' };
    }

    const isAdmin = cp?.role === 'admin' || up?.role === 'admin';
    const ownsScholar =
      user.id === scholarId ||
      (cp?.linked_reciter_id && String(cp.linked_reciter_id) === scholarId) ||
      (up?.verified_scholar_id && String(up.verified_scholar_id) === scholarId);

    if (!isAdmin && !ownsScholar) {
      return { status: 403, error: 'Forbidden: insufficient privilege for requested scholar diagnostics' };
    }

    return { status: 200, userId: user.id };
  } catch {
    return { status: 401, error: 'Unauthorized' };
  }
}

export async function handleCreatorStudioApi(request, env, pathname) {
  // GET /api/studio/diagnostics?scholarId=<uuid> (authenticated owner or admin ONLY)
  if (pathname === '/api/studio/diagnostics' && request.method === 'GET') {
    const reqUrl = new URL(request.url);
    const scholarId = String(reqUrl.searchParams.get('scholarId') || '').trim();
    if (!UUID_RE.test(scholarId)) {
      return p3Json({ error: 'Valid UUID scholarId is required' }, 400);
    }

    const authz = await authorizeStudioDiagnosticsRequest(request, env, scholarId);
    if (authz.status !== 200) {
      return p3Json({ error: authz.error || 'Unauthorized' }, authz.status);
    }

    const res = await sbFetch(env, 'rpc/get_creator_diagnostics', {
      method: 'POST',
      body: { p_scholar_id: scholarId },
      useService: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
    });

    if (res.ok && res.data?.ok) {
      return p3Json(res.data);
    }

    return p3Json({ error: res.error || 'Could not load diagnostics' }, 404);
  }

  // POST /api/studio/lamhat-clip -> One-Tap Official Lamhat Clip Publisher (authenticated)
  if (pathname === '/api/studio/lamhat-clip' && request.method === 'POST') {
    const authorized = await authorizeStudioRequest(request, env);
    if (!authorized) {
      return p3Json({ error: 'Unauthorized: verified creator or admin sign-in required' }, 401);
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      return p3Json({ error: 'Invalid JSON body' }, 400);
    }

    const trackId = String(body.track_id || '').trim();
    if (!UUID_RE.test(trackId)) return p3Json({ error: 'Valid UUID track_id is required' }, 400);

    const startSec = Math.max(0, Math.round(Number(body.clip_start_sec) || 0));
    const rawEnd = Math.round(Number(body.clip_end_sec) || startSec + 30);
    const endSec = Math.max(startSec + 15, Math.min(startSec + 45, rawEnd));
    const captionPreview = sanitizeLabel(body.caption_preview, 180, '');

    if (!env.SUPABASE_SERVICE_ROLE_KEY) {
      return p3Json({ error: 'SUPABASE_SERVICE_ROLE_KEY not configured' }, 503);
    }

    const upsertRes = await sbFetch(env, 'lamhat_clips?on_conflict=track_id', {
      method: 'POST',
      body: [
        {
          track_id: trackId,
          clip_start_sec: startSec,
          clip_end_sec: endSec,
          hook_source: 'editorial',
          caption_preview: captionPreview || null,
          is_active: true,
          updated_at: new Date().toISOString(),
        },
      ],
      useService: true,
      prefer: 'resolution=merge-duplicates,return=minimal',
    });

    if (!upsertRes.ok) {
      return p3Json({ error: upsertRes.error || 'Failed to publish Lamhat clip' }, 502);
    }

    return p3Json({
      ok: true,
      track_id: trackId,
      clip_start_sec: startSec,
      clip_end_sec: endSec,
      hook_source: 'editorial',
    });
  }

  return p3Json({ error: 'Not found' }, 404);
}
