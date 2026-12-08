-- Deliverable 2: Unified Category Browse RPC
-- Returns trending, new_releases, most_listened, and creators for any main category
-- using Lawaih's live schema (tracks/public_verified_tracks + reciters/public_verified_reciters).

CREATE OR REPLACE FUNCTION public.get_category_browse_feed(
  p_category text,
  p_limit int DEFAULT 24
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_cat text := lower(trim(COALESCE(p_category, 'quran')));
  v_lim int := GREATEST(1, LEAST(COALESCE(p_limit, 24), 48));
  v_trending jsonb := '[]'::jsonb;
  v_new_releases jsonb := '[]'::jsonb;
  v_most_listened jsonb := '[]'::jsonb;
  v_creators jsonb := '[]'::jsonb;
BEGIN
  IF v_cat IN ('bayan', 'bayan-lectures', 'lecture', 'lectures') THEN
    v_cat := 'bayans';
  ELSIF v_cat IN ('naat', 'naat-sharif', 'nasheed', 'nasheeds', 'naats_nasheeds', 'naats-nasheeds', 'vocals-only-nasheed') THEN
    v_cat := 'naats';
  ELSIF v_cat IN ('quran-tilawat', 'tilawat') THEN
    v_cat := 'quran';
  END IF;

  -- Base matched verified tracks
  CREATE TEMP TABLE IF NOT EXISTS tmp_cat_tracks ON COMMIT DROP AS
  SELECT * FROM public.public_verified_tracks WHERE false;
  TRUNCATE tmp_cat_tracks;

  INSERT INTO tmp_cat_tracks
  SELECT pvt.*
  FROM public.public_verified_tracks pvt
  WHERE COALESCE(pvt.is_live_stream, false) = false
    AND (
      CASE
        WHEN v_cat = 'quran' THEN (
          (
            lower(COALESCE(pvt.category_slug, '')) IN ('quran', 'quran-tilawat', 'tilawat')
            OR 'quran' = ANY(COALESCE(pvt.genre_tags, ARRAY[]::text[]))
            OR (pvt.surah_number IS NOT NULL AND pvt.surah_number BETWEEN 1 AND 114)
          )
          AND COALESCE(pvt.title, '') !~* '\m(tafseer|tafsir|bayan|lecture|dars|khutbah|explanation|sharah)\M'
        )
        WHEN v_cat = 'bayans' THEN (
          lower(COALESCE(pvt.category_slug, '')) IN ('bayan', 'bayans', 'bayan-lectures', 'lecture', 'lectures', 'tafsir-dars')
          AND lower(COALESCE(pvt.category_slug, '')) <> 'quran'
          AND NOT (
            (
              pvt.surah_number BETWEEN 1 AND 114
              OR COALESCE(pvt.title, '') ~* '\m(surah|sura|tilawat|tilawah|qirat|qiraat|juz|para|ayat)\M'
            )
            AND COALESCE(pvt.title, '') !~* '\m(tafseer|tafsir|bayan|lecture|dars|khutbah|explanation|sharah|fazail|saboot|ahmiat|parhne|ikhtitaam)\M'
          )
        )
        WHEN v_cat = 'naats' THEN (
          lower(COALESCE(pvt.category_slug, '')) IN ('naat', 'naats', 'naat-sharif', 'nasheed', 'nasheeds', 'naats_nasheeds', 'naats-nasheeds', 'vocals-only-nasheed', 'hamd', 'manqabat', 'salam')
          OR 'naat' = ANY(COALESCE(pvt.genre_tags, ARRAY[]::text[]))
          OR 'naats' = ANY(COALESCE(pvt.genre_tags, ARRAY[]::text[]))
          OR 'nasheed' = ANY(COALESCE(pvt.genre_tags, ARRAY[]::text[]))
        )
        ELSE lower(COALESCE(pvt.category_slug, '')) = v_cat
      END
    );

  -- 1. Trending Now: recent plays / hot_play_count + recency, capped at max 2 per reciter & 1 per surah in top 12
  WITH ranked_trending AS (
    SELECT
      t.*,
      ROW_NUMBER() OVER (
        PARTITION BY t.reciter_id
        ORDER BY COALESCE(tr.hot_play_count, 0) DESC, t.is_featured DESC, t.created_at DESC, md5(t.id::text || current_date::text)
      ) AS rec_rn,
      CASE
        WHEN v_cat = 'quran' AND t.surah_number IS NOT NULL THEN
          ROW_NUMBER() OVER (
            PARTITION BY t.surah_number
            ORDER BY COALESCE(tr.hot_play_count, 0) DESC, t.is_featured DESC, md5(t.id::text || current_date::text)
          )
        ELSE 1
      END AS surah_rn,
      COALESCE(tr.hot_play_count, 0) AS hot_plays
    FROM tmp_cat_tracks t
    LEFT JOIN public.tracks tr ON tr.id = t.id
  ),
  picked_trending AS (
    SELECT *
    FROM ranked_trending
    WHERE rec_rn <= 2 AND surah_rn <= 1
    ORDER BY hot_plays DESC, rec_rn ASC, is_featured DESC, created_at DESC
    LIMIT v_lim
  )
  SELECT COALESCE(jsonb_agg(row_to_json(picked_trending)), '[]'::jsonb)
  INTO v_trending
  FROM picked_trending;

  -- 2. New Releases: newest uploads, partitioned by reciter_id with daily hash tie-breaker across all 114 Surahs
  WITH ranked_new AS (
    SELECT
      t.*,
      COALESCE(tr.hot_play_count, 0) AS hot_plays,
      ROW_NUMBER() OVER (
        PARTITION BY t.reciter_id
        ORDER BY t.created_at DESC, md5(t.id::text || current_date::text)
      ) AS rec_rn
    FROM tmp_cat_tracks t
    LEFT JOIN public.tracks tr ON tr.id = t.id
  ),
  picked_new AS (
    SELECT *
    FROM ranked_new
    WHERE rec_rn <= 2
    ORDER BY rec_rn ASC, created_at DESC, md5(id::text || current_date::text)
    LIMIT v_lim
  )
  SELECT COALESCE(jsonb_agg(row_to_json(picked_new)), '[]'::jsonb)
  INTO v_new_releases
  FROM picked_new;

  -- 3. Most Listened of All Time: hot_play_count / reciter_listeners DESC, max 2 per reciter in top 12
  WITH ranked_top AS (
    SELECT
      t.*,
      COALESCE(tr.hot_play_count, 0) AS hot_plays,
      ROW_NUMBER() OVER (
        PARTITION BY t.reciter_id
        ORDER BY COALESCE(tr.hot_play_count, 0) DESC, COALESCE(t.reciter_listeners, 0) DESC, t.is_featured DESC
      ) AS rec_rn
    FROM tmp_cat_tracks t
    LEFT JOIN public.tracks tr ON tr.id = t.id
  ),
  picked_top AS (
    SELECT *
    FROM ranked_top
    WHERE rec_rn <= 2
    ORDER BY hot_plays DESC, rec_rn ASC, COALESCE(reciter_listeners, 0) DESC
    LIMIT v_lim
  )
  SELECT COALESCE(jsonb_agg(row_to_json(picked_top)), '[]'::jsonb)
  INTO v_most_listened
  FROM picked_top;

  -- 4. Creators in this category ordered by total plays / listeners DESC
  WITH creator_stats AS (
    SELECT
      t.reciter_id,
      COUNT(*)::int AS category_track_count,
      SUM(COALESCE(tr.hot_play_count, 0))::bigint AS total_cat_plays
    FROM tmp_cat_tracks t
    LEFT JOIN public.tracks tr ON tr.id = t.id
    WHERE t.reciter_id IS NOT NULL
    GROUP BY t.reciter_id
  ),
  picked_creators AS (
    SELECT
      r.id,
      r.name,
      r.slug,
      r.avatar_url,
      r.verified_badge,
      r.role,
      r.creator_role,
      r.monthly_listeners,
      cs.category_track_count
    FROM creator_stats cs
    JOIN public.public_verified_reciters r ON r.id = cs.reciter_id
    ORDER BY cs.total_cat_plays DESC, COALESCE(r.monthly_listeners, 0) DESC, cs.category_track_count DESC
    LIMIT 20
  )
  SELECT COALESCE(jsonb_agg(row_to_json(picked_creators)), '[]'::jsonb)
  INTO v_creators
  FROM picked_creators;

  RETURN jsonb_build_object(
    'category', v_cat,
    'trending', v_trending,
    'new_releases', v_new_releases,
    'most_listened', v_most_listened,
    'creators', v_creators
  );
END;
$$;
