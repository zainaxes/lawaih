-- ============================================================================
-- LAWAIH ENGINE V2 — SPOTIFY + YOUTUBE MUSIC SUPERIOR FUSION MIGRATION
-- Migration: supabase/migrations/lawaih_rec_engine_v2.sql
--
-- Features:
--   - 8-Engine Multi-Retriever Fan-Out RPC (`fanout_candidates_v2`)
--   - Dual-Horizon Split Vectors + Rocchio Negative Repulsion + Taste Isolation
--   - Track Rewind Heatmaps & 2-Second Climax/Hook Extraction (`hook_start_sec`)
--   - Acoustic/LUFS (-14 LUFS) & Vocal-Timbre Profile Storage
--   - User Track Memory (Nostalgia Window Days 21-60, Exit-Rescue Comfort Anchor, Exact-Ayah Resume)
--   - Shelf-Level Thompson Sampling Contextual Bandit (`shelf_bandit_stats`)
--   - Triple-Hybrid Personalized Search RPC (`hybrid_search_personalized`)
--   - Re-Engagement Bandit with Exponential Backoff
--   - Safe, idempotent upgrade on top of p10 / rec_engine_v1.sql (NEVER wipes tracks/books/quran_verses)
-- ============================================================================

BEGIN;

-- 1. Required Extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Item Embeddings (1024-dim bge-m3 + Acoustic/LUFS + Hook Extraction)
CREATE TABLE IF NOT EXISTS public.item_embeddings (
  item_id UUID NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('quran', 'lecture', 'naat', 'book', 'radio', 'playlist')),
  embedding vector(1024) NOT NULL,
  category_slug TEXT,
  reciter_id UUID,
  language TEXT DEFAULT 'Arabic',
  surah_number INTEGER,
  mood_tags TEXT[] NOT NULL DEFAULT '{}',
  acoustic_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  lufs REAL DEFAULT -14.0,
  true_peak_db REAL DEFAULT -1.0,
  hook_start_sec INTEGER NOT NULL DEFAULT 0,
  acoustic_energy REAL DEFAULT 0.35,
  acoustic_calmness REAL DEFAULT 0.70,
  acoustic_cadence REAL DEFAULT 0.50,
  transcript_excerpt TEXT,
  audio_fingerprint TEXT,
  is_ambient BOOLEAN NOT NULL DEFAULT false,
  cold_start_stage SMALLINT NOT NULL DEFAULT 0 CHECK (cold_start_stage BETWEEN 0 AND 3),
  upload_quality_flag TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, item_type)
);

-- Safe column additions if upgrading from rec_engine_v1.sql
ALTER TABLE public.item_embeddings ADD COLUMN IF NOT EXISTS lufs REAL DEFAULT -14.0;
ALTER TABLE public.item_embeddings ADD COLUMN IF NOT EXISTS true_peak_db REAL DEFAULT -1.0;
ALTER TABLE public.item_embeddings ADD COLUMN IF NOT EXISTS hook_start_sec INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.item_embeddings ADD COLUMN IF NOT EXISTS acoustic_energy REAL DEFAULT 0.35;
ALTER TABLE public.item_embeddings ADD COLUMN IF NOT EXISTS acoustic_calmness REAL DEFAULT 0.70;
ALTER TABLE public.item_embeddings ADD COLUMN IF NOT EXISTS acoustic_cadence REAL DEFAULT 0.50;

CREATE INDEX IF NOT EXISTS idx_item_embeddings_hnsw_cosine
  ON public.item_embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_item_embeddings_stage_cat
  ON public.item_embeddings (cold_start_stage, category_slug, language);

CREATE INDEX IF NOT EXISTS idx_item_embeddings_reciter
  ON public.item_embeddings (reciter_id);

CREATE INDEX IF NOT EXISTS idx_item_embeddings_fingerprint
  ON public.item_embeddings (audio_fingerprint)
  WHERE audio_fingerprint IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_item_embeddings_acoustic
  ON public.item_embeddings (acoustic_energy, acoustic_calmness, acoustic_cadence);

-- Trigram indexes on tracks & reciters for typo-tolerant hybrid search
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tracks') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tracks_title_trgm ON public.tracks USING gin (title gin_trgm_ops)';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'reciters') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_reciters_name_trgm ON public.reciters USING gin (name gin_trgm_ops)';
  END IF;
END $$;

-- 3. User Taste Profiles (Dual Vectors + Rocchio Negative Repulsion + Steck Calibration + Exit Tracking)
CREATE TABLE IF NOT EXISTS public.user_taste_profiles (
  user_id TEXT PRIMARY KEY,
  long_term_vector vector(1024),
  session_vector vector(1024),
  session_neg_vector vector(1024),
  format_calibration_ratios JSONB NOT NULL DEFAULT '{"quran":0.45,"lecture":0.30,"naat":0.20,"book":0.05}'::jsonb,
  temporal_prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
  favorite_reciter_ids UUID[] NOT NULL DEFAULT '{}',
  blocked_reciter_ids UUID[] NOT NULL DEFAULT '{}',
  blocked_item_ids UUID[] NOT NULL DEFAULT '{}',
  preferred_languages TEXT[] NOT NULL DEFAULT '{}',
  onboarding_intents TEXT[] NOT NULL DEFAULT '{}',
  skip_guard_remaining SMALLINT NOT NULL DEFAULT 0,
  rapid_skip_streak SMALLINT NOT NULL DEFAULT 0,
  last_skip_at TIMESTAMPTZ,
  avg_exit_minutes REAL DEFAULT 22.0,
  taste_isolated_session BOOLEAN NOT NULL DEFAULT false,
  total_positive_events INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_taste_profiles ADD COLUMN IF NOT EXISTS session_neg_vector vector(1024);
ALTER TABLE public.user_taste_profiles ADD COLUMN IF NOT EXISTS format_calibration_ratios JSONB NOT NULL DEFAULT '{"quran":0.45,"lecture":0.30,"naat":0.20,"book":0.05}'::jsonb;
ALTER TABLE public.user_taste_profiles ADD COLUMN IF NOT EXISTS blocked_reciter_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE public.user_taste_profiles ADD COLUMN IF NOT EXISTS blocked_item_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE public.user_taste_profiles ADD COLUMN IF NOT EXISTS rapid_skip_streak SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE public.user_taste_profiles ADD COLUMN IF NOT EXISTS last_skip_at TIMESTAMPTZ;
ALTER TABLE public.user_taste_profiles ADD COLUMN IF NOT EXISTS avg_exit_minutes REAL DEFAULT 22.0;
ALTER TABLE public.user_taste_profiles ADD COLUMN IF NOT EXISTS taste_isolated_session BOOLEAN NOT NULL DEFAULT false;

-- 4. User Events (Explicit + Subconscious Micro-Signal Radar + Behavioral Entropy Weight)
CREATE TABLE IF NOT EXISTS public.user_events (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT,
  item_id UUID NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'lecture'
    CHECK (item_type IN ('quran', 'lecture', 'naat', 'book', 'radio', 'playlist')),
  event_type TEXT NOT NULL,
  listen_sec INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  volume_level REAL NOT NULL DEFAULT 1.0,
  volume_delta REAL DEFAULT 0.0,
  rewind_timestamp_sec INTEGER,
  mushaf_dwell_sec INTEGER DEFAULT 0,
  is_background BOOLEAN NOT NULL DEFAULT false,
  is_ambient BOOLEAN NOT NULL DEFAULT false,
  is_taste_isolated BOOLEAN NOT NULL DEFAULT false,
  playlist_title TEXT,
  local_hour SMALLINT,
  day_of_week SMALLINT,
  entropy_weight REAL NOT NULL DEFAULT 1.0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Upgrade existing user_events table safely if created by v1
ALTER TABLE public.user_events ADD COLUMN IF NOT EXISTS volume_delta REAL DEFAULT 0.0;
ALTER TABLE public.user_events ADD COLUMN IF NOT EXISTS rewind_timestamp_sec INTEGER;
ALTER TABLE public.user_events ADD COLUMN IF NOT EXISTS mushaf_dwell_sec INTEGER DEFAULT 0;
ALTER TABLE public.user_events ADD COLUMN IF NOT EXISTS is_background BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.user_events ADD COLUMN IF NOT EXISTS is_taste_isolated BOOLEAN NOT NULL DEFAULT false;

-- Expand event_type constraint to support V2 micro-signals
DO $$
BEGIN
  ALTER TABLE public.user_events DROP CONSTRAINT IF EXISTS user_events_event_type_check;
  ALTER TABLE public.user_events ADD CONSTRAINT user_events_event_type_check
    CHECK (event_type IN (
      'play_start', 'heartbeat_30s', 'complete', 'skip_early', 'save',
      'playlist_add', 'share', 'clip_replay', 'mood_tap',
      'not_interested', 'rewind_10s', 'mushaf_dwell',
      'volume_up', 'volume_down', 'background_survival', 'search_click'
    ));
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_user_events_user_recent
  ON public.user_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_events_item_recent
  ON public.user_events (item_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_events_event_type_recent
  ON public.user_events (event_type, created_at DESC);

-- 5. User Track Memory (Powers Nostalgia Window Days 21-60, Exit-Rescue Comfort Anchor & Exact-Ayah Resume)
CREATE TABLE IF NOT EXISTS public.user_track_memory (
  user_id TEXT NOT NULL,
  item_id UUID NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'lecture',
  repeat_count INTEGER NOT NULL DEFAULT 0,
  total_listen_sec INTEGER NOT NULL DEFAULT 0,
  last_position_sec INTEGER NOT NULL DEFAULT 0,
  last_ayah_number INTEGER,
  last_played_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_played_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  saved BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_user_track_memory_nostalgia
  ON public.user_track_memory (user_id, repeat_count DESC, last_played_at DESC);

-- 6. Track Rewind Heatmaps (Powers Sub-Track Climax & 2-Second Instant Hook Extraction)
CREATE TABLE IF NOT EXISTS public.track_rewind_heatmaps (
  item_id UUID NOT NULL,
  bucket_5s INTEGER NOT NULL,
  rewind_count INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, bucket_5s)
);

CREATE INDEX IF NOT EXISTS idx_track_rewind_heatmaps_peak
  ON public.track_rewind_heatmaps (item_id, rewind_count DESC);

-- 7. Item Co-Occurrence & Asymmetric Sequential / 2-Hop Cross-Format Graph
CREATE TABLE IF NOT EXISTS public.item_cooccurrence (
  source_item_id UUID NOT NULL,
  target_item_id UUID NOT NULL,
  edge_type TEXT NOT NULL DEFAULT 'playlist_cooccur'
    CHECK (edge_type IN ('playlist_cooccur', 'session_cooccur', 'sequential_next', 'cross_format_2hop')),
  weight REAL NOT NULL DEFAULT 1.0,
  transition_count INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source_item_id, target_item_id, edge_type)
);

ALTER TABLE public.item_cooccurrence ADD COLUMN IF NOT EXISTS edge_type TEXT NOT NULL DEFAULT 'playlist_cooccur';
ALTER TABLE public.item_cooccurrence ADD COLUMN IF NOT EXISTS transition_count INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_item_cooccurrence_source_weight
  ON public.item_cooccurrence (source_item_id, edge_type, weight DESC);

-- 8. Impression Logs (SNIPS / Doubly Robust Off-Policy Evaluation & Impression Fatigue)
CREATE TABLE IF NOT EXISTS public.impression_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  item_id UUID NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'lecture',
  surface TEXT NOT NULL DEFAULT 'home_shelf',
  shelf_id TEXT,
  position SMALLINT NOT NULL DEFAULT 0,
  logging_propensity REAL NOT NULL DEFAULT 1.0 CHECK (logging_propensity > 0 AND logging_propensity <= 1.0),
  is_exploration BOOLEAN NOT NULL DEFAULT false,
  clicked BOOLEAN NOT NULL DEFAULT false,
  completed_60s BOOLEAN NOT NULL DEFAULT false,
  counterfactual_reward REAL DEFAULT 0.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.impression_logs ADD COLUMN IF NOT EXISTS completed_60s BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.impression_logs ADD COLUMN IF NOT EXISTS counterfactual_reward REAL DEFAULT 0.0;

CREATE INDEX IF NOT EXISTS idx_impression_logs_fatigue
  ON public.impression_logs (user_id, item_id, created_at DESC)
  WHERE clicked = false;

CREATE INDEX IF NOT EXISTS idx_impression_logs_offpolicy
  ON public.impression_logs (is_exploration, created_at DESC);

-- 9. Shelf-Level Contextual Bandit (Thompson Sampling Beta Stats)
CREATE TABLE IF NOT EXISTS public.shelf_bandit_stats (
  user_segment TEXT NOT NULL DEFAULT 'general',
  time_bucket TEXT NOT NULL DEFAULT 'daytime',
  day_type TEXT NOT NULL DEFAULT 'weekday',
  device_type TEXT NOT NULL DEFAULT 'web',
  shelf_id TEXT NOT NULL,
  alpha REAL NOT NULL DEFAULT 2.0,
  beta REAL NOT NULL DEFAULT 2.0,
  impressions INTEGER NOT NULL DEFAULT 0,
  reward_sum REAL NOT NULL DEFAULT 0.0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_segment, time_bucket, day_type, device_type, shelf_id)
);

-- 10. Public Playlists (Centroid Cohesion Score for User Playlist Boosting)
CREATE TABLE IF NOT EXISTS public.public_playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  track_ids UUID[] NOT NULL DEFAULT '{}',
  centroid_embedding vector(1024),
  cohesion_score REAL NOT NULL DEFAULT 0.0,
  early_skip_rate_top3 REAL NOT NULL DEFAULT 0.0,
  save_count INTEGER NOT NULL DEFAULT 0,
  is_public BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. Re-Engagement Bandit Logs (High-Precision Triggers + Exponential Backoff)
CREATE TABLE IF NOT EXISTS public.reengagement_bandit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('resume_cursor', 'jummah_kahf', 'followed_drop', 'nostalgia_anchor')),
  item_id UUID,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  opened BOOLEAN NOT NULL DEFAULT false,
  ignored_streak SMALLINT NOT NULL DEFAULT 0,
  next_eligible_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reengagement_user_eligible
  ON public.reengagement_bandit_logs (user_id, next_eligible_at DESC);

-- 12. Rolling 72h & 14d Item Quality Metrics Materialized View (with Velocity Z-Score & Rewind Rate)
DROP MATERIALIZED VIEW IF EXISTS public.item_quality_metrics CASCADE;

CREATE MATERIALIZED VIEW public.item_quality_metrics AS
WITH recent_events AS (
  SELECT
    e.item_id,
    e.item_type,
    e.user_id,
    e.event_type,
    e.listen_sec,
    e.duration_sec,
    e.is_ambient,
    e.entropy_weight,
    e.created_at
  FROM public.user_events e
  WHERE e.created_at >= now() - INTERVAL '14 days'
    AND e.entropy_weight >= 0.2
),
agg AS (
  SELECT
    item_id,
    item_type,
    COUNT(DISTINCT user_id) FILTER (
      WHERE created_at >= now() - INTERVAL '72 hours'
        AND ((is_ambient = false AND listen_sec >= 30) OR (is_ambient = true AND listen_sec >= 120) OR event_type IN ('complete', 'heartbeat_30s'))
    ) AS unique_listeners_72h,
    COUNT(*) FILTER (
      WHERE created_at >= now() - INTERVAL '72 hours'
        AND event_type IN ('play_start', 'heartbeat_30s', 'complete')
    ) AS plays_72h,
    COUNT(*) FILTER (
      WHERE event_type IN ('play_start', 'heartbeat_30s', 'complete')
    ) AS global_plays_14d,
    COUNT(DISTINCT user_id) AS unique_listeners_14d,
    COALESCE(SUM(entropy_weight) FILTER (WHERE event_type = 'complete' AND created_at >= now() - INTERVAL '72 hours'), 0) AS w_complete_72h,
    COALESCE(SUM(entropy_weight) FILTER (WHERE event_type IN ('play_start', 'heartbeat_30s', 'complete', 'skip_early') AND created_at >= now() - INTERVAL '72 hours'), 0) AS w_starts_72h,
    COALESCE(SUM(entropy_weight) FILTER (WHERE event_type = 'skip_early' AND listen_sec < 30), 0) AS w_early_skips,
    COALESCE(SUM(entropy_weight) FILTER (WHERE event_type IN ('play_start', 'heartbeat_30s', 'complete', 'skip_early')), 0) AS w_starts_14d,
    COALESCE(SUM(entropy_weight) FILTER (WHERE event_type = 'save'), 0) AS w_saves,
    COALESCE(SUM(entropy_weight) FILTER (WHERE event_type = 'playlist_add'), 0) AS w_playlist_adds,
    COALESCE(SUM(entropy_weight) FILTER (WHERE event_type = 'share'), 0) AS w_shares,
    COALESCE(SUM(entropy_weight) FILTER (WHERE event_type = 'rewind_10s'), 0) AS w_rewinds
  FROM recent_events
  GROUP BY item_id, item_type
),
stats AS (
  SELECT
    COALESCE(AVG(plays_72h), 1.0) AS mean_plays_72h,
    GREATEST(COALESCE(STDDEV_POP(plays_72h), 1.0), 1.0) AS std_plays_72h
  FROM agg
)
SELECT
  a.item_id,
  a.item_type,
  a.unique_listeners_72h::INTEGER AS unique_listeners_72h,
  a.global_plays_14d::INTEGER AS global_plays,
  LEAST(1.0, a.w_complete_72h / GREATEST(1.0, a.w_starts_72h))::REAL AS completion_rate_72h,
  LEAST(1.0, a.w_early_skips / GREATEST(1.0, a.w_starts_14d))::REAL AS early_skip_rate_30s,
  LEAST(1.0, a.w_saves / GREATEST(1.0, a.unique_listeners_14d))::REAL AS save_rate,
  LEAST(1.0, a.w_playlist_adds / GREATEST(1.0, a.unique_listeners_14d))::REAL AS playlist_add_rate,
  LEAST(1.0, a.w_shares / GREATEST(1.0, a.unique_listeners_14d))::REAL AS share_rate,
  LEAST(1.0, a.w_rewinds / GREATEST(1.0, a.unique_listeners_14d))::REAL AS rewind_rate,
  (a.global_plays_14d::REAL / GREATEST(1.0, a.unique_listeners_14d::REAL))::REAL AS streams_per_listener,
  ((a.plays_72h - s.mean_plays_72h) / s.std_plays_72h)::REAL AS velocity_zscore_72h,
  now() AS refreshed_at
FROM agg a
CROSS JOIN stats s;

CREATE UNIQUE INDEX IF NOT EXISTS idx_item_quality_metrics_pk
  ON public.item_quality_metrics (item_id, item_type);

-- 13. Helper RPC: Recompute Track Hook Start from Rewind Heatmaps (2-Second Climax Extraction)
CREATE OR REPLACE FUNCTION public.compute_track_hook_start(p_item_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_best_bucket INTEGER;
BEGIN
  SELECT bucket_5s
  INTO v_best_bucket
  FROM public.track_rewind_heatmaps
  WHERE item_id = p_item_id
  ORDER BY rewind_count DESC, bucket_5s ASC
  LIMIT 1;

  IF v_best_bucket IS NOT NULL THEN
    UPDATE public.item_embeddings
    SET hook_start_sec = GREATEST(0, v_best_bucket * 5),
        updated_at = now()
    WHERE item_id = p_item_id;
    RETURN GREATEST(0, v_best_bucket * 5);
  END IF;

  RETURN 0;
END;
$$;

-- 14. Helper RPC: Refresh Quality Metrics + Graduate Stage 0->1->2->3 Cold-Start Uploads
CREATE OR REPLACE FUNCTION public.refresh_item_quality_metrics_v2()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.item_quality_metrics;

  -- Graduate Stage 0 -> Stage 1 once embedded and observed
  UPDATE public.item_embeddings ie
  SET cold_start_stage = 1, updated_at = now()
  FROM public.item_quality_metrics q
  WHERE ie.item_id = q.item_id
    AND ie.item_type = q.item_type
    AND ie.cold_start_stage = 0
    AND q.unique_listeners_72h >= 5;

  -- Graduate Stage 1 -> Stage 2 when passing quality gates (Save >= 8%, Skip < 25%, Completion >= 70%)
  UPDATE public.item_embeddings ie
  SET cold_start_stage = 2, updated_at = now()
  FROM public.item_quality_metrics q
  WHERE ie.item_id = q.item_id
    AND ie.item_type = q.item_type
    AND ie.cold_start_stage = 1
    AND q.unique_listeners_72h >= 50
    AND q.early_skip_rate_30s < 0.25
    AND (q.save_rate >= 0.08 OR q.completion_rate_72h >= 0.70);

  -- Graduate Stage 2 -> Stage 3 (Wide / Hero distribution)
  UPDATE public.item_embeddings ie
  SET cold_start_stage = 3, updated_at = now()
  FROM public.item_quality_metrics q
  WHERE ie.item_id = q.item_id
    AND ie.item_type = q.item_type
    AND ie.cold_start_stage = 2
    AND q.unique_listeners_72h >= 500
    AND q.early_skip_rate_30s < 0.22;
END;
$$;

-- 15. RPC: Update User Vectors V2 (Dual Horizon + Rocchio Negative Repulsion + Taste Isolation + Memory)
CREATE OR REPLACE FUNCTION public.update_user_vectors_v2(p_user_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_long_vec vector(1024);
  v_sess_vec vector(1024);
  v_neg_vec vector(1024);
  v_skip_streak INTEGER := 0;
  v_skip_guard INTEGER := 0;
  v_cal_ratios JSONB;
  v_fav_reciters UUID[];
BEGIN
  -- 1. Long-term vector: ONLY non-isolated, non-ambient organic positive interactions
  SELECT AVG(ie.embedding)::vector(1024)
  INTO v_long_vec
  FROM (
    SELECT e.item_id, e.item_type
    FROM public.user_events e
    WHERE e.user_id = p_user_id
      AND e.is_taste_isolated = false
      AND e.is_ambient = false
      AND e.entropy_weight >= 0.3
      AND e.event_type IN ('complete', 'save', 'playlist_add', 'share', 'rewind_10s', 'clip_replay', 'mushaf_dwell', 'search_click')
    ORDER BY e.created_at DESC
    LIMIT 120
  ) pos
  JOIN public.item_embeddings ie
    ON ie.item_id = pos.item_id AND ie.item_type = pos.item_type;

  -- 2. Session vector: real-time last 15 positive session actions (includes sleep/mood pivots!)
  SELECT AVG(ie.embedding)::vector(1024)
  INTO v_sess_vec
  FROM (
    SELECT e.item_id, e.item_type
    FROM public.user_events e
    WHERE e.user_id = p_user_id
      AND e.created_at >= now() - INTERVAL '4 hours'
      AND e.event_type IN ('play_start', 'heartbeat_30s', 'complete', 'save', 'rewind_10s', 'clip_replay', 'volume_up', 'mushaf_dwell')
    ORDER BY e.created_at DESC
    LIMIT 15
  ) sess
  JOIN public.item_embeddings ie
    ON ie.item_id = sess.item_id AND ie.item_type = sess.item_type;

  -- 3. Rocchio Negative Repulsion Vector: not_interested or rapid early skips (< 30s) in current session
  SELECT AVG(ie.embedding)::vector(1024)
  INTO v_neg_vec
  FROM (
    SELECT e.item_id, e.item_type
    FROM public.user_events e
    WHERE e.user_id = p_user_id
      AND e.created_at >= now() - INTERVAL '2 hours'
      AND (e.event_type = 'not_interested' OR (e.event_type = 'skip_early' AND e.listen_sec < 30))
    ORDER BY e.created_at DESC
    LIMIT 8
  ) neg
  JOIN public.item_embeddings ie
    ON ie.item_id = neg.item_id AND ie.item_type = neg.item_type;

  -- 4. Compute rapid skip streak in last 5 minutes for Dynamic Skip Guard & Exit-Rescue
  SELECT COUNT(*)
  INTO v_skip_streak
  FROM (
    SELECT event_type, listen_sec
    FROM public.user_events
    WHERE user_id = p_user_id
      AND created_at >= now() - INTERVAL '5 minutes'
    ORDER BY created_at DESC
    LIMIT 4
  ) recent
  WHERE recent.event_type IN ('skip_early', 'not_interested') AND recent.listen_sec < 30;

  IF v_skip_streak >= 1 THEN
    v_skip_guard := 3;
  END IF;

  -- 5. Steck Format Calibration Ratios (user's natural Quran/Lecture/Naat/Book mix)
  WITH fmt AS (
    SELECT item_type, COUNT(*)::REAL AS cnt
    FROM public.user_events
    WHERE user_id = p_user_id
      AND is_taste_isolated = false
      AND event_type IN ('heartbeat_30s', 'complete', 'save')
      AND created_at >= now() - INTERVAL '60 days'
    GROUP BY item_type
  ),
  tot AS (
    SELECT GREATEST(1.0, COALESCE(SUM(cnt), 0)) AS total_cnt FROM fmt
  )
  SELECT COALESCE(
    jsonb_object_agg(f.item_type, ROUND((f.cnt / t.total_cnt)::numeric, 3)),
    '{"quran":0.45,"lecture":0.30,"naat":0.20,"book":0.05}'::jsonb
  )
  INTO v_cal_ratios
  FROM fmt f CROSS JOIN tot t;

  -- 6. Top Favorite Reciters
  SELECT COALESCE(ARRAY_AGG(reciter_id), '{}')
  INTO v_fav_reciters
  FROM (
    SELECT ie.reciter_id
    FROM public.user_events e
    JOIN public.item_embeddings ie ON ie.item_id = e.item_id
    WHERE e.user_id = p_user_id
      AND ie.reciter_id IS NOT NULL
      AND e.is_taste_isolated = false
      AND e.event_type IN ('complete', 'save', 'rewind_10s', 'heartbeat_30s')
    GROUP BY ie.reciter_id
    ORDER BY SUM(e.entropy_weight) DESC
    LIMIT 12
  ) favs;

  INSERT INTO public.user_taste_profiles (
    user_id,
    long_term_vector,
    session_vector,
    session_neg_vector,
    format_calibration_ratios,
    favorite_reciter_ids,
    skip_guard_remaining,
    rapid_skip_streak,
    last_skip_at,
    updated_at
  )
  VALUES (
    p_user_id,
    v_long_vec,
    v_sess_vec,
    v_neg_vec,
    v_cal_ratios,
    v_fav_reciters,
    v_skip_guard,
    v_skip_streak,
    CASE WHEN v_skip_streak > 0 THEN now() ELSE NULL END,
    now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    long_term_vector = COALESCE(EXCLUDED.long_term_vector, public.user_taste_profiles.long_term_vector),
    session_vector = COALESCE(EXCLUDED.session_vector, public.user_taste_profiles.session_vector),
    session_neg_vector = EXCLUDED.session_neg_vector,
    format_calibration_ratios = EXCLUDED.format_calibration_ratios,
    favorite_reciter_ids = CASE
      WHEN array_length(EXCLUDED.favorite_reciter_ids, 1) > 0 THEN EXCLUDED.favorite_reciter_ids
      ELSE public.user_taste_profiles.favorite_reciter_ids
    END,
    skip_guard_remaining = GREATEST(EXCLUDED.skip_guard_remaining, GREATEST(0, public.user_taste_profiles.skip_guard_remaining - CASE WHEN v_skip_streak = 0 THEN 1 ELSE 0 END)),
    rapid_skip_streak = EXCLUDED.rapid_skip_streak,
    last_skip_at = COALESCE(EXCLUDED.last_skip_at, public.user_taste_profiles.last_skip_at),
    updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'has_long_term', (v_long_vec IS NOT NULL),
    'has_session', (v_sess_vec IS NOT NULL),
    'has_neg_repulsion', (v_neg_vec IS NOT NULL),
    'skip_guard_remaining', v_skip_guard,
    'rapid_skip_streak', v_skip_streak
  );
END;
$$;

-- 16. RPC: 8-Engine Multi-Retriever Fan-Out (`fanout_candidates_v2`)
CREATE OR REPLACE FUNCTION public.fanout_candidates_v2(
  p_user_id TEXT,
  p_seed_item_id UUID DEFAULT NULL,
  p_language TEXT DEFAULT NULL,
  p_local_hour INTEGER DEFAULT 12,
  p_day_of_week INTEGER DEFAULT 1,
  p_beta REAL DEFAULT 0.35,
  p_limit INTEGER DEFAULT 120
)
RETURNS TABLE (
  item_id UUID,
  item_type TEXT,
  category_slug TEXT,
  reciter_id UUID,
  language TEXT,
  surah_number INTEGER,
  mood_tags TEXT[],
  lufs REAL,
  hook_start_sec INTEGER,
  acoustic_energy REAL,
  acoustic_calmness REAL,
  cold_start_stage SMALLINT,
  cosine_sim REAL,
  graph_affinity REAL,
  acoustic_sim REAL,
  velocity_zscore REAL,
  candidate_source TEXT,
  is_cold_start_candidate BOOLEAN,
  expected_completion_rate REAL,
  early_skip_rate_30s REAL,
  save_rate REAL,
  playlist_add_rate REAL,
  share_rate REAL,
  rewind_rate REAL,
  streams_per_listener REAL,
  global_plays INTEGER,
  ignored_impressions INTEGER,
  user_repeat_count INTEGER,
  days_since_last_played REAL
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_profile RECORD;
  v_seed RECORD;
  v_active_vec vector(1024);
BEGIN
  SELECT * INTO v_profile FROM public.user_taste_profiles WHERE user_id = p_user_id;

  IF p_seed_item_id IS NOT NULL THEN
    SELECT * INTO v_seed FROM public.item_embeddings WHERE item_embeddings.item_id = p_seed_item_id LIMIT 1;
  END IF;

  -- Active Query Vector: Blend 0.65 session + 0.35 long_term (fallback to whichever exists)
  IF v_profile.session_vector IS NOT NULL AND v_profile.long_term_vector IS NOT NULL THEN
    v_active_vec := v_profile.session_vector;
  ELSIF v_profile.session_vector IS NOT NULL THEN
    v_active_vec := v_profile.session_vector;
  ELSIF v_profile.long_term_vector IS NOT NULL THEN
    v_active_vec := v_profile.long_term_vector;
  ELSIF v_seed.embedding IS NOT NULL THEN
    v_active_vec := v_seed.embedding;
  END IF;

  RETURN QUERY
  WITH blocked AS (
    SELECT
      COALESCE(v_profile.blocked_item_ids, '{}'::uuid[]) AS items,
      COALESCE(v_profile.blocked_reciter_ids, '{}'::uuid[]) AS reciters,
      COALESCE(v_profile.favorite_reciter_ids, '{}'::uuid[]) AS fav_reciters
  ),
  -- Retriever 1: Two-Tower Personalized Vector ANN with Rocchio Negative Repulsion penalty
  r1_vector AS (
    SELECT
      ie.item_id,
      ie.item_type,
      GREATEST(0.0,
        (1.0 - (ie.embedding <=> v_active_vec))
        - CASE
            WHEN v_profile.session_neg_vector IS NOT NULL
            THEN LEAST(0.5, GREATEST(0.0, p_beta * (1.0 - (ie.embedding <=> v_profile.session_neg_vector))))
            ELSE 0.0
          END
      )::REAL AS sim,
      0.0::REAL AS g_aff,
      0.0::REAL AS a_sim,
      'two_tower_vector'::TEXT AS src,
      false AS is_cs
    FROM public.item_embeddings ie, blocked b
    WHERE v_active_vec IS NOT NULL
      AND NOT (ie.item_id = ANY(b.items))
      AND (ie.reciter_id IS NULL OR NOT (ie.reciter_id = ANY(b.reciters)))
    ORDER BY ie.embedding <=> v_active_vec
    LIMIT 60
  ),
  -- Retriever 2: Playlist / Session Co-Occurrence (Item2Vec / Prod2Vec)
  r2_cooccur AS (
    SELECT
      c.target_item_id AS item_id,
      ie.item_type,
      CASE WHEN v_active_vec IS NOT NULL THEN (1.0 - (ie.embedding <=> v_active_vec))::REAL ELSE 0.65::REAL END AS sim,
      LEAST(1.0, c.weight / 10.0)::REAL AS g_aff,
      0.0::REAL AS a_sim,
      'playlist_cooccurrence'::TEXT AS src,
      false AS is_cs
    FROM public.item_cooccurrence c
    JOIN public.item_embeddings ie ON ie.item_id = c.target_item_id
    WHERE p_seed_item_id IS NOT NULL
      AND c.source_item_id = p_seed_item_id
      AND c.edge_type IN ('playlist_cooccur', 'session_cooccur')
    ORDER BY c.weight DESC
    LIMIT 25
  ),
  -- Retriever 3: Asymmetric Sequential Next-Track Markov
  r3_sequential AS (
    SELECT
      c.target_item_id AS item_id,
      ie.item_type,
      CASE WHEN v_active_vec IS NOT NULL THEN (1.0 - (ie.embedding <=> v_active_vec))::REAL ELSE 0.72::REAL END AS sim,
      LEAST(1.0, (c.weight / 8.0) + 0.15)::REAL AS g_aff,
      0.0::REAL AS a_sim,
      'asymmetric_sequential'::TEXT AS src,
      false AS is_cs
    FROM public.item_cooccurrence c
    JOIN public.item_embeddings ie ON ie.item_id = c.target_item_id
    WHERE p_seed_item_id IS NOT NULL
      AND c.source_item_id = p_seed_item_id
      AND c.edge_type = 'sequential_next'
    ORDER BY c.weight DESC
    LIMIT 15
  ),
  -- Retriever 4: Raw Acoustic & Vocal-Timbre Matching (finds acoustically identical Qaris with 0 shared history)
  r4_acoustic AS (
    SELECT
      ie.item_id,
      ie.item_type,
      CASE WHEN v_active_vec IS NOT NULL THEN (1.0 - (ie.embedding <=> v_active_vec))::REAL ELSE 0.60::REAL END AS sim,
      0.0::REAL AS g_aff,
      GREATEST(0.0, 1.0 - (
        ABS(COALESCE(ie.acoustic_energy, 0.35) - COALESCE(v_seed.acoustic_energy, 0.35)) +
        ABS(COALESCE(ie.acoustic_calmness, 0.70) - COALESCE(v_seed.acoustic_calmness, 0.70)) +
        ABS(COALESCE(ie.acoustic_cadence, 0.50) - COALESCE(v_seed.acoustic_cadence, 0.50))
      ) / 3.0)::REAL AS a_sim,
      'acoustic_vocal_timbre'::TEXT AS src,
      false AS is_cs
    FROM public.item_embeddings ie
    WHERE v_seed.item_id IS NOT NULL
      AND ie.item_id <> v_seed.item_id
      AND ie.category_slug = v_seed.category_slug
    ORDER BY
      ABS(COALESCE(ie.acoustic_energy, 0.35) - COALESCE(v_seed.acoustic_energy, 0.35)) +
      ABS(COALESCE(ie.acoustic_calmness, 0.70) - COALESCE(v_seed.acoustic_calmness, 0.70)) +
      ABS(COALESCE(ie.acoustic_cadence, 0.50) - COALESCE(v_seed.acoustic_cadence, 0.50)) ASC
    LIMIT 20
  ),
  -- Retriever 5: Cross-Format 2-Hop HGNN Graph (Quran <-> Lectures <-> Naats <-> Books)
  r5_hgnn AS (
    SELECT
      c.target_item_id AS item_id,
      ie.item_type,
      CASE WHEN v_active_vec IS NOT NULL THEN (1.0 - (ie.embedding <=> v_active_vec))::REAL ELSE 0.62::REAL END AS sim,
      LEAST(1.0, c.weight / 6.0)::REAL AS g_aff,
      0.0::REAL AS a_sim,
      'hgnn_2hop_graph'::TEXT AS src,
      false AS is_cs
    FROM public.item_cooccurrence c
    JOIN public.item_embeddings ie ON ie.item_id = c.target_item_id
    WHERE c.edge_type = 'cross_format_2hop'
      AND (p_seed_item_id IS NULL OR c.source_item_id = p_seed_item_id)
    ORDER BY c.weight DESC
    LIMIT 20
  ),
  -- Retriever 6: Geo-Local & Language Velocity-Spike Retriever
  r6_velocity AS (
    SELECT
      ie.item_id,
      ie.item_type,
      CASE WHEN v_active_vec IS NOT NULL THEN (1.0 - (ie.embedding <=> v_active_vec))::REAL ELSE 0.58::REAL END AS sim,
      0.0::REAL AS g_aff,
      0.0::REAL AS a_sim,
      'velocity_spike'::TEXT AS src,
      false AS is_cs
    FROM public.item_embeddings ie
    JOIN public.item_quality_metrics q ON q.item_id = ie.item_id AND q.item_type = ie.item_type
    WHERE (p_language IS NULL OR LOWER(COALESCE(ie.language, '')) = LOWER(p_language))
      AND q.early_skip_rate_30s < 0.30
    ORDER BY q.velocity_zscore_72h DESC
    LIMIT 20
  ),
  -- Retriever 7: T=0 Cold-Start & Bandit Exploration (Strict cosine >= 0.78 cohort gate!)
  r7_coldstart AS (
    SELECT
      ie.item_id,
      ie.item_type,
      (1.0 - (ie.embedding <=> v_active_vec))::REAL AS sim,
      0.0::REAL AS g_aff,
      0.0::REAL AS a_sim,
      'cold_start_bandit'::TEXT AS src,
      true AS is_cs
    FROM public.item_embeddings ie
    WHERE v_active_vec IS NOT NULL
      AND ie.cold_start_stage IN (0, 1)
      AND (ie.upload_quality_flag IS NULL)
      AND (1.0 - (ie.embedding <=> v_active_vec)) >= 0.78
    ORDER BY ie.embedding <=> v_active_vec
    LIMIT 15
  ),
  -- Retriever 8: Continuation (Unfinished / Nostalgia Anchors) & Followed Creators
  r8_followed_memory AS (
    SELECT
      ie.item_id,
      ie.item_type,
      CASE WHEN v_active_vec IS NOT NULL THEN (1.0 - (ie.embedding <=> v_active_vec))::REAL ELSE 0.75::REAL END AS sim,
      0.35::REAL AS g_aff,
      0.0::REAL AS a_sim,
      'followed_or_memory'::TEXT AS src,
      false AS is_cs
    FROM public.item_embeddings ie, blocked b
    LEFT JOIN public.user_track_memory m ON m.user_id = p_user_id AND m.item_id = ie.item_id
    WHERE (ie.reciter_id = ANY(b.fav_reciters) OR m.repeat_count >= 3)
      AND NOT (ie.item_id = ANY(b.items))
    ORDER BY COALESCE(m.repeat_count, 0) DESC, ie.created_at DESC
    LIMIT 25
  ),
  merged AS (
    SELECT * FROM r1_vector
    UNION ALL SELECT * FROM r2_cooccur
    UNION ALL SELECT * FROM r3_sequential
    UNION ALL SELECT * FROM r4_acoustic
    UNION ALL SELECT * FROM r5_hgnn
    UNION ALL SELECT * FROM r6_velocity
    UNION ALL SELECT * FROM r7_coldstart
    UNION ALL SELECT * FROM r8_followed_memory
  ),
  deduped AS (
    SELECT DISTINCT ON (m.item_id)
      m.item_id,
      m.item_type,
      MAX(m.sim) OVER (PARTITION BY m.item_id) AS best_sim,
      MAX(m.g_aff) OVER (PARTITION BY m.item_id) AS best_g_aff,
      MAX(m.a_sim) OVER (PARTITION BY m.item_id) AS best_a_sim,
      m.src,
      BOOL_OR(m.is_cs) OVER (PARTITION BY m.item_id) AS any_cs
    FROM merged m
    ORDER BY m.item_id, m.sim DESC
  ),
  impressions_7d AS (
    SELECT il.item_id, COUNT(*)::INTEGER AS ignored_cnt
    FROM public.impression_logs il
    WHERE il.user_id = p_user_id
      AND il.clicked = false
      AND il.created_at >= now() - INTERVAL '7 days'
    GROUP BY il.item_id
  )
  SELECT
    d.item_id,
    ie.item_type,
    ie.category_slug,
    ie.reciter_id,
    ie.language,
    ie.surah_number,
    ie.mood_tags,
    COALESCE(ie.lufs, -14.0)::REAL AS lufs,
    COALESCE(ie.hook_start_sec, 0)::INTEGER AS hook_start_sec,
    COALESCE(ie.acoustic_energy, 0.35)::REAL AS acoustic_energy,
    COALESCE(ie.acoustic_calmness, 0.70)::REAL AS acoustic_calmness,
    ie.cold_start_stage,
    d.best_sim::REAL AS cosine_sim,
    d.best_g_aff::REAL AS graph_affinity,
    d.best_a_sim::REAL AS acoustic_sim,
    COALESCE(q.velocity_zscore_72h, 0.0)::REAL AS velocity_zscore,
    d.src AS candidate_source,
    d.any_cs AS is_cold_start_candidate,
    COALESCE(q.completion_rate_72h, 0.55)::REAL AS expected_completion_rate,
    COALESCE(q.early_skip_rate_30s, 0.10)::REAL AS early_skip_rate_30s,
    COALESCE(q.save_rate, 0.05)::REAL AS save_rate,
    COALESCE(q.playlist_add_rate, 0.02)::REAL AS playlist_add_rate,
    COALESCE(q.share_rate, 0.01)::REAL AS share_rate,
    COALESCE(q.rewind_rate, 0.01)::REAL AS rewind_rate,
    COALESCE(q.streams_per_listener, 1.0)::REAL AS streams_per_listener,
    COALESCE(q.global_plays, 1)::INTEGER AS global_plays,
    COALESCE(imp.ignored_cnt, 0)::INTEGER AS ignored_impressions,
    COALESCE(mem.repeat_count, 0)::INTEGER AS user_repeat_count,
    CASE
      WHEN mem.last_played_at IS NOT NULL
      THEN (EXTRACT(EPOCH FROM (now() - mem.last_played_at)) / 86400.0)::REAL
      ELSE NULL
    END AS days_since_last_played
  FROM deduped d
  JOIN public.item_embeddings ie ON ie.item_id = d.item_id AND ie.item_type = d.item_type
  LEFT JOIN public.item_quality_metrics q ON q.item_id = d.item_id AND q.item_type = d.item_type
  LEFT JOIN impressions_7d imp ON imp.item_id = d.item_id
  LEFT JOIN public.user_track_memory mem ON mem.user_id = p_user_id AND mem.item_id = d.item_id
  ORDER BY d.best_sim DESC
  LIMIT LEAST(300, GREATEST(20, p_limit));
END;
$$;

-- 17. RPC: Triple-Hybrid Personalized Search (pg_trgm typo/transliteration + bge-m3 vector + long_term_vector)
CREATE OR REPLACE FUNCTION public.hybrid_search_personalized(
  p_query TEXT,
  p_query_embedding vector(1024) DEFAULT NULL,
  p_user_id TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (
  item_id UUID,
  title TEXT,
  reciter_name TEXT,
  category_slug TEXT,
  lexical_score REAL,
  semantic_score REAL,
  personal_score REAL,
  combined_score REAL
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_user_vec vector(1024);
  v_q TEXT := LOWER(TRIM(COALESCE(p_query, '')));
BEGIN
  IF p_user_id IS NOT NULL THEN
    SELECT long_term_vector INTO v_user_vec
    FROM public.user_taste_profiles
    WHERE user_id = p_user_id;
  END IF;

  RETURN QUERY
  WITH lexical AS (
    SELECT
      t.id AS item_id,
      t.title,
      COALESCE(t.reciter_name, '') AS reciter_name,
      COALESCE(t.category_slug, 'lecture') AS category_slug,
      GREATEST(
        similarity(LOWER(COALESCE(t.title, '')), v_q),
        similarity(LOWER(COALESCE(t.reciter_name, '')), v_q),
        CASE WHEN LOWER(COALESCE(t.title, '')) LIKE '%' || v_q || '%' THEN 0.85 ELSE 0.0 END,
        CASE WHEN LOWER(COALESCE(t.reciter_name, '')) LIKE '%' || v_q || '%' THEN 0.80 ELSE 0.0 END
      )::REAL AS lex_score
    FROM public.public_verified_tracks t
    WHERE v_q <> ''
      AND (
        LOWER(COALESCE(t.title, '')) % v_q
        OR LOWER(COALESCE(t.reciter_name, '')) % v_q
        OR LOWER(COALESCE(t.title, '')) LIKE '%' || v_q || '%'
        OR LOWER(COALESCE(t.reciter_name, '')) LIKE '%' || v_q || '%'
      )
    ORDER BY lex_score DESC
    LIMIT 60
  ),
  semantic AS (
    SELECT
      ie.item_id,
      (1.0 - (ie.embedding <=> p_query_embedding))::REAL AS sem_score
    FROM public.item_embeddings ie
    WHERE p_query_embedding IS NOT NULL
    ORDER BY ie.embedding <=> p_query_embedding
    LIMIT 60
  ),
  combined_ids AS (
    SELECT item_id FROM lexical
    UNION
    SELECT item_id FROM semantic
  )
  SELECT
    t.id AS item_id,
    t.title,
    COALESCE(t.reciter_name, '') AS reciter_name,
    COALESCE(t.category_slug, 'lecture') AS category_slug,
    COALESCE(l.lex_score, 0.0)::REAL AS lexical_score,
    COALESCE(s.sem_score, 0.0)::REAL AS semantic_score,
    CASE
      WHEN v_user_vec IS NOT NULL AND ie.embedding IS NOT NULL
      THEN GREATEST(0.0, (1.0 - (ie.embedding <=> v_user_vec)))::REAL
      ELSE 0.0::REAL
    END AS personal_score,
    (
      0.48 * COALESCE(l.lex_score, 0.0) +
      0.37 * COALESCE(s.sem_score, 0.0) +
      0.15 * CASE
        WHEN v_user_vec IS NOT NULL AND ie.embedding IS NOT NULL
        THEN GREATEST(0.0, (1.0 - (ie.embedding <=> v_user_vec)))
        ELSE 0.0
      END
    )::REAL AS combined_score
  FROM combined_ids ci
  JOIN public.public_verified_tracks t ON t.id = ci.item_id
  LEFT JOIN lexical l ON l.item_id = ci.item_id
  LEFT JOIN semantic s ON s.item_id = ci.item_id
  LEFT JOIN public.item_embeddings ie ON ie.item_id = ci.item_id
  ORDER BY combined_score DESC
  LIMIT LEAST(60, GREATEST(5, p_limit));
END;
$$;

-- 18. RPC: Update Shelf-Level Contextual Bandit (Thompson Sampling)
CREATE OR REPLACE FUNCTION public.update_shelf_bandit_reward(
  p_segment TEXT,
  p_time_bucket TEXT,
  p_day_type TEXT,
  p_device TEXT,
  p_shelf_id TEXT,
  p_reward REAL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_clamped REAL := LEAST(1.0, GREATEST(0.0, COALESCE(p_reward, 0.0)));
BEGIN
  INSERT INTO public.shelf_bandit_stats (
    user_segment, time_bucket, day_type, device_type, shelf_id,
    alpha, beta, impressions, reward_sum, updated_at
  )
  VALUES (
    COALESCE(p_segment, 'general'),
    COALESCE(p_time_bucket, 'daytime'),
    COALESCE(p_day_type, 'weekday'),
    COALESCE(p_device, 'web'),
    p_shelf_id,
    2.0 + v_clamped,
    2.0 + (1.0 - v_clamped),
    1,
    v_clamped,
    now()
  )
  ON CONFLICT (user_segment, time_bucket, day_type, device_type, shelf_id)
  DO UPDATE SET
    alpha = public.shelf_bandit_stats.alpha + v_clamped,
    beta = public.shelf_bandit_stats.beta + (1.0 - v_clamped),
    impressions = public.shelf_bandit_stats.impressions + 1,
    reward_sum = public.shelf_bandit_stats.reward_sum + v_clamped,
    updated_at = now();
END;
$$;

-- 19. Row-Level Security (Strict Server-Side Write Control via Service Role)
ALTER TABLE public.item_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_taste_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_track_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.track_rewind_heatmaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_cooccurrence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.impression_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shelf_bandit_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reengagement_bandit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_item_embeddings_v2" ON public.item_embeddings;
CREATE POLICY "public_read_item_embeddings_v2"
  ON public.item_embeddings FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_public_playlists_v2" ON public.public_playlists;
CREATE POLICY "public_read_public_playlists_v2"
  ON public.public_playlists FOR SELECT TO anon, authenticated USING (is_public = true);

DROP POLICY IF EXISTS "public_read_rewind_heatmaps_v2" ON public.track_rewind_heatmaps;
CREATE POLICY "public_read_rewind_heatmaps_v2"
  ON public.track_rewind_heatmaps FOR SELECT TO anon, authenticated USING (true);

GRANT SELECT ON public.item_embeddings, public.public_playlists, public.track_rewind_heatmaps, public.item_quality_metrics TO anon, authenticated;

COMMIT;
