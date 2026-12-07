/**
 * Cloudflare Pages Function: GET /sitemap.xml
 * Hostname-aware dynamic XML sitemap for lawaih.zainaxes.com and creator.lawaih.zainaxes.com.
 */

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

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

async function fetchSupabaseJson(env, path) {
  const base = (env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL;
  const key = (env && env.SUPABASE_ANON_KEY) || DEFAULT_SUPABASE_ANON_KEY;
  try {
    const res = await fetch(`${base}/rest/v1/${path}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const isCreator = host.startsWith('creator.') || host.startsWith('creators.');
  const today = new Date().toISOString().slice(0, 10);

  if (isCreator) {
    const origin = 'https://creator.lawaih.zainaxes.com';
    const creatorPages = [
      { path: '/', freq: 'weekly', prio: '1.0' },
      { path: '/marketing/listen/', freq: 'weekly', prio: '0.9' },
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
  const staticPaths = [
    { path: '/', freq: 'daily', prio: '1.0' },
    { path: '/quran', freq: 'daily', prio: '0.95' },
    { path: '/naats', freq: 'daily', prio: '0.9' },
    { path: '/bayans', freq: 'daily', prio: '0.9' },
    { path: '/books', freq: 'daily', prio: '0.95' },
    { path: '/scholars', freq: 'daily', prio: '0.9' },
    { path: '/azkar', freq: 'weekly', prio: '0.8' },
    { path: '/nasheeds', freq: 'weekly', prio: '0.8' },
    { path: '/radios', freq: 'daily', prio: '0.8' },
    { path: '/tools/salah', freq: 'monthly', prio: '0.7' },
    { path: '/tools/tasbih', freq: 'monthly', prio: '0.6' },
    { path: '/tools/hijri', freq: 'weekly', prio: '0.7' },
    { path: '/about', freq: 'monthly', prio: '0.6' },
    { path: '/privacy', freq: 'monthly', prio: '0.4' },
    { path: '/terms', freq: 'monthly', prio: '0.4' },
    { path: '/dmca', freq: 'monthly', prio: '0.4' },
    { path: '/contact', freq: 'monthly', prio: '0.5' },
  ];

  const [reciters, books, tracks] = await Promise.all([
    fetchSupabaseJson(env, 'public_verified_reciters?select=slug&limit=1000'),
    fetchSupabaseJson(env, 'public_verified_books?select=id&limit=1500'),
    fetchSupabaseJson(env, 'public_verified_tracks?select=id,created_at&order=created_at.desc&limit=1500'),
  ]);

  const entries = [
    ...staticPaths.map((p) => buildUrlEntry(`${origin}${p.path}`, today, p.freq, p.prio)),
    ...reciters
      .filter((r) => r && r.slug)
      .map((r) => buildUrlEntry(`${origin}/scholar/${encodeURIComponent(r.slug)}`, today, 'weekly', '0.8')),
    ...books
      .filter((b) => b && b.id)
      .map((b) => buildUrlEntry(`${origin}/book/${encodeURIComponent(b.id)}`, today, 'monthly', '0.75')),
    ...tracks
      .filter((t) => t && t.id)
      .map((t) =>
        buildUrlEntry(
          `${origin}/track/${encodeURIComponent(t.id)}`,
          typeof t.created_at === 'string' ? t.created_at.slice(0, 10) : today,
          'monthly',
          '0.65'
        )
      ),
  ];

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=7200',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function onRequestHead(context) {
  const res = await onRequestGet(context);
  return new Response(null, { status: res.status, headers: res.headers });
}
