-- =============================================================================
-- Lawaih Tadabbur & Guide — Phase 0 Additive Foundation Migration
-- Date: 2026-12-09
-- Policy: Strictly additive. Does NOT alter or duplicate existing users, tracks,
--         or auth tables. All public access is authorized via active_release
--         membership + non-withdrawn status, NEVER draft/status flags alone.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Canonical Structural Anchors (quran_surahs, quran_ayahs, quran_words)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tadabbur_quran_surahs (
  surah_id INTEGER PRIMARY KEY CHECK (surah_id BETWEEN 1 AND 114),
  expected_count INTEGER NOT NULL CHECK (expected_count > 0 AND expected_count <= 286),
  has_opening_header BOOLEAN NOT NULL,
  numbering_scheme TEXT NOT NULL DEFAULT 'hafs-kufi-6236',
  revelation_order INTEGER CHECK (revelation_order IS NULL OR revelation_order BETWEEN 1 AND 114),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Chapters 1 (counted Bismillah) and 9 (no Bismillah) have no separate opening header
  CONSTRAINT tadabbur_surah_header_rule CHECK (
    (surah_id IN (1, 9) AND has_opening_header = FALSE)
    OR (surah_id NOT IN (1, 9) AND has_opening_header = TRUE)
  )
);

CREATE TABLE IF NOT EXISTS public.tadabbur_quran_ayahs (
  surah_id INTEGER NOT NULL REFERENCES public.tadabbur_quran_surahs(surah_id) ON DELETE RESTRICT,
  ayah_number INTEGER NOT NULL CHECK (ayah_number > 0),
  anchor_key TEXT GENERATED ALWAYS AS (surah_id::TEXT || ':' || ayah_number::TEXT) STORED UNIQUE,
  numbering_scheme TEXT NOT NULL DEFAULT 'hafs-kufi-6236',
  PRIMARY KEY (surah_id, ayah_number)
);

-- Enforce ayah_number <= expected_count of parent surah
CREATE OR REPLACE FUNCTION public.tadabbur_enforce_ayah_bounds()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_expected INTEGER;
BEGIN
  SELECT expected_count INTO v_expected
  FROM public.tadabbur_quran_surahs
  WHERE surah_id = NEW.surah_id;

  IF v_expected IS NULL THEN
    RAISE EXCEPTION 'Unknown surah_id %', NEW.surah_id;
  END IF;

  IF NEW.ayah_number < 1 OR NEW.ayah_number > v_expected THEN
    RAISE EXCEPTION 'ayah_number % out of bounds for surah % (expected 1..%)', NEW.ayah_number, NEW.surah_id, v_expected;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tadabbur_ayah_bounds ON public.tadabbur_quran_ayahs;
CREATE TRIGGER trg_tadabbur_ayah_bounds
BEFORE INSERT OR UPDATE ON public.tadabbur_quran_ayahs
FOR EACH ROW EXECUTE FUNCTION public.tadabbur_enforce_ayah_bounds();

CREATE TABLE IF NOT EXISTS public.tadabbur_quran_words (
  word_id TEXT PRIMARY KEY,
  surah_id INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  word_position INTEGER NOT NULL CHECK (word_position > 0),
  numbering_scheme TEXT NOT NULL DEFAULT 'hafs-kufi-6236',
  UNIQUE (surah_id, ayah_number, word_position, numbering_scheme),
  FOREIGN KEY (surah_id, ayah_number)
    REFERENCES public.tadabbur_quran_ayahs(surah_id, ayah_number) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- 2. Provenance, Rights, Exclusions, Editions & Immutable Revisions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tadabbur_source_exclusions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_identifier TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  recorded_by UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tadabbur_source_artifacts (
  artifact_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sha256 TEXT NOT NULL UNIQUE CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  source_url TEXT,
  export_flags TEXT,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  byte_length BIGINT NOT NULL CHECK (byte_length > 0),
  storage_key TEXT NOT NULL UNIQUE,
  parser_version TEXT NOT NULL,
  encoding TEXT NOT NULL DEFAULT 'utf-8',
  created_by UUID NOT NULL
);

CREATE TABLE IF NOT EXISTS public.tadabbur_usage_grants (
  grant_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id UUID REFERENCES public.tadabbur_source_artifacts(artifact_id) ON DELETE RESTRICT,
  evidence_ref TEXT NOT NULL,
  permitted_storage BOOLEAN NOT NULL DEFAULT FALSE,
  permitted_transform BOOLEAN NOT NULL DEFAULT FALSE,
  permitted_embed BOOLEAN NOT NULL DEFAULT FALSE,
  permitted_display BOOLEAN NOT NULL DEFAULT FALSE,
  permitted_offline BOOLEAN NOT NULL DEFAULT FALSE,
  permitted_clips BOOLEAN NOT NULL DEFAULT FALSE,
  permitted_commercial BOOLEAN NOT NULL DEFAULT FALSE,
  permitted_third_party_ai BOOLEAN NOT NULL DEFAULT FALSE,
  geography TEXT NOT NULL DEFAULT 'worldwide',
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  withdrawn_at TIMESTAMPTZ,
  attribution_notice TEXT NOT NULL,
  recorded_by UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tadabbur_content_editions (
  edition_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN (
    'script', 'translation', 'commentary', 'context', 'glossary',
    'layout', 'font', 'recitation', 'timing', 'brief', 'hadith', 'ruling', 'reviewed_answer'
  )),
  work_title TEXT NOT NULL,
  source_language TEXT NOT NULL,
  locale_tag TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('rtl', 'ltr')),
  script_code TEXT NOT NULL DEFAULT 'none',
  translator TEXT,
  editor TEXT,
  publisher TEXT,
  numbering_system TEXT NOT NULL DEFAULT 'hafs-kufi-6236',
  rights_grant_id UUID REFERENCES public.tadabbur_usage_grants(grant_id) ON DELETE RESTRICT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tadabbur_editions_default_unique
  ON public.tadabbur_content_editions (kind, locale_tag, script_code)
  WHERE is_default = TRUE;

CREATE TABLE IF NOT EXISTS public.tadabbur_edition_revisions (
  revision_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id UUID NOT NULL REFERENCES public.tadabbur_content_editions(edition_id) ON DELETE RESTRICT,
  parent_revision_id UUID REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  source_artifact_id UUID REFERENCES public.tadabbur_source_artifacts(artifact_id) ON DELETE RESTRICT,
  parser_digest TEXT NOT NULL CHECK (parser_digest ~ '^[0-9a-f]{64}$'),
  payload_digest TEXT NOT NULL CHECK (payload_digest ~ '^[0-9a-f]{64}$'),
  created_by UUID NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN (
    'draft', 'in_review', 'verified', 'published', 'rejected', 'withdrawn'
  )),
  state_version INTEGER NOT NULL DEFAULT 1 CHECK (state_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (edition_id, revision_id)
);

-- Enforce immutable payload_digest and valid state machine transitions
CREATE OR REPLACE FUNCTION public.tadabbur_enforce_revision_transitions()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.payload_digest <> OLD.payload_digest OR NEW.parser_digest <> OLD.parser_digest THEN
    RAISE EXCEPTION 'Revision payload/parser digests are immutable; create a new draft revision instead.';
  END IF;

  IF NEW.state <> OLD.state THEN
    IF NOT (
      (OLD.state = 'draft' AND NEW.state = 'in_review') OR
      (OLD.state = 'in_review' AND NEW.state IN ('verified', 'rejected')) OR
      (OLD.state = 'verified' AND NEW.state IN ('published', 'withdrawn')) OR
      (OLD.state = 'published' AND NEW.state = 'withdrawn')
    ) THEN
      RAISE EXCEPTION 'Invalid revision state transition: % -> %', OLD.state, NEW.state;
    END IF;
    NEW.state_version := OLD.state_version + 1;
    NEW.updated_at := NOW();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tadabbur_revision_transitions ON public.tadabbur_edition_revisions;
CREATE TRIGGER trg_tadabbur_revision_transitions
BEFORE UPDATE ON public.tadabbur_edition_revisions
FOR EACH ROW EXECUTE FUNCTION public.tadabbur_enforce_revision_transitions();

-- -----------------------------------------------------------------------------
-- 3. Script Texts, Layout, Token Maps, Study Layers & Recitation Timings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tadabbur_verse_texts (
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  surah_id INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  verbatim_text TEXT NOT NULL CHECK (length(verbatim_text) > 0),
  verse_sha256 TEXT NOT NULL CHECK (verse_sha256 ~ '^[0-9a-f]{64}$'),
  normalized_search TEXT NOT NULL,
  PRIMARY KEY (revision_id, surah_id, ayah_number),
  FOREIGN KEY (surah_id, ayah_number)
    REFERENCES public.tadabbur_quran_ayahs(surah_id, ayah_number) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_tadabbur_verse_texts_search
  ON public.tadabbur_verse_texts USING gin (to_tsvector('simple', normalized_search));

CREATE TABLE IF NOT EXISTS public.tadabbur_verse_layout (
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  surah_id INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  page_number INTEGER CHECK (page_number IS NULL OR page_number > 0),
  juz_number INTEGER CHECK (juz_number IS NULL OR juz_number BETWEEN 1 AND 30),
  hizb_quarter INTEGER CHECK (hizb_quarter IS NULL OR hizb_quarter BETWEEN 1 AND 240),
  ruku_number INTEGER CHECK (ruku_number IS NULL OR ruku_number > 0),
  manzil_number INTEGER CHECK (manzil_number IS NULL OR manzil_number BETWEEN 1 AND 7),
  sajdah_type TEXT CHECK (sajdah_type IS NULL OR sajdah_type IN ('wajib_hanafi', 'recommended')),
  header_text TEXT,
  PRIMARY KEY (revision_id, surah_id, ayah_number),
  FOREIGN KEY (surah_id, ayah_number)
    REFERENCES public.tadabbur_quran_ayahs(surah_id, ayah_number) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.tadabbur_token_maps (
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  surah_id INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  local_position INTEGER NOT NULL CHECK (local_position > 0),
  token_text TEXT NOT NULL CHECK (length(token_text) > 0),
  char_start INTEGER NOT NULL CHECK (char_start >= 0),
  char_end INTEGER NOT NULL CHECK (char_end > char_start),
  stop_mark TEXT,
  anchor_word_start INTEGER NOT NULL CHECK (anchor_word_start > 0),
  anchor_word_end INTEGER NOT NULL CHECK (anchor_word_end >= anchor_word_start),
  PRIMARY KEY (revision_id, surah_id, ayah_number, local_position),
  FOREIGN KEY (surah_id, ayah_number)
    REFERENCES public.tadabbur_quran_ayahs(surah_id, ayah_number) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.tadabbur_ayah_texts (
  passage_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  layer_kind TEXT NOT NULL CHECK (layer_kind IN ('translation', 'commentary', 'context', 'brief')),
  start_surah INTEGER NOT NULL,
  start_ayah INTEGER NOT NULL,
  end_surah INTEGER NOT NULL,
  end_ayah INTEGER NOT NULL,
  content TEXT NOT NULL CHECK (length(btrim(content)) > 0),
  source_locator TEXT NOT NULL,
  content_sha256 TEXT NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT tadabbur_ordered_range CHECK (
    start_surah < end_surah OR (start_surah = end_surah AND start_ayah <= end_ayah)
  ),
  FOREIGN KEY (start_surah, start_ayah)
    REFERENCES public.tadabbur_quran_ayahs(surah_id, ayah_number) ON DELETE RESTRICT,
  FOREIGN KEY (end_surah, end_ayah)
    REFERENCES public.tadabbur_quran_ayahs(surah_id, ayah_number) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_tadabbur_ayah_texts_range
  ON public.tadabbur_ayah_texts (revision_id, start_surah, start_ayah, end_surah, end_ayah);

CREATE TABLE IF NOT EXISTS public.tadabbur_word_meanings (
  meaning_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  word_id TEXT NOT NULL REFERENCES public.tadabbur_quran_words(word_id) ON DELETE RESTRICT,
  locale_tag TEXT NOT NULL,
  gloss TEXT NOT NULL CHECK (length(btrim(gloss)) > 0),
  root_triliteral TEXT,
  morphology_note TEXT,
  source_locator TEXT NOT NULL,
  UNIQUE (revision_id, word_id, locale_tag)
);

CREATE TABLE IF NOT EXISTS public.tadabbur_reciter_audio_timings (
  timing_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  recording_id TEXT NOT NULL,
  recording_sha256 TEXT NOT NULL CHECK (recording_sha256 ~ '^[0-9a-f]{64}$'),
  surah_id INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  word_position INTEGER CHECK (word_position IS NULL OR word_position > 0),
  time_origin TEXT NOT NULL CHECK (time_origin IN ('per_ayah', 'full_surah')),
  start_ms INTEGER NOT NULL CHECK (start_ms >= 0),
  end_ms INTEGER NOT NULL CHECK (end_ms > start_ms),
  recording_duration_ms INTEGER NOT NULL CHECK (recording_duration_ms >= end_ms),
  boundary_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
    boundary_status IN ('verified', 'uncertain_disabled', 'unverified')
  ),
  FOREIGN KEY (surah_id, ayah_number)
    REFERENCES public.tadabbur_quran_ayahs(surah_id, ayah_number) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- 4. Knowledge Entries, Hadith, Reviewed Masail, Relations & Embeddings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tadabbur_knowledge_entries (
  entry_id TEXT NOT NULL,
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'quran_excerpt', 'hadith_excerpt', 'tafsir_excerpt', 'fiqh_excerpt', 'reviewed_answer'
  )),
  locale_tag TEXT NOT NULL,
  slug TEXT,
  title TEXT NOT NULL,
  body_text TEXT NOT NULL CHECK (length(btrim(body_text)) > 0),
  source_locator TEXT NOT NULL,
  school TEXT NOT NULL DEFAULT 'sunni_hanafi',
  is_consensus_claim BOOLEAN NOT NULL DEFAULT FALSE,
  consensus_approval_ref TEXT,
  payload_sha256 TEXT NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  normalized_search TEXT NOT NULL,
  PRIMARY KEY (entry_id, revision_id),
  CONSTRAINT tadabbur_consensus_proof_required CHECK (
    NOT is_consensus_claim OR consensus_approval_ref IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tadabbur_knowledge_slug_rev
  ON public.tadabbur_knowledge_entries (slug, locale_tag, revision_id)
  WHERE slug IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tadabbur_knowledge_search
  ON public.tadabbur_knowledge_entries USING gin (to_tsvector('simple', normalized_search));

CREATE TABLE IF NOT EXISTS public.tadabbur_hadith_records (
  hadith_id TEXT NOT NULL,
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  collection_slug TEXT NOT NULL CHECK (collection_slug IN (
    'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'
  )),
  edition_slug TEXT NOT NULL,
  volume_label TEXT,
  chapter_key TEXT NOT NULL,
  chapter_title TEXT NOT NULL,
  sequence_order INTEGER NOT NULL CHECK (sequence_order > 0),
  locator_text TEXT NOT NULL,
  variant_of TEXT,
  isnad_chain TEXT,
  matn_arabic TEXT NOT NULL CHECK (length(btrim(matn_arabic)) > 0),
  translation_text TEXT,
  translation_locale TEXT,
  canonical_sha256 TEXT NOT NULL CHECK (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (hadith_id, revision_id)
);

CREATE TABLE IF NOT EXISTS public.tadabbur_hadith_grades (
  grade_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hadith_id TEXT NOT NULL,
  revision_id UUID NOT NULL,
  grade_label TEXT NOT NULL,
  grader_name TEXT NOT NULL,
  grader_source TEXT NOT NULL,
  grading_scope TEXT NOT NULL,
  is_allowlisted_grader BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY (hadith_id, revision_id)
    REFERENCES public.tadabbur_hadith_records(hadith_id, revision_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.tadabbur_reviewed_issues (
  issue_id TEXT NOT NULL,
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  locale_tag TEXT NOT NULL,
  slug TEXT NOT NULL,
  subject_area TEXT NOT NULL,
  question_variants JSONB NOT NULL DEFAULT '[]'::JSONB,
  required_facts JSONB NOT NULL DEFAULT '[]'::JSONB,
  applicability_scope TEXT NOT NULL,
  exceptions JSONB NOT NULL DEFAULT '[]'::JSONB,
  disqualifying_facts JSONB NOT NULL DEFAULT '[]'::JSONB,
  safe_followups JSONB NOT NULL DEFAULT '[]'::JSONB,
  escalation_policy TEXT NOT NULL DEFAULT 'none' CHECK (
    escalation_policy IN ('none', 'mufti_referral', 'urgent_support')
  ),
  reviewed_answer TEXT NOT NULL CHECK (length(btrim(reviewed_answer)) > 0),
  issuing_body TEXT NOT NULL,
  source_locator TEXT NOT NULL,
  mufti_approval_id UUID NOT NULL,
  canonical_sha256 TEXT NOT NULL CHECK (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (issue_id, revision_id)
);

CREATE TABLE IF NOT EXISTS public.tadabbur_knowledge_relations (
  relation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_entry_id TEXT NOT NULL,
  source_revision_id UUID NOT NULL,
  target_entry_id TEXT NOT NULL,
  target_revision_id UUID NOT NULL,
  relation_type TEXT NOT NULL CHECK (
    relation_type IN ('supports', 'limits', 'contextualizes', 'conflicts', 'related')
  ),
  reviewer_log_id UUID,
  CHECK (NOT (source_entry_id = target_entry_id AND source_revision_id = target_revision_id)),
  FOREIGN KEY (source_entry_id, source_revision_id)
    REFERENCES public.tadabbur_knowledge_entries(entry_id, revision_id) ON DELETE RESTRICT,
  FOREIGN KEY (target_entry_id, target_revision_id)
    REFERENCES public.tadabbur_knowledge_entries(entry_id, revision_id) ON DELETE RESTRICT
);

-- Embeddings stored separately by model/version/dimension (no speculative live vector index)
CREATE TABLE IF NOT EXISTS public.tadabbur_search_embeddings (
  entry_id TEXT NOT NULL,
  revision_id UUID NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  preprocessing_version TEXT NOT NULL,
  dimensions INTEGER NOT NULL CHECK (dimensions IN (384, 768, 1024, 1536)),
  embedding_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (entry_id, revision_id, model_name, model_version, preprocessing_version),
  FOREIGN KEY (entry_id, revision_id)
    REFERENCES public.tadabbur_knowledge_entries(entry_id, revision_id) ON DELETE CASCADE
);

-- -----------------------------------------------------------------------------
-- 5. Reviewer Grants, Append-Only Verification Logs, Releases & Withdrawals
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tadabbur_reviewer_grants (
  grant_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  role_kind TEXT NOT NULL CHECK (role_kind IN ('editor', 'reviewer', 'mufti_reviewer', 'publisher', 'indexer', 'backup_worker')),
  scope_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  locale_tags TEXT[] NOT NULL DEFAULT ARRAY['ar', 'ur', 'en']::TEXT[],
  qualifications TEXT NOT NULL,
  granted_by UUID NOT NULL,
  valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_tadabbur_reviewer_grants_user
  ON public.tadabbur_reviewer_grants (user_id, role_kind)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.tadabbur_verification_logs (
  log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  actor_id UUID NOT NULL,
  actor_role TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('submitted', 'verified', 'rejected', 'published', 'withdrawn')),
  reviewed_digest TEXT NOT NULL CHECK (reviewed_digest ~ '^[0-9a-f]{64}$'),
  source_locator TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Strictly append-only verification logs
CREATE OR REPLACE FUNCTION public.tadabbur_prevent_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'tadabbur_verification_logs is append-only; UPDATE and DELETE are forbidden.';
END;
$$;

DROP TRIGGER IF EXISTS trg_tadabbur_logs_immutable ON public.tadabbur_verification_logs;
CREATE TRIGGER trg_tadabbur_logs_immutable
BEFORE UPDATE OR DELETE ON public.tadabbur_verification_logs
FOR EACH ROW EXECUTE FUNCTION public.tadabbur_prevent_log_mutation();

CREATE TABLE IF NOT EXISTS public.tadabbur_releases (
  release_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'staging' CHECK (environment IN ('local', 'staging', 'production')),
  release_sequence BIGINT NOT NULL CHECK (release_sequence > 0),
  prior_sequence BIGINT,
  manifest_digest TEXT NOT NULL CHECK (manifest_digest ~ '^[0-9a-f]{64}$'),
  manifest_signature TEXT NOT NULL,
  signing_key_id TEXT NOT NULL,
  min_reader_version TEXT NOT NULL DEFAULT '1.0.32',
  published_by UUID NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, release_sequence)
);

CREATE TABLE IF NOT EXISTS public.tadabbur_release_items (
  release_id UUID NOT NULL REFERENCES public.tadabbur_releases(release_id) ON DELETE RESTRICT,
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  edition_id UUID NOT NULL REFERENCES public.tadabbur_content_editions(edition_id) ON DELETE RESTRICT,
  PRIMARY KEY (release_id, revision_id)
);

CREATE TABLE IF NOT EXISTS public.tadabbur_active_release (
  environment TEXT PRIMARY KEY CHECK (environment IN ('local', 'staging', 'production')),
  release_id UUID NOT NULL REFERENCES public.tadabbur_releases(release_id) ON DELETE RESTRICT,
  release_sequence BIGINT NOT NULL,
  updated_by UUID NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tadabbur_withdrawals (
  withdrawal_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id UUID NOT NULL REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  reason_code TEXT NOT NULL,
  withdrawn_by UUID NOT NULL,
  withdrawn_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tadabbur_withdrawals_rev
  ON public.tadabbur_withdrawals (revision_id);

CREATE TABLE IF NOT EXISTS public.tadabbur_corpus_meta (
  meta_key TEXT PRIMARY KEY,
  meta_value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 6. Private User Study Data (Strict Owner Isolation & Composite Folder FK)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tadabbur_user_study_folders (
  owner_id UUID NOT NULL,
  folder_id UUID NOT NULL DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, folder_id)
);

CREATE TABLE IF NOT EXISTS public.tadabbur_user_study_notes (
  note_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('ayah', 'word', 'issue')),
  target_id TEXT NOT NULL,
  folder_id UUID,
  body_text TEXT NOT NULL CHECK (length(body_text) <= 8000),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Composite FK guarantees a user can NEVER link another account's folder
  FOREIGN KEY (owner_id, folder_id)
    REFERENCES public.tadabbur_user_study_folders(owner_id, folder_id)
    ON DELETE SET NULL (folder_id)
);

CREATE INDEX IF NOT EXISTS idx_tadabbur_notes_owner ON public.tadabbur_user_study_notes (owner_id, target_type, target_id);

CREATE TABLE IF NOT EXISTS public.tadabbur_user_bookmarks (
  owner_id UUID NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('ayah', 'word', 'issue')),
  target_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS public.tadabbur_user_progress (
  owner_id UUID NOT NULL,
  surah_id INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  studied BOOLEAN NOT NULL DEFAULT FALSE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, surah_id, ayah_number),
  FOREIGN KEY (surah_id, ayah_number)
    REFERENCES public.tadabbur_quran_ayahs(surah_id, ayah_number) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- 7. Mistake Reports & Coarse Allowlisted Topic Counts (No Raw Questions!)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tadabbur_mistake_reports (
  report_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  target_type TEXT NOT NULL CHECK (target_type IN ('ayah', 'word', 'issue', 'hadith', 'audio')),
  target_id TEXT NOT NULL,
  revision_id UUID REFERENCES public.tadabbur_edition_revisions(revision_id) ON DELETE RESTRICT,
  release_id UUID REFERENCES public.tadabbur_releases(release_id) ON DELETE RESTRICT,
  reason_code TEXT NOT NULL CHECK (reason_code IN (
    'text_mismatch', 'diacritic_error', 'translation_issue', 'audio_timing', 'attribution_error', 'other'
  )),
  optional_details TEXT CHECK (optional_details IS NULL OR length(optional_details) <= 1000),
  triage_state TEXT NOT NULL DEFAULT 'open' CHECK (triage_state IN ('open', 'triaged', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tadabbur_topic_counts (
  topic_slug TEXT PRIMARY KEY CHECK (topic_slug IN (
    'purification', 'prayer', 'fasting', 'zakat', 'hajj', 'trade', 'family', 'quran_study', 'hadith_study', 'general_fiqh'
  )),
  request_count BIGINT NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 8. Active-Release Helper & Transactional Privileged RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tadabbur_is_revision_live(p_revision_id UUID, p_env TEXT DEFAULT 'production')
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tadabbur_active_release ar
    JOIN public.tadabbur_release_items ri ON ri.release_id = ar.release_id
    JOIN public.tadabbur_edition_revisions er ON er.revision_id = ri.revision_id
    WHERE ar.environment = p_env
      AND ri.revision_id = p_revision_id
      AND er.state = 'published'
      AND NOT EXISTS (
        SELECT 1 FROM public.tadabbur_withdrawals w WHERE w.revision_id = p_revision_id
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.tadabbur_has_active_grant(p_user_id UUID, p_role TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tadabbur_reviewer_grants g
    WHERE g.user_id = p_user_id
      AND g.role_kind = p_role
      AND g.revoked_at IS NULL
      AND g.valid_from <= NOW()
      AND (g.expires_at IS NULL OR g.expires_at > NOW())
  );
$$;

-- Record independent review (forbids self-approval and checks active grant + digest)
CREATE OR REPLACE FUNCTION public.tadabbur_record_review(
  p_revision_id UUID,
  p_expected_digest TEXT,
  p_decision TEXT,
  p_source_locator TEXT,
  p_reason_code TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_rev public.tadabbur_edition_revisions%ROWTYPE;
  v_kind TEXT;
  v_log_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_decision NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'Invalid review decision: %', p_decision;
  END IF;

  SELECT * INTO v_rev
  FROM public.tadabbur_edition_revisions
  WHERE revision_id = p_revision_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Revision not found';
  END IF;

  IF v_rev.state <> 'in_review' THEN
    RAISE EXCEPTION 'Revision must be in_review (actual: %)', v_rev.state;
  END IF;

  IF v_rev.payload_digest <> p_expected_digest THEN
    RAISE EXCEPTION 'Stale digest mismatch; reload candidate diff';
  END IF;

  IF v_rev.created_by = v_actor THEN
    RAISE EXCEPTION 'Self-approval forbidden: independent reviewer required';
  END IF;

  SELECT kind INTO v_kind
  FROM public.tadabbur_content_editions
  WHERE edition_id = v_rev.edition_id;

  IF v_kind IN ('ruling', 'reviewed_answer') THEN
    IF NOT public.tadabbur_has_active_grant(v_actor, 'mufti_reviewer') THEN
      RAISE EXCEPTION 'Qualified Mufti reviewer grant required for rulings';
    END IF;
  ELSE
    IF NOT (
      public.tadabbur_has_active_grant(v_actor, 'reviewer')
      OR public.tadabbur_has_active_grant(v_actor, 'mufti_reviewer')
    ) THEN
      RAISE EXCEPTION 'Active reviewer grant required';
    END IF;
  END IF;

  UPDATE public.tadabbur_edition_revisions
  SET state = p_decision
  WHERE revision_id = p_revision_id;

  INSERT INTO public.tadabbur_verification_logs (
    revision_id, actor_id, actor_role, decision, reviewed_digest, source_locator, reason_code
  ) VALUES (
    p_revision_id,
    v_actor,
    CASE WHEN v_kind IN ('ruling', 'reviewed_answer') THEN 'mufti_reviewer' ELSE 'reviewer' END,
    p_decision,
    v_rev.payload_digest,
    p_source_locator,
    p_reason_code
  ) RETURNING log_id INTO v_log_id;

  RETURN v_log_id;
END;
$$;

-- Transactional, idempotent CAS release activation (publisher only)
CREATE OR REPLACE FUNCTION public.tadabbur_activate_release(
  p_release_id UUID,
  p_environment TEXT,
  p_expected_prior_sequence BIGINT
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_rel public.tadabbur_releases%ROWTYPE;
  v_cur public.tadabbur_active_release%ROWTYPE;
  v_unverified_count INTEGER;
BEGIN
  IF v_actor IS NULL OR NOT public.tadabbur_has_active_grant(v_actor, 'publisher') THEN
    RAISE EXCEPTION 'Active publisher grant required';
  END IF;

  SELECT * INTO v_rel
  FROM public.tadabbur_releases
  WHERE release_id = p_release_id AND environment = p_environment
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Release not found for environment %', p_environment;
  END IF;

  -- Verify every included revision is verified/published, non-withdrawn, and has non-expired grant
  SELECT COUNT(*) INTO v_unverified_count
  FROM public.tadabbur_release_items ri
  JOIN public.tadabbur_edition_revisions er ON er.revision_id = ri.revision_id
  JOIN public.tadabbur_content_editions ce ON ce.edition_id = ri.edition_id
  LEFT JOIN public.tadabbur_usage_grants ug ON ug.grant_id = ce.rights_grant_id
  WHERE ri.release_id = p_release_id
    AND (
      er.state NOT IN ('verified', 'published')
      OR EXISTS (SELECT 1 FROM public.tadabbur_withdrawals w WHERE w.revision_id = ri.revision_id)
      OR ug.grant_id IS NULL
      OR ug.withdrawn_at IS NOT NULL
      OR (ug.expires_at IS NOT NULL AND ug.expires_at <= NOW())
      OR NOT ug.permitted_display
    );

  IF v_unverified_count > 0 THEN
    RAISE EXCEPTION 'Release contains % unverified, withdrawn, or unpermitted revision(s)', v_unverified_count;
  END IF;

  SELECT * INTO v_cur
  FROM public.tadabbur_active_release
  WHERE environment = p_environment
  FOR UPDATE;

  IF FOUND THEN
    IF v_cur.release_id = p_release_id THEN
      -- Idempotent retry
      RETURN v_cur.release_sequence;
    END IF;
    IF v_cur.release_sequence <> p_expected_prior_sequence THEN
      RAISE EXCEPTION 'Concurrent activation conflict: expected prior seq %, actual %',
        p_expected_prior_sequence, v_cur.release_sequence;
    END IF;
    IF v_rel.release_sequence <= v_cur.release_sequence THEN
      RAISE EXCEPTION 'Release sequence % must exceed active sequence %',
        v_rel.release_sequence, v_cur.release_sequence;
    END IF;
    UPDATE public.tadabbur_active_release
    SET release_id = p_release_id,
        release_sequence = v_rel.release_sequence,
        updated_by = v_actor,
        updated_at = NOW()
    WHERE environment = p_environment;
  ELSE
    IF p_expected_prior_sequence <> 0 THEN
      RAISE EXCEPTION 'Initial activation requires expected_prior_sequence = 0';
    END IF;
    INSERT INTO public.tadabbur_active_release (environment, release_id, release_sequence, updated_by)
    VALUES (p_environment, p_release_id, v_rel.release_sequence, v_actor);
  END IF;

  UPDATE public.tadabbur_edition_revisions
  SET state = 'published'
  WHERE revision_id IN (
    SELECT revision_id FROM public.tadabbur_release_items WHERE release_id = p_release_id
  ) AND state = 'verified';

  RETURN v_rel.release_sequence;
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. Row-Level Security (RLS) & Least-Privilege Grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.tadabbur_quran_surahs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_quran_ayahs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_quran_words ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_source_exclusions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_source_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_usage_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_content_editions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_edition_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_verse_texts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_verse_layout ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_token_maps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_ayah_texts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_word_meanings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_reciter_audio_timings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_knowledge_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_hadith_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_hadith_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_reviewed_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_knowledge_relations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_search_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_reviewer_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_verification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_release_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_active_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_corpus_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_user_study_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_user_study_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_user_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_user_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_mistake_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tadabbur_topic_counts ENABLE ROW LEVEL SECURITY;

-- Public structural anchors (read-only)
DROP POLICY IF EXISTS tadabbur_surahs_public_read ON public.tadabbur_quran_surahs;
CREATE POLICY tadabbur_surahs_public_read ON public.tadabbur_quran_surahs FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS tadabbur_ayahs_public_read ON public.tadabbur_quran_ayahs;
CREATE POLICY tadabbur_ayahs_public_read ON public.tadabbur_quran_ayahs FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS tadabbur_words_public_read ON public.tadabbur_quran_words;
CREATE POLICY tadabbur_words_public_read ON public.tadabbur_quran_words FOR SELECT USING (TRUE);

-- Public content tables: ONLY readable if revision is in active production release & not withdrawn
DROP POLICY IF EXISTS tadabbur_verse_texts_live_read ON public.tadabbur_verse_texts;
CREATE POLICY tadabbur_verse_texts_live_read ON public.tadabbur_verse_texts
  FOR SELECT USING (public.tadabbur_is_revision_live(revision_id, 'production'));

DROP POLICY IF EXISTS tadabbur_verse_layout_live_read ON public.tadabbur_verse_layout;
CREATE POLICY tadabbur_verse_layout_live_read ON public.tadabbur_verse_layout
  FOR SELECT USING (public.tadabbur_is_revision_live(revision_id, 'production'));

DROP POLICY IF EXISTS tadabbur_token_maps_live_read ON public.tadabbur_token_maps;
CREATE POLICY tadabbur_token_maps_live_read ON public.tadabbur_token_maps
  FOR SELECT USING (public.tadabbur_is_revision_live(revision_id, 'production'));

DROP POLICY IF EXISTS tadabbur_ayah_texts_live_read ON public.tadabbur_ayah_texts;
CREATE POLICY tadabbur_ayah_texts_live_read ON public.tadabbur_ayah_texts
  FOR SELECT USING (public.tadabbur_is_revision_live(revision_id, 'production'));

DROP POLICY IF EXISTS tadabbur_word_meanings_live_read ON public.tadabbur_word_meanings;
CREATE POLICY tadabbur_word_meanings_live_read ON public.tadabbur_word_meanings
  FOR SELECT USING (public.tadabbur_is_revision_live(revision_id, 'production'));

DROP POLICY IF EXISTS tadabbur_timings_live_read ON public.tadabbur_reciter_audio_timings;
CREATE POLICY tadabbur_timings_live_read ON public.tadabbur_reciter_audio_timings
  FOR SELECT USING (
    boundary_status = 'verified' AND public.tadabbur_is_revision_live(revision_id, 'production')
  );

DROP POLICY IF EXISTS tadabbur_knowledge_live_read ON public.tadabbur_knowledge_entries;
CREATE POLICY tadabbur_knowledge_live_read ON public.tadabbur_knowledge_entries
  FOR SELECT USING (public.tadabbur_is_revision_live(revision_id, 'production'));

DROP POLICY IF EXISTS tadabbur_hadith_live_read ON public.tadabbur_hadith_records;
CREATE POLICY tadabbur_hadith_live_read ON public.tadabbur_hadith_records
  FOR SELECT USING (public.tadabbur_is_revision_live(revision_id, 'production'));

DROP POLICY IF EXISTS tadabbur_hadith_grades_live_read ON public.tadabbur_hadith_grades;
CREATE POLICY tadabbur_hadith_grades_live_read ON public.tadabbur_hadith_grades
  FOR SELECT USING (
    is_allowlisted_grader = TRUE AND public.tadabbur_is_revision_live(revision_id, 'production')
  );

DROP POLICY IF EXISTS tadabbur_issues_live_read ON public.tadabbur_reviewed_issues;
CREATE POLICY tadabbur_issues_live_read ON public.tadabbur_reviewed_issues
  FOR SELECT USING (public.tadabbur_is_revision_live(revision_id, 'production'));

DROP POLICY IF EXISTS tadabbur_relations_live_read ON public.tadabbur_knowledge_relations;
CREATE POLICY tadabbur_relations_live_read ON public.tadabbur_knowledge_relations
  FOR SELECT USING (
    public.tadabbur_is_revision_live(source_revision_id, 'production')
    AND public.tadabbur_is_revision_live(target_revision_id, 'production')
  );

DROP POLICY IF EXISTS tadabbur_active_release_read ON public.tadabbur_active_release;
CREATE POLICY tadabbur_active_release_read ON public.tadabbur_active_release
  FOR SELECT USING (environment = 'production');

DROP POLICY IF EXISTS tadabbur_withdrawals_read ON public.tadabbur_withdrawals;
CREATE POLICY tadabbur_withdrawals_read ON public.tadabbur_withdrawals
  FOR SELECT USING (TRUE);

-- Private user study data: ONLY the authenticated owner (reviewers/admins cannot read)
DROP POLICY IF EXISTS tadabbur_folders_owner_all ON public.tadabbur_user_study_folders;
CREATE POLICY tadabbur_folders_owner_all ON public.tadabbur_user_study_folders
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS tadabbur_notes_owner_all ON public.tadabbur_user_study_notes;
CREATE POLICY tadabbur_notes_owner_all ON public.tadabbur_user_study_notes
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS tadabbur_bookmarks_owner_all ON public.tadabbur_user_bookmarks;
CREATE POLICY tadabbur_bookmarks_owner_all ON public.tadabbur_user_bookmarks
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS tadabbur_progress_owner_all ON public.tadabbur_user_progress;
CREATE POLICY tadabbur_progress_owner_all ON public.tadabbur_user_progress
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Private administrative & grant tables: zero anon access; scoped reviewer/publisher reads only
DROP POLICY IF EXISTS tadabbur_grants_self_read ON public.tadabbur_reviewer_grants;
CREATE POLICY tadabbur_grants_self_read ON public.tadabbur_reviewer_grants
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tadabbur_logs_staff_read ON public.tadabbur_verification_logs;
CREATE POLICY tadabbur_logs_staff_read ON public.tadabbur_verification_logs
  FOR SELECT USING (
    public.tadabbur_has_active_grant(auth.uid(), 'reviewer')
    OR public.tadabbur_has_active_grant(auth.uid(), 'mufti_reviewer')
    OR public.tadabbur_has_active_grant(auth.uid(), 'publisher')
  );

-- Revoke excessive PUBLIC execute grants on privileged RPCs
REVOKE ALL ON FUNCTION public.tadabbur_record_review(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tadabbur_record_review(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.tadabbur_activate_release(UUID, TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tadabbur_activate_release(UUID, TEXT, BIGINT) TO authenticated;

COMMIT;
