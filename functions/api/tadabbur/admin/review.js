/**
 * Lawaih Tadabbur — Protected Private Admin Review API
 * Route: /api/tadabbur/admin/review
 *
 * Security invariants:
 * - Server-side re-authentication and role verification on EVERY read and write
 * - Zero direct browser storage credentials returned to clients
 * - Origin/CSRF validation for state-changing requests
 * - Strict payload size bound (32 KiB)
 * - Optimistic concurrency check (409 on stale reviewer tab)
 * - Cache-Control: no-store on all responses
 * - Never logs or exports private personal study data
 */

const MAX_BODY_BYTES = 32 * 1024;
const ALLOWED_ACTIONS = new Set(['submit_review', 'approve', 'reject', 'publish', 'withdraw']);
const ALLOWED_ORIGINS = new Set([
  'https://lawaih.zainaxes.com',
  'https://creator.lawaih.zainaxes.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

function isOriginAllowed(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // non-browser or same-origin navigation without Origin header
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const reqOrigin = new URL(request.url).origin;
    return origin === reqOrigin;
  } catch {
    return false;
  }
}

async function verifyAdminBearer(request, env) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) {
    return { ok: false, status: 401, code: 'MISSING_BEARER_TOKEN' };
  }
  const token = auth.slice(7).trim();
  if (!token || token.length > 4096) {
    return { ok: false, status: 401, code: 'INVALID_BEARER_TOKEN' };
  }

  const supabaseUrl = env?.SUPABASE_URL || env?.EXPO_PUBLIC_SUPABASE_URL;
  const supabaseAnon = env?.SUPABASE_ANON_KEY || env?.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnon) {
    return { ok: false, status: 503, code: 'ADMIN_AUTH_UNCONFIGURED' };
  }

  // Verify token with Supabase Auth server-side (never trust client-supplied role claims)
  const userRes = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: supabaseAnon,
    },
  });
  if (!userRes.ok) {
    return { ok: false, status: 401, code: 'INVALID_SESSION' };
  }
  const user = await userRes.json();
  if (!user?.id) {
    return { ok: false, status: 401, code: 'INVALID_USER' };
  }

  // Fetch active server-side role grants from tadabbur_role_grants
  const rolesRes = await fetch(
    `${supabaseUrl.replace(/\/$/, '')}/rest/v1/tadabbur_role_grants?user_id=eq.${encodeURIComponent(user.id)}&revoked_at=is.null&select=role_name`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnon,
      },
    }
  );
  if (!rolesRes.ok) {
    return { ok: false, status: 403, code: 'ROLE_CHECK_FAILED' };
  }
  const grants = await rolesRes.json();
  const roles = new Set(Array.isArray(grants) ? grants.map((g) => g.role_name) : []);
  if (roles.size === 0) {
    return { ok: false, status: 403, code: 'NO_TADABBUR_ADMIN_ROLE' };
  }
  return { ok: true, userId: user.id, roles, token, supabaseUrl: supabaseUrl.replace(/\/$/, ''), supabaseAnon };
}

export async function onRequestGet({ request, env }) {
  const auth = await verifyAdminBearer(request, env);
  if (!auth.ok) {
    return jsonResponse({ ok: false, code: auth.code }, auth.status);
  }
  const url = new URL(request.url);
  const surah = Number.parseInt(url.searchParams.get('surah') || '1', 10);
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) {
    return jsonResponse({ ok: false, code: 'INVALID_SURAH_PARAM' }, 400);
  }

  const revRes = await fetch(
    `${auth.supabaseUrl}/rest/v1/tadabbur_revisions?surah_number=eq.${surah}&order=updated_at.desc&limit=50`,
    {
      headers: {
        Authorization: `Bearer ${auth.token}`,
        apikey: auth.supabaseAnon,
      },
    }
  );
  if (!revRes.ok) {
    return jsonResponse({ ok: false, code: 'REVISION_QUERY_FAILED' }, 502);
  }
  const revisions = await revRes.json();
  return jsonResponse({
    ok: true,
    actor_id: auth.userId,
    roles: Array.from(auth.roles),
    revisions,
  });
}

export async function onRequestPost({ request, env }) {
  if (!isOriginAllowed(request)) {
    return jsonResponse({ ok: false, code: 'ORIGIN_NOT_ALLOWED' }, 403);
  }

  const contentLength = Number.parseInt(request.headers.get('Content-Length') || '0', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, code: 'PAYLOAD_TOO_LARGE' }, 413);
  }

  const auth = await verifyAdminBearer(request, env);
  if (!auth.ok) {
    return jsonResponse({ ok: false, code: auth.code }, auth.status);
  }

  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, code: 'PAYLOAD_TOO_LARGE' }, 413);
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return jsonResponse({ ok: false, code: 'INVALID_JSON' }, 400);
  }

  const { revision_id, action, expected_version_token, reason_code, notes } = body || {};
  if (typeof revision_id !== 'string' || !revision_id.trim()) {
    return jsonResponse({ ok: false, code: 'REVISION_ID_REQUIRED' }, 400);
  }
  if (!ALLOWED_ACTIONS.has(action)) {
    return jsonResponse({ ok: false, code: 'INVALID_ACTION' }, 400);
  }
  if ((action === 'reject' || action === 'withdraw') && (typeof reason_code !== 'string' || !reason_code.trim())) {
    return jsonResponse({ ok: false, code: 'REASON_CODE_REQUIRED' }, 400);
  }
  if ((action === 'approve' || action === 'reject') && !auth.roles.has('reviewer') && !auth.roles.has('mufti')) {
    return jsonResponse({ ok: false, code: 'ROLE_REQUIRED_REVIEWER' }, 403);
  }
  if (action === 'publish' && !auth.roles.has('publisher')) {
    return jsonResponse({ ok: false, code: 'ROLE_REQUIRED_PUBLISHER' }, 403);
  }

  // Forward to database RPC tadabbur_record_review with caller's verified JWT (RLS enforced in Postgres)
  const rpcRes = await fetch(`${auth.supabaseUrl}/rest/v1/rpc/tadabbur_record_review`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${auth.token}`,
      apikey: auth.supabaseAnon,
    },
    body: JSON.stringify({
      p_revision_id: revision_id,
      p_decision: action,
      p_expected_version: typeof expected_version_token === 'number' ? expected_version_token : null,
      p_reason_code: reason_code || null,
      p_notes: typeof notes === 'string' ? notes.slice(0, 1000) : '',
    }),
  });

  if (rpcRes.status === 409) {
    return jsonResponse({ ok: false, code: 'STALE_REVIEWER_TAB' }, 409);
  }
  if (!rpcRes.ok) {
    return jsonResponse({ ok: false, code: 'REVIEW_TRANSITION_REJECTED' }, rpcRes.status >= 400 ? rpcRes.status : 400);
  }
  const result = await rpcRes.json();
  return jsonResponse({ ok: true, result }, 200);
}
