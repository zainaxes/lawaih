// Supabase Edge Function: auth-password
// Unified Google + Email/Password identity endpoints:
// - GET  /me              -> profile + has_password + badge_tier (never password_hash)
// - POST /login           -> rate-limited Email/Password login for accounts with has_password=true
// - POST /password        -> create first password (with 15m step-up check) or change password
// - POST /forgot-password -> rate-limited, SHA-256 single-use token, anti-enumeration 200 OK
// - POST /reset-password  -> verify SHA-256 token, update password, revoke sessions

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { Buffer } from 'node:buffer';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const ALLOWED_ORIGINS = new Set([
  'https://creator.lawaih.zainaxes.com', 'https://creators.lawaih.zainaxes.com',
  'https://lawaih.zainaxes.com',
  'http://localhost:3000',
  'http://localhost:8081',
]);

const COMMON_BREACHED_PASSWORDS = new Set([
  'password',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'password123',
  'admin123',
  'letmein123',
  'welcome123',
  'iloveyou1',
  'abc12345',
  '11111111',
]);

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowOrigin =
    ALLOWED_ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin)
      ? origin
      : 'https://creator.lawaih.zainaxes.com';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  };
}

function jsonResponse(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cors,
    },
  });
}

function sha256Hex(val: string): string {
  return createHash('sha256').update(val).digest('hex');
}

function hashPasswordScrypt(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$16384$8$1$${salt}$${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!salt || !expectedHex || !Number.isFinite(N)) return false;
  const derived = scryptSync(password, salt, 64, { N, r, p });
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

function decodeJwtIat(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const json = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json?.iat === 'number' ? json.iat : null;
  } catch {
    return null;
  }
}

function getClientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

async function checkRateLimit(
  adminClient: any,
  key: string,
  maxAttempts: number,
  windowMinutes: number,
  incrementOnCall = false
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const windowMs = windowMinutes * 60 * 1000;
  const { data: row } = await adminClient
    .from('auth_rate_limits')
    .select('*')
    .eq('key', key)
    .maybeSingle();

  if (!row) {
    if (incrementOnCall) {
      await adminClient.from('auth_rate_limits').upsert({
        key,
        attempts: 1,
        window_start: new Date(now).toISOString(),
      });
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  const startMs = new Date(row.window_start).getTime();
  if (now - startMs >= windowMs) {
    await adminClient.from('auth_rate_limits').upsert({
      key,
      attempts: incrementOnCall ? 1 : 0,
      window_start: new Date(now).toISOString(),
    });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (row.attempts >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - startMs)) / 1000)),
    };
  }

  if (incrementOnCall) {
    await adminClient
      .from('auth_rate_limits')
      .update({ attempts: row.attempts + 1 })
      .eq('key', key);
  }
  return { allowed: true, retryAfterSec: 0 };
}

async function incrementRateLimit(adminClient: any, key: string, windowMinutes: number) {
  await checkRateLimit(adminClient, key, 999999, windowMinutes, true);
}

function validateNewPassword(pw: string): string | null {
  if (typeof pw !== 'string' || pw.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (pw.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (COMMON_BREACHED_PASSWORDS.has(pw.toLowerCase().trim())) {
    return 'This password is too common. Please choose a stronger password or passphrase.';
  }
  return null;
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server configuration missing.' }, 500, cors);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
    const anonClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      auth: { persistSession: false },
    });

    const url = new URL(req.url);
    const fnPath = url.pathname.replace(/^.*\/auth-password\/?/, '').replace(/^\/+|\/+$/g, '');
    const clientIp = getClientIp(req);

    // 1. GET /me -> Safe profile + has_password + badge_tier (never password_hash)
    if (req.method === 'GET' && fnPath === 'me') {
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        return jsonResponse({ error: 'Authentication required.' }, 401, cors);
      }
      const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
      if (userErr || !userData?.user) {
        return jsonResponse({ error: 'Invalid or expired session.' }, 401, cors);
      }
      const { data: profile } = await adminClient
        .from('creator_profiles')
        .select('*, badge_tier:badge_tiers(*)')
        .eq('id', userData.user.id)
        .maybeSingle();

      return jsonResponse(
        {
          ok: true,
          user: {
            id: userData.user.id,
            email: userData.user.email,
            app_metadata: userData.user.app_metadata,
          },
          profile: profile || null,
          has_password: Boolean(profile?.has_password),
          badge_tier: profile?.badge_tier || null,
        },
        200,
        cors
      );
    }

    // 2. POST /login -> Rate-limited Email + Password login
    if (req.method === 'POST' && fnPath === 'login') {
      const body = await req.json().catch(() => ({}));
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (!email || !password) {
        return jsonResponse({ error: 'Email and password are required.' }, 400, cors);
      }

      const limitKey = `login:${clientIp}:${email}`;
      const rl = await checkRateLimit(adminClient, limitKey, 5, 15, false);
      if (!rl.allowed) {
        return jsonResponse(
          { error: 'Too many failed login attempts. Please try again in 15 minutes.' },
          429,
          cors
        );
      }

      const { data: profile } = await adminClient
        .from('creator_profiles')
        .select('id, email, has_password, is_banned, account_origin')
        .ilike('email', email)
        .maybeSingle();

      if (profile && !profile.has_password) {
        await incrementRateLimit(adminClient, limitKey, 15);
        return jsonResponse(
          { error: "Use 'Continue with Google' to sign in, or reset/create a password." },
          400,
          cors
        );
      }

      if (profile?.is_banned) {
        return jsonResponse({ error: 'This account has been suspended.' }, 403, cors);
      }

      // Check stored scrypt hash when present
      if (profile) {
        const { data: secretRow } = await adminClient
          .from('creator_auth_secrets')
          .select('password_hash')
          .eq('user_id', profile.id)
          .maybeSingle();

        if (secretRow?.password_hash && !verifyPasswordScrypt(password, secretRow.password_hash)) {
          await incrementRateLimit(adminClient, limitKey, 15);
          return jsonResponse({ error: 'Invalid email or password.' }, 401, cors);
        }
      }

      const { data: signData, error: signErr } = await anonClient.auth.signInWithPassword({
        email,
        password,
      });

      if (signErr || !signData?.session) {
        await incrementRateLimit(adminClient, limitKey, 15);
        return jsonResponse({ error: 'Invalid email or password.' }, 401, cors);
      }

      await adminClient.from('auth_rate_limits').delete().eq('key', limitKey);

      return jsonResponse({ ok: true, session: signData.session }, 200, cors);
    }

    // 3. POST /password -> Set first password (with 15m step-up) or change existing password
    if (req.method === 'POST' && fnPath === 'password') {
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        return jsonResponse({ error: 'Authentication required.' }, 401, cors);
      }

      const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
      if (userErr || !userData?.user) {
        return jsonResponse({ error: 'Invalid or expired session.' }, 401, cors);
      }
      const userId = userData.user.id;
      const userEmail = String(userData.user.email || '').toLowerCase();

      const body = await req.json().catch(() => ({}));
      const currentPassword = String(body.current_password || '');
      const newPassword = String(body.new_password || '');

      const pwErr = validateNewPassword(newPassword);
      if (pwErr) {
        return jsonResponse({ error: pwErr }, 400, cors);
      }

      const { data: profile } = await adminClient
        .from('creator_profiles')
        .select('id, has_password')
        .eq('id', userId)
        .single();

      const { data: secretRow } = await adminClient
        .from('creator_auth_secrets')
        .select('password_hash')
        .eq('user_id', userId)
        .maybeSingle();

      if (profile?.has_password) {
        if (!currentPassword) {
          return jsonResponse({ error: 'Current password is required.' }, 400, cors);
        }
        let currentValid = false;
        if (secretRow?.password_hash) {
          currentValid = verifyPasswordScrypt(currentPassword, secretRow.password_hash);
        } else if (userEmail) {
          const chk = await anonClient.auth.signInWithPassword({
            email: userEmail,
            password: currentPassword,
          });
          currentValid = Boolean(chk.data?.session);
        }
        if (!currentValid) {
          return jsonResponse({ error: 'Current password is incorrect.' }, 400, cors);
        }
      } else {
        // Step-Up Security Check: require fresh session (within last 15 minutes)
        const iat = decodeJwtIat(token);
        const nowSec = Math.floor(Date.now() / 1000);
        if (iat !== null && nowSec - iat > 15 * 60) {
          return jsonResponse(
            {
              code: 'STEP_UP_REQUIRED',
              error: 'For your security, please re-authenticate with Google before setting a password.',
            },
            403,
            cors
          );
        }
      }

      const hashed = hashPasswordScrypt(newPassword);
      const nowIso = new Date().toISOString();

      const { error: authUpdErr } = await adminClient.auth.admin.updateUserById(userId, {
        password: newPassword,
      });
      if (authUpdErr) {
        return jsonResponse({ error: authUpdErr.message }, 400, cors);
      }

      await adminClient.from('creator_auth_secrets').upsert(
        {
          user_id: userId,
          password_hash: hashed,
          password_updated_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );

      await adminClient
        .from('creator_profiles')
        .update({
          has_password: true,
          password_updated_at: nowIso,
        })
        .eq('id', userId);

      return jsonResponse(
        {
          ok: true,
          has_password: true,
          password_updated_at: nowIso,
          message: profile?.has_password
            ? 'Your password has been updated.'
            : 'Password created. You can now sign in with Google or Email & Password.',
        },
        200,
        cors
      );
    }

    // 4. POST /forgot-password -> Rate-limited, SHA-256 token, anti-enumeration 200 OK
    if (req.method === 'POST' && fnPath === 'forgot-password') {
      const body = await req.json().catch(() => ({}));
      const email = String(body.email || '').trim().toLowerCase();
      const genericOk = {
        ok: true,
        message: 'If an account exists for that email, a password reset link has been sent.',
      };

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse(genericOk, 200, cors);
      }

      const rl = await checkRateLimit(adminClient, `forgot:${email}`, 3, 60, true);
      if (!rl.allowed) {
        return jsonResponse(genericOk, 200, cors);
      }

      const { data: profile } = await adminClient
        .from('creator_profiles')
        .select('id, email, is_banned')
        .ilike('email', email)
        .maybeSingle();

      if (profile && !profile.is_banned) {
        const rawToken = randomBytes(32).toString('hex');
        const tokenHash = sha256Hex(rawToken);
        const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();

        await adminClient.from('password_reset_tokens').insert({
          user_id: profile.id,
          token_hash: tokenHash,
          expires_at: expiresAt,
        });

        await anonClient.auth.resetPasswordForEmail(email, {
          redirectTo: `https://creator.lawaih.zainaxes.com/reset-password?token=${rawToken}`,
        }).catch(() => {});
      }

      return jsonResponse(genericOk, 200, cors);
    }

    // 5. POST /reset-password -> Verify SHA-256 token, set new password, revoke sessions
    if (req.method === 'POST' && fnPath === 'reset-password') {
      const body = await req.json().catch(() => ({}));
      const rawToken = String(body.token || '').trim();
      const newPassword = String(body.new_password || '');

      if (!rawToken) {
        return jsonResponse({ error: 'Reset token is required.' }, 400, cors);
      }
      const pwErr = validateNewPassword(newPassword);
      if (pwErr) {
        return jsonResponse({ error: pwErr }, 400, cors);
      }

      const tokenHash = sha256Hex(rawToken);
      const { data: tokenRow } = await adminClient
        .from('password_reset_tokens')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (
        !tokenRow ||
        tokenRow.used_at !== null ||
        new Date(tokenRow.expires_at).getTime() <= Date.now()
      ) {
        return jsonResponse({ error: 'This reset link is invalid or has expired.' }, 400, cors);
      }

      const nowIso = new Date().toISOString();
      const hashed = hashPasswordScrypt(newPassword);

      const { error: authUpdErr } = await adminClient.auth.admin.updateUserById(tokenRow.user_id, {
        password: newPassword,
      });
      if (authUpdErr) {
        return jsonResponse({ error: authUpdErr.message }, 400, cors);
      }

      await adminClient.from('creator_auth_secrets').upsert(
        {
          user_id: tokenRow.user_id,
          password_hash: hashed,
          password_updated_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );

      await adminClient
        .from('creator_profiles')
        .update({
          has_password: true,
          password_updated_at: nowIso,
        })
        .eq('id', tokenRow.user_id);

      await adminClient
        .from('password_reset_tokens')
        .update({ used_at: nowIso })
        .eq('id', tokenRow.id);

      // Revoke all existing sessions / refresh tokens
      await adminClient.auth.admin.signOut(tokenRow.user_id, 'global').catch(() => {});

      return jsonResponse(
        { ok: true, message: 'Password has been reset. Please sign in with your new password.' },
        200,
        cors
      );
    }

    return jsonResponse({ error: 'Unknown auth endpoint.' }, 404, cors);
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Unexpected authentication error.' }, 500, cors);
  }
});
