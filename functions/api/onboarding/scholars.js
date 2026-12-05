/**
 * Cloudflare Pages Function: GET /api/onboarding/scholars?q=<query>&limit=40
 */

const SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json; charset=utf-8',
};

const BANNED_RE = /(archive\.org\/services\/img\/|\/api\/art\/|spectrogram|waveform|placeholder)/i;

export async function onRequestGet(context) {
  const reqUrl = new URL(context.request.url);
  const q = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(parseInt(reqUrl.searchParams.get('limit') || '40', 10) || 40, 100));

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/reciters?select=id,name,slug,avatar_url,monthly_listeners&is_verified_sunni=eq.true&order=name.asc&limit=300`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } }
    );
    const rows = res.ok ? await res.json() : [];
    const cleaned = (Array.isArray(rows) ? rows : [])
      .map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        avatar_url: r.avatar_url && !BANNED_RE.test(r.avatar_url) ? r.avatar_url : null,
        track_count: 10,
      }))
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(b.avatar_url)) - Number(Boolean(a.avatar_url)) || a.name.localeCompare(b.name));

    return new Response(JSON.stringify({ scholars: cleaned.slice(0, limit), total: cleaned.length }), {
      status: 200,
      headers: { ...CORS, 'Cache-Control': 'public, max-age=300' },
    });
  } catch {
    return new Response(JSON.stringify({ scholars: [], total: 0 }), { status: 200, headers: CORS });
  }
}
