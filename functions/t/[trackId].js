/**
 * Cloudflare Pages Function: Dynamic OpenGraph & Twitter Meta Tags for Viral Deep-Links
 * Route: /t/:trackId?t=<startSec>&clip=1
 *
 * Serves rich WhatsApp Status, Instagram, iMessage, and X link previews opening directly
 * at the shared Ayah / second inside Lawaih.
 */

import { injectSeoHtml } from '../middleware/seoSsr.js';

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  let description =
    'Stream verified Ahl-us-Sunnah Quran Tilawat, Bayans, Naat Sharif & Kutub with synced word-by-word Mushaf.';
  let imageUrl = 'https://lawaih.zainaxes.com/og-image.png';
  let trackFound = false;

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
          trackFound = true;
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

  const canonicalTrackUrl = UUID_RE.test(rawTrackId)
    ? `https://lawaih.zainaxes.com/track/${encodeURIComponent(rawTrackId)}`
    : null;
  const spaRes = next ? await next() : null;
  const baseHtml =
    spaRes && spaRes.ok
      ? await spaRes.text()
      : '<!DOCTYPE html><html><head><title></title></head><body><div id="root"></div></body></html>';

  // /t/:trackId is a timestamped share link; keep rich social preview tags while marking noindex
  // and pointing canonical to /track/:trackId so Google never duplicates the track URL.
  let html = injectSeoHtml(baseHtml, {
    status: trackFound || !UUID_RE.test(rawTrackId) ? 200 : 404,
    title,
    description,
    canonical: null,
    noindex: true,
    ogType: 'music.song',
    ogImage: imageUrl,
    jsonLd: null,
  });

  if (canonicalTrackUrl) {
    html = html.replace(
      /<\/head>/i,
      `    <link rel="canonical" href="${canonicalTrackUrl}" />\n    <meta property="og:url" content="${canonicalTrackUrl}" />\n  </head>`
    );
  }

  return new Response(html, {
    status: UUID_RE.test(rawTrackId) && !trackFound ? 404 : 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Robots-Tag': 'noindex, follow',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}
