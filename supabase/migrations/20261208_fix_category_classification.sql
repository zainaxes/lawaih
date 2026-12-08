-- Deliverable 1: Category Data Cleanup & Guardrail
-- Idempotent migration tailored to live Lawaih schema (tracks.category_slug, tracks.category_id, tracks.genre_tags, tracks.surah_number).

-- 1) Reclassify confirmed pure Quran recitations leaking into Bayan buckets
WITH quran_cat AS (
  SELECT id FROM public.categories WHERE slug = 'quran' LIMIT 1
)
UPDATE public.tracks t
SET category_slug = 'quran',
    category_id = COALESCE((SELECT id FROM quran_cat), t.category_id),
    genre_tags = CASE
      WHEN t.genre_tags IS NULL THEN ARRAY['quran']::text[]
      WHEN NOT ('quran' = ANY(t.genre_tags)) THEN array_append(t.genre_tags, 'quran')
      ELSE t.genre_tags
    END
WHERE t.category_slug IN ('bayan', 'bayans', 'bayan-lectures', 'lecture', 'lectures', 'tafsir-dars')
  AND (
    t.surah_number BETWEEN 1 AND 114
    OR t.title ~* '\m(surah|sura|tilawat|tilawah|qirat|qiraat|juz|para|ayat)\M'
    OR ('quran' = ANY(COALESCE(t.genre_tags, ARRAY[]::text[])))
  )
  AND t.title !~* '\m(tafseer|tafsir|bayan|lecture|dars|khutbah|explanation|sharah|fazail|saboot|ahmiat|parhne|ikhtitaam)\M';

-- 2) Enforce category hygiene on all future INSERT / UPDATE operations
CREATE OR REPLACE FUNCTION public.enforce_track_category_hygiene()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_norm_slug text;
  v_quran_cat_id uuid;
  v_bayan_cat_id uuid;
  v_naat_cat_id uuid;
BEGIN
  v_norm_slug := lower(trim(COALESCE(NEW.category_slug, '')));

  -- Normalize common alias slugs
  IF v_norm_slug IN ('bayan', 'lecture', 'lectures', 'bayan-lectures') THEN
    v_norm_slug := 'bayans';
  ELSIF v_norm_slug IN ('naat', 'naat-sharif', 'nasheed', 'nasheeds', 'naats_nasheeds', 'naats-nasheeds', 'vocals-only-nasheed') THEN
    v_norm_slug := 'naats';
  ELSIF v_norm_slug IN ('quran-tilawat', 'tilawat') THEN
    v_norm_slug := 'quran';
  END IF;

  -- Force pure Quran recitations (by surah_number or title without lecture/tafseer markers) into 'quran'
  IF (
    (NEW.surah_number IS NOT NULL AND NEW.surah_number BETWEEN 1 AND 114)
    OR (
      v_norm_slug IN ('bayans', 'tafsir-dars', '')
      AND (
        COALESCE(NEW.title, '') ~* '\m(surah|sura|tilawat|tilawah|qirat|qiraat|juz|para|ayat)\M'
        OR 'quran' = ANY(COALESCE(NEW.genre_tags, ARRAY[]::text[]))
      )
    )
  )
  AND COALESCE(NEW.title, '') !~* '\m(tafseer|tafsir|bayan|lecture|dars|khutbah|explanation|sharah|fazail|saboot|ahmiat|parhne|ikhtitaam)\M'
  THEN
    v_norm_slug := 'quran';
    SELECT id INTO v_quran_cat_id FROM public.categories WHERE slug = 'quran' LIMIT 1;
    IF v_quran_cat_id IS NOT NULL THEN
      NEW.category_id := v_quran_cat_id;
    END IF;
    IF NEW.genre_tags IS NULL THEN
      NEW.genre_tags := ARRAY['quran']::text[];
    ELSIF NOT ('quran' = ANY(NEW.genre_tags)) THEN
      NEW.genre_tags := array_append(NEW.genre_tags, 'quran');
    END IF;
  ELSIF v_norm_slug = 'bayans' AND NEW.category_id IS NULL THEN
    SELECT id INTO v_bayan_cat_id FROM public.categories WHERE slug = 'bayans' LIMIT 1;
    IF v_bayan_cat_id IS NOT NULL THEN
      NEW.category_id := v_bayan_cat_id;
    END IF;
  ELSIF v_norm_slug = 'naats' AND NEW.category_id IS NULL THEN
    SELECT id INTO v_naat_cat_id FROM public.categories WHERE slug = 'naats' LIMIT 1;
    IF v_naat_cat_id IS NOT NULL THEN
      NEW.category_id := v_naat_cat_id;
    END IF;
  END IF;

  IF v_norm_slug <> '' THEN
    NEW.category_slug := v_norm_slug;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_track_category_hygiene ON public.tracks;
CREATE TRIGGER trg_enforce_track_category_hygiene
  BEFORE INSERT OR UPDATE OF title, category_slug, category_id, surah_number, genre_tags
  ON public.tracks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_track_category_hygiene();
