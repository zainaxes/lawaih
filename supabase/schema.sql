-- Lawaih Production Schema: Remote Catalog, Ahl-us-Sunnah Moderation Engine,
-- pg_trgm Fuzzy Search, Remote App Config, RSS Feeds, and Takedown Reports

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. Categories (Dynamic Taxonomy)
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  gradient_colors JSONB NOT NULL DEFAULT '["#1DB954", "#121212"]'::jsonb,
  cover_icon_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Reciters / Scholars / Naat Khwans
CREATE TABLE IF NOT EXISTS public.reciters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  bio TEXT,
  avatar_url TEXT,
  banner_url TEXT,
  verified_badge BOOLEAN NOT NULL DEFAULT true,
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  monthly_listeners_display TEXT NOT NULL DEFAULT '125K monthly listeners',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.reciters ADD COLUMN IF NOT EXISTS is_verified_sunni BOOLEAN NOT NULL DEFAULT true;

-- 3. Tracks (Audio & Video Streams)
CREATE TABLE IF NOT EXISTS public.tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id TEXT UNIQUE,
  title TEXT NOT NULL,
  reciter_id UUID NOT NULL REFERENCES public.reciters(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  genre_tags TEXT[] NOT NULL DEFAULT '{}',
  album_or_collection TEXT NOT NULL DEFAULT 'Lawaih Essentials',
  cover_url TEXT,
  audio_64k_url TEXT,
  audio_320k_url TEXT,
  video_480p_url TEXT,
  video_720p_url TEXT,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  lyrics_or_translation TEXT,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  is_quarantined BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.tracks ADD COLUMN IF NOT EXISTS is_verified_sunni BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.tracks ADD COLUMN IF NOT EXISTS is_quarantined BOOLEAN NOT NULL DEFAULT false;

-- 4. Home Sections (Remote Over-The-Air Home Feed Layout)
CREATE TABLE IF NOT EXISTS public.home_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  subtitle TEXT,
  section_type TEXT NOT NULL CHECK (section_type IN ('carousel', 'grid', 'hero_banner')),
  filter_query JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Remote Dynamic Moderation Rules (Zero Hardcoding in App Binary)
CREATE TABLE IF NOT EXISTS public.moderation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_type TEXT NOT NULL CHECK (rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG', 'ALLOW_SPEAKER')),
  pattern TEXT NOT NULL,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (rule_type, pattern)
);

-- 6. Remote Open Sunni RSS Feeds
CREATE TABLE IF NOT EXISTS public.remote_rss_feeds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  feed_url TEXT NOT NULL UNIQUE,
  default_category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Remote App Control & Seasonal Config
CREATE TABLE IF NOT EXISTS public.remote_app_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  announcement_banner TEXT,
  seasonal_theme TEXT NOT NULL DEFAULT 'default',
  featured_collection_id TEXT,
  contact_email TEXT NOT NULL DEFAULT 'support@zainaxes.com',
  r2_manifest_url TEXT,
  store_update_url TEXT NOT NULL DEFAULT 'https://store.zainaxes.com/api/check-update?id=app.lawaih.streaming&platform=android',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Rights-Holder Takedown & User Report Workflow
CREATE TABLE IF NOT EXISTS public.content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID REFERENCES public.tracks(id) ON DELETE SET NULL,
  track_title TEXT,
  reason TEXT NOT NULL,
  details TEXT,
  reporter_email TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Performance & pg_trgm Fuzzy Search Indexes
CREATE INDEX IF NOT EXISTS idx_tracks_category ON public.tracks(category_id);
CREATE INDEX IF NOT EXISTS idx_tracks_reciter ON public.tracks(reciter_id);
CREATE INDEX IF NOT EXISTS idx_tracks_featured ON public.tracks(is_featured) WHERE is_featured = true;
CREATE INDEX IF NOT EXISTS idx_tracks_created_at ON public.tracks(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_active_sunni ON public.tracks(is_quarantined, is_verified_sunni);
CREATE INDEX IF NOT EXISTS idx_tracks_title_trgm ON public.tracks USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_tracks_album_trgm ON public.tracks USING gin (album_or_collection gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_reciters_name_trgm ON public.reciters USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_categories_sort ON public.categories(sort_order) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_home_sections_sort ON public.home_sections(sort_order) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_moderation_active ON public.moderation_rules(rule_type, is_active);

-- Enable Row Level Security
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reciters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.home_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remote_rss_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remote_app_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read categories" ON public.categories;
CREATE POLICY "Public read categories" ON public.categories FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Public read reciters" ON public.reciters;
CREATE POLICY "Public read reciters" ON public.reciters FOR SELECT USING (true);

-- Checkpoint B (Database RLS): Never return quarantined tracks or tracks matching active BLOCK rules
DROP POLICY IF EXISTS "Public read tracks" ON public.tracks;
CREATE POLICY "Public read tracks" ON public.tracks FOR SELECT USING (
  is_quarantined = false
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
      AND (
        lower(tracks.title) LIKE '%' || mr.pattern || '%'
        OR lower(tracks.album_or_collection) LIKE '%' || mr.pattern || '%'
        OR lower(array_to_string(tracks.genre_tags, ' ')) LIKE '%' || mr.pattern || '%'
      )
  )
);

DROP POLICY IF EXISTS "Public read home_sections" ON public.home_sections;
CREATE POLICY "Public read home_sections" ON public.home_sections FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Public read moderation_rules" ON public.moderation_rules;
CREATE POLICY "Public read moderation_rules" ON public.moderation_rules FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Public read remote_rss_feeds" ON public.remote_rss_feeds;
CREATE POLICY "Public read remote_rss_feeds" ON public.remote_rss_feeds FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Public read remote_app_config" ON public.remote_app_config;
CREATE POLICY "Public read remote_app_config" ON public.remote_app_config FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public insert content_reports" ON public.content_reports;
CREATE POLICY "Public insert content_reports" ON public.content_reports FOR INSERT WITH CHECK (true);

-- Explicit PostgREST Grants
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.categories, public.reciters, public.tracks, public.home_sections, public.moderation_rules, public.remote_rss_feeds, public.remote_app_config TO anon, authenticated;
GRANT INSERT ON public.content_reports TO anon, authenticated;
GRANT ALL ON public.categories, public.reciters, public.tracks, public.home_sections, public.moderation_rules, public.remote_rss_feeds, public.remote_app_config, public.content_reports TO service_role;

-- Checkpoint B Paginated Fuzzy Search RPC (limit 30)
CREATE OR REPLACE FUNCTION public.search_tracks_paginated(
  p_query TEXT DEFAULT '',
  p_category_slug TEXT DEFAULT NULL,
  p_reciter_id UUID DEFAULT NULL,
  p_limit INTEGER DEFAULT 30,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  title TEXT,
  reciter_id UUID,
  category_id UUID,
  genre_tags TEXT[],
  album_or_collection TEXT,
  cover_url TEXT,
  audio_64k_url TEXT,
  audio_320k_url TEXT,
  video_480p_url TEXT,
  video_720p_url TEXT,
  duration_sec INTEGER,
  lyrics_or_translation TEXT,
  is_featured BOOLEAN,
  is_verified_sunni BOOLEAN,
  created_at TIMESTAMPTZ,
  reciter_name TEXT,
  reciter_slug TEXT,
  reciter_avatar_url TEXT,
  reciter_verified BOOLEAN,
  category_name TEXT,
  category_slug TEXT
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    t.id,
    t.title,
    t.reciter_id,
    t.category_id,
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
    t.created_at,
    r.name AS reciter_name,
    r.slug AS reciter_slug,
    r.avatar_url AS reciter_avatar_url,
    r.verified_badge AS reciter_verified,
    c.name AS category_name,
    c.slug AS category_slug
  FROM public.tracks t
  JOIN public.reciters r ON r.id = t.reciter_id
  JOIN public.categories c ON c.id = t.category_id
  WHERE t.is_quarantined = false
    AND c.is_active = true
    AND (p_category_slug IS NULL OR p_category_slug = 'all' OR c.slug = p_category_slug)
    AND (p_reciter_id IS NULL OR t.reciter_id = p_reciter_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.moderation_rules mr
      WHERE mr.is_active = true
        AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
        AND (
          lower(t.title) LIKE '%' || mr.pattern || '%'
          OR lower(r.name) LIKE '%' || mr.pattern || '%'
          OR lower(t.album_or_collection) LIKE '%' || mr.pattern || '%'
        )
    )
    AND (
      coalesce(trim(p_query), '') = ''
      OR t.title ILIKE '%' || trim(p_query) || '%'
      OR t.album_or_collection ILIKE '%' || trim(p_query) || '%'
      OR r.name ILIKE '%' || trim(p_query) || '%'
      OR similarity(t.title, trim(p_query)) > 0.18
      OR similarity(r.name, trim(p_query)) > 0.22
    )
  ORDER BY
    CASE WHEN coalesce(trim(p_query), '') = '' THEN 0
         ELSE greatest(similarity(t.title, trim(p_query)), similarity(r.name, trim(p_query)))
    END DESC,
    t.is_featured DESC,
    t.created_at DESC
  LIMIT greatest(1, least(p_limit, 100))
  OFFSET greatest(0, p_offset);
$$;

GRANT EXECUTE ON FUNCTION public.search_tracks_paginated(TEXT, TEXT, UUID, INTEGER, INTEGER) TO anon, authenticated;

-- Seed Categories
INSERT INTO public.categories (name, slug, gradient_colors, sort_order, is_active)
VALUES
  ('Quran Tilawat', 'quran-tilawat', '["#0D6E4C", "#062E20"]', 1, true),
  ('Naat Sharif', 'naat-sharif', '["#1E5F74", "#0B2530"]', 2, true),
  ('Hamd', 'hamd', '["#8C5E14", "#2E1E04"]', 3, true),
  ('Vocals-Only Nasheed', 'vocals-only-nasheed', '["#2C4A3E", "#0F1B16"]', 4, true),
  ('Manqabat', 'manqabat', '["#4A356B", "#1A1128"]', 5, true),
  ('Bayan & Lectures', 'bayan-lectures', '["#7A3E26", "#2B140B"]', 6, true),
  ('Morning & Evening Azkar', 'morning-evening-azkar', '["#1C4E63", "#091B24"]', 7, true)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  gradient_colors = EXCLUDED.gradient_colors,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active;

-- Seed Home Sections
INSERT INTO public.home_sections (id, title, subtitle, section_type, filter_query, sort_order, is_active)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'Jummah Mubarak Reflections', 'Peaceful recitations & heart-softening reminders', 'hero_banner', '{"featured": true, "limit": 6}', 1, true),
  ('11111111-1111-4111-8111-111111111102', 'Complete Quran Recitations', 'Crystal-clear Tilawat from renowned Qaris', 'carousel', '{"category_slug": "quran-tilawat", "limit": 12}', 2, true),
  ('11111111-1111-4111-8111-111111111103', 'Soulful Naat & Hamd', 'Devotional poetry in praise of Allah & the Prophet (SAW)', 'carousel', '{"category_slugs": ["naat-sharif", "hamd"], "limit": 12}', 3, true),
  ('11111111-1111-4111-8111-111111111104', 'Vocals-Only Nasheeds', '100% instrument-free acapella harmonies', 'grid', '{"category_slug": "vocals-only-nasheed", "limit": 8}', 4, true),
  ('11111111-1111-4111-8111-111111111105', 'Ahl-us-Sunnah Bayans & Tafsir', 'Verified Traditional Sunni scholarship', 'carousel', '{"category_slug": "bayan-lectures", "limit": 12}', 5, true),
  ('11111111-1111-4111-8111-111111111106', 'Daily Azkar & Manqabat', 'Morning, evening, and devotional supplications', 'carousel', '{"category_slugs": ["morning-evening-azkar", "manqabat"], "limit": 12}', 6, true)
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  subtitle = EXCLUDED.subtitle,
  section_type = EXCLUDED.section_type,
  filter_query = EXCLUDED.filter_query,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active;

-- Seed Remote App Config
INSERT INTO public.remote_app_config (
  id,
  announcement_banner,
  seasonal_theme,
  contact_email,
  store_update_url
)
VALUES (
  'default',
  '100% Free · Zero Ads · Verified Ahl-us-Sunnah & Halal Audio/Video',
  'emerald',
  'support@zainaxes.com',
  'https://store.zainaxes.com/api/check-update?id=app.lawaih.streaming&platform=android'
)
ON CONFLICT (id) DO UPDATE SET
  announcement_banner = EXCLUDED.announcement_banner,
  seasonal_theme = EXCLUDED.seasonal_theme,
  store_update_url = EXCLUDED.store_update_url;

-- Seed Moderation Rules: Strict Exclusion (Deobandi, Wahhabi/Salafi, Shia, Qadiani, Musical Instruments)
INSERT INTO public.moderation_rules (rule_type, pattern, notes)
VALUES
  -- Deobandi / Tableeghi / Nadwi
  ('BLOCK_SPEAKER', 'tariq jameel', 'Deobandi/Tableeghi'),
  ('BLOCK_SPEAKER', 'tariq jamil', 'Deobandi/Tableeghi'),
  ('BLOCK_SPEAKER', 'maulana tariq', 'Deobandi/Tableeghi'),
  ('BLOCK_SPEAKER', 'taqi usmani', 'Deobandi'),
  ('BLOCK_SPEAKER', 'mufti taqi', 'Deobandi'),
  ('BLOCK_SPEAKER', 'rafi usmani', 'Deobandi'),
  ('BLOCK_SPEAKER', 'zulfiqar ahmad naqshbandi', 'Deobandi'),
  ('BLOCK_SPEAKER', 'peer zulfiqar', 'Deobandi'),
  ('BLOCK_SPEAKER', 'tariq masood', 'Deobandi'),
  ('BLOCK_SPEAKER', 'mufti tariq masood', 'Deobandi'),
  ('BLOCK_SPEAKER', 'ashraf ali thanvi', 'Deobandi'),
  ('BLOCK_SPEAKER', 'rashid ahmad gangohi', 'Deobandi'),
  ('BLOCK_SPEAKER', 'qasim nanautavi', 'Deobandi'),
  ('BLOCK_SPEAKER', 'zakariyya kandhlawi', 'Deobandi'),
  ('BLOCK_SPEAKER', 'ilyas kandhlawi', 'Deobandi'),
  ('BLOCK_SPEAKER', 'abul hasan ali nadwi', 'Nadwi/Deobandi'),
  ('BLOCK_SPEAKER', 'manzoor nomani', 'Deobandi'),
  ('BLOCK_SPEAKER', 'saeed ahmad palanpuri', 'Deobandi'),
  ('BLOCK_SPEAKER', 'ehsanullah', 'Deobandi'),
  ('BLOCK_SPEAKER', 'abdul sattar', 'Deobandi'),
  ('BLOCK_SPEAKER', 'maulana saad', 'Tableeghi'),
  ('BLOCK_KEYWORD', 'fazail-e-amaal', 'Tableeghi'),
  ('BLOCK_KEYWORD', 'tablighi jamaat', 'Tableeghi'),
  ('BLOCK_KEYWORD', 'tableeghi', 'Tableeghi'),
  ('BLOCK_KEYWORD', 'darul uloom deoband', 'Deobandi'),
  ('BLOCK_KEYWORD', 'jamia binoria', 'Deobandi'),
  ('BLOCK_KEYWORD', 'kandhlawi', 'Deobandi'),
  ('BLOCK_KEYWORD', 'gangohi', 'Deobandi'),
  ('BLOCK_KEYWORD', 'thanvi', 'Deobandi'),
  ('BLOCK_KEYWORD', 'nanautavi', 'Deobandi'),

  -- Wahhabi / Salafi / Ahl-e-Hadith / Modernist
  ('BLOCK_SPEAKER', 'mufti menk', 'Salafi/Modernist'),
  ('BLOCK_SPEAKER', 'ismail menk', 'Salafi/Modernist'),
  ('BLOCK_SPEAKER', 'zakir naik', 'Salafi/Ahl-e-Hadith'),
  ('BLOCK_SPEAKER', 'dr zakir naik', 'Salafi/Ahl-e-Hadith'),
  ('BLOCK_SPEAKER', 'assim al hakeem', 'Salafi'),
  ('BLOCK_SPEAKER', 'assim al-hakeem', 'Salafi'),
  ('BLOCK_SPEAKER', 'bilal philips', 'Salafi'),
  ('BLOCK_SPEAKER', 'abu usamah', 'Salafi'),
  ('BLOCK_SPEAKER', 'yasir qadhi', 'Salafi/Modernist'),
  ('BLOCK_SPEAKER', 'nouman ali khan', 'Modernist'),
  ('BLOCK_SPEAKER', 'omar suleiman', 'Modernist'),
  ('BLOCK_SPEAKER', 'muhammad bin abdul wahhab', 'Wahhabi'),
  ('BLOCK_SPEAKER', 'ibn taymiyyah', 'Non-Sunni theological corpus'),
  ('BLOCK_SPEAKER', 'ibn qayyim', 'Non-Sunni theological corpus'),
  ('BLOCK_SPEAKER', 'nasiruddin albani', 'Salafi'),
  ('BLOCK_SPEAKER', 'albani', 'Salafi'),
  ('BLOCK_SPEAKER', 'ibn baz', 'Wahhabi/Salafi'),
  ('BLOCK_SPEAKER', 'uthaymeen', 'Wahhabi/Salafi'),
  ('BLOCK_SPEAKER', 'salih al-fawzan', 'Wahhabi/Salafi'),
  ('BLOCK_SPEAKER', 'fawzan', 'Wahhabi/Salafi'),
  ('BLOCK_SPEAKER', 'tauseef ur rehman', 'Ahl-e-Hadith'),
  ('BLOCK_SPEAKER', 'meraj rabbani', 'Ahl-e-Hadith'),
  ('BLOCK_SPEAKER', 'jarjees ansari', 'Ahl-e-Hadith'),
  ('BLOCK_SPEAKER', 'zubair ali zai', 'Ahl-e-Hadith'),
  ('BLOCK_SPEAKER', 'ehsan elahi zaheer', 'Ahl-e-Hadith'),
  ('BLOCK_SPEAKER', 'dr israr ahmad', 'Tanzeem-e-Islami'),
  ('BLOCK_SPEAKER', 'israr ahmed', 'Tanzeem-e-Islami'),
  ('BLOCK_SPEAKER', 'abul ala maududi', 'Jamaat-e-Islami'),
  ('BLOCK_SPEAKER', 'maududi', 'Jamaat-e-Islami'),
  ('BLOCK_SPEAKER', 'javed ahmad ghamidi', 'Modernist'),
  ('BLOCK_SPEAKER', 'ghamidi', 'Modernist'),
  ('BLOCK_SPEAKER', 'engineer muhammad ali mirza', 'Sectarian/Modernist'),
  ('BLOCK_SPEAKER', 'muhammad ali mirza', 'Sectarian/Modernist'),
  ('BLOCK_KEYWORD', 'bayyinah', 'Modernist'),
  ('BLOCK_KEYWORD', 'yaqeen institute', 'Modernist'),
  ('BLOCK_KEYWORD', 'tanzeem-e-islami', 'Non-Sunni'),
  ('BLOCK_KEYWORD', 'jamaat-e-islami', 'Non-Sunni'),
  ('BLOCK_KEYWORD', 'peace tv', 'Salafi'),
  ('BLOCK_KEYWORD', 'huda tv', 'Salafi'),
  ('BLOCK_KEYWORD', 'islamqa', 'Salafi'),
  ('BLOCK_KEYWORD', 'salafi', 'Salafi'),
  ('BLOCK_KEYWORD', 'wahhabi', 'Wahhabi'),
  ('BLOCK_KEYWORD', 'ahl-e-hadith', 'Ahl-e-Hadith'),
  ('BLOCK_KEYWORD', 'ahle hadees', 'Ahl-e-Hadith'),
  ('BLOCK_KEYWORD', 'ghair muqallid', 'Ghair Muqallid'),

  -- Shia Speakers & Entities
  ('BLOCK_SPEAKER', 'ammar nakshawani', 'Shia'),
  ('BLOCK_SPEAKER', 'sayed ammar', 'Shia'),
  ('BLOCK_SPEAKER', 'hassan allahyari', 'Shia'),
  ('BLOCK_SPEAKER', 'jawad naqvi', 'Shia'),
  ('BLOCK_SPEAKER', 'syed jawad naqvi', 'Shia'),
  ('BLOCK_SPEAKER', 'talib jauhari', 'Shia'),
  ('BLOCK_SPEAKER', 'allama talib jauhari', 'Shia'),
  ('BLOCK_SPEAKER', 'zameer akhtar naqvi', 'Shia'),
  ('BLOCK_SPEAKER', 'ali raza rizvi', 'Shia'),
  ('BLOCK_SPEAKER', 'sadiq hasan', 'Shia'),
  ('BLOCK_SPEAKER', 'mirza athar', 'Shia'),
  ('BLOCK_SPEAKER', 'kalbe sadiq', 'Shia'),
  ('BLOCK_SPEAKER', 'kalbe jawad', 'Shia'),
  ('BLOCK_SPEAKER', 'irfan haider abidi', 'Shia'),
  ('BLOCK_SPEAKER', 'asif raza alvi', 'Shia'),
  ('BLOCK_SPEAKER', 'shahanshah hussain naqvi', 'Shia'),
  ('BLOCK_SPEAKER', 'khomeini', 'Shia'),
  ('BLOCK_SPEAKER', 'khamenei', 'Shia'),
  ('BLOCK_SPEAKER', 'sistani', 'Shia'),
  ('BLOCK_SPEAKER', 'shirazi', 'Shia'),
  ('BLOCK_KEYWORD', 'majlis', 'Shia Majlis'),
  ('BLOCK_KEYWORD', 'noha', 'Shia Noha'),
  ('BLOCK_KEYWORD', 'soz', 'Shia Soz'),
  ('BLOCK_KEYWORD', 'marsiya', 'Shia Marsiya'),
  ('BLOCK_KEYWORD', 'matam', 'Shia Matam'),
  ('BLOCK_KEYWORD', 'ithna ashari', 'Shia'),
  ('BLOCK_KEYWORD', 'jaffaria', 'Shia'),
  ('BLOCK_KEYWORD', 'qadiani', 'Qadiani/Ahmadi'),
  ('BLOCK_KEYWORD', 'ahmadiyya', 'Qadiani/Ahmadi'),
  ('BLOCK_KEYWORD', 'mirza ghulam ahmad', 'Qadiani/Ahmadi'),

  -- Musical Instruments Guardrail
  ('BLOCK_KEYWORD', 'instrumental', 'Musical instruments'),
  ('BLOCK_KEYWORD', 'remix', 'Musical remix'),
  ('BLOCK_KEYWORD', 'dj ', 'DJ/Music'),
  ('BLOCK_KEYWORD', 'karaoke', 'Music'),
  ('BLOCK_KEYWORD', 'guitar', 'Musical instrument'),
  ('BLOCK_KEYWORD', 'piano', 'Musical instrument'),

  -- Verified Ahl-us-Sunnah wal-Jama'ah Allowlist (Scholars, Tafsirs & Naat Khwans)
  ('ALLOW_SPEAKER', 'ahmad raza khan', 'Imam Ahmad Raza Khan (Ala Hazrat)'),
  ('ALLOW_SPEAKER', 'ala hazrat', 'Imam Ahmad Raza Khan'),
  ('ALLOW_SPEAKER', 'akhtar raza khan', 'Mufti Akhtar Raza Khan (Azhari Miya)'),
  ('ALLOW_SPEAKER', 'azhari miya', 'Mufti Akhtar Raza Khan'),
  ('ALLOW_SPEAKER', 'arshadul qadri', 'Allama Arshadul Qadri'),
  ('ALLOW_SPEAKER', 'shah ahmad noorani', 'Allama Shah Ahmad Noorani'),
  ('ALLOW_SPEAKER', 'pir saqib shaami', 'Pir Saqib Shaami'),
  ('ALLOW_SPEAKER', 'saqib shami', 'Pir Saqib Shaami'),
  ('ALLOW_SPEAKER', 'mufti muhammad akmal', 'Mufti Muhammad Akmal'),
  ('ALLOW_SPEAKER', 'mufti akmal', 'Mufti Muhammad Akmal'),
  ('ALLOW_SPEAKER', 'muneeb-ur-rehman', 'Mufti Muneeb-ur-Rehman'),
  ('ALLOW_SPEAKER', 'kokab noorani', 'Allama Kokab Noorani Okarvi'),
  ('ALLOW_SPEAKER', 'shafee okarvi', 'Allama Shafee Okarvi'),
  ('ALLOW_SPEAKER', 'naseer-ud-din naseer', 'Pir Syed Naseer-ud-Din Naseer'),
  ('ALLOW_SPEAKER', 'naseer ud din naseer', 'Pir Syed Naseer-ud-Din Naseer'),
  ('ALLOW_SPEAKER', 'alauddin siddiqui', 'Allama Pir Alauddin Siddiqui'),
  ('ALLOW_SPEAKER', 'hanif qureshi', 'Mufti Hanif Qureshi'),
  ('ALLOW_SPEAKER', 'farooq khan razvi', 'Allama Farooq Khan Razvi'),
  ('ALLOW_SPEAKER', 'ashraf asif jalali', 'Mufti Ashraf Asif Jalali'),
  ('ALLOW_SPEAKER', 'khadim hussain rizvi', 'Allama Khadim Hussain Rizvi'),
  ('ALLOW_SPEAKER', 'saad hussain rizvi', 'Allama Saad Hussain Rizvi'),
  ('ALLOW_SPEAKER', 'hashmi miya', 'Sayyid Hashmi Miya'),
  ('ALLOW_SPEAKER', 'salman azhari', 'Mufti Salman Azhari'),
  ('ALLOW_SPEAKER', 'abdul mustafa azami', 'Allama Abdul Mustafa Azami'),
  ('ALLOW_SPEAKER', 'irfan shah mashhadi', 'Syed Irfan Shah Mashhadi'),
  ('ALLOW_SPEAKER', 'zia-ul-mustafa', 'Pir Zia-ul-Mustafa Qadri'),
  ('ALLOW_SPEAKER', 'kanz-ul-iman', 'Tafsir Kanz-ul-Iman'),
  ('ALLOW_SPEAKER', 'kanz ul iman', 'Tafsir Kanz-ul-Iman'),
  ('ALLOW_SPEAKER', 'khazain-ul-irfan', 'Tafsir Khazain-ul-Irfan'),
  ('ALLOW_SPEAKER', 'noor-ul-irfan', 'Tafsir Noor-ul-Irfan'),
  ('ALLOW_SPEAKER', 'sirat-ul-jinan', 'Tafsir Sirat-ul-Jinan'),
  ('ALLOW_SPEAKER', 'sirat ul jinan', 'Tafsir Sirat-ul-Jinan'),
  ('ALLOW_SPEAKER', 'owais raza qadri', 'Owais Raza Qadri'),
  ('ALLOW_SPEAKER', 'qari shahid mahmood', 'Qari Shahid Mahmood'),
  ('ALLOW_SPEAKER', 'siddiq ismail', 'Siddiq Ismail'),
  ('ALLOW_SPEAKER', 'faslon ko takalluf', 'Classic Sunni Naat'),
  ('ALLOW_SPEAKER', 'hafiz tahir qadri', 'Hafiz Tahir Qadri'),
  ('ALLOW_SPEAKER', 'ilyas qadri', 'Maulana Ilyas Qadri')
ON CONFLICT (rule_type, pattern) DO UPDATE SET
  notes = EXCLUDED.notes,
  is_active = true;


-- ============================================================================
-- SUNNI DIGITAL BOOKS MODULE (AUTHORS, BOOKS, AND VERIFIED PUBLIC VIEWS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.authors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  era TEXT NOT NULL DEFAULT 'Classical' CHECK (era IN ('Classical', 'Modern')),
  bio TEXT,
  avatar_url TEXT,
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id TEXT UNIQUE,
  title TEXT NOT NULL,
  author_id UUID NOT NULL REFERENCES public.authors(id) ON DELETE CASCADE,
  language TEXT NOT NULL DEFAULT 'Urdu',
  category TEXT NOT NULL DEFAULT 'Aqidah & Kalam',
  cover_url TEXT,
  pdf_url TEXT NOT NULL,
  epub_or_text_url TEXT,
  page_count INTEGER NOT NULL DEFAULT 0,
  file_size_mb NUMERIC(8,2) NOT NULL DEFAULT 0,
  description TEXT,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  is_quarantined BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_books_author ON public.books(author_id);
CREATE INDEX IF NOT EXISTS idx_books_language ON public.books(language);
CREATE INDEX IF NOT EXISTS idx_books_category ON public.books(category);
CREATE INDEX IF NOT EXISTS idx_books_title_trgm ON public.books USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_authors_name_trgm ON public.authors USING gin (name gin_trgm_ops);

ALTER TABLE public.authors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read authors" ON public.authors;
CREATE POLICY "Public read authors" ON public.authors FOR SELECT USING (is_verified_sunni = true);

DROP POLICY IF EXISTS "Public read books" ON public.books;
CREATE POLICY "Public read books" ON public.books FOR SELECT USING (
  is_quarantined = false
  AND is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
      AND (
        lower(books.title) LIKE '%' || mr.pattern || '%'
        OR lower(coalesce(books.description, '')) LIKE '%' || mr.pattern || '%'
      )
  )
);

-- Layer 2: Database View Guard (Frontend queries these verified views)
CREATE OR REPLACE VIEW public.public_verified_reciters AS
SELECT r.*
FROM public.reciters r
WHERE NOT EXISTS (
  SELECT 1 FROM public.moderation_rules mr
  WHERE mr.is_active = true
    AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD')
    AND lower(r.name) LIKE '%' || mr.pattern || '%'
);

CREATE OR REPLACE VIEW public.public_verified_tracks AS
SELECT
  t.*,
  r.name AS reciter_name,
  r.slug AS reciter_slug,
  r.avatar_url AS reciter_avatar_url,
  r.verified_badge AS reciter_verified,
  r.monthly_listeners_display AS reciter_listeners,
  c.name AS category_name,
  c.slug AS category_slug
FROM public.tracks t
JOIN public.reciters r ON r.id = t.reciter_id
JOIN public.categories c ON c.id = t.category_id
WHERE t.is_quarantined = false
  AND c.is_active = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
      AND (
        lower(t.title) LIKE '%' || mr.pattern || '%'
        OR lower(r.name) LIKE '%' || mr.pattern || '%'
        OR lower(t.album_or_collection) LIKE '%' || mr.pattern || '%'
      )
  );

CREATE OR REPLACE VIEW public.public_verified_authors AS
SELECT a.*
FROM public.authors a
WHERE a.is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD')
      AND lower(a.name) LIKE '%' || mr.pattern || '%'
  );

CREATE OR REPLACE VIEW public.public_verified_books AS
SELECT
  b.*,
  a.name AS author_name,
  a.slug AS author_slug,
  a.era AS author_era,
  a.avatar_url AS author_avatar_url
FROM public.books b
JOIN public.authors a ON a.id = b.author_id
WHERE b.is_quarantined = false
  AND b.is_verified_sunni = true
  AND a.is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
      AND (
        lower(b.title) LIKE '%' || mr.pattern || '%'
        OR lower(a.name) LIKE '%' || mr.pattern || '%'
        OR lower(coalesce(b.description, '')) LIKE '%' || mr.pattern || '%'
      )
  );

GRANT SELECT ON public.authors, public.books, public.public_verified_tracks, public.public_verified_reciters, public.public_verified_books, public.public_verified_authors TO anon, authenticated;
GRANT ALL ON public.authors, public.books TO service_role;

-- Update store URL to com.zainaxes.lawaih
UPDATE public.remote_app_config
SET store_update_url = 'https://store.zainaxes.com/api/check-update?id=com.zainaxes.lawaih&platform=android',
    updated_at = now()
WHERE id = 'default';

-- Additional Book Blocklist & Classical/Modern Sunni Scholar Allowlist
INSERT INTO public.moderation_rules (rule_type, pattern, notes)
VALUES
  ('BLOCK_KEYWORD', 'tafheem-ul-quran', 'Maududi Tafsir'),
  ('BLOCK_KEYWORD', 'tafhim al quran', 'Maududi Tafsir'),
  ('BLOCK_KEYWORD', 'maariful quran', 'Deobandi Tafsir'),
  ('BLOCK_KEYWORD', 'maarif ul quran', 'Deobandi Tafsir'),
  ('BLOCK_KEYWORD', 'bayaan-ul-quran', 'Deobandi/Israr Tafsir'),
  ('BLOCK_KEYWORD', 'bayan ul quran', 'Deobandi/Israr Tafsir'),
  ('BLOCK_KEYWORD', 'bahishti zewar', 'Deobandi'),
  ('BLOCK_KEYWORD', 'taqwiyatul iman', 'Wahhabi/Deobandi'),
  ('BLOCK_KEYWORD', 'kitab al-tawhid', 'Muhammad bin Abdul Wahhab'),
  ('BLOCK_KEYWORD', 'kitab ut tawheed', 'Muhammad bin Abdul Wahhab'),

  ('ALLOW_SPEAKER', 'imam al-ghazali', 'Hujjat al-Islam Imam al-Ghazali'),
  ('ALLOW_SPEAKER', 'al-ghazali', 'Imam al-Ghazali'),
  ('ALLOW_SPEAKER', 'ghazali', 'Imam al-Ghazali'),
  ('ALLOW_SPEAKER', 'imam al-nawawi', 'Imam al-Nawawi'),
  ('ALLOW_SPEAKER', 'nawawi', 'Imam al-Nawawi'),
  ('ALLOW_SPEAKER', 'imam al-suyuti', 'Imam Jalal al-Din al-Suyuti'),
  ('ALLOW_SPEAKER', 'suyuti', 'Imam al-Suyuti'),
  ('ALLOW_SPEAKER', 'abd al-qadir al-jilani', 'Ghaus-e-Azam Shaykh Abd al-Qadir al-Jilani'),
  ('ALLOW_SPEAKER', 'abdul qadir jilani', 'Shaykh Abd al-Qadir al-Jilani'),
  ('ALLOW_SPEAKER', 'jami', 'Maulana Abd al-Rahman Jami'),
  ('ALLOW_SPEAKER', 'amjad ali aazmi', 'Sadr-ush-Shariah Mufti Amjad Ali Aazmi'),
  ('ALLOW_SPEAKER', 'bahar-e-shariat', 'Bahar-e-Shariat'),
  ('ALLOW_SPEAKER', 'bahar e shariat', 'Bahar-e-Shariat'),
  ('ALLOW_SPEAKER', 'karam shah al-azhari', 'Pir Karam Shah al-Azhari'),
  ('ALLOW_SPEAKER', 'zia-ul-quran', 'Tafsir Zia-ul-Quran'),
  ('ALLOW_SPEAKER', 'zia ul quran', 'Tafsir Zia-ul-Quran'),
  ('ALLOW_SPEAKER', 'ahmad yar khan naeemi', 'Hakim-ul-Ummat Mufti Ahmad Yar Khan Naeemi'),
  ('ALLOW_SPEAKER', 'ghulam rasool saeedi', 'Allama Ghulam Rasool Saeedi'),
  ('ALLOW_SPEAKER', 'tibyan-ul-quran', 'Tafsir Tibyan-ul-Quran'),
  ('ALLOW_SPEAKER', 'tibyan ul quran', 'Tafsir Tibyan-ul-Quran'),
  ('ALLOW_SPEAKER', 'fatawa razawiyya', 'Imam Ahmad Raza Khan'),
  ('ALLOW_SPEAKER', 'fatawa razvia', 'Imam Ahmad Raza Khan'),
  ('ALLOW_SPEAKER', 'ihya ulum', 'Imam al-Ghazali'),
  ('ALLOW_SPEAKER', 'riyad as-salihin', 'Imam al-Nawawi'),
  ('ALLOW_SPEAKER', 'riyadus saliheen', 'Imam al-Nawawi'),
  ('ALLOW_SPEAKER', 'dalail al-khayrat', 'Imam al-Jazuli'),
  ('ALLOW_SPEAKER', 'nafahat al-uns', 'Maulana Jami'),
  ('ALLOW_SPEAKER', 'lawaih', 'Maulana Jami'),
  ('ALLOW_SPEAKER', 'al-malfuz', 'Imam Ahmad Raza Khan'),
  ('ALLOW_SPEAKER', 'hadaeq-e-bakhshish', 'Imam Ahmad Raza Khan'),
  ('ALLOW_SPEAKER', 'hadaiq e bakhshish', 'Imam Ahmad Raza Khan')
ON CONFLICT (rule_type, pattern) DO UPDATE SET
  notes = EXCLUDED.notes,
  is_active = true;


-- ============================================================================
-- LIVE STREAMS, AUDIO-BOOK LINKING & PARTNER VERIFICATION
-- ============================================================================

ALTER TABLE public.tracks ADD COLUMN IF NOT EXISTS related_book_id UUID REFERENCES public.books(id) ON DELETE SET NULL;
ALTER TABLE public.tracks ADD COLUMN IF NOT EXISTS is_verified_partner BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS related_track_id UUID REFERENCES public.tracks(id) ON DELETE SET NULL;
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS is_verified_partner BOOLEAN NOT NULL DEFAULT false;

-- Recreate public_verified_tracks to include related_book_id and is_verified_partner
DROP VIEW IF EXISTS public.public_verified_tracks;
CREATE VIEW public.public_verified_tracks AS
SELECT
  t.*,
  r.name AS reciter_name,
  r.slug AS reciter_slug,
  r.avatar_url AS reciter_avatar_url,
  r.verified_badge AS reciter_verified,
  r.monthly_listeners_display AS reciter_listeners,
  c.name AS category_name,
  c.slug AS category_slug
FROM public.tracks t
JOIN public.reciters r ON r.id = t.reciter_id
JOIN public.categories c ON c.id = t.category_id
WHERE t.is_quarantined = false
  AND c.is_active = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
      AND (
        lower(t.title) LIKE '%' || mr.pattern || '%'
        OR lower(r.name) LIKE '%' || mr.pattern || '%'
        OR lower(t.album_or_collection) LIKE '%' || mr.pattern || '%'
      )
  );

DROP VIEW IF EXISTS public.public_verified_books;
CREATE VIEW public.public_verified_books AS
SELECT
  b.*,
  a.name AS author_name,
  a.slug AS author_slug,
  a.era AS author_era,
  a.avatar_url AS author_avatar_url
FROM public.books b
JOIN public.authors a ON a.id = b.author_id
WHERE b.is_quarantined = false
  AND b.is_verified_sunni = true
  AND a.is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD', 'BLOCK_SOURCE_TAG')
      AND (
        lower(b.title) LIKE '%' || mr.pattern || '%'
        OR lower(a.name) LIKE '%' || mr.pattern || '%'
        OR lower(coalesce(b.description, '')) LIKE '%' || mr.pattern || '%'
      )
  );

-- 24/7 Live Sunni Islamic Radio & Haramain Streams
CREATE TABLE IF NOT EXISTS public.live_streams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT,
  stream_url TEXT NOT NULL,
  cover_url TEXT,
  category TEXT NOT NULL DEFAULT 'Quran Live',
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read live_streams" ON public.live_streams;
CREATE POLICY "Public read live_streams" ON public.live_streams FOR SELECT USING (is_active = true AND is_verified_sunni = true);

CREATE OR REPLACE VIEW public.public_verified_live_streams AS
SELECT *
FROM public.live_streams
WHERE is_active = true AND is_verified_sunni = true
ORDER BY sort_order ASC;

GRANT SELECT ON public.live_streams, public.public_verified_live_streams, public.public_verified_tracks, public.public_verified_books TO anon, authenticated;
GRANT ALL ON public.live_streams TO service_role;

INSERT INTO public.live_streams (slug, title, subtitle, stream_url, cover_url, category, is_verified_sunni, is_active, sort_order)
VALUES
  (
    'makkah-haram-quran',
    'Makkah Haram Live Quran',
    '24/7 Tilawat from Masjid al-Haram',
    'https://stream.radiojar.com/8s5u5tpdtwzuv',
    'https://images.unsplash.com/photo-1591604129939-f1efa4d9f7fa?auto=format&fit=crop&w=800&q=80',
    'Haramain Live',
    true,
    true,
    1
  ),
  (
    'madinah-tilawat-radio',
    'Madinah Munawwarah Tilawat',
    '24/7 Continuous Quran Recitation',
    'https://qurango.net/radio/tarateel',
    'https://images.unsplash.com/photo-1564769625905-50e93615e769?auto=format&fit=crop&w=800&q=80',
    'Haramain Live',
    true,
    true,
    2
  ),
  (
    'alafasy-quran-radio',
    'Sheikh Mishary Alafasy Radio',
    '24/7 High-Clarity Murattal Stream',
    'https://qurango.net/radio/mishary_alafasi',
    'https://images.unsplash.com/photo-1609599006353-e629aaabfeae?auto=format&fit=crop&w=800&q=80',
    'Quran Radio',
    true,
    true,
    3
  ),
  (
    'minshawi-mujawwad-radio',
    'Sheikh Minshawi Classical Radio',
    '24/7 Classical Tajweed & Murattal',
    'https://qurango.net/radio/mohammed_siddiq_alminshawi',
    'https://images.unsplash.com/photo-1585036156171-384164a8c675?auto=format&fit=crop&w=800&q=80',
    'Quran Radio',
    true,
    true,
    4
  )
ON CONFLICT (slug) DO UPDATE SET
  title = EXCLUDED.title,
  subtitle = EXCLUDED.subtitle,
  stream_url = EXCLUDED.stream_url,
  cover_url = EXCLUDED.cover_url,
  category = EXCLUDED.category,
  sort_order = EXCLUDED.sort_order,
  is_active = true;


-- Additional Categories for Multi-Source Sunni Content
INSERT INTO public.categories (name, slug, gradient_colors, sort_order, is_active)
VALUES
  ('Seerah & Durood', 'seerah-durood', '["#0F5E48", "#05221A"]', 8, true),
  ('Tafsir & Dars-e-Quran', 'tafsir-dars', '["#5C4B1B", "#211B09"]', 9, true),
  ('Sunni Audiobooks', 'sunni-audiobooks', '["#2C3E50", "#0F161D"]', 10, true),
  ('Kids & Madani Tarbiyah', 'kids-tarbiyah', '["#1E6B52", "#09241B"]', 11, true)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  gradient_colors = EXCLUDED.gradient_colors,
  sort_order = EXCLUDED.sort_order,
  is_active = true;


-- ==========================================
-- Articles & Article Categories (Alahazrat Network & Sunni Articles)
-- ==========================================
CREATE TABLE IF NOT EXISTS public.article_categories (
  id BIGSERIAL PRIMARY KEY,
  source_id INTEGER UNIQUE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  parent_slug TEXT,
  article_count INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.articles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id INTEGER UNIQUE,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  category_slugs TEXT[] NOT NULL DEFAULT ARRAY['uncategorized']::TEXT[],
  category_names TEXT[] NOT NULL DEFAULT ARRAY['Uncategorized']::TEXT[],
  excerpt TEXT,
  content_html TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  is_verified_sunni BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.article_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.articles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read article_categories" ON public.article_categories;
CREATE POLICY "Public read article_categories" ON public.article_categories
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read articles" ON public.articles;
CREATE POLICY "Public read articles" ON public.articles
  FOR SELECT USING (true);
