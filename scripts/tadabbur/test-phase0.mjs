#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Phase 0 Automated Exit Test Suite
 * Uses visibly synthetic, nonreligious fixtures only. Zero network calls.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256Hex, verifySurahCandidate, parseStrictJson } from '../verify-surah.mjs';
import {
  assertSafeSourceUrl,
  parseHadithBookExport,
  parseQulWordExport,
  parseReviewerMasailSubmission,
  parseTanzilPipeExport,
  parseTranslationExport,
  readQuarantinedBytes,
} from './adapters.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err.message}`);
    process.exitCode = 1;
  }
}

function buildSyntheticSurah(surahId, count, opts = {}) {
  const verses = [];
  const refVerses = {};
  for (let a = 1; a <= count; a += 1) {
    const text = `SYNTHETIC_ANCHOR_${surahId}_${a} ALPHA BETA GAMMA`;
    const h = sha256Hex(Buffer.from(text, 'utf8'));
    verses.push({
      surah_id: surahId,
      ayah_number: a,
      text,
      sha256: h,
      expected_anchor_words: 4,
      token_map: [
        { local_position: 1, char_start: 0, char_end: text.indexOf(' '), anchor_word_start: 1, anchor_word_end: 1 },
        { local_position: 2, char_start: text.indexOf('ALPHA'), char_end: text.indexOf('ALPHA') + 5, anchor_word_start: 2, anchor_word_end: 2 },
        { local_position: 3, char_start: text.indexOf('BETA'), char_end: text.indexOf('BETA') + 4, anchor_word_start: 3, anchor_word_end: 3 },
        { local_position: 4, char_start: text.indexOf('GAMMA'), char_end: text.indexOf('GAMMA') + 5, anchor_word_start: 4, anchor_word_end: 4 },
      ],
    });
    refVerses[`${surahId}:${a}`] = { text, sha256: h };
  }
  const sourceBytes = Buffer.from(verses.map((v) => `${v.surah_id}|${v.ayah_number}|${v.text}`).join('\n'), 'utf8');
  const sourceSha = sha256Hex(sourceBytes);
  const recSha = sha256Hex('SYNTHETIC_AUDIO_BYTES');
  const manifest = {
    trust_root: 'fixture',
    is_synthetic: true,
    edition_slug: `synthetic-script-s${surahId}`,
    revision_id: `rev-synth-${surahId}-1`,
    surah_id: surahId,
    numbering_scheme: 'hafs-kufi-6236',
    opening_header: surahId !== 1 && surahId !== 9 ? 'SYNTHETIC_OPENING_HEADER' : null,
    source_artifact: {
      sha256: sourceSha,
      export_options: 'synthetic_verbatim_v1',
    },
    rights: {
      evidence_id: 'fixture-ev-001',
      expires_at: '2027-12-31T00:00:00Z',
      permitted_uses: { storage: 'allowed', display: 'allowed' },
    },
    required_uses: ['storage', 'display'],
    verses,
    audio_timings: {
      recording_sha256: recSha,
      duration_ms: 14000,
      allow_overlap: false,
      segments: verses.slice(0, 7).map((v, i) => ({
        anchor: `${surahId}:${v.ayah_number}`,
        word_position: 1,
        start_ms: i * 1500,
        end_ms: i * 1500 + 1200,
      })),
    },
    ...opts,
  };
  manifest.manifest_payload_sha256 = sha256Hex(JSON.stringify(manifest));

  const reference = {
    trust_root: 'fixture',
    source_artifact: { sha256: sourceSha, export_options: 'synthetic_verbatim_v1' },
    verses: refVerses,
    audio_timings: { recording_sha256: recSha },
  };
  return { manifest, reference };
}

console.log('=== Phase 0 Exit Tests ===');

test('1. Valid 7-anchor synthetic Surah 1 passes in fixture mode', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  const res = verifySurahCandidate({ manifest, reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.equal(res.ok, true, JSON.stringify(res.issues));
});

test('2. Fixture ALWAYS fails in release mode', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  const res = verifySurahCandidate({ manifest, reference, mode: 'release', nowIso: '2026-12-09T12:00:00Z' });
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => i.rule === 'FIXTURE_FORBIDDEN_IN_RELEASE'));
  assert.ok(res.issues.some((i) => i.rule === 'SYNTHETIC_CANDIDATE_IN_RELEASE'));
});

test('3. Mutating one character/mark fails VERSE_TEXT_MISMATCH without auto-rewriting', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  delete manifest.manifest_payload_sha256;
  manifest.verses[2].text = manifest.verses[2].text.replace('BETA', 'BET\u064EA');
  manifest.verses[2].sha256 = sha256Hex(Buffer.from(manifest.verses[2].text, 'utf8'));
  const res = verifySurahCandidate({ manifest, reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => i.rule === 'VERSE_TEXT_MISMATCH' && i.locator === '1:3'));
});

test('4. Swapping two rows fails OUT_OF_CANONICAL_ORDER', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  delete manifest.manifest_payload_sha256;
  const tmp = manifest.verses[1];
  manifest.verses[1] = manifest.verses[2];
  manifest.verses[2] = tmp;
  const res = verifySurahCandidate({ manifest, reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => i.rule === 'OUT_OF_CANONICAL_ORDER'));
});

test('5. Duplicate key fails DUPLICATE_ANCHOR_KEY', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  delete manifest.manifest_payload_sha256;
  manifest.verses.push({ ...manifest.verses[0] });
  const res = verifySurahCandidate({ manifest, reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => i.rule === 'DUPLICATE_ANCHOR_KEY'));
});

test('6. Inserting extra header in Surah 1 or Surah 9 fails FORBIDDEN_EXTRA_HEADER; Surah 2 requires header', () => {
  const s1 = buildSyntheticSurah(1, 7);
  delete s1.manifest.manifest_payload_sha256;
  s1.manifest.opening_header = 'EXTRA_HEADER';
  const r1 = verifySurahCandidate({ manifest: s1.manifest, reference: s1.reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.ok(r1.issues.some((i) => i.rule === 'FORBIDDEN_EXTRA_HEADER'));

  const s9 = buildSyntheticSurah(9, 7);
  delete s9.manifest.manifest_payload_sha256;
  s9.manifest.opening_header = 'EXTRA_HEADER_S9';
  const r9 = verifySurahCandidate({ manifest: s9.manifest, reference: s9.reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.ok(r9.issues.some((i) => i.rule === 'FORBIDDEN_EXTRA_HEADER'));

  const s2ok = buildSyntheticSurah(2, 7);
  const r2ok = verifySurahCandidate({ manifest: s2ok.manifest, reference: s2ok.reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.equal(r2ok.ok, true, JSON.stringify(r2ok.issues));

  const s2bad = buildSyntheticSurah(2, 7);
  delete s2bad.manifest.manifest_payload_sha256;
  s2bad.manifest.opening_header = null;
  const r2bad = verifySurahCandidate({ manifest: s2bad.manifest, reference: s2bad.reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.ok(r2bad.issues.some((i) => i.rule === 'MISSING_OPENING_HEADER'));
});

test('7. Substituting recording fails RECORDING_SUBSTITUTED', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  delete manifest.manifest_payload_sha256;
  manifest.audio_timings.recording_sha256 = sha256Hex('DIFFERENT_RECORDING');
  const res = verifySurahCandidate({ manifest, reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.ok(res.issues.some((i) => i.rule === 'RECORDING_SUBSTITUTED'));
});

test('8. Expired permission fails RIGHTS_EXPIRED', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  delete manifest.manifest_payload_sha256;
  manifest.rights.expires_at = '2025-01-01T00:00:00Z';
  const res = verifySurahCandidate({ manifest, reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.ok(res.issues.some((i) => i.rule === 'RIGHTS_EXPIRED'));
});

test('9. Tampered manifest fails MANIFEST_TAMPERED', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  manifest.revision_id = 'rev-tampered';
  const res = verifySurahCandidate({ manifest, reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.ok(res.issues.some((i) => i.rule === 'MANIFEST_TAMPERED'));
});

test('10. Valid split-token mapping (2 script tokens -> 1 stable anchor span) passes', () => {
  const { manifest, reference } = buildSyntheticSurah(1, 7);
  delete manifest.manifest_payload_sha256;
  // Merge anchor words 2..3 into two split tokens and 1 span cleanly
  const text = manifest.verses[0].text;
  manifest.verses[0].token_map = [
    { local_position: 1, char_start: 0, char_end: text.indexOf(' '), anchor_word_start: 1, anchor_word_end: 1 },
    { local_position: 2, char_start: text.indexOf('ALPHA'), char_end: text.indexOf('ALPHA') + 2, anchor_word_start: 2, anchor_word_end: 2 },
    { local_position: 3, char_start: text.indexOf('ALPHA') + 2, char_end: text.indexOf('ALPHA') + 5, anchor_word_start: 2, anchor_word_end: 2 },
    { local_position: 4, char_start: text.indexOf('BETA'), char_end: text.indexOf('GAMMA') + 5, anchor_word_start: 3, anchor_word_end: 4 },
  ];
  const res = verifySurahCandidate({ manifest, reference, mode: 'fixture', nowIso: '2026-12-09T12:00:00Z' });
  assert.equal(res.ok, true, JSON.stringify(res.issues));
});

test('11. Strict JSON parser rejects duplicate keys', () => {
  assert.throws(() => parseStrictJson('{"a":1,"a":2}', 'dup'), /Duplicate JSON key/);
});

test('12. Source adapters validate safe hosts, reject HTML login walls, and parse all 5 formats', () => {
  assert.equal(assertSafeSourceUrl('https://tanzil.net/download/'), 'https://tanzil.net/download/');
  assert.throws(() => assertSafeSourceUrl('http://evil.example/data'), /https/);
  assert.throws(() => assertSafeSourceUrl('https://evil.example/data'), /allowlist/);
  assert.throws(() => readQuarantinedBytes(Buffer.from('<!DOCTYPE html><html><body>Please login</body></html>')), /HTML login/);

  const tanzil = parseTanzilPipeExport(Buffer.from('# comment\n1|1|SYNTH_1\n1|2|SYNTH_2\n'));
  assert.equal(tanzil.rows.length, 2);

  const qul = parseQulWordExport(Buffer.from(JSON.stringify([{ surah: 1, ayah: 1, word: 1, text: 'TOK1' }])));
  assert.equal(qul.verses['1:1'].length, 1);

  const trans = parseTranslationExport(Buffer.from('1|1|TRANS_SYNTH_1\n'), {
    editionSlug: 'synth-trans',
    translator: 'Test Translator',
    publisher: 'Test Pub',
    locale: 'en',
  });
  assert.equal(trans.rows.length, 1);

  const hadith = parseHadithBookExport(
    Buffer.from(
      JSON.stringify({
        chapters: [{ id: 1, arabic: 'CH1' }],
        hadiths: [{ chapterId: 1, idInBook: '1a', arabic: 'MATN_SYNTH', english: { text: 'SHOULD_BE_STRIPPED' }, grade: 'UNAPPROVED' }],
      })
    ),
    { collectionSlug: 'bukhari', editionSlug: 'synth-ed' }
  );
  assert.equal(hadith.records[0].hadith_id, 'bukhari/synth-ed/1/1a');
  assert.equal('grade' in hadith.records[0], false);

  const masail = parseReviewerMasailSubmission(
    Buffer.from(
      JSON.stringify([
        {
          issue_id: 'synth-issue-1',
          locale_tag: 'en',
          subject_area: 'fasting',
          applicability_scope: 'general',
          reviewed_answer: 'SYNTHETIC_ANSWER',
          issuing_body: 'Synthetic Board',
          source_locator: 'Vol 1, p. 10',
        },
      ])
    )
  );
  assert.equal(masail.issues.length, 1);
});

test('13. Phase 0 SQL migration & rollback contain all required entities, RLS, triggers, and CAS activation', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '20261209_tadabbur_phase0_foundation.sql'), 'utf8');
  const rollback = fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '20261209_tadabbur_phase0_rollback.sql'), 'utf8');
  for (const tbl of [
    'tadabbur_quran_surahs',
    'tadabbur_quran_ayahs',
    'tadabbur_quran_words',
    'tadabbur_content_editions',
    'tadabbur_edition_revisions',
    'tadabbur_verse_texts',
    'tadabbur_token_maps',
    'tadabbur_ayah_texts',
    'tadabbur_word_meanings',
    'tadabbur_reciter_audio_timings',
    'tadabbur_knowledge_entries',
    'tadabbur_hadith_records',
    'tadabbur_reviewed_issues',
    'tadabbur_knowledge_relations',
    'tadabbur_search_embeddings',
    'tadabbur_user_study_folders',
    'tadabbur_user_study_notes',
    'tadabbur_reviewer_grants',
    'tadabbur_verification_logs',
    'tadabbur_active_release',
    'tadabbur_withdrawals',
    'tadabbur_mistake_reports',
    'tadabbur_topic_counts',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS public.${tbl}`), `Missing table ${tbl}`);
    assert.ok(sql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`), `Missing RLS on ${tbl}`);
    assert.ok(rollback.includes(`DROP TABLE IF EXISTS public.${tbl}`), `Missing rollback drop for ${tbl}`);
  }
  assert.ok(sql.includes('Self-approval forbidden'));
  assert.ok(sql.includes('Concurrent activation conflict'));
  assert.ok(sql.includes('tadabbur_verification_logs is append-only'));
  assert.ok(sql.includes('FOREIGN KEY (owner_id, folder_id)'));
});

test('14. Source registry JSON validates schema and keeps all real editions in CONTENT_HOLD', () => {
  const reg = parseStrictJson(fs.readFileSync(path.join(ROOT, 'docs', 'tadabbur', 'sources-registry.json'), 'utf8'), 'sources-registry.json');
  assert.ok(Array.isArray(reg.entries) && reg.entries.length >= 12);
  for (const entry of reg.entries) {
    assert.equal(entry.status, 'CONTENT_HOLD');
    assert.equal(entry.permitted_uses.display, 'denied');
  }
});

console.log(`\nPhase 0 exit tests completed: ${passed} passed.`);
