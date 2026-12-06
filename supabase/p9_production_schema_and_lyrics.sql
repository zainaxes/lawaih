-- Migration: Production Hardening, Status Lifecycle, Track Lyrics & Security Advisors Fix

-- 1. Add status lifecycle & scholarly review metadata to books and tracks
ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS http_status INTEGER,
  ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS needs_scholarly_review BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS scholarly_review_note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'books_status_check') THEN
    ALTER TABLE public.books
      ADD CONSTRAINT books_status_check CHECK (status IN ('active', 'unavailable', 'quarantined'));
  END IF;
END $$;

UPDATE public.books SET status = 'quarantined' WHERE is_quarantined = true AND status = 'active';

ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS http_status INTEGER,
  ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS needs_scholarly_review BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS scholarly_review_note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tracks_status_check') THEN
    ALTER TABLE public.tracks
      ADD CONSTRAINT tracks_status_check CHECK (status IN ('active', 'unavailable', 'quarantined'));
  END IF;
END $$;

UPDATE public.tracks SET status = 'quarantined' WHERE is_quarantined = true AND status = 'active';

CREATE OR REPLACE FUNCTION public.sync_status_quarantine()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_quarantined = true AND NEW.status = 'active' THEN
      NEW.status := 'quarantined';
    ELSIF NEW.status = 'quarantined' THEN
      NEW.is_quarantined := true;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.is_quarantined := (NEW.status = 'quarantined');
  ELSIF NEW.is_quarantined IS DISTINCT FROM OLD.is_quarantined THEN
    IF NEW.is_quarantined = true THEN
      NEW.status := 'quarantined';
    ELSIF OLD.status = 'quarantined' THEN
      NEW.status := 'active';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_books_sync_status ON public.books;
CREATE TRIGGER trg_books_sync_status
  BEFORE INSERT OR UPDATE ON public.books
  FOR EACH ROW EXECUTE FUNCTION public.sync_status_quarantine();

DROP TRIGGER IF EXISTS trg_tracks_sync_status ON public.tracks;
CREATE TRIGGER trg_tracks_sync_status
  BEFORE INSERT OR UPDATE ON public.tracks
  FOR EACH ROW EXECUTE FUNCTION public.sync_status_quarantine();

-- 2. Dedicated Naat Sharif & Kalam track_lyrics table
CREATE TABLE IF NOT EXISTS public.track_lyrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID REFERENCES public.tracks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  normalized_title TEXT NOT NULL,
  poet_name TEXT,
  language TEXT NOT NULL DEFAULT 'ur' CHECK (language IN ('ur', 'ar', 'en', 'hi', 'fa')),
  is_rtl BOOLEAN NOT NULL DEFAULT true,
  has_timestamps BOOLEAN NOT NULL DEFAULT false,
  stanzas JSONB NOT NULL DEFAULT '[]'::jsonb,
  lrc_raw TEXT,
  plain_text TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'curated',
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  needs_scholarly_review BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_track_lyrics_track_lang
  ON public.track_lyrics (track_id, language) WHERE track_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_track_lyrics_norm_title
  ON public.track_lyrics (normalized_title);

ALTER TABLE public.track_lyrics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read verified track_lyrics" ON public.track_lyrics;
CREATE POLICY "Public read verified track_lyrics"
  ON public.track_lyrics FOR SELECT
  USING (is_verified_sunni = true);

-- 3. Move pg_trgm extension into dedicated extensions schema
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO public, anon, authenticated, service_role;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm' AND n.nspname = 'public'
  ) THEN
    ALTER EXTENSION pg_trgm SET SCHEMA extensions;
  END IF;
END $$;

-- 4. Missing FK and active status indexes
CREATE INDEX IF NOT EXISTS idx_books_active_status ON public.books (status) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_tracks_active_status ON public.tracks (status) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_books_related_track_id ON public.books (related_track_id) WHERE related_track_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tracks_related_book_id ON public.tracks (related_book_id) WHERE related_book_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_content_reports_track_id ON public.content_reports (track_id) WHERE track_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_remote_rss_feeds_default_category_id ON public.remote_rss_feeds (default_category_id);

-- 5. Tighten RLS policies cleanly
DROP POLICY IF EXISTS "Public read books" ON public.books;
CREATE POLICY "Public read books"
  ON public.books FOR SELECT
  USING (
    status = 'active'
    AND is_quarantined = false
    AND is_verified_sunni = true
    AND NOT EXISTS (
      SELECT 1 FROM public.moderation_rules mr
      WHERE mr.is_active = true
        AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
        AND (
          lower(books.title) LIKE '%' || mr.pattern || '%'
          OR lower(COALESCE(books.description, '')) LIKE '%' || mr.pattern || '%'
        )
    )
  );

DROP POLICY IF EXISTS "Public read tracks" ON public.tracks;
CREATE POLICY "Public read tracks"
  ON public.tracks FOR SELECT
  USING (
    status = 'active'
    AND is_quarantined = false
    AND NOT EXISTS (
      SELECT 1 FROM public.moderation_rules mr
      WHERE mr.is_active = true
        AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
        AND (
          lower(tracks.title) LIKE '%' || mr.pattern || '%'
          OR lower(tracks.album_or_collection) LIKE '%' || mr.pattern || '%'
          OR lower(array_to_string(tracks.genre_tags, ' ')) LIKE '%' || mr.pattern || '%'
        )
    )
  );

DROP POLICY IF EXISTS "Public insert content_reports" ON public.content_reports;
CREATE POLICY "Public insert content_reports"
  ON public.content_reports FOR INSERT
  WITH CHECK (
    reason IS NOT NULL
    AND char_length(trim(reason)) BETWEEN 3 AND 200
    AND status = 'pending'
  );

-- 6. Rebuild all 5 public_verified_* views with SECURITY INVOKER and status='active'
CREATE OR REPLACE VIEW public.public_verified_reciters
WITH (security_invoker = true) AS
SELECT
  id, name, slug, bio, avatar_url, banner_url,
  verified_badge, monthly_listeners_display, created_at, is_verified_sunni
FROM public.reciters r
WHERE NOT EXISTS (
  SELECT 1 FROM public.moderation_rules mr
  WHERE mr.is_active = true
    AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD')
    AND lower(r.name) LIKE '%' || mr.pattern || '%'
);

CREATE OR REPLACE VIEW public.public_verified_authors
WITH (security_invoker = true) AS
SELECT
  id, name, slug, era, bio, avatar_url, is_verified_sunni, created_at
FROM public.authors a
WHERE is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD')
      AND lower(a.name) LIKE '%' || mr.pattern || '%'
  );

CREATE OR REPLACE VIEW public.public_verified_live_streams
WITH (security_invoker = true) AS
SELECT
  id, slug, title, subtitle, stream_url, cover_url,
  category, is_verified_sunni, is_active, sort_order, created_at
FROM public.live_streams
WHERE is_active = true AND is_verified_sunni = true
ORDER BY sort_order;

CREATE OR REPLACE VIEW public.public_verified_tracks
WITH (security_invoker = true) AS
SELECT
  t.id, t.external_id, t.title, t.reciter_id, t.category_id,
  t.genre_tags, t.album_or_collection, t.cover_url,
  t.audio_64k_url, t.audio_320k_url, t.video_480p_url, t.video_720p_url,
  t.duration_sec, t.lyrics_or_translation, t.is_featured, t.created_at,
  t.is_verified_sunni, t.is_quarantined, t.related_book_id, t.is_verified_partner,
  r.name AS reciter_name, r.slug AS reciter_slug, r.avatar_url AS reciter_avatar_url,
  r.verified_badge AS reciter_verified, r.monthly_listeners_display AS reciter_listeners,
  c.name AS category_name, c.slug AS category_slug
FROM public.tracks t
JOIN public.reciters r ON r.id = t.reciter_id
JOIN public.categories c ON c.id = t.category_id
WHERE t.status = 'active'
  AND t.is_quarantined = false
  AND c.is_active = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
      AND (
        lower(t.title) LIKE '%' || mr.pattern || '%'
        OR lower(r.name) LIKE '%' || mr.pattern || '%'
        OR lower(t.album_or_collection) LIKE '%' || mr.pattern || '%'
      )
  );

CREATE OR REPLACE VIEW public.public_verified_books
WITH (security_invoker = true) AS
SELECT
  b.id, b.external_id, b.title, b.author_id, b.language, b.category,
  b.cover_url, b.pdf_url, b.epub_or_text_url, b.page_count, b.file_size_mb,
  b.description, b.is_featured, b.is_verified_sunni, b.is_quarantined,
  b.created_at, b.related_track_id, b.is_verified_partner,
  a.name AS author_name, a.slug AS author_slug, a.era AS author_era, a.avatar_url AS author_avatar_url
FROM public.books b
JOIN public.authors a ON a.id = b.author_id
WHERE b.status = 'active'
  AND b.is_quarantined = false
  AND b.is_verified_sunni = true
  AND a.is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
      AND (
        lower(b.title) LIKE '%' || mr.pattern || '%'
        OR lower(a.name) LIKE '%' || mr.pattern || '%'
        OR lower(COALESCE(b.description, '')) LIKE '%' || mr.pattern || '%'
      )
  );

-- 7. Pin search_path on search_tracks_paginated & add paginated search_books_paginated
CREATE OR REPLACE FUNCTION public.search_tracks_paginated(
  p_query TEXT DEFAULT '',
  p_category_slug TEXT DEFAULT NULL,
  p_reciter_id UUID DEFAULT NULL,
  p_limit INTEGER DEFAULT 30,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE(
  id UUID, title TEXT, reciter_id UUID, category_id UUID, genre_tags TEXT[],
  album_or_collection TEXT, cover_url TEXT, audio_64k_url TEXT, audio_320k_url TEXT,
  video_480p_url TEXT, video_720p_url TEXT, duration_sec INTEGER,
  lyrics_or_translation TEXT, is_featured BOOLEAN, is_verified_sunni BOOLEAN,
  created_at TIMESTAMPTZ, reciter_name TEXT, reciter_slug TEXT,
  reciter_avatar_url TEXT, reciter_verified BOOLEAN, category_name TEXT, category_slug TEXT
)
LANGUAGE sql
STABLE
SET search_path = public, extensions
AS $$
  SELECT
    t.id, t.title, t.reciter_id, t.category_id, t.genre_tags,
    t.album_or_collection, t.cover_url, t.audio_64k_url, t.audio_320k_url,
    t.video_480p_url, t.video_720p_url, t.duration_sec,
    t.lyrics_or_translation, t.is_featured, t.is_verified_sunni,
    t.created_at, r.name AS reciter_name, r.slug AS reciter_slug,
    r.avatar_url AS reciter_avatar_url, r.verified_badge AS reciter_verified,
    c.name AS category_name, c.slug AS category_slug
  FROM public.tracks t
  JOIN public.reciters r ON r.id = t.reciter_id
  JOIN public.categories c ON c.id = t.category_id
  WHERE t.status = 'active'
    AND t.is_quarantined = false
    AND c.is_active = true
    AND (p_category_slug IS NULL OR p_category_slug = 'all' OR c.slug = p_category_slug)
    AND (p_reciter_id IS NULL OR t.reciter_id = p_reciter_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.moderation_rules mr
      WHERE mr.is_active = true
        AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
        AND (
          lower(t.title) LIKE '%' || mr.pattern || '%'
          OR lower(r.name) LIKE '%' || mr.pattern || '%'
          OR lower(t.album_or_collection) LIKE '%' || mr.pattern || '%'
        )
    )
    AND (
      coalesce(trim(p_query), '') = ''
      OR t.title ILIKE '%' || trim(p_query) || '%'
      OR t.album_or_collection ILIKE '%' || trim(p_query) || '%'
      OR r.name ILIKE '%' || trim(p_query) || '%'
      OR similarity(t.title, trim(p_query)) > 0.18
      OR similarity(r.name, trim(p_query)) > 0.22
    )
  ORDER BY
    CASE WHEN coalesce(trim(p_query), '') = '' THEN 0
         ELSE greatest(similarity(t.title, trim(p_query)), similarity(r.name, trim(p_query)))
    END DESC,
    t.is_featured DESC,
    t.created_at DESC
  LIMIT greatest(1, least(p_limit, 100))
  OFFSET greatest(0, p_offset);
$$;

CREATE OR REPLACE FUNCTION public.search_books_paginated(
  p_query TEXT DEFAULT '',
  p_language TEXT DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 30,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE(
  id UUID, title TEXT, author_id UUID, language TEXT, category TEXT,
  cover_url TEXT, pdf_url TEXT, page_count INTEGER, file_size_mb NUMERIC,
  description TEXT, is_featured BOOLEAN, is_verified_sunni BOOLEAN,
  created_at TIMESTAMPTZ, author_name TEXT, author_slug TEXT, author_era TEXT
)
LANGUAGE sql
STABLE
SET search_path = public, extensions
AS $$
  SELECT
    b.id, b.title, b.author_id, b.language, b.category,
    b.cover_url, b.pdf_url, b.page_count, b.file_size_mb,
    b.description, b.is_featured, b.is_verified_sunni,
    b.created_at, a.name AS author_name, a.slug AS author_slug, a.era AS author_era
  FROM public.books b
  JOIN public.authors a ON a.id = b.author_id
  WHERE b.status = 'active'
    AND b.is_quarantined = false
    AND b.is_verified_sunni = true
    AND a.is_verified_sunni = true
    AND (p_language IS NULL OR p_language = 'all' OR b.language ILIKE '%' || p_language || '%')
    AND (p_category IS NULL OR p_category = 'all' OR b.category ILIKE '%' || p_category || '%')
    AND (
      coalesce(trim(p_query), '') = ''
      OR b.title ILIKE '%' || trim(p_query) || '%'
      OR a.name ILIKE '%' || trim(p_query) || '%'
      OR similarity(b.title, trim(p_query)) > 0.18
      OR similarity(a.name, trim(p_query)) > 0.22
    )
  ORDER BY
    CASE WHEN coalesce(trim(p_query), '') = '' THEN 0
         ELSE greatest(similarity(b.title, trim(p_query)), similarity(a.name, trim(p_query)))
    END DESC,
    b.is_featured DESC,
    b.created_at DESC
  LIMIT greatest(1, least(p_limit, 100))
  OFFSET greatest(0, p_offset);
$$;

GRANT EXECUTE ON FUNCTION public.search_tracks_paginated(TEXT, TEXT, UUID, INTEGER, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_books_paginated(TEXT, TEXT, TEXT, INTEGER, INTEGER) TO anon, authenticated;
