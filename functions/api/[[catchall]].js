/**
 * Cloudflare Pages Catch-All for unknown /api/* paths.
 * Guarantees unmatched API routes (e.g. /api/broadcast, /api/nonexistent) return
 * HTTP 404 application/json and NEVER leak index.html.
 */
export async function onRequest() {
  return new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
