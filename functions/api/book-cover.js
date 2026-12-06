/**
 * Cloudflare Pages Function: GET /api/book-cover?pdf=<encoded_pdf_url>
 *
 * Resolves the genuine scanned front cover directly from where a book PDF is hosted:
 *  - HuggingFace waqfeya-library: finds the co-located `wq*.jpg` right beside `الكتاب.pdf`
 *  - Archive.org multi-PDF items: extracts the per-PDF scanned page 0 via BookReaderImages.php
 *  - Archive.org single-PDF items: serves https://archive.org/services/img/<item>
 *
 * Streams the resolved raster image with 30-day immutable Cloudflare Edge caching.
 */

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
};

function normalizeStem(s) {
  return String(s || '')
    .replace(/\.pdf$/i, '')
    .replace(/_text$/i, '')
    .replace(/_jp2\.zip$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function baseName(p) {
  const s = String(p || '');
  const idx = s.lastIndexOf('/');
  return idx >= 0 ? s.slice(idx + 1) : s;
}

async function resolveCoverImageUrl(pdfUrl) {
  // 1. HuggingFace waqfeya-library: check co-located scanned cover JPEG in the same folder
  const hfMatch = pdfUrl.match(
    /^https?:\/\/huggingface\.co\/datasets\/ieasybooks-org\/waqfeya-library\/resolve\/main\/(.+)\/[^/]+$/i
  );
  if (hfMatch) {
    const encodedFolder = hfMatch[1];
    const treeRes = await fetch(
      `https://huggingface.co/api/datasets/ieasybooks-org/waqfeya-library/tree/main/${encodedFolder}`,
      { headers: { 'User-Agent': 'LawaihBookCover/1.0 (+https://lawaih.zainaxes.com)' } }
    );
    if (treeRes.ok) {
      const items = await treeRes.json();
      if (Array.isArray(items)) {
        const img = items.find(
          (x) => x && typeof x.path === 'string' && /\.(jpg|jpeg|png|webp)$/i.test(x.path)
        );
        if (img) {
          const encodedPath = img.path.split('/').map(encodeURIComponent).join('/');
          return `https://huggingface.co/datasets/ieasybooks-org/waqfeya-library/resolve/main/${encodedPath}`;
        }
      }
    }
    return null;
  }

  // 2. Archive.org: check item metadata for individual PDF BookReader cover or matching .jpg
  const archMatch = pdfUrl.match(
    /^https?:\/\/(?:www\.)?archive\.org\/(?:download|details)\/([^/?#]+)(?:\/(.+))?$/i
  );
  if (archMatch) {
    const item = archMatch[1];
    const rawFile = archMatch[2] || '';
    let decodedFile = rawFile;
    try {
      decodedFile = decodeURIComponent(rawFile);
    } catch {}

    try {
      const metaRes = await fetch(
        `https://archive.org/metadata/${encodeURIComponent(item)}`,
        { headers: { 'User-Agent': 'LawaihBookCover/1.0 (+https://lawaih.zainaxes.com)' } }
      );
      if (metaRes.ok) {
        const meta = await metaRes.json();
        const server = meta.d1 || meta.server || meta.d2;
        const dir = meta.dir;
        const files = Array.isArray(meta.files) ? meta.files : [];
        const pdfCount = files.filter((f) => f && /\.pdf$/i.test(f.name)).length;

        if (pdfCount <= 1) {
          return `https://archive.org/services/img/${encodeURIComponent(item)}`;
        }

        if (server && dir && decodedFile) {
          const targetKey = normalizeStem(decodedFile);
          const targetBase = normalizeStem(baseName(decodedFile));

          for (const f of files) {
            if (!f || !f.name) continue;
            if (/\.(jpg|jpeg|png)$/i.test(f.name) && !/__ia_thumb/i.test(f.name)) {
              const stem = f.name.replace(/\.(jpg|jpeg|png)$/i, '');
              if (normalizeStem(stem) === targetKey || normalizeStem(baseName(stem)) === targetBase) {
                return `https://archive.org/download/${encodeURIComponent(item)}/${f.name
                  .split('/')
                  .map(encodeURIComponent)
                  .join('/')}`;
              }
            }
          }

          for (const f of files) {
            if (!f || !f.name || !/_jp2\.zip$/i.test(f.name)) continue;
            const stem = f.name.replace(/_jp2\.zip$/i, '');
            if (normalizeStem(stem) === targetKey || normalizeStem(baseName(stem)) === targetBase) {
              const leaf = baseName(stem);
              const prefix = stem.includes('/') ? stem.slice(0, stem.lastIndexOf('/') + 1) : '';
              const innerFile = `${prefix}${leaf}_jp2/${leaf}_0000.jp2`;
              return `https://${server}/BookReader/BookReaderImages.php?zip=${encodeURIComponent(
                `${dir}/${f.name}`
              )}&file=${encodeURIComponent(innerFile)}&id=${encodeURIComponent(item)}&scale=4&rotate=0`;
            }
          }
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const { request } = context;
  const reqUrl = new URL(request.url);
  const pdfUrl = (reqUrl.searchParams.get('pdf') || '').trim();
  if (!pdfUrl || pdfUrl.length > 2048 || !/^https?:\/\//i.test(pdfUrl)) {
    return new Response(JSON.stringify({ error: 'Invalid pdf parameter' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(reqUrl.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const coverUrl = await resolveCoverImageUrl(pdfUrl);
  if (!coverUrl) {
    return new Response(JSON.stringify({ error: 'No hosted cover found' }), {
      status: 404,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600',
        ...CORS_HEADERS,
      },
    });
  }

  const imgRes = await fetch(coverUrl, {
    redirect: 'follow',
    headers: {
      'User-Agent': 'LawaihBookCover/1.0 (+https://lawaih.zainaxes.com)',
      Accept: 'image/avif,image/webp,image/jpeg,image/png,*/*;q=0.8',
    },
  });

  if (!imgRes.ok) {
    return new Response(JSON.stringify({ error: 'Failed to fetch book cover' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  const ct = (imgRes.headers.get('content-type') || 'image/jpeg').toLowerCase();
  if (!ct.startsWith('image/') || ct.includes('svg')) {
    return new Response(JSON.stringify({ error: 'Invalid cover format' }), {
      status: 415,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  const bytes = await imgRes.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    return new Response(JSON.stringify({ error: 'Invalid cover size' }), {
      status: 413,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  const response = new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': ct.split(';')[0].trim(),
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=2592000, immutable',
      'X-Content-Type-Options': 'nosniff',
      ...CORS_HEADERS,
    },
  });

  if (cache && context.waitUntil) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

export async function onRequestHead(context) {
  const res = await onRequestGet(context);
  return new Response(null, {
    status: res.status,
    headers: res.headers,
  });
}

