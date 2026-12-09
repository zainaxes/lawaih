/**
 * Cloudflare Pages Function:
 * GET /api/feed/personalized?scholarIds=...&languages=...&seed=...&exclude=...
 *
 * Returns dynamically rotated personalized tracks and books with private no-store caching
 * so every pull-to-refresh or new session delivers fresh recommendations.
 */
import { corsHeaders, handleOptions } from '../../_cors.js';

const SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function seededHash(seed, id) {
  const str = `${seed}:${id}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function rotateWithSeed(items, seed, excludeSet, limit) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const fresh = [];
  const seen = [];
  for (const item of items) {
    if (!item || !item.id) continue;
    if (excludeSet.has(String(item.id))) seen.push(item);
    else fresh.push(item);
  }
  const sortBySeed = (arr) =>
    [...arr].sort((a, b) => {
      const aScore = (a.is_featured ? 0.25 : 0) + seededHash(seed, String(a.id));
      const bScore = (b.is_featured ? 0.25 : 0) + seededHash(seed, String(b.id));
      return bScore - aScore;
    });
  return [...sortBySeed(fresh), ...sortBySeed(seen)].slice(0, limit);
}

export async function onRequestOptions(context) {
  return handleOptions(context.request);
}

export async function onRequestGet(context) {
  const reqUrl = new URL(context.request.url);
  const scholarIds = (reqUrl.searchParams.get('scholarIds') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const languages = (reqUrl.searchParams.get('languages') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const excludeIds = (reqUrl.searchParams.get('exclude') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 60);
  const seed =
    (reqUrl.searchParams.get('seed') || '').trim() ||
    `${Date.now()}-${Math.floor(Math.random() * 100000)}`;

  const excludeSet = new Set(excludeIds);
  const uuids = scholarIds.filter((id) => UUID_RE.test(id)).slice(0, 25);
  const safeLangs = languages.map((l) => l.replace(/[^a-zA-Z]/g, '')).filter(Boolean);

  const headers = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` };
  const tracksEndpoint =
    uuids.length > 0
      ? `public_verified_tracks?select=*&reciter_id=in.(${uuids.join(',')})&order=is_featured.desc,created_at.desc&limit=64`
      : 'public_verified_tracks?select=*&order=is_featured.desc,created_at.desc&limit=64';
  const booksEndpoint =
    safeLangs.length > 0
      ? `public_verified_books?select=*&language=in.(${safeLangs.join(',')})&order=is_featured.desc,created_at.desc&limit=40`
      : 'public_verified_books?select=*&order=is_featured.desc,created_at.desc&limit=40';

  const baseHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store, max-age=0',
    ...corsHeaders(context.request),
  };

  try {
    const [tRes, bRes] = await Promise.all([
      fetch(`${SUPABASE_URL}/rest/v1/${tracksEndpoint}`, { headers }),
      fetch(`${SUPABASE_URL}/rest/v1/${booksEndpoint}`, { headers }),
    ]);
    const [tracks, books] = await Promise.all([
      tRes.ok ? tRes.json() : [],
      bRes.ok ? bRes.json() : [],
    ]);
    const rotatedTracks = rotateWithSeed(tracks, seed, excludeSet, 24);
    const rotatedBooks = rotateWithSeed(books, seed, excludeSet, 16);

    return new Response(
      JSON.stringify({
        seed,
        scholarIds,
        languages,
        pickedForYouTracks: rotatedTracks,
        pickedForYouBooks: rotatedBooks,
      }),
      { status: 200, headers: baseHeaders }
    );
  } catch {
    return new Response(
      JSON.stringify({
        seed,
        scholarIds,
        languages,
        pickedForYouTracks: [],
        pickedForYouBooks: [],
      }),
      { status: 200, headers: baseHeaders }
    );
  }
}
