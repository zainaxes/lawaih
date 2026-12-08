-- ============================================================================
-- Lawaih Phase 2/3 — Listener Profiles, Collection Saves, Save for Later
-- & Release Artwork Backfill
-- File: supabase/migrations/20261208_collection_profiles_saved.sql
--
-- 100% Idempotent & Safe for production Supabase execution.
-- Preserves existing `public.user_profiles` (auth/RBAC) untouched; creates
-- `public.listener_profiles` for public @username listener profiles.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. NORMAL LISTENER PROFILES (public.listener_profiles & public.profile_follows)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.listener_profiles (
  actor_id TEXT PRIMARY KEY,
  user_id UUID NULL UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  handle TEXT UNIQUE NOT NULL CHECK (handle ~ '^[a-z0-9_]{3,32}$'),
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NULL,
  is_public BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_listener_profiles_handle_lower
  ON public.listener_profiles (lower(handle));

CREATE INDEX IF NOT EXISTS idx_listener_profiles_public_updated
  ON public.listener_profiles (is_public, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.profile_follows (
  follower_actor_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('user_profile', 'creator')),
  target_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_actor_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_profile_follows_follower
  ON public.profile_follows (follower_actor_id, target_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_profile_follows_target
  ON public.profile_follows (target_type, target_id);

-- ============================================================================
-- 2. UNIFIED COLLECTION SAVES (Albums, Tracks, Books, Mixes & Save for Later)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_collection_items (
  actor_id TEXT NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('liked_track', 'saved_album', 'saved_book', 'saved_mix', 'save_for_later')),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('track', 'release', 'book', 'mix', 'radio', 'clip')),
  entity_id TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, bucket, entity_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_user_collection_items_lookup
  ON public.user_collection_items (actor_id, bucket, created_at DESC);

-- ============================================================================
-- 3. ENSURE PLAYLISTS & PLAYLIST_ITEMS EXIST
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_actor_id TEXT NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'public', 'unlisted')),
  is_editorial BOOLEAN NOT NULL DEFAULT false,
  cover_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.playlists
  ADD COLUMN IF NOT EXISTS owner_actor_id TEXT,
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'private',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.playlist_items (
  playlist_id UUID NOT NULL REFERENCES public.playlists(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (playlist_id, track_id)
);

-- ============================================================================
-- 4. BACKFILL RELEASES.COVER_URL (Track Thumbnail -> Creator Portrait -> Distinct Mushaf)
-- ============================================================================
-- Pass 1: First non-null track cover_url belonging to each release
UPDATE public.releases r
SET cover_url = sub.track_cover
FROM (
  SELECT DISTINCT ON (t.release_id)
    t.release_id,
    t.cover_url AS track_cover
  FROM public.tracks t
  WHERE t.release_id IS NOT NULL
    AND NULLIF(TRIM(COALESCE(t.cover_url, '')), '') IS NOT NULL
    AND t.is_quarantined = false
  ORDER BY t.release_id, t.track_number ASC NULLS LAST, t.created_at ASC
) sub
WHERE r.id = sub.release_id
  AND NULLIF(TRIM(COALESCE(r.cover_url, '')), '') IS NULL;

-- Pass 2: Creator's verified portrait (reciters.avatar_url)
UPDATE public.releases r
SET cover_url = NULLIF(TRIM(rec.avatar_url), '')
FROM public.reciters rec
WHERE r.creator_id = rec.id
  AND NULLIF(TRIM(COALESCE(r.cover_url, '')), '') IS NULL
  AND NULLIF(TRIM(COALESCE(rec.avatar_url, '')), '') IS NOT NULL;

-- Pass 3: Distinct curated Quran/Haramain covers for Complete Mushafs still lacking a cover
UPDATE public.releases r
SET cover_url = (
  ARRAY[
    '/categories/quran-tilawat.jpg',
    '/categories/haramain-hajj.jpg',
    '/categories/madinah-courtyard.jpg',
    '/categories/tafsir-manuscript.jpg',
    '/categories/azan-minaret.jpg',
    '/categories/aulia-architecture.jpg',
    '/categories/islamic-arch.jpg',
    '/categories/namaz-prayer.jpg'
  ]
)[1 + (abs(hashtext(COALESCE(r.creator_id::text, r.slug))) % 8)]
WHERE r.release_type = 'mushaf'
  AND NULLIF(TRIM(COALESCE(r.cover_url, '')), '') IS NULL;

-- ============================================================================
-- 5. ROW-LEVEL SECURITY & GRANTS
-- ============================================================================
ALTER TABLE public.listener_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_collection_items ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'listener_profiles' AND policyname = 'listener_profiles_public_or_own_read'
  ) THEN
    CREATE POLICY listener_profiles_public_or_own_read
      ON public.listener_profiles FOR SELECT
      USING (is_public = true OR (select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profile_follows' AND policyname = 'profile_follows_public_read'
  ) THEN
    CREATE POLICY profile_follows_public_read
      ON public.profile_follows FOR SELECT
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_collection_items' AND policyname = 'user_collection_items_no_anon_leak'
  ) THEN
    CREATE POLICY user_collection_items_no_anon_leak
      ON public.user_collection_items FOR SELECT
      USING (auth.role() = 'service_role');
  END IF;
END $$;

GRANT SELECT ON public.listener_profiles, public.profile_follows TO anon, authenticated;
GRANT ALL ON public.listener_profiles, public.profile_follows, public.user_collection_items TO service_role;

COMMIT;
