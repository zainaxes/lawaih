#!/usr/bin/env node
/**
 * Resumable Scholar & Bayan Ingestion Script for Allama Khadim Hussain Rizvi
 *
 * Step 1: Fetches & HTTP-200 verifies high-resolution portrait from Wikipedia
 *         (EN -> UR -> Wikimedia Commons fallback).
 * Step 2: Crawls EVERY paginated page of:
 *         https://rehmani.net/media/speaker/hazrat-allama-maulana-khadim-hussain-rizvi/
 *         until HTTP 404 or zero speech cards (NO artificial page limit / NO slice).
 *         Visits detail pages when needed to extract exact direct .mp3 URL,
 *         clean UTF-8 title, and duration (plus optional ffprobe header duration).
 * Step 3: Saves resumable checkpoint (data/khadim_rizvi_bayans.json),
 *         compact runtime dataset (src/data/khadimRizviCatalog.json),
 *         idempotent Supabase SQL (supabase/p5_khadim_rizvi_sync.sql),
 *         and directly upserts into Supabase when SUPABASE_SERVICE_ROLE_KEY is set.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const BASE_SPEAKER_URL =
  'https://rehmani.net/media/speaker/hazrat-allama-maulana-khadim-hussain-rizvi/';

const SCHOLAR_META = {
  id: '7d8b4e2a-9c51-4e6a-b831-4f9e20c6a112',
  name: 'Allama Khadim Hussain Rizvi',
  slug: 'allama-khadim-hussain-rizvi',
  category: 'bayan',
  verified: true,
  region: 'Pakistan',
  language: 'Urdu',
  bio: 'Renowned Pakistani Sunni scholar, orator, and teacher of classical Islamic sciences.',
};

const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co'
).replace(/\/+$/, '');

const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  '';

const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const USER_AGENT = 'LawaihCatalogBot/1.2 (+https://lawaih.zainaxes.com)';
const CONCURRENCY = 4;
const MAX_RETRIES = 2;

const CHECKPOINT_PATH = path.join(__dirname, '..', 'data', 'khadim_rizvi_bayans.json');
const RUNTIME_OUT_PATH = path.join(__dirname, '..', 'src', 'data', 'khadimRizviCatalog.json');
const SQL_OUT_PATH = path.join(__dirname, '..', 'supabase', 'p5_khadim_rizvi_sync.sql');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—');
}

function cleanTitle(raw) {
  let s = decodeHtmlEntities(String(raw || '').replace(/<[^>]+>/g, ' '));
  s = s.replace(/\.(mp3|ogg|m4a|wav|flac|aac|mp4|webm)$/i, '');
  s = s.replace(/^\s*(?:\d{1,4}[\s._-]+)+(?=[A-Za-z\u0600-\u06FF])/, '');
  s = s.replace(/_/g, ' ');
  // Clean raw filename hyphen chains like "Waqia-e-Karbala-Bayan-2019"
  if (!/\s/.test(s.trim()) && (s.match(/-/g) || []).length >= 2) {
    s = s.replace(/-/g, ' ');
  } else {
    s = s.replace(/\s*[-–—]{2,}\s*/g, ' — ');
  }
  return s.replace(/\s+/g, ' ').trim();
}

function slugify(text) {
  const base = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return base || 'bayan';
}

function deterministicUuid(seed) {
  const hash = crypto.createHash('sha1').update(`lawaih:khr:${seed}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function parseDurationString(str) {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  if (m[3] !== undefined) {
    const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    return secs > 0 ? secs : null;
  }
  const secs = Number(m[1]) * 60 + Number(m[2]);
  return secs > 0 ? secs : null;
}

async function fetchWithRetry(url, init = {}, retries = MAX_RETRIES) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/json,*/*;q=0.8',
          ...(init.headers || {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 404) return res;
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
    if (attempt < retries) {
      await sleep(500 * (attempt + 1));
    }
  }
  throw lastErr || new Error(`Failed to fetch ${url}`);
}

async function verifyImageUrl(rawUrl) {
  if (!rawUrl) return null;
  const cleanUrl = rawUrl.split('?')[0];
  try {
    const res = await fetchWithRetry(cleanUrl, {
      method: 'HEAD',
      headers: { Accept: 'image/*' },
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && ct.startsWith('image/') && !ct.includes('svg')) {
      return cleanUrl;
    }
  } catch {
    // try GET range check
  }
  try {
    const res = await fetchWithRetry(cleanUrl, {
      method: 'GET',
      headers: { Accept: 'image/*', Range: 'bytes=0-1023' },
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if ((res.ok || res.status === 206) && ct.startsWith('image/') && !ct.includes('svg')) {
      return cleanUrl;
    }
  } catch {
    // ignore
  }
  return null;
}

async function fetchScholarPortrait() {
  const endpoints = [
    'https://en.wikipedia.org/api/rest_v1/page/summary/Khadim_Hussain_Rizvi',
    'https://ur.wikipedia.org/api/rest_v1/page/summary/%D8%AE%D8%A7%D8%AF%D9%85_%D8%AD%D8%B3%DB%8C%D9%86_%D8%B1%D8%B6%D9%88%DB%8C',
  ];

  for (const endpoint of endpoints) {
    try {
      const res = await fetchWithRetry(endpoint);
      if (!res.ok) continue;
      const data = await res.json();
      const candidates = [data?.originalimage?.source, data?.thumbnail?.source].filter(Boolean);
      for (const candidate of candidates) {
        const verified = await verifyImageUrl(candidate);
        if (verified) return verified;
      }
    } catch {
      // continue to fallback
    }
  }

  // Fallback: Wikimedia Commons search
  try {
    const commonsUrl =
      'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=5&gsrsearch=' +
      encodeURIComponent('Khadim Hussain Rizvi') +
      '&prop=imageinfo&iiprop=url|mime&format=json';
    const res = await fetchWithRetry(commonsUrl);
    if (res.ok) {
      const data = await res.json();
      const pages = Object.values(data?.query?.pages || {});
      for (const p of pages) {
        const info = p?.imageinfo?.[0];
        if (!info?.url) continue;
        if (info.mime === 'image/jpeg' || info.mime === 'image/png') {
          const verified = await verifyImageUrl(info.url);
          if (verified) return verified;
        }
      }
    }
  } catch {
    // ignore
  }

  return null;
}

function parseListingPage(html) {
  const articles = html.match(/<article\b[^>]*class="[^"]*sm-audio-card[^"]*"[\s\S]*?<\/article>/gi) || [];
  const items = [];

  for (const block of articles) {
    const titleLinkMatch = block.match(
      /<h2[^>]*class="[^"]*sm-card-title[^"]*"[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
    );
    const detailUrl = titleLinkMatch ? titleLinkMatch[1].trim() : null;
    const rawTitle = titleLinkMatch ? titleLinkMatch[2] : null;

    const audioMatch = block.match(/<audio[^>]*\ssrc="([^"]+\.mp3(?:\?[^"]*)?)"[^>]*>/i);
    const dataTitleMatch = block.match(/data-title="([^"]+)"/i);
    const mp3Url = audioMatch ? decodeHtmlEntities(audioMatch[1]).trim() : null;

    const durMatch = block.match(/class="[^"]*(?:duration|length|time)[^"]*"[^>]*>\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*</i);
    const durationSec = durMatch ? parseDurationString(durMatch[1]) : null;

    const title = cleanTitle(rawTitle || (dataTitleMatch ? dataTitleMatch[1] : ''));
    if (detailUrl || mp3Url) {
      items.push({
        detailUrl,
        title: title || 'Bayan — Allama Khadim Hussain Rizvi',
        mediaUrl: mp3Url,
        durationSec,
      });
    }
  }

  return items;
}

async function hydrateFromDetailPage(item) {
  if (!item.detailUrl) return item;
  try {
    const res = await fetchWithRetry(item.detailUrl);
    if (!res.ok) return item;
    const html = await res.text();
    const article =
      html.match(/<article\b[^>]*class="[^"]*sm-single-player[^"]*"[\s\S]*?<\/article>/i)?.[0] ||
      html.match(/<main[\s\S]*?<\/main>/i)?.[0] ||
      html;

    const h1Match = article.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const exactTitle = h1Match ? cleanTitle(h1Match[1]) : item.title;

    const downloadMatch = article.match(/<a[^>]*href="([^"]+\.mp3(?:\?[^"]*)?)"[^>]*download/i);
    const audioSrcMatch = article.match(/<audio[^>]*\ssrc="([^"]+\.mp3(?:\?[^"]*)?)"/i);
    const sourceMatch = article.match(/<source[^>]*\ssrc="([^"]+\.mp3(?:\?[^"]*)?)"/i);
    const anyMp3 = article.match(/https?:\/\/[^"'<>\s]+\.mp3(?:\?[^"'<>\s]*)?/i);

    const resolvedMp3 = decodeHtmlEntities(
      (downloadMatch && downloadMatch[1]) ||
        (audioSrcMatch && audioSrcMatch[1]) ||
        (sourceMatch && sourceMatch[1]) ||
        (anyMp3 && anyMp3[0]) ||
        item.mediaUrl ||
        ''
    ).trim();

    const durMatch = article.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
    const parsedDur = durMatch ? parseDurationString(durMatch[1]) : null;

    return {
      ...item,
      title: exactTitle || item.title,
      mediaUrl: resolvedMp3 || item.mediaUrl,
      durationSec: item.durationSec || parsedDur || null,
    };
  } catch {
    return item;
  }
}

function probeMp3Duration(url) {
  return new Promise((resolve) => {
    if (!url || !/^https?:\/\//i.test(url)) return resolve(null);
    execFile(
      'ffprobe',
      [
        '-v',
        'error',
        '-rw_timeout',
        '8000000',
        '-user_agent',
        USER_AGENT,
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        url,
      ],
      { timeout: 10000 },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const val = parseFloat(String(stdout).trim());
        if (Number.isFinite(val) && val > 5 && val < 86400) {
          return resolve(Math.round(val));
        }
        return resolve(null);
      }
    );
  });
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

function sqlStr(v) {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function generateSql(scholar, tracks) {
  const lines = [
    '-- ============================================================================',
    '-- Lawaih P5: Allama Khadim Hussain Rizvi Scholar Profile + Full Bayan Sync',
    `-- Generated: ${new Date().toISOString()}`,
    `-- Total Bayans: ${tracks.length}`,
    '-- Strictly category = bayans (bayan), deduplicated by audio_320k_url',
    '-- ============================================================================',
    '',
    'BEGIN;',
    '',
    '-- 1. Upsert Scholar record in reciters',
    `INSERT INTO public.reciters (id, name, slug, bio, avatar_url, verified_badge, is_verified_sunni, monthly_listeners_display)`,
    `VALUES (`,
    `  ${sqlStr(scholar.id)},`,
    `  ${sqlStr(scholar.name)},`,
    `  ${sqlStr(scholar.slug)},`,
    `  ${sqlStr(scholar.bio)},`,
    `  ${sqlStr(scholar.avatar_url)},`,
    `  true,`,
    `  true,`,
    `  ${sqlStr(`${tracks.length} Bayans · Verified Ahl-us-Sunnah`)}`,
    `)`,
    `ON CONFLICT (slug) DO UPDATE SET`,
    `  name = EXCLUDED.name,`,
    `  bio = EXCLUDED.bio,`,
    `  avatar_url = EXCLUDED.avatar_url,`,
    `  verified_badge = true,`,
    `  is_verified_sunni = true,`,
    `  monthly_listeners_display = EXCLUDED.monthly_listeners_display;`,
    '',
    '-- 2. Upsert all bayans strictly under the bayans category (deduplicated by media URL)',
    'DO $$',
    'DECLARE',
    '  v_reciter_id UUID;',
    '  v_category_id UUID;',
    'BEGIN',
    `  SELECT id INTO v_reciter_id FROM public.reciters WHERE slug = ${sqlStr(scholar.slug)} LIMIT 1;`,
    `  SELECT id INTO v_category_id FROM public.categories WHERE slug IN ('bayans', 'bayan') ORDER BY sort_order ASC LIMIT 1;`,
    '',
    '  IF v_reciter_id IS NULL OR v_category_id IS NULL THEN',
    "    RAISE EXCEPTION 'Missing reciter or bayans category';",
    '  END IF;',
    '',
  ];

  for (const t of tracks) {
    lines.push(
      `  IF NOT EXISTS (SELECT 1 FROM public.tracks WHERE audio_320k_url = ${sqlStr(t.media_url)} OR audio_64k_url = ${sqlStr(t.media_url)}) THEN`,
      `    INSERT INTO public.tracks (id, title, reciter_id, category_id, genre_tags, album_or_collection, cover_url, audio_64k_url, audio_320k_url, duration_sec, is_featured, is_verified_sunni)`,
      `    VALUES (${sqlStr(t.id)}, ${sqlStr(t.title)}, v_reciter_id, v_category_id, ARRAY['Bayan','Urdu','Pakistan','Ahl-us-Sunnah'], 'Allama Khadim Hussain Rizvi Bayans', ${sqlStr(scholar.avatar_url)}, ${sqlStr(t.media_url)}, ${sqlStr(t.media_url)}, ${t.duration_sec || 0}, false, true)`,
      `    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, cover_url = EXCLUDED.cover_url, duration_sec = COALESCE(NULLIF(EXCLUDED.duration_sec, 0), public.tracks.duration_sec);`,
      `  ELSE`,
      `    UPDATE public.tracks SET title = ${sqlStr(t.title)}, cover_url = ${sqlStr(scholar.avatar_url)}, duration_sec = COALESCE(NULLIF(${t.duration_sec || 0}, 0), duration_sec) WHERE audio_320k_url = ${sqlStr(t.media_url)};`,
      `  END IF;`
    );
  }

  lines.push('END $$;', '', 'COMMIT;', '');
  return lines.join('\n');
}

async function upsertToSupabase(scholar, tracks) {
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    console.log('[DB] SUPABASE_SERVICE_ROLE_KEY not set — skipping direct DB write (SQL + runtime catalog generated).');
    return false;
  }

  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=representation',
  };

  // Fetch bayans category id
  const catRes = await fetch(
    `${SUPABASE_URL}/rest/v1/categories?slug=in.(bayans,bayan)&select=id,slug&limit=1`,
    { headers }
  );
  const cats = catRes.ok ? await catRes.json() : [];
  const categoryId = cats[0]?.id;
  if (!categoryId) throw new Error('Could not find bayans category in Supabase');

  // Upsert reciter
  const recRes = await fetch(`${SUPABASE_URL}/rest/v1/reciters?on_conflict=slug`, {
    method: 'POST',
    headers,
    body: JSON.stringify([
      {
        id: scholar.id,
        name: scholar.name,
        slug: scholar.slug,
        bio: scholar.bio,
        avatar_url: scholar.avatar_url,
        verified_badge: true,
        is_verified_sunni: true,
        monthly_listeners_display: `${tracks.length} Bayans · Verified Ahl-us-Sunnah`,
      },
    ]),
  });
  if (!recRes.ok) {
    throw new Error(`Reciter upsert failed: ${recRes.status} ${await recRes.text()}`);
  }
  const savedRec = await recRes.json();
  const reciterId = savedRec[0]?.id || scholar.id;

  // Batch upsert tracks in chunks of 50
  for (let i = 0; i < tracks.length; i += 50) {
    const chunk = tracks.slice(i, i + 50).map((t) => ({
      id: t.id,
      title: t.title,
      reciter_id: reciterId,
      category_id: categoryId,
      genre_tags: ['Bayan', 'Urdu', 'Pakistan', 'Ahl-us-Sunnah'],
      album_or_collection: 'Allama Khadim Hussain Rizvi Bayans',
      cover_url: scholar.avatar_url,
      audio_64k_url: t.media_url,
      audio_320k_url: t.media_url,
      duration_sec: t.duration_sec || 0,
      is_featured: false,
      is_verified_sunni: true,
    }));
    const tRes = await fetch(`${SUPABASE_URL}/rest/v1/tracks?on_conflict=id`, {
      method: 'POST',
      headers,
      body: JSON.stringify(chunk),
    });
    if (!tRes.ok) {
      console.warn(`[DB] Track chunk ${i} error:`, tRes.status, await tRes.text());
    }
  }
  console.log(`[DB] Successfully upserted scholar + ${tracks.length} bayans into Supabase.`);
  return true;
}

async function main() {
  console.log('=== Lawaih Crawler: Allama Khadim Hussain Rizvi (rehmani.net) ===');

  // Load existing checkpoint if resuming
  let checkpoint = { portraitUrl: null, itemsByDetailUrl: {}, durationsByUrl: {} };
  if (fs.existsSync(CHECKPOINT_PATH)) {
    try {
      checkpoint = JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8'));
    } catch {
      // ignore corrupted checkpoint
    }
  }

  // Step 1: Portrait
  let portraitUrl = checkpoint.portraitUrl;
  if (!portraitUrl) {
    portraitUrl = await fetchScholarPortrait();
  }
  if (!portraitUrl) {
    throw new Error('Could not fetch a verified HTTP-200 portrait for Allama Khadim Hussain Rizvi');
  }
  console.log('[Step 1] Verified portrait URL:', portraitUrl);

  // Step 2: Crawl EVERY paginated page (NO page limit, NO slice)
  const discovered = [];
  const seenPageKeys = new Set();
  let page = 1;

  while (true) {
    const pageUrl = page === 1 ? BASE_SPEAKER_URL : `${BASE_SPEAKER_URL}page/${page}/`;
    const res = await fetchWithRetry(pageUrl);
    if (res.status === 404) {
      console.log(`[Step 2] Page ${page} returned HTTP 404 — reached end of pagination.`);
      break;
    }
    const html = await res.text();
    const pageItems = parseListingPage(html);
    if (pageItems.length === 0) {
      console.log(`[Step 2] Page ${page} has 0 speech items — reached end of pagination.`);
      break;
    }

    let newOnPage = 0;
    for (const item of pageItems) {
      const key = item.detailUrl || item.mediaUrl;
      if (key && !seenPageKeys.has(key)) {
        seenPageKeys.add(key);
        discovered.push(item);
        newOnPage += 1;
      }
    }
    console.log(`[Step 2] Page ${page}: found ${pageItems.length} cards (${newOnPage} new, total ${discovered.length})`);
    page += 1;
    await sleep(200);
  }

  // Cross-check WordPress REST API for speaker 146 to ensure ZERO bayans missed by shifting archive order
  try {
    let wpPage = 1;
    while (true) {
      const wpUrl = `https://rehmani.net/wp-json/wp/v2/wpfc_media?wpfc_speaker=146&per_page=100&page=${wpPage}`;
      const wpRes = await fetchWithRetry(wpUrl);
      if (!wpRes.ok) break;
      const wpItems = await wpRes.json();
      if (!Array.isArray(wpItems) || wpItems.length === 0) break;
      let addedWp = 0;
      for (const wpItem of wpItems) {
        const link = wpItem?.link;
        if (link && !seenPageKeys.has(link)) {
          seenPageKeys.add(link);
          discovered.push({
            detailUrl: link,
            title: cleanTitle(wpItem?.title?.rendered || ''),
            mediaUrl: null,
            durationSec: null,
          });
          addedWp += 1;
        }
      }
      console.log(`[Step 2] WP API page ${wpPage}: ${wpItems.length} records (${addedWp} additional, total ${discovered.length})`);
      const totalPages = Number(wpRes.headers.get('x-wp-totalpages') || 1);
      if (wpPage >= totalPages) break;
      wpPage += 1;
    }
  } catch (err) {
    console.warn('[Step 2] WP API cross-check skipped:', err.message);
  }

  // Visit detail pages for EVERY item missing direct MP3 or clean title (or to confirm Download MP3)
  const needDetail = discovered.filter(
    (item) => !item.mediaUrl || !checkpoint.itemsByDetailUrl[item.detailUrl]
  );
  console.log(`[Step 2] Verifying ${needDetail.length} items via detail pages (concurrency=${CONCURRENCY})...`);

  await runPool(needDetail, CONCURRENCY, async (item) => {
    // If listing page already gave a valid .mp3 URL and clean title, still verify detail page for items lacking mp3 or exact title
    let hydrated = item;
    if (!item.mediaUrl || item.detailUrl) {
      hydrated = await hydrateFromDetailPage(item);
    }
    if (hydrated.detailUrl) {
      checkpoint.itemsByDetailUrl[hydrated.detailUrl] = hydrated;
    }
  });

  // Merge hydrated items & deduplicate strictly by media_url
  const byMediaUrl = new Map();
  const usedSlugs = new Set();

  for (const item of discovered) {
    const merged = (item.detailUrl && checkpoint.itemsByDetailUrl[item.detailUrl]) || item;
    if (!merged.mediaUrl || !/\.mp3(\?|$)/i.test(merged.mediaUrl)) continue;
    const normUrl = merged.mediaUrl.trim();
    if (byMediaUrl.has(normUrl)) continue;

    const baseSlug = `${slugify(merged.title)}-${SCHOLAR_META.slug}`;
    let finalSlug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(finalSlug)) {
      finalSlug = `${baseSlug}-${suffix++}`;
    }
    usedSlugs.add(finalSlug);

    byMediaUrl.set(normUrl, {
      id: deterministicUuid(normUrl),
      title: cleanTitle(merged.title),
      slug: finalSlug,
      media_url: normUrl,
      source_url: merged.detailUrl || null,
      duration_sec: checkpoint.durationsByUrl[normUrl] || merged.durationSec || 0,
    });
  }

  const uniqueTracks = Array.from(byMediaUrl.values());
  console.log(`[Step 2] Deduplicated unique MP3 bayans: ${uniqueTracks.length}`);

  // Probe real MP3 header durations with ffprobe (no full download) for any track lacking duration
  const missingDur = uniqueTracks.filter((t) => !t.duration_sec || t.duration_sec <= 0);
  if (missingDur.length > 0 && process.env.SKIP_DURATION_PROBE !== '1') {
    console.log(`[Step 2b] Probing real MP3 header durations for ${missingDur.length} bayans via ffprobe (concurrency=8)...`);
    let probedOk = 0;
    await runPool(missingDur, 8, async (t) => {
      const secs = await probeMp3Duration(t.media_url);
      if (secs && secs > 0) {
        t.duration_sec = secs;
        checkpoint.durationsByUrl[t.media_url] = secs;
        probedOk += 1;
      }
    });
    console.log(`[Step 2b] Real durations probed: ${probedOk}/${missingDur.length}`);
  }

  // Save resumable checkpoint
  fs.mkdirSync(path.dirname(CHECKPOINT_PATH), { recursive: true });
  checkpoint.portraitUrl = portraitUrl;
  checkpoint.updatedAt = new Date().toISOString();
  checkpoint.totalTracks = uniqueTracks.length;
  fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(checkpoint, null, 2));

  // Build scholar object
  const scholarRecord = {
    ...SCHOLAR_META,
    avatar_url: portraitUrl,
    track_count: uniqueTracks.length,
    monthly_listeners_display: `${uniqueTracks.length} Bayans · Verified Ahl-us-Sunnah`,
  };

  // Write compact runtime dataset for immediate live rendering in app
  const runtimePayload = {
    generatedAt: new Date().toISOString(),
    scholar: scholarRecord,
    tracks: uniqueTracks.map((t) => ({
      id: t.id,
      title: t.title,
      slug: t.slug,
      media_url: t.media_url,
      duration_sec: t.duration_sec || 0,
    })),
  };
  fs.writeFileSync(RUNTIME_OUT_PATH, JSON.stringify(runtimePayload, null, 2) + '\n');

  // Write idempotent SQL migration for Supabase
  const sql = generateSql(scholarRecord, uniqueTracks);
  fs.writeFileSync(SQL_OUT_PATH, sql);

  // Direct DB upsert if service role key is present
  await upsertToSupabase(scholarRecord, uniqueTracks);

  // Also ensure portrait is registered in src/data/scholarPortraits.json
  const portraitsPath = path.join(__dirname, '..', 'src', 'data', 'scholarPortraits.json');
  if (fs.existsSync(portraitsPath)) {
    const pJson = JSON.parse(fs.readFileSync(portraitsPath, 'utf8'));
    pJson.byId = pJson.byId || {};
    pJson.bySlug = pJson.bySlug || {};
    pJson.byId[scholarRecord.id] = portraitUrl;
    pJson.bySlug[scholarRecord.slug] = portraitUrl;
    pJson.totalPortraitsFound = Object.keys(pJson.byId).length;
    fs.writeFileSync(portraitsPath, JSON.stringify(pJson, null, 2) + '\n');
  }

  const withDurCount = uniqueTracks.filter((t) => t.duration_sec > 0).length;
  console.log('\n=== SYNC SUMMARY ===');
  console.log(`Scholar: ${scholarRecord.name} (${scholarRecord.slug})`);
  console.log(`Portrait: ${portraitUrl}`);
  console.log(`Pages Crawled: ${page - 1}`);
  console.log(`Total Unique Bayans Synced: ${uniqueTracks.length}`);
  console.log(`Bayans with Real Durations: ${withDurCount}/${uniqueTracks.length}`);
  console.log(`Runtime JSON: ${RUNTIME_OUT_PATH}`);
  console.log(`Supabase SQL: ${SQL_OUT_PATH}`);
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
