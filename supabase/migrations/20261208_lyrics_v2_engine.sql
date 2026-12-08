-- Lawaih Lyrics v2 Engine Migration
-- Adds concurrency locking, R2 v2 schema metadata, 34-language support, and creator_submitted_lyrics.

-- 1. Relax legacy 5-language constraint so all 34 Lawaih languages are supported
ALTER TABLE public.track_lyrics
  DROP CONSTRAINT IF EXISTS track_lyrics_language_check;

-- 2. Ensure NOT NULL legacy text columns have safe defaults for atomic lock rows
ALTER TABLE public.track_lyrics
  ALTER COLUMN title SET DEFAULT ''::text,
  ALTER COLUMN normalized_title SET DEFAULT ''::text;

-- 3. Add v2 orchestration, locking, and metadata columns
ALTER TABLE public.track_lyrics
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ready',
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS r2_original_key text,
  ADD COLUMN IF NOT EXISTS schema_version integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS script text,
  ADD COLUMN IF NOT EXISTS error_message text,
  ADD COLUMN IF NOT EXISTS duration_ms integer,
  ADD COLUMN IF NOT EXISTS line_count integer,
  ADD COLUMN IF NOT EXISTS word_count integer;

DO $$
BEGIN
  ALTER TABLE public.track_lyrics
    ADD CONSTRAINT track_lyrics_status_check
    CHECK (status IN ('pending', 'processing', 'ready', 'failed', 'blocked'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 4. One authoritative lyrics row per track_id (partial unique index ignores any non-track standalone rows)
CREATE UNIQUE INDEX IF NOT EXISTS idx_track_lyrics_track_id_uniq
  ON public.track_lyrics (track_id)
  WHERE track_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_track_lyrics_status_locked_at
  ON public.track_lyrics (status, locked_at)
  WHERE status = 'processing';

-- 5. Atomic lock acquisition RPC for concurrent listeners
CREATE OR REPLACE FUNCTION public.acquire_lyrics_lock(
  p_track_id uuid,
  p_stale_after_seconds integer DEFAULT 90
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.track_lyrics%ROWTYPE;
  v_now timestamptz := now();
  v_track_title text;
  v_norm_title text;
  v_stale_secs integer := GREATEST(15, COALESCE(p_stale_after_seconds, 90));
BEGIN
  IF p_track_id IS NULL THEN
    RETURN jsonb_build_object('acquired', false, 'error', 'invalid_track_id');
  END IF;

  SELECT COALESCE(NULLIF(trim(t.title), ''), 'Untitled Track')
  INTO v_track_title
  FROM public.tracks t
  WHERE t.id = p_track_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('acquired', false, 'error', 'track_not_found');
  END IF;

  v_norm_title := lower(regexp_replace(v_track_title, '\s+', ' ', 'g'));

  INSERT INTO public.track_lyrics (
    track_id,
    title,
    normalized_title,
    status,
    locked_at,
    schema_version,
    source,
    sync_type,
    updated_at
  )
  VALUES (
    p_track_id,
    v_track_title,
    v_norm_title,
    'processing',
    v_now,
    2,
    'processing',
    'word',
    v_now
  )
  ON CONFLICT (track_id) WHERE track_id IS NOT NULL DO UPDATE
    SET status = 'processing',
        locked_at = v_now,
        error_message = NULL,
        schema_version = 2,
        updated_at = v_now
    WHERE public.track_lyrics.status IN ('pending', 'failed')
       OR (
         public.track_lyrics.status = 'processing'
         AND (
           public.track_lyrics.locked_at IS NULL
           OR public.track_lyrics.locked_at <= v_now - make_interval(secs => v_stale_secs)
         )
       )
  RETURNING * INTO v_row;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'acquired', true,
      'status', v_row.status,
      'locked_at', v_row.locked_at,
      'r2_original_key', v_row.r2_original_key,
      'source', v_row.source
    );
  END IF;

  SELECT *
  INTO v_row
  FROM public.track_lyrics
  WHERE track_id = p_track_id;

  RETURN jsonb_build_object(
    'acquired', false,
    'status', COALESCE(v_row.status, 'pending'),
    'locked_at', v_row.locked_at,
    'r2_original_key', v_row.r2_original_key,
    'language', v_row.language,
    'script', v_row.script,
    'source', v_row.source,
    'error_message', v_row.error_message
  );
END;
$$;

-- 6. Lock release & metadata commit RPC
CREATE OR REPLACE FUNCTION public.release_lyrics_lock(
  p_track_id uuid,
  p_status text,
  p_r2_original_key text DEFAULT NULL,
  p_language text DEFAULT NULL,
  p_script text DEFAULT NULL,
  p_source text DEFAULT NULL,
  p_sync_type text DEFAULT 'word',
  p_is_rtl boolean DEFAULT NULL,
  p_plain_text text DEFAULT NULL,
  p_duration_ms integer DEFAULT NULL,
  p_line_count integer DEFAULT NULL,
  p_word_count integer DEFAULT NULL,
  p_error_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.track_lyrics%ROWTYPE;
BEGIN
  IF p_track_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_track_id');
  END IF;

  IF p_status NOT IN ('ready', 'failed', 'blocked', 'pending') THEN
    RAISE EXCEPTION 'Invalid lyrics release status: %', p_status;
  END IF;

  UPDATE public.track_lyrics
  SET status = p_status,
      locked_at = NULL,
      schema_version = 2,
      r2_original_key = COALESCE(p_r2_original_key, r2_original_key),
      language = COALESCE(NULLIF(p_language, ''), language),
      primary_lang = COALESCE(NULLIF(p_language, ''), primary_lang),
      script = COALESCE(NULLIF(p_script, ''), script),
      source = COALESCE(NULLIF(p_source, ''), source),
      sync_type = CASE
        WHEN p_sync_type IN ('word', 'line', 'static') THEN p_sync_type
        ELSE sync_type
      END,
      is_rtl = COALESCE(p_is_rtl, is_rtl),
      has_timestamps = CASE
        WHEN p_status = 'ready' THEN (COALESCE(p_sync_type, sync_type) <> 'static')
        ELSE has_timestamps
      END,
      plain_text = COALESCE(p_plain_text, plain_text),
      duration_ms = COALESCE(p_duration_ms, duration_ms),
      line_count = COALESCE(p_line_count, line_count),
      word_count = COALESCE(p_word_count, word_count),
      error_message = CASE WHEN p_status = 'ready' THEN NULL ELSE p_error_message END,
      updated_at = now()
  WHERE track_id = p_track_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'row_not_found');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'status', v_row.status,
    'r2_original_key', v_row.r2_original_key,
    'language', v_row.language,
    'script', v_row.script
  );
END;
$$;

-- 7. Creator-submitted reference text table for forced alignment & scholarly review
CREATE TABLE IF NOT EXISTS public.creator_submitted_lyrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  language text NOT NULL DEFAULT 'ur',
  script text,
  is_rtl boolean NOT NULL DEFAULT true,
  raw_text text NOT NULL,
  poet_name text,
  review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'approved', 'rejected', 'aligned')),
  r2_original_key text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_creator_submitted_lyrics_track_id
  ON public.creator_submitted_lyrics (track_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_creator_submitted_lyrics_status
  ON public.creator_submitted_lyrics (review_status, created_at DESC);

ALTER TABLE public.creator_submitted_lyrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Creators read own or approved submitted lyrics" ON public.creator_submitted_lyrics;
CREATE POLICY "Creators read own or approved submitted lyrics"
  ON public.creator_submitted_lyrics
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = submitted_by OR review_status IN ('approved', 'aligned'));

DROP POLICY IF EXISTS "Authenticated users read approved submitted lyrics" ON public.creator_submitted_lyrics;
DROP POLICY IF EXISTS "Anon read approved submitted lyrics" ON public.creator_submitted_lyrics;
CREATE POLICY "Anon read approved submitted lyrics"
  ON public.creator_submitted_lyrics
  FOR SELECT
  TO anon
  USING (review_status IN ('approved', 'aligned'));

DROP POLICY IF EXISTS "Creators insert own submitted lyrics" ON public.creator_submitted_lyrics;
CREATE POLICY "Creators insert own submitted lyrics"
  ON public.creator_submitted_lyrics
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = submitted_by);

DROP POLICY IF EXISTS "Creators update own pending submitted lyrics" ON public.creator_submitted_lyrics;
CREATE POLICY "Creators update own pending submitted lyrics"
  ON public.creator_submitted_lyrics
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = submitted_by AND review_status = 'pending')
  WITH CHECK ((SELECT auth.uid()) = submitted_by);

-- 8. Explicit role grants (only Worker service_role executes lock RPCs)
GRANT ALL ON TABLE public.track_lyrics TO service_role;
GRANT ALL ON TABLE public.creator_submitted_lyrics TO service_role;
GRANT SELECT ON TABLE public.track_lyrics TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.creator_submitted_lyrics TO authenticated;
GRANT SELECT ON TABLE public.creator_submitted_lyrics TO anon;

REVOKE ALL ON FUNCTION public.acquire_lyrics_lock(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.acquire_lyrics_lock(uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.release_lyrics_lock(uuid, text, text, text, text, text, text, boolean, text, integer, integer, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_lyrics_lock(uuid, text, text, text, text, text, text, boolean, text, integer, integer, integer, text) TO service_role;
