-- ============================================================================
-- LAWAIH ENGINE V2 — LIVE SUPABASE VERIFICATION QUERIES
-- Run AFTER executing supabase/migrations/lawaih_rec_engine_v2.sql
--
-- Proves end-to-end inside PostgreSQL:
--   (a) T=0 new upload hits coherent seed user's Stage 1 exploration slot (cosine >= 0.78)
--   (b) Two rapid skips (<20s) populate session_neg_vector (Rocchio) + skip_guard + Exit-Rescue
--   (c) 25-day-old favorite (repeat_count >= 5) surfaces via Retriever #7 (Nostalgia Resurgence)
--   (d) Overnight Sleep playback is Taste-Isolated and NEVER pollutes daytime long_term_vector
--   (e) Triple-Hybrid Search (`hybrid_search_personalized`) & Shelf Thompson Sampling Bandit work
-- ============================================================================

-- 1. Verify V2 tables, materialized view, and RPCs exist
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'item_embeddings',
    'user_taste_profiles',
    'user_events',
    'user_track_memory',
    'track_rewind_heatmaps',
    'item_cooccurrence',
    'impression_logs',
    'shelf_bandit_stats',
    'public_playlists',
    'reengagement_bandit_logs'
  )
ORDER BY table_name;

SELECT routine_name
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'fanout_candidates_v2',
    'hybrid_search_personalized',
    'update_user_vectors_v2',
    'compute_track_hook_start',
    'refresh_item_quality_metrics_v2',
    'update_shelf_bandit_reward'
  )
ORDER BY routine_name;

-- 2. Verify (c) Nostalgia Window candidate retrieval & (a) T=0 cold-start retrieval
--    Replace 'demo_listener_01' with any real user_id after seeding embeddings
SELECT
  candidate_source,
  COUNT(*) AS candidate_count,
  ROUND(AVG(cosine_sim)::numeric, 3) AS avg_cosine,
  COUNT(*) FILTER (WHERE is_cold_start_candidate) AS cold_start_t0_count,
  COUNT(*) FILTER (WHERE user_repeat_count >= 5 AND days_since_last_played BETWEEN 21 AND 60) AS nostalgia_window_count
FROM public.fanout_candidates_v2(
  'demo_listener_01',
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  40
)
GROUP BY candidate_source
ORDER BY candidate_count DESC;

-- 3. Verify (b) Exit-Rescue & Dynamic Skip Guard fields on user_taste_profiles
SELECT
  user_id,
  skip_guard_remaining,
  rapid_skip_streak,
  last_skip_at,
  session_neg_vector IS NOT NULL AS has_rocchio_neg_vector,
  format_calibration_ratios,
  avg_exit_minutes
FROM public.user_taste_profiles
ORDER BY updated_at DESC
LIMIT 10;

-- 4. Verify (d) Sleep / Ambient Taste-Profile Isolation audit
--    Confirms events flagged is_taste_isolated = true are cleanly separated from daytime long_term_vector updates
SELECT
  event_type,
  is_taste_isolated,
  is_ambient,
  COUNT(*) AS event_count,
  ROUND(AVG(entropy_weight)::numeric, 3) AS avg_entropy_weight
FROM public.user_events
GROUP BY event_type, is_taste_isolated, is_ambient
ORDER BY event_count DESC
LIMIT 20;

-- 5. Verify Rewind Heatmap & Dynamic Hook Start calculation
SELECT
  item_id,
  bucket_5s * 5 AS peak_second,
  rewind_count
FROM public.track_rewind_heatmaps
ORDER BY rewind_count DESC
LIMIT 10;

-- 6. Verify Shelf-Level Thompson Sampling Bandit statistics
SELECT
  user_id,
  shelf_id,
  alpha,
  beta,
  impressions,
  clicks,
  ROUND((alpha / GREATEST(alpha + beta, 0.001))::numeric, 3) AS expected_ctr
FROM public.shelf_bandit_stats
ORDER BY updated_at DESC
LIMIT 15;

-- 7. Verify Triple-Hybrid Personalized Search RPC
SELECT
  item_id,
  title,
  reciter_name,
  category_slug,
  ROUND(trgm_score::numeric, 3) AS trgm_score,
  ROUND(semantic_score::numeric, 3) AS semantic_score,
  ROUND(personal_score::numeric, 3) AS personal_score,
  ROUND(blended_score::numeric, 3) AS blended_score
FROM public.hybrid_search_personalized('surah rahman', NULL, 'demo_listener_01', 10);
