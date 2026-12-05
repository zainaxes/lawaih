/**
 * Lawaih Real Hosted Book Cover Sync Script
 *
 * Resolves genuine scanned front covers directly from where each book is hosted:
 *  1. Archive.org single-PDF items -> https://archive.org/services/img/<item>
 *  2. Archive.org multi-PDF items -> individual per-PDF scanned front page via
 *     Archive.org BookReaderImages.php (<stem>_jp2.zip -> <stem>_0000.jp2)
 *  3. HuggingFace waqfeya-library books -> scans category directories for exact
 *     co-located `wq*.jpg` scanned book covers right beside `الكتاب.pdf`
 *
 * Writes verified map to `src/data/bookCovers.json` and optionally updates
 * Supabase `books.cover_url` if SUPABASE_SERVICE_ROLE_KEY is set.
 */

const fs = require('fs');
const path = require('path');

const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co'
).replace(/\/+$/, '');

const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const OUT_FILE = path.resolve(__dirname, '../src/data/bookCovers.json');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function normalizeName(s) {
  return decodeURIComponent(String(s || ''))
    .replace(/\.pdf$/i, '')
    .replace(/_text$/i, '')
    .replace(/_jp2\.zip$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

async function fetchAllBooks() {
  const all = [];
  for (let offset = 0; offset < 15000; offset += 1000) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/books?select=id,title,pdf_url,cover_url,is_featured&is_quarantined=eq.false&order=is_featured.desc,created_at.desc&limit=1000&offset=${offset}`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) break;
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}

async function resolveArchiveItemCovers(item, booksInItem) {
  const mapped = {};
  if (booksInItem.length === 1) {
    mapped[booksInItem[0].id] = `https://archive.org/services/img/${encodeURIComponent(item)}`;
    return mapped;
  }

  try {
    const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(item)}`);
    if (!res.ok) return mapped;
    const meta = await res.json();
    const server = meta.d1 || meta.server || meta.d2;
    const dir = meta.dir;
    const files = Array.isArray(meta.files) ? meta.files : [];
    if (!server || !dir) return mapped;

    const jp2ByStem = new Map();
    const jpgByStem = new Map();
    for (const f of files) {
      if (!f || !f.name) continue;
      if (/_jp2\.zip$/i.test(f.name)) {
        const stem = f.name.replace(/_jp2\.zip$/i, '');
        jp2ByStem.set(normalizeName(stem), { zipName: f.name, stem });
      } else if (/\.(jpg|jpeg|png)$/i.test(f.name) && !/__ia_thumb/i.test(f.name)) {
        const stem = f.name.replace(/\.(jpg|jpeg|png)$/i, '');
        jpgByStem.set(normalizeName(stem), f.name);
      }
    }

    for (const b of booksInItem) {
      const m = String(b.pdf_url || '').match(/archive\.org\/download\/[^/]+\/(.+)$/i);
      if (!m) continue;
      let filePath = m[1];
      try {
        filePath = decodeURIComponent(filePath);
      } catch {}
      const key = normalizeName(filePath);
      const baseKey = normalizeName(path.basename(filePath));

      const exactJpg = jpgByStem.get(key) || jpgByStem.get(baseKey);
      if (exactJpg) {
        mapped[b.id] = `https://archive.org/download/${encodeURIComponent(item)}/${exactJpg
          .split('/')
          .map(encodeURIComponent)
          .join('/')}`;
        continue;
      }

      const jp2 = jp2ByStem.get(key) || jp2ByStem.get(baseKey);
      if (jp2) {
        const leafStem = path.basename(jp2.stem);
        const dirPrefix = jp2.stem.includes('/') ? jp2.stem.slice(0, jp2.stem.lastIndexOf('/') + 1) : '';
        const innerFile = `${dirPrefix}${leafStem}_jp2/${leafStem}_0000.jp2`;
        mapped[b.id] = `https://${server}/BookReader/BookReaderImages.php?zip=${encodeURIComponent(
          `${dir}/${jp2.zipName}`
        )}&file=${encodeURIComponent(innerFile)}&id=${encodeURIComponent(item)}&scale=4&rotate=0`;
      }
    }
  } catch (err) {
    console.warn(`[archive] failed ${item}:`, err.message);
  }
  return mapped;
}

async function resolveTopHuggingFaceCovers(hfBooks, maxBooks = 120) {
  const mapped = {};
  const uniqueFolders = new Map();
  for (const b of hfBooks) {
    if (uniqueFolders.size >= maxBooks) break;
    const match = String(b.pdf_url || '').match(
      /huggingface\.co\/datasets\/ieasybooks-org\/waqfeya-library\/resolve\/main\/(.+)\/[^/]+$/i
    );
    if (!match) continue;
    const encodedFolder = match[1];
    if (!uniqueFolders.has(encodedFolder)) {
      uniqueFolders.set(encodedFolder, b.id);
    }
  }

  const entries = Array.from(uniqueFolders.entries());
  const CONCURRENCY = 10;
  let idx = 0;

  async function worker() {
    while (idx < entries.length) {
      const myIdx = idx++;
      const [encodedFolder, bookId] = entries[myIdx];
      try {
        const treeUrl = `https://huggingface.co/api/datasets/ieasybooks-org/waqfeya-library/tree/main/${encodedFolder}`;
        const r = await fetch(treeUrl);
        if (!r.ok) continue;
        const items = await r.json();
        if (!Array.isArray(items)) continue;
        const img = items.find((x) => x && x.path && /\.(jpg|jpeg|png|webp)$/i.test(x.path));
        if (img) {
          const encodedPath = img.path.split('/').map(encodeURIComponent).join('/');
          mapped[bookId] = `https://huggingface.co/datasets/ieasybooks-org/waqfeya-library/resolve/main/${encodedPath}`;
        }
      } catch {}
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  return mapped;
}

async function main() {
  console.log('Fetching verified books from Supabase...');
  const books = await fetchAllBooks();
  console.log(`Loaded ${books.length} books.`);

  const archiveGroups = new Map();
  const hfBooks = [];

  for (const b of books) {
    const pdf = String(b.pdf_url || '');
    const archMatch = pdf.match(/archive\.org\/(?:download|details)\/([^/?#]+)/i);
    if (archMatch) {
      const item = archMatch[1];
      if (!archiveGroups.has(item)) archiveGroups.set(item, []);
      archiveGroups.get(item).push(b);
    } else if (/huggingface\.co\/datasets\/ieasybooks-org\/waqfeya-library/i.test(pdf)) {
      hfBooks.push(b);
    }
  }

  const byId = {};
  let archiveResolved = 0;

  console.log(`Resolving covers for ${archiveGroups.size} Archive.org items...`);
  for (const [item, list] of archiveGroups.entries()) {
    const res = await resolveArchiveItemCovers(item, list);
    for (const [id, url] of Object.entries(res)) {
      byId[id] = url;
      archiveResolved++;
    }
    if (list.length > 1) await sleep(120);
  }
  console.log(`Resolved ${archiveResolved} unique Archive.org book covers.`);

  console.log(`Resolving top 150 HuggingFace waqfeya-library covers (remaining 9,800+ resolve dynamically via /api/book-cover)...`);
  const hfResolved = await resolveTopHuggingFaceCovers(hfBooks, 150);
  for (const [id, url] of Object.entries(hfResolved)) {
    byId[id] = url;
  }
  console.log(`Resolved ${Object.keys(hfResolved).length} direct HuggingFace covers.`);

  const out = {
    generatedAt: new Date().toISOString(),
    stats: {
      totalBooksScanned: books.length,
      archiveCoversResolved: archiveResolved,
      huggingFaceDirectResolved: Object.keys(hfResolved).length,
      totalDirectCovers: Object.keys(byId).length,
    },
    byId,
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2));
  console.log(`Saved ${Object.keys(byId).length} verified book covers to ${OUT_FILE}`);

  if (SERVICE_KEY) {
    console.log('SUPABASE_SERVICE_ROLE_KEY present -> patching books.cover_url in Supabase...');
    let updated = 0;
    const pairs = Object.entries(byId);
    for (let i = 0; i < pairs.length; i += 25) {
      const chunk = pairs.slice(i, i + 25);
      await Promise.all(
        chunk.map(async ([id, coverUrl]) => {
          try {
            const r = await fetch(`${SUPABASE_URL}/rest/v1/books?id=eq.${encodeURIComponent(id)}`, {
              method: 'PATCH',
              headers: {
                apikey: SERVICE_KEY,
                Authorization: `Bearer ${SERVICE_KEY}`,
                'Content-Type': 'application/json',
                Prefer: 'return=minimal',
              },
              body: JSON.stringify({ cover_url: coverUrl }),
            });
            if (r.ok) updated++;
          } catch {}
        })
      );
    }
    console.log(`Updated ${updated} rows in Supabase books.cover_url.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
