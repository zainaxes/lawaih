#!/usr/bin/env node
/**
 * Resolves real titles, authors, languages, scanned cover images, and direct PDF URLs
 * for all 244 Marfat Digital Library books, detects & flags all duplicate books across
 * the full 10,788-book catalog, and updates:
 *   - src/data/bookMetadataFixes.json
 *   - src/data/bookCovers.json
 */

const fs = require('fs');
const path = require('path');

const SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const supaFile = fs.readFileSync(
  path.resolve(__dirname, '../src/services/supabaseClient.ts'),
  'utf8'
);
const ANON_KEY = supaFile.match(/eyJ[A-Za-z0-9._-]+/)[0];

const BOOK_COVERS_PATH = path.resolve(__dirname, '../src/data/bookCovers.json');
const BOOK_FIXES_PATH = path.resolve(__dirname, '../src/data/bookMetadataFixes.json');

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '));
}

function normalizeBookKey(title) {
  return String(title || '')
    .replace(/^\[PDF\]\s*/i, '')
    .replace(/\.pdf$/i, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

function parseMarfatPage(html) {
  const getById = (suffix) => {
    const re = new RegExp(
      `id="ctl00_mainContentPlaceHolder_dlNewlyAdded_ctl00_${suffix}"[^>]*>([\\s\\S]*?)<\\/span>`,
      'i'
    );
    const m = html.match(re);
    return m ? stripTags(m[1]) : '';
  };

  const imgMatch = html.match(
    /id="ctl00_mainContentPlaceHolder_dlNewlyAdded_ctl00_img"[^>]*src="([^"]+)"/i
  );
  let coverUrl = imgMatch ? decodeHtmlEntities(imgMatch[1]).trim() : '';
  if (coverUrl && !/^https?:\/\//i.test(coverUrl)) {
    coverUrl = `http://marfat.com/${coverUrl.replace(/^\/+/, '')}`;
  }

  const pdfMatch = html.match(/href="(https?:\/\/[^"]+\.pdf)"/i);
  const pdfUrl = pdfMatch ? decodeHtmlEntities(pdfMatch[1]).trim() : '';

  const englishTitle = getById('Label2');
  const urduTitle = getById('Label5');
  const author = getById('Label1');
  const language = getById('Label3');
  const publisher = getById('Label6');

  // Build clean display title (prefer English + Urdu if both exist and are distinct)
  let title = '';
  if (englishTitle && urduTitle && englishTitle.toLowerCase() !== urduTitle.toLowerCase()) {
    // Avoid ultra-long concatenated titles
    title = englishTitle.length >= 6 ? englishTitle : `${englishTitle} — ${urduTitle}`;
  } else {
    title = englishTitle || urduTitle;
  }

  return {
    title: title.trim(),
    urduTitle: urduTitle.trim(),
    author: author.trim(),
    language: language.trim(),
    publisher: publisher.trim(),
    coverUrl,
    pdfUrl,
  };
}

async function verifyImageUrl(url) {
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const len = Number(res.headers.get('content-length') || '0');
      if (ct.startsWith('image/') && !ct.includes('svg') && (len === 0 || len > 1200)) {
        return true;
      }
    }
    // Fallback GET range if HEAD not supported
    const getRes = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-1024' },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    const ct = (getRes.headers.get('content-type') || '').toLowerCase();
    return getRes.ok && ct.startsWith('image/') && !ct.includes('svg');
  } catch {
    return false;
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      results[cur] = await fn(items[cur], cur);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

async function fetchAllBooks() {
  const all = [];
  for (let offset = 0; offset < 12000; offset += 1000) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/books?select=id,title,pdf_url,cover_url,author_id,category,language,is_featured&order=id.asc&offset=${offset}&limit=1000`,
      { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` } }
    );
    const rows = await res.json();
    if (!Array.isArray(rows)) {
      console.error('Supabase error at offset', offset, rows);
      break;
    }
    if (rows.length === 0) break;
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}

async function main() {
  console.log('Fetching all books from Supabase...');
  const allBooks = await fetchAllBooks();
  console.log(`Loaded ${allBooks.length} books.`);

  const existingCoversJson = fs.existsSync(BOOK_COVERS_PATH)
    ? JSON.parse(fs.readFileSync(BOOK_COVERS_PATH, 'utf8'))
    : { byId: {} };
  const byIdCovers = { ...(existingCoversJson.byId || {}) };

  const marfatBooks = allBooks.filter(
    (b) =>
      /marfat\.com/i.test(b.pdf_url || '') ||
      /^Marfat Book [0-9a-f]{6,}/i.test(b.title || '')
  );
  console.log(`Found ${marfatBooks.length} Marfat books to resolve...`);

  const hosts = new Set();
  const fixesById = {};
  const brokenMarfatIds = [];
  let resolvedCount = 0;
  let verifiedCoverCount = 0;

  await runPool(marfatBooks, 16, async (book, i) => {
    try {
      const res = await fetch(book.pdf_url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        brokenMarfatIds.push(book.id);
        return;
      }
      const html = await res.text();
      const parsed = parseMarfatPage(html);

      if (!parsed.title || !parsed.pdfUrl) {
        brokenMarfatIds.push(book.id);
        return;
      }

      try {
        hosts.add(new URL(parsed.pdfUrl).hostname.toLowerCase());
      } catch {}

      let verifiedCover = null;
      if (parsed.coverUrl && !/no[-_]?image|default|placeholder/i.test(parsed.coverUrl)) {
        const ok = await verifyImageUrl(parsed.coverUrl);
        if (ok) {
          verifiedCover = parsed.coverUrl;
          verifiedCoverCount++;
          try {
            hosts.add(new URL(parsed.coverUrl).hostname.toLowerCase());
          } catch {}
        }
      }

      fixesById[book.id] = {
        title: parsed.title,
        authorName: parsed.author || 'Marfat Digital Library',
        language: parsed.language || 'Urdu',
        pdfUrl: parsed.pdfUrl,
        ...(verifiedCover ? { coverUrl: verifiedCover } : {}),
        ...(parsed.publisher ? { publisher: parsed.publisher } : {}),
      };

      if (verifiedCover) {
        byIdCovers[book.id] = verifiedCover;
      }
      resolvedCount++;
    } catch {
      brokenMarfatIds.push(book.id);
    }
    if ((i + 1) % 50 === 0 || i + 1 === marfatBooks.length) {
      console.log(
        `  Processed ${i + 1}/${marfatBooks.length} Marfat books (resolved=${resolvedCount}, covers=${verifiedCoverCount}, broken=${brokenMarfatIds.length})`
      );
    }
  });

  // Deduplicate ALL books after applying resolved Marfat titles & PDF URLs
  const seenPdfUrls = new Map();
  const seenTitleKeys = new Map();
  const excludedBookIds = new Set(brokenMarfatIds);

  // Sort so featured books and books WITH verified real covers win over duplicates
  const sortedForDedup = [...allBooks].sort((a, b) => {
    const aFeat = a.is_featured ? 1 : 0;
    const bFeat = b.is_featured ? 1 : 0;
    if (aFeat !== bFeat) return bFeat - aFeat;
    const aCov = byIdCovers[a.id] || a.cover_url ? 1 : 0;
    const bCov = byIdCovers[b.id] || b.cover_url ? 1 : 0;
    if (aCov !== bCov) return bCov - aCov;
    // Prefer non-Marfat or direct Archive/HF over Marfat if exact title duplicate
    const aMarfat = fixesById[a.id] ? 1 : 0;
    const bMarfat = fixesById[b.id] ? 1 : 0;
    if (aMarfat !== bMarfat) return aMarfat - bMarfat;
    return a.id.localeCompare(b.id);
  });

  let pdfDupCount = 0;
  let titleDupCount = 0;

  for (const b of sortedForDedup) {
    if (excludedBookIds.has(b.id)) continue;
    const fix = fixesById[b.id];
    const effTitle = fix?.title || b.title || '';
    const effPdf = (fix?.pdfUrl || b.pdf_url || '').trim().toLowerCase();

    // Exclude any book that STILL has a hash-only / broken Marfat title or non-PDF .aspx link
    if (/^Marfat Book [0-9a-f]{6,}/i.test(effTitle) || /\.aspx\b/i.test(effPdf)) {
      excludedBookIds.add(b.id);
      continue;
    }

    if (effPdf) {
      if (seenPdfUrls.has(effPdf)) {
        excludedBookIds.add(b.id);
        pdfDupCount++;
        continue;
      }
      seenPdfUrls.set(effPdf, b.id);
    }

    const titleKey = normalizeBookKey(effTitle);
    if (titleKey && titleKey.length >= 4) {
      if (seenTitleKeys.has(titleKey)) {
        excludedBookIds.add(b.id);
        titleDupCount++;
        continue;
      }
      seenTitleKeys.set(titleKey, b.id);
    }
  }

  // Clean excluded books out of fixesById and byIdCovers so bundle stays tight
  for (const exId of excludedBookIds) {
    delete fixesById[exId];
  }

  const outFixes = {
    generatedAt: new Date().toISOString(),
    resolvedMarfatCount: Object.keys(fixesById).length,
    verifiedMarfatCovers: Object.values(fixesById).filter((x) => x.coverUrl).length,
    excludedCount: excludedBookIds.size,
    hosts: Array.from(hosts).sort(),
    excludedBookIds: Array.from(excludedBookIds).sort(),
    byId: fixesById,
  };

  fs.writeFileSync(BOOK_FIXES_PATH, JSON.stringify(outFixes, null, 2));

  existingCoversJson.generatedAt = new Date().toISOString();
  existingCoversJson.totalVerified = Object.keys(byIdCovers).length;
  existingCoversJson.byId = byIdCovers;
  fs.writeFileSync(BOOK_COVERS_PATH, JSON.stringify(existingCoversJson, null, 2));

  console.log('\n=== SUMMARY ===');
  console.log('Resolved valid Marfat books:', Object.keys(fixesById).length);
  console.log('Verified Marfat covers:', outFixes.verifiedMarfatCovers);
  console.log('Broken Marfat entries removed:', brokenMarfatIds.length);
  console.log('Duplicate PDFs removed:', pdfDupCount);
  console.log('Duplicate Titles removed:', titleDupCount);
  console.log('Total excluded IDs:', excludedBookIds.size);
  console.log('Discovered Marfat storage hosts:', outFixes.hosts);
  console.log('Total covers now in src/data/bookCovers.json:', Object.keys(byIdCovers).length);
  console.log('\nSample resolved Marfat books:');
  Object.entries(fixesById)
    .slice(0, 10)
    .forEach(([id, v]) => console.log(' ', id, '->', v.title, '|', v.authorName, '| cover:', Boolean(v.coverUrl)));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
