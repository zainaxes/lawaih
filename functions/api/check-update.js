/**
 * Cloudflare Pages Function: GET /api/check-update
 * Returns valid JSON app version metadata instead of SPA HTML fallback.
 */
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300',
  'X-Content-Type-Options': 'nosniff',
  'Access-Control-Allow-Origin': '*',
};

export async function onRequestGet() {
  const body = JSON.stringify({
    id: 'com.zainaxes.lawaih',
    latestVersionCode: 10,
    latestVersionName: '2.0.0',
    updateAvailable: false,
    releaseNotes: 'Lawaih — Production Hardening, PDF.js Reader & Lawaih for Creators.',
  });
  return new Response(body, { status: 200, headers: HEADERS });
}

export async function onRequestHead() {
  return new Response(null, { status: 200, headers: HEADERS });
}
