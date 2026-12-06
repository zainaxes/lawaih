import {
  API_CORS_HEADERS,
  getSupabaseConfig,
  verifyTurnstileToken,
} from '../../shared/edgeHelpers.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const platform = String(payload?.platform || 'web').trim().toLowerCase();
  const turnstileToken = String(payload?.turnstileToken || payload?.['cf-turnstile-response'] || '').trim();

  if (!reason || reason.length < 3) {
    return jsonRes(400, { ok: false, error: 'Please select a report reason.' });
  }

  // Enforce Cloudflare Turnstile on all web submissions
  if (platform === 'web' || !payload?.nativeAppBypass || turnstileToken) {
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
      track_title: trackTitle,
      reason,
      details: details || null,
      reporter_email: reporterEmail || null,
      status: 'pending',
    }),
  });

  if (!dbRes.ok) {
    return jsonRes(502, {
      ok: false,
      error: 'Unable to submit report right now. Please email report@zainaxes.com directly.',
    });
  }

  return jsonRes(200, {
    ok: true,
    message: 'Report received cleanly. Our editorial team will review it promptly.',
  });
}
