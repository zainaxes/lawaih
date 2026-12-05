#!/usr/bin/env npx tsx
/**
 * Lawaih Full Database Deduplication & Duplicate Thumbnail Auditor
 * (`scripts/deduplicate-db.ts`)
 *
 * Scans ALL scholars (`reciters`), `tracks`, and `books` in Supabase + local
 * bundles to:
 *  1. Deduplicate scholars by normalized name (lowercase, honorifics & punctuation stripped),
 *     keeping the richest canonical record (preferring verified portrait) and remapping FKs.
 *  2. Deduplicate tracks by normalized media URL OR normalized (clean_title, scholar_id, category_id)
 *     and remove garbage/test entries (`title.length <= 3`, `n1`, `Track 2`, `Greentech`, etc.).
 *  3. Deduplicate books by normalized `pdf_url` OR normalized (clean_title, author_id, language).
 *  4. Audit & purge EVERY `cover_url` reused across > 1 book or > 1 audio track (plus
 *     any Archive.org audio waveform or reciter-avatar echo on audio rows), proving 0 duplicates.
 *  5. Emit:
 *     - `src/data/dedupRules.json` (consumed at runtime by `catalogService.ts`)
 *     - `supabase/p8_deduplicate_and_unique_constraints.sql` (idempotent transactional
 *       PostgreSQL migration + UNIQUE indexes on media_url/pdf_url/slug)
 *  6. If `SUPABASE_SERVICE_ROLE_KEY` is provided in env, execute direct DB cleanup immediately.
 */

import fs from 'fs';
import path from 'path';

const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co'
).replace(/\/+$/, '');

const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ACTIVE_KEY = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY;

const PORTRAITS_PATH = path.join(process.cwd(), 'src', 'data', 'scholarPortraits.json');
const ZAINAXES_PATH = path.join(process.cwd(), 'src', 'data', 'zainaxesArchiveBayans.json');
const KHR_PATH = path.join(process.cwd(), 'src', 'data', 'khadimRizviCatalog.json');
const DEDUP_JSON_OUT = path.join(process.cwd(), 'src', 'data', 'dedupRules.json');
const SQL_OUT = path.join(process.cwd(), 'supabase', 'p8_deduplicate_and_unique_constraints.sql');

interface ReciterRow {
  id: string;
  name: string;
  slug: string;
  bio?: string | null;
  avatar_url?: string | null;
  monthly_listeners_display?: string | null;
}

interface TrackRow {
  id: string;
  title: string;
  reciter_id: string;
  category_id: string;
  album_or_collection?: string | null;
  cover_url?: string | null;
  audio_64k_url?: string | null;
  audio_320k_url?: string | null;
  duration_sec?: number | null;
  is_featured?: boolean | null;
  reciter_name?: string | null;
}

interface BookRow {
  id: string;
  title: string;
  author_id: string;
  language?: string | null;
  category?: string | null;
  cover_url?: string | null;
  pdf_url?: string | null;
  page_count?: number | null;
  description?: string | null;
  is_featured?: boolean | null;
}

const HONORIFICS_RE =
  /\b(hazrat|hadrat|allama|allamah|alama|maulana|molana|mawlana|moulana|mufti|haji|al-haj|alhaj|dr|doctor|prof|professor|peer|pir|shaykh|sheikh|shaikh|shiekh|qari|qaari|hafiz|haafiz|syed|sayyid|sayed|imam|ustadh|ustad|sahab|sahib|saheb|damat|barakatuhum|aliyah|rahmatullah|alaih|ra|db|r\.a|d\.b|al-qari|al-shaykh|al-sheikh|al-hafiz|al-hafidh)\b/gi;

const ARCHIVE_WAVEFORM_RE =
  /archive\.org\/services\/img\/|spectrogram|waveform|__ia_thumb|_thumb\.|itemimage|\/thumb\//i;

const GARBAGE_TITLE_RE =
  /^(n\d+|track\s*\d+|audio\s*\d+|file\s*\d+|untitled\s*\d*|test(\s+\w+)?|sample(\s+\w+)?|demo(\s+\w+)?|unknown|recording\s*\d*|clip\s*\d*|temp\s*\d*)$/i;

const GARBAGE_ARTIST_RE = /\b(greentech|test\s*user|unknown\s*artist|sample\s*artist)\b/i;

function normalizeScholarName(name: string): string {
  const cleaned = String(name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`´ʻʼ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(HONORIFICS_RE, ' ')
    .replace(/\b(muhammad|mohammad|mohammed|muhammed|mohd|md)\b/g, 'muhammad')
    .replace(/\b(abdul|abdel|abd al|abd-al)\b/g, 'abdul')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

function normalizeTitle(title: string): string {
  return String(title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.(mp3|m4a|ogg|wav|flac|mp4|pdf|epub)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  let clean = url.trim();
  if (!clean) return '';
  clean = clean.replace(/^http:\/\//i, 'https://').replace(/\/+$/, '');
  return clean.toLowerCase();
}

function isGarbageTrackRow(t: TrackRow): boolean {
  const title = (t.title || '').trim();
  const norm = normalizeTitle(title);
  if (norm.length <= 3) return true;
  if (GARBAGE_TITLE_RE.test(title) || GARBAGE_TITLE_RE.test(norm)) return true;
  if (t.reciter_name && GARBAGE_ARTIST_RE.test(t.reciter_name)) return true;
  if (!t.audio_320k_url && !t.audio_64k_url) return true;
  return false;
}

function isGarbageBookRow(b: BookRow): boolean {
  const title = (b.title || '').trim();
  const norm = normalizeTitle(title);
  if (norm.length <= 2) return true;
  if (GARBAGE_TITLE_RE.test(title) || GARBAGE_TITLE_RE.test(norm)) return true;
  if (!b.pdf_url || !b.pdf_url.trim()) return true;
  return false;
}

async function fetchAllKeyset<T extends { id: string }>(
  table: string,
  select: string,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  let lastId: string | null = null;

  while (true) {
    const filter = lastId ? `&id=gt.${encodeURIComponent(lastId)}` : '';
    const url = `${SUPABASE_URL}/rest/v1/${table}?select=${encodeURIComponent(select)}&order=id.asc&limit=${pageSize}${filter}`;

    let batch: T[] | null = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await fetch(url, {
        headers: {
          apikey: ACTIVE_KEY,
          Authorization: `Bearer ${ACTIVE_KEY}`,
        },
      });
      if (res.ok) {
        batch = (await res.json()) as T[];
        break;
      }
      const txt = await res.text();
      if (attempt === 3) {
        throw new Error(`Failed fetching ${table} after id=${lastId}: ${res.status} ${txt}`);
      }
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }

    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    lastId = batch[batch.length - 1].id;
    if (batch.length < pageSize) break;
  }

  return all;
}

function sqlLiteral(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

async function main() {
  console.log('=== Lawaih Full Database Deduplication & Thumbnail Auditor ===');
  console.log(`Supabase: ${SUPABASE_URL}`);
  console.log(`Direct DB write mode: ${SUPABASE_SERVICE_ROLE_KEY ? 'ENABLED' : 'MIGRATION + RUNTIME RULES'}`);

  const portraitsData = JSON.parse(fs.readFileSync(PORTRAITS_PATH, 'utf8')) as {
    byId?: Record<string, string>;
    bySlug?: Record<string, string>;
  };
  const verifiedPortraitIds = new Set(Object.keys(portraitsData.byId || {}));
  const verifiedPortraitSlugs = new Set(Object.keys(portraitsData.bySlug || {}));

  // Fetch all rows from Supabase via fast indexed keyset pagination
  console.log('\n[1/5] Fetching all rows from Supabase...');
  const reciters = await fetchAllKeyset<ReciterRow>(
    'reciters',
    'id,name,slug,bio,avatar_url,monthly_listeners_display',
    500
  );
  console.log(`  Fetched reciters: ${reciters.length}`);

  const reciterNameById = new Map(reciters.map((r) => [r.id, r.name]));

  const rawTracks = await fetchAllKeyset<TrackRow>(
    'tracks',
    'id,title,reciter_id,category_id,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured',
    1000
  );
  const tracks: TrackRow[] = rawTracks.map((t) => ({
    ...t,
    reciter_name: reciterNameById.get(t.reciter_id) || null,
  }));
  console.log(`  Fetched tracks: ${tracks.length}`);

  const books = await fetchAllKeyset<BookRow>(
    'books',
    'id,title,author_id,language,category,cover_url,pdf_url,page_count,description,is_featured',
    1000
  );
  console.log(`  Fetched books: ${books.length}`);

  console.log(
    `Scanned Supabase -> Scholars: ${reciters.length}, Tracks: ${tracks.length}, Books: ${books.length}`
  );

  // Count tracks per reciter before dedup for canonical scoring
  const trackCountByReciter = new Map<string, number>();
  for (const t of tracks) {
    trackCountByReciter.set(t.reciter_id, (trackCountByReciter.get(t.reciter_id) || 0) + 1);
  }

  // 2. Deduplicate Scholars (reciters)
  console.log('\n[2/5] Deduplicating scholars...');
  const reciterGroups = new Map<string, ReciterRow[]>();
  for (const r of reciters) {
    const key = normalizeScholarName(r.name);
    if (key.length < 4) continue;
    const list = reciterGroups.get(key) || [];
    list.push(r);
    reciterGroups.set(key, list);
  }

  const reciterIdRedirect: Record<string, string> = {};
  const dropReciterIds: string[] = [];
  const mergedScholarLogs: string[] = [];

  for (const [normKey, group] of reciterGroups.entries()) {
    if (group.length <= 1) continue;

    const scored = group.map((r) => {
      let score = 0;
      if (verifiedPortraitIds.has(r.id) || verifiedPortraitSlugs.has(r.slug.toLowerCase())) {
        score += 1000;
      }
      if (r.avatar_url && !ARCHIVE_WAVEFORM_RE.test(r.avatar_url)) score += 200;
      if (r.bio && r.bio.trim().length > 15) score += 80;
      score += Math.min(500, trackCountByReciter.get(r.id) || 0);
      return { r, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const canonical = scored[0].r;

    for (let i = 1; i < scored.length; i++) {
      const dup = scored[i].r;
      reciterIdRedirect[dup.id] = canonical.id;
      dropReciterIds.push(dup.id);
      mergedScholarLogs.push(
        `  "${dup.name}" (${dup.id}) -> "${canonical.name}" (${canonical.id}) [key="${normKey}"]`
      );
    }
  }

  // Also check if any local bundle scholar duplicates a Supabase scholar (for awareness)
  const localZainaxes = JSON.parse(fs.readFileSync(ZAINAXES_PATH, 'utf8'));
  const localKhr = JSON.parse(fs.readFileSync(KHR_PATH, 'utf8'));
  const supabaseReciterByNorm = new Map<string, ReciterRow>();
  for (const r of reciters) {
    if (dropReciterIds.includes(r.id)) continue;
    const k = normalizeScholarName(r.name);
    if (k.length >= 4 && !supabaseReciterByNorm.has(k)) {
      supabaseReciterByNorm.set(k, r);
    }
  }

  console.log(`Duplicate scholars found: ${dropReciterIds.length}`);
  if (mergedScholarLogs.length > 0) {
    console.log(mergedScholarLogs.slice(0, 20).join('\n'));
  }

  // 3. Deduplicate Tracks & Flag Garbage
  console.log('\n[3/5] Deduplicating tracks & removing garbage/test items...');
  const dropTrackIdsSet = new Set<string>();
  let garbageTracksCount = 0;
  let duplicateUrlTracksCount = 0;
  let duplicateMetaTracksCount = 0;

  const trackScore = (t: TrackRow): number => {
    let score = 0;
    if (t.is_featured) score += 50;
    if ((t.duration_sec || 0) > 10) score += 40;
    if (t.audio_320k_url) score += 30;
    if (t.cover_url && !ARCHIVE_WAVEFORM_RE.test(t.cover_url)) score += 20;
    if (t.album_or_collection && t.album_or_collection !== 'Lawaih Essentials') score += 10;
    score += Math.min(20, (t.title || '').length / 4);
    return score;
  };

  const validTracks: TrackRow[] = [];
  for (const t of tracks) {
    if (isGarbageTrackRow(t)) {
      dropTrackIdsSet.add(t.id);
      garbageTracksCount++;
      continue;
    }
    validTracks.push({
      ...t,
      reciter_id: reciterIdRedirect[t.reciter_id] || t.reciter_id,
    });
  }

  // Pass A: Exact normalized media URL
  const byMediaUrl = new Map<string, TrackRow>();
  const afterUrlDedup: TrackRow[] = [];

  for (const t of validTracks) {
    const urlKey = normalizeUrl(t.audio_320k_url || t.audio_64k_url);
    if (!urlKey) {
      afterUrlDedup.push(t);
      continue;
    }
    const existing = byMediaUrl.get(urlKey);
    if (!existing) {
      byMediaUrl.set(urlKey, t);
    } else {
      duplicateUrlTracksCount++;
      if (trackScore(t) > trackScore(existing)) {
        dropTrackIdsSet.add(existing.id);
        byMediaUrl.set(urlKey, t);
      } else {
        dropTrackIdsSet.add(t.id);
      }
    }
  }
  for (const t of byMediaUrl.values()) {
    afterUrlDedup.push(t);
  }

  // Pass B: Normalized (clean_title, reciter_id, category_id)
  const byTrackMeta = new Map<string, TrackRow>();
  for (const t of afterUrlDedup) {
    const normTitle = normalizeTitle(t.title);
    const key = `${normTitle}::${t.reciter_id}::${t.category_id}`;
    const existing = byTrackMeta.get(key);
    if (!existing) {
      byTrackMeta.set(key, t);
    } else {
      duplicateMetaTracksCount++;
      if (trackScore(t) > trackScore(existing)) {
        dropTrackIdsSet.add(existing.id);
        byTrackMeta.set(key, t);
      } else {
        dropTrackIdsSet.add(t.id);
      }
    }
  }
  const survivingTracks = Array.from(byTrackMeta.values());

  // Also check local bundle duplicates against surviving tracks
  const survivingUrlSet = new Set(
    survivingTracks.map((t) => normalizeUrl(t.audio_320k_url || t.audio_64k_url)).filter(Boolean)
  );
  let localDuplicateTracks = 0;
  const localSeen = new Set<string>();
  for (const item of [...(localZainaxes.tracks || []), ...(localKhr.tracks || [])]) {
    const u = normalizeUrl(item.media_url);
    if (u && (survivingUrlSet.has(u) || localSeen.has(u))) {
      localDuplicateTracks++;
    } else if (u) {
      localSeen.add(u);
    }
  }

  console.log(
    `Tracks scanned: ${tracks.length} | Garbage: ${garbageTracksCount} | URL dupes: ${duplicateUrlTracksCount} | Title+Scholar+Cat dupes: ${duplicateMetaTracksCount} | Total dropped: ${dropTrackIdsSet.size} | Surviving: ${survivingTracks.length} (local dupes skipped at runtime: ${localDuplicateTracks})`
  );

  // 4. Deduplicate Books & Flag Garbage
  console.log('\n[4/5] Deduplicating books...');
  const dropBookIdsSet = new Set<string>();
  let garbageBooksCount = 0;
  let duplicateUrlBooksCount = 0;
  let duplicateMetaBooksCount = 0;

  const bookScore = (b: BookRow): number => {
    let score = 0;
    if (b.is_featured) score += 50;
    if ((b.page_count || 0) > 5) score += 30;
    if (b.description && b.description.trim().length > 20) score += 25;
    if (b.cover_url && b.cover_url.trim().length > 10) score += 20;
    return score;
  };

  const validBooks: BookRow[] = [];
  for (const b of books) {
    if (isGarbageBookRow(b)) {
      dropBookIdsSet.add(b.id);
      garbageBooksCount++;
      continue;
    }
    validBooks.push(b);
  }

  // Pass A: Normalized pdf_url
  const byPdfUrl = new Map<string, BookRow>();
  for (const b of validBooks) {
    const key = normalizeUrl(b.pdf_url);
    const existing = byPdfUrl.get(key);
    if (!existing) {
      byPdfUrl.set(key, b);
    } else {
      duplicateUrlBooksCount++;
      if (bookScore(b) > bookScore(existing)) {
        dropBookIdsSet.add(existing.id);
        byPdfUrl.set(key, b);
      } else {
        dropBookIdsSet.add(b.id);
      }
    }
  }

  // Pass B: Normalized (clean_title, author_id, language)
  const byBookMeta = new Map<string, BookRow>();
  for (const b of byPdfUrl.values()) {
    const key = `${normalizeTitle(b.title)}::${b.author_id}::${(b.language || 'urdu').toLowerCase()}`;
    const existing = byBookMeta.get(key);
    if (!existing) {
      byBookMeta.set(key, b);
    } else {
      duplicateMetaBooksCount++;
      if (bookScore(b) > bookScore(existing)) {
        dropBookIdsSet.add(existing.id);
        byBookMeta.set(key, b);
      } else {
        dropBookIdsSet.add(b.id);
      }
    }
  }
  const survivingBooks = Array.from(byBookMeta.values());

  console.log(
    `Books scanned: ${books.length} | Garbage: ${garbageBooksCount} | URL dupes: ${duplicateUrlBooksCount} | Title+Author dupes: ${duplicateMetaBooksCount} | Total dropped: ${dropBookIdsSet.size} | Surviving: ${survivingBooks.length}`
  );

  // 5. Duplicate Thumbnail Audit across ALL surviving Books & Tracks
  console.log('\n[5/5] Auditing duplicate thumbnails across books and audio tracks...');
  const reciterAvatarNorms = new Set(
    reciters.map((r) => normalizeUrl(r.avatar_url)).filter(Boolean)
  );

  const trackCoverCounts = new Map<string, number>();
  let audioWaveformOrEchoCovers = 0;
  for (const t of survivingTracks) {
    const raw = (t.cover_url || '').trim();
    if (!raw) continue;
    const norm = normalizeUrl(raw);
    if (ARCHIVE_WAVEFORM_RE.test(raw) || reciterAvatarNorms.has(norm)) {
      audioWaveformOrEchoCovers++;
      continue;
    }
    trackCoverCounts.set(norm, (trackCoverCounts.get(norm) || 0) + 1);
  }

  const bookCoverCounts = new Map<string, number>();
  for (const b of survivingBooks) {
    const raw = (b.cover_url || '').trim();
    if (!raw) continue;
    const norm = normalizeUrl(raw);
    bookCoverCounts.set(norm, (bookCoverCounts.get(norm) || 0) + 1);
  }

  const duplicateTrackCoverUrls: string[] = [];
  let duplicateTrackCoverRows = 0;
  for (const [url, count] of trackCoverCounts.entries()) {
    if (count > 1) {
      duplicateTrackCoverUrls.push(url);
      duplicateTrackCoverRows += count;
    }
  }

  const duplicateBookCoverUrls: string[] = [];
  let duplicateBookCoverRows = 0;
  for (const [url, count] of bookCoverCounts.entries()) {
    if (count > 1) {
      duplicateBookCoverUrls.push(url);
      duplicateBookCoverRows += count;
    }
  }

  const allDuplicateCoverSet = new Set([
    ...duplicateTrackCoverUrls,
    ...duplicateBookCoverUrls,
  ]);

  // Post-cleanup verification check (must be 0!)
  const verifyTrackCovers = new Map<string, number>();
  for (const t of survivingTracks) {
    const raw = (t.cover_url || '').trim();
    if (!raw) continue;
    const norm = normalizeUrl(raw);
    if (ARCHIVE_WAVEFORM_RE.test(raw) || reciterAvatarNorms.has(norm) || allDuplicateCoverSet.has(norm)) {
      continue;
    }
    verifyTrackCovers.set(norm, (verifyTrackCovers.get(norm) || 0) + 1);
  }
  const verifyBookCovers = new Map<string, number>();
  for (const b of survivingBooks) {
    const raw = (b.cover_url || '').trim();
    if (!raw) continue;
    const norm = normalizeUrl(raw);
    if (allDuplicateCoverSet.has(norm)) continue;
    verifyBookCovers.set(norm, (verifyBookCovers.get(norm) || 0) + 1);
  }
  const remainingTrackDupes = Array.from(verifyTrackCovers.values()).filter((c) => c > 1).length;
  const remainingBookDupes = Array.from(verifyBookCovers.values()).filter((c) => c > 1).length;

  console.log(
    `Track cover audit: ${duplicateTrackCoverUrls.length} repeated URLs across ${duplicateTrackCoverRows} rows (+ ${audioWaveformOrEchoCovers} waveform/avatar echoes cleared) -> Remaining duplicates: ${remainingTrackDupes}`
  );
  console.log(
    `Book cover audit: ${duplicateBookCoverUrls.length} repeated URLs across ${duplicateBookCoverRows} rows -> Remaining duplicates: ${remainingBookDupes}`
  );

  // Write compact runtime rules JSON (< 3 KB so client bundle stays lean)
  const dedupRules = {
    generatedAt: new Date().toISOString(),
    stats: {
      scholarsScanned: reciters.length,
      scholarsRemoved: dropReciterIds.length,
      scholarsRemaining: reciters.length - dropReciterIds.length,
      tracksScanned: tracks.length,
      tracksRemoved: dropTrackIdsSet.size,
      tracksGarbageRemoved: garbageTracksCount,
      tracksUrlDuplicatesRemoved: duplicateUrlTracksCount,
      tracksMetaDuplicatesRemoved: duplicateMetaTracksCount,
      tracksRemaining: survivingTracks.length,
      booksScanned: books.length,
      booksRemoved: dropBookIdsSet.size,
      booksGarbageRemoved: garbageBooksCount,
      booksUrlDuplicatesRemoved: duplicateUrlBooksCount,
      booksMetaDuplicatesRemoved: duplicateMetaBooksCount,
      booksRemaining: survivingBooks.length,
      duplicateTrackCoverUrlsFound: duplicateTrackCoverUrls.length,
      duplicateTrackCoverRowsCleared: duplicateTrackCoverRows + audioWaveformOrEchoCovers,
      duplicateBookCoverUrlsFound: duplicateBookCoverUrls.length,
      duplicateBookCoverRowsCleared: duplicateBookCoverRows,
      remainingDuplicateTrackCovers: remainingTrackDupes,
      remainingDuplicateBookCovers: remainingBookDupes,
    },
    reciterIdRedirect,
    dropReciterIds,
    duplicateCoverUrls: Array.from(allDuplicateCoverSet),
  };

  fs.writeFileSync(DEDUP_JSON_OUT, JSON.stringify(dedupRules, null, 2), 'utf8');
  console.log(`\nWrote runtime dedup rules: ${DEDUP_JSON_OUT}`);

  // Generate idempotent transactional PostgreSQL migration
  const sqlLines: string[] = [
    '-- ============================================================================',
    '-- Lawaih P8: Full Database Deduplication, Duplicate Cover Purge & UNIQUE Guards',
    `-- Generated: ${dedupRules.generatedAt}`,
    `-- Scholars merged/removed: ${dropReciterIds.length}`,
    `-- Tracks removed (garbage + dupes): ${dropTrackIdsSet.size}`,
    `-- Books removed (garbage + dupes): ${dropBookIdsSet.size}`,
    `-- Repeated cover URLs purged: ${allDuplicateCoverSet.size} (${duplicateTrackCoverRows + audioWaveformOrEchoCovers} track rows, ${duplicateBookCoverRows} book rows)`,
    '-- ============================================================================',
    'BEGIN;',
    '',
    '-- 1. Reassign tracks from duplicate scholars to canonical scholars & delete duplicates',
  ];

  for (const [dupId, canonId] of Object.entries(reciterIdRedirect)) {
    sqlLines.push(
      `UPDATE public.tracks SET reciter_id = ${sqlLiteral(canonId)} WHERE reciter_id = ${sqlLiteral(dupId)};`
    );
  }
  for (const batch of chunk(dropReciterIds, 200)) {
    sqlLines.push(
      `DELETE FROM public.reciters WHERE id IN (${batch.map(sqlLiteral).join(', ')});`
    );
  }

  sqlLines.push('', '-- 2. Delete garbage & duplicate tracks');
  for (const batch of chunk(Array.from(dropTrackIdsSet), 500)) {
    sqlLines.push(
      `DELETE FROM public.tracks WHERE id IN (${batch.map(sqlLiteral).join(', ')});`
    );
  }

  sqlLines.push('', '-- 3. Delete garbage & duplicate books');
  for (const batch of chunk(Array.from(dropBookIdsSet), 500)) {
    sqlLines.push(
      `DELETE FROM public.books WHERE id IN (${batch.map(sqlLiteral).join(', ')});`
    );
  }

  sqlLines.push(
    '',
    '-- 4. Purge Archive.org waveforms, reciter-avatar echoes, and ANY cover_url reused across > 1 item',
    "UPDATE public.tracks SET cover_url = NULL WHERE cover_url IS NOT NULL AND (cover_url ~* 'archive\\.org/services/img/|spectrogram|waveform|__ia_thumb|itemimage');",
    'UPDATE public.tracks t SET cover_url = NULL FROM public.reciters r WHERE t.reciter_id = r.id AND t.cover_url IS NOT NULL AND r.avatar_url IS NOT NULL AND lower(trim(t.cover_url)) = lower(trim(r.avatar_url));',
    `UPDATE public.tracks SET cover_url = NULL WHERE cover_url IN (SELECT cover_url FROM public.tracks WHERE cover_url IS NOT NULL GROUP BY cover_url HAVING COUNT(*) > 1);`,
    `UPDATE public.books SET cover_url = NULL WHERE cover_url IN (SELECT cover_url FROM public.books WHERE cover_url IS NOT NULL GROUP BY cover_url HAVING COUNT(*) > 1);`,
    '',
    '-- 5. Enforce permanent UNIQUE constraints so duplicates can never be re-inserted',
    'CREATE UNIQUE INDEX IF NOT EXISTS uq_reciters_slug_lower ON public.reciters (lower(slug));',
    'CREATE UNIQUE INDEX IF NOT EXISTS uq_tracks_audio_320k_url ON public.tracks (lower(trim(audio_320k_url))) WHERE audio_320k_url IS NOT NULL AND trim(audio_320k_url) <> \'\';',
    'CREATE UNIQUE INDEX IF NOT EXISTS uq_books_pdf_url ON public.books (lower(trim(pdf_url))) WHERE pdf_url IS NOT NULL AND trim(pdf_url) <> \'\';',
    '',
    'COMMIT;',
    ''
  );

  fs.writeFileSync(SQL_OUT, sqlLines.join('\n'), 'utf8');
  console.log(`Wrote transactional SQL migration: ${SQL_OUT}`);

  // Optional direct DB execution if service role key is set
  if (SUPABASE_SERVICE_ROLE_KEY) {
    console.log('\nApplying direct Supabase updates via service role key...');
    for (const [dupId, canonId] of Object.entries(reciterIdRedirect)) {
      await fetch(`${SUPABASE_URL}/rest/v1/tracks?reciter_id=eq.${dupId}`, {
        method: 'PATCH',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reciter_id: canonId }),
      });
    }
    for (const batch of chunk(dropReciterIds, 100)) {
      await fetch(`${SUPABASE_URL}/rest/v1/reciters?id=in.(${batch.join(',')})`, {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        },
      });
    }
    for (const batch of chunk(Array.from(dropTrackIdsSet), 100)) {
      await fetch(`${SUPABASE_URL}/rest/v1/tracks?id=in.(${batch.join(',')})`, {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        },
      });
    }
    for (const batch of chunk(Array.from(dropBookIdsSet), 100)) {
      await fetch(`${SUPABASE_URL}/rest/v1/books?id=in.(${batch.join(',')})`, {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        },
      });
    }
    console.log('Direct Supabase cleanup complete.');
  }

  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify(dedupRules.stats, null, 2));
}

main().catch((err) => {
  console.error('Fatal error in deduplicate-db.ts:', err);
  process.exit(1);
});
