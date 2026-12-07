-- Lawaih Phases 1, 2, 3 Upgrade Migration
-- Safe & idempotent

-- ============================================================================
-- PHASE 1: Audio + Video Uploads & < 45s Lamhat Auto-Routing
-- ============================================================================
ALTER TABLE IF EXISTS public.tracks
  ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'audio' CHECK (media_type IN ('audio', 'video')),
  ADD COLUMN IF NOT EXISTS video_url TEXT,
  ADD COLUMN IF NOT EXISTS duration_seconds INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_lamhat BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_tracks_is_lamhat ON public.tracks (is_lamhat, created_at DESC);

-- ============================================================================
-- PHASE 2: Lamhat Seen Clips & Feed RPC
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_seen_clips (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  track_id UUID NOT NULL,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, track_id)
);

ALTER TABLE public.user_seen_clips ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own seen clips" ON public.user_seen_clips;
CREATE POLICY "Users manage own seen clips"
  ON public.user_seen_clips
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.get_lamhat_feed(
  p_user_id UUID DEFAULT NULL,
  p_exclude_ids UUID[] DEFAULT '{}',
  p_seed DOUBLE PRECISION DEFAULT 0.5,
  p_limit INT DEFAULT 15
)
RETURNS TABLE (
  id UUID,
  title TEXT,
  artist TEXT,
  cover_url TEXT,
  audio_url TEXT,
  video_url TEXT,
  media_type TEXT,
  duration_seconds INT,
  is_lamhat BOOLEAN,
  creator_id UUID,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_count INT;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM public.tracks t
  WHERE t.is_lamhat = TRUE
    AND (p_exclude_ids IS NULL OR NOT (t.id = ANY(p_exclude_ids)))
    AND (p_user_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.user_seen_clips s
      WHERE s.user_id = p_user_id AND s.track_id = t.id
    ));

  -- Reset cleanly if user has seen all available clips
  IF v_count = 0 AND p_user_id IS NOT NULL THEN
    DELETE FROM public.user_seen_clips WHERE user_id = p_user_id;
  END IF;

  RETURN QUERY
  SELECT
    t.id,
    t.title,
    t.artist,
    t.cover_url,
    t.audio_url,
    t.video_url,
    t.media_type,
    t.duration_seconds,
    t.is_lamhat,
    t.creator_id,
    t.created_at
  FROM public.tracks t
  WHERE t.is_lamhat = TRUE
    AND (p_exclude_ids IS NULL OR NOT (t.id = ANY(p_exclude_ids)))
    AND (p_user_id IS NULL OR v_count = 0 OR NOT EXISTS (
      SELECT 1 FROM public.user_seen_clips s
      WHERE s.user_id = p_user_id AND s.track_id = t.id
    ))
  ORDER BY md5(t.id::text || COALESCE(p_seed::text, '0.5'))
  LIMIT GREATEST(1, LEAST(p_limit, 50));
END;
$$;

-- ============================================================================
-- PHASE 3: Likes & Private Dislikes (track_reactions)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.track_reactions (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  track_id UUID NOT NULL,
  reaction SMALLINT NOT NULL CHECK (reaction IN (1, -1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, track_id)
);

ALTER TABLE public.track_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own reactions" ON public.track_reactions;
CREATE POLICY "Users manage own reactions"
  ON public.track_reactions
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Public read likes only" ON public.track_reactions;
CREATE POLICY "Public read likes only"
  ON public.track_reactions
  FOR SELECT
  USING (reaction = 1 OR auth.uid() = user_id);

-- ============================================================================
-- PHASE 3: Real Play / View & Geo Event Tracking (play_events)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.play_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID NOT NULL,
  creator_id UUID NOT NULL,
  user_id UUID NULL,
  session_id TEXT NOT NULL,
  listen_seconds INT NOT NULL DEFAULT 0,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  country TEXT,
  city TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_play_events_creator_created ON public.play_events (creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_play_events_track_created ON public.play_events (track_id, created_at DESC);

ALTER TABLE public.play_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Creators read own play events" ON public.play_events;
CREATE POLICY "Creators read own play events"
  ON public.play_events
  FOR SELECT
  USING (auth.uid() = creator_id);

-- ============================================================================
-- PHASE 3: Creator Insights Aggregation RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_creator_insights(
  p_creator_id UUID,
  p_range TEXT DEFAULT '28d'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_since TIMESTAMPTZ;
  v_result JSONB;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_creator_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  v_since := CASE p_range
    WHEN '7d' THEN NOW() - INTERVAL '7 days'
    WHEN '28d' THEN NOW() - INTERVAL '28 days'
    WHEN '90d' THEN NOW() - INTERVAL '90 days'
    ELSE '1970-01-01'::TIMESTAMPTZ
  END;

  WITH filtered_events AS (
    SELECT * FROM public.play_events
    WHERE creator_id = p_creator_id AND created_at >= v_since
  ),
  kpis AS (
    SELECT
      COUNT(*)::INT AS total_plays,
      COUNT(DISTINCT COALESCE(user_id::text, session_id))::INT AS unique_listeners,
      ROUND(COALESCE(SUM(listen_seconds), 0) / 3600.0, 2) AS total_listen_hours
    FROM filtered_events
  ),
  reactions AS (
    SELECT
      COUNT(*) FILTER (WHERE r.reaction = 1)::INT AS total_likes,
      COUNT(*) FILTER (WHERE r.reaction = -1)::INT AS private_dislikes
    FROM public.track_reactions r
    JOIN public.tracks t ON t.id = r.track_id
    WHERE t.creator_id = p_creator_id AND r.created_at >= v_since
  ),
  daily AS (
    SELECT
      to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
      COUNT(*)::INT AS plays
    FROM filtered_events
    GROUP BY 1
    ORDER BY 1 ASC
  ),
  geo AS (
    SELECT
      COALESCE(country, 'Unknown') AS country,
      COALESCE(city, 'Unknown') AS city,
      COUNT(*)::INT AS plays
    FROM filtered_events
    GROUP BY 1, 2
    ORDER BY 3 DESC
    LIMIT 12
  )
  SELECT jsonb_build_object(
    'kpis', (SELECT row_to_json(kpis) FROM kpis),
    'reactions', (SELECT row_to_json(reactions) FROM reactions),
    'daily', COALESCE((SELECT jsonb_agg(daily) FROM daily), '[]'::jsonb),
    'geo', COALESCE((SELECT jsonb_agg(geo) FROM geo), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;
