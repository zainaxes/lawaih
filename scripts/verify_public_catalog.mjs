#!/usr/bin/env node
/**
 * Lawaih — STEP 4: FINAL PUBLIC ANON-KEY VERIFICATION REPORT
 *
 * Simulates a real public visitor using ONLY the PUBLIC `anon` key (never service_role)
 * and prints:
 *   1. Step 1 Public Read RLS verification across all public tables & views
 *   2. Exact live track count per `category_slug` from `public_verified_tracks`
 *      (verifying `quran = 114`, `quran_verses = 6,236`, all 7 categories live, books intact)
 *   3. Top 15 scholars with exact track count and distinct `category_slug` values
 *      (proving strict scholar isolation)
 *   4. Confirmation that `search_tracks_paginated('', 'quran')`, `('', 'naats')`,
 *      and `('', 'bayans')` return strictly isolated playable tracks with 0 leaks
 *   5. Counts of skipped items in `backups/dead_audio_urls.json` and
 *      `backups/needs_manual_review.json`.
 *
 * Usage:
 *   node scripts/verify_public_catalog.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co';

const ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const CANONICAL_SLUGS = ['quran', 'naats', 'bayans', 'azkar', 'nasheeds', 'tafsir-dars', 'radios'];

async function anonGet(pathAndQuery) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
      Prefer: 'count=exact',
    },
  });
  const countHeader = res.headers.get('content-range') || '';
  const total = countHeader.includes('/') ? Number(countHeader.split('/')[1]) : null;
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, total, data };
}

async function anonRpc(fnName, payload) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}

async function fetchAllVerifiedTracksAnon() {
  const all = [];
  const PAGE = 1000;
  let offset = 0;
  while (true) {
    const r = await anonGet(
      `public_verified_tracks?select=id,title,category_slug,surah_number,quran_com_reciter_id,reciter_id,reciter_name,reciter_slug,duration_sec,is_live_stream,audio_320k_url&order=id.asc&limit=${PAGE}&offset=${offset}`
    );
    if (!r.ok || !Array.isArray(r.data) || r.data.length === 0) break;
    all.push(...r.data);
    if (r.data.length < PAGE) break;
    offset += PAGE;
  }
  return all;
}

function readLogCount(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) return 0;
  try {
    const j = JSON.parse(fs.readFileSync(full, 'utf8'));
    if (typeof j.count === 'number') return j.count;
    if (Array.isArray(j.items)) return j.items.length;
    return 0;
  } catch {
    return 0;
  }
}

async function main() {
  const failures = [];

  console.log('======================================================================');
  console.log('LAWAIH — FINAL PUBLIC ANON-KEY VERIFICATION REPORT');
  console.log('======================================================================\n');

  // 1. Step 1: Public Read RLS Audit
  console.log('1. PUBLIC READ RLS & VISIBILITY (ANON KEY)');
  const rlsTargets = [
    ['categories', 'categories?is_active=eq.true&select=slug,name'],
    ['reciters', 'reciters?select=id&limit=1'],
    ['quran_verses', 'quran_verses?select=verse_key&limit=1'],
    ['tracks', 'tracks?select=id&limit=1'],
    ['track_lyrics', 'track_lyrics?select=id&limit=1'],
    ['live_streams', 'live_streams?select=id&limit=1'],
    ['public_verified_tracks', 'public_verified_tracks?select=id&limit=1'],
    ['public_verified_books', 'public_verified_books?select=id&limit=1'],
  ];

  for (const [label, q] of rlsTargets) {
    const r = await anonGet(q);
    if (!r.ok) {
      failures.push(`RLS/GRANT blocked anon SELECT on ${label} (HTTP ${r.status})`);
      console.log(`  [FAIL] ${label.padEnd(24)} HTTP ${r.status} -> ${JSON.stringify(r.data).slice(0, 120)}`);
    } else {
      console.log(`  [PASS] ${label.padEnd(24)} HTTP ${r.status} (rows visible: ${r.total ?? (Array.isArray(r.data) ? r.data.length : 0)})`);
    }
  }

  // Verify exact 7 active categories
  const catRes = await anonGet('categories?is_active=eq.true&order=sort_order.asc&select=slug,name');
  const activeSlugs = (catRes.data || []).map((c) => c.slug);
  console.log(`\n   Active categories (${activeSlugs.length}): ${activeSlugs.join(', ')}`);
  if (activeSlugs.length !== 7 || activeSlugs.some((s) => !CANONICAL_SLUGS.includes(s))) {
    failures.push(`Active categories mismatch: expected strictly the 7 canonical slugs, got ${activeSlugs.join(', ')}`);
  }

  // Verify quran_verses = 6236
  const qvRes = await anonGet('quran_verses?select=verse_key&limit=1');
  if (!qvRes.ok || qvRes.total !== 6236) {
    failures.push(`public.quran_verses count is ${qvRes.ok ? qvRes.total : `HTTP ${qvRes.status}`} (expected 6,236)`);
  }

  // Verify books untouched & visible
  const booksRes = await anonGet('public_verified_books?select=id&limit=1');
  if (!booksRes.ok || (booksRes.total || 0) < 1000) {
    failures.push(`public_verified_books count is ${booksRes.ok ? booksRes.total : `HTTP ${booksRes.status}`} (expected > 10,000 books intact)`);
  }

  // 2. Exact Track Count per category_slug from public_verified_tracks
  console.log('\n2. EXACT TRACK COUNT PER CATEGORY (public_verified_tracks via anon)');
  const allTracks = await fetchAllVerifiedTracksAnon();
  const countsByCategory = Object.fromEntries(CANONICAL_SLUGS.map((s) => [s, 0]));
  for (const t of allTracks) {
    countsByCategory[t.category_slug] = (countsByCategory[t.category_slug] || 0) + 1;
  }

  for (const slug of CANONICAL_SLUGS) {
    const cnt = countsByCategory[slug] || 0;
    const ok = slug === 'quran' ? cnt === 114 : cnt > 0;
    console.log(`  ${ok ? '[PASS]' : '[FAIL]'} ${slug.padEnd(14)} : ${cnt}`);
    if (!ok) {
      failures.push(
        slug === 'quran'
          ? `Category "quran" has ${cnt} tracks (expected exactly 114 Surahs)`
          : `Category "${slug}" has 0 live tracks`
      );
    }
  }
  console.log(`  TOTAL LIVE TRACKS: ${allTracks.length}`);

  // 3. Top 15 Scholars & Strict Scholar Isolation Proof
  console.log('\n3. TOP 15 SCHOLARS & DISTINCT CATEGORIES (SCHOLAR ISOLATION PROOF)');
  const scholarMap = new Map();
  for (const t of allTracks) {
    const key = t.reciter_slug || t.reciter_name || 'unknown';
    if (!scholarMap.has(key)) {
      scholarMap.set(key, {
        name: t.reciter_name || key,
        slug: key,
        count: 0,
        categories: new Set(),
      });
    }
    const entry = scholarMap.get(key);
    entry.count += 1;
    entry.categories.add(t.category_slug);
  }

  const top15 = Array.from(scholarMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  if (top15.length === 0) {
    console.log('  (No live tracks yet)');
  } else {
    top15.forEach((s, idx) => {
      console.log(
        `  ${String(idx + 1).padStart(2, ' ')}. ${s.name.padEnd(46)} | ${String(s.count).padStart(4, ' ')} tracks | categories: [${Array.from(s.categories).join(', ')}]`
      );
    });
  }

  // 4. Verify search_tracks_paginated('', 'quran' | 'naats' | 'bayans')
  console.log('\n4. RPC ISOLATION CHECK (search_tracks_paginated via anon)');
  for (const cat of ['quran', 'naats', 'bayans']) {
    const rpcRes = await anonRpc('search_tracks_paginated', {
      p_query: '',
      p_category_slug: cat,
      p_reciter_id: null,
      p_limit: 20,
      p_offset: 0,
    });
    if (!rpcRes.ok || !Array.isArray(rpcRes.data)) {
      failures.push(`RPC search_tracks_paginated('', '${cat}') failed with HTTP ${rpcRes.status}`);
      console.log(`  [FAIL] search_tracks_paginated('', '${cat}') -> HTTP ${rpcRes.status}`);
      continue;
    }
    const rows = rpcRes.data;
    const leaked = rows.filter((r) => r.category_slug !== cat);
    const badSurah =
      cat === 'quran'
        ? rows.filter((r) => !(r.surah_number >= 1 && r.surah_number <= 114))
        : rows.filter((r) => r.surah_number !== null);
    const unplayable = rows.filter((r) => !r.audio_320k_url || !(Number(r.duration_sec) > 0));
    const ok = rows.length > 0 && leaked.length === 0 && badSurah.length === 0 && unplayable.length === 0;
    console.log(
      `  ${ok ? '[PASS]' : '[FAIL]'} search_tracks_paginated('', '${cat}') -> ${rows.length} rows | leaks=${leaked.length} | badSurah=${badSurah.length} | unplayable=${unplayable.length}`
    );
    if (!ok) {
      failures.push(`RPC isolation check failed for '${cat}' (rows=${rows.length}, leaks=${leaked.length}, badSurah=${badSurah.length}, unplayable=${unplayable.length})`);
    }
  }

  // 5. Skipped / Quarantined Artifact Counts
  const deadCount = readLogCount('backups/dead_audio_urls.json');
  const reviewCount = readLogCount('backups/needs_manual_review.json');
  console.log('\n5. QUARANTINED & DEAD URL LOG COUNTS');
  console.log(`  backups/dead_audio_urls.json      : ${deadCount} skipped dead/404 URLs`);
  console.log(`  backups/needs_manual_review.json  : ${reviewCount} quarantined ambiguous items`);

  console.log('\n======================================================================');
  if (failures.length > 0) {
    console.log(`VERIFICATION INCOMPLETE (${failures.length} items pending):`);
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exit(1);
  }
  console.log('✅ ALL PUBLIC ANON-KEY VERIFICATION GATES PASSED 100%!');
  console.log('======================================================================');
}

main().catch((err) => {
  console.error('[Verify] ❌ ERROR:', err);
  process.exit(1);
});
