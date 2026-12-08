-- Part 1: Clean Sitemap & Fast SSR Views + Indexes for Lawaih Entity SEO
-- Additive & idempotent migration tailored to live Lawaih Postgres schema (tracks, reciters, public_verified_tracks, public_verified_reciters).

-- 1) Clean Indexable Scholars View (zero www-* / scraped-domain / 0-track creators)
CREATE OR REPLACE VIEW public.public_seo_scholars AS
SELECT
  r.id,
  r.slug,
  r.name,
  r.bio,
  r.avatar_url,
  MAX(COALESCE(t.published_at, t.created_at, r.created_at)) AS updated_at,
  COUNT(t.id)::int AS track_count,
  COALESCE(SUM(COALESCE(tr.hot_play_count, 0)), 0)::bigint AS total_plays
FROM public.public_verified_reciters r
JOIN public.public_verified_tracks t
  ON t.reciter_id = r.id
  AND COALESCE(t.is_live_stream, false) = false
LEFT JOIN public.tracks tr ON tr.id = t.id
WHERE r.slug IS NOT NULL
  AND trim(r.slug) <> ''
  AND lower(trim(r.slug)) <> 'unknown'
  AND r.slug !~* '^(www-|www\.|https?://)'
  AND r.slug !~* '\.(com|net|org|info)$'
  AND r.slug !~* '-(com|net|org)$'
  AND COALESCE(trim(r.name), '') <> ''
GROUP BY r.id, r.slug, r.name, r.bio, r.avatar_url
HAVING COUNT(t.id) > 0;

-- 2) Clean Indexable Tracks View (playable verified audio + creator + transcript text)
CREATE OR REPLACE VIEW public.public_seo_tracks AS
SELECT
  pvt.id,
  pvt.title,
  pvt.category_slug,
  pvt.category_name,
  pvt.duration_sec,
  COALESCE(pvt.cover_url, pvt.reciter_avatar_url) AS cover_url,
  COALESCE(NULLIF(trim(pvt.audio_320k_url), ''), NULLIF(trim(pvt.audio_64k_url), '')) AS audio_url,
  pvt.reciter_id AS scholar_id,
  pvt.reciter_name AS scholar_name,
  pvt.reciter_slug AS scholar_slug,
  pvt.lyrics_or_translation AS transcript_text,
  pvt.created_at,
  COALESCE(pvt.published_at, pvt.created_at) AS published_at,
  COALESCE(tr.hot_play_count, 0) AS hot_play_count
FROM public.public_verified_tracks pvt
LEFT JOIN public.tracks tr ON tr.id = pvt.id
WHERE COALESCE(pvt.is_live_stream, false) = false
  AND COALESCE(NULLIF(trim(pvt.audio_320k_url), ''), NULLIF(trim(pvt.audio_64k_url), '')) IS NOT NULL;

-- 3) Official Podcast RSS Feed View (50 most recent verified high-quality audio items)
CREATE OR REPLACE VIEW public.public_podcast_feed_items AS
SELECT
  t.id,
  t.title,
  COALESCE(
    NULLIF(trim(left(t.transcript_text, 400)), ''),
    format('Listen to %s by %s free and ad-free on Lawaih.', t.title, COALESCE(t.scholar_name, 'Lawaih'))
  ) AS description,
  COALESCE(t.scholar_name, 'Lawaih') AS creator_name,
  t.audio_url,
  COALESCE(t.duration_sec, 0) AS duration_sec,
  COALESCE(t.cover_url, 'https://lawaih.zainaxes.com/pwa-512x512.png') AS artwork_url,
  t.published_at
FROM public.public_seo_tracks t
ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC NULLS LAST
LIMIT 50;

-- 4) Covering Indexes for Fast Worker SSR & Sitemap Lookups
CREATE INDEX IF NOT EXISTS idx_reciters_slug_seo
  ON public.reciters (slug);

CREATE INDEX IF NOT EXISTS idx_tracks_category_hot_plays
  ON public.tracks (category_slug, hot_play_count DESC);

CREATE INDEX IF NOT EXISTS idx_tracks_published_created_desc
  ON public.tracks (published_at DESC, created_at DESC);
