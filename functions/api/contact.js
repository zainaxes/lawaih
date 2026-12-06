import {
  API_CORS_HEADERS,
  getSupabaseConfig,
  verifyTurnstileToken,
} from '../../shared/edgeHelpers.js';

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

  const name = String(payload?.name || '').trim().slice(0, 120);
  const email = String(payload?.email || '').trim().slice(0, 160);
  const category = String(payload?.category || 'General Inquiry').trim().slice(0, 80);
  const subject = String(payload?.subject || 'Contact Submission').trim().slice(0, 160);
  const message = String(payload?.message || '').trim().slice(0, 3000);
  const turnstileToken = String(payload?.turnstileToken || payload?.['cf-turnstile-response'] || '').trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonRes(400, { ok: false, error: 'Please provide a valid email address.' });
  }
  if (!message || message.length < 10) {
    return jsonRes(400, { ok: false, error: 'Please write at least 10 characters in your message.' });
  }

  const clientIp = request.headers.get('CF-Connecting-IP') || '';
  const tsCheck = await verifyTurnstileToken({
    token: turnstileToken,
    ip: clientIp,
    secret: env?.TURNSTILE_SECRET_KEY,
    expectedAction: 'contact',
  });
  if (!tsCheck.ok) {
    return jsonRes(403, { ok: false, error: tsCheck.error });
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
      track_title: `[${category}] ${subject}`.slice(0, 180),
      reason: `CONTACT:${category}`,
      details: `Name: ${name || 'Anonymous'}\nSubject: ${subject}\nMessage: ${message}`.slice(0, 3500),
      reporter_email: email,
      status: 'pending',
    }),
  });

  if (!dbRes.ok) {
    return jsonRes(502, {
      ok: false,
      error: 'Unable to save submission right now. Please email contact@zainaxes.com directly.',
    });
  }

  return jsonRes(200, {
    ok: true,
    message: 'JazakAllah Khair! Your message was received and logged for review.',
  });
}
