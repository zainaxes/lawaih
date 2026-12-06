import {
  API_CORS_HEADERS,
  getSupabaseConfig,
  verifyTurnstileToken,
} from '../../shared/edgeHelpers.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN_INBOX = 'report@zainaxes.com';

function jsonRes(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...API_CORS_HEADERS,
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: API_CORS_HEADERS });
}

export async function onRequestPost({ request, env }) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonRes(400, { ok: false, error: 'Invalid JSON request body.' });
  }

  const trackId = String(payload?.trackId || '').trim();
  const trackTitle = String(payload?.trackTitle || 'Content Report').trim().slice(0, 200);
  const reason = String(payload?.reason || '').trim().slice(0, 150);
  const details = String(payload?.details || '').trim().slice(0, 2500);
  const reporterEmail = String(payload?.reporterEmail || '').trim().slice(0, 160);
  const profileSlug = String(payload?.profileSlug || '').trim().slice(0, 120);
  const turnstileToken = String(payload?.turnstileToken || payload?.['cf-turnstile-response'] || '').trim();

  if (!reason || reason.length < 3) {
    return jsonRes(400, { ok: false, error: 'Please provide a reason for your report.' });
  }

  if (turnstileToken) {
    const clientIp = request.headers.get('CF-Connecting-IP') || '';
    const tsCheck = await verifyTurnstileToken({
      token: turnstileToken,
      ip: clientIp,
      secret: env?.TURNSTILE_SECRET_KEY,
      expectedAction: 'report',
    });
    if (!tsCheck.ok) {
      return jsonRes(403, { ok: false, error: tsCheck.error });
    }
  }

  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const apiKey = serviceKey || anonKey;
  const enrichedDetails = [
    profileSlug ? `Profile Slug: ${profileSlug}` : null,
    details || null,
  ]
    .filter(Boolean)
    .join('\n');

  const dbRes = await fetch(`${url}/rest/v1/content_reports`, {
    method: 'POST',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({
      track_id: UUID_RE.test(trackId) ? trackId : null,
      track_title: profileSlug ? `Profile: ${profileSlug}` : trackTitle,
      reason,
      details: enrichedDetails || null,
      reporter_email: reporterEmail || null,
      status: 'pending',
    }),
  });

  // Forward silently to admin mail inbox without exposing transport in client response
  const mailPayload = {
    _subject: `[Lawaih Report] ${reason} — ${profileSlug || trackTitle}`.slice(0, 180),
    _template: 'table',
    _captcha: 'false',
    _honey: '',
    Reason: reason,
    Target: profileSlug ? `@${profileSlug} (${trackTitle})` : trackTitle,
    Item_ID: trackId || 'N/A',
    Details: enrichedDetails || 'No additional details provided.',
    Reporter: reporterEmail || 'Not provided',
    Submitted_At: new Date().toISOString(),
  };
  if (reporterEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporterEmail)) {
    mailPayload._replyto = reporterEmail;
  }

  const mailRes = await fetch(`https://formsubmit.co/ajax/${ADMIN_INBOX}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: 'https://lawaih.zainaxes.com',
      Referer: 'https://lawaih.zainaxes.com/',
    },
    body: JSON.stringify(mailPayload),
  }).catch(() => null);

  if (!dbRes.ok && !(mailRes && mailRes.ok)) {
    return jsonRes(502, {
      ok: false,
      error: 'Unable to submit report right now. Please try again later.',
    });
  }

  return jsonRes(200, {
    ok: true,
    message: 'Report submitted. A community member will contact you soon.',
  });
}
