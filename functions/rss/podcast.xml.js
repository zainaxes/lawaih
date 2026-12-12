/**
 * Cloudflare Pages Function: GET /rss/podcast.xml
 * Official Podcast RSS feed compliant with Apple Podcasts, Spotify, and Google/YouTube Podcasts.
 */

const SITE_URL = 'https://taffarus.com';
const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const CANONICAL_DESC =
  'Taffarus is an Islamic knowledge and media platform founded in 2026 by Zain Ul Abidin under ZainAxes, headquartered in Layyah, Pakistan. Built to serve as a single reliable reference for Muslims worldwide, Taffarus brings together authentic Islamic audio, Quran, books, and scholarly media in one ad-free place.';

function xmlEscape(str = '') {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatRssDuration(seconds) {
  const sec = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function fetchFeedItems(env) {
  const base = (env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL;
  const key = (env && env.SUPABASE_ANON_KEY) || DEFAULT_SUPABASE_ANON_KEY;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' };

  try {
    const viewRes = await fetch(`${base}/rest/v1/public_podcast_feed_items?select=*`, { headers });
    if (viewRes.ok) {
      const rows = await viewRes.json();
      if (Array.isArray(rows) && rows.length > 0) return rows;
    }
  } catch {
    // fallback below
  }

  try {
    const trRes = await fetch(
      `${base}/rest/v1/public_verified_tracks?select=id,title,reciter_name,duration_sec,audio_320k_url,audio_64k_url,cover_url,reciter_avatar_url,lyrics_or_translation,published_at,created_at&is_live_stream=is.false&order=created_at.desc&limit=50`,
      { headers }
    );
    if (!trRes.ok) return [];
    const rows = await trRes.json();
    return (Array.isArray(rows) ? rows : [])
      .map((r) => ({
        id: r.id,
        title: r.title,
        creator_name: r.reciter_name || 'Taffarus',
        description:
          (r.lyrics_or_translation && String(r.lyrics_or_translation).slice(0, 400).trim()) ||
          `Listen to ${r.title} by ${r.reciter_name || 'Taffarus'} free and ad-free on Taffarus.`,
        audio_url: r.audio_320k_url || r.audio_64k_url || '',
        duration_sec: r.duration_sec || 0,
        artwork_url: r.cover_url || r.reciter_avatar_url || `${SITE_URL}/pwa-512x512.png`,
        published_at: r.published_at || r.created_at,
      }))
      .filter((x) => Boolean(x.audio_url));
  } catch {
    return [];
  }
}

export async function onRequestGet(context) {
  const { env } = context;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`${SITE_URL}/__podcast_rss_v1`, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch {
      // ignore cache errors
    }
  }

  const items = await fetchFeedItems(env);
  const nowRfc = new Date().toUTCString();

  const itemsXml = items
    .map((item) => {
      const link = `${SITE_URL}/track/${encodeURIComponent(item.id)}`;
      const pubDate = item.published_at ? new Date(item.published_at).toUTCString() : nowRfc;
      return `    <item>
      <title>${xmlEscape(item.title)}</title>
      <link>${xmlEscape(link)}</link>
      <guid isPermaLink="true">${xmlEscape(link)}</guid>
      <pubDate>${xmlEscape(pubDate)}</pubDate>
      <description>${xmlEscape(item.description)}</description>
      <itunes:author>${xmlEscape(item.creator_name || 'Taffarus')}</itunes:author>
      <itunes:summary>${xmlEscape(item.description)}</itunes:summary>
      <itunes:duration>${formatRssDuration(item.duration_sec)}</itunes:duration>
      <itunes:image href="${xmlEscape(item.artwork_url || `${SITE_URL}/pwa-512x512.png`)}" />
      <enclosure url="${xmlEscape(item.audio_url)}" type="audio/mpeg" length="0" />
    </item>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Taffarus</title>
    <link>${SITE_URL}/</link>
    <atom:link href="${SITE_URL}/rss/podcast.xml" rel="self" type="application/rss+xml" />
    <language>en</language>
    <copyright>Taffarus (ZainAxes)</copyright>
    <author>Taffarus (ZainAxes)</author>
    <description>${xmlEscape(CANONICAL_DESC)}</description>
    <itunes:author>Taffarus (ZainAxes)</itunes:author>
    <itunes:summary>${xmlEscape(CANONICAL_DESC)}</itunes:summary>
    <itunes:explicit>false</itunes:explicit>
    <itunes:category text="Religion &amp; Spirituality">
      <itunes:category text="Islam" />
    </itunes:category>
    <itunes:image href="${SITE_URL}/pwa-512x512.png" />
    <lastBuildDate>${xmlEscape(nowRfc)}</lastBuildDate>
${itemsXml}
  </channel>
</rss>
`;

  const response = new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=1800, max-age=1800',
      'X-Content-Type-Options': 'nosniff',
    },
  });

  if (cache && typeof context.waitUntil === 'function') {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

export async function onRequestHead(context) {
  const res = await onRequestGet(context);
  return new Response(null, { status: res.status, headers: res.headers });
}
