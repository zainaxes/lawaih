-- ============================================================================
-- LAWAIH RECOMMENDATION ENGINE V1 — SUPABASE SQL VERIFICATION QUERIES
-- Run in Supabase SQL Editor AFTER applying supabase/migrations/rec_engine_v1.sql
-- ============================================================================

-- 1. Verify pgvector, pg_trgm, tables, HNSW index, and materialized view exist
SELECT extname, extversion
FROM pg_extension
WHERE extname IN ('vector', 'pg_trgm');

SELECT indexname, indexdef
FROM pg_indexes
WHERE tablename IN ('item_embeddings', 'user_events', 'impression_logs', 'item_cooccurrence')
ORDER BY tablename, indexname;

-- 2. Verify T=0 Cold-Start Retrieval (Stage 0/1 upload with cosine >= 0.78 reaches matching user)
-- Replace <TEST_USER_UUID> with an active user UUID from user_taste_profiles
/*
SELECT
  item_id,
  item_type,
  category_slug,
  cold_start_stage,
  ROUND(cosine_sim::numeric, 4) AS cosine_sim,
  candidate_source,
  is_cold_start_candidate
FROM public.match_candidates_hybrid(
  p_user_id => '<TEST_USER_UUID>'::text,
  p_limit => 30
)
WHERE is_cold_start_candidate = true
  AND cosine_sim >= 0.78
ORDER BY cosine_sim DESC;
*/

-- 3. Verify Dynamic Skip Guard (<30s early skip sets skip_guard_remaining = 3)
SELECT
  user_id,
  skip_guard_remaining,
  favorite_reciter_ids,
  updated_at
FROM public.user_taste_profiles
WHERE skip_guard_remaining > 0
ORDER BY updated_at DESC
LIMIT 10;

-- 4. Verify Dual-Horizon Split Vectors (Daytime Lecture -> Night Quran shifts session_vector without erasing long_term_vector)
SELECT
  user_id,
  (long_term_vector IS NOT NULL) AS has_long_term_vec,
  (session_vector IS NOT NULL) AS has_session_vec,
  CASE
    WHEN long_term_vector IS NOT NULL AND session_vector IS NOT NULL
    THEN ROUND((1 - (long_term_vector <=> session_vector))::numeric, 4)
    ELSE NULL
  END AS long_term_vs_session_cosine,
  temporal_prefs,
  updated_at
FROM public.user_taste_profiles
ORDER BY updated_at DESC
LIMIT 10;

-- 5. Verify Behavioral Entropy Anti-Gaming Filter (down-weighted muted overnight / robotic loops)
SELECT
  user_id,
  event_type,
  listen_sec,
  volume_level,
  local_hour,
  entropy_weight,
  created_at
FROM public.user_events
WHERE entropy_weight < 0.5
ORDER BY created_at DESC
LIMIT 20;

-- 6. Verify Rolling Quality Metrics & Stage 2 Promotion Health
SELECT
  item_id,
  unique_listeners_72h,
  ROUND(completion_rate_72h::numeric, 3) AS completion_rate_72h,
  ROUND(early_skip_rate_30s::numeric, 3) AS early_skip_rate_30s,
  ROUND(save_rate::numeric, 3) AS save_rate
FROM public.item_quality_metrics
ORDER BY unique_listeners_72h DESC
LIMIT 20;
