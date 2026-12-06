-- Migration p10: Eliminate O(N*M) RLS/View Moderation Scans -> Trigger-Backed Pre-Quarantine + Partial Covering Indexes
-- Fixes PostgreSQL 57014 statement timeouts on public_verified_tracks & public_verified_books for anon/PostgREST

CREATE OR REPLACE FUNCTION public.violates_moderation_rules(
  p_title TEXT,
  p_secondary TEXT DEFAULT '',
  p_tags TEXT DEFAULT '',
  p_include_source_tag BOOLEAN DEFAULT true
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND (
        mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD')
        OR (p_include_source_tag AND mr.rule_type = 'BLOCK_SOURCE_TAG')
      )
      AND (
        lower(coalesce(p_title, '')) LIKE '%' || lower(mr.pattern) || '%'
        OR lower(coalesce(p_secondary, '')) LIKE '%' || lower(mr.pattern) || '%'
        OR lower(coalesce(p_tags, '')) LIKE '%' || lower(mr.pattern) || '%'
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.trg_enforce_track_moderation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reciter_name TEXT;
BEGIN
  SELECT name INTO v_reciter_name FROM public.reciters WHERE id = NEW.reciter_id;
  IF public.violates_moderation_rules(
    NEW.title,
    coalesce(v_reciter_name, '') || ' ' || coalesce(NEW.album_or_collection, ''),
    array_to_string(coalesce(NEW.genre_tags, '{}'::text[]), ' '),
    true
  ) THEN
    NEW.is_quarantined := true;
    NEW.status := 'quarantined';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_enforce_book_moderation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_author_name TEXT;
BEGIN
  SELECT name INTO v_author_name FROM public.authors WHERE id = NEW.author_id;
  IF public.violates_moderation_rules(
    NEW.title,
    coalesce(v_author_name, ''),
    coalesce(NEW.description, ''),
    true
  ) THEN
    NEW.is_quarantined := true;
    NEW.status := 'quarantined';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_01_enforce_track_moderation
  BEFORE INSERT OR UPDATE OF title, album_or_collection, genre_tags, reciter_id
  ON public.tracks
  FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_track_moderation();

CREATE OR REPLACE TRIGGER trg_01_enforce_book_moderation
  BEFORE INSERT OR UPDATE OF title, description, author_id
  ON public.books
  FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_book_moderation();

CREATE OR REPLACE FUNCTION public.apply_moderation_rules_batch()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.tracks t
  SET is_quarantined = true,
      status = 'quarantined'
  FROM public.reciters r
  WHERE r.id = t.reciter_id
    AND t.is_quarantined = false
    AND EXISTS (
      SELECT 1 FROM public.moderation_rules mr
      WHERE mr.is_active = true
        AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
        AND (
          lower(t.title) LIKE '%' || lower(mr.pattern) || '%'
          OR lower(r.name) LIKE '%' || lower(mr.pattern) || '%'
          OR lower(coalesce(t.album_or_collection, '')) LIKE '%' || lower(mr.pattern) || '%'
          OR lower(array_to_string(coalesce(t.genre_tags, '{}'::text[]), ' ')) LIKE '%' || lower(mr.pattern) || '%'
        )
    );

  UPDATE public.books b
  SET is_quarantined = true,
      status = 'quarantined'
  FROM public.authors a
  WHERE a.id = b.author_id
    AND b.is_quarantined = false
    AND EXISTS (
      SELECT 1 FROM public.moderation_rules mr
      WHERE mr.is_active = true
        AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
        AND (
          lower(b.title) LIKE '%' || lower(mr.pattern) || '%'
          OR lower(a.name) LIKE '%' || lower(mr.pattern) || '%'
          OR lower(coalesce(b.description, '')) LIKE '%' || lower(mr.pattern) || '%'
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_moderation_rules_batch() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_moderation_rules_batch() TO service_role;

CREATE OR REPLACE FUNCTION public.trg_moderation_rules_sweep()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.apply_moderation_rules_batch();
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_moderation_rules_sweep() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER trg_moderation_rules_sweep
  AFTER INSERT OR UPDATE OR DELETE
  ON public.moderation_rules
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_moderation_rules_sweep();

SELECT public.apply_moderation_rules_batch();

CREATE INDEX IF NOT EXISTS idx_tracks_active_featured_created
  ON public.tracks (is_featured DESC, created_at DESC)
  WHERE status = 'active' AND is_quarantined = false AND is_verified_sunni = true;

CREATE INDEX IF NOT EXISTS idx_books_active_featured_created
  ON public.books (is_featured DESC, created_at DESC)
  WHERE status = 'active' AND is_quarantined = false AND is_verified_sunni = true;

CREATE INDEX IF NOT EXISTS idx_tracks_sitemap_cover
  ON public.tracks (id) INCLUDE (reciter_id, category_id, created_at)
  WHERE status = 'active' AND is_quarantined = false AND is_verified_sunni = true;

CREATE INDEX IF NOT EXISTS idx_books_sitemap_cover
  ON public.books (id) INCLUDE (author_id, created_at)
  WHERE status = 'active' AND is_quarantined = false AND is_verified_sunni = true;

ALTER POLICY "Public read books" ON public.books
  USING (status = 'active' AND is_quarantined = false AND is_verified_sunni = true);

ALTER POLICY "Public read tracks" ON public.tracks
  USING (status = 'active' AND is_quarantined = false AND is_verified_sunni = true);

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
  AND t.is_verified_sunni = true
  AND c.is_active = true;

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
  AND a.is_verified_sunni = true;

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
SET search_path = 'public', 'extensions'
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
    AND t.is_verified_sunni = true
    AND c.is_active = true
    AND (
      p_category_slug IS NULL
      OR p_category_slug = 'all'
      OR c.slug = p_category_slug
      OR (p_category_slug = 'quran' AND c.slug = 'quran-tilawat')
      OR (p_category_slug = 'naats' AND c.slug IN ('naat-sharif', 'hamd', 'manqabat', 'qasida-burda-shareef'))
      OR (p_category_slug = 'bayans' AND c.slug IN ('bayan-lectures', 'tafsir-dars', 'dars-e-fiqah', 'dars-e-hadees'))
      OR (p_category_slug = 'nasheeds' AND c.slug = 'vocals-only-nasheed')
      OR (p_category_slug = 'azkar' AND c.slug IN ('morning-evening-azkar', 'seerah-durood', 'azan'))
    )
    AND (p_reciter_id IS NULL OR t.reciter_id = p_reciter_id)
    AND (
      coalesce(trim(p_query), '') = ''
      OR t.title ILIKE '%' || trim(p_query) || '%'
      OR r.name ILIKE '%' || trim(p_query) || '%'
      OR t.album_or_collection ILIKE '%' || trim(p_query) || '%'
    )
  ORDER BY
    CASE WHEN coalesce(trim(p_query), '') = '' THEN 0
         ELSE greatest(similarity(t.title, trim(p_query)), similarity(r.name, trim(p_query)))
    END DESC,
    t.is_featured DESC,
    t.created_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 30), 100))
  OFFSET greatest(0, coalesce(p_offset, 0));
$$;

GRANT SELECT ON public.public_verified_tracks, public.public_verified_books TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_tracks_paginated(TEXT, TEXT, UUID, INTEGER, INTEGER) TO anon, authenticated;
