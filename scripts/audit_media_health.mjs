#!/usr/bin/env node
/**
 * Lawaih Automated Media & Route Integrity Audit Script (Phase 1.2 & Phase 7)
 *
 * Usage:
 *   node scripts/audit_media_health.mjs [--origin https://lawaih.zainaxes.com] [--limit 50]
 *
 * Checks:
 *   1. Core SEO & API edge routes (/robots.txt, /sitemap.xml, /api/check-update, /api/nonexistent, /nonexistent)
 *   2. Supabase public_verified_books PDFs with `Range: bytes=0-1023` + `%PDF-` magic byte verification
 *   3. Supabase public_verified_tracks audio URLs with `Range: bytes=0-1023` + TTFB measurement
 */

const args = process.argv.slice(2);
const originIdx = args.indexOf('--origin');
const limitIdx = args.indexOf('--limit');
const ORIGIN = originIdx >= 0 && args[originIdx + 1] ? args[originIdx + 1].replace(/\/+$/, '') : 'https://lawaih.zainaxes.com';
const SAMPLE_LIMIT = limitIdx >= 0 && args[limitIdx + 1] ? Number(args[limitIdx + 1]) : 40;

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nnfziizfwyicqfddckyk.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

async function probeRoute(path, expectedStatus, expectedContentType, method = 'GET') {
  const start = Date.now();
  const res = await fetch(`${ORIGIN}${path}`, { method, redirect: 'manual' });
  const ms = Date.now() - start;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const okStatus = res.status === expectedStatus;
  const okCt = !expectedContentType || ct.includes(expectedContentType);
  return { path, method, status: res.status, ct, ms, pass: okStatus && okCt };
}

async function probePdfRange(pdfUrl) {
  const target = `${ORIGIN}/api/media?url=${encodeURIComponent(pdfUrl)}`;
  const start = Date.now();
  try {
    const res = await fetch(target, { headers: { Range: 'bytes=0-1023' } });
    const ms = Date.now() - start;
    const buf = new Uint8Array(await res.arrayBuffer());
    const hasPdfMagic =
      buf.length >= 5 &&
      buf[0] === 0x25 &&
      buf[1] === 0x50 &&
      buf[2] === 0x44 &&
      buf[3] === 0x46 &&
      buf[4] === 0x2d;
    return {
      url: pdfUrl,
      status: res.status,
      hasPdfMagic,
      ms,
      pass: (res.status === 200 || res.status === 206) && hasPdfMagic,
    };
  } catch (err) {
    return { url: pdfUrl, status: 0, hasPdfMagic: false, ms: Date.now() - start, pass: false, error: err.message };
  }
}

async function probeAudioRange(audioUrl) {
  const target = `${ORIGIN}/api/media?url=${encodeURIComponent(audioUrl)}`;
  const start = Date.now();
  try {
    const res = await fetch(target, { headers: { Range: 'bytes=0-1023' } });
    const ms = Date.now() - start;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return {
      url: audioUrl,
      status: res.status,
      ct,
      ms,
      pass: (res.status === 200 || res.status === 206) && (ct.startsWith('audio/') || ct.includes('octet-stream')),
    };
  } catch (err) {
    return { url: audioUrl, status: 0, ct: '', ms: Date.now() - start, pass: false, error: err.message };
  }
}

async function main() {
  console.log(`\n=== Lawaih Media & Edge Route Integrity Audit (${ORIGIN}) ===\n`);

  const routeChecks = await Promise.all([
    probeRoute('/robots.txt', 200, 'text/plain'),
    probeRoute('/sitemap.xml', 200, 'application/xml'),
    probeRoute('/api/check-update', 200, 'application/json'),
    probeRoute('/api/nonexistent-audit', 404, 'application/json'),
    probeRoute('/nonexistent-route-audit-check', 404, 'text/html'),
  ]);

  console.table(routeChecks);

  if (!SUPABASE_KEY) {
    console.log('Set SUPABASE_ANON_KEY to also probe live Supabase book PDFs and audio tracks.');
    return;
  }

  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
  const [booksRes, tracksRes] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/public_verified_books?select=id,title,pdf_url&limit=${SAMPLE_LIMIT}`, { headers }),
    fetch(`${SUPABASE_URL}/rest/v1/public_verified_tracks?select=id,title,audio_320k_url,audio_64k_url&limit=${SAMPLE_LIMIT}`, { headers }),
  ]);

  const books = booksRes.ok ? await booksRes.json() : [];
  const tracks = tracksRes.ok ? await tracksRes.json() : [];

  const brokenBooks = [];
  let passedBooks = 0;
  for (const b of books) {
    if (!b.pdf_url) continue;
    const r = await probePdfRange(b.pdf_url);
    if (r.pass) passedBooks += 1;
    else brokenBooks.push({ id: b.id, title: b.title, status: r.status, hasPdfMagic: r.hasPdfMagic, url: b.pdf_url });
  }

  const brokenTracks = [];
  let passedTracks = 0;
  let totalTtfb = 0;
  for (const t of tracks) {
    const u = t.audio_320k_url || t.audio_64k_url;
    if (!u) continue;
    const r = await probeAudioRange(u);
    totalTtfb += r.ms;
    if (r.pass) passedTracks += 1;
    else brokenTracks.push({ id: t.id, title: t.title, status: r.status, url: u });
  }

  console.log(`\nBooks checked: ${books.length} | Passed: ${passedBooks} | Broken: ${brokenBooks.length}`);
  if (brokenBooks.length > 0) {
    console.log('Broken book IDs (mark status = unavailable):');
    console.table(brokenBooks.slice(0, 20));
  }

  const avgTtfb = tracks.length > 0 ? Math.round(totalTtfb / tracks.length) : 0;
  console.log(`\nAudio checked: ${tracks.length} | Passed: ${passedTracks} | Broken: ${brokenTracks.length} | Avg TTFB: ${avgTtfb}ms`);
  if (brokenTracks.length > 0) {
    console.table(brokenTracks.slice(0, 20));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
