/**
 * Cloudflare Pages Function: Dynamic OpenGraph & Twitter Meta Tags for Viral Deep-Links
 * Route: /t/:trackId?t=<startSec>&clip=1
 *
 * Serves rich WhatsApp Status, Instagram, iMessage, and X link previews opening directly
 * at the shared Ayah / second inside Lawaih.
 */

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function escapeHtml(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSecLabel(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

export async function onRequestGet(context) {
  const { request, env, params, next } = context;
  const reqUrl = new URL(request.url);
  const rawTrackId = String(params?.trackId || '').trim();
  const startSec = Math.max(0, Number.parseInt(reqUrl.searchParams.get('t') || '0', 10) || 0);
  const isClip = reqUrl.searchParams.get('clip') === '1';

  let title = 'Listen on Lawaih — Free Ad-Free Islamic Audio';
  let description = 'Stream verified Ahl-us-Sunnah Quran Tilawat, Bayans, Naat Sharif & Kutub with synced word-by-word Mushaf.';
  let imageUrl = 'https://lawaih.zainaxes.com/logo-mark.png';

  if (UUID_RE.test(rawTrackId)) {
    const sbUrl = (env?.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, '');
    const sbKey = env?.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
    try {
      const res = await fetch(
        `${sbUrl}/rest/v1/public_verified_tracks?id=eq.${encodeURIComponent(rawTrackId)}&select=id,title,reciter_name,category_slug,cover_url,reciter_avatar_url&limit=1`,
        {
          headers: {
            apikey: sbKey,
            Authorization: `Bearer ${sbKey}`,
          },
        }
      );
      if (res.ok) {
        const rows = await res.json();
        const track = Array.isArray(rows) ? rows[0] : null;
        if (track) {
          const reciter = track.reciter_name || 'Verified Sunni Scholar';
          const timeSuffix = startSec > 0 ? ` (${formatSecLabel(startSec)})` : '';
          title = `${track.title} — ${reciter}${timeSuffix} | Lawaih`;
          description = isClip
            ? `Listen to this highlighted moment from ${track.title} by ${reciter} with synced Mushaf & zero ads on Lawaih.`
            : `Listen to ${track.title} by ${reciter} — 100% free and ad-free on Lawaih.`;
          const rawArt = track.cover_url || track.reciter_avatar_url;
          if (rawArt && /^https?:\/\//i.test(rawArt)) {
            imageUrl = `https://lawaih.zainaxes.com/api/img?url=${encodeURIComponent(rawArt)}`;
          }
        }
      }
    } catch {
      // Keep clean default OG tags
    }
  }

  const canonical = `https://lawaih.zainaxes.com/t/${encodeURIComponent(rawTrackId)}${startSec > 0 ? `?t=${startSec}${isClip ? '&clip=1' : ''}` : ''}`;
  const spaRes = next ? await next() : null;
  let html = spaRes && spaRes.ok ? await spaRes.text() : '<!DOCTYPE html><html><head></head><body></body></html>';

  const ogTags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    `<meta property="og:type" content="music.song" />`,
    `<meta property="og:site_name" content="Lawaih" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${escapeHtml(imageUrl)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />`,
  ].join('\n');

  html = html.replace(/<title>[\s\S]*?<\/title>/i, '');
  html = html.replace(/<\/head>/i, `${ogTags}\n</head>`);

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}
