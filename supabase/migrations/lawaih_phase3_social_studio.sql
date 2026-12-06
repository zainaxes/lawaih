-- ============================================================================
-- LAWAIH PHASE 3 — SOCIAL LOCK-IN, VIRAL SHARING & CREATOR STUDIO
-- Migration: supabase/migrations/lawaih_phase3_social_studio.sql
--
-- Modules covered:
--   1. Halqah Real-Time Synced Listening Rooms (`halqah_rooms`)
--   2. Lawaih Blend 1-to-1 Shared Taste Mixes (`blend_invites`, `blend_playlists`, `generate_blend_playlist`)
--   3. Lawaih Reflection Recap (`user_recap_snapshots`, `compute_user_recap`)
--   4. Scholar & Creator Studio (`creator_analytics_daily`, `get_creator_diagnostics`)
--
-- Exact compatibility with Phase 1 (`lawaih_rec_engine_v2.sql`),
-- Phase 2 (`lawaih_phase2_lamhat_import.sql`), and `public_verified_tracks`.
-- Idempotent & safe to re-run in Supabase SQL Editor.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS vector;

-- ============================================================================
-- 1. HALQAH REAL-TIME LISTENING ROOMS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.halqah_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT 'Lawaih Halqah',
  template_type TEXT NOT NULL DEFAULT 'custom'
    CHECK (template_type IN ('custom', 'friday_kahf', 'tahajjud_mulk', 'seerah_circle', 'naat_mehfil')),
  host_user_id TEXT NOT NULL,
  host_name TEXT NOT NULL DEFAULT 'Host',
  queue_mode TEXT NOT NULL DEFAULT 'host_only'
    CHECK (queue_mode IN ('host_only', 'collaborative')),
  current_track_id UUID,
  playback_state TEXT NOT NULL DEFAULT 'paused'
    CHECK (playback_state IN ('playing', 'paused')),
  position_ms INTEGER NOT NULL DEFAULT 0 CHECK (position_ms >= 0),
  listener_count INTEGER NOT NULL DEFAULT 1 CHECK (listener_count >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_halqah_rooms_active
  ON public.halqah_rooms (is_active, updated_at DESC);

-- ============================================================================
-- 2. LAWAIH BLEND (VIRAL 1-TO-1 SHARED TASTE MIXES)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.blend_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_token TEXT NOT NULL UNIQUE,
  creator_user_id TEXT NOT NULL,
  creator_name TEXT NOT NULL DEFAULT 'A Lawaih Listener',
  accepted_by_user_id TEXT,
  accepted_by_name TEXT,
  blend_playlist_id UUID,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_blend_invites_token
  ON public.blend_invites (invite_token);

CREATE TABLE IF NOT EXISTS public.blend_playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_token TEXT UNIQUE,
  user_a TEXT NOT NULL,
  user_b TEXT NOT NULL,
  user_a_name TEXT NOT NULL DEFAULT 'Listener A',
  user_b_name TEXT NOT NULL DEFAULT 'Listener B',
  blended_vector vector(1024),
  harmony_pct INTEGER NOT NULL DEFAULT 78 CHECK (harmony_pct BETWEEN 0 AND 100),
  shared_top_reciter_id UUID,
  shared_top_reciter_name TEXT,
  track_entries JSONB NOT NULL DEFAULT '[]'::jsonb,
  refreshed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_blend_playlists_users
  ON public.blend_playlists (user_a, user_b, refreshed_at DESC);

-- ============================================================================
-- 3. LAWAIH REFLECTION RECAP (MONTHLY, RAMADAN & ANNUAL SNAPSHOTS)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_recap_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  total_minutes INTEGER NOT NULL DEFAULT 0,
  format_minutes JSONB NOT NULL DEFAULT '{"quran":0,"lecture":0,"naat":0,"book":0}'::jsonb,
  top_qari_id UUID,
  top_qari_name TEXT,
  top_scholar_id UUID,
  top_scholar_name TEXT,
  top_surah_track_id UUID,
  top_surah_title TEXT,
  most_rewound_track_id UUID,
  most_rewound_title TEXT,
  most_rewound_sec INTEGER DEFAULT 0,
  temporal_badge TEXT NOT NULL DEFAULT 'Heart-Centered Listener',
  temporal_badge_subtitle TEXT NOT NULL DEFAULT 'Building consistent daily spiritual moments',
  longest_streak_days INTEGER NOT NULL DEFAULT 1,
  top_discovery_track_id UUID,
  top_discovery_title TEXT,
  story_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, period_key)
);

CREATE INDEX IF NOT EXISTS idx_user_recap_user_period
  ON public.user_recap_snapshots (user_id, period_key);

-- ============================================================================
-- 4. SCHOLAR & CREATOR STUDIO DAILY ANALYTICS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.creator_analytics_daily (
  scholar_id UUID NOT NULL,
  metric_date DATE NOT NULL DEFAULT CURRENT_DATE,
  plays_count INTEGER NOT NULL DEFAULT 0,
  unique_listeners INTEGER NOT NULL DEFAULT 0,
  completion_rate REAL NOT NULL DEFAULT 0.0,
  save_rate REAL NOT NULL DEFAULT 0.0,
  early_skip_rate REAL NOT NULL DEFAULT 0.0,
  lamhat_impressions INTEGER NOT NULL DEFAULT 0,
  lamhat_to_full_rate REAL NOT NULL DEFAULT 0.0,
  algorithmic_tier SMALLINT NOT NULL DEFAULT 1 CHECK (algorithmic_tier BETWEEN 1 AND 4),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scholar_id, metric_date)
);

CREATE INDEX IF NOT EXISTS idx_creator_analytics_scholar_date
  ON public.creator_analytics_daily (scholar_id, metric_date DESC);

-- ============================================================================
-- 5. RPC: generate_blend_playlist(p_user_a, p_user_b, p_user_a_name, p_user_b_name, p_invite_token)
--    Computes v_blend = normalize(0.5 * v_A + 0.5 * v_B), Spiritual Harmony %,
--    shared top scholar badge, and a fair 50/50 30-track slate (15 anchored to A, 15 to B).
-- ============================================================================
CREATE OR REPLACE FUNCTION public.generate_blend_playlist(
  p_user_a TEXT,
  p_user_b TEXT,
  p_user_a_name TEXT DEFAULT 'Listener A',
  p_user_b_name TEXT DEFAULT 'Listener B',
  p_invite_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vec_a vector(1024);
  v_vec_b vector(1024);
  v_blend vector(1024);
  v_favs_a UUID[] := '{}';
  v_favs_b UUID[] := '{}';
  v_harmony_pct INTEGER := 78;
  v_shared_reciter_id UUID;
  v_shared_reciter_name TEXT;
  v_entries JSONB := '[]'::jsonb;
  v_playlist_id UUID;
BEGIN
  SELECT coalesce(long_term_vector, session_vector), coalesce(favorite_reciter_ids, '{}')
  INTO v_vec_a, v_favs_a
  FROM public.user_taste_profiles
  WHERE user_id = p_user_a;

  SELECT coalesce(long_term_vector, session_vector), coalesce(favorite_reciter_ids, '{}')
  INTO v_vec_b, v_favs_b
  FROM public.user_taste_profiles
  WHERE user_id = p_user_b;

  -- Compute Spiritual Harmony % from cosine similarity (mapped into a warm 55-99% range when vectors exist)
  IF v_vec_a IS NOT NULL AND v_vec_b IS NOT NULL THEN
    v_harmony_pct := GREATEST(52, LEAST(99, ROUND(((1.0 - (v_vec_a <=> v_vec_b)) * 0.65 + 0.35) * 100)::INTEGER));
    -- Average the two unit vectors; cosine distance on pgvector is scale-invariant
    SELECT avg(v) INTO v_blend
    FROM (VALUES (v_vec_a), (v_vec_b)) AS t(v);
  ELSE
    v_blend := coalesce(v_vec_a, v_vec_b);
    v_harmony_pct := 81;
  END IF;

  -- Find shared top reciter/scholar if any overlap exists
  SELECT r.id, r.name
  INTO v_shared_reciter_id, v_shared_reciter_name
  FROM public.reciters r
  WHERE r.id = ANY(v_favs_a)
    AND r.id = ANY(v_favs_b)
  LIMIT 1;

  IF v_shared_reciter_id IS NULL THEN
    SELECT r.id, r.name
    INTO v_shared_reciter_id, v_shared_reciter_name
    FROM public.reciters r
    WHERE r.id = ANY(v_favs_a || v_favs_b)
    LIMIT 1;
  END IF;

  -- 50/50 fair contribution: 15 tracks anchored to A, 15 anchored to B, interleaved A/B
  WITH pool_a AS (
    SELECT
      t.id AS track_id,
      t.title,
      t.reciter_id,
      coalesce(t.reciter_name, 'Verified Sunni Scholar') AS reciter_name,
      coalesce(t.category_slug, 'quran') AS category_slug,
      coalesce(t.cover_url, t.reciter_avatar_url) AS artwork_url,
      coalesce(t.audio_320k_url, t.audio_64k_url) AS audio_url,
      GREATEST(30, coalesce(NULLIF(t.duration_sec, 0), 180)) AS duration_sec,
      'A'::TEXT AS contributor,
      row_number() OVER (
        ORDER BY
          CASE WHEN v_vec_a IS NOT NULL AND ie.embedding IS NOT NULL THEN (ie.embedding <=> v_vec_a) ELSE 0.5 END ASC,
          CASE WHEN t.reciter_id = ANY(v_favs_a) THEN 0 ELSE 1 END ASC,
          t.created_at DESC NULLS LAST
      ) AS rn
    FROM public.public_verified_tracks t
    LEFT JOIN public.item_embeddings ie ON ie.item_id = t.id
    WHERE coalesce(t.is_live_stream, false) = false
      AND coalesce(t.audio_320k_url, t.audio_64k_url) IS NOT NULL
    LIMIT 25
  ),
  top_a AS (
    SELECT * FROM pool_a WHERE rn <= 15
  ),
  pool_b AS (
    SELECT
      t.id AS track_id,
      t.title,
      t.reciter_id,
      coalesce(t.reciter_name, 'Verified Sunni Scholar') AS reciter_name,
      coalesce(t.category_slug, 'quran') AS category_slug,
      coalesce(t.cover_url, t.reciter_avatar_url) AS artwork_url,
      coalesce(t.audio_320k_url, t.audio_64k_url) AS audio_url,
      GREATEST(30, coalesce(NULLIF(t.duration_sec, 0), 180)) AS duration_sec,
      'B'::TEXT AS contributor,
      row_number() OVER (
        ORDER BY
          CASE WHEN v_vec_b IS NOT NULL AND ie.embedding IS NOT NULL THEN (ie.embedding <=> v_vec_b) ELSE 0.5 END ASC,
          CASE WHEN t.reciter_id = ANY(v_favs_b) THEN 0 ELSE 1 END ASC,
          t.created_at DESC NULLS LAST
      ) AS rn
    FROM public.public_verified_tracks t
    LEFT JOIN public.item_embeddings ie ON ie.item_id = t.id
    WHERE coalesce(t.is_live_stream, false) = false
      AND coalesce(t.audio_320k_url, t.audio_64k_url) IS NOT NULL
      AND t.id NOT IN (SELECT track_id FROM top_a)
    LIMIT 25
  ),
  top_b AS (
    SELECT * FROM pool_b WHERE rn <= 15
  ),
  interleaved AS (
    SELECT *, (rn * 2 - 1) AS sort_pos FROM top_a
    UNION ALL
    SELECT *, (rn * 2) AS sort_pos FROM top_b
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'track_id', i.track_id,
        'title', i.title,
        'reciter_id', i.reciter_id,
        'reciter_name', i.reciter_name,
        'category_slug', i.category_slug,
        'artwork_url', i.artwork_url,
        'audio_url', i.audio_url,
        'duration_sec', i.duration_sec,
        'contributor', i.contributor,
        'contributor_label', CASE WHEN i.contributor = 'A' THEN p_user_a_name ELSE p_user_b_name END
      ) ORDER BY i.sort_pos ASC
    ),
    '[]'::jsonb
  )
  INTO v_entries
  FROM interleaved i;

  IF p_invite_token IS NOT NULL AND length(trim(p_invite_token)) >= 4 THEN
    INSERT INTO public.blend_playlists (
      invite_token, user_a, user_b, user_a_name, user_b_name,
      blended_vector, harmony_pct, shared_top_reciter_id, shared_top_reciter_name,
      track_entries, refreshed_at
    )
    VALUES (
      p_invite_token, p_user_a, p_user_b, p_user_a_name, p_user_b_name,
      v_blend, v_harmony_pct, v_shared_reciter_id, v_shared_reciter_name,
      v_entries, now()
    )
    ON CONFLICT (invite_token) DO UPDATE SET
      user_b = EXCLUDED.user_b,
      user_b_name = EXCLUDED.user_b_name,
      blended_vector = EXCLUDED.blended_vector,
      harmony_pct = EXCLUDED.harmony_pct,
      shared_top_reciter_id = EXCLUDED.shared_top_reciter_id,
      shared_top_reciter_name = EXCLUDED.shared_top_reciter_name,
      track_entries = EXCLUDED.track_entries,
      refreshed_at = now()
    RETURNING id INTO v_playlist_id;
  ELSE
    INSERT INTO public.blend_playlists (
      user_a, user_b, user_a_name, user_b_name,
      blended_vector, harmony_pct, shared_top_reciter_id, shared_top_reciter_name,
      track_entries, refreshed_at
    )
    VALUES (
      p_user_a, p_user_b, p_user_a_name, p_user_b_name,
      v_blend, v_harmony_pct, v_shared_reciter_id, v_shared_reciter_name,
      v_entries, now()
    )
    RETURNING id INTO v_playlist_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_playlist_id,
    'invite_token', p_invite_token,
    'user_a', p_user_a,
    'user_b', p_user_b,
    'user_a_name', p_user_a_name,
    'user_b_name', p_user_b_name,
    'harmony_pct', v_harmony_pct,
    'shared_top_reciter_id', v_shared_reciter_id,
    'shared_top_reciter_name', coalesce(v_shared_reciter_name, 'Verified Sunni Voices'),
    'track_count', jsonb_array_length(v_entries),
    'tracks', v_entries
  );
END;
$$;

-- ============================================================================
-- 6. RPC: compute_user_recap(p_user_id, p_period_key)
--    Computes Monthly, Ramadan, or Annual Reflection Recap snapshot!
-- ============================================================================
CREATE OR REPLACE FUNCTION public.compute_user_recap(
  p_user_id TEXT,
  p_period_key TEXT DEFAULT 'monthly'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since TIMESTAMPTZ := CASE
    WHEN lower(coalesce(p_period_key, 'monthly')) LIKE 'annual%' THEN now() - INTERVAL '365 days'
    WHEN lower(coalesce(p_period_key, 'monthly')) LIKE 'ramadan%' THEN now() - INTERVAL '90 days'
    ELSE now() - INTERVAL '30 days'
  END;
  v_total_min INTEGER := 0;
  v_quran_min INTEGER := 0;
  v_lecture_min INTEGER := 0;
  v_naat_min INTEGER := 0;
  v_book_min INTEGER := 0;
  v_top_qari_id UUID;
  v_top_qari_name TEXT;
  v_top_scholar_id UUID;
  v_top_scholar_name TEXT;
  v_top_surah_id UUID;
  v_top_surah_title TEXT;
  v_rewound_id UUID;
  v_rewound_title TEXT;
  v_rewound_sec INTEGER := 0;
  v_fajr_cnt INTEGER := 0;
  v_night_cnt INTEGER := 0;
  v_friday_cnt INTEGER := 0;
  v_badge TEXT := 'Consistent Heart';
  v_badge_sub TEXT := 'Turning everyday moments into remembrance';
  v_streak_days INTEGER := 1;
  v_disc_id UUID;
  v_disc_title TEXT;
  v_result JSONB;
BEGIN
  -- Total & per-format listening minutes
  SELECT
    coalesce(ROUND(SUM(GREATEST(0, listen_sec)) / 60.0)::INTEGER, 0),
    coalesce(ROUND(SUM(CASE WHEN item_type = 'quran' THEN GREATEST(0, listen_sec) ELSE 0 END) / 60.0)::INTEGER, 0),
    coalesce(ROUND(SUM(CASE WHEN item_type = 'lecture' THEN GREATEST(0, listen_sec) ELSE 0 END) / 60.0)::INTEGER, 0),
    coalesce(ROUND(SUM(CASE WHEN item_type = 'naat' THEN GREATEST(0, listen_sec) ELSE 0 END) / 60.0)::INTEGER, 0),
    coalesce(ROUND(SUM(CASE WHEN item_type = 'book' THEN GREATEST(0, listen_sec) ELSE 0 END) / 60.0)::INTEGER, 0),
    COUNT(*) FILTER (WHERE local_hour BETWEEN 4 AND 6),
    COUNT(*) FILTER (WHERE local_hour >= 22 OR local_hour <= 3),
    COUNT(*) FILTER (WHERE day_of_week = 5)
  INTO
    v_total_min, v_quran_min, v_lecture_min, v_naat_min, v_book_min,
    v_fajr_cnt, v_night_cnt, v_friday_cnt
  FROM public.user_events
  WHERE user_id = p_user_id
    AND created_at >= v_since
    AND event_type IN ('heartbeat_30s', 'complete', 'clip_complete', 'clip_replay', 'background_survival');

  -- Temporal Identity Badge
  IF v_fajr_cnt >= GREATEST(3, v_night_cnt) THEN
    v_badge := 'Fajr Listener';
    v_badge_sub := 'You open your mornings with serene Tilawat & Adhkar';
  ELSIF v_night_cnt >= 3 THEN
    v_badge := 'Late-Night Reflector';
    v_badge_sub := 'Your deepest moments of peace happen in the quiet night';
  ELSIF v_friday_cnt >= 2 THEN
    v_badge := 'Jumu''ah Consistent';
    v_badge_sub := 'Anchored every Friday with Surah Al-Kahf & Durood';
  ELSE
    v_badge := 'Daily Seeker of Light';
    v_badge_sub := 'Weaving Quran and authentic Sunni knowledge into your day';
  END IF;

  -- Active days streak approximation in window
  SELECT GREATEST(1, COUNT(DISTINCT date_trunc('day', created_at)))::INTEGER
  INTO v_streak_days
  FROM public.user_events
  WHERE user_id = p_user_id
    AND created_at >= v_since;

  -- Top Qari
  SELECT t.reciter_id, t.reciter_name
  INTO v_top_qari_id, v_top_qari_name
  FROM public.user_events ue
  JOIN public.public_verified_tracks t ON t.id = ue.item_id
  WHERE ue.user_id = p_user_id
    AND ue.created_at >= v_since
    AND t.category_slug = 'quran'
  GROUP BY t.reciter_id, t.reciter_name
  ORDER BY SUM(GREATEST(30, ue.listen_sec)) DESC
  LIMIT 1;

  -- Top Scholar (Non-Quran)
  SELECT t.reciter_id, t.reciter_name
  INTO v_top_scholar_id, v_top_scholar_name
  FROM public.user_events ue
  JOIN public.public_verified_tracks t ON t.id = ue.item_id
  WHERE ue.user_id = p_user_id
    AND ue.created_at >= v_since
    AND t.category_slug <> 'quran'
  GROUP BY t.reciter_id, t.reciter_name
  ORDER BY SUM(GREATEST(30, ue.listen_sec)) DESC
  LIMIT 1;

  -- Top Replayed Surah
  SELECT t.id, t.title
  INTO v_top_surah_id, v_top_surah_title
  FROM public.user_events ue
  JOIN public.public_verified_tracks t ON t.id = ue.item_id
  WHERE ue.user_id = p_user_id
    AND ue.created_at >= v_since
    AND t.category_slug = 'quran'
  GROUP BY t.id, t.title
  ORDER BY COUNT(*) DESC, SUM(ue.listen_sec) DESC
  LIMIT 1;

  -- Most Rewound Ayah/Quote moment
  SELECT t.id, t.title, coalesce(ue.rewind_timestamp_sec, 0)
  INTO v_rewound_id, v_rewound_title, v_rewound_sec
  FROM public.user_events ue
  JOIN public.public_verified_tracks t ON t.id = ue.item_id
  WHERE ue.user_id = p_user_id
    AND ue.created_at >= v_since
    AND ue.event_type IN ('rewind_10s', 'clip_replay')
  ORDER BY ue.created_at DESC
  LIMIT 1;

  -- Top Discovery from Lamhat / Autoplay
  SELECT t.id, t.title
  INTO v_disc_id, v_disc_title
  FROM public.user_events ue
  JOIN public.public_verified_tracks t ON t.id = ue.item_id
  WHERE ue.user_id = p_user_id
    AND ue.created_at >= v_since
    AND ue.event_type IN ('clip_convert_full', 'clip_replay', 'save')
  ORDER BY ue.created_at DESC
  LIMIT 1;

  INSERT INTO public.user_recap_snapshots (
    user_id, period_key, total_minutes, format_minutes,
    top_qari_id, top_qari_name, top_scholar_id, top_scholar_name,
    top_surah_track_id, top_surah_title,
    most_rewound_track_id, most_rewound_title, most_rewound_sec,
    temporal_badge, temporal_badge_subtitle, longest_streak_days,
    top_discovery_track_id, top_discovery_title, computed_at
  )
  VALUES (
    p_user_id, p_period_key, v_total_min,
    jsonb_build_object('quran', v_quran_min, 'lecture', v_lecture_min, 'naat', v_naat_min, 'book', v_book_min),
    v_top_qari_id, v_top_qari_name, v_top_scholar_id, v_top_scholar_name,
    v_top_surah_id, v_top_surah_title,
    v_rewound_id, v_rewound_title, v_rewound_sec,
    v_badge, v_badge_sub, v_streak_days,
    v_disc_id, v_disc_title, now()
  )
  ON CONFLICT (user_id, period_key) DO UPDATE SET
    total_minutes = EXCLUDED.total_minutes,
    format_minutes = EXCLUDED.format_minutes,
    top_qari_id = EXCLUDED.top_qari_id,
    top_qari_name = EXCLUDED.top_qari_name,
    top_scholar_id = EXCLUDED.top_scholar_id,
    top_scholar_name = EXCLUDED.top_scholar_name,
    top_surah_track_id = EXCLUDED.top_surah_track_id,
    top_surah_title = EXCLUDED.top_surah_title,
    most_rewound_track_id = EXCLUDED.most_rewound_track_id,
    most_rewound_title = EXCLUDED.most_rewound_title,
    most_rewound_sec = EXCLUDED.most_rewound_sec,
    temporal_badge = EXCLUDED.temporal_badge,
    temporal_badge_subtitle = EXCLUDED.temporal_badge_subtitle,
    longest_streak_days = EXCLUDED.longest_streak_days,
    top_discovery_track_id = EXCLUDED.top_discovery_track_id,
    top_discovery_title = EXCLUDED.top_discovery_title,
    computed_at = now();

  v_result := jsonb_build_object(
    'user_id', p_user_id,
    'period_key', p_period_key,
    'total_minutes', v_total_min,
    'format_minutes', jsonb_build_object('quran', v_quran_min, 'lecture', v_lecture_min, 'naat', v_naat_min, 'book', v_book_min),
    'top_qari_id', v_top_qari_id,
    'top_qari_name', v_top_qari_name,
    'top_scholar_id', v_top_scholar_id,
    'top_scholar_name', v_top_scholar_name,
    'top_surah_track_id', v_top_surah_id,
    'top_surah_title', v_top_surah_title,
    'most_rewound_track_id', v_rewound_id,
    'most_rewound_title', v_rewound_title,
    'most_rewound_sec', v_rewound_sec,
    'temporal_badge', v_badge,
    'temporal_badge_subtitle', v_badge_sub,
    'longest_streak_days', v_streak_days,
    'top_discovery_track_id', v_disc_id,
    'top_discovery_title', v_disc_title,
    'computed_at', now()
  );

  RETURN v_result;
END;
$$;

-- ============================================================================
-- 7. RPC: get_creator_diagnostics(p_scholar_id)
--    Transparent Algorithmic Tier Status + item_quality_metrics + Lamhat rates + Rewind Heatmap
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_creator_diagnostics(p_scholar_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_scholar RECORD;
  v_tracks JSONB := '[]'::jsonb;
  v_heatmap JSONB := '[]'::jsonb;
  v_avg_save REAL := 0.0;
  v_avg_comp REAL := 0.0;
  v_avg_skip REAL := 0.0;
  v_avg_lamhat_conv REAL := 0.0;
  v_total_plays INTEGER := 0;
  v_tier SMALLINT := 1;
  v_tier_label TEXT := 'Stage 1 · Seed Discovery';
BEGIN
  SELECT id, name, slug, avatar_url, verified_badge, monthly_listeners_display
  INTO v_scholar
  FROM public.reciters
  WHERE id = p_scholar_id;

  IF v_scholar IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Scholar not found');
  END IF;

  WITH scholar_tracks AS (
    SELECT
      t.id AS track_id,
      t.title,
      t.category_slug,
      GREATEST(30, coalesce(NULLIF(t.duration_sec, 0), 180)) AS duration_sec,
      coalesce(t.cover_url, t.reciter_avatar_url) AS artwork_url,
      coalesce(iqm.total_plays, 0) AS total_plays,
      coalesce(iqm.expected_completion_rate, 0.62) AS completion_rate,
      coalesce(iqm.save_rate, 0.06) AS save_rate,
      coalesce(iqm.early_skip_rate_30s, 0.12) AS early_skip_rate,
      coalesce(iqm.rewind_rate, 0.04) AS rewind_rate,
      coalesce(iqm.velocity_zscore, 0.0) AS velocity_zscore,
      coalesce(ie.cold_start_stage, 1) AS cold_start_stage,
      coalesce(lc.clip_start_sec, 0) AS clip_start_sec,
      coalesce(lc.clip_end_sec, 30) AS clip_end_sec,
      coalesce(lc.hook_source, 'auto_verse_boundary') AS hook_source,
      coalesce(lc.replay_rate, 0.0) AS lamhat_replay_rate,
      coalesce(lc.conversion_to_full_rate, 0.0) AS lamhat_to_full_rate
    FROM public.public_verified_tracks t
    LEFT JOIN public.item_quality_metrics iqm ON iqm.item_id = t.id
    LEFT JOIN public.item_embeddings ie ON ie.item_id = t.id
    LEFT JOIN public.lamhat_clips lc ON lc.track_id = t.id
    WHERE t.reciter_id = p_scholar_id
    ORDER BY coalesce(iqm.total_plays, 0) DESC, t.created_at DESC NULLS LAST
    LIMIT 30
  )
  SELECT
    coalesce(SUM(total_plays)::INTEGER, 0),
    coalesce(AVG(save_rate)::REAL, 0.0),
    coalesce(AVG(completion_rate)::REAL, 0.0),
    coalesce(AVG(early_skip_rate)::REAL, 0.0),
    coalesce(AVG(lamhat_to_full_rate)::REAL, 0.0),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'track_id', track_id,
          'title', title,
          'category_slug', category_slug,
          'duration_sec', duration_sec,
          'artwork_url', artwork_url,
          'total_plays', total_plays,
          'completion_rate', ROUND(completion_rate::numeric, 3),
          'save_rate', ROUND(save_rate::numeric, 3),
          'early_skip_rate', ROUND(early_skip_rate::numeric, 3),
          'rewind_rate', ROUND(rewind_rate::numeric, 3),
          'velocity_zscore', ROUND(velocity_zscore::numeric, 2),
          'cold_start_stage', cold_start_stage,
          'clip_start_sec', clip_start_sec,
          'clip_end_sec', clip_end_sec,
          'hook_source', hook_source,
          'lamhat_replay_rate', ROUND(lamhat_replay_rate::numeric, 3),
          'lamhat_to_full_rate', ROUND(lamhat_to_full_rate::numeric, 3)
        )
      ),
      '[]'::jsonb
    )
  INTO v_total_plays, v_avg_save, v_avg_comp, v_avg_skip, v_avg_lamhat_conv, v_tracks
  FROM scholar_tracks;

  -- Algorithmic Tier ladder
  IF v_total_plays >= 500 AND v_avg_comp >= 0.65 AND v_avg_skip < 0.22 THEN
    v_tier := 4;
    v_tier_label := 'Stage 4 · Trending & Featured';
  ELSIF v_total_plays >= 150 AND v_avg_comp >= 0.55 AND v_avg_skip < 0.28 THEN
    v_tier := 3;
    v_tier_label := 'Stage 3 · Weekly Noor Discovery';
  ELSIF v_total_plays >= 25 AND v_avg_skip < 0.32 THEN
    v_tier := 2;
    v_tier_label := 'Stage 2 · Radio & Autoplay Rotation';
  ELSE
    v_tier := 1;
    v_tier_label := 'Stage 1 · Seed Cohort Exploration';
  END IF;

  -- Top Rewind Heatmap buckets across this scholar's tracks
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'track_id', h.item_id,
        'track_title', t.title,
        'second', h.bucket_5s * 5,
        'rewind_count', h.rewind_count
      ) ORDER BY h.rewind_count DESC
    ),
    '[]'::jsonb
  )
  INTO v_heatmap
  FROM (
    SELECT tr.item_id, tr.bucket_5s, tr.rewind_count
    FROM public.track_rewind_heatmaps tr
    JOIN public.public_verified_tracks pt ON pt.id = tr.item_id
    WHERE pt.reciter_id = p_scholar_id
    ORDER BY tr.rewind_count DESC
    LIMIT 24
  ) h
  JOIN public.public_verified_tracks t ON t.id = h.item_id;

  RETURN jsonb_build_object(
    'ok', true,
    'scholar', jsonb_build_object(
      'id', v_scholar.id,
      'name', v_scholar.name,
      'slug', v_scholar.slug,
      'avatar_url', v_scholar.avatar_url,
      'verified_badge', v_scholar.verified_badge,
      'monthly_listeners_display', v_scholar.monthly_listeners_display
    ),
    'algorithmic_tier', v_tier,
    'algorithmic_tier_label', v_tier_label,
    'summary', jsonb_build_object(
      'total_plays', v_total_plays,
      'save_rate', ROUND(v_avg_save::numeric, 3),
      'completion_rate', ROUND(v_avg_comp::numeric, 3),
      'early_skip_rate', ROUND(v_avg_skip::numeric, 3),
      'lamhat_to_full_rate', ROUND(v_avg_lamhat_conv::numeric, 3)
    ),
    'tracks', v_tracks,
    'rewind_heatmap', v_heatmap
  );
END;
$$;

-- ============================================================================
-- 8. ROW-LEVEL SECURITY POLICIES
-- ============================================================================
ALTER TABLE public.halqah_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blend_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blend_playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_recap_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_analytics_daily ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active halqah_rooms" ON public.halqah_rooms;
CREATE POLICY "Public read active halqah_rooms"
  ON public.halqah_rooms FOR SELECT TO anon, authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Service role manages halqah_rooms" ON public.halqah_rooms;
CREATE POLICY "Service role manages halqah_rooms"
  ON public.halqah_rooms FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role manages blend_invites" ON public.blend_invites;
CREATE POLICY "Service role manages blend_invites"
  ON public.blend_invites FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role manages blend_playlists" ON public.blend_playlists;
CREATE POLICY "Service role manages blend_playlists"
  ON public.blend_playlists FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role manages user_recap_snapshots" ON public.user_recap_snapshots;
CREATE POLICY "Service role manages user_recap_snapshots"
  ON public.user_recap_snapshots FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role manages creator_analytics_daily" ON public.creator_analytics_daily;
CREATE POLICY "Service role manages creator_analytics_daily"
  ON public.creator_analytics_daily FOR ALL TO service_role
  USING (true) WITH CHECK (true);

GRANT EXECUTE ON FUNCTION public.generate_blend_playlist(TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.compute_user_recap(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_creator_diagnostics(UUID) TO anon, authenticated, service_role;

COMMIT;
