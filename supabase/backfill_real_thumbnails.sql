-- Backfill real Archive.org cover art, inherit Scholar portraits, and remove legacy /api/art/* 8-pointed star placeholders.
-- Run once in Supabase SQL Editor (with service role privileges).

-- 1. Backfill real Archive.org book covers from pdf_url identifier
UPDATE public.books
SET cover_url = 'https://archive.org/services/img/' || substring(pdf_url FROM 'archive\.org/download/([^/?#]+)')
WHERE pdf_url ~* 'archive\.org/download/([^/?#]+)'
  AND (cover_url IS NULL OR cover_url LIKE '%/api/art/%');

-- 2. Backfill real Archive.org track covers from audio_64k_url / audio_320k_url identifier
UPDATE public.tracks
SET cover_url = 'https://archive.org/services/img/' || substring(COALESCE(audio_64k_url, audio_320k_url) FROM 'archive\.org/download/([^/?#]+)')
WHERE COALESCE(audio_64k_url, audio_320k_url) ~* 'archive\.org/download/([^/?#]+)'
  AND (cover_url IS NULL OR cover_url LIKE '%/api/art/%');

-- 3. Remove legacy /api/art/* synthetic star URLs from reciters & authors
UPDATE public.reciters
SET avatar_url = CASE WHEN avatar_url LIKE '%/api/art/%' THEN NULL ELSE avatar_url END,
    banner_url = CASE WHEN banner_url LIKE '%/api/art/%' THEN NULL ELSE banner_url END
WHERE avatar_url LIKE '%/api/art/%' OR banner_url LIKE '%/api/art/%';

UPDATE public.authors
SET avatar_url = NULL
WHERE avatar_url LIKE '%/api/art/%';

-- 4. Inherit real Scholar/Qari portrait URLs onto tracks without per-track covers (e.g., mp3quran.net)
UPDATE public.tracks t
SET cover_url = r.avatar_url
FROM public.reciters r
WHERE t.reciter_id = r.id
  AND r.avatar_url IS NOT NULL
  AND r.avatar_url NOT LIKE '%/api/art/%'
  AND (t.cover_url IS NULL OR t.cover_url LIKE '%/api/art/%');

-- 5. Clear any remaining synthetic /api/art/* star URLs on tracks & books so clean typographic covers render
UPDATE public.tracks
SET cover_url = NULL
WHERE cover_url LIKE '%/api/art/%';

UPDATE public.books
SET cover_url = NULL
WHERE cover_url LIKE '%/api/art/%';
