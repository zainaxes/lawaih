-- ============================================================================
-- Lawaih Core Architecture Upgrade — Multi-Entity Catalog, Explore, Charts & Playlists
-- File: supabase/migrations/20261208_entities_explore_playlists.sql
--
-- 100% Idempotent & Safe for production Supabase execution.
-- Doctrine: Strictly Ahl-us-Sunnah wal-Jama'ah, vocals-only audio & Sunni Kutub.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. CREATORS (public.reciters) — Explicit creator_role, country_code, monthly_listeners
-- ============================================================================
ALTER TABLE public.reciters
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'scholar',
  ADD COLUMN IF NOT EXISTS creator_role TEXT NOT NULL DEFAULT 'scholar',
  ADD COLUMN IF NOT EXISTS country_code TEXT NOT NULL DEFAULT 'GLOBAL',
  ADD COLUMN IF NOT EXISTS monthly_listeners INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reciters_creator_role_check'
      AND conrelid = 'public.reciters'::regclass
  ) THEN
    ALTER TABLE public.reciters
      ADD CONSTRAINT reciters_creator_role_check
      CHECK (creator_role IN ('qari', 'scholar', 'naat_khwan', 'author', 'institution'));
  END IF;
END $$;

-- Sync creator_role with existing role column
UPDATE public.reciters
SET creator_role = CASE
  WHEN role IN ('qari', 'scholar', 'naat_khwan', 'author', 'institution') THEN role
  ELSE 'scholar'
END
WHERE creator_role IS DISTINCT FROM role;

-- Keep role and creator_role synchronized on future writes
CREATE OR REPLACE FUNCTION public.sync_reciter_creator_role()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.creator_role IS NULL OR NEW.creator_role = '' THEN
    NEW.creator_role := COALESCE(NULLIF(NEW.role, ''), 'scholar');
  END IF;
  IF NEW.role IS NULL OR NEW.role = '' THEN
    NEW.role := NEW.creator_role;
  ELSIF TG_OP = 'UPDATE' AND NEW.creator_role IS DISTINCT FROM OLD.creator_role THEN
    NEW.role := NEW.creator_role;
  ELSIF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
    NEW.creator_role := NEW.role;
  END IF;
  NEW.country_code := UPPER(COALESCE(NULLIF(TRIM(NEW.country_code), ''), 'GLOBAL'));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reciters_sync_creator_role ON public.reciters;
CREATE TRIGGER trg_reciters_sync_creator_role
  BEFORE INSERT OR UPDATE ON public.reciters
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_reciter_creator_role();

CREATE INDEX IF NOT EXISTS idx_reciters_creator_role ON public.reciters (creator_role);
CREATE INDEX IF NOT EXISTS idx_reciters_country_code ON public.reciters (country_code);
CREATE INDEX IF NOT EXISTS idx_reciters_monthly_listeners ON public.reciters (monthly_listeners DESC);

-- ============================================================================
-- 2. OFFICIAL RELEASES (Albums / Lecture Series / 114-Surah Mushafs / Audio Kutub)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  creator_id UUID REFERENCES public.reciters(id) ON DELETE CASCADE,
  release_type TEXT NOT NULL DEFAULT 'album'
    CHECK (release_type IN ('album', 'series', 'mushaf', 'kitab_audio')),
  title TEXT NOT NULL,
  description TEXT,
  cover_url TEXT,
  release_year INTEGER,
  language TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT true,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_releases_creator_id ON public.releases (creator_id);
CREATE INDEX IF NOT EXISTS idx_releases_type_published ON public.releases (release_type, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_releases_published_at ON public.releases (published_at DESC);

-- ============================================================================
-- 3. TRACKS — Link to Releases, Track Numbers, Mood Tags (GIN), Published At
-- ============================================================================
ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS release_id UUID REFERENCES public.releases(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS track_number INTEGER,
  ADD COLUMN IF NOT EXISTS mood_tags TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_tracks_release_order
  ON public.tracks (release_id, track_number ASC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_tracks_mood_tags_gin
  ON public.tracks USING GIN (mood_tags);

CREATE INDEX IF NOT EXISTS idx_tracks_published_at
  ON public.tracks (published_at DESC);

-- Backfill published_at from created_at where needed
UPDATE public.tracks
SET published_at = COALESCE(created_at, now())
WHERE published_at IS NULL;

-- Backfill canonical mood_tags for existing verified tracks so Explore Moods are populated
UPDATE public.tracks t
SET mood_tags = (
  SELECT ARRAY(
    SELECT DISTINCT tag
    FROM unnest(
      COALESCE(t.mood_tags, '{}'::text[]) ||
      CASE c.slug
        WHEN 'quran' THEN ARRAY['quran-tilawat', 'sukun', 'tajwid-study', 'tahajjud', 'arabic']
        WHEN 'naats' THEN ARRAY['naat-sharif', 'ishq-e-rasool', 'urdu']
        WHEN 'nasheeds' THEN ARRAY['nasheeds', 'sukun', 'english']
        WHEN 'bayans' THEN ARRAY['bayans', 'dars-e-nizami', 'ilm-tafsir', 'urdu']
        WHEN 'azkar' THEN ARRAY['azkar-duas', 'fajr-morning', 'sukun', 'arabic']
        WHEN 'seerah' THEN ARRAY['seerah', 'ishq-e-rasool', 'rabi-ul-awwal']
        ELSE ARRAY['sukun']
      END ||
      CASE
        WHEN lower(t.title) ~ '(ramadan|ramzan|taraweeh|tarawih|roza|fasting)' THEN ARRAY['ramadan']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(jummah|jumuah|friday|kahf|al-kahf)' THEN ARRAY['jummah']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(milad|mawlid|rabi|nabi|mustafa|madina|madinah|darood|durood|salawat)' THEN ARRAY['rabi-ul-awwal', 'ishq-e-rasool']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(tahajjud|night|shab|layl|qiyam|munajat|tawbah|istighfar|maghfirat)' THEN ARRAY['tahajjud', 'tawbah']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(sabah|fajr|morning|subh)' THEN ARRAY['fajr-morning']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(eid|ashura|muharram|karbala|shab-e-barat|meraj|miraj)' THEN ARRAY['eid-blessed-nights']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(fiqh|aqidah|aqeedah|hanafi|shafi|maliki|hanbali|usool)' THEN ARRAY['fiqh-aqidah']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(tasawwuf|suluk|ihsan|qalb|dil|nafs|dhikr|zikr|qadri|chishti|naqshbandi)' THEN ARRAY['tasawwuf']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(tajwid|tajweed|makharij|hifz|murattal|mujawwad)' THEN ARRAY['tajwid-study']
        ELSE '{}'::text[]
      END ||
      CASE
        WHEN lower(t.title) ~ '(manqabat|ghaus|ghous|awliya|baghdad|ajmer|data|sahaba)' THEN ARRAY['manqabat']
        ELSE '{}'::text[]
      END
    ) AS tag
  )
)
FROM public.categories c
WHERE t.category_id = c.id
  AND t.is_quarantined = false
  AND (t.mood_tags IS NULL OR cardinality(t.mood_tags) = 0);

-- Auto-seed Official Releases from grouped albums / 114-Surah Mushafs where release_id is still NULL
DO $$
DECLARE
  r_grp RECORD;
  v_rel_id UUID;
  v_slug TEXT;
  v_rel_type TEXT;
BEGIN
  FOR r_grp IN
    SELECT
      t.reciter_id,
      r.slug AS reciter_slug,
      r.name AS reciter_name,
      c.slug AS cat_slug,
      TRIM(t.album_or_collection) AS col_title,
      MIN(t.cover_url) AS cover_url,
      MAX(COALESCE(t.published_at, t.created_at, now())) AS latest_pub,
      COUNT(*) AS track_cnt
    FROM public.tracks t
    JOIN public.reciters r ON r.id = t.reciter_id
    JOIN public.categories c ON c.id = t.category_id
    WHERE t.is_quarantined = false
      AND t.is_verified_sunni = true
      AND t.release_id IS NULL
      AND NULLIF(TRIM(COALESCE(t.album_or_collection, '')), '') IS NOT NULL
      AND lower(TRIM(t.album_or_collection)) NOT IN ('single', 'singles', 'lawaih', 'general', 'unknown', 'uncategorized')
    GROUP BY t.reciter_id, r.slug, r.name, c.slug, TRIM(t.album_or_collection)
    HAVING COUNT(*) >= 3
    ORDER BY COUNT(*) DESC
    LIMIT 250
  LOOP
    v_slug := regexp_replace(
      lower(r_grp.reciter_slug || '-' || r_grp.col_title),
      '[^a-z0-9]+', '-', 'g'
    );
    v_slug := TRIM(BOTH '-' FROM LEFT(v_slug, 96));
    IF v_slug = '' THEN CONTINUE; END IF;

    v_rel_type := CASE
      WHEN r_grp.cat_slug = 'quran' AND r_grp.track_cnt >= 10 THEN 'mushaf'
      WHEN r_grp.cat_slug IN ('bayans', 'seerah') THEN 'series'
      ELSE 'album'
    END;

    INSERT INTO public.releases (
      slug, creator_id, release_type, title, description, cover_url,
      release_year, language, is_verified, published_at
    )
    VALUES (
      v_slug,
      r_grp.reciter_id,
      v_rel_type,
      r_grp.col_title,
      CASE v_rel_type
        WHEN 'mushaf' THEN 'Complete verified Quran Mushaf recitation by ' || r_grp.reciter_name || '.'
        WHEN 'series' THEN 'Verified Ahl-us-Sunnah lecture series by ' || r_grp.reciter_name || '.'
        ELSE 'Verified collection by ' || r_grp.reciter_name || ' on Lawaih.'
      END,
      r_grp.cover_url,
      EXTRACT(YEAR FROM r_grp.latest_pub)::INT,
      CASE WHEN r_grp.cat_slug = 'quran' THEN 'Arabic' ELSE 'Urdu' END,
      true,
      r_grp.latest_pub
    )
    ON CONFLICT (slug) DO UPDATE SET
      cover_url = COALESCE(public.releases.cover_url, EXCLUDED.cover_url)
    RETURNING id INTO v_rel_id;

    IF v_rel_id IS NOT NULL THEN
      WITH numbered AS (
        SELECT
          id,
          COALESCE(surah_number, ROW_NUMBER() OVER (ORDER BY surah_number ASC NULLS LAST, created_at ASC, id ASC)) AS tn
        FROM public.tracks
        WHERE reciter_id = r_grp.reciter_id
          AND TRIM(COALESCE(album_or_collection, '')) = r_grp.col_title
          AND is_quarantined = false
      )
      UPDATE public.tracks t
      SET release_id = v_rel_id,
          track_number = COALESCE(t.track_number, n.tn)
      FROM numbered n
      WHERE t.id = n.id
        AND t.release_id IS NULL;
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 4. USER & EDITORIAL PLAYLISTS (public.playlists & public.playlist_items)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_actor_id TEXT NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'public', 'unlisted')),
  is_editorial BOOLEAN NOT NULL DEFAULT false,
  cover_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure columns exist if an older playlists table was already present
ALTER TABLE public.playlists
  ADD COLUMN IF NOT EXISTS owner_actor_id TEXT,
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'private',
  ADD COLUMN IF NOT EXISTS is_editorial BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cover_url TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_playlists_owner_actor ON public.playlists (owner_actor_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_playlists_public_editorial ON public.playlists (is_editorial, visibility, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.playlist_items (
  playlist_id UUID NOT NULL REFERENCES public.playlists(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (playlist_id, track_id)
);

CREATE INDEX IF NOT EXISTS idx_playlist_items_order
  ON public.playlist_items (playlist_id, position ASC, added_at ASC);

-- ============================================================================
-- 5. EXPLORE TAXONOMY (Moods, Occasions, Genres, Languages — 24 Canonical Tags)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.explore_tags (
  slug TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  group_type TEXT NOT NULL CHECK (group_type IN ('mood', 'occasion', 'genre', 'language')),
  accent_hex TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT INTO public.explore_tags (slug, label, group_type, accent_hex, sort_order)
VALUES
  -- Moods & Spiritual States (6)
  ('sukun', 'Sukun & Tranquility', 'mood', '#348888', 10),
  ('tahajjud', 'Tahajjud & Night', 'mood', '#4A6FA5', 20),
  ('fajr-morning', 'Fajr & Morning Azkar', 'mood', '#6FB3B3', 30),
  ('tawbah', 'Tawbah & Reflection', 'mood', '#7D6E96', 40),
  ('ishq-e-rasool', 'Ishq-e-Rasool ﷺ', 'mood', '#3F8C78', 50),
  ('tajwid-study', 'Focus & Tajwid Study', 'mood', '#5D8099', 60),
  -- Islamic Occasions (5)
  ('ramadan', 'Ramadan & Taraweeh', 'occasion', '#B69262', 110),
  ('jummah', 'Jummah & Surah Al-Kahf', 'occasion', '#348888', 120),
  ('rabi-ul-awwal', 'Rabi ul-Awwal & Milad', 'occasion', '#4C8B64', 130),
  ('eid-blessed-nights', 'Eid & Blessed Nights', 'occasion', '#A88252', 140),
  ('dars-e-nizami', 'Dars-e-Nizami Study', 'occasion', '#587A8A', 150),
  -- Genres & Categories (8)
  ('quran-tilawat', 'Quran Tilawat', 'genre', '#348888', 210),
  ('naat-sharif', 'Naat Sharif', 'genre', '#4C8B64', 220),
  ('bayans', 'Bayans & Lectures', 'genre', '#6FB3B3', 230),
  ('azkar-duas', 'Azkar & Duas', 'genre', '#5C7C99', 240),
  ('seerah', 'Seerah & History', 'genre', '#B69262', 250),
  ('fiqh-aqidah', 'Fiqh & Aqidah', 'genre', '#8E735B', 260),
  ('tasawwuf', 'Tasawwuf & Ihsan', 'genre', '#7D6E96', 270),
  ('manqabat', 'Manqabat', 'genre', '#5A8577', 280),
  -- Languages (5)
  ('arabic', 'Arabic · العربية', 'language', '#348888', 310),
  ('urdu', 'Urdu · اردو', 'language', '#6FB3B3', 320),
  ('english', 'English', 'language', '#5D8099', 330),
  ('punjabi', 'Punjabi · پنجابی', 'language', '#8C7A5B', 340),
  ('farsi', 'Farsi · فارسی', 'language', '#7D6E96', 350)
ON CONFLICT (slug) DO UPDATE SET
  label = EXCLUDED.label,
  group_type = EXCLUDED.group_type,
  accent_hex = EXCLUDED.accent_hex,
  sort_order = EXCLUDED.sort_order;

-- ============================================================================
-- 6. PRECOMPUTED CHARTS (Daily / Weekly / Monthly · Global & Country)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.chart_snapshots (
  chart_key TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('daily', 'weekly', 'monthly')),
  country_code TEXT NOT NULL DEFAULT 'GLOBAL',
  entity_type TEXT NOT NULL CHECK (entity_type IN ('track', 'creator', 'release')),
  entity_id UUID NOT NULL,
  rank INTEGER NOT NULL,
  prev_rank INTEGER,
  rank_delta INTEGER NOT NULL DEFAULT 0,
  score DOUBLE PRECISION NOT NULL DEFAULT 0,
  plays_count INTEGER NOT NULL DEFAULT 0,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chart_key, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_chart_snapshots_lookup
  ON public.chart_snapshots (chart_key, rank ASC);

CREATE INDEX IF NOT EXISTS idx_chart_snapshots_filter
  ON public.chart_snapshots (period, country_code, entity_type, rank ASC);

-- ============================================================================
-- 7. CONTENT REPORTS (Structured Moderation & Rights Reports)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id TEXT,
  entity_type TEXT NOT NULL DEFAULT 'track',
  entity_id TEXT,
  reason TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.content_reports
  ADD COLUMN IF NOT EXISTS actor_id TEXT,
  ADD COLUMN IF NOT EXISTS entity_type TEXT DEFAULT 'track',
  ADD COLUMN IF NOT EXISTS entity_id TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_content_reports_status_created
  ON public.content_reports (status, created_at DESC);

-- ============================================================================
-- 8. ROW-LEVEL SECURITY (Safe Public Read for Catalog, Controlled Mutations)
-- ============================================================================
ALTER TABLE public.releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.explore_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chart_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'releases' AND policyname = 'releases_public_read') THEN
    CREATE POLICY releases_public_read ON public.releases FOR SELECT USING (is_verified = true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'explore_tags' AND policyname = 'explore_tags_public_read') THEN
    CREATE POLICY explore_tags_public_read ON public.explore_tags FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'chart_snapshots' AND policyname = 'chart_snapshots_public_read') THEN
    CREATE POLICY chart_snapshots_public_read ON public.chart_snapshots FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'playlists' AND policyname = 'playlists_public_or_editorial_read') THEN
    CREATE POLICY playlists_public_or_editorial_read ON public.playlists FOR SELECT USING (visibility = 'public' OR is_editorial = true OR (select auth.uid()) = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'playlist_items' AND policyname = 'playlist_items_public_read') THEN
    CREATE POLICY playlist_items_public_read ON public.playlist_items FOR SELECT USING (
      EXISTS (
        SELECT 1 FROM public.playlists p
        WHERE p.id = playlist_id
          AND (p.visibility = 'public' OR p.is_editorial = true OR p.user_id = (select auth.uid()))
      )
    );
  END IF;
END $$;

-- ============================================================================
-- 9. REFRESH PUBLIC VERIFIED VIEWS TO EXPOSE NEW COLUMNS
-- ============================================================================
CREATE OR REPLACE VIEW public.public_verified_reciters AS
SELECT
  r.id,
  r.name,
  r.slug,
  r.bio,
  r.avatar_url,
  r.banner_url,
  r.verified_badge,
  r.monthly_listeners_display,
  r.created_at,
  r.is_verified_sunni,
  r.is_creator,
  r.badge_tier_id,
  r.is_official,
  bt.slug AS badge_tier_slug,
  bt.name AS badge_tier_name,
  bt.color_hex AS badge_tier_color_hex,
  bt.label_text AS badge_tier_label_text,
  bt.tooltip_text AS badge_tier_tooltip_text,
  r.role,
  r.creator_role,
  r.country_code,
  r.monthly_listeners
FROM public.reciters r
LEFT JOIN public.badge_tiers bt
  ON bt.id = r.badge_tier_id AND bt.is_active = true
WHERE r.is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.creator_profiles cp
    WHERE cp.linked_reciter_id = r.id AND cp.is_banned = true
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD')
      AND lower(r.name) LIKE '%' || mr.pattern || '%'
  );

CREATE OR REPLACE VIEW public.public_verified_tracks AS
SELECT
  t.id,
  t.title,
  t.reciter_id,
  t.category_id,
  t.category_slug,
  t.surah_number,
  t.quran_com_reciter_id,
  t.ayah_timestamps,
  t.is_live_stream,
  t.status,
  t.genre_tags,
  t.album_or_collection,
  t.cover_url,
  t.audio_64k_url,
  t.audio_320k_url,
  t.video_480p_url,
  t.video_720p_url,
  t.duration_sec,
  t.lyrics_or_translation,
  t.is_featured,
  t.is_verified_sunni,
  t.is_verified_partner,
  t.related_book_id,
  t.created_at,
  r.name AS reciter_name,
  r.slug AS reciter_slug,
  r.avatar_url AS reciter_avatar_url,
  r.verified_badge AS reciter_verified,
  r.monthly_listeners_display AS reciter_listeners,
  c.name AS category_name,
  r.role AS reciter_role,
  r.creator_role AS reciter_creator_role,
  t.release_id,
  t.track_number,
  t.mood_tags,
  t.published_at
FROM public.tracks t
JOIN public.reciters r ON r.id = t.reciter_id
JOIN public.categories c ON c.id = t.category_id
LEFT JOIN public.creator_profiles cp ON cp.id = t.uploaded_by
WHERE t.is_quarantined = false
  AND t.is_verified_sunni = true
  AND t.status = 'live'
  AND r.is_verified_sunni = true
  AND c.is_active = true
  AND COALESCE(cp.is_banned, false) = false
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND (
        (mr.rule_type = 'BLOCK_SPEAKER' AND lower(r.name) LIKE '%' || mr.pattern || '%')
        OR (
          t.category_slug <> 'quran'
          AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
          AND (
            lower(t.title) LIKE '%' || mr.pattern || '%'
            OR lower(r.name) LIKE '%' || mr.pattern || '%'
            OR lower(t.album_or_collection) LIKE '%' || mr.pattern || '%'
          )
        )
      )
  );

GRANT SELECT ON public.releases, public.explore_tags, public.chart_snapshots, public.playlists, public.playlist_items, public.public_verified_reciters, public.public_verified_tracks TO anon, authenticated;
GRANT ALL ON public.releases, public.explore_tags, public.chart_snapshots, public.playlists, public.playlist_items, public.content_reports TO service_role;

COMMIT;
