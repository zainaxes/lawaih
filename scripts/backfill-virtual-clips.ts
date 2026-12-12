#!/usr/bin/env npx tsx
/**
 * Idempotent One-Time Backfill Script for Tafarrus Virtual Auto-Clipping Engine.
 *
 * Scans all existing tracks in Supabase `public.tracks`, generates ~45s virtual clip rows
 * (using word/line timestamps when available in `track_lyrics`), and upserts them into
 * `public.clips` with ON CONFLICT (source_id, part_number) DO NOTHING / merge-duplicates.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/backfill-virtual-clips.ts [--dry-run] [--limit=500]
 */

import { sliceTrackIntoVirtualClips } from '../shared/virtualClipsEngine.js';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DRY_RUN = process.argv.includes('--dry-run');
const LIMIT_ARG = process.argv.find((a) => a.startsWith('--limit='));
const MAX_TRACKS = LIMIT_ARG ? Math.max(1, Number(LIMIT_ARG.split('=')[1]) || 10000) : 10000;
const PAGE_SIZE = 100;
const UPSERT_BATCH_SIZE = 200;

function supabaseHeaders(): Record<string, string> {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    'Content-Type': 'application/json',
  };
}

async function fetchTrackBatch(offset: number, limit: number): Promise<any[]> {
  const url = `${SUPABASE_URL}/rest/v1/tracks?select=id,title,audio_320k_url,audio_64k_url,video_url,duration_sec,category_slug,media_type,created_at&order=created_at.desc&offset=${offset}&limit=${limit}`;
  const res = await fetch(url, { headers: supabaseHeaders() });
  if (!res.ok) {
    throw new Error(`Failed to fetch tracks batch (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

async function fetchLyricsLinesForTracks(trackIds: string[]): Promise<Map<string, any[]>> {
  const map = new Map<string, any[]>();
  if (!trackIds.length) return map;
  const inClause = trackIds.map((id) => `"${String(id).replace(/"/g, '')}"`).join(',');
  const url = `${SUPABASE_URL}/rest/v1/track_lyrics?select=track_id,lines&track_id=in.(${encodeURIComponent(inClause)})`;
  try {
    const res = await fetch(url, { headers: supabaseHeaders() });
    if (!res.ok) return map;
    const rows = await res.json();
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (r?.track_id && Array.isArray(r?.lines)) {
          map.set(String(r.track_id), r.lines);
        }
      }
    }
  } catch {
    // Lyrics are optional — fallback cleanly to ~45s slicing
  }
  return map;
}

async function upsertClipsBatch(rows: any[]): Promise<void> {
  if (!rows.length || DRY_RUN) return;
  const url = `${SUPABASE_URL}/rest/v1/clips?on_conflict=source_id,part_number`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      ...supabaseHeaders(),
      Prefer: 'resolution=ignore-duplicates,return=minimal',
    },
    body: JSON.stringify(rows),
  });
  if (!res.ok) {
    throw new Error(`Failed to upsert clips batch (${res.status}): ${await res.text()}`);
  }
}

async function main() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.');
    process.exit(1);
  }

  let offset = 0;
  let totalTracks = 0;
  let totalClips = 0;
  const pendingRows: any[] = [];

  console.log(`[backfill-virtual-clips] Starting ${DRY_RUN ? '(DRY RUN) ' : ''}backfill (max ${MAX_TRACKS} tracks)...`);

  while (totalTracks < MAX_TRACKS) {
    const batch = await fetchTrackBatch(offset, Math.min(PAGE_SIZE, MAX_TRACKS - totalTracks));
    if (!batch.length) break;

    const lyricsMap = await fetchLyricsLinesForTracks(batch.map((t) => String(t.id)));

    for (const track of batch) {
      const lyricsLines = lyricsMap.get(String(track.id)) || [];
      const clips = sliceTrackIntoVirtualClips(track, { lyricsLines });
      for (const clip of clips) {
        pendingRows.push(clip);
        totalClips += 1;
      }

      if (pendingRows.length >= UPSERT_BATCH_SIZE) {
        const chunk = pendingRows.splice(0, UPSERT_BATCH_SIZE);
        await upsertClipsBatch(chunk);
      }
    }

    totalTracks += batch.length;
    offset += batch.length;
    if (batch.length < PAGE_SIZE) break;
  }

  if (pendingRows.length > 0) {
    await upsertClipsBatch(pendingRows);
  }

  console.log(
    `[backfill-virtual-clips] Done. Processed ${totalTracks} tracks -> ${totalClips} virtual clips ${DRY_RUN ? '(dry-run, not written)' : 'upserted idempotently'}.`
  );
}

main().catch((err) => {
  console.error('[backfill-virtual-clips] Fatal error:', err);
  process.exit(1);
});
