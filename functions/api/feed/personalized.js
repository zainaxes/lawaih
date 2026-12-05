/**
 * Cloudflare Pages Function: GET /api/feed/personalized?scholarIds=...&languages=...
 */

const SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function onRequestGet(context) {
  const reqUrl = new URL(context.request.url);
  const scholarIds = (reqUrl.searchParams.get('scholarIds') || '').split(',').map((s) => s.trim()).filter(Boolean);
  const languages = (reqUrl.searchParams.get('languages') || '').split(',').map((s) => s.trim()).filter(Boolean);
  const uuids = scholarIds.filter((id) => UUID_RE.test(id)).slice(0, 25);
  const safeLangs = languages.map((l) => l.replace(/[^a-zA-Z]/g, '')).filter(Boolean);

  const headers = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` };
  const tracksEndpoint =
    uuids.length > 0
      ? `public_verified_tracks?select=*&reciter_id=in.(${uuids.join(',')})&order=is_featured.desc,created_at.desc&limit=30`
      : 'public_verified_tracks?select=*&order=is_featured.desc,created_at.desc&limit=24';
  const booksEndpoint =
    safeLangs.length > 0
      ? `public_verified_books?select=*&language=in.(${safeLangs.join(',')})&order=is_featured.desc,created_at.desc&limit=20`
      : 'public_verified_books?select=*&order=is_featured.desc,created_at.desc&limit=20';

  try {
    const [tRes, bRes] = await Promise.all([
      fetch(`${SUPABASE_URL}/rest/v1/${tracksEndpoint}`, { headers }),
      fetch(`${SUPABASE_URL}/rest/v1/${booksEndpoint}`, { headers }),
    ]);
    const [tracks, books] = await Promise.all([
      tRes.ok ? tRes.json() : [],
      bRes.ok ? bRes.json() : [],
    ]);
    return new Response(
      JSON.stringify({
        scholarIds,
        languages,
        pickedForYouTracks: Array.isArray(tracks) ? tracks.slice(0, 24) : [],
        pickedForYouBooks: Array.isArray(books) ? books.slice(0, 16) : [],
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=120',
        },
      }
    );
  } catch {
    return new Response(
      JSON.stringify({ scholarIds, languages, pickedForYouTracks: [], pickedForYouBooks: [] }),
      { status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } }
    );
  }
}
