/**
 * Taffarus Tadabbur — 25,000+ Verified Muslim Baby Names Truth-Gate Test Suite
 * (`src/modules/tadabbur/names/__tests__/names25k.truth-gate.spec.ts`)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  audit25kReleaseGate,
  CANONICAL_URDU_NAME_LETTERS,
} from '../../../../../scripts/names/audit25kReleaseGate';
import { buildVerifiedCompounds } from '../../../../../scripts/names/buildVerifiedCompounds';
import {
  CORE_MIN_DARUL_IFTA_VERIFIED,
  CORE_PACK_MAX_GZIP_BYTES,
  CORE_PACK_TARGET_COUNT,
  D1_MIN_BOYS,
  D1_MIN_GIRLS,
  D1_MIN_TOTAL_NAMES,
  runIngest25kNamesPipeline,
} from '../../../../../scripts/names/ingest25kNamesPipeline';
import type { RawNameCandidate } from '../../../../../scripts/names/types/pipeline.types';
import {
  normalizeArabic,
  normalizeLatin,
  verifyTrueMeaningLock,
} from '../../../../../scripts/names/verifyTrueMeaningLock';

describe('Taffarus Tadabbur Names 25K Truth-Verification Lock (Gate 1 & Gate 3)', () => {
  it('rejects empty meanings, SEO filler, Roman Urdu, bare Rahman, Yazeed, astrology tags, and عاصیة — while passing Abdul Rahman and آسیة', () => {
    const emptyMeaning = verifyTrueMeaningLock({
      gender: 'boy',
      english: 'Zaid',
      arabic: 'زَيْد',
      urdu: 'زید',
      meaningEn: '',
      meaningUr: 'اضافہ اور برکت',
      meaningSource: 'arabic_lexicon',
      tier: 'general_dictionary',
      origin: 'arabic',
    });
    assert.equal(emptyMeaning.passed, false);
    assert.ok(emptyMeaning.reasons.includes('EMPTY_OR_SHORT_MEANING_EN'));

    const seoFiller = verifyTrueMeaningLock({
      gender: 'girl',
      english: 'Amina',
      arabic: 'آمِنَة',
      urdu: 'آمنہ',
      meaningEn: 'Good name',
      meaningUr: 'امن والی خاتون',
      meaningSource: 'arabic_lexicon',
      tier: 'general_dictionary',
      origin: 'arabic',
    });
    assert.equal(seoFiller.passed, false);
    assert.ok(seoFiller.reasons.includes('PLACEHOLDER_OR_SEO_SPAM_MEANING'));

    const romanUrdu = verifyTrueMeaningLock({
      gender: 'boy',
      english: 'Bilal',
      arabic: 'بِلَال',
      urdu: 'بلال',
      meaningEn: 'Refreshing moisture',
      meaningUr: 'Tazgi aur paakizgi',
      meaningSource: 'arabic_lexicon',
      tier: 'general_dictionary',
      origin: 'arabic',
    });
    assert.equal(romanUrdu.passed, false);
    assert.ok(romanUrdu.reasons.includes('NON_URDU_SCRIPT_IN_MEANING_UR'));

    const bareRahman = verifyTrueMeaningLock({
      gender: 'boy',
      english: 'Rahman',
      arabic: 'رَحْمٰن',
      urdu: 'رحمن',
      meaningEn: 'Most Merciful',
      meaningUr: 'نہایت رحم کرنے والا',
      meaningSource: 'arabic_lexicon',
      tier: 'general_dictionary',
      origin: 'arabic',
    });
    assert.equal(bareRahman.passed, false);
    assert.ok(bareRahman.reasons.includes('UNPREFIXED_ALLAH_EXCLUSIVE_NAME'));

    const yazeed = verifyTrueMeaningLock({
      gender: 'boy',
      english: 'Yazeed',
      arabic: 'يَزِيد',
      urdu: 'یزید',
      meaningEn: 'Increase and growth',
      meaningUr: 'اضافہ اور بڑھوتری',
      meaningSource: 'arabic_lexicon',
      tier: 'general_dictionary',
      origin: 'arabic',
    });
    assert.equal(yazeed.passed, false);
    assert.ok(yazeed.reasons.includes('TYRANT_IDOL_OR_DISBELIEVER_NAME'));

    const disobedientAasiyah = verifyTrueMeaningLock({
      gender: 'girl',
      english: 'Aasiyah',
      arabic: 'عَاصِيَة',
      urdu: 'عاصیہ',
      meaningEn: 'Steadfast believer',
      meaningUr: 'ثابت قدم خاتون',
      meaningSource: 'arabic_lexicon',
      tier: 'general_dictionary',
      origin: 'arabic',
    });
    assert.equal(disobedientAasiyah.passed, false);
    assert.ok(disobedientAasiyah.reasons.includes('AASIYAH_DISOBEDIENT_VARIANT'));

    const astrologyTagged = verifyTrueMeaningLock({
      gender: 'girl',
      english: 'Zara',
      arabic: 'زَارَا',
      urdu: 'زارا',
      meaningEn: 'Radiant blossom',
      meaningUr: 'روشن پھول',
      meaningSource: 'arabic_lexicon',
      tier: 'general_dictionary',
      origin: 'arabic',
      metadataTags: ['sitara:leo', 'lucky number 7'],
    });
    assert.equal(astrologyTagged.passed, false);
    assert.ok(astrologyTagged.reasons.includes('ASTROLOGY_OR_NUMEROLOGY_TAG'));

    // Positive controls: Abdul Rahman AND آسیة (Asiyah, Tier 2) MUST PASS
    const abdulRahman = verifyTrueMeaningLock({
      gender: 'boy',
      english: 'Abdul Rahman',
      arabic: 'عَبْدُ الرَّحْمٰن',
      urdu: 'عبدالرحمن',
      meaningEn: 'Servant of the Most Merciful',
      meaningUr: 'نہایت رحم کرنے والے کا بندہ',
      meaningSource: 'darul_ifta_fatwa',
      tier: 'ashab',
      origin: 'arabic',
      darulIftaVerified: true,
    });
    assert.equal(abdulRahman.passed, true, `Expected Abdul Rahman to pass: ${abdulRahman.details.join('; ')}`);

    const righteousAsiyah = verifyTrueMeaningLock({
      gender: 'girl',
      english: 'Asiyah',
      arabic: 'آسِيَة',
      urdu: 'آسیہ',
      meaningEn: 'Healer, comforter, steadfast woman of faith',
      meaningUr: 'مرہم رکھنے والی، تسلی دینے والی، ثابت قدم مومنہ',
      meaningSource: 'classical_biography',
      tier: 'righteous_pre_islam',
      origin: 'arabic',
      isQuranic: true,
      quranReference: 'Surah At-Tahrim 66:11',
      darulIftaVerified: true,
    });
    assert.equal(righteousAsiyah.passed, true, `Expected آسیة to pass: ${righteousAsiyah.details.join('; ')}`);
  });
});

describe('Taffarus Tadabbur Names 25K Compound Generator', () => {
  it('produces deterministic, lexicographically accurate Urdu + English meanings strictly from verified roots with zero self-duplicates', () => {
    const run1 = buildVerifiedCompounds();
    const run2 = buildVerifiedCompounds();

    assert.equal(run1.length, run2.length);
    assert.ok(run1.length >= 24000, `Expected >= 24,000 verified compounds, got ${run1.length}`);

    // Spot-check deterministic equality across runs
    for (let i = 0; i < 200; i += 1) {
      assert.deepEqual(run1[i], run2[i]);
    }

    for (const item of run1) {
      assert.equal(item.meaningSource, 'verified_compound_roots');
      assert.ok(item.rootArabic && item.rootArabic.includes('+'), `Expected rootArabic provenance on ${item.english}`);

      // Verify zero self-duplication (e.g. Muhammad Muhammad, Fatimah Fatimah, Noor Noor)
      const parts = item.english.split(/[\s-]+/).filter(Boolean);
      if (parts.length === 2) {
        assert.notEqual(
          normalizeLatin(parts[0]),
          normalizeLatin(parts[1]),
          `Self-duplicated English compound detected: ${item.english}`
        );
      }
      const arParts = item.arabic.split(/\s+/).filter(Boolean);
      if (arParts.length === 2) {
        assert.notEqual(
          normalizeArabic(arParts[0]),
          normalizeArabic(arParts[1]),
          `Self-duplicated Arabic compound detected: ${item.english} (${item.arabic})`
        );
      }

      const check = verifyTrueMeaningLock(item);
      assert.equal(
        check.passed,
        true,
        `Compound "${item.english}" failed truth lock: ${check.reasons.join(', ')} — ${check.details.join('; ')}`
      );
    }
  });
});

describe('Taffarus Tadabbur Names 25K End-to-End Pipeline & Release Gate', () => {
  it('compiles >= 25,000 verified Boys & Girls D1 SQL chunks + <= 750 KB 2,500-name R2 Core Pack with 0 quarantined leaks', () => {
    const tempDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-names-25k-'));

    try {
      const adversarialPoisonCandidates: RawNameCandidate[] = [
        {
          gender: 'boy',
          english: 'Rahman',
          arabic: 'رَحْمٰن',
          urdu: 'رحمن',
          meaningEn: 'The Most Merciful',
          meaningUr: 'نہایت رحم کرنے والا',
          meaningSource: 'arabic_lexicon',
          tier: 'general_dictionary',
          origin: 'arabic',
          datasetOrigin: 'adversarial_test',
        },
        {
          gender: 'girl',
          english: 'Aasiyah',
          arabic: 'عَاصِيَة',
          urdu: 'عاصیہ',
          meaningEn: 'Disobedient woman',
          meaningUr: 'نافرمان خاتون',
          meaningSource: 'arabic_lexicon',
          tier: 'general_dictionary',
          origin: 'arabic',
          datasetOrigin: 'adversarial_test',
        },
        {
          gender: 'boy',
          english: 'Yazeed',
          arabic: 'يَزِيد',
          urdu: 'یزید',
          meaningEn: 'Increase',
          meaningUr: 'اضافہ',
          meaningSource: 'arabic_lexicon',
          tier: 'general_dictionary',
          origin: 'arabic',
          datasetOrigin: 'adversarial_test',
        },
        {
          gender: 'girl',
          english: 'FakeSeo',
          arabic: 'فَيك',
          urdu: 'فیک',
          meaningEn: 'Good name',
          meaningUr: 'اچھا نام',
          meaningSource: 'arabic_lexicon',
          tier: 'general_dictionary',
          origin: 'arabic',
          datasetOrigin: 'adversarial_test',
        },
        {
          gender: 'boy',
          english: 'AstroBoy',
          arabic: 'أَسْتْرُو',
          urdu: 'اسٹرو',
          meaningEn: 'Bright fortune',
          meaningUr: 'روشن قسمت',
          meaningSource: 'arabic_lexicon',
          tier: 'general_dictionary',
          origin: 'arabic',
          metadataTags: ['horoscope:aries', 'lucky number 9'],
          datasetOrigin: 'adversarial_test',
        },
      ];

      const pipelineResult = runIngest25kNamesPipeline({
        distDir: tempDistDir,
        extraCandidates: adversarialPoisonCandidates,
        silent: true,
      });

      assert.equal(pipelineResult.quarantinedRecords.length, adversarialPoisonCandidates.length);
      assert.ok(pipelineResult.report.totalVerifiedD1 >= D1_MIN_TOTAL_NAMES);
      assert.ok(pipelineResult.report.boysCount >= D1_MIN_BOYS);
      assert.ok(pipelineResult.report.girlsCount >= D1_MIN_GIRLS);
      assert.equal(pipelineResult.manifest.coreCount, CORE_PACK_TARGET_COUNT);
      assert.ok(pipelineResult.manifest.gzipBytes <= CORE_PACK_MAX_GZIP_BYTES);
      assert.ok(pipelineResult.manifest.darulIftaVerifiedCount >= CORE_MIN_DARUL_IFTA_VERIFIED);

      // Verify full Release Gate Auditor passes cleanly on compiled artifacts
      const audit = audit25kReleaseGate(tempDistDir);
      assert.equal(
        audit.passed,
        true,
        `Release Gate failed:\n${audit.errors.join('\n')}`
      );
      assert.ok(audit.d1TotalRows >= D1_MIN_TOTAL_NAMES);
      assert.ok(audit.d1BoysCount >= D1_MIN_BOYS);
      assert.ok(audit.d1GirlsCount >= D1_MIN_GIRLS);
      assert.equal(audit.coreCount, CORE_PACK_TARGET_COUNT);
      assert.ok(audit.coreGzipBytes <= CORE_PACK_MAX_GZIP_BYTES);
      assert.equal(audit.enLettersCoveredCount, 26);
      assert.equal(audit.urCanonicalLettersCoveredCount, CANONICAL_URDU_NAME_LETTERS.length);
    } finally {
      fs.rmSync(tempDistDir, { recursive: true, force: true });
    }
  });
});
