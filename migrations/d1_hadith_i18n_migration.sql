-- Lawaih Tadabbur — Cloudflare D1 (lawaih-tadabbur-db)
-- Phase 0 Migration: Multilingual Verified Ahl-us-Sunnah Hadith Packs & Dual-Audit Receipts
-- Target D1 DB ID: b52360a4-69c0-46ec-9d91-483a31d3f7d6
-- R2 Bucket: ltadabbur-storage (prefix: hadith/v1/live/)

PRAGMA foreign_keys = ON;

-- 1. Verified Hadith Edition Registry (mirrors R2 hadith/v1/manifests/hadith_registry.json)
CREATE TABLE IF NOT EXISTS hadith_editions (
  edition_id        TEXT PRIMARY KEY,             -- e.g. 'ar_bukhari', 'en_malik_bewley', 'ur_bukhari_amjadi', 'bn_bukhari_ifb'
  book_slug         TEXT NOT NULL,                -- canonical book slug: 'bukhari', 'muslim', 'malik', 'nawawi40', etc.
  lang              TEXT NOT NULL,                -- ISO 639-1: 'ar', 'en', 'ur', 'tr', 'bn'
  title_native      TEXT NOT NULL,
  title_en          TEXT NOT NULL,
  translator        TEXT NOT NULL,                -- explicit verified Sunni scholar/institution
  publisher         TEXT NOT NULL,                -- explicit verified Sunni publisher/state authority
  aqeedah_school    TEXT NOT NULL,                -- e.g. 'Hanafi/Maturidi', 'Shafi''i/Ash''ari', 'Maliki/Ash''ari', 'Classical Sunni'
  r2_pack_key       TEXT NOT NULL UNIQUE,         -- e.g. 'hadith/v1/live/packs/ar/bukhari.json'
  r2_audit_key      TEXT NOT NULL,                -- e.g. 'hadith/v1/audits/ar_bukhari_audit.json'
  total_records     INTEGER NOT NULL DEFAULT 0,
  non_empty_records INTEGER NOT NULL DEFAULT 0,
  audit_pass        TEXT NOT NULL CHECK (audit_pass = '2/2'),
  sha256            TEXT NOT NULL,
  verified_at       TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_hadith_editions_book_lang
  ON hadith_editions (book_slug, lang);

-- 2. Multilingual Hadith Entries Anchored to Canonical Arabic IDs
CREATE TABLE IF NOT EXISTS hadith_translations (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  canonical_id      TEXT NOT NULL,                -- immutable anchor: '{book_slug}:{canonical_num}'
  book_slug         TEXT NOT NULL,
  hadith_number     TEXT NOT NULL,                -- canonical numbering (supports decimals like '1145.1')
  edition_id        TEXT NOT NULL REFERENCES hadith_editions(edition_id) ON DELETE CASCADE,
  lang              TEXT NOT NULL,
  chapter_id        INTEGER,
  chapter_title     TEXT,
  narrator          TEXT,
  text_display      TEXT NOT NULL,                -- full UTF-8 NFC text (with tashkeel for Arabic)
  text_search       TEXT NOT NULL,                -- diacritic-stripped / normalized search text
  sunni_grades_json TEXT NOT NULL DEFAULT '[]',   -- strictly post sunni_grading_lock (0 banned graders)
  edition_local_num TEXT,                         -- e.g. IFB Bengali numbering (1..6940) mapped to canonical_id
  pdf_r2_key        TEXT,                         -- optional linearized PDF in hadith/v1/live/pdfs/
  pdf_page_index    INTEGER,                      -- 0-based PDF.js deep-link page for Urdu/Turkish/Bengali proof
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (canonical_id, edition_id)
);

CREATE INDEX IF NOT EXISTS idx_hadith_translations_canonical
  ON hadith_translations (canonical_id, lang);

CREATE INDEX IF NOT EXISTS idx_hadith_translations_book_chapter
  ON hadith_translations (book_slug, lang, chapter_id);

-- 3. FTS5 External-Content Full-Text Search Index (Arabic, English, Urdu, Turkish, Bengali)
CREATE VIRTUAL TABLE IF NOT EXISTS hadith_translations_fts USING fts5(
  canonical_id UNINDEXED,
  book_slug UNINDEXED,
  lang UNINDEXED,
  narrator,
  text_search,
  content='hadith_translations',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS hadith_translations_ai AFTER INSERT ON hadith_translations BEGIN
  INSERT INTO hadith_translations_fts(rowid, canonical_id, book_slug, lang, narrator, text_search)
  VALUES (new.id, new.canonical_id, new.book_slug, new.lang, coalesce(new.narrator, ''), new.text_search);
END;

CREATE TRIGGER IF NOT EXISTS hadith_translations_ad AFTER DELETE ON hadith_translations BEGIN
  INSERT INTO hadith_translations_fts(hadith_translations_fts, rowid, canonical_id, book_slug, lang, narrator, text_search)
  VALUES ('delete', old.id, old.canonical_id, old.book_slug, old.lang, coalesce(old.narrator, ''), old.text_search);
END;

CREATE TRIGGER IF NOT EXISTS hadith_translations_au AFTER UPDATE ON hadith_translations BEGIN
  INSERT INTO hadith_translations_fts(hadith_translations_fts, rowid, canonical_id, book_slug, lang, narrator, text_search)
  VALUES ('delete', old.id, old.canonical_id, old.book_slug, old.lang, coalesce(old.narrator, ''), old.text_search);
  INSERT INTO hadith_translations_fts(rowid, canonical_id, book_slug, lang, narrator, text_search)
  VALUES (new.id, new.canonical_id, new.book_slug, new.lang, coalesce(new.narrator, ''), new.text_search);
END;

-- 4. Immutable Dual-Check Audit Log (Records Every Gate 1-5 Pass)
CREATE TABLE IF NOT EXISTS hadith_audit_log (
  audit_id              INTEGER PRIMARY KEY AUTOINCREMENT,
  edition_id            TEXT NOT NULL,
  pass_stage            TEXT NOT NULL CHECK (pass_stage IN ('PASS_1_PRE_STAGE', 'PASS_2_PRE_LIVE')),
  status                TEXT NOT NULL CHECK (status IN ('PASSED', 'REJECTED')),
  banned_graders_found  INTEGER NOT NULL DEFAULT 0,
  banned_graders_wiped  INTEGER NOT NULL DEFAULT 0,
  sentinel_check_json   TEXT NOT NULL,
  sha256                TEXT NOT NULL,
  notes                 TEXT,
  audited_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
