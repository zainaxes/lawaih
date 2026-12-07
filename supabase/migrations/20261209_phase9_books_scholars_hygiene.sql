-- ============================================================================
-- Lawaih Phase 9: Sunni Kutub & Scholars Data Hygiene Migration (Idempotent)
-- ============================================================================
-- Run once in Supabase SQL Editor to persist:
--   1. Backfill creator_role / role = 'qari' for all Qaris with Quran Tilawat
--      tracks (including Mishary Rashid Alafasy, Al-Hussary, Al-Minshawi,
--      Abdul Basit, Al-Sudais, Al-Shuraim, Al-Ghamdi, Al-Mueaqly, etc.)
--   2. Ensure verified reciter rows are marked is_verified_sunni = true
--   3. Trim whitespace on books.title, normalize books.language strictly to
--      Arabic | Urdu | English, and clean MARC prefixes on authors.name
--   4. Strip stray YouTube emojis from tracks.title
-- ============================================================================

BEGIN;

-- 1. Backfill role & creator_role = 'qari' for every reciter whose primary tracks are Quran Tilawat
UPDATE public.reciters r
SET
  role = 'qari',
  creator_role = 'qari'
WHERE r.id IN (
  SELECT t.reciter_id
  FROM public.tracks t
  JOIN public.categories c ON c.id = t.category_id
  WHERE t.reciter_id IS NOT NULL
    AND lower(coalesce(c.slug, '')) IN ('quran', 'quran_tilawat', 'tilawat')
  GROUP BY t.reciter_id
)
AND lower(coalesce(r.role, 'scholar')) NOT IN ('naat_khwan', 'institution');

-- Also classify well-known Qaris by canonical name/slug (including Mishary Rashid Alafasy)
UPDATE public.reciters
SET
  role = 'qari',
  creator_role = 'qari',
  is_verified_sunni = true
WHERE (
  name ~* '(mishary|mishari|alafasy|alafasi|sudais|sudaes|shuraim|minshawi|hussary|husary|abdul\s*basit|ghamdi|mueaqly|dosari|juhani|johany|huthaify|ajmy|ajmi|baleela|budair|qahtani|fares\s*abbad|hasan\s*saleh|hassan\s*saleh|qatami|balushi|islam\s*sobhi|al-?kurdi|al-?banna|mustafa\s*ismail|al-?ahmad|^qari\s)'
  OR slug ~* '(mishary|mishari|alafasy|alafasi|sudais|shuraim|minshawi|hussary|abdul-?basit|ghamdi|mueaqly|dosari|juhani|huthaify|baleela|budair|abdul-?aziz-?al-?ahmad)'
)
AND lower(coalesce(role, 'scholar')) NOT IN ('naat_khwan', 'institution');

-- 2. Trim leading/trailing whitespace & raw trailing ' text' artifacts on books.title
UPDATE public.books
SET title = regexp_replace(btrim(regexp_replace(title, E'[\\u00A0\\u200B-\\u200F\\uFEFF]', ' ', 'g')), '\s+', ' ', 'g')
WHERE title IS NOT NULL
  AND title <> regexp_replace(btrim(regexp_replace(title, E'[\\u00A0\\u200B-\\u200F\\uFEFF]', ' ', 'g')), '\s+', ' ', 'g');

-- Normalize lowercase fatawa ridawiyyah -> Fatawa Ridawiyyah
UPDATE public.books
SET title = regexp_replace(title, '(?i)^fatawa\s+ridawiyyah', 'Fatawa Ridawiyyah')
WHERE title ~* '^fatawa\s+ridawiyyah' AND title !~ '^Fatawa Ridawiyyah';

-- 3. Standardize books.language strictly to Arabic | Urdu | English
UPDATE public.books
SET language = CASE
  WHEN lower(coalesce(language, '')) LIKE 'ar%' THEN 'Arabic'
  WHEN lower(coalesce(language, '')) LIKE 'en%' THEN 'English'
  ELSE 'Urdu'
END
WHERE coalesce(language, '') NOT IN ('Arabic', 'Urdu', 'English');

-- 4. Clean raw MARC catalog prefixes (e.g., "880-01Jazūlī...") from authors.name
UPDATE public.authors
SET name = btrim(
  regexp_replace(
    regexp_replace(name, '^(?:\d{3}\s*[-–—:/]\s*\d{1,2}(?:/\$\d)?\s*[-–—:/]?\s*)+', ''),
    ',\s*(?:-\d{3,4}|\d{3,4}\s*[-–—]\s*\d{0,4}|d\.\s*\d{3,4})\.?\s*$',
    '',
    'i'
  )
)
WHERE name ~ '^\d{3}\s*[-–—:/]\s*\d{1,2}';

-- 5. Strip stray YouTube emojis / pictographic characters from tracks.title
UPDATE public.tracks
SET title = btrim(
  regexp_replace(
    regexp_replace(title, E'[\\U0001F300-\\U0001FAFF\\u2600-\\u27BF\\uFE0F\\u200D]', '', 'g'),
    '\s{2,}', ' ', 'g'
  )
)
WHERE title ~ E'[\\U0001F300-\\U0001FAFF\\u2600-\\u27BF]';

COMMIT;
