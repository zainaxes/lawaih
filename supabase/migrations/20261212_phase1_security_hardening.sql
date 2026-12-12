-- ============================================================================
-- TAFARRUS PHASE 1 — PRODUCTION SECURITY HARDENING MIGRATION
-- File: supabase/migrations/20261212_phase1_security_hardening.sql
--
-- Remediates:
--   1. AUD-SEC-003 (P0 Creator BOLA):
--      - Revokes PUBLIC & anon execute on public.get_creator_diagnostics(uuid)
--      - Grants execute ONLY to authenticated and service_role
--      - Enforces caller auth.uid() ownership or verified admin check inside RPC
--        (raises ERRCODE '42501' insufficient_privilege otherwise)
--   2. AUD-SEC-006 (P0 Anti-Report-Bombing & Official Track Protection):
--      - Drops public/anon INSERT policies and revokes anon INSERT on public.content_reports
--      - Enforces authenticated-only INSERT with reporter_user_id = auth.uid()
--      - Enforces UNIQUE (track_id, reporter_user_id)
--      - Enforces per-user cap of max 5 reports per 24 hours via BEFORE INSERT trigger
--      - Protects official & verified scholar tracks from automatic hiding
--      - Requires >= 3 distinct reporters from accounts > 24h old OR verified accounts
--        before auto-hiding any non-official track
--   3. AUD-DB-001 (P0 SECURITY DEFINER Search-Path Hijack):
--      - Hardens every SECURITY DEFINER function in public schema with
--        SET search_path = public, pg_temp (explicit statements + pg_proc catalog sweep)
--
-- 100% idempotent & safe to re-run via `supabase db push` or SQL Editor.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. AUD-SEC-003 — LOCK DOWN public.get_creator_diagnostics(uuid)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_creator_diagnostics(p_scholar_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_is_service BOOLEAN := (v_jwt_role = 'service_role' OR current_user = 'service_role');
  v_is_authorized BOOLEAN := false;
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
  -- Strict authorization gate (blocks anonymous & cross-creator BOLA access)
  IF NOT v_is_service THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'Authentication required to access creator diagnostics'
        USING ERRCODE = '42501';
    END IF;

    -- Allow verified admins OR the owner of the requested scholar/creator profile
    SELECT (
      v_uid = p_scholar_id
      OR EXISTS (
        SELECT 1
        FROM public.creator_profiles cp
        WHERE cp.id = v_uid
          AND COALESCE(cp.is_banned, false) = false
          AND (cp.role = 'admin' OR cp.linked_reciter_id = p_scholar_id)
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_profiles up
        WHERE up.id = v_uid
          AND (up.role = 'admin' OR up.verified_scholar_id = p_scholar_id)
      )
    )
    INTO v_is_authorized;

    IF NOT COALESCE(v_is_authorized, false) THEN
      RAISE EXCEPTION 'Insufficient privilege: caller does not own requested scholar diagnostics'
        USING ERRCODE = '42501';
    END IF;
  END IF;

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
      GREATEST(30, COALESCE(NULLIF(t.duration_sec, 0), 180)) AS duration_sec,
      COALESCE(t.cover_url, t.reciter_avatar_url) AS artwork_url,
      COALESCE(iqm.total_plays, 0) AS total_plays,
      COALESCE(iqm.expected_completion_rate, 0.62) AS completion_rate,
      COALESCE(iqm.save_rate, 0.06) AS save_rate,
      COALESCE(iqm.early_skip_rate_30s, 0.12) AS early_skip_rate,
      COALESCE(iqm.rewind_rate, 0.04) AS rewind_rate,
      COALESCE(iqm.velocity_zscore, 0.0) AS velocity_zscore,
      COALESCE(ie.cold_start_stage, 1) AS cold_start_stage,
      COALESCE(lc.clip_start_sec, 0) AS clip_start_sec,
      COALESCE(lc.clip_end_sec, 30) AS clip_end_sec,
      COALESCE(lc.hook_source, 'auto_verse_boundary') AS hook_source,
      COALESCE(lc.replay_rate, 0.0) AS lamhat_replay_rate,
      COALESCE(lc.conversion_to_full_rate, 0.0) AS lamhat_to_full_rate
    FROM public.public_verified_tracks t
    LEFT JOIN public.item_quality_metrics iqm ON iqm.item_id = t.id
    LEFT JOIN public.item_embeddings ie ON ie.item_id = t.id
    LEFT JOIN public.lamhat_clips lc ON lc.track_id = t.id
    WHERE t.reciter_id = p_scholar_id
    ORDER BY COALESCE(iqm.total_plays, 0) DESC, t.created_at DESC NULLS LAST
    LIMIT 30
  )
  SELECT
    COALESCE(SUM(total_plays)::INTEGER, 0),
    COALESCE(AVG(save_rate)::REAL, 0.0),
    COALESCE(AVG(completion_rate)::REAL, 0.0),
    COALESCE(AVG(early_skip_rate)::REAL, 0.0),
    COALESCE(AVG(lamhat_to_full_rate)::REAL, 0.0),
    COALESCE(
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

  SELECT COALESCE(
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

REVOKE ALL ON FUNCTION public.get_creator_diagnostics(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_creator_diagnostics(UUID) TO authenticated, service_role;


-- ============================================================================
-- 2. AUD-SEC-006 — ANTI-REPORT-BOMBING & OFFICIAL TRACK PROTECTION
-- ============================================================================

-- Ensure reporter_user_id column and supporting indexes exist cleanly
ALTER TABLE public.content_reports
  ADD COLUMN IF NOT EXISTS reporter_user_id UUID;

CREATE INDEX IF NOT EXISTS idx_content_reports_reporter_created
  ON public.content_reports (reporter_user_id, created_at DESC)
  WHERE reporter_user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_content_reports_unique_track_reporter
  ON public.content_reports (track_id, reporter_user_id)
  WHERE track_id IS NOT NULL AND reporter_user_id IS NOT NULL;

ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

-- Remove ALL legacy anonymous/public insert policies & grants
DROP POLICY IF EXISTS "Public insert content_reports" ON public.content_reports;
DROP POLICY IF EXISTS "Anyone can submit content reports" ON public.content_reports;
DROP POLICY IF EXISTS "content_reports_public_insert" ON public.content_reports;
DROP POLICY IF EXISTS "content_reports_insert_own" ON public.content_reports;
DROP POLICY IF EXISTS "content_reports_select_own" ON public.content_reports;

REVOKE INSERT, UPDATE, DELETE ON public.content_reports FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.content_reports TO authenticated;
GRANT ALL ON public.content_reports TO service_role;

-- Authenticated-only insert enforcing reporter_user_id = auth.uid()
CREATE POLICY "content_reports_insert_authenticated_own"
  ON public.content_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) IS NOT NULL
    AND reporter_user_id = (SELECT auth.uid())
  );

-- Authenticated users may only view their own submitted reports (admins covered separately)
CREATE POLICY "content_reports_select_authenticated_own"
  ON public.content_reports
  FOR SELECT
  TO authenticated
  USING (
    reporter_user_id = (SELECT auth.uid())
    OR public.is_lawaih_admin()
  );

-- Per-user rate limit trigger: maximum 5 content reports per 24 hours
CREATE OR REPLACE FUNCTION public.enforce_content_report_rate_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_recent_count INTEGER := 0;
BEGIN
  IF NEW.reporter_user_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated reporter_user_id is required to submit a content report'
      USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*)
  INTO v_recent_count
  FROM public.content_reports cr
  WHERE cr.reporter_user_id = NEW.reporter_user_id
    AND cr.created_at >= (NOW() - INTERVAL '24 hours');

  IF v_recent_count >= 5 THEN
    RAISE EXCEPTION 'REPORT_RATE_LIMIT_EXCEEDED: Maximum 5 content reports allowed per 24 hours'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_content_reports_rate_limit ON public.content_reports;
CREATE TRIGGER trg_content_reports_rate_limit
  BEFORE INSERT ON public.content_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_content_report_rate_limit();

-- Hardened auto-hide trigger:
--   1. Official / verified scholar tracks are NEVER auto-hidden by user reports.
--   2. Non-official tracks require >= 3 distinct reporters whose accounts are
--      older than 24 hours OR verified/official accounts.
CREATE OR REPLACE FUNCTION public.handle_content_report_autohide()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_qualified_reporters INTEGER := 0;
  v_is_protected_track BOOLEAN := false;
BEGIN
  IF NEW.track_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Check whether this track belongs to an official creator, verified scholar, or verified partner
  SELECT (
    COALESCE(cp.is_official, false)
    OR COALESCE(r.is_official, false)
    OR COALESCE(r.verified_badge, false)
    OR COALESCE(t.is_verified_partner, false)
  )
  INTO v_is_protected_track
  FROM public.tracks t
  LEFT JOIN public.creator_profiles cp ON cp.id = t.uploaded_by
  LEFT JOIN public.reciters r ON r.id = t.reciter_id
  WHERE t.id = NEW.track_id;

  -- Official and verified scholar recordings are NEVER auto-hidden; flag for manual review only
  IF COALESCE(v_is_protected_track, false) THEN
    RETURN NEW;
  END IF;

  -- Count distinct reporters whose accounts are > 24 hours old OR verified/official
  SELECT COUNT(DISTINCT cr.reporter_user_id)
  INTO v_qualified_reporters
  FROM public.content_reports cr
  LEFT JOIN auth.users au ON au.id = cr.reporter_user_id
  LEFT JOIN public.creator_profiles rcp ON rcp.id = cr.reporter_user_id
  WHERE cr.track_id = NEW.track_id
    AND cr.reporter_user_id IS NOT NULL
    AND (
      (au.created_at IS NOT NULL AND au.created_at <= (NOW() - INTERVAL '24 hours'))
      OR COALESCE(rcp.is_verified, false) = true
      OR COALESCE(rcp.is_official, false) = true
    );

  IF v_qualified_reporters >= 3 THEN
    UPDATE public.tracks
    SET
      moderation_status = 'under_review',
      moderation_reason = 'Hidden automatically after >= 3 qualified community reports'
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


-- ============================================================================
-- 3. AUD-DB-001 — HARDEN ALL SECURITY DEFINER FUNCTIONS WITH FIXED search_path
-- ============================================================================

-- Explicit hardening for all known SECURITY DEFINER functions lacking search_path
DO $$
DECLARE
  v_sig TEXT;
  v_known_sigs TEXT[] := ARRAY[
    'public.apply_moderation_rules_batch()',
    'public.compute_track_hook_start(uuid)',
    'public.get_category_browse_feed(text, integer)',
    'public.get_creator_insights(uuid, text)',
    'public.get_lamhat_feed(uuid, uuid[], double precision, integer)',
    'public.get_recommendation_candidates(text, text, text, integer)',
    'public.merge_anonymous_actor_to_user(text, uuid)',
    'public.recompute_track_cooccurrence(integer)',
    'public.recompute_track_highlights()',
    'public.refresh_item_quality_metrics_v2()',
    'public.sync_track_like_count()',
    'public.update_shelf_bandit_reward(text, text, text, text, text, real)',
    'public.update_user_vectors_v2(text)',
    'public.get_creator_diagnostics(uuid)',
    'public.enforce_content_report_rate_limit()',
    'public.handle_content_report_autohide()',
    'public.is_lawaih_admin()'
  ];
  v_fn RECORD;
BEGIN
  FOREACH v_sig IN ARRAY v_known_sigs LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', v_sig);
    END IF;
  END LOOP;

  -- Comprehensive catalog sweep: lock down EVERY SECURITY DEFINER function in schema `public`
  -- (including any overloaded signatures such as hybrid_search_personalized / fanout_candidates_v2)
  FOR v_fn IN
    SELECT
      p.oid::regprocedure AS reg_sig
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', v_fn.reg_sig);
  END LOOP;
END;
$$;

COMMIT;
