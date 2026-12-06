-- ============================================================================
-- LAWAIH — STEP 1: VERIFY & FIX PUBLIC READ RLS & TABLE GRANTS
-- Migration: supabase/p11_verify_public_read_rls.sql
--
-- Fixes three critical anon-key visibility issues discovered during Step 1 audit:
--   1. Grants table-level SELECT on public.quran_verses, public.track_lyrics,
--      public.creator_profiles, public.categories, public.reciters, public.tracks,
--      public.live_streams, public.books, public.authors to anon & authenticated.
--   2. Rewrites public.track_lyrics RLS policies to use public.is_lawaih_admin()
--      (SECURITY DEFINER) so anon never gets "permission denied for creator_profiles".
--   3. Restores public.public_verified_books to accept status IN ('live', 'active')
--      so all 10,744+ existing verified books remain visible.
--
-- SAFETY: Touches ZERO rows in any table. 100% idempotent.
-- ============================================================================

BEGIN;

-- 1. Ensure is_lawaih_admin() SECURITY DEFINER helper exists
CREATE OR REPLACE FUNCTION public.is_lawaih_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.creator_profiles cp
    WHERE cp.id = auth.uid()
      AND cp.role = 'admin'
      AND cp.is_banned = false
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_lawaih_admin() TO anon, authenticated;

-- 2. Explicit Table-Level SELECT Grants for anon & authenticated
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT ON
  public.categories,
  public.reciters,
  public.tracks,
  public.quran_verses,
  public.track_lyrics,
  public.live_streams,
  public.books,
  public.authors,
  public.creator_profiles
TO anon, authenticated;

-- Ensure authenticated creators can write to tables governed by RLS
GRANT INSERT, UPDATE ON
  public.creator_profiles,
  public.track_lyrics,
  public.tracks,
  public.books
TO authenticated;

-- 3. Public Read RLS Policies (anon + authenticated)

-- 3a. public.categories
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read categories" ON public.categories;
CREATE POLICY "Public read categories"
  ON public.categories
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 3b. public.reciters
ALTER TABLE public.reciters ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read reciters" ON public.reciters;
CREATE POLICY "Public read reciters"
  ON public.reciters
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 3c. public.quran_verses (immutable verified dataset — SELECT only for public)
ALTER TABLE public.quran_verses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read verified quran verses" ON public.quran_verses;
CREATE POLICY "Public read verified quran verses"
  ON public.quran_verses
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 3d. public.live_streams
ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read verified live streams" ON public.live_streams;
CREATE POLICY "Public read verified live streams"
  ON public.live_streams
  FOR SELECT
  TO anon, authenticated
  USING (coalesce(is_verified_sunni, true) = true);

-- 3e. public.tracks (strictly verified, non-quarantined, live rows for public; own rows for creators; all for admins)
ALTER TABLE public.tracks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read verified tracks" ON public.tracks;
DROP POLICY IF EXISTS "Creators read own tracks" ON public.tracks;
CREATE POLICY "Public read verified tracks"
  ON public.tracks
  FOR SELECT
  TO anon, authenticated
  USING (
    (
      is_verified_sunni = true
      AND coalesce(is_quarantined, false) = false
      AND status = 'live'
    )
    OR uploaded_by = auth.uid()
    OR public.is_lawaih_admin()
  );

-- 3f. public.track_lyrics (verified-only for public; SECURITY DEFINER admin check avoids creator_profiles permission errors)
ALTER TABLE public.track_lyrics ENABLE ROW LEVEL SECURITY;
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
    OR public.is_lawaih_admin()
  );

DROP POLICY IF EXISTS "Creators submit unverified non-quran lyrics" ON public.track_lyrics;
CREATE POLICY "Creators submit unverified non-quran lyrics"
  ON public.track_lyrics
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (created_by = auth.uid() AND is_verified = false)
    OR public.is_lawaih_admin()
  );

DROP POLICY IF EXISTS "Creators edit own drafts and admins verify lyrics" ON public.track_lyrics;
CREATE POLICY "Creators edit own drafts and admins verify lyrics"
  ON public.track_lyrics
  FOR UPDATE
  TO authenticated
  USING (
    created_by = auth.uid()
    OR public.is_lawaih_admin()
  )
  WITH CHECK (
    (created_by = auth.uid() AND is_verified = false)
    OR public.is_lawaih_admin()
  );

DROP POLICY IF EXISTS "Admins delete lyrics" ON public.track_lyrics;
CREATE POLICY "Admins delete lyrics"
  ON public.track_lyrics
  FOR DELETE
  TO authenticated
  USING (public.is_lawaih_admin());

-- 4. Restore public.public_verified_books so both 'live' and legacy 'active' books remain visible
DROP VIEW IF EXISTS public.public_verified_books CASCADE;
CREATE VIEW public.public_verified_books AS
SELECT
  b.*,
  a.name AS author_name,
  a.slug AS author_slug,
  a.era AS author_era,
  a.avatar_url AS author_avatar_url
FROM public.books b
JOIN public.authors a ON a.id = b.author_id
LEFT JOIN public.creator_profiles cp ON cp.id = b.uploaded_by
WHERE coalesce(b.is_quarantined, false) = false
  AND b.is_verified_sunni = true
  AND b.status IN ('live', 'active')
  AND a.is_verified_sunni = true
  AND coalesce(cp.is_banned, false) = false;

-- 5. Grant SELECT on all public views and EXECUTE on public RPCs
GRANT SELECT ON
  public.public_verified_tracks,
  public.public_verified_books,
  public.public_verified_reciters
TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.search_tracks_paginated(TEXT, TEXT, UUID, INTEGER, INTEGER)
TO anon, authenticated;

COMMIT;
