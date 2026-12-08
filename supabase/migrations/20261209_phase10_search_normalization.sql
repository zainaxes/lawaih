-- ============================================================================
-- Phase 10: Multilingual Islamic Script Normalization + pg_trgm Fuzzy Search
-- Safe, idempotent migration.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Normalize Arabic/Urdu diacritics, letter variants, optional 'ال' prefix,
-- and Latin doubled vowels (e.g. Quraan -> quran, Fatihah / فاتحہ -> فاتحه).
CREATE OR REPLACE FUNCTION public.normalize_islamic_text(input_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT trim(
    regexp_replace(
      regexp_replace(
        replace(
          replace(
            replace(
              replace(
                regexp_replace(
                  translate(
                    regexp_replace(
                      lower(input_text),
                      '[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]',
                      '',
                      'g'
                    ),
                    'أإآٱةہھۀییىئک',
                    'ااااههههييييك'
                  ),
                  '(^|\s)ال(?=[\u0600-\u06FF]{2,})',
                  '\1',
                  'g'
                ),
                'aa', 'a'
              ),
              'ee', 'i'
            ),
            'oo', 'u'
          ),
          'uu', 'u'
        ),
        '[^a-z0-9\u0600-\u06FF]+',
        ' ',
        'g'
      ),
      '\s+',
      ' ',
      'g'
    )
  );
$$;

-- Expand normalized Arabic/Urdu terms to core Latin equivalents (and key Latin to Arabic)
CREATE OR REPLACE FUNCTION public.islamic_query_alias(norm_q text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT CASE
    WHEN norm_q ~ '(فاتحه|fatiha|fateha|fatihah)' THEN 'fatiha'
    WHEN norm_q ~ '(قران|quran|qoran|kuran|koran)' THEN 'quran'
    WHEN norm_q ~ '(^|\s)(يس|ياسين|yasin|yaseen)(\s|$)' THEN 'yasin'
    WHEN norm_q ~ '(كهف|kahf|kahaf)' THEN 'kahf'
    WHEN norm_q ~ '(رحمن|rahman|rehman)' THEN 'rahman'
    WHEN norm_q ~ '(ملك|mulk)' THEN 'mulk'
    WHEN norm_q ~ '(بقره|baqara|baqarah)' THEN 'baqarah'
    WHEN norm_q ~ '(اخلاص|ikhlas)' THEN 'ikhlas'
    WHEN norm_q ~ '(نعت|naat|nat)' THEN 'naat'
    WHEN norm_q ~ '(بيان|bayan|byan)' THEN 'bayan'
    WHEN norm_q ~ '(تفسير|tafsir|tafseer)' THEN 'tafsir'
    WHEN norm_q ~ '(حديث|hadith|hadis|hadees)' THEN 'hadith'
    ELSE ''
  END;
$$;

-- Trigram functional GIN indexes on normalized columns (best-effort across tables)
DO $$
BEGIN
  IF to_regclass('public.tracks') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tracks_norm_title_trgm ON public.tracks USING gin (public.normalize_islamic_text(title) gin_trgm_ops)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tracks_norm_collection_trgm ON public.tracks USING gin (public.normalize_islamic_text(COALESCE(album_or_collection, '''')) gin_trgm_ops)';
  END IF;
  IF to_regclass('public.reciters') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_reciters_norm_name_trgm ON public.reciters USING gin (public.normalize_islamic_text(name) gin_trgm_ops)';
  END IF;
  IF to_regclass('public.books') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_books_norm_title_trgm ON public.books USING gin (public.normalize_islamic_text(title) gin_trgm_ops)';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipping optional pg_trgm index creation: %', SQLERRM;
END $$;

-- Track Search RPC: Normalized substring + Latin/Arabic alias + pg_trgm fuzzy + FTS
CREATE OR REPLACE FUNCTION public.search_tracks_paginated(
  p_query text DEFAULT '',
  p_category_slug text DEFAULT NULL,
  p_reciter_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 40,
  p_offset integer DEFAULT 0
)
RETURNS SETOF public.public_verified_tracks
LANGUAGE sql
STABLE
SET search_path = public, extensions
AS $$
  WITH q AS (
    SELECT
      trim(COALESCE(p_query, '')) AS raw_q,
      public.normalize_islamic_text(trim(COALESCE(p_query, ''))) AS norm_q,
      public.islamic_query_alias(public.normalize_islamic_text(trim(COALESCE(p_query, '')))) AS alias_q,
      NULLIF(lower(trim(COALESCE(p_category_slug, ''))), '') AS cat_slug,
      GREATEST(1, LEAST(COALESCE(p_limit, 40), 100)) AS lim,
      GREATEST(0, COALESCE(p_offset, 0)) AS off
  ),
  scored AS (
    SELECT
      t.*,
      CASE
        WHEN q.norm_q = '' THEN 1.0
        WHEN public.normalize_islamic_text(t.title) = q.norm_q THEN 10.0
        WHEN public.normalize_islamic_text(t.title) LIKE q.norm_q || '%' THEN 8.0
        WHEN public.normalize_islamic_text(t.title) LIKE '%' || q.norm_q || '%' THEN 6.0
        WHEN public.normalize_islamic_text(COALESCE(t.reciter_name, '')) LIKE '%' || q.norm_q || '%' THEN 5.0
        WHEN public.normalize_islamic_text(COALESCE(t.album_or_collection, '')) LIKE '%' || q.norm_q || '%' THEN 4.5
        WHEN q.alias_q <> '' AND (
          public.normalize_islamic_text(t.title) LIKE '%' || q.alias_q || '%'
          OR public.normalize_islamic_text(COALESCE(t.album_or_collection, '')) LIKE '%' || q.alias_q || '%'
        ) THEN 4.2
        ELSE GREATEST(
          similarity(public.normalize_islamic_text(t.title), q.norm_q),
          similarity(public.normalize_islamic_text(COALESCE(t.reciter_name, '')), q.norm_q),
          similarity(public.normalize_islamic_text(COALESCE(t.album_or_collection, '')), q.norm_q),
          word_similarity(q.norm_q, public.normalize_islamic_text(t.title))
        )
      END AS match_rank
    FROM public.public_verified_tracks t
    CROSS JOIN q
    WHERE (q.cat_slug IS NULL OR lower(t.category_slug) = q.cat_slug)
      AND (p_reciter_id IS NULL OR t.reciter_id = p_reciter_id)
      AND (
        q.norm_q = ''
        OR public.normalize_islamic_text(t.title) LIKE '%' || q.norm_q || '%'
        OR public.normalize_islamic_text(COALESCE(t.reciter_name, '')) LIKE '%' || q.norm_q || '%'
        OR public.normalize_islamic_text(COALESCE(t.album_or_collection, '')) LIKE '%' || q.norm_q || '%'
        OR public.normalize_islamic_text(COALESCE(t.category_name, '')) LIKE '%' || q.norm_q || '%'
        OR (
          q.alias_q <> '' AND (
            public.normalize_islamic_text(t.title) LIKE '%' || q.alias_q || '%'
            OR public.normalize_islamic_text(COALESCE(t.album_or_collection, '')) LIKE '%' || q.alias_q || '%'
            OR public.normalize_islamic_text(COALESCE(t.category_name, '')) LIKE '%' || q.alias_q || '%'
          )
        )
        OR to_tsvector('simple', COALESCE(t.title, '') || ' ' || COALESCE(t.reciter_name, '')) @@ plainto_tsquery('simple', q.raw_q)
        OR (
          length(q.norm_q) >= 3 AND (
            public.normalize_islamic_text(t.title) % q.norm_q
            OR public.normalize_islamic_text(COALESCE(t.reciter_name, '')) % q.norm_q
            OR similarity(public.normalize_islamic_text(t.title), q.norm_q) >= 0.3
            OR word_similarity(q.norm_q, public.normalize_islamic_text(t.title)) >= 0.35
            OR similarity(public.normalize_islamic_text(COALESCE(t.reciter_name, '')), q.norm_q) >= 0.3
          )
        )
      )
  )
  SELECT
    id, title, reciter_id, category_id, category_slug, surah_number,
    quran_com_reciter_id, ayah_timestamps, is_live_stream, status, genre_tags,
    album_or_collection, cover_url, audio_64k_url, audio_320k_url,
    video_480p_url, video_720p_url, duration_sec, lyrics_or_translation,
    is_featured, is_verified_sunni, is_verified_partner, related_book_id,
    created_at, reciter_name, reciter_slug, reciter_avatar_url,
    reciter_verified, reciter_listeners, category_name, reciter_role,
    reciter_creator_role, release_id, track_number, mood_tags, published_at
  FROM scored
  ORDER BY match_rank DESC, is_featured DESC, created_at DESC
  LIMIT (SELECT lim FROM q)
  OFFSET (SELECT off FROM q);
$$;

-- Book Search RPC: Normalized substring + Latin/Arabic alias + pg_trgm fuzzy
DROP FUNCTION IF EXISTS public.search_books_paginated(text, text, text, integer, integer);
CREATE OR REPLACE FUNCTION public.search_books_paginated(
  p_query text DEFAULT '',
  p_subject text DEFAULT NULL,
  p_language text DEFAULT NULL,
  p_limit integer DEFAULT 24,
  p_offset integer DEFAULT 0
)
RETURNS SETOF public.public_verified_books
LANGUAGE sql
STABLE
SET search_path = public, extensions
AS $$
  WITH q AS (
    SELECT
      trim(COALESCE(p_query, '')) AS raw_q,
      public.normalize_islamic_text(trim(COALESCE(p_query, ''))) AS norm_q,
      public.islamic_query_alias(public.normalize_islamic_text(trim(COALESCE(p_query, '')))) AS alias_q,
      NULLIF(public.normalize_islamic_text(COALESCE(p_subject, '')), '') AS norm_sub,
      NULLIF(lower(trim(COALESCE(p_language, ''))), '') AS lang_q,
      GREATEST(1, LEAST(COALESCE(p_limit, 24), 100)) AS lim,
      GREATEST(0, COALESCE(p_offset, 0)) AS off
  ),
  scored AS (
    SELECT
      b.*,
      CASE
        WHEN q.norm_q = '' THEN 1.0
        WHEN public.normalize_islamic_text(b.title) LIKE '%' || q.norm_q || '%' THEN 6.0
        WHEN public.normalize_islamic_text(COALESCE(b.author_name, '')) LIKE '%' || q.norm_q || '%' THEN 5.0
        WHEN q.alias_q <> '' AND (
          public.normalize_islamic_text(b.title) LIKE '%' || q.alias_q || '%'
          OR public.normalize_islamic_text(COALESCE(b.category, '')) LIKE '%' || q.alias_q || '%'
        ) THEN 4.2
        ELSE GREATEST(
          similarity(public.normalize_islamic_text(b.title), q.norm_q),
          similarity(public.normalize_islamic_text(COALESCE(b.author_name, '')), q.norm_q),
          word_similarity(q.norm_q, public.normalize_islamic_text(b.title))
        )
      END AS match_rank
    FROM public.public_verified_books b
    CROSS JOIN q
    WHERE (
      q.lang_q IS NULL OR q.lang_q = 'all'
      OR lower(COALESCE(b.language, '')) LIKE '%' || q.lang_q || '%'
    )
    AND (
      q.norm_sub IS NULL OR q.norm_sub = 'all'
      OR public.normalize_islamic_text(COALESCE(b.category, '')) LIKE '%' || q.norm_sub || '%'
      OR public.normalize_islamic_text(b.title) LIKE '%' || q.norm_sub || '%'
    )
    AND (
      q.norm_q = ''
      OR public.normalize_islamic_text(b.title) LIKE '%' || q.norm_q || '%'
      OR public.normalize_islamic_text(COALESCE(b.author_name, '')) LIKE '%' || q.norm_q || '%'
      OR public.normalize_islamic_text(COALESCE(b.category, '')) LIKE '%' || q.norm_q || '%'
      OR (
        q.alias_q <> '' AND (
          public.normalize_islamic_text(b.title) LIKE '%' || q.alias_q || '%'
          OR public.normalize_islamic_text(COALESCE(b.category, '')) LIKE '%' || q.alias_q || '%'
        )
      )
      OR (
        length(q.norm_q) >= 3 AND (
          similarity(public.normalize_islamic_text(b.title), q.norm_q) >= 0.3
          OR word_similarity(q.norm_q, public.normalize_islamic_text(b.title)) >= 0.35
          OR similarity(public.normalize_islamic_text(COALESCE(b.author_name, '')), q.norm_q) >= 0.3
        )
      )
    )
  )
  SELECT
    id, external_id, title, author_id, language, category, cover_url, pdf_url,
    epub_or_text_url, page_count, file_size_mb, description, is_featured,
    is_verified_sunni, is_quarantined, created_at, related_track_id,
    is_verified_partner, status, http_status, last_checked_at,
    needs_scholarly_review, scholarly_review_note, uploaded_by, ia_identifier,
    ia_filename, native_title, publisher, author_name, author_slug, author_era,
    author_avatar_url
  FROM scored
  ORDER BY match_rank DESC, is_featured DESC, created_at DESC
  LIMIT (SELECT lim FROM q)
  OFFSET (SELECT off FROM q);
$$;

GRANT EXECUTE ON FUNCTION public.normalize_islamic_text(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.islamic_query_alias(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_tracks_paginated(text, text, uuid, integer, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_books_paginated(text, text, text, integer, integer) TO anon, authenticated;
