-- ============================================================================
-- Migration: 20261208_fix_hybrid_search_rpc.sql
-- Purpose:
--   1. Fix PL/pgSQL ambiguity (SQLSTATE 42702: column reference "item_id" is ambiguous)
--      in public.hybrid_search_personalized so triple-hybrid search works cleanly.
--   2. Add whole-word / prefix prioritization on lexical matches so incidental
--      substrings (e.g. "jannat" matching "naat") never outrank exact words.
--   3. Add public.get_unembedded_tracks(INTEGER) helper RPC for bge-m3 backfill.
-- ============================================================================

BEGIN;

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
SET search_path = public, extensions
AS $$
#variable_conflict use_column
DECLARE
  v_user_vec vector(1024);
  v_q TEXT := LOWER(TRIM(COALESCE(p_query, '')));
  v_q_esc TEXT;
  v_word_re TEXT;
BEGIN
  IF p_user_id IS NOT NULL THEN
    SELECT utp.long_term_vector INTO v_user_vec
    FROM public.user_taste_profiles utp
    WHERE utp.user_id = p_user_id;
  END IF;

  v_q_esc := regexp_replace(v_q, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g');
  v_word_re := '\m' || v_q_esc;

  RETURN QUERY
  WITH lexical AS (
    SELECT
      pvt.id AS match_item_id,
      GREATEST(
        CASE WHEN LOWER(COALESCE(pvt.title, '')) = v_q THEN 1.0 ELSE 0.0 END,
        CASE WHEN v_q <> '' AND COALESCE(pvt.title, '') ~* v_word_re THEN 0.94 ELSE 0.0 END,
        CASE WHEN v_q <> '' AND COALESCE(pvt.reciter_name, '') ~* v_word_re THEN 0.88 ELSE 0.0 END,
        CASE WHEN LOWER(COALESCE(pvt.title, '')) LIKE '%' || v_q || '%' THEN 0.65 ELSE 0.0 END,
        CASE WHEN LOWER(COALESCE(pvt.reciter_name, '')) LIKE '%' || v_q || '%' THEN 0.62 ELSE 0.0 END,
        similarity(LOWER(COALESCE(pvt.title, '')), v_q),
        similarity(LOWER(COALESCE(pvt.reciter_name, '')), v_q) * 0.95
      )::REAL AS lex_score
    FROM public.public_verified_tracks pvt
    WHERE v_q <> ''
      AND (
        LOWER(COALESCE(pvt.title, '')) % v_q
        OR LOWER(COALESCE(pvt.reciter_name, '')) % v_q
        OR LOWER(COALESCE(pvt.title, '')) LIKE '%' || v_q || '%'
        OR LOWER(COALESCE(pvt.reciter_name, '')) LIKE '%' || v_q || '%'
      )
    ORDER BY lex_score DESC, pvt.is_featured DESC
    LIMIT 60
  ),
  semantic AS (
    SELECT
      emb.item_id AS match_item_id,
      (1.0 - (emb.embedding <=> p_query_embedding))::REAL AS sem_score
    FROM public.item_embeddings emb
    WHERE p_query_embedding IS NOT NULL
    ORDER BY emb.embedding <=> p_query_embedding
    LIMIT 60
  ),
  combined_ids AS (
    SELECT l0.match_item_id AS cid FROM lexical l0
    UNION
    SELECT s0.match_item_id AS cid FROM semantic s0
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
      0.52 * COALESCE(l.lex_score, 0.0) +
      0.35 * COALESCE(s.sem_score, 0.0) +
      0.13 * CASE
        WHEN v_user_vec IS NOT NULL AND ie.embedding IS NOT NULL
        THEN GREATEST(0.0, (1.0 - (ie.embedding <=> v_user_vec)))
        ELSE 0.0
      END
    )::REAL AS combined_score
  FROM combined_ids ci
  JOIN public.public_verified_tracks t ON t.id = ci.cid
  LEFT JOIN lexical l ON l.match_item_id = ci.cid
  LEFT JOIN semantic s ON s.match_item_id = ci.cid
  LEFT JOIN public.item_embeddings ie ON ie.item_id = ci.cid
  ORDER BY combined_score DESC, t.is_featured DESC
  LIMIT LEAST(60, GREATEST(5, p_limit));
END;
$$;

GRANT EXECUTE ON FUNCTION public.hybrid_search_personalized(TEXT, vector(1024), TEXT, INTEGER)
  TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_unembedded_tracks(p_limit INTEGER DEFAULT 50)
RETURNS TABLE (
  id UUID,
  title TEXT,
  reciter_id UUID,
  reciter_name TEXT,
  category_slug TEXT,
  album_or_collection TEXT,
  surah_number INTEGER,
  genre_tags TEXT[],
  duration_sec INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    pvt.id,
    pvt.title,
    pvt.reciter_id,
    pvt.reciter_name,
    pvt.category_slug,
    pvt.album_or_collection,
    pvt.surah_number,
    pvt.genre_tags,
    pvt.duration_sec
  FROM public.public_verified_tracks pvt
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.item_embeddings ie
    WHERE ie.item_id = pvt.id
  )
  ORDER BY
    COALESCE(pvt.is_featured, false) DESC,
    CASE WHEN pvt.category_slug = 'quran' THEN 0 ELSE 1 END ASC,
    pvt.surah_number ASC NULLS LAST,
    pvt.created_at DESC
  LIMIT LEAST(200, GREATEST(1, COALESCE(p_limit, 50)));
$$;

REVOKE ALL ON FUNCTION public.get_unembedded_tracks(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_unembedded_tracks(INTEGER) TO service_role;

-- Ensure service_role has full read/write permissions on Recommendation Engine V2 tables
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.item_embeddings,
  public.user_taste_profiles,
  public.user_events,
  public.user_track_memory,
  public.track_rewind_heatmaps,
  public.item_cooccurrence,
  public.impression_logs,
  public.shelf_bandit_stats,
  public.public_playlists,
  public.reengagement_bandit_logs
TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

COMMIT;
