/**
 * Taffarus Prompt 2 — $0 Automated Moderation Pre-Check, Dispatch & Community Reports
 */

import { UUID_RE, requireAuth, supabaseServiceFetch, v1Json } from '../authMiddleware.js';
import { sendTelegramModerationAlert } from './telegramAdmin.js';

const REPORT_REASONS = new Set([
  'music_or_song',
  'inappropriate_visual',
  'wrong_maslak',
  'fake_title_spam',
  'copyright',
  'other',
]);

/**
 * Instant < 50ms SHA-256 hash check against `blocked_media_hashes`.
 */
export async function checkBlockedMediaHash(env, sha256) {
  const cleanHash = String(sha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanHash)) return { blocked: false, reason: null };

  const res = await supabaseServiceFetch(
    env,
    `blocked_media_hashes?sha256=eq.${encodeURIComponent(cleanHash)}&select=id,reason&limit=1`
  );
  if (!res.ok) return { blocked: false, reason: null };
  const rows = await res.json();
  if (Array.isArray(rows) && rows.length > 0) {
    return {
      blocked: true,
      reason: rows[0].reason || 'Blocked duplicate media',
    };
  }
  return { blocked: false, reason: null };
}

/**
 * Cap newly created non-Official accounts (account_age < 7 days) to 3 uploads/day.
 */
export async function checkNewAccountUploadLimit(env, user, creatorProfile) {
  if (creatorProfile?.is_official) {
    return { allowed: true };
  }
  const createdMs = Date.parse(creatorProfile?.created_at || user?.created_at || '');
  const ageDays = Number.isFinite(createdMs) ? (Date.now() - createdMs) / 86_400_000 : 999;
  if (ageDays >= 7) {
    return { allowed: true };
  }

  const sinceIso = new Date(Date.now() - 86_400_000).toISOString();
  const res = await supabaseServiceFetch(
    env,
    `tracks?uploaded_by=eq.${encodeURIComponent(user.id)}&created_at=gte.${encodeURIComponent(sinceIso)}&select=id`,
    { headers: { Prefer: 'count=exact' } }
  );
  if (!res.ok) return { allowed: true };
  const rows = await res.json();
  const count = Array.isArray(rows) ? rows.length : 0;
  if (count >= 3) {
    return {
      allowed: false,
      error: 'New accounts are limited to 3 uploads per 24 hours.',
    };
  }
  return { allowed: true };
}

/**
 * Fires GitHub `repository_dispatch` (`event_type: "moderate-upload"`) for free-tier AI scanning.
 */
export async function dispatchAutoModeration(env, trackId) {
  const token = String(env?.GITHUB_DISPATCH_TOKEN || '').trim();
  if (!token || !trackId) return { dispatched: false, reason: 'missing_token' };

  const repo = String(env?.GITHUB_REPO || 'zainaxes/lawaih').trim();
  const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'TaffarusWorkerModeration/1.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      event_type: 'moderate-upload',
      client_payload: { track_id: trackId },
    }),
  });
  return { dispatched: res.ok, status: res.status };
}

/**
 * POST /api/reports — Community report with automatic 3-distinct-reporter hide + optional Telegram alert.
 */
export async function handleContentReportApi(request, env, ctx) {
  const auth = await requireAuth(request, env);
  if (!auth.ok) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return v1Json(request, { ok: false, error: 'Invalid JSON payload' }, 400);
  }

  const trackId = String(body?.track_id || '').trim();
  const reason = String(body?.reason || '').trim();
  const details = typeof body?.details === 'string' ? body.details.trim().slice(0, 600) : null;

  if (!UUID_RE.test(trackId)) {
    return v1Json(request, { ok: false, error: 'Valid track_id UUID is required' }, 400);
  }
  if (!REPORT_REASONS.has(reason)) {
    return v1Json(request, { ok: false, error: 'Invalid report reason' }, 400);
  }

  const insertRes = await supabaseServiceFetch(env, 'content_reports', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({
      track_id: trackId,
      reporter_user_id: auth.user.id,
      reason,
      details,
    }),
  });

  if (!insertRes.ok) {
    const errText = await insertRes.text().catch(() => '');
    return v1Json(
      request,
      { ok: false, error: errText || 'Could not submit report' },
      400
    );
  }

  // Check if Postgres trigger flipped track to `under_review` (>= 3 distinct reporters)
  const checkRes = await supabaseServiceFetch(
    env,
    `tracks?id=eq.${encodeURIComponent(trackId)}&select=id,title,category_slug,moderation_status,uploaded_by&limit=1`
  );
  const tracks = checkRes.ok ? await checkRes.json() : [];
  const track = Array.isArray(tracks) ? tracks[0] : null;

  if (track?.moderation_status === 'under_review') {
    const notifyPromise = sendTelegramModerationAlert(env, track, reason).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(notifyPromise);
    else await notifyPromise;
  }

  return v1Json(
    request,
    {
      ok: true,
      data: {
        track_id: trackId,
        moderation_status: track?.moderation_status || 'published',
      },
    },
    201
  );
}
