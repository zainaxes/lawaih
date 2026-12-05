/**
 * Node Dev Server Handler: GET /api/book-cover?pdf=<encoded_pdf_url>
 *
 * Mirrors /functions/api/book-cover.js for local Metro dev preview.
 */

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const coverUrlCache = new Map();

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

async function resolveHostedBookCoverUrl(pdfUrl) {
  if (coverUrlCache.has(pdfUrl)) return coverUrlCache.get(pdfUrl);

  let found = null;

  // 1. HuggingFace waqfeya-library
  const hfMatch = pdfUrl.match(
    /^https?:\/\/huggingface\.co\/datasets\/ieasybooks-org\/waqfeya-library\/resolve\/main\/(.+)\/[^/]+$/i
  );
  if (hfMatch) {
    try {
      const treeRes = await fetch(
        `https://huggingface.co/api/datasets/ieasybooks-org/waqfeya-library/tree/main/${hfMatch[1]}`,
        { headers: { 'User-Agent': 'LawaihBookCover/1.0 (+https://lawaih.zainaxes.com)' } }
      );
      if (treeRes.ok) {
        const items = await treeRes.json();
        const img = Array.isArray(items)
          ? items.find((x) => x && typeof x.path === 'string' && /\.(jpg|jpeg|png|webp)$/i.test(x.path))
          : null;
        if (img) {
          const encodedPath = img.path.split('/').map(encodeURIComponent).join('/');
          found = `https://huggingface.co/datasets/ieasybooks-org/waqfeya-library/resolve/main/${encodedPath}`;
        }
      }
    } catch {}
  }

  // 2. Archive.org
  if (!found) {
    const archMatch = pdfUrl.match(
      /^https?:\/\/(?:www\.)?archive\.org\/(?:download|details)\/([^/?#]+)(?:\/(.+))?$/i
    );
    if (archMatch) {
      const item = archMatch[1];
      let decodedFile = archMatch[2] || '';
      try {
        decodedFile = decodeURIComponent(decodedFile);
      } catch {}
      try {
        const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(item)}`);
        if (metaRes.ok) {
          const meta = await metaRes.json();
          const server = meta.d1 || meta.server || meta.d2;
          const dir = meta.dir;
          const files = Array.isArray(meta.files) ? meta.files : [];
          const pdfCount = files.filter((f) => f && /\.pdf$/i.test(f.name)).length;
          if (pdfCount <= 1) {
            found = `https://archive.org/services/img/${encodeURIComponent(item)}`;
          } else if (server && dir && decodedFile) {
            const targetKey = normalizeStem(decodedFile);
            const targetBase = normalizeStem(baseName(decodedFile));
            for (const f of files) {
              if (!f || !f.name || !/_jp2\.zip$/i.test(f.name)) continue;
              const stem = f.name.replace(/_jp2\.zip$/i, '');
              if (normalizeStem(stem) === targetKey || normalizeStem(baseName(stem)) === targetBase) {
                const leaf = baseName(stem);
                const prefix = stem.includes('/') ? stem.slice(0, stem.lastIndexOf('/') + 1) : '';
                const innerFile = `${prefix}${leaf}_jp2/${leaf}_0000.jp2`;
                found = `https://${server}/BookReader/BookReaderImages.php?zip=${encodeURIComponent(
                  `${dir}/${f.name}`
                )}&file=${encodeURIComponent(innerFile)}&id=${encodeURIComponent(item)}&scale=4&rotate=0`;
                break;
              }
            }
          }
        }
      } catch {}
    }
  }

  if (coverUrlCache.size > 2000) coverUrlCache.clear();
  coverUrlCache.set(pdfUrl, found);
  return found;
}

async function handleDevBookCover(req, res) {
  const reqUrl = new URL(req.url, 'http://localhost:3000');
  const pdfUrl = (reqUrl.searchParams.get('pdf') || '').trim();
  if (!pdfUrl || pdfUrl.length > 2048 || !/^https?:\/\//i.test(pdfUrl)) {
    res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Invalid pdf parameter' }));
    return;
  }

  const coverUrl = await resolveHostedBookCoverUrl(pdfUrl);
  if (!coverUrl) {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'No hosted cover found' }));
    return;
  }

  const upstream = await fetch(coverUrl, {
    redirect: 'follow',
    headers: {
      'User-Agent': 'LawaihBookCover/1.0 (+https://lawaih.zainaxes.com)',
      Accept: 'image/avif,image/webp,image/jpeg,image/png,*/*;q=0.8',
    },
  });

  if (!upstream.ok) {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Failed to fetch cover' }));
    return;
  }

  const ct = (upstream.headers.get('content-type') || 'image/jpeg').toLowerCase();
  const buf = Buffer.from(await upstream.arrayBuffer());
  if (!ct.startsWith('image/') || ct.includes('svg') || buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
    res.writeHead(415, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Invalid image response' }));
    return;
  }

  res.writeHead(200, {
    'Content-Type': ct.split(';')[0].trim(),
    'Content-Length': String(buf.length),
    'Cache-Control': 'public, max-age=2592000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(buf);
}

module.exports = { handleDevBookCover };
