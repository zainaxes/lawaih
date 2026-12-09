#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Phase 4 Hadith 6-Book Ingestion & Positive Allowlist Gate
 *
 * Enforces:
 * - Positive allowlists for collections, editions, translators, graders, and editors
 * - Separate approval gates: Sahih Bukhari & Sahih Muslim first, then four Sunan only after separate approval
 * - Preserves edition-specific numbering schemes (no collision when two editions share a local number)
 * - Rejects mixed/unattributed material, unapproved grading authorities, and mislabelled Ijma
 * - Never removes a grade to imply another; never asserts global authenticity from a collection name
 * - Tracks all 6 book queues and persists unresolved locators cleanly
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SIX_HADITH_BOOKS = [
  { id: 'sahih_bukhari', title: 'Sahih al-Bukhari', tier: 'primary', separate_approval_required: false },
  { id: 'sahih_muslim', title: 'Sahih Muslim', tier: 'primary', separate_approval_required: false },
  { id: 'sunan_abi_dawud', title: 'Sunan Abi Dawud', tier: 'sunan', separate_approval_required: true },
  { id: 'jami_tirmidhi', title: 'Jami at-Tirmidhi', tier: 'sunan', separate_approval_required: true },
  { id: 'sunan_nasai', title: 'Sunan an-Nasai', tier: 'sunan', separate_approval_required: true },
  { id: 'sunan_ibn_majah', title: 'Sunan Ibn Majah', tier: 'sunan', separate_approval_required: true },
];

export const MASAIL_TARGET_COUNT = 2000;

export function createHadithIngestionPipeline({
  approvedBooks = ['sahih_bukhari', 'sahih_muslim'],
  allowedEditions = [],
  allowedTranslators = [],
  allowedGraders = [],
} = {}) {
  const approvedBookSet = new Set(approvedBooks);
  const editionSet = new Set(allowedEditions);
  const translatorSet = new Set(allowedTranslators);
  const graderSet = new Set(allowedGraders);

  const recordsByCanonicalKey = new Map();
  const heldRecords = [];
  const unresolvedLocators = [];

  function canonicalKey(rec) {
    // Edition + numbering_scheme + local_number prevents collisions between editions
    return `${rec.collection_id}::${rec.edition_id}::${rec.numbering_scheme}::${rec.local_number}`;
  }

  return {
    ingestRecord(rec) {
      const reasons = [];

      if (!SIX_HADITH_BOOKS.some((b) => b.id === rec.collection_id)) {
        reasons.push('UNKNOWN_COLLECTION');
      }
      const bookMeta = SIX_HADITH_BOOKS.find((b) => b.id === rec.collection_id);
      if (bookMeta?.separate_approval_required && !approvedBookSet.has(rec.collection_id)) {
        reasons.push('SUNAN_SEPARATE_APPROVAL_REQUIRED');
      }
      if (!rec.edition_id || !editionSet.has(rec.edition_id)) {
        reasons.push('EDITION_NOT_ALLOWLISTED');
      }
      if (!rec.numbering_scheme || !rec.local_number) {
        reasons.push('MISSING_NUMBERING_SCHEME_OR_LOCAL_NUMBER');
      }
      if (!rec.arabic_text || typeof rec.arabic_text !== 'string' || !rec.arabic_text.trim()) {
        reasons.push('MISSING_ARABIC_TEXT');
      }
      if (!rec.attribution || !String(rec.attribution).trim()) {
        reasons.push('UNATTRIBUTED_MATERIAL');
      }
      if (rec.translation_text && (!rec.translator || !translatorSet.has(rec.translator))) {
        reasons.push('TRANSLATOR_NOT_ALLOWLISTED');
      }
      // Grading rule: if any grade is present, exact grading authority MUST be allowlisted
      if (rec.grade_label) {
        if (!rec.grading_authority || !graderSet.has(rec.grading_authority)) {
          reasons.push('UNAPPROVED_GRADING_AUTHORITY');
        }
      }
      if (rec.grade_stripped_implied === true) {
        reasons.push('GRADE_REMOVAL_FORBIDDEN');
      }
      if (rec.global_authenticity_assumed === true) {
        reasons.push('GLOBAL_COLLECTION_AUTHENTICITY_FORBIDDEN');
      }
      if (rec.ijma_claimed === true && rec.ijma_explicit_mufti_approval !== true) {
        reasons.push('UNAPPROVED_IJMA_CLAIM');
      }
      if (rec.mixed_edition_detected === true) {
        reasons.push('MIXED_EDITION_REJECTED');
      }

      const key = canonicalKey(rec);

      if (reasons.length > 0) {
        const held = {
          canonical_key: key,
          collection_id: rec.collection_id,
          edition_id: rec.edition_id,
          local_number: rec.local_number,
          language: rec.language || 'ar',
          reasons,
          status: 'held',
        };
        heldRecords.push(held);
        unresolvedLocators.push({
          locator: key,
          reason: reasons.join(','),
        });
        return { ok: false, status: 'held', reasons, canonical_key: key };
      }

      // Check contradictory duplicate under the EXACT same canonical key
      const existing = recordsByCanonicalKey.get(key);
      if (existing && existing.arabic_text !== rec.arabic_text) {
        existing.status = 'disputed';
        existing.dispute_reason = 'CONTRADICTORY_TEXT_AT_SAME_CANONICAL_LOCATOR';
        heldRecords.push({
          canonical_key: key,
          collection_id: rec.collection_id,
          edition_id: rec.edition_id,
          local_number: rec.local_number,
          language: rec.language || 'ar',
          reasons: ['CONTRADICTORY_RECORD_DISPUTED'],
          status: 'disputed',
        });
        return { ok: false, status: 'disputed', reasons: ['CONTRADICTORY_RECORD_DISPUTED'], canonical_key: key };
      }

      const digest = crypto
        .createHash('sha256')
        .update(JSON.stringify({ key, arabic_text: rec.arabic_text, chain: rec.chain || null, body: rec.body || null }))
        .digest('hex');

      const stored = {
        canonical_key: key,
        collection_id: rec.collection_id,
        edition_id: rec.edition_id,
        book_number: rec.book_number ?? null,
        chapter_title: rec.chapter_title ?? null,
        local_number: String(rec.local_number),
        numbering_scheme: rec.numbering_scheme,
        arabic_text: rec.arabic_text,
        chain: rec.chain ?? null,
        body: rec.body ?? null,
        attribution: rec.attribution,
        variant_relations: rec.variant_relations ?? [],
        translation_text: rec.translation_text ?? null,
        translator: rec.translator ?? null,
        grade_label: rec.grade_label ?? null,
        grading_authority: rec.grading_authority ?? null,
        language: rec.language || 'ar',
        trust_root: rec.trust_root || 'fixture',
        payload_digest: digest,
        status: 'eligible_for_review',
      };
      recordsByCanonicalKey.set(key, stored);
      return { ok: true, status: 'eligible_for_review', canonical_key: key, record: stored };
    },

    getSummary() {
      const byBook = {};
      for (const b of SIX_HADITH_BOOKS) {
        const eligible = Array.from(recordsByCanonicalKey.values()).filter(
          (r) => r.collection_id === b.id && r.status === 'eligible_for_review'
        );
        const disputed = Array.from(recordsByCanonicalKey.values()).filter(
          (r) => r.collection_id === b.id && r.status === 'disputed'
        );
        const held = heldRecords.filter((h) => h.collection_id === b.id);
        byBook[b.id] = {
          title: b.title,
          tier: b.tier,
          separate_approval_required: b.separate_approval_required,
          eligible_count: eligible.length,
          disputed_count: disputed.length,
          held_count: held.length,
          real_corpus_status: 'CONTENT_HOLD',
        };
      }
      return {
        total_eligible: Array.from(recordsByCanonicalKey.values()).filter((r) => r.status === 'eligible_for_review').length,
        total_disputed: Array.from(recordsByCanonicalKey.values()).filter((r) => r.status === 'disputed').length,
        total_held: heldRecords.length,
        unresolved_locators: unresolvedLocators,
        by_book: byBook,
      };
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(
    JSON.stringify(
      {
        tool: 'ingest-hadith-tier2',
        books: SIX_HADITH_BOOKS.map((b) => b.id),
        masail_target: MASAIL_TARGET_COUNT,
        status: 'READY',
      },
      null,
      2
    )
  );
}
