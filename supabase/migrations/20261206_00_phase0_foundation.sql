-- ============================================================================
-- LAWAIH PHASE 0: BACKEND FOUNDATION LOCK
-- Internet Archive IAS3 + Hot-Tier R2 Proxy + Auth/Library RLS + /api/v1 Contract
-- 100% Idempotent Migration (safe to re-run at any time)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTEND CATALOG TABLES FOR HYBRID INTERNET ARCHIVE + HOT-TIER R2 STORAGE
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tracks' AND table_type = 'BASE TABLE'
  ) THEN
    ALTER TABLE public.tracks
      ADD COLUMN IF NOT EXISTS storage_provider text DEFAULT 'internet_archive',
      ADD COLUMN IF NOT EXISTS ia_identifier text,
      ADD COLUMN IF NOT EXISTS ia_file_master text,
      ADD COLUMN IF NOT EXISTS ia_file_low text,
      ADD COLUMN IF NOT EXISTS r2_hot_key text,
      ADD COLUMN IF NOT EXISTS r2_hot_expires_at timestamptz,
      ADD COLUMN IF NOT EXISTS audio_sha256 text,
      ADD COLUMN IF NOT EXISTS duration_sec integer,
      ADD COLUMN IF NOT EXISTS lufs_integrated real DEFAULT -14.0,
      ADD COLUMN IF NOT EXISTS true_peak_db real DEFAULT -1.0,
      ADD COLUMN IF NOT EXISTS moderation_status text DEFAULT 'verified',
      ADD COLUMN IF NOT EXISTS moderation_reason text,
      ADD COLUMN IF NOT EXISTS uploader_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS hot_play_count integer DEFAULT 0,
      ADD COLUMN IF NOT EXISTS is_featured boolean DEFAULT false;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'tracks_storage_provider_check'
    ) THEN
      ALTER TABLE public.tracks
        ADD CONSTRAINT tracks_storage_provider_check
        CHECK (storage_provider IN ('internet_archive', 'r2', 'hybrid'));
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'tracks_moderation_status_check'
    ) THEN
      ALTER TABLE public.tracks
        ADD CONSTRAINT tracks_moderation_status_check
        CHECK (moderation_status IN ('draft', 'processing', 'pending_review', 'verified', 'rejected'));
    END IF;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tracks_audio_sha256_unique
  ON public.tracks (audio_sha256)
  WHERE audio_sha256 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tracks_ia_identifier
  ON public.tracks (ia_identifier)
  WHERE ia_identifier IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tracks_r2_hot_active
  ON public.tracks (r2_hot_expires_at)
  WHERE r2_hot_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tracks_uploader_status
  ON public.tracks (uploader_user_id, moderation_status)
  WHERE uploader_user_id IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'books' AND table_type = 'BASE TABLE'
  ) THEN
    ALTER TABLE public.books
      ADD COLUMN IF NOT EXISTS storage_provider text DEFAULT 'internet_archive',
      ADD COLUMN IF NOT EXISTS ia_identifier text,
      ADD COLUMN IF NOT EXISTS ia_file_master text,
      ADD COLUMN IF NOT EXISTS ia_file_low text,
      ADD COLUMN IF NOT EXISTS r2_hot_key text,
      ADD COLUMN IF NOT EXISTS r2_hot_expires_at timestamptz,
      ADD COLUMN IF NOT EXISTS audio_sha256 text,
      ADD COLUMN IF NOT EXISTS moderation_status text DEFAULT 'verified',
      ADD COLUMN IF NOT EXISTS uploader_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'books_storage_provider_check'
    ) THEN
      ALTER TABLE public.books
        ADD CONSTRAINT books_storage_provider_check
        CHECK (storage_provider IN ('internet_archive', 'r2', 'hybrid'));
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'books_moderation_status_check'
    ) THEN
      ALTER TABLE public.books
        ADD CONSTRAINT books_moderation_status_check
        CHECK (moderation_status IN ('draft', 'processing', 'pending_review', 'verified', 'rejected'));
    END IF;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_books_sha256_unique
  ON public.books (audio_sha256)
  WHERE audio_sha256 IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. CORE USER, LIBRARY, SYNC & MODERATION TABLES
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  role text NOT NULL DEFAULT 'listener' CHECK (role IN ('listener', 'creator', 'admin')),
  verified_scholar_id uuid,
  preferred_languages text[] NOT NULL DEFAULT ARRAY['ur', 'ar', 'en']::text[],
  default_qari_id uuid,
  audio_quality_pref text NOT NULL DEFAULT 'auto' CHECK (audio_quality_pref IN ('auto', 'low', 'medium', 'high')),
  sleep_exclude_taste boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_saved_tracks (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  track_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, track_id)
);

CREATE INDEX IF NOT EXISTS idx_user_saved_tracks_cursor
  ON public.user_saved_tracks (user_id, created_at DESC, track_id DESC);

CREATE TABLE IF NOT EXISTS public.user_followed_scholars (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scholar_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scholar_id)
);

CREATE INDEX IF NOT EXISTS idx_user_followed_scholars_user
  ON public.user_followed_scholars (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.user_playlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  description text DEFAULT '',
  is_public boolean NOT NULL DEFAULT false,
  artwork_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_playlists_user
  ON public.user_playlists (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.playlist_tracks (
  playlist_id uuid NOT NULL REFERENCES public.user_playlists(id) ON DELETE CASCADE,
  track_id uuid NOT NULL,
  position integer NOT NULL DEFAULT 0,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (playlist_id, track_id)
);

CREATE INDEX IF NOT EXISTS idx_playlist_tracks_order
  ON public.playlist_tracks (playlist_id, position ASC, added_at ASC);

CREATE TABLE IF NOT EXISTS public.user_playback_state (
  user_id uuid PRIMARY KEY,
  active_device_id text,
  track_id uuid,
  position_ms bigint NOT NULL DEFAULT 0,
  ayah_key text,
  is_playing boolean NOT NULL DEFAULT false,
  playback_rate real NOT NULL DEFAULT 1.0,
  queue_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure Phase 0 columns exist if user_playback_state was already created by Phase 4
ALTER TABLE public.user_playback_state
  ADD COLUMN IF NOT EXISTS ayah_key text,
  ADD COLUMN IF NOT EXISTS queue_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.content_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  track_id uuid NOT NULL,
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 2 AND 120),
  details text DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.content_reports
  ADD COLUMN IF NOT EXISTS reporter_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS details text DEFAULT '',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open';

CREATE INDEX IF NOT EXISTS idx_content_reports_status
  ON public.content_reports (status, created_at DESC);

-- Auto-create user_profiles row on new Supabase Auth signups (idempotent)
CREATE OR REPLACE FUNCTION public.handle_new_lawaih_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (id, display_name)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'display_name'), ''), split_part(COALESCE(NEW.email, 'Listener'), '@', 1))
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_lawaih_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_lawaih_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_lawaih_user();

-- ----------------------------------------------------------------------------
-- 3. STRICT ROW-LEVEL SECURITY (RLS) ON ALL USER & CREATOR TABLES
-- ----------------------------------------------------------------------------

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_saved_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_followed_scholars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlist_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_playback_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

-- user_profiles: strict self-only read/write (cannot self-escalate role via RLS)
DROP POLICY IF EXISTS "user_profiles_select_own" ON public.user_profiles;
CREATE POLICY "user_profiles_select_own"
  ON public.user_profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS "user_profiles_insert_own" ON public.user_profiles;
CREATE POLICY "user_profiles_insert_own"
  ON public.user_profiles FOR INSERT
  TO authenticated
  WITH CHECK (id = auth.uid() AND role = 'listener');

DROP POLICY IF EXISTS "user_profiles_update_own" ON public.user_profiles;
CREATE POLICY "user_profiles_update_own"
  ON public.user_profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    AND role = (SELECT up.role FROM public.user_profiles up WHERE up.id = auth.uid())
  );

-- user_saved_tracks: strict owner only
DROP POLICY IF EXISTS "user_saved_tracks_all_own" ON public.user_saved_tracks;
CREATE POLICY "user_saved_tracks_all_own"
  ON public.user_saved_tracks FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- user_followed_scholars: strict owner only
DROP POLICY IF EXISTS "user_followed_scholars_all_own" ON public.user_followed_scholars;
CREATE POLICY "user_followed_scholars_all_own"
  ON public.user_followed_scholars FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- user_playlists: owner can read/write; anyone (anon/authenticated) can read public playlists
DROP POLICY IF EXISTS "user_playlists_select_own_or_public" ON public.user_playlists;
CREATE POLICY "user_playlists_select_own_or_public"
  ON public.user_playlists FOR SELECT
  TO anon, authenticated
  USING (is_public = true OR user_id = auth.uid());

DROP POLICY IF EXISTS "user_playlists_insert_own" ON public.user_playlists;
CREATE POLICY "user_playlists_insert_own"
  ON public.user_playlists FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "user_playlists_update_own" ON public.user_playlists;
CREATE POLICY "user_playlists_update_own"
  ON public.user_playlists FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "user_playlists_delete_own" ON public.user_playlists;
CREATE POLICY "user_playlists_delete_own"
  ON public.user_playlists FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- playlist_tracks: inherits ownership or public visibility from parent user_playlists
DROP POLICY IF EXISTS "playlist_tracks_select_visible" ON public.playlist_tracks;
CREATE POLICY "playlist_tracks_select_visible"
  ON public.playlist_tracks FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_playlists p
      WHERE p.id = playlist_tracks.playlist_id
        AND (p.is_public = true OR p.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "playlist_tracks_write_own" ON public.playlist_tracks;
CREATE POLICY "playlist_tracks_write_own"
  ON public.playlist_tracks FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_playlists p
      WHERE p.id = playlist_tracks.playlist_id
        AND p.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_playlists p
      WHERE p.id = playlist_tracks.playlist_id
        AND p.user_id = auth.uid()
    )
  );

-- user_playback_state: strict owner only
DROP POLICY IF EXISTS "user_playback_state_own_all" ON public.user_playback_state;
CREATE POLICY "user_playback_state_own_all"
  ON public.user_playback_state FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- content_reports: authenticated users can insert & read their own reports; admins can read/update all
DROP POLICY IF EXISTS "content_reports_insert_own" ON public.content_reports;
CREATE POLICY "content_reports_insert_own"
  ON public.content_reports FOR INSERT
  TO authenticated
  WITH CHECK (reporter_user_id = auth.uid());

DROP POLICY IF EXISTS "content_reports_select_own_or_admin" ON public.content_reports;
CREATE POLICY "content_reports_select_own_or_admin"
  ON public.content_reports FOR SELECT
  TO authenticated
  USING (
    reporter_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  );

-- Creator-scoped write policies on public.tracks (preserves existing public read policy!)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tracks' AND table_type = 'BASE TABLE'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS "tracks_creator_insert_own" ON public.tracks';
    EXECUTE '
      CREATE POLICY "tracks_creator_insert_own"
        ON public.tracks FOR INSERT
        TO authenticated
        WITH CHECK (
          uploader_user_id = auth.uid()
          AND EXISTS (
            SELECT 1 FROM public.user_profiles up
            WHERE up.id = auth.uid() AND up.role IN (''creator'', ''admin'')
          )
        )';

    EXECUTE 'DROP POLICY IF EXISTS "tracks_creator_update_own" ON public.tracks';
    EXECUTE '
      CREATE POLICY "tracks_creator_update_own"
        ON public.tracks FOR UPDATE
        TO authenticated
        USING (
          uploader_user_id = auth.uid()
          AND EXISTS (
            SELECT 1 FROM public.user_profiles up
            WHERE up.id = auth.uid() AND up.role IN (''creator'', ''admin'')
          )
        )
        WITH CHECK (
          uploader_user_id = auth.uid()
          AND EXISTS (
            SELECT 1 FROM public.user_profiles up
            WHERE up.id = auth.uid() AND up.role IN (''creator'', ''admin'')
          )
        )';

    EXECUTE 'DROP POLICY IF EXISTS "tracks_creator_delete_own" ON public.tracks';
    EXECUTE '
      CREATE POLICY "tracks_creator_delete_own"
        ON public.tracks FOR DELETE
        TO authenticated
        USING (
          uploader_user_id = auth.uid()
          AND EXISTS (
            SELECT 1 FROM public.user_profiles up
            WHERE up.id = auth.uid() AND up.role IN (''creator'', ''admin'')
          )
        )';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. APP-STORE-COMPLIANT ACCOUNT DELETION CASCADE RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.delete_user_account_cascade(target_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_uid uuid := auth.uid();
  caller_role text := current_setting('role', true);
  deleted_saved int := 0;
  deleted_follows int := 0;
  deleted_playlists int := 0;
  deleted_playback int := 0;
  deleted_events int := 0;
BEGIN
  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'target_user_id is required';
  END IF;

  -- Strictly permit only the account owner or server-side service_role
  IF caller_role IS DISTINCT FROM 'service_role' AND (caller_uid IS NULL OR caller_uid <> target_user_id) THEN
    RAISE EXCEPTION 'Forbidden: cannot delete another user account';
  END IF;

  DELETE FROM public.user_saved_tracks WHERE user_id = target_user_id;
  GET DIAGNOSTICS deleted_saved = ROW_COUNT;

  DELETE FROM public.user_followed_scholars WHERE user_id = target_user_id;
  GET DIAGNOSTICS deleted_follows = ROW_COUNT;

  -- playlist_tracks cascades automatically via FK on user_playlists(id)
  DELETE FROM public.user_playlists WHERE user_id = target_user_id;
  GET DIAGNOSTICS deleted_playlists = ROW_COUNT;

  DELETE FROM public.user_playback_state WHERE user_id = target_user_id;
  GET DIAGNOSTICS deleted_playback = ROW_COUNT;

  UPDATE public.content_reports
    SET reporter_user_id = NULL
    WHERE reporter_user_id = target_user_id;

  -- Clean optional Phase 1-3 personal rows if those tables exist
  IF to_regclass('public.user_events') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.user_events WHERE user_id = $1' USING target_user_id;
    GET DIAGNOSTICS deleted_events = ROW_COUNT;
  END IF;

  IF to_regclass('public.user_taste_profiles') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.user_taste_profiles WHERE user_id = $1' USING target_user_id;
  END IF;

  IF to_regclass('public.impression_logs') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.impression_logs WHERE user_id = $1' USING target_user_id;
  END IF;

  IF to_regclass('public.blend_rooms') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.blend_rooms WHERE user_a_id = $1 OR user_b_id = $1' USING target_user_id;
  END IF;

  DELETE FROM public.user_profiles WHERE id = target_user_id;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_user_id', target_user_id,
    'deleted_saved_tracks', deleted_saved,
    'deleted_followed_scholars', deleted_follows,
    'deleted_playlists', deleted_playlists,
    'deleted_playback_states', deleted_playback,
    'deleted_events', deleted_events
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_user_account_cascade(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_user_account_cascade(uuid) TO authenticated, service_role;
