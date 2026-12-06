-- ============================================================================
-- LAWAIH — CLEAN-SLATE AUDIO REBUILD, STRICT CATEGORY LOCK & VERIFIED QURAN/LYRICS
-- Migration: supabase/p10_clean_slate_audio_rebuild.sql
--
-- IMPORTANT PRE-REQUISITE:
--   Before executing this migration, run `node scripts/backup_audio_sources.mjs`
--   and confirm `backups/audio_sources_backup.json` exists and is valid!
--
-- SAFETY GUARANTEES:
--   - AUDIO ONLY: NEVER touches `books`, `authors`, `creator_profiles`, or `auth.users`.
--   - STRICT 7-CATEGORY LOCK: `quran`, `naats`, `bayans`, `azkar`, `nasheeds`, `tafsir-dars`, `radios`.
--   - ZERO AI FOR QURAN: Hard database trigger blocks ANY `track_lyrics` row linked to a Quran track.
--   - IDEMPOTENT: Safe to re-run safely in Supabase SQL Editor.
-- ============================================================================

BEGIN;

-- ============================================================================
-- STEP 0 — CLEAN-SLATE AUDIO-ONLY WIPE (BOOKS / AUTHORS / CREATORS UNTOUCHED)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.track_lyrics') IS NOT NULL THEN
    DELETE FROM public.track_lyrics;
  END IF;
  IF to_regclass('public.tracks') IS NOT NULL THEN
    DELETE FROM public.tracks;
  END IF;
  IF to_regclass('public.live_streams') IS NOT NULL THEN
    DELETE FROM public.live_streams;
  END IF;
END $$;

-- ============================================================================
-- STEP 1 — LOCK CANONICAL 7 AUDIO CATEGORIES & STRICT TRACK CONSTRAINTS
-- ============================================================================

-- 1.1 Deactivate any legacy fragmented categories (preserve rows if referenced elsewhere, hide from UI)
UPDATE public.categories
SET is_active = false
WHERE slug NOT IN ('quran', 'naats', 'bayans', 'azkar', 'nasheeds', 'tafsir-dars', 'radios');

-- 1.2 Upsert the 7 immutable canonical categories (gradient_colors is JSONB)
INSERT INTO public.categories (name, slug, gradient_colors, sort_order, is_active)
VALUES
  ('Quran Tilawat',      'quran',       '["#0D6E4C", "#062E20"]'::jsonb, 1, true),
  ('Naat Sharif',        'naats',       '["#7A1C3E", "#2A0815"]'::jsonb, 2, true),
  ('Bayans & Lectures',  'bayans',      '["#1E3A5F", "#0C1829"]'::jsonb, 3, true),
  ('Dua & Azkar',        'azkar',       '["#5B3A1E", "#24160A"]'::jsonb, 4, true),
  ('Nasheeds & Qasidah', 'nasheeds',    '["#3A2866", "#150E29"]'::jsonb, 5, true),
  ('Tafsir & Dars',      'tafsir-dars', '["#16535E", "#082227"]'::jsonb, 6, true),
  ('24/7 Live Radios',   'radios',      '["#7F1D1D", "#290909"]'::jsonb, 7, true)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  gradient_colors = EXCLUDED.gradient_colors,
  sort_order = EXCLUDED.sort_order,
  is_active = true;

-- 1.3 Ensure all required columns exist on public.tracks (idempotent)
ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS category_slug TEXT,
  ADD COLUMN IF NOT EXISTS surah_number INTEGER,
  ADD COLUMN IF NOT EXISTS quran_com_reciter_id INTEGER,
  ADD COLUMN IF NOT EXISTS ayah_timestamps JSONB,
  ADD COLUMN IF NOT EXISTS is_live_stream BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_verified_partner BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_quarantined BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS related_book_id UUID,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'live',
  ADD COLUMN IF NOT EXISTS uploaded_by UUID,
  ADD COLUMN IF NOT EXISTS created_by UUID;

ALTER TABLE public.tracks
  ALTER COLUMN category_slug SET NOT NULL;

-- 1.4 Drop older conflicting constraints if re-running, then enforce strict CHECK locks
ALTER TABLE public.tracks DROP CONSTRAINT IF EXISTS tracks_category_slug_check;
ALTER TABLE public.tracks DROP CONSTRAINT IF EXISTS tracks_quran_surah_isolation_check;
ALTER TABLE public.tracks DROP CONSTRAINT IF EXISTS tracks_duration_positive_check;
ALTER TABLE public.tracks DROP CONSTRAINT IF EXISTS tracks_status_check;

ALTER TABLE public.tracks
  ADD CONSTRAINT tracks_category_slug_check
  CHECK (category_slug IN ('quran', 'naats', 'bayans', 'azkar', 'nasheeds', 'tafsir-dars', 'radios'));

ALTER TABLE public.tracks
  ADD CONSTRAINT tracks_quran_surah_isolation_check
  CHECK (
    (category_slug = 'quran' AND surah_number BETWEEN 1 AND 114)
    OR (category_slug <> 'quran' AND surah_number IS NULL)
  );

ALTER TABLE public.tracks
  ADD CONSTRAINT tracks_duration_positive_check
  CHECK (
    (category_slug = 'radios' AND is_live_stream = true AND duration_sec = 0)
    OR (category_slug <> 'radios' AND duration_sec > 0)
  );

ALTER TABLE public.tracks
  ADD CONSTRAINT tracks_status_check
  CHECK (status IN ('live', 'draft', 'review', 'archived', 'rejected'));

-- 1.5 Trigger locking tracks.category_id <-> tracks.category_slug so they NEVER drift
CREATE OR REPLACE FUNCTION public.sync_track_category_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_cat_id UUID;
BEGIN
  IF NEW.category_slug IS NULL OR btrim(NEW.category_slug) = '' THEN
    SELECT slug INTO NEW.category_slug
    FROM public.categories
    WHERE id = NEW.category_id;
  END IF;

  NEW.category_slug := lower(btrim(NEW.category_slug));

  SELECT id INTO v_cat_id
  FROM public.categories
  WHERE slug = NEW.category_slug AND is_active = true
  LIMIT 1;

  IF v_cat_id IS NULL THEN
    RAISE EXCEPTION 'STRICT_CATEGORY_LOCK: Invalid or inactive category_slug: %', NEW.category_slug;
  END IF;

  NEW.category_id := v_cat_id;

  IF NEW.category_slug = 'radios' THEN
    NEW.is_live_stream := true;
    NEW.duration_sec := 0;
  ELSE
    NEW.is_live_stream := false;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_track_category_lock ON public.tracks;
CREATE TRIGGER trg_sync_track_category_lock
BEFORE INSERT OR UPDATE ON public.tracks
FOR EACH ROW
EXECUTE FUNCTION public.sync_track_category_lock();

-- Helpful indexes for instant strict category & Quran lookups
CREATE INDEX IF NOT EXISTS idx_tracks_category_slug_status
  ON public.tracks (category_slug, status, is_featured DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_quran_surah_reciter
  ON public.tracks (surah_number, quran_com_reciter_id)
  WHERE category_slug = 'quran';

-- 1.5b Ensure public.creator_profiles exists (100% compatible with p9_lawaih_for_creators.sql
-- so p10 runs cleanly even if p9 has not been applied yet)
CREATE TABLE IF NOT EXISTS public.creator_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  slug TEXT UNIQUE,
  creator_type TEXT NOT NULL DEFAULT 'Community Archivist'
    CHECK (creator_type IN (
      'Qari / Reciter',
      'Naat Khawan',
      'Scholar / Speaker',
      'Publisher / Library',
      'Community Archivist'
    )),
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  banner_url TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  is_banned BOOLEAN NOT NULL DEFAULT false,
  role TEXT NOT NULL DEFAULT 'creator' CHECK (role IN ('creator', 'admin')),
  daily_upload_limit INTEGER NOT NULL DEFAULT 5 CHECK (daily_upload_limit >= 0 AND daily_upload_limit <= 500),
  onboarding_completed BOOLEAN NOT NULL DEFAULT false,
  linked_reciter_id UUID REFERENCES public.reciters(id) ON DELETE SET NULL,
  linked_author_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.creator_profiles
  ADD COLUMN IF NOT EXISTS is_banned BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'creator';

-- 1.6 Drop dependent RPC first, then recreate public_verified_tracks view exposing strict category_slug + Quran sync fields
DROP FUNCTION IF EXISTS public.search_tracks_paginated(TEXT, TEXT, UUID, INTEGER, INTEGER);
DROP VIEW IF EXISTS public.public_verified_tracks CASCADE;
CREATE VIEW public.public_verified_tracks AS
SELECT
  t.id,
  t.title,
  t.reciter_id,
  t.category_id,
  t.category_slug,
  t.surah_number,
  t.quran_com_reciter_id,
  t.ayah_timestamps,
  t.is_live_stream,
  t.status,
  t.genre_tags,
  t.album_or_collection,
  t.cover_url,
  t.audio_64k_url,
  t.audio_320k_url,
  t.video_480p_url,
  t.video_720p_url,
  t.duration_sec,
  t.lyrics_or_translation,
  t.is_featured,
  t.is_verified_sunni,
  t.is_verified_partner,
  t.related_book_id,
  t.created_at,
  r.name AS reciter_name,
  r.slug AS reciter_slug,
  r.avatar_url AS reciter_avatar_url,
  r.verified_badge AS reciter_verified,
  r.monthly_listeners_display AS reciter_listeners,
  c.name AS category_name
FROM public.tracks t
JOIN public.categories c ON c.id = t.category_id AND c.is_active = true
LEFT JOIN public.reciters r ON r.id = t.reciter_id
LEFT JOIN public.creator_profiles cp ON cp.id = t.uploaded_by
WHERE t.is_verified_sunni = true
  AND coalesce(t.is_quarantined, false) = false
  AND coalesce(cp.is_banned, false) = false
  AND t.status = 'live';

GRANT SELECT ON public.public_verified_tracks TO anon, authenticated;

-- 1.7 Strict search_tracks_paginated RPC — NEVER cross-matches genre_tags or secondary categories
CREATE OR REPLACE FUNCTION public.search_tracks_paginated(
  p_query TEXT DEFAULT '',
  p_category_slug TEXT DEFAULT NULL,
  p_reciter_id UUID DEFAULT NULL,
  p_limit INTEGER DEFAULT 30,
  p_offset INTEGER DEFAULT 0
)
RETURNS SETOF public.public_verified_tracks
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT t.*
  FROM public.public_verified_tracks t
  WHERE (
      p_category_slug IS NULL
      OR btrim(p_category_slug) = ''
      OR t.category_slug = lower(btrim(p_category_slug))
    )
    AND (
      p_reciter_id IS NULL
      OR t.reciter_id = p_reciter_id
    )
    AND (
      p_query IS NULL
      OR btrim(p_query) = ''
      OR t.title ILIKE '%' || btrim(p_query) || '%'
      OR COALESCE(t.reciter_name, '') ILIKE '%' || btrim(p_query) || '%'
      OR COALESCE(t.album_or_collection, '') ILIKE '%' || btrim(p_query) || '%'
    )
  ORDER BY
    CASE WHEN t.category_slug = 'quran' THEN COALESCE(t.surah_number, 999) ELSE 999 END ASC,
    t.is_featured DESC,
    t.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 30), 100))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

GRANT EXECUTE ON FUNCTION public.search_tracks_paginated(TEXT, TEXT, UUID, INTEGER, INTEGER) TO anon, authenticated;

-- ============================================================================
-- STEP 2 — READ-ONLY VERIFIED QURAN DATASET TABLE (6,236 AYAHS, KANZ-UL-IMAN)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.quran_verses (
  surah_number SMALLINT NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number SMALLINT NOT NULL CHECK (ayah_number >= 1),
  verse_key TEXT NOT NULL UNIQUE,
  text_uthmani TEXT NOT NULL,
  translation_ur_kanzuliman TEXT NOT NULL,
  translation_en_kanzuliman TEXT NOT NULL,
  source_verified TEXT NOT NULL DEFAULT 'AlQuran.cloud (quran-uthmani + ur.kanzuliman + en.ahmedraza)',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (surah_number, ayah_number)
);

CREATE INDEX IF NOT EXISTS idx_quran_verses_surah
  ON public.quran_verses (surah_number, ayah_number);

ALTER TABLE public.quran_verses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read verified quran verses" ON public.quran_verses;
CREATE POLICY "Public read verified quran verses"
  ON public.quran_verses
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Explicitly no INSERT/UPDATE/DELETE policies for anon or standard authenticated users.
-- Only service_role (seeding script) can populate/maintain this immutable Quran table.

-- ============================================================================
-- STEP 3 — SPOTIFY-GRADE WORD-BY-WORD LYRICS ENGINE (NON-QURAN ONLY)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.track_lyrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  primary_lang TEXT NOT NULL DEFAULT 'ur',
  is_verified BOOLEAN NOT NULL DEFAULT false,
  sync_type TEXT NOT NULL DEFAULT 'word',
  lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure columns exist if track_lyrics pre-existed from earlier schema
ALTER TABLE public.track_lyrics
  ADD COLUMN IF NOT EXISTS primary_lang TEXT NOT NULL DEFAULT 'ur',
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sync_type TEXT NOT NULL DEFAULT 'word',
  ADD COLUMN IF NOT EXISTS lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS approved_by UUID,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.track_lyrics DROP CONSTRAINT IF EXISTS track_lyrics_sync_type_check;
ALTER TABLE public.track_lyrics
  ADD CONSTRAINT track_lyrics_sync_type_check
  CHECK (sync_type IN ('word', 'line', 'static'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_track_lyrics_unique_track
  ON public.track_lyrics (track_id);

-- HARD AI-KILL-SWITCH TRIGGER: Reject ANY track_lyrics row linked to a Quran track
CREATE OR REPLACE FUNCTION public.reject_quran_track_lyrics()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_cat_slug TEXT;
  v_surah INTEGER;
BEGIN
  SELECT category_slug, surah_number
  INTO v_cat_slug, v_surah
  FROM public.tracks
  WHERE id::text = NEW.track_id::text;

  IF v_cat_slug = 'quran' OR v_surah IS NOT NULL THEN
    RAISE EXCEPTION 'ZERO_AI_QURAN_POLICY: track_lyrics is strictly forbidden for Quran tracks (track_id=%). Quran text must come exclusively from immutable public.quran_verses.', NEW.track_id;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reject_quran_track_lyrics ON public.track_lyrics;
CREATE TRIGGER trg_reject_quran_track_lyrics
BEFORE INSERT OR UPDATE ON public.track_lyrics
FOR EACH ROW
EXECUTE FUNCTION public.reject_quran_track_lyrics();

ALTER TABLE public.track_lyrics ENABLE ROW LEVEL SECURITY;

-- Drop legacy permissive policies from earlier migrations so unverified drafts stay hidden
DROP POLICY IF EXISTS "Public read track_lyrics" ON public.track_lyrics;
DROP POLICY IF EXISTS "Creators manage own track_lyrics" ON public.track_lyrics;

DROP POLICY IF EXISTS "Public read verified non-quran lyrics" ON public.track_lyrics;
CREATE POLICY "Public read verified non-quran lyrics"
  ON public.track_lyrics
  FOR SELECT
  TO anon, authenticated
  USING (
    is_verified = true
    OR created_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.creator_profiles cp
      WHERE cp.id = auth.uid() AND cp.role = 'admin' AND cp.is_banned = false
    )
  );

DROP POLICY IF EXISTS "Creators submit unverified non-quran lyrics" ON public.track_lyrics;
CREATE POLICY "Creators submit unverified non-quran lyrics"
  ON public.track_lyrics
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      created_by = auth.uid()
      AND is_verified = false
    )
    OR EXISTS (
      SELECT 1 FROM public.creator_profiles cp
      WHERE cp.id = auth.uid() AND cp.role = 'admin' AND cp.is_banned = false
    )
  );

DROP POLICY IF EXISTS "Creators edit own drafts and admins verify lyrics" ON public.track_lyrics;
CREATE POLICY "Creators edit own drafts and admins verify lyrics"
  ON public.track_lyrics
  FOR UPDATE
  TO authenticated
  USING (
    created_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.creator_profiles cp
      WHERE cp.id = auth.uid() AND cp.role = 'admin' AND cp.is_banned = false
    )
  )
  WITH CHECK (
    (
      created_by = auth.uid()
      AND is_verified = false
    )
    OR EXISTS (
      SELECT 1 FROM public.creator_profiles cp
      WHERE cp.id = auth.uid() AND cp.role = 'admin' AND cp.is_banned = false
    )
  );

DROP POLICY IF EXISTS "Admins delete lyrics" ON public.track_lyrics;
CREATE POLICY "Admins delete lyrics"
  ON public.track_lyrics
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.creator_profiles cp
      WHERE cp.id = auth.uid() AND cp.role = 'admin' AND cp.is_banned = false
    )
  );

-- Update home_sections to reference ONLY the 7 locked canonical category slugs
DO $$
BEGIN
  IF to_regclass('public.home_sections') IS NOT NULL THEN
    UPDATE public.home_sections
    SET filter_query = jsonb_set(filter_query, '{category_slug}', '"quran"'::jsonb)
    WHERE filter_query->>'category_slug' IN ('quran-tilawat', 'quran_tilawat');

    UPDATE public.home_sections
    SET filter_query = jsonb_set(filter_query, '{category_slug}', '"naats"'::jsonb)
    WHERE filter_query->>'category_slug' IN ('naat-sharif', 'naat', 'hamd', 'manqabat');

    UPDATE public.home_sections
    SET filter_query = jsonb_set(filter_query, '{category_slug}', '"bayans"'::jsonb)
    WHERE filter_query->>'category_slug' IN ('bayan-lectures', 'bayan');

    UPDATE public.home_sections
    SET filter_query = jsonb_set(filter_query, '{category_slug}', '"azkar"'::jsonb)
    WHERE filter_query->>'category_slug' IN ('morning-evening-azkar', 'dua-azkar');

    UPDATE public.home_sections
    SET filter_query = jsonb_set(filter_query, '{category_slug}', '"nasheeds"'::jsonb)
    WHERE filter_query->>'category_slug' IN ('vocals-only-nasheed', 'nasheed');
  END IF;
END $$;

COMMIT;
