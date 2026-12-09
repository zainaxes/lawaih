-- ============================================================================
-- Lawaih Production Migration: 2026-12-09
-- Fixes:
--   1. Stop auto-assigning `is_verified_sunni = TRUE` (default FALSE + reset
--      unverified community profiles while preserving `verified_badge = TRUE`).
--   6. Dynamic seeded Home feed RPC (`get_home_personalized_feed`) with
--      `p_seed` rotation and `p_seen_ids` deprioritization.
--   7. Separate pure Quran recitations out of Bayans, normalize Naat/Nasheed
--      category slugs, and guard `public.tracks` with a trigger.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Issue 1: Enforce `is_verified_sunni` DEFAULT FALSE & reset unverified rows
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['reciters', 'creator_profiles', 'tracks', 'books', 'authors']
  LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = tbl
        AND column_name = 'is_verified_sunni'
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN is_verified_sunni SET DEFAULT FALSE;',
        tbl
      );
    END IF;
  END LOOP;
END $$;

-- Reset community profiles/reciters that do NOT have an explicit admin blue tick
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'reciters' AND column_name = 'is_verified_sunni'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'reciters' AND column_name = 'verified_badge'
    ) THEN
      UPDATE public.reciters
      SET is_verified_sunni = FALSE
      WHERE COALESCE(verified_badge, FALSE) = FALSE
        AND is_verified_sunni IS DISTINCT FROM FALSE;
    ELSE
      UPDATE public.reciters
      SET is_verified_sunni = FALSE
      WHERE is_verified_sunni IS DISTINCT FROM FALSE;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'creator_profiles' AND column_name = 'is_verified_sunni'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'creator_profiles' AND column_name = 'verified_badge'
    ) THEN
      UPDATE public.creator_profiles
      SET is_verified_sunni = FALSE
      WHERE COALESCE(verified_badge, FALSE) = FALSE
        AND is_verified_sunni IS DISTINCT FROM FALSE;
    ELSE
      UPDATE public.creator_profiles
      SET is_verified_sunni = FALSE
      WHERE is_verified_sunni IS DISTINCT FROM FALSE;
    END IF;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Issue 6: Seeded Home Personalized Feed RPC (unseen-first + seed rotation)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_home_personalized_feed(
  p_user_id text DEFAULT NULL,
  p_seed text DEFAULT NULL,
  p_seen_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_limit int DEFAULT 24
)
RETURNS SETOF public.tracks
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH effective_seed AS (
    SELECT COALESCE(NULLIF(trim(p_seed), ''), to_char(now(), 'YYYYMMDDHH24')) AS seed_val
  )
  SELECT t.*
  FROM public.tracks t, effective_seed s
  WHERE COALESCE(t.is_quarantined, FALSE) = FALSE
    AND COALESCE(t.moderation_status, 'published') = 'published'
    AND COALESCE(NULLIF(t.audio_320k_url, ''), NULLIF(t.audio_64k_url, ''), NULLIF(t.video_url, '')) IS NOT NULL
  ORDER BY
    CASE
      WHEN p_seen_ids IS NOT NULL AND array_length(p_seen_ids, 1) > 0 AND t.id = ANY(p_seen_ids)
      THEN 1
      ELSE 0
    END ASC,
    md5(t.id::text || ':' || COALESCE(p_user_id, 'anon') || ':' || s.seed_val) ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 24), 100));
$$;

-- ----------------------------------------------------------------------------
-- 3. Issue 7: Bayans vs Quran separation + Naat/Nasheed canonicalization
-- ----------------------------------------------------------------------------

-- 3a. Reclassify pure Quran recitations mis-tagged under Bayans -> Quran
DO $$
DECLARE
  v_quran_cat_id uuid;
  v_bayan_cat_ids uuid[];
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'categories'
  ) THEN
    SELECT id INTO v_quran_cat_id
    FROM public.categories
    WHERE lower(slug) IN ('quran', 'quran-tilawat', 'tilawat')
    ORDER BY CASE WHEN lower(slug) = 'quran' THEN 0 ELSE 1 END
    LIMIT 1;

    SELECT array_agg(id) INTO v_bayan_cat_ids
    FROM public.categories
    WHERE lower(slug) IN ('bayans', 'bayan', 'bayans-lectures', 'lectures', 'dars');

    IF v_quran_cat_id IS NOT NULL AND v_bayan_cat_ids IS NOT NULL THEN
      UPDATE public.tracks
      SET category_id = v_quran_cat_id
      WHERE category_id = ANY(v_bayan_cat_ids)
        AND (
          surah_number IS NOT NULL
          OR (
            title ~* '(^|\s)(surah|sura|surat|al-fatihah?|al-baqarah|al-mulk|al-kahf|ya-?seen|yasin|ar-rahman|al-waqiah|tilawat|qirat|recitation)\b'
            AND title !~* '\b(tafsir|tafseer|bayan|dars|lecture|speech|khutbah|sermon|sharh|explanation|commentary|lessons?)\b'
          )
        );
    END IF;
  END IF;

  -- Also clean category_slug column if present on tracks
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'tracks' AND column_name = 'category_slug'
  ) THEN
    UPDATE public.tracks
    SET category_slug = 'quran'
    WHERE lower(COALESCE(category_slug, '')) IN ('bayans', 'bayan', 'bayans-lectures', 'lectures', 'dars')
      AND (
        surah_number IS NOT NULL
        OR (
          title ~* '(^|\s)(surah|sura|surat|al-fatihah?|al-baqarah|al-mulk|al-kahf|ya-?seen|yasin|ar-rahman|al-waqiah|tilawat|qirat|recitation)\b'
          AND title !~* '\b(tafsir|tafseer|bayan|dars|lecture|speech|khutbah|sermon|sharh|explanation|commentary|lessons?)\b'
        )
      );
  END IF;
END $$;

-- 3b. Normalize Naat / Nasheed category slug variants into canonical slugs
DO $$
DECLARE
  v_naats_cat_id uuid;
  v_nasheeds_cat_id uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'categories'
  ) THEN
    SELECT id INTO v_naats_cat_id
    FROM public.categories
    WHERE lower(slug) IN ('naats', 'naat', 'naat-sharif')
    ORDER BY CASE WHEN lower(slug) = 'naats' THEN 0 ELSE 1 END
    LIMIT 1;

    SELECT id INTO v_nasheeds_cat_id
    FROM public.categories
    WHERE lower(slug) IN ('nasheeds', 'nasheed', 'qasidah', 'hamd')
    ORDER BY CASE WHEN lower(slug) = 'nasheeds' THEN 0 ELSE 1 END
    LIMIT 1;

    IF v_naats_cat_id IS NOT NULL THEN
      UPDATE public.tracks t
      SET category_id = v_naats_cat_id
      FROM public.categories c
      WHERE t.category_id = c.id
        AND lower(c.slug) IN ('naat', 'naat-sharif', 'naat_sharif', 'naat_nasheed', 'naat-nasheed', 'naats-nasheeds')
        AND t.category_id <> v_naats_cat_id;
    END IF;

    IF v_nasheeds_cat_id IS NOT NULL THEN
      UPDATE public.tracks t
      SET category_id = v_nasheeds_cat_id
      FROM public.categories c
      WHERE t.category_id = c.id
        AND lower(c.slug) IN ('nasheed', 'nasheeds-qasidah')
        AND t.category_id <> v_nasheeds_cat_id;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'tracks' AND column_name = 'category_slug'
  ) THEN
    UPDATE public.tracks
    SET category_slug = 'naats'
    WHERE lower(COALESCE(category_slug, '')) IN ('naat', 'naat-sharif', 'naat_sharif', 'naat_nasheed', 'naat-nasheed', 'naats-nasheeds');

    UPDATE public.tracks
    SET category_slug = 'nasheeds'
    WHERE lower(COALESCE(category_slug, '')) IN ('nasheed', 'nasheeds-qasidah');
  END IF;
END $$;

-- 3c. Trigger to prevent pure Quran recitations from being saved into Bayans
CREATE OR REPLACE FUNCTION public.prevent_quran_in_bayans()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cat_slug text;
  v_quran_cat_id uuid;
  v_is_tafsir_or_bayan boolean;
  v_is_quran_title boolean;
BEGIN
  v_is_tafsir_or_bayan := COALESCE(NEW.title, '') ~* '\b(tafsir|tafseer|bayan|dars|lecture|speech|khutbah|sermon|sharh|explanation|commentary|lessons?)\b';
  v_is_quran_title := COALESCE(NEW.title, '') ~* '(^|\s)(surah|sura|surat|al-fatihah?|al-baqarah|al-mulk|al-kahf|ya-?seen|yasin|ar-rahman|al-waqiah|tilawat|qirat|recitation)\b';

  IF (NEW.surah_number IS NOT NULL OR v_is_quran_title) AND NOT v_is_tafsir_or_bayan THEN
    IF NEW.category_id IS NOT NULL THEN
      SELECT lower(slug) INTO v_cat_slug FROM public.categories WHERE id = NEW.category_id;
    END IF;
    IF v_cat_slug IS NULL THEN
      v_cat_slug := lower(COALESCE(NEW.category_slug, ''));
    END IF;

    IF v_cat_slug IN ('bayans', 'bayan', 'bayans-lectures', 'lectures', 'dars') THEN
      SELECT id INTO v_quran_cat_id
      FROM public.categories
      WHERE lower(slug) IN ('quran', 'quran-tilawat', 'tilawat')
      ORDER BY CASE WHEN lower(slug) = 'quran' THEN 0 ELSE 1 END
      LIMIT 1;
      IF v_quran_cat_id IS NOT NULL THEN
        NEW.category_id := v_quran_cat_id;
      END IF;
      NEW.category_slug := 'quran';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_quran_in_bayans ON public.tracks;
CREATE TRIGGER trg_prevent_quran_in_bayans
BEFORE INSERT OR UPDATE OF category_id, category_slug, surah_number, title
ON public.tracks
FOR EACH ROW
EXECUTE FUNCTION public.prevent_quran_in_bayans();

COMMIT;
