-- =============================================================================
-- Lawaih Tadabbur & Guide — Phase 0 Disposable Rollback Rehearsal
-- Strictly removes ONLY tadabbur_* objects; leaves all existing Lawaih tables untouched.
-- =============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.tadabbur_activate_release(UUID, TEXT, BIGINT);
DROP FUNCTION IF EXISTS public.tadabbur_record_review(UUID, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.tadabbur_has_active_grant(UUID, TEXT);
DROP FUNCTION IF EXISTS public.tadabbur_is_revision_live(UUID, TEXT);

DROP TABLE IF EXISTS public.tadabbur_topic_counts CASCADE;
DROP TABLE IF EXISTS public.tadabbur_mistake_reports CASCADE;
DROP TABLE IF EXISTS public.tadabbur_user_progress CASCADE;
DROP TABLE IF EXISTS public.tadabbur_user_bookmarks CASCADE;
DROP TABLE IF EXISTS public.tadabbur_user_study_notes CASCADE;
DROP TABLE IF EXISTS public.tadabbur_user_study_folders CASCADE;
DROP TABLE IF EXISTS public.tadabbur_corpus_meta CASCADE;
DROP TABLE IF EXISTS public.tadabbur_withdrawals CASCADE;
DROP TABLE IF EXISTS public.tadabbur_active_release CASCADE;
DROP TABLE IF EXISTS public.tadabbur_release_items CASCADE;
DROP TABLE IF EXISTS public.tadabbur_releases CASCADE;
DROP TABLE IF EXISTS public.tadabbur_verification_logs CASCADE;
DROP TABLE IF EXISTS public.tadabbur_reviewer_grants CASCADE;
DROP TABLE IF EXISTS public.tadabbur_search_embeddings CASCADE;
DROP TABLE IF EXISTS public.tadabbur_knowledge_relations CASCADE;
DROP TABLE IF EXISTS public.tadabbur_reviewed_issues CASCADE;
DROP TABLE IF EXISTS public.tadabbur_hadith_grades CASCADE;
DROP TABLE IF EXISTS public.tadabbur_hadith_records CASCADE;
DROP TABLE IF EXISTS public.tadabbur_knowledge_entries CASCADE;
DROP TABLE IF EXISTS public.tadabbur_reciter_audio_timings CASCADE;
DROP TABLE IF EXISTS public.tadabbur_word_meanings CASCADE;
DROP TABLE IF EXISTS public.tadabbur_ayah_texts CASCADE;
DROP TABLE IF EXISTS public.tadabbur_token_maps CASCADE;
DROP TABLE IF EXISTS public.tadabbur_verse_layout CASCADE;
DROP TABLE IF EXISTS public.tadabbur_verse_texts CASCADE;
DROP TABLE IF EXISTS public.tadabbur_edition_revisions CASCADE;
DROP TABLE IF EXISTS public.tadabbur_content_editions CASCADE;
DROP TABLE IF EXISTS public.tadabbur_usage_grants CASCADE;
DROP TABLE IF EXISTS public.tadabbur_source_artifacts CASCADE;
DROP TABLE IF EXISTS public.tadabbur_source_exclusions CASCADE;
DROP TABLE IF EXISTS public.tadabbur_quran_words CASCADE;
DROP TABLE IF EXISTS public.tadabbur_quran_ayahs CASCADE;
DROP TABLE IF EXISTS public.tadabbur_quran_surahs CASCADE;

DROP FUNCTION IF EXISTS public.tadabbur_prevent_log_mutation();
DROP FUNCTION IF EXISTS public.tadabbur_enforce_revision_transitions();
DROP FUNCTION IF EXISTS public.tadabbur_enforce_ayah_bounds();

COMMIT;
