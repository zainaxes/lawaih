-- ============================================================================
-- Lawaih Phase 8 — Catalog Integrity, Taxonomy, Encoding & Deduplication Cleanup
-- File: supabase/migrations/20261208_catalog_integrity_cleanup.sql
--
-- Safe & 100% Idempotent: can be executed repeatedly in Supabase SQL Editor.
-- Covers 100% of public.reciters, public.tracks, public.books, public.authors.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. SCHOLARS (public.reciters): STRUCTURED ROLE TAXONOMY
-- ============================================================================
ALTER TABLE public.reciters
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'scholar';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'reciters_role_check'
      AND conrelid = 'public.reciters'::regclass
  ) THEN
    ALTER TABLE public.reciters
      ADD CONSTRAINT reciters_role_check
      CHECK (role IN ('scholar', 'qari', 'naat_khwan', 'author', 'institution'));
  END IF;
END $$;

-- 1a. Block & unpublish non-Islamic-scholar TV/entertainment/musical figures
INSERT INTO public.moderation_rules (rule_type, pattern, notes, is_active)
VALUES
  ('BLOCK_SPEAKER', 'abida parveen', 'Phase 8: Folk/Sufi instrumental music singer — not a Sunni scholar', true),
  ('BLOCK_SPEAKER', 'aamir liaquat', 'Phase 8: TV host/politician — not an Islamic scholar', true),
  ('BLOCK_SPEAKER', 'amir liaquat', 'Phase 8: TV host/politician — not an Islamic scholar', true),
  ('BLOCK_SPEAKER', 'rahat fateh ali khan', 'Phase 8: Musical/qawwali artist — violates vocals-only guardrail', true),
  ('BLOCK_KEYWORD', 'watan ki mitti gawah rehna', 'Phase 8: Patriotic/national song — not a Naat Sharif', true),
  ('BLOCK_KEYWORD', 'top 30 poetry you must read', 'Phase 8: Poetry compilation — not an authentic Bayan', true)
ON CONFLICT (rule_type, pattern) DO UPDATE SET
  notes = EXCLUDED.notes,
  is_active = true;

UPDATE public.reciters
SET is_verified_sunni = false,
    verified_badge = false
WHERE lower(name) LIKE '%abida parveen%'
   OR lower(name) LIKE '%aamir liaquat%'
   OR lower(name) LIKE '%amir liaquat%'
   OR lower(name) LIKE '%rahat fateh ali%';

UPDATE public.tracks t
SET is_quarantined = true,
    is_verified_sunni = false
FROM public.reciters r
WHERE t.reciter_id = r.id
  AND (
    lower(r.name) LIKE '%abida parveen%'
    OR lower(r.name) LIKE '%aamir liaquat%'
    OR lower(r.name) LIKE '%amir liaquat%'
    OR lower(r.name) LIKE '%rahat fateh ali%'
  );

-- 1b. Assign accurate roles across 100% of reciters
-- Institutions
UPDATE public.reciters
SET role = 'institution'
WHERE lower(name) ~ '(dawat-?e-?islami|madani channel|sunni dawate islami|alahazrat|marfat|raza academy|faizan-?e-?madina)';

-- Explicit Naat Khwans & child reciters
UPDATE public.reciters
SET role = 'naat_khwan'
WHERE lower(name) ~ '(aayat arfat|aayat arif|aayat fatima|abdul muqeet|abdul rauf rufi|owais raza qadri|jami raza qadri|hassan imran qadri|tahir qadri|farhan ali qadri|faslon ko|zulfiqar ali hussaini|shahbaz qamar|nadeem raza faizi|alhaj.*naat|naat khwan)';

-- Explicit Quran Qaris
UPDATE public.reciters
SET role = 'qari'
WHERE role = 'scholar'
  AND (
    lower(name) ~ '(^qari\b|alafasy|al-?afasy|alafasi|minshawi|al-?minshawi|sudais|alsudaes|shuraim|shuraym|juhani|johany|hussary|husary|abdul\s*basit|abdulbasit|ghamdi|dosari|mueaqly|meaqli|fares abbad|hasan saleh|hassan saleh|al-?ajmy|al-?ajmi|qahtani|kurdi|islam sobhi|huthaify|huthaifi|budair|balilah|baleela|khalbany|kalbani|ali jaber|albanna|al-?banna|mustafa ismail|refat|muamar|swaid|souaid|koshi|qatami|thubaity|toubayti|kamel|deban|al-?nufais|hawashi|shaheen|swailem|alalaqmi|omran|alzubair|alsouasi|alemadi|kandari|benkirane|alasiri|alturki|kanakeri|alhazmi|yahya hawwa|saleh al-?talib|abdulmohsen al-?qasim|hazza al-?balushi)'
    OR EXISTS (
      SELECT 1
      FROM public.tracks t
      JOIN public.categories c ON c.id = t.category_id
      WHERE t.reciter_id = public.reciters.id
        AND c.slug = 'quran'
        AND t.is_quarantined = false
      GROUP BY t.reciter_id
      HAVING count(*) >= 3
    )
  )
  AND lower(name) !~ '\b(mufti|allama|allamah|maulana|molana|imam|peer|pir|haji muhammad imran|ilyas attar)\b';

-- Auto-classify remaining Naat Khwans whose tracks are predominantly naats/nasheeds
UPDATE public.reciters r
SET role = 'naat_khwan'
WHERE r.role = 'scholar'
  AND lower(r.name) !~ '\b(mufti|allama|allamah|maulana|molana|imam|peer|pir|shaykh|sheikh|dr\.?)\b'
  AND (
    SELECT count(*) FILTER (WHERE c.slug IN ('naats', 'nasheeds'))::float / GREATEST(count(*), 1)
    FROM public.tracks t
    JOIN public.categories c ON c.id = t.category_id
    WHERE t.reciter_id = r.id
      AND t.is_quarantined = false
  ) >= 0.65;

-- 1c. Purge broken off-brand avatars (Ahmad Deban = Messi, Abdullah Kamel = blue racecar)
UPDATE public.reciters
SET avatar_url = NULL
WHERE lower(slug) IN ('ahmad-deban', 'abdullah-kamel')
   OR lower(name) LIKE '%ahmad deban%'
   OR lower(name) LIKE '%abdullah kamel%'
   OR coalesce(avatar_url, '') ILIKE '%Abdullah_kamel_in_car_feb_26%'
   OR coalesce(avatar_url, '') ILIKE '%cHCHdoDoxwE9SSl9gFcRrv1D6ellWb8YE2IjECb6xEQ8Ld-Ta95Oh4aO5JbqJGt23wA2MHDS5ZE%';

-- 1d. Merge duplicate scholar profiles safely before enforcing unique avatar_url
CREATE OR REPLACE FUNCTION pg_temp.merge_duplicate_reciter(p_dup_slug TEXT, p_canon_slug TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_dup_id UUID;
  v_canon_id UUID;
  v_dup_avatar TEXT;
BEGIN
  SELECT id, avatar_url INTO v_dup_id, v_dup_avatar
  FROM public.reciters WHERE lower(slug) = lower(p_dup_slug) LIMIT 1;

  SELECT id INTO v_canon_id
  FROM public.reciters WHERE lower(slug) = lower(p_canon_slug) LIMIT 1;

  IF v_dup_id IS NULL OR v_canon_id IS NULL OR v_dup_id = v_canon_id THEN
    RETURN;
  END IF;

  -- Preserve verified portrait on canonical row if missing
  UPDATE public.reciters
  SET avatar_url = COALESCE(avatar_url, v_dup_avatar)
  WHERE id = v_canon_id;

  -- Quarantine duplicate tracks that already exist under canonical reciter (same normalized title or audio URL)
  UPDATE public.tracks dup_t
  SET is_quarantined = true
  WHERE dup_t.reciter_id = v_dup_id
    AND EXISTS (
      SELECT 1 FROM public.tracks can_t
      WHERE can_t.reciter_id = v_canon_id
        AND can_t.is_quarantined = false
        AND (
          lower(trim(can_t.title)) = lower(trim(dup_t.title))
          OR (can_t.audio_320k_url IS NOT NULL AND can_t.audio_320k_url = dup_t.audio_320k_url)
        )
    );

  -- Re-point remaining unique tracks to canonical reciter
  UPDATE public.tracks
  SET reciter_id = v_canon_id
  WHERE reciter_id = v_dup_id
    AND is_quarantined = false;

  -- Delete the merged duplicate reciter row (cascade removes quarantined dup tracks)
  DELETE FROM public.reciters WHERE id = v_dup_id;
END;
$$;

SELECT pg_temp.merge_duplicate_reciter('abdullah-al-johany', 'abdullah-awad-al-juhani');
SELECT pg_temp.merge_duplicate_reciter('abdulrahman-alsudaes', 'abdur-rahman-as-sudais');
SELECT pg_temp.merge_duplicate_reciter('mishary-alafasi', 'mishari-rashid-al-afasy');
SELECT pg_temp.merge_duplicate_reciter('mohammed-siddiq-al-minshawi', 'muhammad-siddiq-al-minshawi');
SELECT pg_temp.merge_duplicate_reciter('khaled-al-qahtani', 'khalid-al-qahtani');
SELECT pg_temp.merge_duplicate_reciter('saud-al-shuraim', 'sa-ud-ash-shuraym');
SELECT pg_temp.merge_duplicate_reciter('ali-alhuthaifi', 'ali-abdur-rahman-al-huthaify');

-- 1e. Purge ALL duplicate shared avatar_url across distinct scholars (fallback to Lawaih monogram)
UPDATE public.reciters
SET avatar_url = NULL
WHERE avatar_url IS NOT NULL
  AND lower(trim(avatar_url)) IN (
    SELECT lower(trim(avatar_url))
    FROM public.reciters
    WHERE avatar_url IS NOT NULL
      AND trim(avatar_url) <> ''
    GROUP BY lower(trim(avatar_url))
    HAVING count(*) > 1
  );

-- Enforce unique portrait URL guardrail so two distinct scholars can never share an avatar again
CREATE UNIQUE INDEX IF NOT EXISTS idx_reciters_unique_avatar_url
  ON public.reciters (lower(trim(avatar_url)))
  WHERE avatar_url IS NOT NULL AND trim(avatar_url) <> '';

-- ============================================================================
-- 2. QURAN COMPLETENESS (113 -> 114 SURAHS FOR SHEIKH MISHARY RASHID ALAFASY)
-- ============================================================================
DO $$
DECLARE
  v_mishary_id UUID;
  v_quran_cat_id UUID;
  v_surah_names TEXT[] := ARRAY[
    'Al-Fatihah','Al-Baqarah','Ali ''Imran','An-Nisa','Al-Ma''idah','Al-An''am','Al-A''raf','Al-Anfal','At-Tawbah','Yunus',
    'Hud','Yusuf','Ar-Ra''d','Ibrahim','Al-Hijr','An-Nahl','Al-Isra','Al-Kahf','Maryam','Ta-Ha',
    'Al-Anbiya','Al-Hajj','Al-Mu''minun','An-Nur','Al-Furqan','Ash-Shu''ara','An-Naml','Al-Qasas','Al-''Ankabut','Ar-Rum',
    'Luqman','As-Sajdah','Al-Ahzab','Saba','Fatir','Ya-Sin','As-Saffat','Sad','Az-Zumar','Ghafir',
    'Fussilat','Ash-Shura','Az-Zukhruf','Ad-Dukhan','Al-Jathiyah','Al-Ahqaf','Muhammad','Al-Fath','Al-Hujurat','Qaf',
    'Adh-Dhariyat','At-Tur','An-Najm','Al-Qamar','Ar-Rahman','Al-Waqi''ah','Al-Hadid','Al-Mujadilah','Al-Hashr','Al-Mumtahanah',
    'As-Saff','Al-Jumu''ah','Al-Munafiqun','At-Taghabun','At-Talaq','At-Tahrim','Al-Mulk','Al-Qalam','Al-Haqqah','Al-Ma''arij',
    'Nuh','Al-Jinn','Al-Muzzammil','Al-Muddaththir','Al-Qiyamah','Al-Insan','Al-Mursalat','An-Naba','An-Nazi''at','''Abasa',
    'At-Takwir','Al-Infitar','Al-Mutaffifin','Al-Inshiqaq','Al-Buruj','At-Tariq','Al-A''la','Al-Ghashiyah','Al-Fajr','Al-Balad',
    'Ash-Shams','Al-Layl','Ad-Duha','Ash-Sharh','At-Tin','Al-''Alaq','Al-Qadr','Al-Bayyinah','Az-Zalzalah','Al-''Adiyat',
    'Al-Qari''ah','At-Takathur','Al-''Asr','Al-Humazah','Al-Fil','Quraysh','Al-Ma''un','Al-Kawthar','Al-Kafirun','An-Nasr',
    'Al-Masad','Al-Ikhlas','Al-Falaq','An-Nas'
  ];
  v_num INT;
  v_padded TEXT;
  v_exists BOOLEAN;
BEGIN
  SELECT id INTO v_quran_cat_id FROM public.categories WHERE slug = 'quran' LIMIT 1;
  SELECT id INTO v_mishary_id
  FROM public.reciters
  WHERE lower(slug) IN ('mishari-rashid-al-afasy', 'mishary-rashid-alafasy', 'mishary-alafasi')
     OR lower(name) LIKE '%mishar%afas%'
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_mishary_id IS NULL OR v_quran_cat_id IS NULL THEN
    RETURN;
  END IF;

  -- Ensure existing Mishary Quran tracks have surah_number populated from audio URL / title
  UPDATE public.tracks
  SET surah_number = COALESCE(
    surah_number,
    NULLIF((regexp_match(COALESCE(audio_320k_url, audio_64k_url, ''), '/0?(\d{1,3})\.mp3'))[1], '')::INT
  )
  WHERE reciter_id = v_mishary_id
    AND category_id = v_quran_cat_id
    AND surah_number IS NULL;

  -- Restore any missing Surah(s) in 1..114 so Mishary Alafasy has the complete 114 Surahs
  FOR v_num IN 1..114 LOOP
    v_padded := lpad(v_num::TEXT, 3, '0');
    SELECT EXISTS (
      SELECT 1 FROM public.tracks
      WHERE reciter_id = v_mishary_id
        AND category_id = v_quran_cat_id
        AND is_quarantined = false
        AND (
          surah_number = v_num
          OR COALESCE(audio_320k_url, '') LIKE '%/' || v_padded || '.mp3%'
          OR COALESCE(audio_64k_url, '') LIKE '%/' || v_padded || '.mp3%'
          OR lower(title) LIKE '%' || lower(v_surah_names[v_num]) || '%'
        )
    ) INTO v_exists;

    IF NOT v_exists THEN
      INSERT INTO public.tracks (
        external_id,
        title,
        reciter_id,
        category_id,
        surah_number,
        quran_com_reciter_id,
        genre_tags,
        album_or_collection,
        audio_64k_url,
        audio_320k_url,
        duration_sec,
        is_featured,
        is_verified_sunni,
        is_quarantined
      )
      VALUES (
        'mishary-alafasy-surah-' || v_padded,
        'Surah ' || v_surah_names[v_num],
        v_mishary_id,
        v_quran_cat_id,
        v_num,
        7,
        ARRAY['Quran', 'Murattal', 'Tilawat'],
        'Complete Quran — Sheikh Mishary Rashid Alafasy',
        'https://server8.mp3quran.net/afs/' || v_padded || '.mp3',
        'https://download.quranicaudio.com/quran/mishaari_raashid_al_3afaasee/' || v_padded || '.mp3',
        0,
        v_num IN (1, 18, 36, 55, 56, 67),
        true,
        false
      )
      ON CONFLICT (external_id) DO UPDATE SET
        is_quarantined = false,
        surah_number = EXCLUDED.surah_number,
        reciter_id = EXCLUDED.reciter_id,
        category_id = EXCLUDED.category_id;
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 3. AZKAR ENCODING (MOJIBAKE REPAIR) & RECITER ATTRIBUTION
-- ============================================================================
DO $$
DECLARE
  v_mishary_id UUID;
  v_hasan_saleh_id UUID;
  v_azkar_cat_id UUID;
BEGIN
  SELECT id INTO v_azkar_cat_id FROM public.categories WHERE slug = 'azkar' LIMIT 1;
  SELECT id INTO v_mishary_id
  FROM public.reciters
  WHERE lower(slug) IN ('mishari-rashid-al-afasy', 'mishary-rashid-alafasy', 'mishary-alafasi')
     OR lower(name) LIKE '%mishar%afas%'
  ORDER BY created_at ASC
  LIMIT 1;

  -- Ensure Sheikh Hasan Saleh exists as a verified Qari
  INSERT INTO public.reciters (name, slug, role, bio, verified_badge, is_verified_sunni, monthly_listeners_display)
  VALUES (
    'Sheikh Hasan Saleh',
    'hasan-saleh',
    'qari',
    'Renowned Egyptian Quran reciter and Imam known for serene Quran tilawat and daily Azkar.',
    true,
    true,
    '120K monthly listeners'
  )
  ON CONFLICT (slug) DO UPDATE SET
    role = 'qari',
    is_verified_sunni = true
  RETURNING id INTO v_hasan_saleh_id;

  IF v_hasan_saleh_id IS NULL THEN
    SELECT id INTO v_hasan_saleh_id FROM public.reciters WHERE slug = 'hasan-saleh' LIMIT 1;
  END IF;

  -- Fix #9 corrupted Windows-1256 mojibake title ("ãÔÇÑí Èä ÑÇÔÏ ÇáÚÝÇÓí") & credit Mishary Alafasy
  UPDATE public.tracks
  SET title = 'Mishary Rashid Alafasy — Azkar (مشاري بن راشد العفاسي)',
      reciter_id = COALESCE(v_mishary_id, reciter_id),
      category_id = COALESCE(v_azkar_cat_id, category_id)
  WHERE title LIKE '%ãÔÇÑí%'
     OR title LIKE '%ÇáÚÝÇÓí%'
     OR title = 'ãÔÇÑí Èä ÑÇÔÏ ÇáÚÝÇÓí';

  -- Re-attribute Hasan Saleh morning & evening Azkar away from Sheikh Fares Abbad
  UPDATE public.tracks
  SET title = 'Hasan Saleh — Morning Azkar (Sabah)',
      reciter_id = v_hasan_saleh_id,
      category_id = COALESCE(v_azkar_cat_id, category_id)
  WHERE lower(trim(title)) IN ('hasn saleh sabah', 'hassan saleh sabah', 'hasan saleh sabah')
     OR lower(title) ~ 'has[ae]?n\s+saleh.*sabah';

  UPDATE public.tracks
  SET title = 'Hasan Saleh — Evening Azkar (Masaa)',
      reciter_id = v_hasan_saleh_id,
      category_id = COALESCE(v_azkar_cat_id, category_id)
  WHERE lower(trim(title)) IN ('hasn saleh masaa', 'hassan saleh masaa', 'hasan saleh masaa', 'hasn saleh masa')
     OR lower(title) ~ 'has[ae]?n\s+saleh.*masaa?';

  -- Normalize raw lowercase Fares Abbad Azkar titles
  UPDATE public.tracks
  SET title = 'Fares Abbad — Morning Azkar (Sabah)'
  WHERE lower(trim(title)) IN ('fares abad sabah', 'fares abbad sabah');

  UPDATE public.tracks
  SET title = 'Fares Abbad — Evening Azkar (Masaa)'
  WHERE lower(trim(title)) IN ('fares abad masaa', 'fares abbad masaa', 'fares abad masa');
END $$;

-- ============================================================================
-- 4. CROSS-CATEGORY RECLASSIFICATION & EXACT-DUPLICATE CLEANUP
-- ============================================================================
DO $$
DECLARE
  v_azkar_cat_id UUID;
  v_naats_cat_id UUID;
  v_bayans_cat_id UUID;
BEGIN
  SELECT id INTO v_azkar_cat_id FROM public.categories WHERE slug = 'azkar' LIMIT 1;
  SELECT id INTO v_naats_cat_id FROM public.categories WHERE slug = 'naats' LIMIT 1;
  SELECT id INTO v_bayans_cat_id FROM public.categories WHERE slug = 'bayans' LIMIT 1;

  -- Quarantine patriotic/national songs out of Naats
  UPDATE public.tracks
  SET is_quarantined = true
  WHERE lower(title) LIKE '%watan ki mitti gawah rehna%';

  -- Quarantine poetry clickbait compilation out of Bayans
  UPDATE public.tracks
  SET is_quarantined = true
  WHERE lower(title) LIKE '%top 30 poetry you must read%';

  -- Move Duas / Azkar leaked into Bayans -> Azkar
  IF v_azkar_cat_id IS NOT NULL AND v_bayans_cat_id IS NOT NULL THEN
    UPDATE public.tracks
    SET category_id = v_azkar_cat_id
    WHERE category_id = v_bayans_cat_id
      AND is_quarantined = false
      AND (
        title LIKE '%رقت انگیز دعا%'
        OR title LIKE '%دعا%' AND lower(title) !~ '(bayan|lecture|dars|tafsir|speech)'
        OR lower(title) ~ '\b(morning azkar|evening azkar|adhkar|wazaif|sabah|masaa)\b'
      );
  END IF;

  -- Move Naats / Kalams leaked into Bayans -> Naats
  IF v_naats_cat_id IS NOT NULL AND v_bayans_cat_id IS NOT NULL THEN
    UPDATE public.tracks
    SET category_id = v_naats_cat_id
    WHERE category_id = v_bayans_cat_id
      AND is_quarantined = false
      AND (
        lower(title) LIKE '%aye sabz gumbad wale%'
        OR lower(title) ~ '\b(emotional naat|emotional kalam|naat sharif|manqabat|hamd-?e-?bari|ya nabi salam)\b'
      );
  END IF;

  -- Deduplicate tracks with same normalized title (ignoring leading "Naat "/"Kalam ") + reciter + duration (±3s)
  WITH ranked AS (
    SELECT
      id,
      row_number() OVER (
        PARTITION BY
          reciter_id,
          regexp_replace(
            regexp_replace(lower(trim(title)), '^(naat|kalam|nasheed|hamd)\s+', ''),
            '[^a-z0-9\u0600-\u06FF]+', ' ', 'g'
          ),
          floor(COALESCE(duration_sec, 0) / 4.0)
        ORDER BY
          CASE WHEN lower(title) LIKE 'naat %' THEN 1 ELSE 0 END ASC,
          is_featured DESC,
          created_at ASC,
          id ASC
      ) AS rn
    FROM public.tracks
    WHERE is_quarantined = false
  )
  UPDATE public.tracks t
  SET is_quarantined = true
  FROM ranked r
  WHERE t.id = r.id
    AND r.rn > 1;
END $$;

-- ============================================================================
-- 5. SUNNI KUTUB (public.books): AUTHOR ATTRIBUTION & LANGUAGE TAG FIXES
-- ============================================================================
DO $$
DECLARE
  v_saeedi_id UUID;
BEGIN
  -- Ensure Allama Ghulam Rasool Saeedi exists in public.authors
  INSERT INTO public.authors (name, slug, era, bio, is_verified_sunni)
  VALUES (
    'Allama Ghulam Rasool Saeedi',
    'allama-ghulam-rasool-saeedi',
    'Modern',
    'Renowned Ahl-us-Sunnah exegete and Muhaddith, author of Tibyan-ul-Quran, Sharh Sahih Muslim, and Nimat-ul-Bari.',
    true
  )
  ON CONFLICT (slug) DO UPDATE SET
    name = 'Allama Ghulam Rasool Saeedi',
    is_verified_sunni = true
  RETURNING id INTO v_saeedi_id;

  IF v_saeedi_id IS NULL THEN
    SELECT id INTO v_saeedi_id FROM public.authors WHERE slug = 'allama-ghulam-rasool-saeedi' LIMIT 1;
  END IF;

  -- Fix Tibyan-ul-Quran misattribution (Imam Ahmad Raza -> Allama Ghulam Rasool Saeedi) + Urdu language
  UPDATE public.books
  SET author_id = v_saeedi_id,
      language = 'Urdu'
  WHERE title LIKE '%تبیان القرآن%'
     OR lower(title) LIKE '%tibyan%quran%';

  -- Fix Fatawa Razawiyya wrongly tagged English/Arabic -> Urdu
  UPDATE public.books
  SET language = 'Urdu'
  WHERE lower(title) ~ '(fatawa\s*razawiyya|fatawa\s*razvia|fatawa\s*ridawiyyah|bahar-?e-?shariat|kanz\s*ul\s*iman|zia-?ul-?quran|tibyan-?ul-?quran|jild)'
     OR title ~ '(فتاوی\s*رضویہ|بہار\s*شریعت|کنز\s*الایمان|تبیان\s*القرآن|جلد|مکمل|[پٹڈڑژگںھہے])';

  -- Fix Arabic-script books wrongly tagged English
  UPDATE public.books
  SET language = 'Arabic'
  WHERE lower(COALESCE(language, '')) = 'english'
    AND title ~ '[\u0600-\u06FF]'
    AND title !~ '[پٹڈڑژگںھہے]';
END $$;

-- ============================================================================
-- 6. INGESTION GUARDRAIL TRIGGER (MOJIBAKE REJECTION + DEDUP + TAXONOMY LOCK)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.enforce_track_integrity_guardrail()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_norm_title TEXT;
  v_azkar_id UUID;
  v_naats_id UUID;
  v_bayans_id UUID;
BEGIN
  -- 1. Reject Windows-1256 / Latin-1 mojibake titles on insert/update
  IF NEW.title ~ '[ÃÂãÔÇÑí]{3,}' THEN
    RAISE EXCEPTION 'Rejected track title containing corrupted Windows-1256/Latin-1 mojibake: %', NEW.title;
  END IF;

  -- 2. Quarantine patriotic songs / poetry clickbait automatically
  IF lower(NEW.title) ~ '(watan ki mitti gawah rehna|top 30 poetry you must read)' THEN
    NEW.is_quarantined := true;
  END IF;

  -- 3. Prevent Bayans cross-category leakage on insert/update
  SELECT id INTO v_bayans_id FROM public.categories WHERE slug = 'bayans' LIMIT 1;
  IF NEW.category_id = v_bayans_id THEN
    IF NEW.title LIKE '%رقت انگیز دعا%'
       OR lower(NEW.title) ~ '\b(morning azkar|evening azkar|adhkar|wazaif|sabah|masaa)\b' THEN
      SELECT id INTO v_azkar_id FROM public.categories WHERE slug = 'azkar' LIMIT 1;
      IF v_azkar_id IS NOT NULL THEN NEW.category_id := v_azkar_id; END IF;
    ELSIF lower(NEW.title) ~ '\b(aye sabz gumbad|emotional naat|emotional kalam|naat sharif|manqabat|ya nabi salam)\b' THEN
      SELECT id INTO v_naats_id FROM public.categories WHERE slug = 'naats' LIMIT 1;
      IF v_naats_id IS NOT NULL THEN NEW.category_id := v_naats_id; END IF;
    END IF;
  END IF;

  -- 4. Prevent exact duplicate (normalized title + reciter + duration ±3s) on new inserts
  IF TG_OP = 'INSERT' AND COALESCE(NEW.is_quarantined, false) = false THEN
    v_norm_title := regexp_replace(
      regexp_replace(lower(trim(NEW.title)), '^(naat|kalam|nasheed|hamd)\s+', ''),
      '[^a-z0-9\u0600-\u06FF]+', ' ', 'g'
    );
    IF EXISTS (
      SELECT 1 FROM public.tracks existing
      WHERE existing.reciter_id = NEW.reciter_id
        AND existing.is_quarantined = false
        AND regexp_replace(
              regexp_replace(lower(trim(existing.title)), '^(naat|kalam|nasheed|hamd)\s+', ''),
              '[^a-z0-9\u0600-\u06FF]+', ' ', 'g'
            ) = v_norm_title
        AND abs(COALESCE(existing.duration_sec, 0) - COALESCE(NEW.duration_sec, 0)) <= 3
    ) THEN
      NEW.is_quarantined := true;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tracks_integrity_guardrail ON public.tracks;
CREATE TRIGGER trg_tracks_integrity_guardrail
  BEFORE INSERT OR UPDATE ON public.tracks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_track_integrity_guardrail();

-- ============================================================================
-- 7. REFRESH PUBLIC VERIFIED VIEWS (EXPOSE role & EXCLUDE UNVERIFIED RECITERS)
-- ============================================================================
CREATE OR REPLACE VIEW public.public_verified_reciters AS
SELECT r.*
FROM public.reciters r
WHERE r.is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1 FROM public.moderation_rules mr
    WHERE mr.is_active = true
      AND mr.rule_type IN ('BLOCK_SPEAKER', 'BLOCK_KEYWORD')
      AND lower(r.name) LIKE '%' || mr.pattern || '%'
  );

DROP VIEW IF EXISTS public.public_verified_tracks;
CREATE VIEW public.public_verified_tracks AS
SELECT
  t.*,
  r.name AS reciter_name,
  r.slug AS reciter_slug,
  r.role AS reciter_role,
  r.avatar_url AS reciter_avatar_url,
  r.verified_badge AS reciter_verified,
  r.monthly_listeners_display AS reciter_listeners,
  c.name AS category_name,
  c.slug AS category_slug
FROM public.tracks t
JOIN public.reciters r ON r.id = t.reciter_id
JOIN public.categories c ON c.id = t.category_id
WHERE t.is_quarantined = false
  AND t.is_verified_sunni = true
  AND r.is_verified_sunni = true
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

GRANT SELECT ON public.public_verified_reciters, public.public_verified_tracks, public.public_verified_books TO anon, authenticated;

COMMIT;

-- ============================================================================
-- 8. POST-MIGRATION AUDIT VERIFICATION QUERIES (READ-ONLY)
-- ============================================================================
-- 8a. Confirm Mishary Alafasy Quran count = 114
-- SELECT count(DISTINCT surah_number) AS mishary_surahs
-- FROM public.public_verified_tracks
-- WHERE category_slug = 'quran' AND lower(reciter_name) LIKE '%mishar%afas%';

-- 8b. Scan for any remaining trigram-similar duplicate scholar names (> 0.72)
-- SELECT a.id AS id_a, a.name AS name_a, b.id AS id_b, b.name AS name_b, similarity(a.name, b.name) AS sim
-- FROM public.public_verified_reciters a
-- JOIN public.public_verified_reciters b ON a.id < b.id AND similarity(a.name, b.name) > 0.72
-- ORDER BY sim DESC;

-- 8c. Scan 100% of tracks & books for any remaining mojibake characters
-- SELECT 'track' AS kind, id, title FROM public.public_verified_tracks WHERE title ~ '[ÃÂãÔÇÑí]{2,}'
-- UNION ALL
-- SELECT 'book' AS kind, id, title FROM public.public_verified_books WHERE title ~ '[ÃÂãÔÇÑí]{2,}';

-- 8d. Confirm zero duplicate scholar avatar_url
-- SELECT avatar_url, count(*) FROM public.public_verified_reciters
-- WHERE avatar_url IS NOT NULL GROUP BY avatar_url HAVING count(*) > 1;
