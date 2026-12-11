-- Lawaih Tadabbur — Feature #4: Baby Names Library (Cloudflare D1 Schema v1)
-- Migration: migrations/tadabbur_names_v1.sql
--
-- Supports 10,000+ Hanafi-curated Islamic Baby Names with:
--  1. Composite B-tree indexes for instant A-Z (English) and ا-ے (Urdu) letter rail paging
--  2. Dedicated indexes on Tier (1-5), Role Tag, and Regional Origin
--  3. External-content SQLite FTS5 virtual table indexing English, Urdu, Diacritic-stripped
--     Arabic (`arabic_norm`), Phonetics, and Bilingual Meanings (`meaning_en`, `meaning_ur`)
--     with automatic INSERT / UPDATE / DELETE synchronization triggers.

CREATE TABLE IF NOT EXISTS names_entries (
  id TEXT PRIMARY KEY NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('boy', 'girl')),
  arabic TEXT NOT NULL,
  arabic_norm TEXT NOT NULL,
  urdu TEXT NOT NULL,
  english TEXT NOT NULL,
  phonetic TEXT NOT NULL,
  meaning_en TEXT NOT NULL,
  meaning_ur TEXT NOT NULL,
  first_letter_en TEXT NOT NULL,
  first_letter_ur TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (
    tier IN ('anbiya', 'righteous_pre_islam', 'ashab', 'awliya', 'general_dictionary')
  ),
  role_tag TEXT NOT NULL DEFAULT 'none' CHECK (
    role_tag IN ('scholar_muhaddith', 'commander_leader', 'pious_trader', 'none')
  ),
  origin TEXT NOT NULL CHECK (
    origin IN (
      'arabic',
      'turkish',
      'persian_urdu',
      'kurdish_central_asian',
      'malay_bosnian_other'
    )
  ),
  is_quranic INTEGER NOT NULL DEFAULT 0 CHECK (is_quranic IN (0, 1)),
  quran_reference TEXT,
  historical_note_en TEXT,
  historical_note_ur TEXT,
  darul_ifta_verified INTEGER NOT NULL DEFAULT 0 CHECK (darul_ifta_verified IN (0, 1)),
  citation_label TEXT,
  english_length INTEGER NOT NULL DEFAULT 0,
  order_rank INTEGER NOT NULL DEFAULT 1000,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Composite & filter indexes required for instant A-Z / ا-ے jump-rail & tier/role/origin filtering
CREATE INDEX IF NOT EXISTS idx_names_gender_letter_en
  ON names_entries (gender, first_letter_en, english, id);

CREATE INDEX IF NOT EXISTS idx_names_gender_letter_ur
  ON names_entries (gender, first_letter_ur, urdu, id);

CREATE INDEX IF NOT EXISTS idx_names_tier
  ON names_entries (tier, gender, order_rank, id);

CREATE INDEX IF NOT EXISTS idx_names_role_tag
  ON names_entries (role_tag, gender, order_rank, id);

CREATE INDEX IF NOT EXISTS idx_names_origin
  ON names_entries (origin, gender, order_rank, id);

CREATE INDEX IF NOT EXISTS idx_names_quranic_verified
  ON names_entries (gender, is_quranic, darul_ifta_verified, id);

-- Full-Text Search (FTS5) external-content virtual table
CREATE VIRTUAL TABLE IF NOT EXISTS names_fts USING fts5(
  english,
  urdu,
  arabic_norm,
  phonetic,
  meaning_en,
  meaning_ur,
  content='names_entries',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

-- Automatic FTS5 synchronization triggers
CREATE TRIGGER IF NOT EXISTS names_entries_ai AFTER INSERT ON names_entries BEGIN
  INSERT INTO names_fts(rowid, english, urdu, arabic_norm, phonetic, meaning_en, meaning_ur)
  VALUES (
    new.rowid,
    new.english,
    new.urdu,
    new.arabic_norm,
    new.phonetic,
    new.meaning_en,
    new.meaning_ur
  );
END;

CREATE TRIGGER IF NOT EXISTS names_entries_ad AFTER DELETE ON names_entries BEGIN
  INSERT INTO names_fts(names_fts, rowid, english, urdu, arabic_norm, phonetic, meaning_en, meaning_ur)
  VALUES (
    'delete',
    old.rowid,
    old.english,
    old.urdu,
    old.arabic_norm,
    old.phonetic,
    old.meaning_en,
    old.meaning_ur
  );
END;

CREATE TRIGGER IF NOT EXISTS names_entries_au AFTER UPDATE ON names_entries BEGIN
  INSERT INTO names_fts(names_fts, rowid, english, urdu, arabic_norm, phonetic, meaning_en, meaning_ur)
  VALUES (
    'delete',
    old.rowid,
    old.english,
    old.urdu,
    old.arabic_norm,
    old.phonetic,
    old.meaning_en,
    old.meaning_ur
  );
  INSERT INTO names_fts(rowid, english, urdu, arabic_norm, phonetic, meaning_en, meaning_ur)
  VALUES (
    new.rowid,
    new.english,
    new.urdu,
    new.arabic_norm,
    new.phonetic,
    new.meaning_en,
    new.meaning_ur
  );
END;
