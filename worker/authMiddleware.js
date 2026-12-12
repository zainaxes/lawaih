/**
 * Taffarus Phase 0 — Server-Side Supabase JWT Auth Middleware & /api/v1 Envelope Helpers
 *
 * Security invariants:
 *  - Verifies every Bearer JWT directly with Supabase Auth (`/auth/v1/user`)
 *  - Loads authoritative `user_profiles.role` from Supabase via service role (never trusts client claims)
 *  - Restricts CORS on authenticated endpoints to explicit Taffarus / dev origins (no wildcard `*`)
 *  - Uniform `/api/v1/*` JSON envelope: `{ ok, data, next_cursor, error }`
 */

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_AUTH_ORIGINS = new Set([
  'https://tafarrus.com',
  'https://www.tafarrus.com',
  'https://creator.tafarrus.com',
  'https://creators.tafarrus.com',
  'https://taffarus.com',
  'https://www.taffarus.com',
  'https://creator.taffarus.com',
  'https://creators.taffarus.com',
  'https://lawaih.help-zyd.workers.dev',
  'http://localhost',
  'https://localhost',
  'http://localhost:3000',
  'http://localhost:8081',
  'http://127.0.0.1:3000',
  'capacitor://localhost',
  'ionic://localhost',
  'tauri://localhost',
]);

export function resolveAuthCorsOrigin(request) {
  const origin = request?.headers?.get?.('Origin') || '';
  if (!origin) return 'https://tafarrus.com';
  if (ALLOWED_AUTH_ORIGINS.has(origin)) return origin;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.(tafarrus|taffarus)\.com$/i.test(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.(tafarrus|lawaih)(-creators)?\.pages\.dev$/i.test(origin)) return origin;
  if (/^https:\/\/ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9.-]+\.run\.app$/i.test(origin)) return origin;
  return 'https://tafarrus.com';
}

export function buildAuthHeaders(request, extra = {}) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Access-Control-Allow-Origin': resolveAuthCorsOrigin(request),
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Client-Platform, X-App-Version, Range, X-Lawaih-User, X-Lawaih-Actor',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    'Vary': 'Origin',
    ...extra,
  };
}

export function v1Json(request, { ok = true, data = null, next_cursor = null, error = null }, status = 200) {
  return new Response(
    JSON.stringify({ ok, data, next_cursor, error }),
    {
      status,
      headers: buildAuthHeaders(request),
    }
  );
}

export function handleV1Preflight(request) {
  return new Response(null, {
    status: 204,
    headers: buildAuthHeaders(request, { 'Access-Control-Max-Age': '86400' }),
  });
}

export function getSupabaseConfig(env) {
  const url = String(env?.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const serviceKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = String(env?.SUPABASE_ANON_KEY || '').trim();
  return { url, serviceKey, anonKey };
}

/**
 * Parameterized helper for server-side Supabase PostgREST queries using service role.
 */
export async function supabaseServiceFetch(env, restPath, init = {}) {
  const { url, serviceKey } = getSupabaseConfig(env);
  if (!serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured');
  }
  const headers = new Headers(init.headers || {});
  headers.set('apikey', serviceKey);
  headers.set('Authorization', `Bearer ${serviceKey}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${url}/rest/v1/${restPath}`, {
    ...init,
    headers,
  });
}

/**
 * Extracts and validates the `Authorization: Bearer <jwt>` token from a Request.
 */
export function extractBearerToken(request) {
  const auth = request?.headers?.get?.('Authorization') || '';
  const match = auth.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/i);
  return match ? match[1] : null;
}

/**
 * Verifies a Supabase JWT server-side via `/auth/v1/user` and attaches
 * the user's authoritative `user_profiles` row (`role`, `verified_scholar_id`).
 *
 * Returns `{ ok: true, user, profile, token }` or `{ ok: false, response }`.
 */
export async function requireAuth(request, env, allowedRoles = null) {
  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      response: v1Json(
        request,
        { ok: false, data: null, error: 'Missing or invalid Bearer token' },
        401
      ),
    };
  }

  const { url, serviceKey, anonKey } = getSupabaseConfig(env);
  const apiKey = serviceKey || anonKey;
  if (!apiKey) {
    return {
      ok: false,
      response: v1Json(
        request,
        { ok: false, data: null, error: 'Server auth configuration unavailable' },
        503
      ),
    };
  }

  let authUser = null;
  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        response: v1Json(
          request,
          { ok: false, data: null, error: 'Invalid or expired session token' },
          401
        ),
      };
    }
    authUser = await res.json();
  } catch {
    return {
      ok: false,
      response: v1Json(
        request,
        { ok: false, data: null, error: 'Unable to verify session token' },
        502
      ),
    };
  }

  if (!authUser?.id || !UUID_RE.test(authUser.id)) {
    return {
      ok: false,
      response: v1Json(
        request,
        { ok: false, data: null, error: 'Invalid authenticated user identity' },
        401
      ),
    };
  }

  // Fetch authoritative profile/role using service role
  let profile = {
    id: authUser.id,
    display_name: authUser.user_metadata?.display_name || authUser.email?.split('@')[0] || 'Listener',
    role: 'listener',
    verified_scholar_id: null,
    preferred_languages: ['ur', 'ar', 'en'],
    default_qari_id: null,
    audio_quality_pref: 'auto',
    sleep_exclude_taste: true,
  };

  if (serviceKey) {
    try {
      const pRes = await supabaseServiceFetch(
        env,
        `user_profiles?id=eq.${encodeURIComponent(authUser.id)}&select=*&limit=1`
      );
      if (pRes.ok) {
        const rows = await pRes.json();
        if (Array.isArray(rows) && rows[0]) {
          profile = rows[0];
        } else {
          // Lazily materialize missing profile row for pre-existing Auth users
          await supabaseServiceFetch(env, 'user_profiles', {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: JSON.stringify({
              id: authUser.id,
              display_name: profile.display_name,
              role: 'listener',
            }),
          });
        }
      }
    } catch {
      // Keep default listener role on transient lookup failure (fail closed for privileged roles)
    }
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    if (!allowedRoles.includes(profile.role)) {
      return {
        ok: false,
        response: v1Json(
          request,
          { ok: false, data: null, error: 'Forbidden: insufficient role permissions' },
          403
        ),
      };
    }
  }

  return { ok: true, user: authUser, profile, token };
}
