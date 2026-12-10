-- =============================================================================
-- Lawaih Tadabbur Phase 3 — Cloudflare D1 Schema & External-Content FTS5
-- Idempotent SQLite migration for static Islamic knowledge corpora
-- (Masail & Hadith). Supabase remains strictly reserved for user state.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. Corpus Metadata (drives KV search cache auto-invalidation)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS corpus_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

INSERT OR IGNORE INTO corpus_meta (key, value) VALUES ('corpus_version', '1');

-- -----------------------------------------------------------------------------
-- 2. Masail Tables (Verified Hanafi Fiqh Corpus)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS masail_books (
  slug TEXT PRIMARY KEY,
  title_en TEXT NOT NULL,
  title_ur TEXT,
  author_en TEXT,
  author_ur TEXT,
  language TEXT NOT NULL CHECK (language IN ('en', 'ur')),
  madhab TEXT NOT NULL DEFAULT 'hanafi' CHECK (madhab = 'hanafi'),
  book_priority INTEGER NOT NULL DEFAULT 100,
  archive_identifier TEXT,
  total_volumes INTEGER NOT NULL DEFAULT 1,
  volumes_manifest_json TEXT NOT NULL DEFAULT '[]',
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS masail_categories (
  slug TEXT PRIMARY KEY,
  parent_slug TEXT REFERENCES masail_categories(slug) ON DELETE CASCADE,
  label_en TEXT NOT NULL,
  label_ur TEXT NOT NULL,
  accent_color TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_essential_topic INTEGER NOT NULL DEFAULT 0 CHECK (is_essential_topic IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_masail_categories_parent
  ON masail_categories (parent_slug, display_order);

CREATE TABLE IF NOT EXISTS masail_entries (
  -- Immutable canonical ID: "{book_slug}-v{vol}-p{page}-m{seq}"
  id TEXT PRIMARY KEY,
  book_slug TEXT NOT NULL REFERENCES masail_books(slug) ON DELETE RESTRICT,
  language TEXT NOT NULL CHECK (language IN ('en', 'ur')),
  category_slug TEXT NOT NULL REFERENCES masail_categories(slug) ON DELETE RESTRICT,
  subcategory_slug TEXT NOT NULL REFERENCES masail_categories(slug) ON DELETE RESTRICT,
  title_en TEXT NOT NULL,
  title_ur TEXT,
  ruling_tag TEXT,
  short_answer_en TEXT NOT NULL,
  short_answer_ur TEXT,
  verbatim_text TEXT NOT NULL,
  conditions_json TEXT NOT NULL DEFAULT '[]',
  user_questions_text TEXT NOT NULL DEFAULT '',
  is_essential INTEGER NOT NULL DEFAULT 0 CHECK (is_essential IN (0, 1)),
  pdf_ref_json TEXT NOT NULL DEFAULT '{}',
  ocr_confidence REAL,
  verification_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (verification_status IN ('draft', 'verified', 'published')),
  content_sha256 TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_masail_filter
  ON masail_entries (verification_status, category_slug, subcategory_slug, is_essential);

CREATE INDEX IF NOT EXISTS idx_masail_book
  ON masail_entries (book_slug, verification_status);

-- External-content FTS5 index for Masail
CREATE VIRTUAL TABLE IF NOT EXISTS masail_fts USING fts5(
  title_en,
  title_ur,
  short_answer_en,
  user_questions_text,
  verbatim_text,
  content='masail_entries',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS masail_entries_ai
AFTER INSERT ON masail_entries BEGIN
  INSERT INTO masail_fts(
    rowid, title_en, title_ur, short_answer_en, user_questions_text, verbatim_text
  ) VALUES (
    new.rowid,
    coalesce(new.title_en, ''),
    coalesce(new.title_ur, ''),
    coalesce(new.short_answer_en, ''),
    coalesce(new.user_questions_text, ''),
    coalesce(new.verbatim_text, '')
  );
END;

CREATE TRIGGER IF NOT EXISTS masail_entries_ad
AFTER DELETE ON masail_entries BEGIN
  INSERT INTO masail_fts(
    masail_fts, rowid, title_en, title_ur, short_answer_en, user_questions_text, verbatim_text
  ) VALUES (
    'delete',
    old.rowid,
    coalesce(old.title_en, ''),
    coalesce(old.title_ur, ''),
    coalesce(old.short_answer_en, ''),
    coalesce(old.user_questions_text, ''),
    coalesce(old.verbatim_text, '')
  );
END;

CREATE TRIGGER IF NOT EXISTS masail_entries_au
AFTER UPDATE ON masail_entries BEGIN
  INSERT INTO masail_fts(
    masail_fts, rowid, title_en, title_ur, short_answer_en, user_questions_text, verbatim_text
  ) VALUES (
    'delete',
    old.rowid,
    coalesce(old.title_en, ''),
    coalesce(old.title_ur, ''),
    coalesce(old.short_answer_en, ''),
    coalesce(old.user_questions_text, ''),
    coalesce(old.verbatim_text, '')
  );
  INSERT INTO masail_fts(
    rowid, title_en, title_ur, short_answer_en, user_questions_text, verbatim_text
  ) VALUES (
    new.rowid,
    coalesce(new.title_en, ''),
    coalesce(new.title_ur, ''),
    coalesce(new.short_answer_en, ''),
    coalesce(new.user_questions_text, ''),
    coalesce(new.verbatim_text, '')
  );
END;

-- -----------------------------------------------------------------------------
-- 3. Hadith Tables (Sihah Sitta & Curated Ahl-us-Sunnah Portions)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hadith_books (
  slug TEXT PRIMARY KEY,
  title_en TEXT NOT NULL,
  title_ur TEXT NOT NULL,
  title_ar TEXT NOT NULL,
  compiler_en TEXT NOT NULL,
  compiler_ur TEXT NOT NULL,
  collection_tier INTEGER NOT NULL CHECK (collection_tier IN (1, 2)),
  total_hadiths INTEGER NOT NULL DEFAULT 0,
  cover_accent_color TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1))
);

CREATE TABLE IF NOT EXISTS hadith_chapters (
  -- Canonical ID: "{book_slug}-ch-{num}"
  id TEXT PRIMARY KEY,
  book_slug TEXT NOT NULL REFERENCES hadith_books(slug) ON DELETE CASCADE,
  chapter_number INTEGER NOT NULL,
  title_en TEXT NOT NULL,
  title_ur TEXT,
  title_ar TEXT,
  hadith_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_hadith_chapters_book
  ON hadith_chapters (book_slug, chapter_number);

CREATE TABLE IF NOT EXISTS hadith_topics (
  slug TEXT PRIMARY KEY,
  portion TEXT NOT NULL CHECK (portion IN ('aqeedah_foundations', 'everyday_sunnah')),
  label_en TEXT NOT NULL,
  label_ur TEXT NOT NULL,
  subtitle_en TEXT NOT NULL,
  accent_color TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS hadith_entries (
  -- Immutable canonical ID: "{book_slug}:{hadith_number}"
  id TEXT PRIMARY KEY,
  book_slug TEXT NOT NULL REFERENCES hadith_books(slug) ON DELETE RESTRICT,
  chapter_id TEXT REFERENCES hadith_chapters(id) ON DELETE SET NULL,
  hadith_number TEXT NOT NULL,
  hadith_number_int INTEGER NOT NULL,
  narrator_en TEXT,
  narrator_ur TEXT,
  text_arabic TEXT NOT NULL,
  text_urdu TEXT,
  text_english TEXT,
  classical_grade TEXT CHECK (classical_grade IS NULL OR classical_grade IN ('Sahih', 'Hasan', 'Daif')),
  classical_grader TEXT,
  portion_tag TEXT CHECK (portion_tag IS NULL OR portion_tag IN ('aqeedah_foundations', 'everyday_sunnah')),
  topic_slug TEXT REFERENCES hadith_topics(slug) ON DELETE SET NULL,
  is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
  user_queries_text TEXT NOT NULL DEFAULT '',
  arabic_sha256 TEXT,
  verification_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (verification_status IN ('draft', 'verified', 'published')),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_hadith_browse
  ON hadith_entries (verification_status, book_slug, chapter_id, hadith_number_int);

CREATE INDEX IF NOT EXISTS idx_hadith_portions
  ON hadith_entries (verification_status, portion_tag, topic_slug, is_featured);

CREATE INDEX IF NOT EXISTS idx_hadith_citation
  ON hadith_entries (verification_status, book_slug, hadith_number_int);

-- External-content FTS5 index for Hadith
CREATE VIRTUAL TABLE IF NOT EXISTS hadith_fts USING fts5(
  narrator_en,
  text_english,
  text_urdu,
  text_arabic,
  user_queries_text,
  content='hadith_entries',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS hadith_entries_ai
AFTER INSERT ON hadith_entries BEGIN
  INSERT INTO hadith_fts(
    rowid, narrator_en, text_english, text_urdu, text_arabic, user_queries_text
  ) VALUES (
    new.rowid,
    coalesce(new.narrator_en, ''),
    coalesce(new.text_english, ''),
    coalesce(new.text_urdu, ''),
    coalesce(new.text_arabic, ''),
    coalesce(new.user_queries_text, '')
  );
END;

CREATE TRIGGER IF NOT EXISTS hadith_entries_ad
AFTER DELETE ON hadith_entries BEGIN
  INSERT INTO hadith_fts(
    hadith_fts, rowid, narrator_en, text_english, text_urdu, text_arabic, user_queries_text
  ) VALUES (
    'delete',
    old.rowid,
    coalesce(old.narrator_en, ''),
    coalesce(old.text_english, ''),
    coalesce(old.text_urdu, ''),
    coalesce(old.text_arabic, ''),
    coalesce(old.user_queries_text, '')
  );
END;

CREATE TRIGGER IF NOT EXISTS hadith_entries_au
AFTER UPDATE ON hadith_entries BEGIN
  INSERT INTO hadith_fts(
    hadith_fts, rowid, narrator_en, text_english, text_urdu, text_arabic, user_queries_text
  ) VALUES (
    'delete',
    old.rowid,
    coalesce(old.narrator_en, ''),
    coalesce(old.text_english, ''),
    coalesce(old.text_urdu, ''),
    coalesce(old.text_arabic, ''),
    coalesce(old.user_queries_text, '')
  );
  INSERT INTO hadith_fts(
    rowid, narrator_en, text_english, text_urdu, text_arabic, user_queries_text
  ) VALUES (
    new.rowid,
    coalesce(new.narrator_en, ''),
    coalesce(new.text_english, ''),
    coalesce(new.text_urdu, ''),
    coalesce(new.text_arabic, ''),
    coalesce(new.user_queries_text, '')
  );
END;
