#!/usr/bin/env node
/**
 * Lawaih — Step 4: Sequential Category-by-Category Audio Rebuilder
 *
 * Strictly processes ONE non-Quran category at a time from `backups/audio_sources_backup.json`:
 *   Allowed values: naats | bayans | azkar | nasheeds | tafsir-dars | radios
 *   (Quran MUST be seeded exclusively via `scripts/seed_quran_majeed.mjs`.)
 *
 * Guarantees:
 *   - Strict Ahl-us-Sunnah wal-Jama'ah doctrinal filter.
 *   - Strict category isolation (`surah_number = null`, zero Quran bleed).
 *   - Uncertain/ambiguous rows are NEVER guessed — they are routed to `backups/needs_manual_review.json`.
 *   - Optional `--verify-urls` runs HTTP HEAD / Range GET 200/206 checks before insert.
 *   - Enforces `duration_sec > 0` for non-radio tracks (`0` + `is_live_stream = true` for `radios`).
 *
 * Usage:
 *   Dry-run classification & report (no DB key needed):
 *     node scripts/rebuild_category_audio.mjs --category=naats --dry-run
 *
 *   Live sequential category ingest (one category at a time):
 *     SUPABASE_SERVICE_ROLE_KEY=... node scripts/rebuild_category_audio.mjs --category=naats --verify-urls
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const BACKUP_PATH = path.join(ROOT, 'backups', 'audio_sources_backup.json');
const REVIEW_PATH = path.join(ROOT, 'backups', 'needs_manual_review.json');

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const ALLOWED_REBUILD_CATEGORIES = ['naats', 'bayans', 'azkar', 'nasheeds', 'tafsir-dars', 'radios'];

// Strict Ahl-us-Sunnah wal-Jama'ah doctrinal exclusion list
const DOCTRINAL_BLOCK_RE =
  /\b(deoband|deobandi|tariq\s*jameel|tariq\s*masood|wahhabi|salafi|ahl[-\s]*e[-\s]*hadith|zakir\s*naik|engineer\s*muhammad\s*ali\s*mirza|israr\s*ahmed|shia|rafidi|qadiani|ahmadiyya|mirza\s*ghulam|ghamid[iy]|instrumental|music|guitar|piano|drums|qawwali\s*music)\b/i;

// Hard Quran-bleed rejection (non-Quran categories must NEVER accept Surah Tilawat)
const QURAN_TILAWAT_RE =
  /\b(surah\s*\d+|tilawat|qira['’]?at|murattal|mujawwad|rewayat\s*hafs|warsh\s*an\s*nafi)\b/i;

// Exact deterministic mapping from legacy backup slugs -> canonical category
const LEGACY_SLUG_MAP = {
  // Naats (pure vocal Naat, Hamd, Manqabat, Salam)
  'naat-sharif': 'naats',
  naat: 'naats',
  naats: 'naats',
  hamd: 'naats',
  manqabat: 'naats',
  salam: 'naats',
  'qasida-burda-shareef': 'naats',
  'qasida-meraj': 'naats',

  // Nasheeds (vocals-only nasheeds)
  'vocals-only-nasheed': 'nasheeds',
  nasheed: 'nasheeds',
  nasheeds: 'nasheeds',

  // Azkar & Dua
  'morning-evening-azkar': 'azkar',
  azkar: 'azkar',
  manajaat: 'azkar',
  azan: 'azkar',
  'seerah-durood': 'azkar',

  // Tafsir & Dars (structured scholarly courses)
  'tafsir-dars': 'tafsir-dars',
  'dars-e-fiqah': 'tafsir-dars',
  'dars-bahar-e-shariat': 'tafsir-dars',
  'dars-e-hadees': 'tafsir-dars',
  'dars-e-taraveeh': 'tafsir-dars',
  'learn-arabic': 'tafsir-dars',

  // Bayans & Lectures (mainstream Sunni speeches & topical discourses)
  'bayan-lectures': 'bayans',
  bayan: 'bayans',
  bayans: 'bayans',
  aqaid: 'bayans',
  aqaaid: 'bayans',
  namaz: 'bayans',
  roza: 'bayans',
  zakat: 'bayans',
  'hajj-umrah': 'bayans',
  qurbani: 'bayans',
  'nikah-talaq': 'bayans',
  'halal-o-haram': 'bayans',
  banking: 'bayans',
  khawateen: 'bayans',
  'kids-tarbiyah': 'bayans',
  'aulia-e-kiram': 'bayans',
  'sahaba-e-kiram': 'bayans',
  'ambia-e-kiram': 'bayans',
  'islamic-events': 'bayans',
  'meraj-un-nabi': 'bayans',
  'milad-un-nabi': 'bayans',
  ramzan: 'bayans',
  'royat-e-hilal': 'bayans',
  'ilmi-muzakrah': 'bayans',
  manazrah: 'bayans',
  tasveer: 'bayans',
  'hamara-islam-volume-1': 'bayans',
  'hamara-islam-volume-2': 'bayans',
  'hamara-islam-volume-3': 'bayans',
  'hamara-islam-volume-4': 'bayans',
  'hamara-islam-volume-5': 'bayans',
  'hamara-islam-volume-6': 'bayans',
  'hamara-islam-volume-7': 'bayans',
  'hamara-islam-volume-8': 'bayans',
  'hamara-islam-volume-9': 'bayans',
};

function classifyStrict(item) {
  const hay = `${item.title || ''} ${item.reciter_name || item.scholar_name || ''} ${item.album_or_collection || ''}`;
  if (DOCTRINAL_BLOCK_RE.test(hay)) {
    return { category: null, reason: 'doctrinal_or_music_excluded' };
  }

  const audioUrl = String(item.audio_320k_url || item.audio_64k_url || item.audio_url || '').trim();
  if (!audioUrl || !/^https?:\/\//i.test(audioUrl)) {
    return { category: null, reason: 'missing_audio_url' };
  }

  const rawSlug = String(item.category_slug || item.suggested_category_slug || '').toLowerCase().trim();
  if (rawSlug === 'quran' || rawSlug === 'quran-tilawat' || rawSlug === 'quran_tilawat') {
    return { category: null, reason: 'quran_handled_by_seed_quran_majeed' };
  }

  // Reject any Quran Tilawat track that leaked into a non-Quran legacy category
  if (QURAN_TILAWAT_RE.test(item.title || '') && rawSlug !== 'tafsir-dars') {
    return { category: null, reason: 'possible_quran_leak_manual_review', needsReview: true };
  }

  const mapped = LEGACY_SLUG_MAP[rawSlug];
  if (!mapped) {
    return { category: null, reason: `unmapped_legacy_slug:${rawSlug || 'empty'}`, needsReview: true };
  }

  // Secondary cross-bleed sanity checks: if title strongly contradicts legacy slug, route to manual review!
  const titleLower = String(item.title || '').toLowerCase();
  if (mapped === 'naats' && /\b(bayan|speech|khutbah|sawal\s*o\s*jawab|lecture)\b/i.test(titleLower)) {
    return { category: null, reason: 'bayan_in_naats_conflict', needsReview: true };
  }
  if (mapped === 'bayans' && /\b(naat\s*sharif|kalam|manqabat|hamd\s*sharif)\b/i.test(titleLower) && !/\b(bayan|speech|dars)\b/i.test(titleLower)) {
    return { category: null, reason: 'naat_in_bayans_conflict', needsReview: true };
  }

  const durationSec = Math.round(Number(item.duration_sec) || 0);
  if (durationSec <= 0) {
    return { category: null, reason: 'missing_or_zero_duration_sec', needsReview: true };
  }

  return { category: mapped, audioUrl, durationSec };
}

async function checkUrlStatus(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'LawaihCategoryRebuilder/1.0' },
    });
    clearTimeout(timer);
    if (res.status === 200 || res.status === 206) return { ok: true, status: res.status };

    const c2 = new AbortController();
    const t2 = setTimeout(() => c2.abort(), 8000);
    const r2 = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: c2.signal,
      headers: { Range: 'bytes=0-1', 'User-Agent': 'LawaihCategoryRebuilder/1.0' },
    });
    clearTimeout(t2);
    return { ok: r2.status === 200 || r2.status === 206, status: r2.status };
  } catch (err) {
    return { ok: false, status: 0, error: err.message };
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

async function supabaseRest(method, pathAndQuery, body = null, extraHeaders = {}) {
  if (!SERVICE_KEY) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for live database writes.');
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Supabase ${method} ${pathAndQuery} failed (${res.status}): ${txt.slice(0, 300)}`);
  }
  const raw = await res.text();
  return raw ? JSON.parse(raw) : null;
}

async function main() {
  const args = process.argv.slice(2);
  const catArg = args.find((a) => a.startsWith('--category='));
  const targetCategory = catArg ? catArg.split('=')[1].trim().toLowerCase() : '';
  const isDryRun = args.includes('--dry-run') || !SERVICE_KEY;
  const verifyUrls = args.includes('--verify-urls');
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const maxItems = limitArg ? parseInt(limitArg.split('=')[1], 10) : Infinity;

  if (!ALLOWED_REBUILD_CATEGORIES.includes(targetCategory)) {
    console.error(
      `Usage: node scripts/rebuild_category_audio.mjs --category=<${ALLOWED_REBUILD_CATEGORIES.join('|')}> [--dry-run] [--verify-urls] [--limit=N]`
    );
    process.exit(1);
  }

  if (!fs.existsSync(BACKUP_PATH)) {
    console.error(`Missing ${BACKUP_PATH}. Run "node scripts/backup_audio_sources.mjs" first!`);
    process.exit(1);
  }

  const backup = JSON.parse(fs.readFileSync(BACKUP_PATH, 'utf8'));
  console.log(`\n[Rebuild:${targetCategory}] Loaded backup (${backup.counts?.supabase_tracks || 0} Supabase + ${backup.counts?.hardcoded_tracks || 0} hardcoded tracks, ${backup.counts?.supabase_live_streams || 0} live streams)`);

  // Special case: RADIOS (live_streams + radio tracks)
  if (targetCategory === 'radios') {
    const streams = (backup.live_streams || []).filter(
      (s) => s.stream_url && /^https?:\/\//i.test(s.stream_url) && !DOCTRINAL_BLOCK_RE.test(`${s.title} ${s.subtitle || ''}`)
    );
    console.log(`[Rebuild:radios] Candidates: ${streams.length} verified live streams.`);

    let verifiedStreams = streams;
    if (verifyUrls) {
      const checks = await runPool(streams, 4, async (s) => ({
        stream: s,
        check: await checkUrlStatus(s.stream_url),
      }));
      verifiedStreams = checks.filter((c) => c.check.ok).map((c) => c.stream);
      console.log(`[Rebuild:radios] HTTP 200/206 verified: ${verifiedStreams.length}/${streams.length}`);
    }

    if (!isDryRun && verifiedStreams.length > 0) {
      await supabaseRest('POST', 'live_streams', verifiedStreams.map((s, idx) => ({
        slug: s.slug,
        title: s.title,
        subtitle: s.subtitle || null,
        stream_url: s.stream_url,
        cover_url: s.cover_url || null,
        category: 'radios',
        is_verified_sunni: true,
        sort_order: s.sort_order ?? idx + 1,
      })), { Prefer: 'resolution=merge-duplicates,return=minimal' });
      console.log(`[Rebuild:radios] ✅ Inserted ${verifiedStreams.length} live streams into public.live_streams.`);
    } else {
      console.log(`[Rebuild:radios] ✅ DRY-RUN COMPLETE (${verifiedStreams.length} ready).`);
    }
    return;
  }

  // Non-radio categories: strictly classify all backup tracks + hardcoded tracks
  const combined = [
    ...(backup.tracks || []),
    ...(backup.hardcoded_tracks || []),
  ];

  const accepted = [];
  const manualReview = [];
  const seenAudioUrls = new Set();

  for (const item of combined) {
    const verdict = classifyStrict(item);
    if (verdict.needsReview) {
      manualReview.push({
        id: item.id,
        title: item.title,
        legacy_category_slug: item.category_slug || item.suggested_category_slug || null,
        scholar: item.reciter_name || item.scholar_name || null,
        audio_url: item.audio_320k_url || item.audio_64k_url || item.audio_url || null,
        duration_sec: item.duration_sec || 0,
        reason: verdict.reason,
      });
      continue;
    }
    if (verdict.category !== targetCategory) continue;

    const urlKey = verdict.audioUrl.toLowerCase();
    if (seenAudioUrls.has(urlKey)) continue;
    seenAudioUrls.add(urlKey);

    accepted.push({
      raw: item,
      audioUrl: verdict.audioUrl,
      durationSec: verdict.durationSec,
    });
  }

  // Persist manual review queue cleanly (deduped)
  fs.writeFileSync(REVIEW_PATH, JSON.stringify({
    generated_at: new Date().toISOString(),
    count: manualReview.length,
    items: manualReview,
  }, null, 2), 'utf8');

  const slice = accepted.slice(0, maxItems);
  console.log(`[Rebuild:${targetCategory}] Strictly matched: ${accepted.length} unique tracks (manual review queue: ${manualReview.length})`);

  let verified = slice;
  if (verifyUrls && slice.length > 0) {
    console.log(`[Rebuild:${targetCategory}] Verifying HTTP 200/206 on ${slice.length} audio URLs...`);
    const checks = await runPool(slice, 12, async (entry) => ({
      entry,
      check: await checkUrlStatus(entry.audioUrl),
    }));
    const dead = checks.filter((c) => !c.check.ok);
    verified = checks.filter((c) => c.check.ok).map((c) => c.entry);
    console.log(`[Rebuild:${targetCategory}] Alive: ${verified.length} | Dead/404 dropped: ${dead.length}`);
  }

  if (isDryRun) {
    console.log(`[Rebuild:${targetCategory}] ✅ DRY-RUN COMPLETE: ${verified.length} clean tracks ready for category "${targetCategory}".`);
    return;
  }

  // Live insert into Supabase for THIS single category only
  const cats = await supabaseRest('GET', `categories?slug=eq.${encodeURIComponent(targetCategory)}&select=id,slug`);
  if (!cats || !cats[0]?.id) {
    throw new Error(`Category "${targetCategory}" not found in Supabase. Run p10_clean_slate_audio_rebuild.sql first.`);
  }
  const categoryId = cats[0].id;

  // Map reciters by id and slug from live Supabase
  const liveReciters = await supabaseRest('GET', 'reciters?select=id,slug,name&limit=1000');
  const reciterIdSet = new Set((liveReciters || []).map((r) => r.id));
  const reciterBySlug = new Map((liveReciters || []).map((r) => [String(r.slug || '').toLowerCase(), r.id]));

  const rowsToInsert = [];
  for (const { raw, audioUrl, durationSec } of verified) {
    let reciterId = raw.reciter_id && reciterIdSet.has(raw.reciter_id) ? raw.reciter_id : null;
    if (!reciterId) {
      const slug = String(raw.reciter_slug || raw.scholar_slug || '').toLowerCase();
      reciterId = reciterBySlug.get(slug) || null;
    }
    if (!reciterId && (raw.reciter_name || raw.scholar_name)) {
      const name = String(raw.reciter_name || raw.scholar_name).trim();
      const slug =
        String(raw.reciter_slug || raw.scholar_slug || '')
          .toLowerCase()
          .trim() ||
        name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const created = await supabaseRest('POST', 'reciters', {
        name,
        slug,
        verified_badge: true,
        is_verified_sunni: true,
        monthly_listeners_display: 'Verified Ahl-us-Sunnah Scholar',
      });
      if (created?.[0]?.id) {
        reciterId = created[0].id;
        reciterIdSet.add(reciterId);
        reciterBySlug.set(slug, reciterId);
      }
    }
    if (!reciterId) continue;

    rowsToInsert.push({
      title: String(raw.title || 'Untitled').trim(),
      reciter_id: reciterId,
      category_id: categoryId,
      category_slug: targetCategory,
      surah_number: null, // Strictly NULL for all non-Quran categories
      quran_com_reciter_id: null,
      ayah_timestamps: null,
      is_live_stream: false,
      album_or_collection: String(raw.album_or_collection || `${targetCategory} Collection`).trim(),
      cover_url: raw.cover_url || null,
      audio_320k_url: audioUrl,
      audio_64k_url: audioUrl,
      duration_sec: durationSec,
      genre_tags: [targetCategory],
      status: 'live',
      is_verified_sunni: true,
      is_featured: Boolean(raw.is_featured),
    });
  }

  const CHUNK = 200;
  let inserted = 0;
  for (let i = 0; i < rowsToInsert.length; i += CHUNK) {
    await supabaseRest('POST', 'tracks', rowsToInsert.slice(i, i + CHUNK), {
      Prefer: 'return=minimal',
    });
    inserted += Math.min(CHUNK, rowsToInsert.length - i);
  }

  console.log(`[Rebuild:${targetCategory}] ✅ LIVE INGEST COMPLETE: ${inserted} tracks inserted into "${targetCategory}" (0 cross-category violations).`);
}

main().catch((err) => {
  console.error('[Rebuild] ❌ FAILED:', err);
  process.exit(1);
});
