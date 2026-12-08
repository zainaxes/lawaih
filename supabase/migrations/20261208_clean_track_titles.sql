-- ============================================================================
-- Migration: 20261208_clean_track_titles.sql
-- Purpose:
--   1. Back up original dirty titles into tracks.raw_title (additive & idempotent).
--   2. Restore any date-prefixed titles from raw_title if present.
--   3. Strip raw numeric file prefixes (^[0-9]{2,4}[[:space:]._-]+, excluding real years
--      like 2017/2026 and dates like 14-08-2020) and 32-char hex filename hashes.
--   4. Normalize all-lowercase cleaned ASCII titles cleanly (e.g.
--      "0010 surah al-fatiha" -> "Surah Al-Fatihah") without corrupting Arabic/Urdu.
-- ============================================================================

BEGIN;

ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS raw_title TEXT;

-- Note: PostgreSQL POSIX ERE uses \y for word boundary (not \b, which is ASCII backspace).
UPDATE public.tracks
SET title = raw_title
WHERE raw_title IS NOT NULL
  AND raw_title ~ '^[0-9]{1,2}[[:space:]./-]+[0-9]{1,2}[[:space:]./-]+(19|20)?[0-9]{2}\y'
  AND title IS DISTINCT FROM raw_title;

WITH candidates AS (
  SELECT
    t.id,
    t.title,
    CASE
      WHEN t.title ~* '^[0-9a-f]{32}[[:space:]._-]+' THEN
        TRIM(regexp_replace(t.title, '^[0-9a-f]{32}[[:space:]._-]+', '', 'i'))
      WHEN t.title ~ '^[0-9]{2,4}[[:space:]._-]+'
        AND t.title !~ '^(19|20)[0-9]{2}[[:space:]._-]+'
        AND t.title !~ '^[0-9]{1,2}[[:space:]./-]+[0-9]{1,2}[[:space:]./-]+(19|20)?[0-9]{2}\y' THEN
        TRIM(regexp_replace(t.title, '^[0-9]{2,4}[[:space:]._-]+', ''))
      ELSE t.title
    END AS stripped
  FROM public.tracks t
  WHERE t.title ~* '^[0-9a-f]{32}[[:space:]._-]+'
     OR (
       t.title ~ '^[0-9]{2,4}[[:space:]._-]+'
       AND t.title !~ '^(19|20)[0-9]{2}[[:space:]._-]+'
       AND t.title !~ '^[0-9]{1,2}[[:space:]./-]+[0-9]{1,2}[[:space:]./-]+(19|20)?[0-9]{2}\y'
     )
),
normalized AS (
  SELECT
    c.id,
    regexp_replace(
      CASE
        WHEN c.stripped = LOWER(c.stripped) AND c.stripped !~ '[\u0600-\u06FF]' THEN
          initcap(c.stripped)
        ELSE c.stripped
      END,
      '\mSurah Al-Fatiha\M',
      'Surah Al-Fatihah',
      'i'
    ) AS final_title
  FROM candidates c
  WHERE LENGTH(TRIM(c.stripped)) >= 3
)
UPDATE public.tracks t
SET
  raw_title = COALESCE(t.raw_title, t.title),
  title = TRIM(n.final_title)
FROM normalized n
WHERE t.id = n.id
  AND t.title IS DISTINCT FROM TRIM(n.final_title);

COMMIT;
