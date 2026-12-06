-- ============================================================================
-- LAWAIH PHASE 2 — "LAMHAT" VERTICAL CLIPS FLYWHEEL & ZERO-FRICTION IMPORTER
-- Migration: supabase/migrations/lawaih_phase2_lamhat_import.sql
--
-- Builds cleanly on Phase 1 (`lawaih_rec_engine_v2.sql`) & `p10_clean_slate_audio_rebuild.sql`:
--   - Exact column compatibility with `public.public_verified_tracks`
--     (`duration_sec`, `audio_320k_url`, `audio_64k_url`, `cover_url`, `reciter_name`, etc.)
--   - Zero duplicate audio storage: `lamhat_clips` stores [clip_start_sec, clip_end_sec]
--     metadata windows pointing directly to verified tracks in `public_verified_tracks`.
--   - Adds `lamhat_clips` table + automatic clip-window derivation RPC/backfill.
--   - Adds `import_jobs` table for Spotify / YouTube / YTM migration analytics.
--   - Adds `get_lamhat_feed(p_user_id, p_limit_n, p_mood, p_seed_track_id)` RPC
--     blending session_vector + long_term_vector - Rocchio repulsion + 10-15% cold-start
--     exploration + 24h anti-repeat cooldown.
--   - Adds `match_imported_items(p_items jsonb)` RPC running Arabic/Urdu transliteration
--     normalization + `pg_trgm` fuzzy match + `pgvector` semantic fallback in batch.
--   - Idempotent & safe to re-run in Supabase SQL Editor.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Extend user_events event_type check to include Lamhat clip funnel signals
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'user_events'
  ) THEN
    ALTER TABLE public.user_events DROP CONSTRAINT IF EXISTS user_events_event_type_check;
    ALTER TABLE public.user_events ADD CONSTRAINT user_events_event_type_check
      CHECK (event_type IN (
        'play_start', 'heartbeat_30s', 'complete', 'skip_early', 'save',
        'playlist_add', 'share', 'clip_replay', 'mood_tap',
        'not_interested', 'rewind_10s', 'mushaf_dwell',
        'volume_up', 'volume_down', 'background_survival', 'search_click',
        'clip_skip_fast', 'clip_complete', 'clip_convert_full'
      ));
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 2. Extend user_taste_profiles with pinned_quick_pick_ids (instant clip_replay flywheel)
ALTER TABLE public.user_taste_profiles
  ADD COLUMN IF NOT EXISTS pinned_quick_pick_ids UUID[] NOT NULL DEFAULT '{}';

-- 3. Lamhat Clips Table (Zero-Duplicate-Storage Metadata Windows)
CREATE TABLE IF NOT EXISTS public.lamhat_clips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID NOT NULL UNIQUE,
  clip_start_sec INTEGER NOT NULL DEFAULT 0 CHECK (clip_start_sec >= 0),
  clip_end_sec INTEGER NOT NULL DEFAULT 30 CHECK (clip_end_sec > clip_start_sec AND (clip_end_sec - clip_start_sec) BETWEEN 15 AND 45),
  hook_source TEXT NOT NULL DEFAULT 'auto_verse_boundary'
    CHECK (hook_source IN ('rewind_heatmap', 'hook_start_sec', 'verse_boundary', 'whisper_boundary', 'auto_verse_boundary', 'editorial')),
  caption_preview TEXT,
  mood_tags TEXT[] NOT NULL DEFAULT '{}',
  impressions_count INTEGER NOT NULL DEFAULT 0,
  replay_count INTEGER NOT NULL DEFAULT 0,
  fast_skip_count INTEGER NOT NULL DEFAULT 0,
  complete_count INTEGER NOT NULL DEFAULT 0,
  convert_full_count INTEGER NOT NULL DEFAULT 0,
  replay_rate REAL NOT NULL DEFAULT 0.0 CHECK (replay_rate >= 0.0 AND replay_rate <= 1.0),
  fast_skip_rate REAL NOT NULL DEFAULT 0.0 CHECK (fast_skip_rate >= 0.0 AND fast_skip_rate <= 1.0),
  conversion_to_full_rate REAL NOT NULL DEFAULT 0.0 CHECK (conversion_to_full_rate >= 0.0 AND conversion_to_full_rate <= 1.0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lamhat_clips_active_quality
  ON public.lamhat_clips (is_active, replay_rate DESC, conversion_to_full_rate DESC, fast_skip_rate ASC);

CREATE INDEX IF NOT EXISTS idx_lamhat_clips_track
  ON public.lamhat_clips (track_id);

-- 4. Import Jobs Table (Spotify / YouTube / YTM Zero-Friction Migration Tracking)
CREATE TABLE IF NOT EXISTS public.import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  source_platform TEXT NOT NULL DEFAULT 'text'
    CHECK (source_platform IN ('spotify', 'youtube', 'youtube_music', 'picker', 'text')),
  source_label TEXT,
  raw_count INTEGER NOT NULL DEFAULT 0 CHECK (raw_count >= 0),
  exact_matches INTEGER NOT NULL DEFAULT 0 CHECK (exact_matches >= 0),
  semantic_matches INTEGER NOT NULL DEFAULT 0 CHECK (semantic_matches >= 0),
  created_playlist_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_user_recent
  ON public.import_jobs (user_id, created_at DESC);

-- 5. Transliteration Normalization Helper (Arabic / Urdu spelling variants for pg_trgm)
CREATE OR REPLACE FUNCTION public.normalize_islamic_query(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT trim(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(
                regexp_replace(
                  regexp_replace(
                    lower(coalesce(p_raw, '')),
                    '[''`’"''\-_.,!?()\[\]:;/\\|]+', ' ', 'g'
                  ),
                  '\b(surah|surat|sura|al|ar|as|ash|at|az|ad|an|el|sheikh|shaikh|shaykh|qari|maulana|molana|mufti|allama|hazrat|peer|pir|syed|sayyid|hafiz|dr|ustadh|imam|official|hd|full|audio|video|tilawat|recitation|emotional|beautiful|heart\s*touching)\b',
                  ' ', 'g'
                ),
                '\bminshavi\b', 'minshawi', 'g'
              ),
              '\bsudays\b', 'sudais', 'g'
            ),
            '\brehman\b', 'rahman', 'g'
          ),
          '\byaseen\b', 'yasin', 'g'
        ),
        '\b(bayan|bayans|taqreer|waaz|speech|lecture|lectures)\b', 'bayan', 'g'
      ),
      '\s+', ' ', 'g'
    )
  );
$$;

-- 6. Auto-Generate / Sync Lamhat Clip Windows from track_rewind_heatmaps -> hook_start_sec -> clean boundary
CREATE OR REPLACE FUNCTION public.sync_lamhat_clips_from_catalog(p_limit INTEGER DEFAULT 500)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  WITH candidate_tracks AS (
    SELECT
      t.id AS track_id,
      t.title,
      t.category_slug,
      GREATEST(30, coalesce(NULLIF(t.duration_sec, 0), 180)) AS dur_sec,
      ie.hook_start_sec,
      ie.mood_tags,
      ie.transcript_excerpt,
      (
        SELECT tr.bucket_5s * 5
        FROM public.track_rewind_heatmaps tr
        WHERE tr.item_id = t.id
          AND tr.rewind_count >= 2
        ORDER BY tr.rewind_count DESC, tr.bucket_5s ASC
        LIMIT 1
      ) AS heatmap_peak_sec
    FROM public.public_verified_tracks t
    LEFT JOIN public.item_embeddings ie
      ON ie.item_id = t.id
    WHERE coalesce(t.is_live_stream, false) = false
      AND coalesce(t.audio_320k_url, t.audio_64k_url) IS NOT NULL
      AND length(trim(coalesce(t.audio_320k_url, t.audio_64k_url))) > 8
    ORDER BY t.created_at DESC NULLS LAST
    LIMIT GREATEST(1, LEAST(coalesce(p_limit, 500), 5000))
  ),
  computed_windows AS (
    SELECT
      ct.track_id,
      CASE
        WHEN ct.heatmap_peak_sec IS NOT NULL AND ct.heatmap_peak_sec + 25 <= ct.dur_sec
          THEN GREATEST(0, ct.heatmap_peak_sec - 3)
        WHEN coalesce(ct.hook_start_sec, 0) > 0 AND ct.hook_start_sec + 25 <= ct.dur_sec
          THEN ct.hook_start_sec
        WHEN ct.category_slug = 'quran'
          THEN LEAST(GREATEST(0, ct.dur_sec - 30), 6)
        WHEN ct.dur_sec >= 120
          THEN LEAST(GREATEST(0, ct.dur_sec - 35), 24)
        ELSE 0
      END AS start_sec,
      CASE
        WHEN ct.heatmap_peak_sec IS NOT NULL THEN 'rewind_heatmap'
        WHEN coalesce(ct.hook_start_sec, 0) > 0 THEN 'hook_start_sec'
        WHEN ct.category_slug = 'quran' THEN 'verse_boundary'
        ELSE 'auto_verse_boundary'
      END AS hook_src,
      ct.dur_sec,
      coalesce(ie_tags.tags, ARRAY[coalesce(ct.category_slug, 'quran')]) AS tags,
      left(coalesce(nullif(trim(ct.transcript_excerpt), ''), ct.title), 180) AS preview_text
    FROM candidate_tracks ct
    LEFT JOIN LATERAL (
      SELECT CASE WHEN array_length(ct.mood_tags, 1) > 0 THEN ct.mood_tags ELSE NULL END AS tags
    ) ie_tags ON true
  ),
  clamped AS (
    SELECT
      cw.track_id,
      cw.start_sec,
      LEAST(
        GREATEST(cw.start_sec + 15, LEAST(cw.dur_sec, cw.start_sec + 30)),
        cw.start_sec + 45
      ) AS end_sec,
      cw.hook_src,
      cw.tags,
      cw.preview_text
    FROM computed_windows cw
    WHERE cw.dur_sec >= cw.start_sec + 15
  )
  INSERT INTO public.lamhat_clips (
    track_id,
    clip_start_sec,
    clip_end_sec,
    hook_source,
    caption_preview,
    mood_tags,
    is_active,
    updated_at
  )
  SELECT
    c.track_id,
    c.start_sec,
    c.end_sec,
    c.hook_src,
    c.preview_text,
    c.tags,
    true,
    now()
  FROM clamped c
  ON CONFLICT (track_id) DO UPDATE SET
    clip_start_sec = CASE
      WHEN public.lamhat_clips.hook_source = 'editorial' THEN public.lamhat_clips.clip_start_sec
      ELSE EXCLUDED.clip_start_sec
    END,
    clip_end_sec = CASE
      WHEN public.lamhat_clips.hook_source = 'editorial' THEN public.lamhat_clips.clip_end_sec
      ELSE EXCLUDED.clip_end_sec
    END,
    hook_source = CASE
      WHEN public.lamhat_clips.hook_source = 'editorial' THEN public.lamhat_clips.hook_source
      ELSE EXCLUDED.hook_source
    END,
    mood_tags = CASE
      WHEN array_length(EXCLUDED.mood_tags, 1) > 0 THEN EXCLUDED.mood_tags
      ELSE public.lamhat_clips.mood_tags
    END,
    updated_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 7. RPC: get_lamhat_feed(p_user_id, p_limit_n, p_mood, p_seed_track_id)
CREATE OR REPLACE FUNCTION public.get_lamhat_feed(
  p_user_id TEXT,
  p_limit_n INTEGER DEFAULT 15,
  p_mood TEXT DEFAULT NULL,
  p_seed_track_id UUID DEFAULT NULL
)
RETURNS TABLE (
  clip_id UUID,
  track_id UUID,
  title TEXT,
  reciter_id UUID,
  category_id UUID,
  reciter_name TEXT,
  reciter_slug TEXT,
  reciter_avatar_url TEXT,
  category_slug TEXT,
  language TEXT,
  surah_number INTEGER,
  quran_com_reciter_id INTEGER,
  duration_sec INTEGER,
  audio_url TEXT,
  artwork_url TEXT,
  clip_start_sec INTEGER,
  clip_end_sec INTEGER,
  hook_source TEXT,
  caption_preview TEXT,
  mood_tags TEXT[],
  lufs REAL,
  replay_rate REAL,
  fast_skip_rate REAL,
  conversion_to_full_rate REAL,
  cosine_sim REAL,
  cold_start_stage SMALLINT,
  is_exploration BOOLEAN,
  logging_propensity REAL,
  rank_score REAL
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INTEGER := GREATEST(1, LEAST(coalesce(p_limit_n, 15), 30));
  v_exp_quota INTEGER := GREATEST(2, CEIL(v_limit * 0.14)::INTEGER);
  v_sess_vec vector(1024);
  v_long_vec vector(1024);
  v_neg_vec vector(1024);
  v_query_vec vector(1024);
  v_blocked_items UUID[] := '{}';
  v_blocked_reciters UUID[] := '{}';
  v_mood_clean TEXT := NULLIF(lower(trim(coalesce(p_mood, ''))), '');
BEGIN
  SELECT
    utp.session_vector,
    utp.long_term_vector,
    utp.session_neg_vector,
    coalesce(utp.blocked_item_ids, '{}'),
    coalesce(utp.blocked_reciter_ids, '{}')
  INTO v_sess_vec, v_long_vec, v_neg_vec, v_blocked_items, v_blocked_reciters
  FROM public.user_taste_profiles utp
  WHERE utp.user_id = p_user_id;

  v_query_vec := coalesce(v_sess_vec, v_long_vec);

  RETURN QUERY
  WITH recent_seen AS (
    SELECT DISTINCT ue.item_id
    FROM public.user_events ue
    WHERE ue.user_id = p_user_id
      AND ue.created_at >= now() - INTERVAL '24 hours'
      AND ue.event_type IN ('clip_skip_fast', 'clip_complete', 'clip_convert_full', 'not_interested')
    UNION
    SELECT DISTINCT il.item_id
    FROM public.impression_logs il
    WHERE il.user_id = p_user_id
      AND il.surface = 'reflection_clips'
      AND il.created_at >= now() - INTERVAL '12 hours'
  ),
  base_pool AS (
    SELECT
      lc.id AS clip_id,
      t.id AS track_id,
      t.title,
      t.reciter_id,
      t.category_id,
      coalesce(t.reciter_name, 'Verified Sunni Scholar') AS reciter_name,
      t.reciter_slug,
      t.reciter_avatar_url,
      coalesce(t.category_slug, 'quran') AS category_slug,
      coalesce(ie.language, 'Arabic') AS language,
      t.surah_number,
      t.quran_com_reciter_id,
      GREATEST(30, coalesce(NULLIF(t.duration_sec, 0), 180)) AS duration_sec,
      coalesce(t.audio_320k_url, t.audio_64k_url) AS audio_url,
      coalesce(t.cover_url, t.reciter_avatar_url) AS artwork_url,
      lc.clip_start_sec,
      lc.clip_end_sec,
      lc.hook_source,
      coalesce(lc.caption_preview, t.title) AS caption_preview,
      coalesce(ie.mood_tags, lc.mood_tags, '{}') AS mood_tags,
      coalesce(ie.lufs, -14.0)::REAL AS lufs,
      lc.replay_rate,
      lc.fast_skip_rate,
      lc.conversion_to_full_rate,
      CASE
        WHEN v_query_vec IS NOT NULL AND ie.embedding IS NOT NULL
          THEN GREATEST(0.0, LEAST(1.0, (1.0 - (ie.embedding <=> v_query_vec))))::REAL
        ELSE 0.55::REAL
      END AS raw_sim,
      CASE
        WHEN v_neg_vec IS NOT NULL AND ie.embedding IS NOT NULL
          THEN GREATEST(0.0, LEAST(1.0, (1.0 - (ie.embedding <=> v_neg_vec))))::REAL
        ELSE 0.0::REAL
      END AS neg_sim,
      coalesce(ie.cold_start_stage, 2)::SMALLINT AS cold_start_stage
    FROM public.lamhat_clips lc
    JOIN public.public_verified_tracks t
      ON t.id = lc.track_id
    LEFT JOIN public.item_embeddings ie
      ON ie.item_id = t.id
    WHERE lc.is_active = true
      AND coalesce(t.is_live_stream, false) = false
      AND coalesce(t.audio_320k_url, t.audio_64k_url) IS NOT NULL
      AND NOT (t.id = ANY(v_blocked_items))
      AND (t.reciter_id IS NULL OR NOT (t.reciter_id = ANY(v_blocked_reciters)))
      AND (
        (p_seed_track_id IS NOT NULL AND t.id = p_seed_track_id)
        OR t.id NOT IN (SELECT rs.item_id FROM recent_seen rs)
      )
      AND (
        v_mood_clean IS NULL
        OR v_mood_clean = ANY(coalesce(ie.mood_tags, lc.mood_tags, '{}'))
        OR lower(coalesce(t.category_slug, '')) = v_mood_clean
      )
      AND (lc.impressions_count < 15 OR lc.fast_skip_rate < 0.55)
  ),
  scored AS (
    SELECT
      bp.*,
      (
        CASE WHEN p_seed_track_id IS NOT NULL AND bp.track_id = p_seed_track_id THEN 10.0 ELSE 0.0 END
        + bp.raw_sim * 2.6
        - bp.neg_sim * 1.4
        + bp.replay_rate * 3.5
        + bp.conversion_to_full_rate * 2.5
        - bp.fast_skip_rate * 2.8
        + CASE WHEN bp.hook_source = 'rewind_heatmap' THEN 0.35 ELSE 0.0 END
      )::REAL AS computed_score
    FROM base_pool bp
  ),
  exploit_picks AS (
    SELECT s.*, false AS exp_flag, 0.85::REAL AS prop
    FROM scored s
    WHERE s.cold_start_stage >= 2 OR (p_seed_track_id IS NOT NULL AND s.track_id = p_seed_track_id)
    ORDER BY s.computed_score DESC
    LIMIT GREATEST(1, v_limit - v_exp_quota)
  ),
  explore_picks AS (
    SELECT s.*, true AS exp_flag, 0.14::REAL AS prop
    FROM scored s
    WHERE s.cold_start_stage IN (0, 1)
      AND s.track_id NOT IN (SELECT ep.track_id FROM exploit_picks ep)
      AND s.neg_sim < 0.72
    ORDER BY s.raw_sim DESC, random()
    LIMIT v_exp_quota
  ),
  combined AS (
    SELECT * FROM exploit_picks
    UNION ALL
    SELECT * FROM explore_picks
  )
  SELECT
    c.clip_id,
    c.track_id,
    c.title,
    c.reciter_id,
    c.category_id,
    c.reciter_name,
    c.reciter_slug,
    c.reciter_avatar_url,
    c.category_slug,
    c.language,
    c.surah_number,
    c.quran_com_reciter_id,
    c.duration_sec,
    c.audio_url,
    c.artwork_url,
    c.clip_start_sec,
    c.clip_end_sec,
    c.hook_source,
    c.caption_preview,
    c.mood_tags,
    c.lufs,
    c.replay_rate,
    c.fast_skip_rate,
    c.conversion_to_full_rate,
    c.raw_sim AS cosine_sim,
    c.cold_start_stage,
    c.exp_flag AS is_exploration,
    c.prop AS logging_propensity,
    c.computed_score AS rank_score
  FROM combined c
  ORDER BY
    CASE WHEN p_seed_track_id IS NOT NULL AND c.track_id = p_seed_track_id THEN 0 ELSE 1 END,
    c.computed_score DESC
  LIMIT v_limit;
END;
$$;

-- 8. RPC: record_lamhat_clip_metric (atomic clip rate update + pin on clip_replay)
CREATE OR REPLACE FUNCTION public.record_lamhat_clip_metric(
  p_user_id TEXT,
  p_track_id UUID,
  p_event_type TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.lamhat_clips
  SET
    impressions_count = impressions_count + 1,
    replay_count = replay_count + CASE WHEN p_event_type = 'clip_replay' THEN 1 ELSE 0 END,
    fast_skip_count = fast_skip_count + CASE WHEN p_event_type = 'clip_skip_fast' THEN 1 ELSE 0 END,
    complete_count = complete_count + CASE WHEN p_event_type = 'clip_complete' THEN 1 ELSE 0 END,
    convert_full_count = convert_full_count + CASE WHEN p_event_type = 'clip_convert_full' THEN 1 ELSE 0 END,
    replay_rate = LEAST(1.0, (replay_count + CASE WHEN p_event_type = 'clip_replay' THEN 1 ELSE 0 END)::REAL / GREATEST(1, impressions_count + 1)),
    fast_skip_rate = LEAST(1.0, (fast_skip_count + CASE WHEN p_event_type = 'clip_skip_fast' THEN 1 ELSE 0 END)::REAL / GREATEST(1, impressions_count + 1)),
    conversion_to_full_rate = LEAST(1.0, (convert_full_count + CASE WHEN p_event_type = 'clip_convert_full' THEN 1 ELSE 0 END)::REAL / GREATEST(1, impressions_count + 1)),
    updated_at = now()
  WHERE track_id = p_track_id;

  IF p_event_type = 'clip_replay' AND p_user_id IS NOT NULL AND length(trim(p_user_id)) >= 4 THEN
    INSERT INTO public.user_taste_profiles (user_id, pinned_quick_pick_ids, updated_at)
    VALUES (p_user_id, ARRAY[p_track_id], now())
    ON CONFLICT (user_id) DO UPDATE SET
      pinned_quick_pick_ids = (
        SELECT ARRAY(
          SELECT DISTINCT x
          FROM unnest(ARRAY[p_track_id] || coalesce(public.user_taste_profiles.pinned_quick_pick_ids, '{}')) AS x
          LIMIT 12
        )
      ),
      updated_at = now();
  END IF;
END;
$$;

-- 9. RPC: match_imported_items(p_items jsonb)
CREATE OR REPLACE FUNCTION public.match_imported_items(p_items JSONB)
RETURNS TABLE (
  item_idx INTEGER,
  raw_title TEXT,
  raw_creator TEXT,
  matched_track_id UUID,
  matched_title TEXT,
  matched_reciter_id UUID,
  matched_reciter_name TEXT,
  matched_category_slug TEXT,
  matched_artwork_url TEXT,
  matched_audio_url TEXT,
  matched_duration_sec INTEGER,
  match_tier TEXT,
  confidence REAL,
  match_label TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH parsed_inputs AS (
    SELECT
      coalesce((elem->>'idx')::INTEGER, row_number() OVER () - 1)::INTEGER AS idx,
      trim(coalesce(elem->>'raw_title', '')) AS raw_title,
      trim(coalesce(elem->>'raw_creator', '')) AS raw_creator,
      NULLIF(lower(trim(coalesce(elem->>'inferred_category', ''))), '') AS inferred_category,
      public.normalize_islamic_query(coalesce(elem->>'raw_title', '')) AS norm_title,
      public.normalize_islamic_query(coalesce(elem->>'raw_creator', '')) AS norm_creator,
      CASE
        WHEN elem->>'query_embedding' IS NOT NULL AND left(elem->>'query_embedding', 1) = '['
          THEN (elem->>'query_embedding')::vector(1024)
        ELSE NULL
      END AS q_vec
    FROM jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) WITH ORDINALITY AS t(elem, ord)
    LIMIT 60
  ),
  trgm_matches AS (
    SELECT
      pi.idx,
      pi.raw_title,
      pi.raw_creator,
      best_t.id AS track_id,
      best_t.title AS track_title,
      best_t.reciter_id,
      best_t.reciter_name,
      best_t.category_slug,
      best_t.artwork_url,
      best_t.audio_url,
      best_t.duration_sec,
      best_t.sim_score
    FROM parsed_inputs pi
    LEFT JOIN LATERAL (
      SELECT
        t.id,
        t.title,
        t.reciter_id,
        coalesce(t.reciter_name, 'Verified Sunni Scholar') AS reciter_name,
        coalesce(t.category_slug, 'quran') AS category_slug,
        coalesce(t.cover_url, t.reciter_avatar_url) AS artwork_url,
        coalesce(t.audio_320k_url, t.audio_64k_url) AS audio_url,
        GREATEST(30, coalesce(NULLIF(t.duration_sec, 0), 180)) AS duration_sec,
        (
          GREATEST(
            similarity(public.normalize_islamic_query(t.title), pi.norm_title),
            similarity(lower(t.title), lower(pi.raw_title))
          ) * 0.65
          + CASE
              WHEN length(pi.norm_creator) >= 2 THEN
                GREATEST(
                  similarity(public.normalize_islamic_query(coalesce(t.reciter_name, '')), pi.norm_creator),
                  similarity(lower(coalesce(t.reciter_name, '')), lower(pi.raw_creator))
                ) * 0.35
              ELSE 0.20
            END
          + CASE
              WHEN pi.inferred_category IS NOT NULL AND lower(coalesce(t.category_slug, '')) = pi.inferred_category
                THEN 0.08
              ELSE 0.0
            END
        )::REAL AS sim_score
      FROM public.public_verified_tracks t
      WHERE coalesce(t.is_live_stream, false) = false
        AND coalesce(t.audio_320k_url, t.audio_64k_url) IS NOT NULL
        AND (
          (length(pi.norm_title) >= 2 AND (
            public.normalize_islamic_query(t.title) % pi.norm_title
            OR lower(t.title) % lower(pi.raw_title)
            OR lower(t.title) ILIKE '%' || pi.norm_title || '%'
          ))
          OR (length(pi.norm_creator) >= 3 AND (
            public.normalize_islamic_query(coalesce(t.reciter_name, '')) % pi.norm_creator
            OR lower(coalesce(t.reciter_name, '')) ILIKE '%' || pi.norm_creator || '%'
          ))
        )
      ORDER BY sim_score DESC
      LIMIT 1
    ) best_t ON true
  ),
  vec_fallback AS (
    SELECT
      pi.idx,
      best_v.id AS track_id,
      best_v.title AS track_title,
      best_v.reciter_id,
      best_v.reciter_name,
      best_v.category_slug,
      best_v.artwork_url,
      best_v.audio_url,
      best_v.duration_sec,
      best_v.cos_sim
    FROM parsed_inputs pi
    JOIN trgm_matches tm ON tm.idx = pi.idx
    LEFT JOIN LATERAL (
      SELECT
        t.id,
        t.title,
        t.reciter_id,
        coalesce(t.reciter_name, 'Verified Sunni Scholar') AS reciter_name,
        coalesce(t.category_slug, 'quran') AS category_slug,
        coalesce(t.cover_url, t.reciter_avatar_url) AS artwork_url,
        coalesce(t.audio_320k_url, t.audio_64k_url) AS audio_url,
        GREATEST(30, coalesce(NULLIF(t.duration_sec, 0), 180)) AS duration_sec,
        GREATEST(0.0, LEAST(1.0, (1.0 - (ie.embedding <=> pi.q_vec))))::REAL AS cos_sim
      FROM public.item_embeddings ie
      JOIN public.public_verified_tracks t ON t.id = ie.item_id
      WHERE pi.q_vec IS NOT NULL
        AND coalesce(t.is_live_stream, false) = false
        AND coalesce(t.audio_320k_url, t.audio_64k_url) IS NOT NULL
      ORDER BY ie.embedding <=> pi.q_vec ASC
      LIMIT 1
    ) best_v ON (tm.track_id IS NULL OR coalesce(tm.sim_score, 0) < 0.58)
  )
  SELECT
    tm.idx AS item_idx,
    tm.raw_title,
    tm.raw_creator,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN tm.track_id
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.track_id
      ELSE NULL
    END AS matched_track_id,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN tm.track_title
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.track_title
      ELSE NULL
    END AS matched_title,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN tm.reciter_id
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.reciter_id
      ELSE NULL
    END AS matched_reciter_id,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN tm.reciter_name
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.reciter_name
      ELSE NULL
    END AS matched_reciter_name,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN tm.category_slug
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.category_slug
      ELSE NULL
    END AS matched_category_slug,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN tm.artwork_url
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.artwork_url
      ELSE NULL
    END AS matched_artwork_url,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN tm.audio_url
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.audio_url
      ELSE NULL
    END AS matched_audio_url,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN tm.duration_sec
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.duration_sec
      ELSE NULL
    END AS matched_duration_sec,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.85 THEN 'exact'
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN 'fuzzy'
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN 'semantic'
      ELSE 'unmatched'
    END AS match_tier,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN LEAST(1.0, tm.sim_score)::REAL
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN vf.cos_sim::REAL
      ELSE 0.0::REAL
    END AS confidence,
    CASE
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.85 THEN 'Exact Match'
      WHEN tm.track_id IS NOT NULL AND coalesce(tm.sim_score, 0) >= 0.58 THEN 'Verified Catalog Match'
      WHEN vf.track_id IS NOT NULL AND coalesce(vf.cos_sim, 0) >= 0.72 THEN 'Best Spiritual Match'
      ELSE 'Not Found'
    END AS match_label
  FROM trgm_matches tm
  LEFT JOIN vec_fallback vf ON vf.idx = tm.idx
  ORDER BY tm.idx ASC;
END;
$$;

-- 10. RPC: synthesize_imported_taste_vector(p_user_id, p_track_ids)
CREATE OR REPLACE FUNCTION public.synthesize_imported_taste_vector(
  p_user_id TEXT,
  p_track_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_centroid vector(1024);
  v_ratios JSONB;
  v_reciters UUID[];
  v_langs TEXT[];
  v_matched_emb_count INTEGER := 0;
BEGIN
  IF p_user_id IS NULL OR length(trim(p_user_id)) < 4 OR coalesce(array_length(p_track_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'empty_input');
  END IF;

  SELECT avg(ie.embedding), count(*)
  INTO v_centroid, v_matched_emb_count
  FROM public.item_embeddings ie
  WHERE ie.item_id = ANY(p_track_ids);

  WITH matched_meta AS (
    SELECT
      t.reciter_id,
      coalesce(ie.language, 'Arabic') AS lang,
      CASE
        WHEN t.category_slug = 'quran' THEN 'quran'
        WHEN t.category_slug IN ('naats', 'nasheeds') THEN 'naat'
        WHEN t.category_slug = 'books' THEN 'book'
        ELSE 'lecture'
      END AS fmt
    FROM public.public_verified_tracks t
    LEFT JOIN public.item_embeddings ie ON ie.item_id = t.id
    WHERE t.id = ANY(p_track_ids)
  ),
  fmt_counts AS (
    SELECT fmt, count(*)::REAL AS cnt
    FROM matched_meta
    GROUP BY fmt
  ),
  total_cnt AS (
    SELECT GREATEST(1.0, sum(cnt)) AS tot FROM fmt_counts
  )
  SELECT
    jsonb_build_object(
      'quran', ROUND(coalesce((SELECT cnt FROM fmt_counts WHERE fmt = 'quran'), 0) / (SELECT tot FROM total_cnt), 3),
      'lecture', ROUND(coalesce((SELECT cnt FROM fmt_counts WHERE fmt = 'lecture'), 0) / (SELECT tot FROM total_cnt), 3),
      'naat', ROUND(coalesce((SELECT cnt FROM fmt_counts WHERE fmt = 'naat'), 0) / (SELECT tot FROM total_cnt), 3),
      'book', ROUND(coalesce((SELECT cnt FROM fmt_counts WHERE fmt = 'book'), 0) / (SELECT tot FROM total_cnt), 3)
    ),
    ARRAY(SELECT DISTINCT reciter_id FROM matched_meta WHERE reciter_id IS NOT NULL LIMIT 24),
    ARRAY(SELECT DISTINCT lang FROM matched_meta WHERE lang IS NOT NULL LIMIT 6)
  INTO v_ratios, v_reciters, v_langs;

  INSERT INTO public.user_taste_profiles (
    user_id,
    long_term_vector,
    session_vector,
    format_calibration_ratios,
    favorite_reciter_ids,
    preferred_languages,
    updated_at
  )
  VALUES (
    p_user_id,
    v_centroid,
    v_centroid,
    coalesce(v_ratios, '{"quran":0.45,"lecture":0.30,"naat":0.20,"book":0.05}'::jsonb),
    coalesce(v_reciters, '{}'),
    coalesce(v_langs, '{}'),
    now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    long_term_vector = coalesce(EXCLUDED.long_term_vector, public.user_taste_profiles.long_term_vector),
    session_vector = coalesce(EXCLUDED.session_vector, public.user_taste_profiles.session_vector),
    format_calibration_ratios = coalesce(EXCLUDED.format_calibration_ratios, public.user_taste_profiles.format_calibration_ratios),
    favorite_reciter_ids = (
      SELECT ARRAY(
        SELECT DISTINCT x
        FROM unnest(coalesce(EXCLUDED.favorite_reciter_ids, '{}') || coalesce(public.user_taste_profiles.favorite_reciter_ids, '{}')) AS x
        LIMIT 30
      )
    ),
    preferred_languages = CASE
      WHEN coalesce(array_length(EXCLUDED.preferred_languages, 1), 0) > 0 THEN EXCLUDED.preferred_languages
      ELSE public.user_taste_profiles.preferred_languages
    END,
    updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'embedded_items_used', v_matched_emb_count,
    'format_calibration_ratios', v_ratios,
    'favorite_reciters_seeded', coalesce(array_length(v_reciters, 1), 0)
  );
END;
$$;

-- 11. Row-Level Security Policies
ALTER TABLE public.lamhat_clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active lamhat_clips" ON public.lamhat_clips;
CREATE POLICY "Public read active lamhat_clips"
  ON public.lamhat_clips
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Service role manages lamhat_clips" ON public.lamhat_clips;
CREATE POLICY "Service role manages lamhat_clips"
  ON public.lamhat_clips
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Service role manages import_jobs" ON public.import_jobs;
CREATE POLICY "Service role manages import_jobs"
  ON public.import_jobs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

GRANT EXECUTE ON FUNCTION public.normalize_islamic_query(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_lamhat_feed(TEXT, INTEGER, TEXT, UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.match_imported_items(JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_lamhat_clip_metric(TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.synthesize_imported_taste_vector(TEXT, UUID[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_lamhat_clips_from_catalog(INTEGER) TO service_role;

-- Initial non-destructive clip-window backfill for existing verified tracks
SELECT public.sync_lamhat_clips_from_catalog(500);

COMMIT;
