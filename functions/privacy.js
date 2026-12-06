/**
 * Cloudflare Pages Function — Clean URL handler for GET /privacy
 * Serves the full static, crawler-readable HTML from /privacy.html immediately (HTTP 200)
 * without requiring JavaScript execution.
 */
export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const assetUrl = new URL('/privacy.html', url.origin);
  const res = await context.env.ASSETS.fetch(new Request(assetUrl.toString(), { method: 'GET' }));
  const headers = new Headers(res.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=3600');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(res.body, { status: 200, headers });
}
