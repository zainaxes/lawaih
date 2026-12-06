import { API_CORS_HEADERS, fetchSupabaseJson } from '../../shared/edgeHelpers.js';

const DEFAULT_BROADCAST = {
  active: true,
  announcement: '100% Free · Zero Ads · Verified Ahl-us-Sunnah & Halal Audio/Video',
  seasonalTheme: 'emerald',
  contactEmail: 'contact@zainaxes.com',
  liveStreams: [],
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: API_CORS_HEADERS });
}

export async function onRequestGet({ env }) {
  const payload = { ...DEFAULT_BROADCAST };

  try {
    if (env?.LAWAIH_R2) {
      const rcObj = await env.LAWAIH_R2.get('remote-config.json');
      if (rcObj) {
        const rc = await rcObj.json();
        if (rc?.announcement_banner) payload.announcement = rc.announcement_banner;
        if (rc?.seasonal_theme) payload.seasonalTheme = rc.seasonal_theme;
        if (rc?.contact_email) payload.contactEmail = rc.contact_email;
      }
    }
  } catch {}

  try {
    const { ok, data } = await fetchSupabaseJson(
      env,
      'public_verified_live_streams?select=id,slug,title,subtitle,stream_url,category&order=sort_order.asc&limit=10'
    );
    if (ok && Array.isArray(data)) {
      payload.liveStreams = data;
    }
  } catch {}

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
      'X-Content-Type-Options': 'nosniff',
      ...API_CORS_HEADERS,
    },
  });
}

export async function onRequestHead(context) {
  const res = await onRequestGet(context);
  return new Response(null, { status: res.status, headers: res.headers });
}
