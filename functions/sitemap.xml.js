/**
 * Cloudflare Pages Function: GET /sitemap.xml
 * Serves a paginated <sitemapindex> on lawaih.zainaxes.com covering 100% of verified books, tracks, and scholars,
 * and a dedicated creator sitemap on creator.lawaih.zainaxes.com.
 */

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const SITEMAP_SHARD_SIZE = 10000;

function xmlEscape(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildUrlEntry(loc, lastmod, changefreq, priority) {
  return [
    '  <url>',
    `    <loc>${xmlEscape(loc)}</loc>`,
    lastmod ? `    <lastmod>${xmlEscape(lastmod)}</lastmod>` : '',
    changefreq ? `    <changefreq>${changefreq}</changefreq>` : '',
    priority ? `    <priority>${priority}</priority>` : '',
    '  </url>',
  ]
    .filter(Boolean)
    .join('\n');
}

async function fetchExactRowCount(env, table, fallbackCount) {
  const base = (env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL;
  const key = (env && env.SUPABASE_ANON_KEY) || DEFAULT_SUPABASE_ANON_KEY;
  try {
    const res = await fetch(`${base}/rest/v1/${table}?select=id`, {
      method: 'HEAD',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Prefer: 'count=exact',
      },
    });
    const range = res.headers.get('content-range') || '';
    const match = range.match(/\/(\d+)$/);
    if (match) {
      const count = Number.parseInt(match[1], 10);
      if (Number.isFinite(count) && count >= 0) return count;
    }
  } catch {
    // ignore and use fallback
  }
  return fallbackCount;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const isCreator = host.startsWith('creator.') || host.startsWith('creators.');
  const today = new Date().toISOString().slice(0, 10);

  if (isCreator) {
    const origin = 'https://creator.lawaih.zainaxes.com';
    const creatorPages = [
      { path: '/', freq: 'weekly', prio: '1.0' },
      { path: '/marketing/events/', freq: 'weekly', prio: '0.9' },
      { path: '/marketing/about-us/', freq: 'monthly', prio: '0.85' },
      { path: '/marketing/legal-notice/', freq: 'monthly', prio: '0.5' },
      { path: '/get-started', freq: 'monthly', prio: '0.8' },
      { path: '/access', freq: 'monthly', prio: '0.8' },
      { path: '/publishing', freq: 'monthly', prio: '0.75' },
      { path: '/guide', freq: 'monthly', prio: '0.75' },
      { path: '/support', freq: 'monthly', prio: '0.65' },
    ];
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...creatorPages.map((p) => buildUrlEntry(`${origin}${p.path}`, today, p.freq, p.prio)),
      '</urlset>',
      '',
    ].join('\n');

    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const origin = 'https://lawaih.zainaxes.com';
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`${origin}/sitemap.xml`, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch {
      // ignore cache errors
    }
  }

  const [booksCount, tracksCount] = await Promise.all([
    fetchExactRowCount(env, 'public_verified_books', 10744),
    fetchExactRowCount(env, 'public_verified_tracks', 3245),
  ]);

  const bookShards = Math.max(1, Math.ceil(booksCount / SITEMAP_SHARD_SIZE));
  const trackShards = Math.max(1, Math.ceil(tracksCount / SITEMAP_SHARD_SIZE));

  const sitemapUrls = [
    `${origin}/sitemaps/static.xml`,
    `${origin}/sitemaps/scholars.xml`,
  ];
  for (let i = 1; i <= trackShards; i += 1) {
    sitemapUrls.push(`${origin}/sitemaps/tracks-${i}.xml`);
  }
  for (let i = 1; i <= bookShards; i += 1) {
    sitemapUrls.push(`${origin}/sitemaps/books-${i}.xml`);
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...sitemapUrls.map(
      (loc) =>
        `  <sitemap>\n    <loc>${xmlEscape(loc)}</loc>\n    <lastmod>${today}</lastmod>\n  </sitemap>`
    ),
    '</sitemapindex>',
    '',
  ].join('\n');

  const response = new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
  if (cache && typeof context.waitUntil === 'function') {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

export async function onRequestHead(context) {
  const headers = {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400',
    'X-Content-Type-Options': 'nosniff',
  };
  if (typeof context.waitUntil === 'function') {
    context.waitUntil(onRequestGet(context).catch(() => {}));
  }
  return new Response(null, { status: 200, headers });
}
