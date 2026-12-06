-- ============================================================================
-- LAWAIH HYPER-RETENTION & RECOMMENDATION ENGINE (V1 -> SCALE)
-- Migration: supabase/migrations/rec_engine_v1.sql
--
-- Architecture:
--   1. Hybrid Two-Tower + 2-Hop Cross-Format Graph (Spotify 2T-HGNN + YouTube ANN)
--   2. Split User Vectors: long_term_vector + real-time session_vector (1024-dim bge-m3)
--   3. Multi-Objective Quality Metrics (Completion, Save, Playlist Add, Share,
--      Early Skip <30s, Ambient >=120s Guard, Behavioral Entropy Anti-Gaming)
--   4. Off-Policy Propensity Logging (impression_logs with logging_propensity + is_exploration)
--   5. Stage 0 -> Stage 4 Upload-to-Viral Cold-Start & Public Playlist Cohesion Boost
--
-- Safety:
--   - 100% additive & idempotent; never alters or wipes books, tracks, or quran_verses.
--   - Strict Ahl-us-Sunnah wal-Jama'ah isolation enforced via public_verified_tracks / books.
-- ============================================================================

BEGIN;

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 2. CORE RECOMMENDATION TABLES
-- ============================================================================

-- 2a. Unified Dense Item Embeddings across all formats (1024-dim @cf/baai/bge-m3)
CREATE TABLE IF NOT EXISTS public.item_embeddings (
  item_id UUID NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('quran', 'lecture', 'naat', 'book', 'radio', 'playlist')),
  embedding vector(1024) NOT NULL,
  category_slug TEXT,
  reciter_id UUID,
  language TEXT,
  surah_number SMALLINT,
  mood_tags TEXT[] NOT NULL DEFAULT '{}',
  semantic_tokens TEXT[] NOT NULL DEFAULT '{}',
  acoustic_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  transcript_excerpt TEXT,
  audio_fingerprint TEXT,
  is_ambient BOOLEAN NOT NULL DEFAULT false,
  cold_start_stage SMALLINT NOT NULL DEFAULT 0 CHECK (cold_start_stage BETWEEN 0 AND 4),
  upload_quality_flag TEXT,
  embedded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, item_type)
);

-- HNSW index for sub-10ms cosine ANN retrieval
CREATE INDEX IF NOT EXISTS idx_item_embeddings_hnsw
  ON public.item_embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_item_embeddings_type_stage
  ON public.item_embeddings (item_type, cold_start_stage, embedded_at DESC);

CREATE INDEX IF NOT EXISTS idx_item_embeddings_reciter
  ON public.item_embeddings (reciter_id)
  WHERE reciter_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_item_embeddings_fingerprint
  ON public.item_embeddings (audio_fingerprint)
  WHERE audio_fingerprint IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_item_embeddings_mood_tags
  ON public.item_embeddings USING gin (mood_tags);

-- 2b. Split User Taste Profiles (Long-Term Identity vs Real-Time Session Intent)
CREATE TABLE IF NOT EXISTS public.user_taste_profiles (
  user_id TEXT PRIMARY KEY,
  long_term_vector vector(1024),
  session_vector vector(1024),
  temporal_prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
  favorite_reciter_ids UUID[] NOT NULL DEFAULT '{}',
  preferred_languages TEXT[] NOT NULL DEFAULT '{}',
  preferred_intents TEXT[] NOT NULL DEFAULT '{}',
  active_mood TEXT,
  skip_guard_remaining SMALLINT NOT NULL DEFAULT 0 CHECK (skip_guard_remaining BETWEEN 0 AND 10),
  session_event_count INTEGER NOT NULL DEFAULT 0,
  last_event_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_taste_profiles_updated
  ON public.user_taste_profiles (updated_at DESC);

-- 2c. High-Throughput Behavioral Events with Anti-Gaming Entropy Weight
CREATE TABLE IF NOT EXISTS public.user_events (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT,
  item_id UUID NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('quran', 'lecture', 'naat', 'book', 'radio', 'playlist')),
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'play_start',
      'heartbeat_30s',
      'complete',
      'skip_early',
      'save',
      'playlist_add',
      'share',
      'clip_replay',
      'mood_tap'
    )
  ),
  listen_sec INTEGER NOT NULL DEFAULT 0 CHECK (listen_sec >= 0 AND listen_sec <= 86400),
  duration_sec INTEGER NOT NULL DEFAULT 0 CHECK (duration_sec >= 0 AND duration_sec <= 86400),
  volume_level REAL NOT NULL DEFAULT 1.0 CHECK (volume_level >= 0.0 AND volume_level <= 1.0),
  is_ambient BOOLEAN NOT NULL DEFAULT false,
  playlist_title TEXT,
  local_hour SMALLINT CHECK (local_hour IS NULL OR local_hour BETWEEN 0 AND 23),
  day_of_week SMALLINT CHECK (day_of_week IS NULL OR day_of_week BETWEEN 0 AND 6),
  entropy_weight REAL NOT NULL DEFAULT 1.0 CHECK (entropy_weight >= 0.0 AND entropy_weight <= 1.0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_events_user_recent
  ON public.user_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_events_item_window
  ON public.user_events (item_id, item_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_events_type_window
  ON public.user_events (event_type, created_at DESC);

-- 2d. Cross-Format Co-Listening & Playlist Graph (2T-HGNN 2-Hop Message Passing)
CREATE TABLE IF NOT EXISTS public.item_cooccurrence (
  source_item_id UUID NOT NULL,
  source_item_type TEXT NOT NULL CHECK (source_item_type IN ('quran', 'lecture', 'naat', 'book', 'radio', 'playlist')),
  target_item_id UUID NOT NULL,
  target_item_type TEXT NOT NULL CHECK (target_item_type IN ('quran', 'lecture', 'naat', 'book', 'radio', 'playlist')),
  weight REAL NOT NULL DEFAULT 1.0,
  co_listen_count INTEGER NOT NULL DEFAULT 1,
  playlist_co_count INTEGER NOT NULL DEFAULT 0,
  cross_format BOOLEAN GENERATED ALWAYS AS (source_item_type <> target_item_type) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source_item_id, source_item_type, target_item_id, target_item_type),
  CHECK (NOT (source_item_id = target_item_id AND source_item_type = target_item_type))
);

CREATE INDEX IF NOT EXISTS idx_item_cooccurrence_source_weight
  ON public.item_cooccurrence (source_item_id, source_item_type, weight DESC);

CREATE INDEX IF NOT EXISTS idx_item_cooccurrence_cross_format
  ON public.item_cooccurrence (source_item_id, cross_format, weight DESC);

-- 2e. Off-Policy Propensity & Impression Fatigue Log (REINFORCE + SNIPS / CRM)
CREATE TABLE IF NOT EXISTS public.impression_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  item_id UUID NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('quran', 'lecture', 'naat', 'book', 'radio', 'playlist')),
  surface TEXT NOT NULL CHECK (
    surface IN ('home_shelf', 'autoplay', 'radio', 'daily_mix', 'reflection_clips', 'search')
  ),
  shelf_id TEXT,
  position SMALLINT NOT NULL DEFAULT 0,
  logging_propensity REAL NOT NULL DEFAULT 1.0 CHECK (logging_propensity > 0.0 AND logging_propensity <= 1.0),
  is_exploration BOOLEAN NOT NULL DEFAULT false,
  clicked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_impression_logs_fatigue
  ON public.impression_logs (user_id, item_id, surface, clicked, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_impression_logs_exploration
  ON public.impression_logs (is_exploration, created_at DESC)
  WHERE is_exploration = true;

-- 2f. Stage 4: Boostable User-Created Public Playlists with Centroid Cohesion
CREATE TABLE IF NOT EXISTS public.public_playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  track_ids UUID[] NOT NULL DEFAULT '{}',
  title_embedding vector(1024),
  centroid_cohesion_score REAL NOT NULL DEFAULT 0.0,
  session_retention_score REAL NOT NULL DEFAULT 0.0,
  save_count INTEGER NOT NULL DEFAULT 0,
  is_public BOOLEAN NOT NULL DEFAULT true,
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_public_playlists_title_trgm
  ON public.public_playlists USING gin (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_public_playlists_embedding_hnsw
  ON public.public_playlists
  USING hnsw (title_embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- ============================================================================
-- 3. ROLLING 72-HOUR & 14-DAY ITEM QUALITY METRICS (MATERIALIZED VIEW)
-- ============================================================================
DROP MATERIALIZED VIEW IF EXISTS public.item_quality_metrics;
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
    AND e.entropy_weight > 0.05
),
agg AS (
  SELECT
    item_id,
    item_type,
    -- Valid stream threshold: >= 30s (or >= 120s for ambient/sleep/rain tracks)
    SUM(
      CASE
        WHEN event_type IN ('heartbeat_30s', 'complete')
          AND (
            (is_ambient = true AND listen_sec >= 120)
            OR (is_ambient = false AND listen_sec >= 30)
          )
        THEN entropy_weight
        ELSE 0
      END
    ) AS valid_streams_14d,
    SUM(
      CASE
        WHEN created_at >= now() - INTERVAL '72 hours'
          AND event_type IN ('heartbeat_30s', 'complete')
          AND (
            (is_ambient = true AND listen_sec >= 120)
            OR (is_ambient = false AND listen_sec >= 30)
          )
        THEN entropy_weight
        ELSE 0
      END
    ) AS valid_streams_72h,
    COUNT(DISTINCT user_id) FILTER (
      WHERE event_type IN ('play_start', 'heartbeat_30s', 'complete')
    ) AS unique_listeners_14d,
    SUM(CASE WHEN event_type = 'play_start' THEN entropy_weight ELSE 0 END) AS play_starts_14d,
    SUM(
      CASE
        WHEN event_type = 'complete'
          OR (duration_sec > 0 AND listen_sec >= GREATEST(30, LEAST(900, (duration_sec * 0.75)::int)))
        THEN entropy_weight
        ELSE 0
      END
    ) AS completions_14d,
    SUM(CASE WHEN event_type = 'skip_early' THEN entropy_weight ELSE 0 END) AS early_skips_14d,
    SUM(CASE WHEN event_type = 'save' THEN entropy_weight ELSE 0 END) AS saves_14d,
    SUM(CASE WHEN event_type = 'playlist_add' THEN entropy_weight ELSE 0 END) AS playlist_adds_14d,
    SUM(CASE WHEN event_type = 'share' THEN entropy_weight ELSE 0 END) AS shares_14d,
    SUM(CASE WHEN event_type = 'clip_replay' THEN entropy_weight ELSE 0 END) AS clip_replays_14d
  FROM recent_events
  GROUP BY item_id, item_type
),
coherence AS (
  -- Audience coherence: average cosine similarity between item_embedding and saving/completing listeners
  SELECT
    e.item_id,
    e.item_type,
    AVG(1.0 - (ie.embedding <=> utp.long_term_vector))::real AS audience_coherence
  FROM recent_events e
  JOIN public.item_embeddings ie
    ON ie.item_id = e.item_id AND ie.item_type = e.item_type
  JOIN public.user_taste_profiles utp
    ON utp.user_id = e.user_id AND utp.long_term_vector IS NOT NULL
  WHERE e.event_type IN ('save', 'complete', 'playlist_add')
  GROUP BY e.item_id, e.item_type
)
SELECT
  a.item_id,
  a.item_type,
  ROUND(a.valid_streams_72h::numeric, 2)::real AS valid_streams_72h,
  ROUND(a.valid_streams_14d::numeric, 2)::real AS valid_streams_14d,
  a.unique_listeners_14d::integer AS unique_listeners_14d,
  (a.valid_streams_14d / GREATEST(1, a.unique_listeners_14d))::real AS streams_per_listener,
  LEAST(1.0, (a.completions_14d / GREATEST(1.0, a.play_starts_14d)))::real AS completion_rate,
  LEAST(1.0, (a.early_skips_14d / GREATEST(1.0, a.play_starts_14d)))::real AS early_skip_rate_30s,
  LEAST(1.0, (a.saves_14d / GREATEST(1, a.unique_listeners_14d)))::real AS save_rate,
  LEAST(1.0, (a.playlist_adds_14d / GREATEST(1, a.unique_listeners_14d)))::real AS playlist_add_rate,
  LEAST(1.0, (a.shares_14d / GREATEST(1, a.unique_listeners_14d)))::real AS share_rate,
  a.clip_replays_14d::real AS clip_replays_14d,
  COALESCE(c.audience_coherence, 0.72)::real AS audience_coherence,
  -- Deterministic Stage 1 -> Stage 4 Escalation Ladder
  CASE
    WHEN a.unique_listeners_14d >= 500
      AND (a.shares_14d / GREATEST(1, a.unique_listeners_14d)) >= 0.05
      AND (a.saves_14d / GREATEST(1, a.unique_listeners_14d)) >= 0.12
      AND (a.early_skips_14d / GREATEST(1.0, a.play_starts_14d)) < 0.25
    THEN 4
    WHEN a.unique_listeners_14d >= 100
      AND (a.saves_14d / GREATEST(1, a.unique_listeners_14d)) >= 0.15
      AND (a.valid_streams_14d / GREATEST(1, a.unique_listeners_14d)) >= 1.35
      AND (a.early_skips_14d / GREATEST(1.0, a.play_starts_14d)) < 0.25
    THEN 3
    WHEN a.valid_streams_14d >= 30
      AND (a.saves_14d / GREATEST(1, a.unique_listeners_14d)) >= 0.08
      AND (a.early_skips_14d / GREATEST(1.0, a.play_starts_14d)) < 0.30
    THEN 2
    ELSE 1
  END::smallint AS computed_stage,
  now() AS refreshed_at
FROM agg a
LEFT JOIN coherence c
  ON c.item_id = a.item_id AND c.item_type = a.item_type;

CREATE UNIQUE INDEX IF NOT EXISTS idx_item_quality_metrics_pk
  ON public.item_quality_metrics (item_id, item_type);

CREATE OR REPLACE FUNCTION public.refresh_item_quality_metrics()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.item_quality_metrics;

  -- Sync computed escalation stages back to item_embeddings
  UPDATE public.item_embeddings ie
  SET
    cold_start_stage = m.computed_stage,
    updated_at = now()
  FROM public.item_quality_metrics m
  WHERE ie.item_id = m.item_id
    AND ie.item_type = m.item_type
    AND ie.upload_quality_flag IS NULL
    AND ie.cold_start_stage IS DISTINCT FROM m.computed_stage;
END;
$$;

-- ============================================================================
-- 4. RPC: UPDATE USER SPLIT VECTORS + CO-OCCURRENCE GRAPH + PLAYLIST TOKENS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.update_user_vectors(p_user_id TEXT)
RETURNS TABLE (
  user_id TEXT,
  has_long_term BOOLEAN,
  has_session BOOLEAN,
  skip_guard_remaining SMALLINT,
  session_events INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_long_vec vector(1024);
  v_sess_vec vector(1024);
  v_skip_guard SMALLINT := 0;
  v_sess_count INTEGER := 0;
  v_temporal JSONB := '{}'::jsonb;
  v_last_skip_at TIMESTAMPTZ;
  v_last_pos_at TIMESTAMPTZ;
BEGIN
  IF p_user_id IS NULL OR length(btrim(p_user_id)) < 3 THEN
    RAISE EXCEPTION 'Invalid p_user_id';
  END IF;

  -- A. Compute Long-Term Vector: exponentially decayed weighted average of all-time positive signals
  --    (half-life ~21 days, weighted by signal strength * anti-gaming entropy_weight)
  WITH weighted_long AS (
    SELECT
      ie.embedding,
      (
        CASE e.event_type
          WHEN 'save' THEN 5.0
          WHEN 'playlist_add' THEN 4.5
          WHEN 'share' THEN 4.0
          WHEN 'complete' THEN 3.0
          WHEN 'clip_replay' THEN 2.8
          WHEN 'heartbeat_30s' THEN 1.2
          WHEN 'mood_tap' THEN 0.8
          ELSE 0.0
        END
        * e.entropy_weight
        * EXP(-EXTRACT(EPOCH FROM (now() - e.created_at)) / (86400.0 * 30.0))
      ) AS w
    FROM public.user_events e
    JOIN public.item_embeddings ie
      ON ie.item_id = e.item_id AND ie.item_type = e.item_type
    WHERE e.user_id = p_user_id
      AND e.entropy_weight > 0.05
      AND e.event_type <> 'skip_early'
    ORDER BY e.created_at DESC
    LIMIT 250
  ),
  expanded_long AS (
    SELECT
      idx,
      SUM(val * w) / NULLIF(SUM(w), 0) AS avg_val
    FROM weighted_long,
      LATERAL unnest(embedding::real[]) WITH ORDINALITY AS u(val, idx)
    WHERE w > 0
    GROUP BY idx
  )
  SELECT array_agg(avg_val ORDER BY idx)::vector(1024)
  INTO v_long_vec
  FROM expanded_long;

  -- B. Compute Real-Time Session Vector: last 15 session actions with aggressive recency decay
  --    (skips repel slightly; completions, saves, clip replays, mood taps pull strongly)
  WITH recent_15 AS (
    SELECT
      e.event_type,
      e.entropy_weight,
      e.created_at,
      ie.embedding,
      ROW_NUMBER() OVER (ORDER BY e.created_at DESC) AS rn
    FROM public.user_events e
    JOIN public.item_embeddings ie
      ON ie.item_id = e.item_id AND ie.item_type = e.item_type
    WHERE e.user_id = p_user_id
      AND e.created_at >= now() - INTERVAL '6 hours'
      AND e.entropy_weight > 0.05
    ORDER BY e.created_at DESC
    LIMIT 15
  ),
  weighted_sess AS (
    SELECT
      embedding,
      (
        CASE event_type
          WHEN 'save' THEN 4.5
          WHEN 'clip_replay' THEN 4.0
          WHEN 'complete' THEN 3.5
          WHEN 'playlist_add' THEN 3.5
          WHEN 'mood_tap' THEN 3.0
          WHEN 'heartbeat_30s' THEN 1.8
          WHEN 'play_start' THEN 1.0
          WHEN 'skip_early' THEN -0.6
          ELSE 0.0
        END
        * entropy_weight
        * EXP(-0.22 * (rn - 1))
      ) AS w
    FROM recent_15
  ),
  expanded_sess AS (
    SELECT
      idx,
      SUM(val * w) / NULLIF(SUM(ABS(w)), 0) AS avg_val
    FROM weighted_sess,
      LATERAL unnest(embedding::real[]) WITH ORDINALITY AS u(val, idx)
    GROUP BY idx
  )
  SELECT
    array_agg(avg_val ORDER BY idx)::vector(1024),
    (SELECT COUNT(*)::integer FROM recent_15)
  INTO v_sess_vec, v_sess_count
  FROM expanded_sess;

  -- C. Dynamic Skip Guard: if user skipped an auxiliary/discovery track <30s recently,
  --    lock next 3 queue slots back to high-confidence familiarity
  SELECT MAX(created_at) INTO v_last_skip_at
  FROM public.user_events
  WHERE user_id = p_user_id
    AND event_type = 'skip_early'
    AND created_at >= now() - INTERVAL '15 minutes';

  SELECT MAX(created_at) INTO v_last_pos_at
  FROM public.user_events
  WHERE user_id = p_user_id
    AND event_type IN ('complete', 'save', 'heartbeat_30s')
    AND created_at >= now() - INTERVAL '15 minutes';

  IF v_last_skip_at IS NOT NULL AND (v_last_pos_at IS NULL OR v_last_skip_at >= v_last_pos_at) THEN
    v_skip_guard := 3;
  ELSE
    SELECT GREATEST(0, COALESCE(utp.skip_guard_remaining, 0) - 1)::smallint
    INTO v_skip_guard
    FROM public.user_taste_profiles utp
    WHERE utp.user_id = p_user_id;
    v_skip_guard := COALESCE(v_skip_guard, 0);
  END IF;

  -- D. Temporal spiritual preferences (hour bucket -> preferred category)
  SELECT COALESCE(jsonb_object_agg(bucket, top_type), '{}'::jsonb)
  INTO v_temporal
  FROM (
    SELECT DISTINCT ON (bucket)
      bucket,
      item_type AS top_type
    FROM (
      SELECT
        CASE
          WHEN local_hour BETWEEN 4 AND 6 THEN 'fajr'
          WHEN local_hour BETWEEN 7 AND 17 THEN 'daytime'
          WHEN local_hour BETWEEN 18 AND 21 THEN 'evening'
          ELSE 'night'
        END AS bucket,
        item_type,
        COUNT(*) AS cnt
      FROM public.user_events
      WHERE user_id = p_user_id
        AND local_hour IS NOT NULL
        AND event_type IN ('complete', 'heartbeat_30s', 'save')
      GROUP BY 1, 2
    ) t
    ORDER BY bucket, cnt DESC
  ) ranked;

  -- E. Upsert user_taste_profiles (preserving existing long_term_vector if no new long events)
  INSERT INTO public.user_taste_profiles (
    user_id,
    long_term_vector,
    session_vector,
    temporal_prefs,
    skip_guard_remaining,
    session_event_count,
    last_event_at,
    updated_at
  )
  VALUES (
    p_user_id,
    v_long_vec,
    COALESCE(v_sess_vec, v_long_vec),
    v_temporal,
    v_skip_guard,
    COALESCE(v_sess_count, 0),
    now(),
    now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    long_term_vector = COALESCE(EXCLUDED.long_term_vector, public.user_taste_profiles.long_term_vector),
    session_vector = COALESCE(EXCLUDED.session_vector, public.user_taste_profiles.session_vector),
    temporal_prefs = CASE
      WHEN EXCLUDED.temporal_prefs <> '{}'::jsonb THEN EXCLUDED.temporal_prefs
      ELSE public.user_taste_profiles.temporal_prefs
    END,
    skip_guard_remaining = EXCLUDED.skip_guard_remaining,
    session_event_count = EXCLUDED.session_event_count,
    last_event_at = now(),
    updated_at = now();

  -- F. Update 2T-HGNN Cross-Format Co-Listening Graph from the user's last 5 positive items
  WITH last_pos AS (
    SELECT DISTINCT ON (item_id, item_type)
      item_id,
      item_type,
      created_at
    FROM public.user_events
    WHERE user_id = p_user_id
      AND event_type IN ('complete', 'save', 'playlist_add', 'heartbeat_30s', 'clip_replay')
      AND entropy_weight >= 0.4
      AND created_at >= now() - INTERVAL '3 hours'
    ORDER BY item_id, item_type, created_at DESC
    LIMIT 5
  )
  INSERT INTO public.item_cooccurrence (
    source_item_id, source_item_type, target_item_id, target_item_type,
    weight, co_listen_count, updated_at
  )
  SELECT
    a.item_id, a.item_type, b.item_id, b.item_type,
    1.0, 1, now()
  FROM last_pos a
  JOIN last_pos b
    ON NOT (a.item_id = b.item_id AND a.item_type = b.item_type)
  ON CONFLICT (source_item_id, source_item_type, target_item_id, target_item_type)
  DO UPDATE SET
    co_listen_count = public.item_cooccurrence.co_listen_count + 1,
    weight = LEAST(100.0, public.item_cooccurrence.weight + 0.5),
    updated_at = now();

  -- G. Semantic Playlist-Add Tagging: append clean playlist intent tokens to item_embeddings
  UPDATE public.item_embeddings ie
  SET
    semantic_tokens = (
      SELECT ARRAY(
        SELECT DISTINCT tok
        FROM unnest(
          ie.semantic_tokens || regexp_split_to_array(lower(btrim(e.playlist_title)), '[^a-z0-9\u0600-\u06FF]+')
        ) AS tok
        WHERE length(tok) >= 3
        LIMIT 32
      )
    ),
    updated_at = now()
  FROM (
    SELECT DISTINCT ON (item_id, item_type) item_id, item_type, playlist_title
    FROM public.user_events
    WHERE user_id = p_user_id
      AND event_type = 'playlist_add'
      AND playlist_title IS NOT NULL
      AND length(btrim(playlist_title)) >= 3
      AND created_at >= now() - INTERVAL '1 hour'
    ORDER BY item_id, item_type, created_at DESC
  ) e
  WHERE ie.item_id = e.item_id AND ie.item_type = e.item_type;

  RETURN QUERY
  SELECT
    utp.user_id,
    (utp.long_term_vector IS NOT NULL),
    (utp.session_vector IS NOT NULL),
    utp.skip_guard_remaining,
    utp.session_event_count
  FROM public.user_taste_profiles utp
  WHERE utp.user_id = p_user_id;
END;
$$;

-- ============================================================================
-- 5. RPC: SECOND-1 ONBOARDING TASTE SEEDER (ZERO COLD-START DEAD ZONE)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.seed_user_taste_from_onboarding(
  p_user_id TEXT,
  p_scholar_ids UUID[] DEFAULT '{}',
  p_languages TEXT[] DEFAULT '{}',
  p_intents TEXT[] DEFAULT '{}'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seed_vec vector(1024);
BEGIN
  IF p_user_id IS NULL OR length(btrim(p_user_id)) < 3 THEN
    RETURN false;
  END IF;

  WITH matched_items AS (
    SELECT ie.embedding
    FROM public.item_embeddings ie
    WHERE
      (cardinality(p_scholar_ids) > 0 AND ie.reciter_id = ANY(p_scholar_ids))
      OR (cardinality(p_languages) > 0 AND lower(COALESCE(ie.language, '')) = ANY(
        SELECT lower(x) FROM unnest(p_languages) x
      ))
      OR (cardinality(p_intents) > 0 AND ie.mood_tags && (
        SELECT array_agg(lower(x)) FROM unnest(p_intents) x
      ))
    ORDER BY ie.cold_start_stage DESC, ie.embedded_at DESC
    LIMIT 60
  ),
  expanded AS (
    SELECT idx, AVG(val) AS avg_val
    FROM matched_items,
      LATERAL unnest(embedding::real[]) WITH ORDINALITY AS u(val, idx)
    GROUP BY idx
  )
  SELECT array_agg(avg_val ORDER BY idx)::vector(1024)
  INTO v_seed_vec
  FROM expanded;

  INSERT INTO public.user_taste_profiles (
    user_id,
    long_term_vector,
    session_vector,
    favorite_reciter_ids,
    preferred_languages,
    preferred_intents,
    updated_at
  )
  VALUES (
    p_user_id,
    v_seed_vec,
    v_seed_vec,
    COALESCE(p_scholar_ids, '{}'),
    COALESCE(p_languages, '{}'),
    COALESCE(p_intents, '{}'),
    now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    long_term_vector = COALESCE(EXCLUDED.long_term_vector, public.user_taste_profiles.long_term_vector),
    session_vector = COALESCE(EXCLUDED.session_vector, public.user_taste_profiles.session_vector),
    favorite_reciter_ids = EXCLUDED.favorite_reciter_ids,
    preferred_languages = EXCLUDED.preferred_languages,
    preferred_intents = EXCLUDED.preferred_intents,
    updated_at = now();

  RETURN true;
END;
$$;

-- ============================================================================
-- 6. RPC: HYBRID TWO-TOWER ANN + 2T-HGNN CROSS-FORMAT CANDIDATE RETRIEVAL
-- ============================================================================
CREATE OR REPLACE FUNCTION public.match_candidates_hybrid(
  p_user_id TEXT,
  p_query_vec vector(1024) DEFAULT NULL,
  p_limit INTEGER DEFAULT 60,
  p_item_types TEXT[] DEFAULT NULL,
  p_local_hour SMALLINT DEFAULT NULL,
  p_day_of_week SMALLINT DEFAULT NULL
)
RETURNS TABLE (
  item_id UUID,
  item_type TEXT,
  category_slug TEXT,
  reciter_id UUID,
  surah_number SMALLINT,
  mood_tags TEXT[],
  cold_start_stage SMALLINT,
  candidate_source TEXT,
  cosine_sim REAL,
  graph_affinity REAL,
  expected_completion_rate REAL,
  streams_per_listener REAL,
  save_rate REAL,
  playlist_add_rate REAL,
  share_rate REAL,
  early_skip_rate_30s REAL,
  ignored_impressions INTEGER,
  is_cold_start_candidate BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_effective_vec vector(1024);
  v_long_vec vector(1024);
  v_sess_vec vector(1024);
  v_capped_limit INTEGER := GREATEST(10, LEAST(COALESCE(p_limit, 60), 200));
BEGIN
  -- Resolve split user query vector if not explicitly supplied:
  -- query_vector = 0.65 * session_vector + 0.35 * long_term_vector
  IF p_query_vec IS NOT NULL THEN
    v_effective_vec := p_query_vec;
  ELSE
    SELECT utp.long_term_vector, utp.session_vector
    INTO v_long_vec, v_sess_vec
    FROM public.user_taste_profiles utp
    WHERE utp.user_id = p_user_id;

    IF v_sess_vec IS NOT NULL AND v_long_vec IS NOT NULL THEN
      SELECT array_agg((0.65 * s.val + 0.35 * l.val)::real ORDER BY s.idx)::vector(1024)
      INTO v_effective_vec
      FROM unnest(v_sess_vec::real[]) WITH ORDINALITY AS s(val, idx)
      JOIN unnest(v_long_vec::real[]) WITH ORDINALITY AS l(val, idx) USING (idx);
    ELSE
      v_effective_vec := COALESCE(v_sess_vec, v_long_vec);
    END IF;
  END IF;

  RETURN QUERY
  WITH
  -- Tower A: pgvector HNSW Cosine ANN retrieval
  ann_candidates AS (
    SELECT
      ie.item_id,
      ie.item_type,
      (CASE WHEN v_effective_vec IS NOT NULL THEN (1.0 - (ie.embedding <=> v_effective_vec))::real ELSE 0.5::real END) AS sim,
      0.0::real AS g_aff,
      'ann_two_tower'::text AS src
    FROM public.item_embeddings ie
    WHERE ie.upload_quality_flag IS NULL
      AND (p_item_types IS NULL OR ie.item_type = ANY(p_item_types))
    ORDER BY
      CASE WHEN v_effective_vec IS NOT NULL THEN (ie.embedding <=> v_effective_vec) ELSE 0.5 END ASC,
      ie.embedded_at DESC
    LIMIT v_capped_limit
  ),
  -- Tower B: 2T-HGNN 1-hop + 2-hop Cross-Format Co-Listening Graph Expansion
  user_seeds AS (
    SELECT DISTINCT e.item_id, e.item_type
    FROM public.user_events e
    WHERE e.user_id = p_user_id
      AND e.event_type IN ('complete', 'save', 'playlist_add', 'clip_replay', 'heartbeat_30s')
      AND e.entropy_weight >= 0.4
    ORDER BY e.item_id
    LIMIT 12
  ),
  hop1 AS (
    SELECT
      co.target_item_id AS item_id,
      co.target_item_type AS item_type,
      SUM(co.weight) AS score
    FROM user_seeds s
    JOIN public.item_cooccurrence co
      ON co.source_item_id = s.item_id AND co.source_item_type = s.item_type
    GROUP BY co.target_item_id, co.target_item_type
    ORDER BY score DESC
    LIMIT 30
  ),
  hop2 AS (
    SELECT
      co.target_item_id AS item_id,
      co.target_item_type AS item_type,
      SUM(co.weight * 0.45) AS score
    FROM hop1 h1
    JOIN public.item_cooccurrence co
      ON co.source_item_id = h1.item_id AND co.source_item_type = h1.item_type
    GROUP BY co.target_item_id, co.target_item_type
    ORDER BY score DESC
    LIMIT 25
  ),
  graph_candidates AS (
    SELECT
      g.item_id,
      g.item_type,
      (CASE WHEN v_effective_vec IS NOT NULL THEN (1.0 - (ie.embedding <=> v_effective_vec))::real ELSE 0.5::real END) AS sim,
      LEAST(1.0, (SUM(g.score) / 10.0))::real AS g_aff,
      'hgnn_2hop_graph'::text AS src
    FROM (SELECT * FROM hop1 UNION ALL SELECT * FROM hop2) g
    JOIN public.item_embeddings ie
      ON ie.item_id = g.item_id AND ie.item_type = g.item_type
    WHERE ie.upload_quality_flag IS NULL
      AND (p_item_types IS NULL OR ie.item_type = ANY(p_item_types))
    GROUP BY g.item_id, g.item_type, ie.embedding
    ORDER BY SUM(g.score) DESC
    LIMIT 30
  ),
  -- Tower C: Stage 0/1 Coherent Cold-Start Exploration Cohort (cosine >= 0.78)
  cold_start_candidates AS (
    SELECT
      ie.item_id,
      ie.item_type,
      (1.0 - (ie.embedding <=> v_effective_vec))::real AS sim,
      0.0::real AS g_aff,
      'cold_start_cohort'::text AS src
    FROM public.item_embeddings ie
    WHERE v_effective_vec IS NOT NULL
      AND ie.upload_quality_flag IS NULL
      AND ie.cold_start_stage IN (0, 1)
      AND (p_item_types IS NULL OR ie.item_type = ANY(p_item_types))
      AND (1.0 - (ie.embedding <=> v_effective_vec)) >= 0.78
    ORDER BY (ie.embedding <=> v_effective_vec) ASC
    LIMIT 12
  ),
  merged AS (
    SELECT DISTINCT ON (u.item_id, u.item_type)
      u.item_id,
      u.item_type,
      u.sim,
      u.g_aff,
      u.src
    FROM (
      SELECT * FROM cold_start_candidates
      UNION ALL
      SELECT * FROM graph_candidates
      UNION ALL
      SELECT * FROM ann_candidates
    ) u
    ORDER BY u.item_id, u.item_type, u.sim DESC
  ),
  fatigue AS (
    SELECT
      il.item_id,
      il.item_type,
      COUNT(*)::integer AS ignored_cnt
    FROM public.impression_logs il
    WHERE il.user_id = p_user_id
      AND il.surface = 'home_shelf'
      AND il.clicked = false
      AND il.created_at >= now() - INTERVAL '7 days'
    GROUP BY il.item_id, il.item_type
  )
  SELECT
    m.item_id,
    m.item_type,
    ie.category_slug,
    ie.reciter_id,
    ie.surah_number,
    ie.mood_tags,
    ie.cold_start_stage,
    m.src AS candidate_source,
    m.sim AS cosine_sim,
    m.g_aff AS graph_affinity,
    COALESCE(q.completion_rate, 0.55)::real AS expected_completion_rate,
    COALESCE(q.streams_per_listener, 1.0)::real AS streams_per_listener,
    COALESCE(q.save_rate, 0.05)::real AS save_rate,
    COALESCE(q.playlist_add_rate, 0.02)::real AS playlist_add_rate,
    COALESCE(q.share_rate, 0.01)::real AS share_rate,
    COALESCE(q.early_skip_rate_30s, 0.10)::real AS early_skip_rate_30s,
    COALESCE(f.ignored_cnt, 0)::integer AS ignored_impressions,
    (ie.cold_start_stage IN (0, 1))::boolean AS is_cold_start_candidate
  FROM merged m
  JOIN public.item_embeddings ie
    ON ie.item_id = m.item_id AND ie.item_type = m.item_type
  LEFT JOIN public.item_quality_metrics q
    ON q.item_id = m.item_id AND q.item_type = m.item_type
  LEFT JOIN fatigue f
    ON f.item_id = m.item_id AND f.item_type = m.item_type
  LIMIT v_capped_limit;
END;
$$;

-- ============================================================================
-- 7. STAGE 4: PUBLIC PLAYLIST CENTROID COHESION SCORER
-- ============================================================================
CREATE OR REPLACE FUNCTION public.compute_playlist_cohesion(p_playlist_id UUID)
RETURNS REAL
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cohesion REAL := 0.0;
BEGIN
  WITH tracks_in_pl AS (
    SELECT unnest(track_ids) AS tid
    FROM public.public_playlists
    WHERE id = p_playlist_id
  ),
  vecs AS (
    SELECT ie.item_id, ie.embedding
    FROM tracks_in_pl p
    JOIN public.item_embeddings ie ON ie.item_id = p.tid
  )
  SELECT COALESCE(AVG(1.0 - (a.embedding <=> b.embedding)), 0.0)::real
  INTO v_cohesion
  FROM vecs a
  JOIN vecs b ON a.item_id < b.item_id;

  UPDATE public.public_playlists
  SET centroid_cohesion_score = v_cohesion, updated_at = now()
  WHERE id = p_playlist_id;

  RETURN v_cohesion;
END;
$$;

-- ============================================================================
-- 8. ROW-LEVEL SECURITY & GRANTS
-- ============================================================================
ALTER TABLE public.item_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_taste_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_cooccurrence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.impression_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_playlists ENABLE ROW LEVEL SECURITY;

-- Public read-only access to non-PII catalog embeddings, graph, quality metrics & public playlists
GRANT SELECT ON
  public.item_embeddings,
  public.item_cooccurrence,
  public.item_quality_metrics,
  public.public_playlists
TO anon, authenticated;

DROP POLICY IF EXISTS "Public read item_embeddings" ON public.item_embeddings;
CREATE POLICY "Public read item_embeddings"
  ON public.item_embeddings FOR SELECT TO anon, authenticated
  USING (upload_quality_flag IS NULL);

DROP POLICY IF EXISTS "Public read item_cooccurrence" ON public.item_cooccurrence;
CREATE POLICY "Public read item_cooccurrence"
  ON public.item_cooccurrence FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public read verified public_playlists" ON public.public_playlists;
CREATE POLICY "Public read verified public_playlists"
  ON public.public_playlists FOR SELECT TO anon, authenticated
  USING (is_public = true AND is_verified_sunni = true);

-- Strictly restrict user_events, impression_logs, user_taste_profiles to owner or service_role
DROP POLICY IF EXISTS "Users read own taste profile" ON public.user_taste_profiles;
CREATE POLICY "Users read own taste profile"
  ON public.user_taste_profiles FOR SELECT TO authenticated
  USING (user_id = auth.uid()::text);

DROP POLICY IF EXISTS "Users read own events" ON public.user_events;
CREATE POLICY "Users read own events"
  ON public.user_events FOR SELECT TO authenticated
  USING (user_id = auth.uid()::text);

DROP POLICY IF EXISTS "Users read own impressions" ON public.impression_logs;
CREATE POLICY "Users read own impressions"
  ON public.impression_logs FOR SELECT TO authenticated
  USING (user_id = auth.uid()::text);

-- Allow Worker (service_role) full access; RPC execution for authenticated/service_role
GRANT EXECUTE ON FUNCTION public.match_candidates_hybrid(TEXT, vector, INTEGER, TEXT[], SMALLINT, SMALLINT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_user_vectors(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.seed_user_taste_from_onboarding(TEXT, UUID[], TEXT[], TEXT[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_item_quality_metrics() TO service_role;
GRANT EXECUTE ON FUNCTION public.compute_playlist_cohesion(UUID) TO service_role;

COMMIT;
