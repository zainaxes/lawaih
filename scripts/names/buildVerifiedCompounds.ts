/**
 * Lawaih Tadabbur — Deterministic Authentic Compound Name Generator
 * (`scripts/names/buildVerifiedCompounds.ts`)
 *
 * Composes strictly provenanced two-part Muslim names & classical Sunni honorific
 * idafah constructions exclusively from verified single roots in `verifiedLexiconSeeds.ts`.
 *
 * Invariants:
 *  - Zero invented words: every compound meaning is deterministically derived
 *    from the verified meanings of its constituent prefix/root/suffix.
 *  - Zero self-pairing (`Muhammad Muhammad`, `Fatimah Fatimah`, `Noor Noor`).
 *  - Zero bare Allah-exclusive bases.
 *  - Pure Latin script in `meaningEn` and pure Urdu script in `meaningUr`.
 */

import type { NameGender } from '../../src/modules/tadabbur/names/types/names.types';
import {
  BOY_COMPOUND_PREFIXES,
  BOY_HONORIFIC_SUFFIXES,
  GIRL_COMPOUND_PREFIXES,
  GIRL_HONORIFIC_SUFFIXES,
  VERIFIED_BOY_SINGLE_ROOTS,
  VERIFIED_GIRL_SINGLE_ROOTS,
  type CompoundPrefixDef,
  type HonorificSuffixDef,
  type VerifiedRootDef,
} from './data/verifiedLexiconSeeds';
import type { RawNameCandidate } from './types/pipeline.types';
import { normalizeArabic, normalizeLatin } from './verifyTrueMeaningLock';

const DARUL_IFTA_BLESSED_PREFIXES = new Set<string>([
  'muhammad',
  'ahmad',
  'fatimah',
  'aishah',
  'maryam',
  'khadijah',
  'zainab',
  'hafsah',
  'aminah',
]);

function firstClauseEn(meaningEn: string): string {
  const first = meaningEn.split(',')[0]?.trim() || meaningEn.trim();
  return first.replace(/\.+$/, '');
}

function firstClauseUr(meaningUr: string): string {
  const first = meaningUr.split(/[،,]/)[0]?.trim() || meaningUr.trim();
  return first.replace(/[۔.]+$/, '');
}

function lowerFirst(str: string): string {
  if (!str) return str;
  // Preserve proper nouns like Allah, Quran, Paradise, Madinah, Makkah
  if (/^(Allah|Quran|Paradise|Madinah|Makkah|Surah|Al-Aqsa|Mount|Cave|Prophet|Mosque)\b/.test(str)) {
    return str;
  }
  return str[0].toLowerCase() + str.slice(1);
}

/**
 * Deterministically composes a two-part authentic Muslim name from a verified
 * prefix and a verified single-word root. Returns `null` if pairing is redundant
 * or ungrammatical.
 */
export function composeTwoPartName(
  gender: NameGender,
  prefix: CompoundPrefixDef,
  root: VerifiedRootDef
): RawNameCandidate | null {
  // Skip multi-word or hyphenated roots to avoid clumsy 3-part chains
  if (root.english.includes(' ') || root.english.includes('-')) {
    return null;
  }

  const normPrefixEn = normalizeLatin(prefix.english);
  const normRootEn = normalizeLatin(root.english);
  const normPrefixAr = normalizeArabic(prefix.arabic);
  const normRootAr = normalizeArabic(root.arabic);

  // Prevent self-pairing or morphological echoes (e.g. Noor + Nooriya, Fatima + Fatimah)
  if (
    normPrefixEn === normRootEn ||
    normPrefixAr === normRootAr ||
    normRootEn.startsWith(normPrefixEn) ||
    normPrefixEn.startsWith(normRootEn)
  ) {
    return null;
  }

  const isIdafahPrefix = prefix.english.endsWith('-');
  const english = isIdafahPrefix
    ? `${prefix.english}${root.english}`
    : `${prefix.english} ${root.english}`;

  const arabic = `${prefix.arabic} ${root.arabic}`;
  const urdu = `${prefix.urdu} ${root.urdu}`;

  const rootGlossEn = firstClauseEn(root.meaningEn);
  const rootGlossUr = firstClauseUr(root.meaningUr);

  const meaningEn = isIdafahPrefix
    ? `${prefix.meaningEn} ${lowerFirst(rootGlossEn)}`
    : `${prefix.meaningEn}; ${lowerFirst(rootGlossEn)}`;

  const meaningUr = isIdafahPrefix
    ? `${prefix.meaningUr} ${rootGlossUr}`
    : `${prefix.meaningUr}؛ ${rootGlossUr}`;

  const darulIftaVerified =
    Boolean(prefix.darulIftaVerified) &&
    root.darulIftaVerified &&
    DARUL_IFTA_BLESSED_PREFIXES.has(normPrefixEn);

  const origin =
    prefix.origin === root.origin
      ? prefix.origin
      : prefix.origin === 'arabic'
        ? root.origin
        : prefix.origin;

  return {
    gender,
    english,
    arabic,
    urdu,
    meaningEn,
    meaningUr,
    meaningSource: 'verified_compound_roots',
    rootArabic: `${prefix.arabic} + ${root.arabic}`,
    tier: 'general_dictionary',
    roleTag: 'none',
    origin,
    isQuranic: false,
    darulIftaVerified,
    citationLabel: darulIftaVerified
      ? 'Naam Rakhne ke Ahkam · Blessed Compound Lexicon'
      : 'Verified Compound Lexicon',
    datasetOrigin:
      gender === 'boy' ? 'verified_boy_compounds' : 'verified_girl_compounds',
  };
}

/**
 * Deterministically composes a classical Sunni honorific idafah name
 * (e.g. `Badr-ud-Din`, `Saif-ullah`, `Noor-un-Nisa`, `Qurat-ul-Ain`).
 */
export function composeHonorificName(
  gender: NameGender,
  root: VerifiedRootDef,
  suffix: HonorificSuffixDef
): RawNameCandidate | null {
  if (!root.honorificEligible) return null;
  if (root.english.includes(' ') || root.english.includes('-')) return null;

  const normRootEn = normalizeLatin(root.english);
  const normSuffixEn = normalizeLatin(suffix.english);
  if (normSuffixEn.includes(normRootEn) || normRootEn.includes(normSuffixEn)) {
    return null;
  }

  // Avoid tautological pairings like `Huda-ul-Huda`, `Iman-ul-Iman`, `Zahra-e-Zahra`, `Sahar-e-Sahar`, `Jannat-e-Jannat`
  const suffixCoreAr = normalizeArabic(suffix.arabic).replace(/^ال/, '');
  const rootCoreAr = normalizeArabic(root.arabic).replace(/^ال/, '');
  if (rootCoreAr === suffixCoreAr) {
    return null;
  }

  const english = `${root.english}-${suffix.english}`;
  const arabic = `${root.arabic} ${suffix.arabic}`;
  const urdu = `${root.urdu} ${suffix.urdu}`;

  const rootGlossEn = firstClauseEn(root.meaningEn).replace(/\s+of\s+.*$/i, '').trim();
  const rootGlossUr = firstClauseUr(root.meaningUr);

  const meaningEn = `${rootGlossEn} ${suffix.meaningEn}`;
  const meaningUr = `${suffix.meaningUr} ${rootGlossUr}`;

  return {
    gender,
    english,
    arabic,
    urdu,
    meaningEn,
    meaningUr,
    meaningSource: 'verified_compound_roots',
    rootArabic: `${root.arabic} + ${suffix.arabic}`,
    tier: 'general_dictionary',
    roleTag: 'none',
    origin: root.origin,
    isQuranic: false,
    darulIftaVerified: Boolean(suffix.darulIftaVerified && root.darulIftaVerified),
    citationLabel: 'Classical Sunni Honorific Compound Lexicon',
    datasetOrigin:
      gender === 'boy' ? 'verified_boy_honorifics' : 'verified_girl_honorifics',
  };
}

/**
 * Deterministically builds the full corpus of verified authentic Boy & Girl
 * compound names and classical Sunni honorific names.
 */
export function buildVerifiedCompounds(): RawNameCandidate[] {
  const results: RawNameCandidate[] = [];

  // 1. Classical Sunni Boy Honorifics
  for (const root of VERIFIED_BOY_SINGLE_ROOTS) {
    if (!root.honorificEligible) continue;
    for (const suffix of BOY_HONORIFIC_SUFFIXES) {
      const composed = composeHonorificName('boy', root, suffix);
      if (composed) results.push(composed);
    }
  }

  // 2. Classical Female Honorifics
  for (const root of VERIFIED_GIRL_SINGLE_ROOTS) {
    if (!root.honorificEligible) continue;
    for (const suffix of GIRL_HONORIFIC_SUFFIXES) {
      const composed = composeHonorificName('girl', root, suffix);
      if (composed) results.push(composed);
    }
  }

  // 3. Authentic Two-Part Boy Compounds
  for (const prefix of BOY_COMPOUND_PREFIXES) {
    for (const root of VERIFIED_BOY_SINGLE_ROOTS) {
      const composed = composeTwoPartName('boy', prefix, root);
      if (composed) results.push(composed);
    }
  }

  // 4. Authentic Two-Part Girl Compounds
  for (const prefix of GIRL_COMPOUND_PREFIXES) {
    for (const root of VERIFIED_GIRL_SINGLE_ROOTS) {
      const composed = composeTwoPartName('girl', prefix, root);
      if (composed) results.push(composed);
    }
  }

  return results;
}
