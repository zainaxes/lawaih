/**
 * Cloudflare Pages Function: GET /robots.txt
 * Hostname-aware robots policy for lawaih.zainaxes.com and creators.lawaih.zainaxes.com.
 */
export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const isCreators = host.startsWith('creators.');

  const body = isCreators
    ? [
        'User-agent: *',
        'Allow: /',
        'Allow: /get-started',
        'Allow: /access',
        'Allow: /publishing',
        'Allow: /guide',
        'Allow: /support',
        'Disallow: /login',
        'Disallow: /onboarding',
        'Disallow: /dashboard',
        'Disallow: /upload',
        'Disallow: /content',
        'Disallow: /profile',
        'Disallow: /admin',
        'Disallow: /api/',
        '',
        'Sitemap: https://creators.lawaih.zainaxes.com/sitemap.xml',
        '',
      ].join('\n')
    : [
        'User-agent: *',
        'Allow: /',
        'Allow: /books',
        'Allow: /book/',
        'Allow: /scholars',
        'Allow: /scholar/',
        'Allow: /quran',
        'Allow: /naats',
        'Allow: /bayans',
        'Allow: /azkar',
        'Allow: /nasheeds',
        'Allow: /radios',
        'Allow: /collection/',
        'Allow: /track/',
        'Allow: /about',
        'Allow: /privacy',
        'Allow: /terms',
        'Allow: /dmca',
        'Allow: /contact',
        'Disallow: /api/',
        'Disallow: /offline',
        'Disallow: /search?',
        '',
        'Sitemap: https://lawaih.zainaxes.com/sitemap.xml',
        '',
      ].join('\n');

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function onRequestHead(context) {
  const res = await onRequestGet(context);
  return new Response(null, { status: res.status, headers: res.headers });
}
