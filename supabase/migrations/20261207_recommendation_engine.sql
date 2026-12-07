-- ============================================================================
-- LAWAIH 4-LAYER HYBRID RECOMMENDATION & DISCOVERY ENGINE (PROMPT 1)
-- File: supabase/migrations/20261207_recommendation_engine.sql
-- Idempotent, production-ready, zero breaking changes to existing tables.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Extensions & Vector / Audio DNA Columns on `tracks`
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE IF EXISTS public.tracks
  ADD COLUMN IF NOT EXISTS embedding vector(384),
  ADD COLUMN IF NOT EXISTS audio_dna jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS highlight_start_sec int DEFAULT 0,
  ADD COLUMN IF NOT EXISTS highlight_end_sec int DEFAULT 40,
  ADD COLUMN IF NOT EXISTS trend_score double precision DEFAULT 0,
  ADD COLUMN IF NOT EXISTS quality_score double precision DEFAULT 0.5,
  ADD COLUMN IF NOT EXISTS language text DEFAULT 'ur',
  ADD COLUMN IF NOT EXISTS tags text[] DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_tracks_embedding_hnsw
  ON public.tracks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_tracks_title_trgm
  ON public.tracks
  USING gin (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_tracks_tags_gin
  ON public.tracks
  USING gin (tags);

CREATE INDEX IF NOT EXISTS idx_tracks_trend_score
  ON public.tracks (trend_score DESC, created_at DESC);

-- ============================================================================
-- 2. Unified Cross-Platform Telemetry (`telemetry_events`)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.telemetry_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id text NOT NULL,
  user_id uuid NULL,
  track_id uuid NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  surface text NOT NULL CHECK (surface IN ('lamhat','home','search','autoplay','full_player','scholar','collection')),
  event_type text NOT NULL CHECK (event_type IN ('impression','play_start','skip_fast','watch_mid','complete','replay','like','dislike','share','download','jump_to_full','seek_to','search_click')),
  position_sec int DEFAULT 0,
  duration_sec int DEFAULT 0,
  completion_ratio real DEFAULT 0,
  replay_count int DEFAULT 0,
  context_bucket text NOT NULL,
  country text,
  city text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_actor_created
  ON public.telemetry_events (actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_telemetry_track_event_created
  ON public.telemetry_events (track_id, event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_telemetry_created
  ON public.telemetry_events (created_at DESC);

ALTER TABLE public.telemetry_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own telemetry" ON public.telemetry_events;
CREATE POLICY "Users read own telemetry"
  ON public.telemetry_events
  FOR SELECT
  USING (auth.uid() = user_id);

-- ============================================================================
-- 3. Unified Taste Profiles & Rolling Seen Memory
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_taste_profiles (
  actor_id text PRIMARY KEY,
  user_id uuid NULL,
  long_term_vector vector(384),
  session_vector vector(384),
  recent_track_ids uuid[] DEFAULT '{}',
  recent_skip_ids uuid[] DEFAULT '{}',
  category_weights jsonb DEFAULT '{}'::jsonb,
  scholar_weights jsonb DEFAULT '{}'::jsonb,
  language_weights jsonb DEFAULT '{}'::jsonb,
  total_interactions int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_taste_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own taste profile" ON public.user_taste_profiles;
CREATE POLICY "Users read own taste profile"
  ON public.user_taste_profiles
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.actor_seen_items (
  actor_id text NOT NULL,
  track_id uuid NOT NULL,
  surface text NOT NULL DEFAULT 'lamhat',
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, track_id, surface)
);

CREATE INDEX IF NOT EXISTS idx_actor_seen_lookup
  ON public.actor_seen_items (actor_id, surface, seen_at DESC);

ALTER TABLE public.actor_seen_items ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.merge_anonymous_actor_to_user(
  p_device_actor_id text,
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user_actor text := 'user:' || p_user_id::text;
  v_dev public.user_taste_profiles%ROWTYPE;
  v_usr public.user_taste_profiles%ROWTYPE;
BEGIN
  IF p_device_actor_id IS NULL OR p_user_id IS NULL OR p_device_actor_id = v_user_actor THEN
    RETURN;
  END IF;

  SELECT * INTO v_dev FROM public.user_taste_profiles WHERE actor_id = p_device_actor_id;
  SELECT * INTO v_usr FROM public.user_taste_profiles WHERE actor_id = v_user_actor;

  IF FOUND AND v_dev.actor_id IS NOT NULL THEN
    INSERT INTO public.user_taste_profiles (
      actor_id, user_id, long_term_vector, session_vector,
      recent_track_ids, recent_skip_ids,
      category_weights, scholar_weights, language_weights,
      total_interactions, updated_at
    )
    VALUES (
      v_user_actor,
      p_user_id,
      COALESCE(v_usr.long_term_vector, v_dev.long_term_vector),
      COALESCE(v_dev.session_vector, v_usr.session_vector),
      COALESCE(v_dev.recent_track_ids, v_usr.recent_track_ids, '{}'),
      COALESCE(v_dev.recent_skip_ids, v_usr.recent_skip_ids, '{}'),
      COALESCE(v_usr.category_weights, '{}'::jsonb) || COALESCE(v_dev.category_weights, '{}'::jsonb),
      COALESCE(v_usr.scholar_weights, '{}'::jsonb) || COALESCE(v_dev.scholar_weights, '{}'::jsonb),
      COALESCE(v_usr.language_weights, '{}'::jsonb) || COALESCE(v_dev.language_weights, '{}'::jsonb),
      COALESCE(v_usr.total_interactions, 0) + COALESCE(v_dev.total_interactions, 0),
      now()
    )
    ON CONFLICT (actor_id) DO UPDATE SET
      user_id = p_user_id,
      long_term_vector = COALESCE(public.user_taste_profiles.long_term_vector, EXCLUDED.long_term_vector),
      session_vector = COALESCE(EXCLUDED.session_vector, public.user_taste_profiles.session_vector),
      recent_track_ids = (
        SELECT ARRAY(
          SELECT DISTINCT unnest(
            COALESCE(EXCLUDED.recent_track_ids, '{}') || COALESCE(public.user_taste_profiles.recent_track_ids, '{}')
          ) LIMIT 10
        )
      ),
      recent_skip_ids = (
        SELECT ARRAY(
          SELECT DISTINCT unnest(
            COALESCE(EXCLUDED.recent_skip_ids, '{}') || COALESCE(public.user_taste_profiles.recent_skip_ids, '{}')
          ) LIMIT 10
        )
      ),
      category_weights = COALESCE(public.user_taste_profiles.category_weights, '{}'::jsonb) || COALESCE(EXCLUDED.category_weights, '{}'::jsonb),
      scholar_weights = COALESCE(public.user_taste_profiles.scholar_weights, '{}'::jsonb) || COALESCE(EXCLUDED.scholar_weights, '{}'::jsonb),
      language_weights = COALESCE(public.user_taste_profiles.language_weights, '{}'::jsonb) || COALESCE(EXCLUDED.language_weights, '{}'::jsonb),
      total_interactions = public.user_taste_profiles.total_interactions + COALESCE(v_dev.total_interactions, 0),
      updated_at = now();
  END IF;

  INSERT INTO public.actor_seen_items (actor_id, track_id, surface, seen_at)
  SELECT v_user_actor, track_id, surface, seen_at
  FROM public.actor_seen_items
  WHERE actor_id = p_device_actor_id
  ON CONFLICT (actor_id, track_id, surface)
  DO UPDATE SET seen_at = GREATEST(public.actor_seen_items.seen_at, EXCLUDED.seen_at);

  UPDATE public.telemetry_events
  SET actor_id = v_user_actor, user_id = p_user_id
  WHERE actor_id = p_device_actor_id AND user_id IS NULL;
END;
$$;

-- ============================================================================
-- 4. Layer 1 — Collaborative Filtering Co-Occurrence Matrix (`track_cooccurrence`)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.track_cooccurrence (
  track_a uuid NOT NULL,
  track_b uuid NOT NULL,
  co_score double precision NOT NULL,
  co_count int NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (track_a, track_b)
);

CREATE INDEX IF NOT EXISTS idx_track_cooccurrence_score
  ON public.track_cooccurrence (track_a, co_score DESC);

ALTER TABLE public.track_cooccurrence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read track cooccurrence" ON public.track_cooccurrence;
CREATE POLICY "Public read track cooccurrence"
  ON public.track_cooccurrence
  FOR SELECT
  USING (true);

CREATE OR REPLACE FUNCTION public.recompute_track_cooccurrence(
  p_lookback_days int DEFAULT 45
)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_upserted int := 0;
BEGIN
  WITH positive_events AS (
    SELECT
      actor_id,
      track_id,
      date_trunc('day', created_at) AS session_day,
      MAX(exp(-EXTRACT(EPOCH FROM (now() - created_at)) / (86400.0 * 21.0))) AS decay_weight
    FROM public.telemetry_events
    WHERE created_at >= now() - (p_lookback_days || ' days')::interval
      AND event_type IN ('complete', 'replay', 'like', 'share', 'download', 'jump_to_full')
    GROUP BY actor_id, track_id, date_trunc('day', created_at)
  ),
  item_counts AS (
    SELECT track_id, SUM(decay_weight) AS weighted_cnt
    FROM positive_events
    GROUP BY track_id
  ),
  pairs AS (
    SELECT
      a.track_id AS track_a,
      b.track_id AS track_b,
      COUNT(*)::int AS co_count,
      SUM(LEAST(a.decay_weight, b.decay_weight)) AS weighted_pair_count
    FROM positive_events a
    JOIN positive_events b
      ON a.actor_id = b.actor_id
     AND a.session_day = b.session_day
     AND a.track_id <> b.track_id
    GROUP BY a.track_id, b.track_id
  ),
  scored AS (
    SELECT
      p.track_a,
      p.track_b,
      p.co_count,
      (p.weighted_pair_count / GREATEST(sqrt(ia.weighted_cnt * ib.weighted_cnt), 1e-6)) AS co_score,
      ROW_NUMBER() OVER (PARTITION BY p.track_a ORDER BY (p.weighted_pair_count / GREATEST(sqrt(ia.weighted_cnt * ib.weighted_cnt), 1e-6)) DESC) AS rn
    FROM pairs p
    JOIN item_counts ia ON ia.track_id = p.track_a
    JOIN item_counts ib ON ib.track_id = p.track_b
  )
  INSERT INTO public.track_cooccurrence (track_a, track_b, co_score, co_count, updated_at)
  SELECT track_a, track_b, co_score, co_count, now()
  FROM scored
  WHERE rn <= 30
  ON CONFLICT (track_a, track_b) DO UPDATE SET
    co_score = EXCLUDED.co_score,
    co_count = EXCLUDED.co_count,
    updated_at = now();

  GET DIAGNOSTICS v_upserted = ROW_COUNT;
  RETURN v_upserted;
END;
$$;

-- ============================================================================
-- 5. Peak-Moment Engagement Heatmaps & Virtual Lamhat (`track_moment_heatmap`)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.track_moment_heatmap (
  track_id uuid NOT NULL,
  bucket_idx int NOT NULL,
  replay_hits int DEFAULT 0,
  like_hits int DEFAULT 0,
  seek_hits int DEFAULT 0,
  share_hits int DEFAULT 0,
  heat_score double precision DEFAULT 0,
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (track_id, bucket_idx)
);

ALTER TABLE public.track_moment_heatmap ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read track moment heatmap" ON public.track_moment_heatmap;
CREATE POLICY "Public read track moment heatmap"
  ON public.track_moment_heatmap
  FOR SELECT
  USING (true);

CREATE OR REPLACE FUNCTION public.recompute_track_highlights()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_updated int := 0;
BEGIN
  WITH window_scores AS (
    SELECT
      h.track_id,
      h.bucket_idx AS start_bucket,
      SUM(h2.heat_score) AS window_heat
    FROM public.track_moment_heatmap h
    JOIN public.track_moment_heatmap h2
      ON h2.track_id = h.track_id
     AND h2.bucket_idx BETWEEN h.bucket_idx AND h.bucket_idx + 6
    GROUP BY h.track_id, h.bucket_idx
  ),
  best_window AS (
    SELECT DISTINCT ON (track_id)
      track_id,
      start_bucket * 5 AS best_start_sec
    FROM window_scores
    ORDER BY track_id, window_heat DESC, start_bucket ASC
  )
  UPDATE public.tracks t
  SET
    highlight_start_sec = GREATEST(
      0,
      COALESCE(
        (SELECT bw.best_start_sec FROM best_window bw WHERE bw.track_id = t.id),
        NULLIF((t.audio_dna->>'peak_start_sec')::int, 0),
        ROUND(COALESCE(t.duration_seconds, t.duration_sec, 0) * 0.2)::int
      )
    ),
    highlight_end_sec = LEAST(
      GREATEST(COALESCE(t.duration_seconds, t.duration_sec, 40), 40),
      GREATEST(
        0,
        COALESCE(
          (SELECT bw.best_start_sec FROM best_window bw WHERE bw.track_id = t.id),
          NULLIF((t.audio_dna->>'peak_start_sec')::int, 0),
          ROUND(COALESCE(t.duration_seconds, t.duration_sec, 0) * 0.2)::int
        )
      ) + 35
    )
  WHERE COALESCE(t.duration_seconds, t.duration_sec, 0) >= 45;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 6. Layer 4 — Contextual Multi-Armed Bandit Table (`track_bandit_stats`)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.track_bandit_stats (
  track_id uuid NOT NULL,
  context_bucket text NOT NULL,
  alpha double precision NOT NULL DEFAULT 2.0,
  beta double precision NOT NULL DEFAULT 2.0,
  impressions bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (track_id, context_bucket)
);

ALTER TABLE public.track_bandit_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read bandit stats" ON public.track_bandit_stats;
CREATE POLICY "Public read bandit stats"
  ON public.track_bandit_stats
  FOR SELECT
  USING (true);

-- ============================================================================
-- 7. Search Velocity & External Trend Radar Tables
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.search_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id text NOT NULL,
  query_raw text NOT NULL,
  query_normalized text NOT NULL,
  results_count int NOT NULL DEFAULT 0,
  clicked_track_id uuid NULL,
  country text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_search_events_query_created
  ON public.search_events (query_normalized, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_search_events_created
  ON public.search_events (created_at DESC);

ALTER TABLE public.search_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.trending_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term text NOT NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('internal_search','external_web','hijri_calendar','hybrid')),
  velocity_score double precision NOT NULL DEFAULT 0,
  matched_track_ids uuid[] DEFAULT '{}',
  region text DEFAULT 'GLOBAL',
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.trending_topics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read trending topics" ON public.trending_topics;
CREATE POLICY "Public read trending topics"
  ON public.trending_topics
  FOR SELECT
  USING (true);

-- ============================================================================
-- 8. High-Speed Candidate Retrieval RPC (`get_recommendation_candidates`)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_recommendation_candidates(
  p_actor_id text,
  p_surface text,
  p_context_bucket text,
  p_limit int DEFAULT 160
)
RETURNS TABLE (
  track_id uuid,
  title text,
  cover_url text,
  audio_url text,
  video_url text,
  media_type text,
  category text,
  scholar_id uuid,
  duration_seconds int,
  is_lamhat boolean,
  highlight_start_sec int,
  highlight_end_sec int,
  trend_score double precision,
  quality_score double precision,
  bandit_alpha double precision,
  bandit_beta double precision,
  collab_score double precision,
  long_term_sim double precision,
  session_sim double precision,
  is_virtual_highlight boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_session_vec vector(384);
  v_long_vec vector(384);
  v_recent_ids uuid[] := '{}';
  v_skip_ids uuid[] := '{}';
  v_seen_interval interval := interval '14 days';
  v_unseen_count int := 0;
BEGIN
  SELECT session_vector, long_term_vector, COALESCE(recent_track_ids, '{}'), COALESCE(recent_skip_ids, '{}')
    INTO v_session_vec, v_long_vec, v_recent_ids, v_skip_ids
  FROM public.user_taste_profiles
  WHERE actor_id = p_actor_id;

  -- Check available unseen pool under 14-day exclusion; relax to 24h if < 20 remain
  SELECT COUNT(*) INTO v_unseen_count
  FROM public.tracks t
  WHERE NOT EXISTS (
    SELECT 1 FROM public.actor_seen_items s
    WHERE s.actor_id = p_actor_id
      AND s.surface = p_surface
      AND s.track_id = t.id
      AND s.seen_at >= now() - interval '14 days'
  )
  LIMIT 25;

  IF v_unseen_count < 20 THEN
    v_seen_interval := interval '24 hours';
  END IF;

  RETURN QUERY
  WITH excluded AS (
    SELECT track_id FROM public.actor_seen_items
    WHERE actor_id = p_actor_id
      AND surface = p_surface
      AND seen_at >= now() - v_seen_interval
    UNION
    SELECT unnest(v_skip_ids) AS track_id
  ),
  leg_session AS (
    SELECT t.id AS track_id, 0::double precision AS collab_s
    FROM public.tracks t
    WHERE v_session_vec IS NOT NULL AND t.embedding IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM excluded e WHERE e.track_id = t.id)
    ORDER BY t.embedding <=> v_session_vec
    LIMIT 50
  ),
  leg_long AS (
    SELECT t.id AS track_id, 0::double precision AS collab_s
    FROM public.tracks t
    WHERE v_long_vec IS NOT NULL AND t.embedding IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM excluded e WHERE e.track_id = t.id)
    ORDER BY t.embedding <=> v_long_vec
    LIMIT 40
  ),
  leg_collab AS (
    SELECT c.track_b AS track_id, MAX(c.co_score) AS collab_s
    FROM public.track_cooccurrence c
    WHERE cardinality(v_recent_ids) > 0
      AND c.track_a = ANY(v_recent_ids)
      AND NOT EXISTS (SELECT 1 FROM excluded e WHERE e.track_id = c.track_b)
    GROUP BY c.track_b
    ORDER BY MAX(c.co_score) DESC
    LIMIT 30
  ),
  leg_trend AS (
    SELECT t.id AS track_id, 0::double precision AS collab_s
    FROM public.tracks t
    WHERE NOT EXISTS (SELECT 1 FROM excluded e WHERE e.track_id = t.id)
    ORDER BY COALESCE(t.trend_score, 0) DESC, t.created_at DESC
    LIMIT 25
  ),
  leg_fresh AS (
    SELECT t.id AS track_id, 0::double precision AS collab_s
    FROM public.tracks t
    WHERE NOT EXISTS (SELECT 1 FROM excluded e WHERE e.track_id = t.id)
      AND (
        p_surface <> 'lamhat'
        OR COALESCE(t.is_lamhat, false) = true
        OR COALESCE(t.duration_seconds, t.duration_sec, 0) >= 45
      )
    ORDER BY COALESCE(t.is_lamhat, false) DESC, t.created_at DESC
    LIMIT 25
  ),
  merged AS (
    SELECT track_id, MAX(collab_s) AS collab_score
    FROM (
      SELECT * FROM leg_session
      UNION ALL SELECT * FROM leg_long
      UNION ALL SELECT * FROM leg_collab
      UNION ALL SELECT * FROM leg_trend
      UNION ALL SELECT * FROM leg_fresh
    ) u
    GROUP BY track_id
  )
  SELECT
    t.id AS track_id,
    t.title,
    t.cover_url,
    COALESCE(t.audio_320k_url, t.audio_64k_url) AS audio_url,
    t.video_url,
    COALESCE(t.media_type, 'audio') AS media_type,
    COALESCE(t.album_or_collection, 'General') AS category,
    COALESCE(t.reciter_id, t.uploaded_by) AS scholar_id,
    COALESCE(t.duration_seconds, t.duration_sec, 0) AS duration_seconds,
    COALESCE(t.is_lamhat, false) AS is_lamhat,
    COALESCE(t.highlight_start_sec, 0) AS highlight_start_sec,
    COALESCE(t.highlight_end_sec, 40) AS highlight_end_sec,
    COALESCE(t.trend_score, 0) AS trend_score,
    COALESCE(t.quality_score, 0.5) AS quality_score,
    COALESCE(bs_ctx.alpha, bs_glb.alpha, 2.0) AS bandit_alpha,
    COALESCE(bs_ctx.beta, bs_glb.beta, 2.0) AS bandit_beta,
    COALESCE(m.collab_score, 0) AS collab_score,
    CASE
      WHEN v_long_vec IS NOT NULL AND t.embedding IS NOT NULL
      THEN (1.0 - (t.embedding <=> v_long_vec))
      ELSE 0.0
    END AS long_term_sim,
    CASE
      WHEN v_session_vec IS NOT NULL AND t.embedding IS NOT NULL
      THEN (1.0 - (t.embedding <=> v_session_vec))
      ELSE 0.0
    END AS session_sim,
    (p_surface = 'lamhat' AND COALESCE(t.is_lamhat, false) = false) AS is_virtual_highlight
  FROM merged m
  JOIN public.tracks t ON t.id = m.track_id
  LEFT JOIN public.track_bandit_stats bs_ctx
    ON bs_ctx.track_id = t.id AND bs_ctx.context_bucket = p_context_bucket
  LEFT JOIN public.track_bandit_stats bs_glb
    ON bs_glb.track_id = t.id AND bs_glb.context_bucket = 'global'
  LIMIT GREATEST(1, LEAST(p_limit, 200));
END;
$$;

COMMIT;
