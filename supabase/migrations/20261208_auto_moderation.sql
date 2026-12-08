-- Lawaih Prompt 2 + Multi-Platform Courses Waitlist — Additive Auto-Moderation Schema
-- Safe & idempotent migration for `tracks`, `public_verified_tracks`, `blocked_media_hashes`, `content_reports`, and `course_waitlist`.

BEGIN;

-- 1. Normalize existing live rows before tightening moderation_status CHECK constraint
ALTER TABLE IF EXISTS public.tracks
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'scanning',
  ADD COLUMN IF NOT EXISTS moderation_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS moderation_scores JSONB NULL,
  ADD COLUMN IF NOT EXISTS media_sha256 TEXT NULL,
  ADD COLUMN IF NOT EXISTS audio_fingerprint TEXT NULL;

ALTER TABLE public.tracks DROP CONSTRAINT IF EXISTS tracks_moderation_status_check;

UPDATE public.tracks
SET moderation_status = 'published'
WHERE moderation_status IN ('verified', 'approved', 'live')
   OR (is_verified_sunni = true AND status = 'live' AND moderation_status NOT IN ('scanning', 'published', 'rejected', 'under_review'));

ALTER TABLE public.tracks
  ALTER COLUMN moderation_status SET DEFAULT 'scanning';

ALTER TABLE public.tracks
  ADD CONSTRAINT tracks_moderation_status_check
  CHECK (moderation_status IN ('scanning', 'published', 'rejected', 'under_review'));

CREATE INDEX IF NOT EXISTS idx_tracks_moderation_status
  ON public.tracks (moderation_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tracks_media_sha256
  ON public.tracks (media_sha256)
  WHERE media_sha256 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tracks_uploader_created
  ON public.tracks (uploaded_by, created_at DESC)
  WHERE uploaded_by IS NOT NULL;

-- 2. Update public_verified_tracks view to filter strictly on moderation_status = 'published'
CREATE OR REPLACE VIEW public.public_verified_tracks AS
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
  c.name AS category_name,
  r.role AS reciter_role,
  r.creator_role AS reciter_creator_role,
  t.release_id,
  t.track_number,
  t.mood_tags,
  t.published_at,
  t.media_type,
  t.clip_source,
  t.source_track_id,
  t.video_url,
  t.video_poster_url
FROM public.tracks t
JOIN public.reciters r ON r.id = t.reciter_id
JOIN public.categories c ON c.id = t.category_id
LEFT JOIN public.creator_profiles cp ON cp.id = t.uploaded_by
WHERE t.is_quarantined = false
  AND t.is_verified_sunni = true
  AND t.status = 'live'
  AND t.moderation_status = 'published'
  AND r.is_verified_sunni = true
  AND c.is_active = true
  AND COALESCE(cp.is_banned, false) = false
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND (
        (mr.rule_type = 'BLOCK_SPEAKER' AND lower(r.name) LIKE '%' || mr.pattern || '%')
        OR (
          t.category_slug <> 'quran'
          AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
          AND (
            lower(t.title) LIKE '%' || mr.pattern || '%'
            OR lower(r.name) LIKE '%' || mr.pattern || '%'
            OR lower(t.album_or_collection) LIKE '%' || mr.pattern || '%'
          )
        )
      )
  );

GRANT SELECT ON public.public_verified_tracks TO anon, authenticated;

-- 3. Blocked Media Hashes (instant < 50ms duplicate rejection)
CREATE TABLE IF NOT EXISTS public.blocked_media_hashes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sha256 TEXT UNIQUE,
  audio_fingerprint TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_blocked_media_audio_fp
  ON public.blocked_media_hashes (audio_fingerprint)
  WHERE audio_fingerprint IS NOT NULL;

ALTER TABLE public.blocked_media_hashes ENABLE ROW LEVEL SECURITY;

-- 4. Community Content Reports + Auto-Hide Trigger at >= 3 Distinct Reporters
CREATE TABLE IF NOT EXISTS public.content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  reporter_user_id UUID NOT NULL,
  reason TEXT NOT NULL CHECK (
    reason IN ('music_or_song', 'inappropriate_visual', 'wrong_maslak', 'fake_title_spam', 'copyright', 'other')
  ),
  details TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (track_id, reporter_user_id)
);

CREATE INDEX IF NOT EXISTS idx_content_reports_track
  ON public.content_reports (track_id);

ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "content_reports_insert_own" ON public.content_reports;
CREATE POLICY "content_reports_insert_own"
  ON public.content_reports
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = reporter_user_id);

DROP POLICY IF EXISTS "content_reports_select_own" ON public.content_reports;
CREATE POLICY "content_reports_select_own"
  ON public.content_reports
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = reporter_user_id);

CREATE OR REPLACE FUNCTION public.handle_content_report_autohide()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  distinct_reporters INTEGER;
  is_official_uploader BOOLEAN := false;
BEGIN
  SELECT COUNT(DISTINCT cr.reporter_user_id)
  INTO distinct_reporters
  FROM public.content_reports cr
  WHERE cr.track_id = NEW.track_id;

  SELECT COALESCE(cp.is_official, false)
  INTO is_official_uploader
  FROM public.tracks t
  LEFT JOIN public.creator_profiles cp ON cp.id = t.uploaded_by
  WHERE t.id = NEW.track_id;

  IF distinct_reporters >= 3 AND NOT is_official_uploader THEN
    UPDATE public.tracks
    SET
      moderation_status = 'under_review',
      moderation_reason = 'Hidden automatically after community reports'
    WHERE id = NEW.track_id
      AND moderation_status = 'published';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_content_reports_autohide ON public.content_reports;
CREATE TRIGGER trg_content_reports_autohide
  AFTER INSERT ON public.content_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_content_report_autohide();

-- 5. Strict Owner RLS Policies on creator_profiles & tracks for Single-App Profile/Uploads
ALTER TABLE public.creator_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "creator_profiles_update_own_v2" ON public.creator_profiles;
CREATE POLICY "creator_profiles_update_own_v2"
  ON public.creator_profiles
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "tracks_select_own_uploads" ON public.tracks;
CREATE POLICY "tracks_select_own_uploads"
  ON public.tracks
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = uploaded_by OR (SELECT auth.uid()) = uploader_user_id);

-- 6. Courses Waitlist (Zero-breakage v1.1 teaser)
CREATE TABLE IF NOT EXISTS public.course_waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NULL,
  email TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.course_waitlist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "course_waitlist_public_insert" ON public.course_waitlist;
CREATE POLICY "course_waitlist_public_insert"
  ON public.course_waitlist
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

GRANT INSERT ON public.course_waitlist TO anon, authenticated;

COMMIT;
