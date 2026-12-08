-- Lawaih Clips 2.0 — Additive Native Short Video Clips Schema & View Update
-- Safe & idempotent migration for `public.tracks` and `public.public_verified_tracks`

BEGIN;

ALTER TABLE IF EXISTS public.tracks
  ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'audio',
  ADD COLUMN IF NOT EXISTS clip_source TEXT NOT NULL DEFAULT 'virtual_extract',
  ADD COLUMN IF NOT EXISTS source_track_id UUID NULL REFERENCES public.tracks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS video_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS video_poster_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS hot_play_count INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tracks_media_type_check'
      AND conrelid = 'public.tracks'::regclass
  ) THEN
    ALTER TABLE public.tracks
      ADD CONSTRAINT tracks_media_type_check CHECK (media_type IN ('audio', 'video'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tracks_clip_source_check'
      AND conrelid = 'public.tracks'::regclass
  ) THEN
    ALTER TABLE public.tracks
      ADD CONSTRAINT tracks_clip_source_check CHECK (clip_source IN ('virtual_extract', 'native_clip'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tracks_native_clips
  ON public.tracks (created_at DESC)
  WHERE clip_source = 'native_clip';

CREATE INDEX IF NOT EXISTS idx_tracks_audio_catalog
  ON public.tracks (category_slug, hot_play_count DESC)
  WHERE clip_source != 'native_clip';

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

COMMIT;
