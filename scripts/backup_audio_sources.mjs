#!/usr/bin/env node
/**
 * Lawaih — Step 0: Zero-Data-Loss Audio Backup
 *
 * Exports EVERY existing audio URL, title, scholar, category, and source from:
 *  1. Supabase (`tracks` / `public_verified_tracks`, `live_streams`, `reciters`, `categories`)
 *  2. All hardcoded frontend audio arrays (`src/data/khadimRizviCatalog.json`, `src/data/zainaxesArchiveBayans.json`)
 *
 * Output: backups/audio_sources_backup.json (read-only master backup before any clean-slate wipe).
 * Books, authors, creator_profiles, and user accounts are NEVER modified.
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

const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const BACKUP_DIR = path.join(ROOT, 'backups');
const OUTPUT_PATH = path.join(BACKUP_DIR, 'audio_sources_backup.json');

async function fetchAllPaginated(tableOrView, select = '*', pageSize = 1000) {
  const rows = [];
  let offset = 0;
  let totalHint = null;

  while (true) {
    const url = `${SUPABASE_URL}/rest/v1/${tableOrView}?select=${encodeURIComponent(select)}&order=id.asc&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Prefer: 'count=exact',
      },
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Supabase GET ${tableOrView} failed (${res.status}): ${body.slice(0, 200)}`);
    }

    const contentRange = res.headers.get('content-range');
    if (contentRange && contentRange.includes('/')) {
      const parsed = Number(contentRange.split('/')[1]);
      if (Number.isFinite(parsed)) totalHint = parsed;
    }

    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    rows.push(...batch);
    offset += batch.length;
    if (batch.length < pageSize) break;
    if (totalHint !== null && offset >= totalHint) break;
  }

  return rows;
}

async function fetchWithFallback(primary, fallback, select = '*') {
  try {
    const rows = await fetchAllPaginated(primary, select);
    return { source: primary, rows };
  } catch (err) {
    if (!fallback) throw err;
    console.warn(`[backup] ${primary} unavailable (${err.message}); falling back to ${fallback}`);
    const rows = await fetchAllPaginated(fallback, select);
    return { source: fallback, rows };
  }
}

function readJsonIfExists(relPath) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return null;
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

async function main() {
  console.log('[Lawaih Backup] Starting Step 0 audio sources backup...');
  console.log(`[Lawaih Backup] Supabase endpoint: ${SUPABASE_URL} (mode: ${process.env.SUPABASE_SERVICE_ROLE_KEY ? 'service_role' : 'anon'})`);

  const [categoriesRes, recitersRes, liveStreamsRes, tracksRes] = await Promise.all([
    fetchWithFallback('categories', null),
    fetchWithFallback('reciters', 'public_verified_reciters'),
    fetchWithFallback('live_streams', 'public_verified_live_streams'),
    fetchWithFallback('tracks', 'public_verified_tracks'),
  ]);

  const khrData = readJsonIfExists('src/data/khadimRizviCatalog.json');
  const archiveBayansData = readJsonIfExists('src/data/zainaxesArchiveBayans.json');

  const hardcodedTracks = [];
  const hardcodedReciters = [];

  if (khrData && khrData.scholar) {
    hardcodedReciters.push({
      ...khrData.scholar,
      source_file: 'src/data/khadimRizviCatalog.json',
    });
    for (const t of khrData.tracks || []) {
      hardcodedTracks.push({
        id: t.id,
        title: t.title,
        slug: t.slug,
        scholar_id: khrData.scholar.id,
        scholar_name: khrData.scholar.name,
        scholar_slug: khrData.scholar.slug,
        audio_url: t.media_url,
        duration_sec: Number(t.duration_sec) || 0,
        suggested_category_slug: 'bayans',
        source_file: 'src/data/khadimRizviCatalog.json',
      });
    }
  }

  if (archiveBayansData) {
    for (const s of archiveBayansData.scholars || []) {
      hardcodedReciters.push({
        ...s,
        source_file: 'src/data/zainaxesArchiveBayans.json',
      });
    }
    for (const t of archiveBayansData.tracks || []) {
      hardcodedTracks.push({
        id: t.id,
        title: t.title,
        slug: t.slug,
        scholar_id: t.scholar_id,
        scholar_name: t.scholar_name,
        scholar_slug: t.scholar_slug,
        audio_url: t.media_url,
        duration_sec: Number(t.duration_sec) || 0,
        suggested_category_slug: 'bayans',
        source_file: 'src/data/zainaxesArchiveBayans.json',
      });
    }
  }

  const categoryById = new Map(categoriesRes.rows.map((c) => [c.id, c]));
  const reciterById = new Map(recitersRes.rows.map((r) => [r.id, r]));

  const normalizedSupabaseTracks = tracksRes.rows.map((t) => {
    const cat = categoryById.get(t.category_id);
    const rec = reciterById.get(t.reciter_id);
    return {
      ...t,
      category_slug: t.category_slug || cat?.slug || null,
      category_name: t.category_name || cat?.name || null,
      reciter_name: t.reciter_name || rec?.name || null,
      reciter_slug: t.reciter_slug || rec?.slug || null,
    };
  });

  // Category distribution summary for auditability
  const categoryBreakdown = {};
  for (const t of normalizedSupabaseTracks) {
    const slug = t.category_slug || 'uncategorized';
    categoryBreakdown[slug] = (categoryBreakdown[slug] || 0) + 1;
  }

  const backupPayload = {
    schema_version: 1,
    backed_up_at: new Date().toISOString(),
    supabase_url: SUPABASE_URL,
    sources: {
      categories: categoriesRes.source,
      reciters: recitersRes.source,
      live_streams: liveStreamsRes.source,
      tracks: tracksRes.source,
      hardcoded_files: [
        khrData ? 'src/data/khadimRizviCatalog.json' : null,
        archiveBayansData ? 'src/data/zainaxesArchiveBayans.json' : null,
      ].filter(Boolean),
    },
    counts: {
      supabase_categories: categoriesRes.rows.length,
      supabase_reciters: recitersRes.rows.length,
      supabase_live_streams: liveStreamsRes.rows.length,
      supabase_tracks: normalizedSupabaseTracks.length,
      hardcoded_reciters: hardcodedReciters.length,
      hardcoded_tracks: hardcodedTracks.length,
    },
    supabase_category_breakdown: categoryBreakdown,
    categories: categoriesRes.rows,
    reciters: recitersRes.rows,
    live_streams: liveStreamsRes.rows,
    tracks: normalizedSupabaseTracks,
    hardcoded_reciters: hardcodedReciters,
    hardcoded_tracks: hardcodedTracks,
  };

  if (
    backupPayload.counts.supabase_tracks === 0 &&
    backupPayload.counts.hardcoded_tracks === 0
  ) {
    throw new Error('Backup produced 0 tracks across both Supabase and hardcoded files — aborting!');
  }

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(backupPayload, null, 2), 'utf8');

  // Re-read & validate JSON integrity
  const stat = fs.statSync(OUTPUT_PATH);
  const parsed = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
  if (!parsed || !Array.isArray(parsed.tracks) || !Array.isArray(parsed.hardcoded_tracks)) {
    throw new Error('Backup verification failed: malformed JSON output.');
  }

  console.log('\n[Lawaih Backup] ✅ VERIFIED BACKUP COMPLETE');
  console.log(`  File: ${path.relative(ROOT, OUTPUT_PATH)} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
  console.log(`  Supabase Categories:   ${parsed.counts.supabase_categories}`);
  console.log(`  Supabase Reciters:     ${parsed.counts.supabase_reciters}`);
  console.log(`  Supabase Live Streams: ${parsed.counts.supabase_live_streams}`);
  console.log(`  Supabase Tracks:       ${parsed.counts.supabase_tracks}`);
  console.log(`  Hardcoded Reciters:    ${parsed.counts.hardcoded_reciters}`);
  console.log(`  Hardcoded Tracks:      ${parsed.counts.hardcoded_tracks}`);
  console.log('  Supabase Category Breakdown:', JSON.stringify(parsed.supabase_category_breakdown, null, 2));
}

main().catch((err) => {
  console.error('[Lawaih Backup] ❌ FAILED:', err);
  process.exit(1);
});
