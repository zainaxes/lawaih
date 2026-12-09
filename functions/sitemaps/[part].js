/**
 * Cloudflare Pages Function: GET /sitemaps/<part>.xml
 * Serves static.xml, scholars.xml, tracks-<N>.xml, and books-<N>.xml (paginated in 1,000-row batches up to 10,000 URLs per shard).
 */

const CANONICAL_ORIGIN = 'https://lawaih.zainaxes.com';
const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const SHARD_SIZE = 10000;
const SUPABASE_PAGE_LIMIT = 1000;

const EDGE_CACHE_HEADERS = {
  'Content-Type': 'application/xml; charset=utf-8',
  'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400',
  'X-Content-Type-Options': 'nosniff',
};

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function fetchSupabaseJson(env, restPath, timeoutMs = 5000) {
  const base = (env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL;
  const key = (env && env.SUPABASE_ANON_KEY) || DEFAULT_SUPABASE_ANON_KEY;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/rest/v1/${restPath}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, data: [] };
    const data = await res.json();
    return { ok: true, data: Array.isArray(data) ? data : [] };
  } catch {
    return { ok: false, data: [] };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPaginatedSlice(env, baseQuery, shardIndex) {
  const offsetStart = (shardIndex - 1) * SHARD_SIZE;
  const offsets = [];
  for (let off = offsetStart; off < offsetStart + SHARD_SIZE; off += SUPABASE_PAGE_LIMIT) {
    offsets.push(off);
  }

  const rows = [];
  const batchSize = 5;
  for (let i = 0; i < offsets.length; i += batchSize) {
    const batch = offsets.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((off) =>
        fetchSupabaseJson(env, `${baseQuery}&limit=${SUPABASE_PAGE_LIMIT}&offset=${off}`)
      )
    );
    let reachedEnd = false;
    for (const res of results) {
      if (!res.ok || res.data.length === 0) {
        reachedEnd = true;
        break;
      }
      rows.push(...res.data);
      if (res.data.length < SUPABASE_PAGE_LIMIT) {
        reachedEnd = true;
        break;
      }
    }
    if (reachedEnd) break;
  }
  return rows;
}

async function fetchAllRowsPaginated(env, baseQuery, maxPages = 10) {
  const rows = [];
  for (let page = 0; page < maxPages; page += 1) {
    const offset = page * SUPABASE_PAGE_LIMIT;
    const { ok, data } = await fetchSupabaseJson(
      env,
      `${baseQuery}&limit=${SUPABASE_PAGE_LIMIT}&offset=${offset}`
    );
    if (!ok || data.length === 0) break;
    rows.push(...data);
    if (data.length < SUPABASE_PAGE_LIMIT) break;
  }
  return rows;
}

function buildUrlset(urls) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''}${
      u.changefreq ? `\n    <changefreq>${u.changefreq}</changefreq>` : ''
    }${u.priority ? `\n    <priority>${u.priority}</priority>` : ''}
  </url>`
  )
  .join('\n')}
</urlset>
`;
}

function notFoundXml() {
  return new Response('Sitemap not found', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, follow',
    },
  });
}

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const reqUrl = new URL(request.url);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`${reqUrl.origin}/__sitemap_v4${reqUrl.pathname}`, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch {
      // ignore cache errors
    }
  }

  const rawPart = String(params?.part || '').replace(/\.xml$/i, '').toLowerCase();
  const today = new Date().toISOString().split('T')[0];
  let urls = [];

  if (rawPart === 'static' || rawPart === 'core') {
    const staticPaths = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/quran', priority: '0.95', changefreq: 'weekly' },
      { path: '/bayans', priority: '0.9', changefreq: 'weekly' },
      { path: '/naats', priority: '0.9', changefreq: 'weekly' },
      { path: '/books', priority: '0.95', changefreq: 'weekly' },
      { path: '/download', priority: '0.85', changefreq: 'monthly' },
      { path: '/about', priority: '0.75', changefreq: 'monthly' },
      { path: '/explore', priority: '0.9', changefreq: 'daily' },
      { path: '/explore/charts', priority: '0.85', changefreq: 'daily' },
      { path: '/clips', priority: '0.85', changefreq: 'daily' },
      { path: '/scholars', priority: '0.9', changefreq: 'weekly' },
      { path: '/azkar', priority: '0.8', changefreq: 'weekly' },
      { path: '/nasheeds', priority: '0.8', changefreq: 'weekly' },
      { path: '/radios', priority: '0.85', changefreq: 'daily' },
      { path: '/tools/salah', priority: '0.7', changefreq: 'monthly' },
      { path: '/tools/tasbih', priority: '0.7', changefreq: 'monthly' },
      { path: '/tools/hijri', priority: '0.7', changefreq: 'weekly' },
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
    const seoViewRows = await fetchAllRowsPaginated(
      env,
      'public_seo_scholars?select=slug,id,updated_at&order=id.asc',
      5
    );
    const seen = new Set();
    if (seoViewRows.length > 0) {
      for (const r of seoViewRows) {
        const slug = r.slug && r.slug !== 'unknown' ? r.slug : null;
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);
        urls.push({
          loc: `${CANONICAL_ORIGIN}/scholar/${encodeURIComponent(slug)}`,
          lastmod: r.updated_at ? String(r.updated_at).slice(0, 10) : today,
          changefreq: 'weekly',
          priority: '0.8',
        });
      }
    } else {
      const [reciters, authors] = await Promise.all([
        fetchAllRowsPaginated(env, 'public_verified_reciters?select=slug,id,created_at&order=id.asc', 5),
        fetchAllRowsPaginated(env, 'public_verified_authors?select=slug,id,created_at&order=id.asc', 5),
      ]);
      for (const r of [...reciters, ...authors]) {
        const slug = r.slug && r.slug !== 'unknown' ? r.slug : r.id;
        if (!slug || seen.has(slug)) continue;
        const lowerSlug = String(slug).toLowerCase();
        if (
          lowerSlug.startsWith('www-') ||
          lowerSlug.startsWith('www.') ||
          lowerSlug.startsWith('http') ||
          /\.(com|net|org|info)$/i.test(lowerSlug) ||
          /-(com|net|org)$/.test(lowerSlug)
        ) {
          continue;
        }
        seen.add(slug);
        urls.push({
          loc: `${CANONICAL_ORIGIN}/scholar/${encodeURIComponent(slug)}`,
          lastmod: r.created_at ? String(r.created_at).slice(0, 10) : today,
          changefreq: 'weekly',
          priority: '0.8',
        });
      }
    }
  } else if (/^books-(\d+)$/.test(rawPart)) {
    const shard = Math.max(1, Number.parseInt(rawPart.match(/^books-(\d+)$/)[1], 10));
    const rows = await fetchPaginatedSlice(
      env,
      'public_verified_books?select=id,created_at&order=id.asc',
      shard
    );
    if (rows.length === 0 && shard > 1) {
      return notFoundXml();
    }
    urls = rows.map((b) => ({
      loc: `${CANONICAL_ORIGIN}/book/${encodeURIComponent(b.id)}`,
      lastmod: b.created_at ? String(b.created_at).slice(0, 10) : today,
      changefreq: 'monthly',
      priority: '0.75',
    }));
  } else if (/^tracks-(\d+)$/.test(rawPart)) {
    const shard = Math.max(1, Number.parseInt(rawPart.match(/^tracks-(\d+)$/)[1], 10));
    const rows = await fetchPaginatedSlice(
      env,
      'public_verified_tracks?select=id,created_at&order=created_at.desc',
      shard
    );
    if (rows.length === 0 && shard > 1) {
      return notFoundXml();
    }
    urls = rows.map((t) => ({
      loc: `${CANONICAL_ORIGIN}/track/${encodeURIComponent(t.id)}`,
      lastmod: t.created_at ? String(t.created_at).slice(0, 10) : today,
      changefreq: 'monthly',
      priority: '0.65',
    }));
  } else {
    return notFoundXml();
  }

  if (urls.length === 0) {
    return new Response('Sitemap temporarily unavailable', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '300' },
    });
  }
  const response = new Response(buildUrlset(urls), { status: 200, headers: EDGE_CACHE_HEADERS });
  if (cache && typeof context.waitUntil === 'function') {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

export async function onRequestHead(context) {
  const { request, env, params } = context;
  const reqUrl = new URL(request.url);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`${reqUrl.origin}/__sitemap_v4${reqUrl.pathname}`, { method: 'GET' });

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        return new Response(null, { status: hit.status, headers: hit.headers });
      }
    } catch {
      // ignore cache errors
    }
  }

  const rawPart = String(params?.part || '').replace(/\.xml$/i, '').toLowerCase();
  const isStaticOrScholars = rawPart === 'static' || rawPart === 'core' || rawPart === 'scholars';
  const booksMatch = rawPart.match(/^books-(\d+)$/);
  const tracksMatch = rawPart.match(/^tracks-(\d+)$/);

  if (!isStaticOrScholars && !booksMatch && !tracksMatch) {
    return new Response(null, {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, follow',
      },
    });
  }

  if (booksMatch || tracksMatch) {
    const shard = Math.max(1, Number.parseInt((booksMatch || tracksMatch)[1], 10));
    if (shard > 1) {
      const table = booksMatch ? 'public_verified_books' : 'public_verified_tracks';
      const offset = (shard - 1) * SHARD_SIZE;
      const probe = await fetchSupabaseJson(env, `${table}?select=id&limit=1&offset=${offset}`, 2500);
      if (probe.ok && probe.data.length === 0) {
        return new Response(null, {
          status: 404,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, follow',
          },
        });
      }
    }
  }

  if (typeof context.waitUntil === 'function') {
    context.waitUntil(onRequestGet(context).catch(() => {}));
  }
  return new Response(null, { status: 200, headers: EDGE_CACHE_HEADERS });
}
