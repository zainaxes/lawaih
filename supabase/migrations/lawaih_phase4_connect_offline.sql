-- ============================================================================
-- LAWAIH PHASE 4 MIGRATION: OFFLINE-FIRST EDGE SYNC & "LAWAIH CONNECT"
-- File: supabase/migrations/lawaih_phase4_connect_offline.sql
-- Idempotent PostgreSQL migration for Supabase
-- ============================================================================

-- 1. Cross-Device Playback State Persistence (`user_playback_state`)
-- Debounce-flushed by `UserConnectDO` every 15s and on pause/disconnect so
-- reopening Lawaih on a brand-new phone, tablet, or desktop resumes at the
-- exact millisecond/ayah.
CREATE TABLE IF NOT EXISTS public.user_playback_state (
  user_id TEXT PRIMARY KEY,
  active_device_id TEXT,
  active_device_name TEXT,
  active_device_type TEXT CHECK (active_device_type IN ('web', 'android', 'ios', 'desktop')),
  track_id UUID REFERENCES public.tracks(id) ON DELETE SET NULL,
  position_ms BIGINT NOT NULL DEFAULT 0 CHECK (position_ms >= 0),
  is_playing BOOLEAN NOT NULL DEFAULT false,
  playback_rate REAL NOT NULL DEFAULT 1.0 CHECK (playback_rate >= 0.5 AND playback_rate <= 2.5),
  queue_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_playback_state_updated_at
  ON public.user_playback_state (updated_at DESC);

-- Enable Row-Level Security (managed via Cloudflare Worker service_role + authenticated owner read)
ALTER TABLE public.user_playback_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_playback_state_owner_read" ON public.user_playback_state;
CREATE POLICY "user_playback_state_owner_read"
  ON public.user_playback_state
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = user_id::text);

DROP POLICY IF EXISTS "user_playback_state_owner_upsert" ON public.user_playback_state;
CREATE POLICY "user_playback_state_owner_upsert"
  ON public.user_playback_state
  FOR ALL
  TO authenticated
  USING (auth.uid()::text = user_id::text)
  WITH CHECK (auth.uid()::text = user_id::text);

-- 2. Idempotent Offline Event Sync (`user_events.event_uuid`)
-- Guarantees offline listening events (plays, skips, completions, -10s rewinds,
-- saves) queued in IndexedDB replay cleanly on reconnect with zero duplication.
ALTER TABLE public.user_events
  ADD COLUMN IF NOT EXISTS event_uuid TEXT;

-- Unique partial index so legacy rows (NULL event_uuid) stay valid while every
-- client-generated event_uuid is strictly deduplicated via ON CONFLICT DO NOTHING.
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_events_event_uuid_unique
  ON public.user_events (event_uuid)
  WHERE event_uuid IS NOT NULL;

-- 3. Parameterized RPC for Idempotent Batch Upsert of Offline Events
CREATE OR REPLACE FUNCTION public.upsert_offline_events_batch(p_events JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted INTEGER := 0;
  v_total INTEGER := 0;
BEGIN
  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RETURN jsonb_build_object('ok', true, 'inserted', 0, 'total', 0);
  END IF;

  v_total := jsonb_array_length(p_events);

  INSERT INTO public.user_events (
    user_id,
    session_id,
    item_id,
    item_type,
    event_type,
    listen_sec,
    duration_sec,
    rewind_timestamp_sec,
    local_hour,
    day_of_week,
    metadata,
    event_uuid,
    created_at
  )
  SELECT
    NULLIF(TRIM(e->>'user_id'), ''),
    NULLIF(TRIM(e->>'session_id'), ''),
    (e->>'item_id')::UUID,
    COALESCE(NULLIF(TRIM(e->>'item_type'), ''), 'lecture'),
    COALESCE(NULLIF(TRIM(e->>'event_type'), ''), 'play'),
    GREATEST(0, COALESCE((e->>'listen_sec')::INT, 0)),
    GREATEST(0, COALESCE((e->>'duration_sec')::INT, 0)),
    CASE WHEN (e->>'rewind_timestamp_sec') IS NOT NULL THEN GREATEST(0, (e->>'rewind_timestamp_sec')::INT) ELSE NULL END,
    LEAST(23, GREATEST(0, COALESCE((e->>'local_hour')::INT, 12))),
    LEAST(6, GREATEST(0, COALESCE((e->>'day_of_week')::INT, 1))),
    COALESCE(e->'metadata', '{}'::jsonb),
    NULLIF(TRIM(e->>'event_uuid'), ''),
    COALESCE((e->>'created_at')::TIMESTAMPTZ, now())
  FROM jsonb_array_elements(p_events) AS e
  WHERE NULLIF(TRIM(e->>'user_id'), '') IS NOT NULL
    AND (e->>'item_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ON CONFLICT (event_uuid) WHERE event_uuid IS NOT NULL DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'inserted', v_inserted,
    'total', v_total,
    'deduplicated', GREATEST(0, v_total - v_inserted)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_offline_events_batch(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_offline_events_batch(JSONB) TO service_role;
