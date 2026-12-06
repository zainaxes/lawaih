import {
  CANONICAL_ORIGIN,
  escapeXml,
  fetchSupabaseJson,
} from '../../shared/edgeHelpers.js';

const SITEMAP_PAGE_SIZE = 8000;
const EDGE_CACHE_HEADERS = {
  'Content-Type': 'application/xml; charset=utf-8',
  'Cache-Control': 'public, max-age=10800, s-maxage=10800',
  'X-Content-Type-Options': 'nosniff',
};

async function fetchPaginatedSlice(env, baseQuery, shardIndex) {
  const offsetStart = (shardIndex - 1) * SITEMAP_PAGE_SIZE;
  const rows = [];
  const step = 1000;
  for (let off = offsetStart; off < offsetStart + SITEMAP_PAGE_SIZE; off += step) {
    const { ok, data } = await fetchSupabaseJson(env, `${baseQuery}&limit=${step}&offset=${off}`);
    if (!ok || !Array.isArray(data) || data.length === 0) break;
    rows.push(...data);
    if (data.length < step) break;
  }
  return rows;
}

function buildUrlset(urls) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    ${u.lastmod ? `<lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''}
    ${u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : ''}
    ${u.priority ? `<priority>${u.priority}</priority>` : ''}
  </url>`
  )
  .join('\n')}
</urlset>`;
}

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(request.url, { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const rawPart = String(params?.part || '').replace(/\.xml$/i, '').toLowerCase();
  const today = new Date().toISOString().split('T')[0];
  let urls = [];

  if (rawPart === 'core') {
    const staticPaths = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/quran', priority: '0.9', changefreq: 'weekly' },
      { path: '/naats', priority: '0.9', changefreq: 'weekly' },
      { path: '/bayans', priority: '0.9', changefreq: 'weekly' },
      { path: '/books', priority: '0.9', changefreq: 'weekly' },
      { path: '/azkar', priority: '0.8', changefreq: 'weekly' },
      { path: '/nasheeds', priority: '0.8', changefreq: 'weekly' },
      { path: '/radios', priority: '0.8', changefreq: 'daily' },
      { path: '/scholars', priority: '0.8', changefreq: 'weekly' },
      { path: '/tools/salah', priority: '0.7', changefreq: 'monthly' },
      { path: '/tools/tasbih', priority: '0.7', changefreq: 'monthly' },
      { path: '/tools/hijri', priority: '0.7', changefreq: 'monthly' },
      { path: '/about', priority: '0.5', changefreq: 'monthly' },
      { path: '/privacy', priority: '0.4', changefreq: 'yearly' },
      { path: '/terms', priority: '0.4', changefreq: 'yearly' },
      { path: '/dmca', priority: '0.4', changefreq: 'yearly' },
      { path: '/contact', priority: '0.5', changefreq: 'monthly' },
    ];
    urls = staticPaths.map((x) => ({
      loc: `${CANONICAL_ORIGIN}${x.path}`,
      lastmod: today,
      changefreq: x.changefreq,
      priority: x.priority,
    }));
  } else if (rawPart === 'scholars') {
    const [recRes, authRes] = await Promise.all([
      fetchSupabaseJson(env, 'public_verified_reciters?select=slug,id,created_at&order=id.asc&limit=2000'),
      fetchSupabaseJson(env, 'public_verified_authors?select=slug,id,created_at&order=id.asc&limit=1000'),
    ]);
    const seen = new Set();
    for (const r of [...(recRes.data || []), ...(authRes.data || [])]) {
      const slug = r.slug && r.slug !== 'unknown' ? r.slug : r.id;
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      urls.push({
        loc: `${CANONICAL_ORIGIN}/scholar/${encodeURIComponent(slug)}`,
        lastmod: r.created_at ? String(r.created_at).slice(0, 10) : today,
        changefreq: 'weekly',
        priority: '0.7',
      });
    }
  } else if (rawPart === 'collections') {
    const { data } = await fetchSupabaseJson(
      env,
      'categories?select=slug,created_at&is_active=eq.true&order=sort_order.asc&limit=200'
    );
    for (const c of data || []) {
      if (!c.slug) continue;
      urls.push({
        loc: `${CANONICAL_ORIGIN}/collection/${encodeURIComponent(c.slug)}`,
        lastmod: c.created_at ? String(c.created_at).slice(0, 10) : today,
        changefreq: 'weekly',
        priority: '0.7',
      });
    }
  } else if (/^books-(\d+)$/.test(rawPart)) {
    const shard = Math.max(1, Number(rawPart.match(/^books-(\d+)$/)[1]));
    const rows = await fetchPaginatedSlice(env, 'public_verified_books?select=id,created_at&order=id.asc', shard);
    if (rows.length === 0 && shard > 1) {
      return new Response('Sitemap shard not found', { status: 404 });
    }
    urls = rows.map((b) => ({
      loc: `${CANONICAL_ORIGIN}/book/${encodeURIComponent(b.id)}`,
      lastmod: b.created_at ? String(b.created_at).slice(0, 10) : today,
      changefreq: 'monthly',
      priority: '0.6',
    }));
  } else if (/^tracks-(\d+)$/.test(rawPart)) {
    const shard = Math.max(1, Number(rawPart.match(/^tracks-(\d+)$/)[1]));
    const rows = await fetchPaginatedSlice(env, 'public_verified_tracks?select=id,created_at&order=id.asc', shard);
    if (rows.length === 0 && shard > 1) {
      return new Response('Sitemap shard not found', { status: 404 });
    }
    urls = rows.map((t) => ({
      loc: `${CANONICAL_ORIGIN}/track/${encodeURIComponent(t.id)}`,
      lastmod: t.created_at ? String(t.created_at).slice(0, 10) : today,
      changefreq: 'monthly',
      priority: '0.6',
    }));
  } else {
    return new Response('Sitemap not found', { status: 404 });
  }

  const response = new Response(buildUrlset(urls), { status: 200, headers: EDGE_CACHE_HEADERS });
  if (cache && context.waitUntil) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

export async function onRequestHead(context) {
  const res = await onRequestGet(context);
  return new Response(null, { status: res.status, headers: res.headers });
}
