-- Migration p11: Lawaih for Creators — Unified Profiles, Storage Buckets, IA Upload Metadata, RLS & Slug Protection

-- 1. Ensure is_quarantined exists on reciters and authors for unified moderation / ban enforcement
ALTER TABLE public.reciters
  ADD COLUMN IF NOT EXISTS is_quarantined BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.authors
  ADD COLUMN IF NOT EXISTS is_quarantined BOOLEAN NOT NULL DEFAULT false;

-- 2. creator_profiles (1:1 with auth.users, synced cleanly to reciters & authors for 100% public ReciterScreen parity)
CREATE TABLE IF NOT EXISTS public.creator_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  slug TEXT UNIQUE NOT NULL,
  creator_type TEXT NOT NULL DEFAULT 'Reciter'
    CHECK (creator_type IN (
      'Qari / Reciter',
      'Naat Khawan',
      'Scholar / Speaker',
      'Publisher / Library',
      'Community Archivist',
      'Reciter'
    )),
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  banner_url TEXT,
  role TEXT NOT NULL DEFAULT 'creator' CHECK (role IN ('creator', 'admin')),
  is_verified BOOLEAN NOT NULL DEFAULT false,
  is_banned BOOLEAN NOT NULL DEFAULT false,
  daily_upload_limit INTEGER NOT NULL DEFAULT 5 CHECK (daily_upload_limit BETWEEN 0 AND 500),
  onboarding_completed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_creator_profiles_slug ON public.creator_profiles (lower(slug));
CREATE INDEX IF NOT EXISTS idx_creator_profiles_role ON public.creator_profiles (role);

-- Helper: admin check (SECURITY DEFINER without exposing caller to RLS recursion)
CREATE OR REPLACE FUNCTION public.is_creator_admin(p_uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.creator_profiles cp
    WHERE cp.id = p_uid
      AND cp.role = 'admin'
      AND cp.is_banned = false
  );
$$;

REVOKE ALL ON FUNCTION public.is_creator_admin(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_creator_admin(UUID) TO authenticated, service_role;

-- Reserved slugs that creators may never register
CREATE OR REPLACE FUNCTION public.is_reserved_creator_slug(p_slug TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT lower(trim(coalesce(p_slug, ''))) = ANY (ARRAY[
    'admin', 'administrator', 'lawaih', 'official', 'support', 'staff',
    'moderator', 'quran', 'naat', 'naats', 'bayan', 'bayans', 'book',
    'books', 'azkar', 'nasheed', 'nasheeds', 'radio', 'radios', 'search',
    'scholar', 'scholars', 'collection', 'collections', 'track', 'tracks',
    'playlist', 'playlists', 'library', 'offline', 'tools', 'about',
    'privacy', 'terms', 'dmca', 'copyright', 'contact', 'creators',
    'studio', 'login', 'onboarding', 'dashboard', 'upload', 'uploads',
    'content', 'profile', 'api', 'sitemap', 'robots', 'get-started',
    'access', 'publishing', 'guide', 'root', 'system', 'null', 'undefined',
    'unknown', 'zainaxes'
  ]);
$$;

-- Trigger 1: Auto-provision creator_profiles when user signs up via Google OAuth or Email OTP
CREATE OR REPLACE FUNCTION public.handle_new_creator_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_name TEXT;
  v_avatar TEXT;
  v_temp_slug TEXT;
BEGIN
  v_name := trim(coalesce(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(coalesce(NEW.email, ''), '@', 1),
    'Creator'
  ));
  IF char_length(v_name) < 2 THEN
    v_name := 'Creator';
  END IF;
  v_avatar := coalesce(
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.raw_user_meta_data->>'picture'
  );
  v_temp_slug := 'creator-' || substr(replace(NEW.id::text, '-', ''), 1, 12);

  INSERT INTO public.creator_profiles (
    id, email, display_name, slug, avatar_url
  ) VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    left(v_name, 80),
    v_temp_slug,
    v_avatar
  )
  ON CONFLICT (id) DO UPDATE
    SET email = CASE WHEN coalesce(public.creator_profiles.email, '') = '' THEN EXCLUDED.email ELSE public.creator_profiles.email END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_creator_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_creator_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_creator_user();

-- Backfill existing auth.users if any exist
INSERT INTO public.creator_profiles (id, email, display_name, slug, avatar_url)
SELECT
  u.id,
  coalesce(u.email, ''),
  left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(coalesce(u.email, ''), '@', 1), 'Creator'), 80),
  'creator-' || substr(replace(u.id::text, '-', ''), 1, 12),
  coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture')
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- Trigger 2: Impersonation slug protection + non-admin field freeze on creator_profiles
CREATE OR REPLACE FUNCTION public.trg_protect_creator_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_privileged BOOLEAN;
  v_slug TEXT;
BEGIN
  v_is_privileged := (
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR (auth.uid() IS NOT NULL AND public.is_creator_admin(auth.uid()))
  );

  NEW.updated_at := now();
  v_slug := lower(trim(coalesce(NEW.slug, '')));
  NEW.slug := v_slug;

  IF TG_OP = 'UPDATE' AND NOT v_is_privileged THEN
    IF NEW.is_verified IS DISTINCT FROM OLD.is_verified
       OR NEW.is_banned IS DISTINCT FROM OLD.is_banned
       OR NEW.role IS DISTINCT FROM OLD.role
       OR NEW.daily_upload_limit IS DISTINCT FROM OLD.daily_upload_limit
       OR NEW.email IS DISTINCT FROM OLD.email
    THEN
      RAISE EXCEPTION 'Insufficient privileges to modify verification, role, ban status, or upload limits';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' AND NOT v_is_privileged THEN
    NEW.role := 'creator';
    NEW.is_verified := false;
    NEW.is_banned := false;
  END IF;

  -- Validate slug format & anti-impersonation whenever onboarding_completed is true or slug is customized
  IF NEW.onboarding_completed = true OR (TG_OP = 'UPDATE' AND NEW.slug IS DISTINCT FROM OLD.slug) THEN
    IF v_slug !~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$' THEN
      RAISE EXCEPTION 'Slug must be 3-60 lowercase letters, numbers, or hyphens';
    END IF;
    IF public.is_reserved_creator_slug(v_slug) THEN
      RAISE EXCEPTION 'This profile URL is reserved by Lawaih';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.reciters r
      WHERE lower(r.slug) = v_slug AND r.id <> NEW.id
    ) OR EXISTS (
      SELECT 1 FROM public.authors a
      WHERE lower(a.slug) = v_slug AND a.id <> NEW.id
    ) OR EXISTS (
      SELECT 1 FROM public.creator_profiles cp
      WHERE lower(cp.slug) = v_slug AND cp.id <> NEW.id
    ) THEN
      RAISE EXCEPTION 'This scholar or creator URL is already claimed';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_creator_profile ON public.creator_profiles;
CREATE TRIGGER trg_protect_creator_profile
  BEFORE INSERT OR UPDATE ON public.creator_profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_creator_profile();

-- Trigger 3: Unify creator_profiles -> public.reciters & public.authors for 100% UI parity on /scholar/:slug
CREATE OR REPLACE FUNCTION public.trg_sync_creator_to_scholar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_safe_name TEXT;
BEGIN
  IF NEW.onboarding_completed = false THEN
    RETURN NEW;
  END IF;

  v_safe_name := coalesce(nullif(trim(NEW.display_name), ''), 'Lawaih Creator');

  INSERT INTO public.reciters (
    id, name, slug, bio, avatar_url, banner_url,
    verified_badge, monthly_listeners_display, is_verified_sunni, is_quarantined
  ) VALUES (
    NEW.id,
    v_safe_name,
    NEW.slug,
    NEW.bio,
    NEW.avatar_url,
    NEW.banner_url,
    NEW.is_verified,
    coalesce(nullif(NEW.creator_type, ''), 'Lawaih Creator'),
    true,
    NEW.is_banned
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    slug = EXCLUDED.slug,
    bio = EXCLUDED.bio,
    avatar_url = EXCLUDED.avatar_url,
    banner_url = EXCLUDED.banner_url,
    verified_badge = EXCLUDED.verified_badge,
    monthly_listeners_display = EXCLUDED.monthly_listeners_display,
    is_verified_sunni = NOT NEW.is_banned,
    is_quarantined = NEW.is_banned;

  INSERT INTO public.authors (
    id, name, slug, era, bio, avatar_url, is_verified_sunni, is_quarantined
  ) VALUES (
    NEW.id,
    v_safe_name,
    NEW.slug,
    'Modern',
    NEW.bio,
    NEW.avatar_url,
    NOT NEW.is_banned,
    NEW.is_banned
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    slug = EXCLUDED.slug,
    bio = EXCLUDED.bio,
    avatar_url = EXCLUDED.avatar_url,
    is_verified_sunni = NOT NEW.is_banned,
    is_quarantined = NEW.is_banned;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_sync_creator_to_scholar() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_creator_to_scholar ON public.creator_profiles;
CREATE TRIGGER trg_sync_creator_to_scholar
  AFTER INSERT OR UPDATE ON public.creator_profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_creator_to_scholar();

-- Helper RPC for live onboarding slug availability check (checks reserved + reciters + authors + creators)
CREATE OR REPLACE FUNCTION public.check_creator_slug_available(p_slug TEXT, p_self_id UUID DEFAULT auth.uid())
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_slug TEXT := lower(trim(coalesce(p_slug, '')));
BEGIN
  IF v_slug !~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$' THEN
    RETURN jsonb_build_object('available', false, 'reason', 'Use 3-60 lowercase letters, numbers, or hyphens.');
  END IF;
  IF public.is_reserved_creator_slug(v_slug) THEN
    RETURN jsonb_build_object('available', false, 'reason', 'This URL is reserved.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.reciters r WHERE lower(r.slug) = v_slug AND (p_self_id IS NULL OR r.id <> p_self_id))
     OR EXISTS (SELECT 1 FROM public.authors a WHERE lower(a.slug) = v_slug AND (p_self_id IS NULL OR a.id <> p_self_id))
     OR EXISTS (SELECT 1 FROM public.creator_profiles cp WHERE lower(cp.slug) = v_slug AND (p_self_id IS NULL OR cp.id <> p_self_id))
  THEN
    RETURN jsonb_build_object('available', false, 'reason', 'This handle is already claimed.');
  END IF;
  RETURN jsonb_build_object('available', true, 'slug', v_slug);
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_creator_slug_available(TEXT, UUID) TO anon, authenticated;

-- 3. RLS on creator_profiles
ALTER TABLE public.creator_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Creators read own profile" ON public.creator_profiles;
CREATE POLICY "Creators read own profile"
  ON public.creator_profiles FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = id OR public.is_creator_admin((select auth.uid())));

DROP POLICY IF EXISTS "Creators update own profile" ON public.creator_profiles;
CREATE POLICY "Creators update own profile"
  ON public.creator_profiles FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = id OR public.is_creator_admin((select auth.uid())))
  WITH CHECK ((select auth.uid()) = id OR public.is_creator_admin((select auth.uid())));

GRANT SELECT, UPDATE ON public.creator_profiles TO authenticated;
GRANT ALL ON public.creator_profiles TO service_role;

-- 4. Extend tracks and books with creator attribution + Internet Archive storage pointers
ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES public.creator_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ia_identifier TEXT,
  ADD COLUMN IF NOT EXISTS ia_filename TEXT;

ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES public.creator_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ia_identifier TEXT,
  ADD COLUMN IF NOT EXISTS ia_filename TEXT;

CREATE INDEX IF NOT EXISTS idx_tracks_uploaded_by ON public.tracks (uploaded_by) WHERE uploaded_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_books_uploaded_by ON public.books (uploaded_by) WHERE uploaded_by IS NOT NULL;

-- Expand allowed status values to support 'live', 'pending_ia_delete', and 'deleted' alongside 'active'
ALTER TABLE public.tracks DROP CONSTRAINT IF EXISTS tracks_status_check;
ALTER TABLE public.tracks
  ADD CONSTRAINT tracks_status_check
  CHECK (status IN ('active', 'live', 'unavailable', 'quarantined', 'pending_ia_delete', 'deleted'));

ALTER TABLE public.books DROP CONSTRAINT IF EXISTS books_status_check;
ALTER TABLE public.books
  ADD CONSTRAINT books_status_check
  CHECK (status IN ('active', 'live', 'unavailable', 'quarantined', 'pending_ia_delete', 'deleted'));

-- Update partial active indexes & covering indexes for BOTH 'active' AND 'live'
CREATE INDEX IF NOT EXISTS idx_tracks_active_live_featured_created
  ON public.tracks (is_featured DESC, created_at DESC)
  WHERE status IN ('active', 'live') AND is_quarantined = false AND is_verified_sunni = true;

CREATE INDEX IF NOT EXISTS idx_books_active_live_featured_created
  ON public.books (is_featured DESC, created_at DESC)
  WHERE status IN ('active', 'live') AND is_quarantined = false AND is_verified_sunni = true;

-- Creator + Admin RLS policies on tracks, books, and track_lyrics
ALTER POLICY "Public read books" ON public.books
  USING (
    (status IN ('active', 'live') AND is_quarantined = false AND is_verified_sunni = true)
    OR ((select auth.uid()) IS NOT NULL AND (uploaded_by = (select auth.uid()) OR public.is_creator_admin((select auth.uid()))))
  );

ALTER POLICY "Public read tracks" ON public.tracks
  USING (
    (status IN ('active', 'live') AND is_quarantined = false AND is_verified_sunni = true)
    OR ((select auth.uid()) IS NOT NULL AND (uploaded_by = (select auth.uid()) OR public.is_creator_admin((select auth.uid()))))
  );

ALTER POLICY "Public read reciters" ON public.reciters
  USING (is_quarantined = false OR ((select auth.uid()) IS NOT NULL AND public.is_creator_admin((select auth.uid()))));

ALTER POLICY "Public read authors" ON public.authors
  USING ((is_verified_sunni = true AND is_quarantined = false) OR ((select auth.uid()) IS NOT NULL AND public.is_creator_admin((select auth.uid()))));

DROP POLICY IF EXISTS "Creators update own tracks" ON public.tracks;
CREATE POLICY "Creators update own tracks"
  ON public.tracks FOR UPDATE
  TO authenticated
  USING (uploaded_by = (select auth.uid()) OR public.is_creator_admin((select auth.uid())))
  WITH CHECK (uploaded_by = (select auth.uid()) OR public.is_creator_admin((select auth.uid())));

DROP POLICY IF EXISTS "Creators update own books" ON public.books;
CREATE POLICY "Creators update own books"
  ON public.books FOR UPDATE
  TO authenticated
  USING (uploaded_by = (select auth.uid()) OR public.is_creator_admin((select auth.uid())))
  WITH CHECK (uploaded_by = (select auth.uid()) OR public.is_creator_admin((select auth.uid())));

DROP POLICY IF EXISTS "Creators manage own track_lyrics" ON public.track_lyrics;
CREATE POLICY "Creators manage own track_lyrics"
  ON public.track_lyrics FOR ALL
  TO authenticated
  USING (
    public.is_creator_admin((select auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.tracks t
      WHERE t.id = track_lyrics.track_id AND t.uploaded_by = (select auth.uid())
    )
  )
  WITH CHECK (
    public.is_creator_admin((select auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.tracks t
      WHERE t.id = track_lyrics.track_id AND t.uploaded_by = (select auth.uid())
    )
  );

GRANT SELECT, UPDATE ON public.tracks, public.books TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.track_lyrics TO authenticated;

-- Admin read access on content_reports
DROP POLICY IF EXISTS "Admins read content_reports" ON public.content_reports;
CREATE POLICY "Admins read content_reports"
  ON public.content_reports FOR SELECT
  TO authenticated
  USING (public.is_creator_admin((select auth.uid())));
GRANT SELECT, UPDATE ON public.content_reports TO authenticated;

-- 5. Rebuild public_verified_* views (security_invoker = true) filtering banned creators and non-live statuses
CREATE OR REPLACE VIEW public.public_verified_reciters
WITH (security_invoker = true) AS
SELECT
  r.id, r.name, r.slug, r.bio, r.avatar_url, r.banner_url,
  r.verified_badge, r.monthly_listeners_display, r.created_at, r.is_verified_sunni
FROM public.reciters r
WHERE r.is_quarantined = false
  AND NOT EXISTS (
    SELECT 1 FROM public.creator_profiles cp
    WHERE cp.id = r.id AND cp.is_banned = true
  );

CREATE OR REPLACE VIEW public.public_verified_authors
WITH (security_invoker = true) AS
SELECT
  a.id, a.name, a.slug, a.era, a.bio, a.avatar_url, a.is_verified_sunni, a.created_at
FROM public.authors a
WHERE a.is_verified_sunni = true
  AND a.is_quarantined = false
  AND NOT EXISTS (
    SELECT 1 FROM public.creator_profiles cp
    WHERE cp.id = a.id AND cp.is_banned = true
  );

CREATE OR REPLACE VIEW public.public_verified_tracks
WITH (security_invoker = true) AS
SELECT
  t.id, t.external_id, t.title, t.reciter_id, t.category_id,
  t.genre_tags, t.album_or_collection, t.cover_url,
  t.audio_64k_url, t.audio_320k_url, t.video_480p_url, t.video_720p_url,
  t.duration_sec, t.lyrics_or_translation, t.is_featured, t.created_at,
  t.is_verified_sunni, t.is_quarantined, t.related_book_id, t.is_verified_partner,
  r.name AS reciter_name, r.slug AS reciter_slug, r.avatar_url AS reciter_avatar_url,
  r.verified_badge AS reciter_verified, r.monthly_listeners_display AS reciter_listeners,
  c.name AS category_name, c.slug AS category_slug,
  t.uploaded_by
FROM public.tracks t
JOIN public.reciters r ON r.id = t.reciter_id
JOIN public.categories c ON c.id = t.category_id
WHERE t.status IN ('active', 'live')
  AND t.is_quarantined = false
  AND t.is_verified_sunni = true
  AND r.is_quarantined = false
  AND c.is_active = true
  AND (
    t.uploaded_by IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM public.creator_profiles cp
      WHERE cp.id = t.uploaded_by AND cp.is_banned = true
    )
  );

CREATE OR REPLACE VIEW public.public_verified_books
WITH (security_invoker = true) AS
SELECT
  b.id, b.external_id, b.title, b.author_id, b.language, b.category,
  b.cover_url, b.pdf_url, b.epub_or_text_url, b.page_count, b.file_size_mb,
  b.description, b.is_featured, b.is_verified_sunni, b.is_quarantined,
  b.created_at, b.related_track_id, b.is_verified_partner,
  a.name AS author_name, a.slug AS author_slug, a.era AS author_era, a.avatar_url AS author_avatar_url,
  b.uploaded_by
FROM public.books b
JOIN public.authors a ON a.id = b.author_id
WHERE b.status IN ('active', 'live')
  AND b.is_quarantined = false
  AND b.is_verified_sunni = true
  AND a.is_verified_sunni = true
  AND a.is_quarantined = false
  AND (
    b.uploaded_by IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM public.creator_profiles cp
      WHERE cp.id = b.uploaded_by AND cp.is_banned = true
    )
  );

CREATE OR REPLACE FUNCTION public.search_tracks_paginated(
  p_query TEXT DEFAULT '',
  p_category_slug TEXT DEFAULT NULL,
  p_reciter_id UUID DEFAULT NULL,
  p_limit INTEGER DEFAULT 30,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE(
  id UUID, title TEXT, reciter_id UUID, category_id UUID, genre_tags TEXT[],
  album_or_collection TEXT, cover_url TEXT, audio_64k_url TEXT, audio_320k_url TEXT,
  video_480p_url TEXT, video_720p_url TEXT, duration_sec INTEGER,
  lyrics_or_translation TEXT, is_featured BOOLEAN, is_verified_sunni BOOLEAN,
  created_at TIMESTAMPTZ, reciter_name TEXT, reciter_slug TEXT,
  reciter_avatar_url TEXT, reciter_verified BOOLEAN, category_name TEXT, category_slug TEXT
)
LANGUAGE sql
STABLE
SET search_path = 'public', 'extensions'
AS $$
  SELECT
    t.id, t.title, t.reciter_id, t.category_id, t.genre_tags,
    t.album_or_collection, t.cover_url, t.audio_64k_url, t.audio_320k_url,
    t.video_480p_url, t.video_720p_url, t.duration_sec,
    t.lyrics_or_translation, t.is_featured, t.is_verified_sunni,
    t.created_at, r.name AS reciter_name, r.slug AS reciter_slug,
    r.avatar_url AS reciter_avatar_url, r.verified_badge AS reciter_verified,
    c.name AS category_name, c.slug AS category_slug
  FROM public.tracks t
  JOIN public.reciters r ON r.id = t.reciter_id
  JOIN public.categories c ON c.id = t.category_id
  WHERE t.status IN ('active', 'live')
    AND t.is_quarantined = false
    AND t.is_verified_sunni = true
    AND r.is_quarantined = false
    AND c.is_active = true
    AND (
      t.uploaded_by IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM public.creator_profiles cp
        WHERE cp.id = t.uploaded_by AND cp.is_banned = true
      )
    )
    AND (
      p_category_slug IS NULL
      OR p_category_slug = 'all'
      OR c.slug = p_category_slug
      OR (p_category_slug = 'quran' AND c.slug = 'quran-tilawat')
      OR (p_category_slug = 'naats' AND c.slug IN ('naat-sharif', 'hamd', 'manqabat', 'qasida-burda-shareef'))
      OR (p_category_slug = 'bayans' AND c.slug IN ('bayan-lectures', 'tafsir-dars', 'dars-e-fiqah', 'dars-e-hadees'))
      OR (p_category_slug = 'nasheeds' AND c.slug = 'vocals-only-nasheed')
      OR (p_category_slug = 'azkar' AND c.slug IN ('morning-evening-azkar', 'seerah-durood', 'azan'))
    )
    AND (p_reciter_id IS NULL OR t.reciter_id = p_reciter_id)
    AND (
      coalesce(trim(p_query), '') = ''
      OR t.title ILIKE '%' || trim(p_query) || '%'
      OR r.name ILIKE '%' || trim(p_query) || '%'
      OR t.album_or_collection ILIKE '%' || trim(p_query) || '%'
    )
  ORDER BY
    CASE WHEN coalesce(trim(p_query), '') = '' THEN 0
         ELSE greatest(similarity(t.title, trim(p_query)), similarity(r.name, trim(p_query)))
    END DESC,
    t.is_featured DESC,
    t.created_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 30), 100))
  OFFSET greatest(0, coalesce(p_offset, 0));
$$;

GRANT SELECT ON public.public_verified_reciters, public.public_verified_authors, public.public_verified_tracks, public.public_verified_books TO anon, authenticated;

-- 6. Public Storage buckets for creator avatars, banners, and release artwork
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('creator-avatars', 'creator-avatars', true, 524288, ARRAY['image/webp', 'image/jpeg', 'image/png']),
  ('creator-banners', 'creator-banners', true, 524288, ARRAY['image/webp', 'image/jpeg', 'image/png']),
  ('creator-covers', 'creator-covers', true, 524288, ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public read creator media" ON storage.objects;
CREATE POLICY "Public read creator media"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers'));

DROP POLICY IF EXISTS "Creators upload own media" ON storage.objects;
CREATE POLICY "Creators upload own media"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers')
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "Creators update own media" ON storage.objects;
CREATE POLICY "Creators update own media"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers')
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  )
  WITH CHECK (
    bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers')
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "Creators delete own media" ON storage.objects;
CREATE POLICY "Creators delete own media"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('creator-avatars', 'creator-banners', 'creator-covers')
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );
