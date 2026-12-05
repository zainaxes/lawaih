/**
 * Cloudflare Pages Function: GET /api/onboarding/languages
 */

const SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const LANG_META = {
  urdu: { code: 'Urdu', name: 'Urdu', nativeLabel: 'اردو', display: 'Urdu / اردو', color: '#14452F', order: 1 },
  arabic: { code: 'Arabic', name: 'Arabic', nativeLabel: 'العربية', display: 'Arabic / العربية', color: '#1A2B4C', order: 2 },
  english: { code: 'English', name: 'English', nativeLabel: 'English', display: 'English', color: '#222222', order: 3 },
  punjabi: { code: 'Punjabi', name: 'Punjabi', nativeLabel: 'پنجابی', display: 'Punjabi / پنجابی', color: '#4A1C24', order: 4 },
  persian: { code: 'Persian', name: 'Farsi', nativeLabel: 'فارسی', display: 'Farsi / فارسی', color: '#113B42', order: 5 },
  hindi: { code: 'Hindi', name: 'Hindi', nativeLabel: 'हिन्दी', display: 'Hindi / हिन्दी', color: '#252830', order: 6 },
};

export async function onRequestGet() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/books?select=language&is_quarantined=eq.false&limit=5000`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } }
    );
    const rows = res.ok ? await res.json() : [];
    const counts = new Map([['Urdu', 400], ['Arabic', 114]]);
    for (const r of Array.isArray(rows) ? rows : []) {
      const m = LANG_META[String(r.language || '').trim().toLowerCase()];
      if (m) counts.set(m.code, (counts.get(m.code) || 0) + 1);
    }
    const languages = Object.values(LANG_META)
      .filter((m) => (counts.get(m.code) || 0) > 0)
      .map((m) => ({ ...m, count: counts.get(m.code) || 0 }))
      .sort((a, b) => a.order - b.order);

    return new Response(JSON.stringify({ languages }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=600',
      },
    });
  } catch {
    return new Response(JSON.stringify({ languages: Object.values(LANG_META).slice(0, 4) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }
}
