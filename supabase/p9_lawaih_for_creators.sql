-- ============================================================================
-- LAWAIH FOR CREATORS + PRODUCTION HARDENING MIGRATION (p9)
-- Idempotent Supabase Postgres schema, triggers, RLS, Storage & unified views
-- ============================================================================

-- 1. Creator Profiles (linked 1:1 to auth.users)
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
  linked_author_id UUID REFERENCES public.authors(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creator_profiles_slug ON public.creator_profiles (lower(slug));
CREATE INDEX IF NOT EXISTS idx_creator_profiles_role ON public.creator_profiles (role);
CREATE INDEX IF NOT EXISTS idx_creator_profiles_created_at ON public.creator_profiles (created_at DESC);

-- Helper: check if current authenticated user is a non-banned admin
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

-- Helper: reserved & impersonation slug check (used by trigger & live onboarding UI RPC)
CREATE OR REPLACE FUNCTION public.is_creator_slug_available(
  p_slug TEXT,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := lower(trim(coalesce(p_slug, '')));
  v_reserved TEXT[] := ARRAY[
    'admin', 'lawaih', 'official', 'support', 'quran', 'naats', 'books',
    'bayans', 'nasheeds', 'azkar', 'radios', 'scholars', 'scholar',
    'search', 'library', 'offline', 'creators', 'creator', 'login',
    'signup', 'onboarding', 'dashboard', 'upload', 'content', 'profile',
    'about', 'privacy', 'terms', 'dmca', 'contact', 'api', 'get-started',
    'access', 'publishing', 'guide'
  ];
  v_own_reciter UUID;
  v_own_author UUID;
BEGIN
  IF length(v_clean) < 3 OR length(v_clean) > 64 THEN
    RETURN jsonb_build_object('available', false, 'reason', 'Slug must be between 3 and 64 characters.');
  END IF;

  IF v_clean !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' THEN
    RETURN jsonb_build_object('available', false, 'reason', 'Use lowercase letters, numbers, and single hyphens only.');
  END IF;

  IF v_clean = ANY(v_reserved) THEN
    RETURN jsonb_build_object('available', false, 'reason', 'This URL slug is reserved by Lawaih.');
  END IF;

  IF p_user_id IS NOT NULL THEN
    SELECT linked_reciter_id, linked_author_id
      INTO v_own_reciter, v_own_author
    FROM public.creator_profiles
    WHERE id = p_user_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.creator_profiles cp
    WHERE lower(cp.slug) = v_clean
      AND (p_user_id IS NULL OR cp.id <> p_user_id)
  ) THEN
    RETURN jsonb_build_object('available', false, 'reason', 'This profile URL is already claimed.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.reciters r
    WHERE lower(r.slug) = v_clean
      AND (v_own_reciter IS NULL OR r.id <> v_own_reciter)
  ) THEN
    RETURN jsonb_build_object('available', false, 'reason', 'This URL belongs to an existing verified scholar profile.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.authors a
    WHERE lower(a.slug) = v_clean
      AND (v_own_author IS NULL OR a.id <> v_own_author)
  ) THEN
    RETURN jsonb_build_object('available', false, 'reason', 'This URL belongs to an existing verified classical author.');
  END IF;

  RETURN jsonb_build_object('available', true, 'slug', v_clean);
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_creator_slug_available(TEXT, UUID) TO anon, authenticated;

-- 2. Auto-provision creator_profiles row on new auth.users signup
CREATE OR REPLACE FUNCTION public.handle_new_creator_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.creator_profiles (id, email, display_name)
  VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    coalesce(
      NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(trim(NEW.raw_user_meta_data ->> 'name'), ''),
      ''
    )
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_creator_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_creator_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_creator_user();

-- 3. BEFORE INSERT/UPDATE privilege-escalation + slug guard on creator_profiles
CREATE OR REPLACE FUNCTION public.guard_creator_profile_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slug_check JSONB;
  v_is_service_role BOOLEAN := current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin');
  v_is_admin BOOLEAN := public.is_lawaih_admin();
BEGIN
  NEW.updated_at := NOW();

  -- Normalize slug when provided
  IF NEW.slug IS NOT NULL AND trim(NEW.slug) <> '' THEN
    NEW.slug := lower(trim(NEW.slug));
    IF TG_OP = 'INSERT' OR NEW.slug IS DISTINCT FROM OLD.slug THEN
      v_slug_check := public.is_creator_slug_available(NEW.slug, NEW.id);
      IF NOT coalesce((v_slug_check ->> 'available')::boolean, false) THEN
        RAISE EXCEPTION '%', coalesce(v_slug_check ->> 'reason', 'Slug is unavailable.');
      END IF;
    END IF;
  END IF;

  -- Block non-admin/non-service edits to privileged columns
  IF TG_OP = 'UPDATE' AND NOT v_is_service_role AND NOT v_is_admin THEN
    IF NEW.is_verified IS DISTINCT FROM OLD.is_verified
      OR NEW.is_banned IS DISTINCT FROM OLD.is_banned
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.daily_upload_limit IS DISTINCT FROM OLD.daily_upload_limit
      OR NEW.linked_reciter_id IS DISTINCT FROM OLD.linked_reciter_id
      OR NEW.linked_author_id IS DISTINCT FROM OLD.linked_author_id
    THEN
      RAISE EXCEPTION 'Only Lawaih administrators can modify verification, ban status, role, or upload limits.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_creator_profile_changes ON public.creator_profiles;
CREATE TRIGGER trg_guard_creator_profile_changes
  BEFORE INSERT OR UPDATE ON public.creator_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_creator_profile_changes();

-- 4. Sync completed creator profile -> public.reciters & public.authors for 100% public UI parity
CREATE OR REPLACE FUNCTION public.sync_creator_to_public_entities()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reciter_id UUID;
  v_author_id UUID;
BEGIN
  IF NEW.onboarding_completed = true AND NEW.slug IS NOT NULL AND trim(NEW.display_name) <> '' THEN
    IF NEW.linked_reciter_id IS NULL THEN
      INSERT INTO public.reciters (
        name, slug, bio, avatar_url, banner_url, verified_badge, is_verified_sunni, monthly_listeners_display
      )
      VALUES (
        NEW.display_name,
        NEW.slug,
        NEW.bio,
        NEW.avatar_url,
        NEW.banner_url,
        NEW.is_verified,
        NOT NEW.is_banned,
        NEW.creator_type
      )
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        bio = EXCLUDED.bio,
        avatar_url = EXCLUDED.avatar_url,
        banner_url = EXCLUDED.banner_url,
        verified_badge = EXCLUDED.verified_badge,
        is_verified_sunni = EXCLUDED.is_verified_sunni
      RETURNING id INTO v_reciter_id;

      UPDATE public.creator_profiles
        SET linked_reciter_id = v_reciter_id
      WHERE id = NEW.id AND linked_reciter_id IS NULL;
    ELSE
      UPDATE public.reciters
      SET
        name = NEW.display_name,
        slug = NEW.slug,
        bio = NEW.bio,
        avatar_url = NEW.avatar_url,
        banner_url = NEW.banner_url,
        verified_badge = NEW.is_verified,
        is_verified_sunni = NOT NEW.is_banned
      WHERE id = NEW.linked_reciter_id;
    END IF;

    IF NEW.linked_author_id IS NULL THEN
      INSERT INTO public.authors (name, slug, era, bio, avatar_url, is_verified_sunni)
      VALUES (NEW.display_name, NEW.slug, 'Modern', NEW.bio, NEW.avatar_url, NOT NEW.is_banned)
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        bio = EXCLUDED.bio,
        avatar_url = EXCLUDED.avatar_url,
        is_verified_sunni = EXCLUDED.is_verified_sunni
      RETURNING id INTO v_author_id;

      UPDATE public.creator_profiles
        SET linked_author_id = v_author_id
      WHERE id = NEW.id AND linked_author_id IS NULL;
    ELSE
      UPDATE public.authors
      SET
        name = NEW.display_name,
        slug = NEW.slug,
        bio = NEW.bio,
        avatar_url = NEW.avatar_url,
        is_verified_sunni = NOT NEW.is_banned
      WHERE id = NEW.linked_author_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_creator_to_public_entities ON public.creator_profiles;
CREATE TRIGGER trg_sync_creator_to_public_entities
  AFTER INSERT OR UPDATE OF display_name, slug, bio, avatar_url, banner_url, is_verified, is_banned, onboarding_completed
  ON public.creator_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_creator_to_public_entities();

ALTER TABLE public.reciters
  ADD COLUMN IF NOT EXISTS banner_url TEXT,
  ADD COLUMN IF NOT EXISTS verified_badge BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_verified_sunni BOOLEAN NOT NULL DEFAULT true;

-- 5. Extend tracks & books for Creator Studio & Internet Archive lifecycle
ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ia_identifier TEXT,
  ADD COLUMN IF NOT EXISTS ia_filename TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'live',
  ADD COLUMN IF NOT EXISTS native_title TEXT,
  ADD COLUMN IF NOT EXISTS surah_number INTEGER,
  ADD COLUMN IF NOT EXISTS poet_name TEXT,
  ADD COLUMN IF NOT EXISTS language TEXT,
  ADD COLUMN IF NOT EXISTS is_quarantined BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_verified_sunni BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ia_identifier TEXT,
  ADD COLUMN IF NOT EXISTS ia_filename TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'live',
  ADD COLUMN IF NOT EXISTS native_title TEXT,
  ADD COLUMN IF NOT EXISTS publisher TEXT,
  ADD COLUMN IF NOT EXISTS is_quarantined BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_tracks_uploaded_by ON public.tracks (uploaded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_status ON public.tracks (status);
CREATE INDEX IF NOT EXISTS idx_books_uploaded_by ON public.books (uploaded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_books_status ON public.books (status);

-- 6. Dedicated track_lyrics table (Naat Sharif Kalam, Urdu/Arabic stanzas, optional LRC)
CREATE TABLE IF NOT EXISTS public.track_lyrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID NOT NULL UNIQUE REFERENCES public.tracks(id) ON DELETE CASCADE,
  poet_name TEXT,
  language TEXT NOT NULL DEFAULT 'ur' CHECK (language IN ('ur', 'ar', 'en', 'hi', 'fa')),
  is_rtl BOOLEAN NOT NULL DEFAULT true,
  plain_text TEXT NOT NULL DEFAULT '',
  lrc_content TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure columns exist even if public.track_lyrics already existed from an earlier pipeline
ALTER TABLE public.track_lyrics
  ADD COLUMN IF NOT EXISTS poet_name TEXT,
  ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'ur',
  ADD COLUMN IF NOT EXISTS is_rtl BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS plain_text TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS lrc_content TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_track_lyrics_track_id ON public.track_lyrics (track_id);

-- 7. Strict RLS Policies
ALTER TABLE public.creator_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.track_lyrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active creator profiles" ON public.creator_profiles;
CREATE POLICY "Public read active creator profiles" ON public.creator_profiles
  FOR SELECT
  USING (
    (onboarding_completed = true AND is_banned = false)
    OR auth.uid() = id
    OR public.is_lawaih_admin()
  );

DROP POLICY IF EXISTS "Creators update own profile" ON public.creator_profiles;
CREATE POLICY "Creators update own profile" ON public.creator_profiles
  FOR UPDATE
  USING (auth.uid() = id OR public.is_lawaih_admin())
  WITH CHECK (auth.uid() = id OR public.is_lawaih_admin());

DROP POLICY IF EXISTS "Creators insert own profile" ON public.creator_profiles;
CREATE POLICY "Creators insert own profile" ON public.creator_profiles
  FOR INSERT
  WITH CHECK (auth.uid() = id OR public.is_lawaih_admin());

DROP POLICY IF EXISTS "Public read track_lyrics" ON public.track_lyrics;
CREATE POLICY "Public read track_lyrics" ON public.track_lyrics
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Creators manage own track_lyrics" ON public.track_lyrics;
CREATE POLICY "Creators manage own track_lyrics" ON public.track_lyrics
  FOR ALL
  USING (
    public.is_lawaih_admin()
    OR created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.tracks t WHERE t.id::text = track_lyrics.track_id::text AND t.uploaded_by = auth.uid())
  )
  WITH CHECK (
    public.is_lawaih_admin()
    OR created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.tracks t WHERE t.id::text = track_lyrics.track_id::text AND t.uploaded_by = auth.uid())
  );

-- Allow creators to read/update metadata on their own tracks & books (deletions go via delete-media Edge Function)
DROP POLICY IF EXISTS "Creators read own tracks" ON public.tracks;
CREATE POLICY "Creators read own tracks" ON public.tracks
  FOR SELECT
  USING (
    (is_quarantined = false AND is_verified_sunni = true AND status = 'live')
    OR uploaded_by = auth.uid()
    OR public.is_lawaih_admin()
  );

DROP POLICY IF EXISTS "Creators update own tracks metadata" ON public.tracks;
CREATE POLICY "Creators update own tracks metadata" ON public.tracks
  FOR UPDATE
  USING (uploaded_by = auth.uid() OR public.is_lawaih_admin())
  WITH CHECK (uploaded_by = auth.uid() OR public.is_lawaih_admin());

DROP POLICY IF EXISTS "Creators read own books" ON public.books;
CREATE POLICY "Creators read own books" ON public.books
  FOR SELECT
  USING (
    (is_quarantined = false AND is_verified_sunni = true AND status = 'live')
    OR uploaded_by = auth.uid()
    OR public.is_lawaih_admin()
  );

DROP POLICY IF EXISTS "Creators update own books metadata" ON public.books;
CREATE POLICY "Creators update own books metadata" ON public.books
  FOR UPDATE
  USING (uploaded_by = auth.uid() OR public.is_lawaih_admin())
  WITH CHECK (uploaded_by = auth.uid() OR public.is_lawaih_admin());

-- Audit content_reports RLS: insert-only for anon/authenticated, read/manage only for admins
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public insert content_reports" ON public.content_reports;
CREATE POLICY "Public insert content_reports" ON public.content_reports
  FOR INSERT
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admin read content_reports" ON public.content_reports;
CREATE POLICY "Admin read content_reports" ON public.content_reports
  FOR SELECT
  USING (public.is_lawaih_admin());

-- 8. Unified Public Views (exclude unavailable/deleted items & banned creators)
DROP FUNCTION IF EXISTS public.search_tracks_paginated(TEXT, TEXT, UUID, INTEGER, INTEGER);
DROP VIEW IF EXISTS public.public_verified_tracks CASCADE;

ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS category_slug TEXT,
  ADD COLUMN IF NOT EXISTS quran_com_reciter_id INTEGER,
  ADD COLUMN IF NOT EXISTS ayah_timestamps JSONB,
  ADD COLUMN IF NOT EXISTS is_live_stream BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_verified_partner BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS related_book_id UUID;

CREATE VIEW public.public_verified_tracks AS
SELECT
  t.id,
  t.title,
  t.reciter_id,
  t.category_id,
  coalesce(t.category_slug, c.slug) AS category_slug,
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
  t.uploaded_by,
  t.ia_identifier,
  t.ia_filename,
  t.native_title,
  t.poet_name,
  t.language,
  t.created_at,
  r.name AS reciter_name,
  r.slug AS reciter_slug,
  r.avatar_url AS reciter_avatar_url,
  r.verified_badge AS reciter_verified,
  r.monthly_listeners_display AS reciter_listeners,
  c.name AS category_name
FROM public.tracks t
JOIN public.reciters r ON r.id = t.reciter_id
JOIN public.categories c ON c.id = t.category_id
LEFT JOIN public.creator_profiles cp ON cp.id = t.uploaded_by
WHERE t.is_quarantined = false
  AND t.is_verified_sunni = true
  AND t.status = 'live'
  AND r.is_verified_sunni = true
  AND c.is_active = true
  AND coalesce(cp.is_banned, false) = false;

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
WHERE b.is_quarantined = false
  AND b.is_verified_sunni = true
  AND b.status = 'live'
  AND a.is_verified_sunni = true
  AND coalesce(cp.is_banned, false) = false;

DROP VIEW IF EXISTS public.public_verified_reciters CASCADE;
CREATE VIEW public.public_verified_reciters AS
SELECT r.*
FROM public.reciters r
WHERE r.is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD')
      AND lower(r.name) LIKE '%' || mr.pattern || '%'
  );

GRANT SELECT ON public.public_verified_tracks, public.public_verified_books, public.public_verified_reciters TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_tracks_paginated(TEXT, TEXT, UUID, INTEGER, INTEGER) TO anon, authenticated;

-- 9. Supabase Storage Buckets for Avatars, Banners & Cover Artwork
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('creator-avatars', 'creator-avatars', true, 262144, ARRAY['image/webp', 'image/jpeg', 'image/png']),
  ('creator-banners', 'creator-banners', true, 409600, ARRAY['image/webp', 'image/jpeg', 'image/png']),
  ('creator-covers', 'creator-covers', true, 307200, ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public read creator media buckets" ON storage.objects;
CREATE POLICY "Public read creator media buckets" ON storage.objects
  FOR SELECT
  USING (bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers'));

DROP POLICY IF EXISTS "Creators upload own folder media" ON storage.objects;
CREATE POLICY "Creators upload own folder media" ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Creators update own folder media" ON storage.objects;
CREATE POLICY "Creators update own folder media" ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Creators delete own folder media" ON storage.objects;
CREATE POLICY "Creators delete own folder media" ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers')
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_lawaih_admin())
  );

-- ============================================================================
-- ONE-TIME ADMIN BOOTSTRAP (Run after signing in once on creators.lawaih.zainaxes.com):
-- UPDATE public.creator_profiles SET role = 'admin', is_verified = true WHERE email = 'your-admin@zainaxes.com';
-- ============================================================================
