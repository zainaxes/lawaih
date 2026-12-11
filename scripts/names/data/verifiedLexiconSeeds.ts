/**
 * Lawaih Tadabbur — Verified Lexicon Seeds Aggregator
 * (`scripts/names/data/verifiedLexiconSeeds.ts`)
 *
 * Exports all provenanced Tier 1–4 biographies, Asma-ul-Husna servitude roots,
 * verified Boy & Girl single-word lexicon roots, compound prefixes, and classical
 * Sunni honorific suffixes.
 */

import type { RawNameCandidate } from '../types/pipeline.types';
import {
  BOY_COMPOUND_PREFIXES,
  BOY_HONORIFIC_SUFFIXES,
  VERIFIED_BOY_SINGLE_ROOTS,
  type CompoundPrefixDef,
  type HonorificSuffixDef,
  type VerifiedRootDef,
} from './boyRoots';
import {
  GIRL_COMPOUND_PREFIXES,
  GIRL_HONORIFIC_SUFFIXES,
  VERIFIED_GIRL_SINGLE_ROOTS,
} from './girlRoots';
import {
  ASMA_UL_HUSNA_SERVITUDE_SEEDS,
  TIER_1_TO_4_SEEDS,
} from './tierSeeds';

export {
  ASMA_UL_HUSNA_SERVITUDE_SEEDS,
  BOY_COMPOUND_PREFIXES,
  BOY_HONORIFIC_SUFFIXES,
  GIRL_COMPOUND_PREFIXES,
  GIRL_HONORIFIC_SUFFIXES,
  TIER_1_TO_4_SEEDS,
  VERIFIED_BOY_SINGLE_ROOTS,
  VERIFIED_GIRL_SINGLE_ROOTS,
  type CompoundPrefixDef,
  type HonorificSuffixDef,
  type VerifiedRootDef,
};

function rootToCandidate(
  gender: 'boy' | 'girl',
  root: VerifiedRootDef
): RawNameCandidate {
  return {
    gender,
    english: root.english,
    arabic: root.arabic,
    urdu: root.urdu,
    meaningEn: root.meaningEn,
    meaningUr: root.meaningUr,
    meaningSource: root.meaningSource,
    tier: 'general_dictionary',
    roleTag: 'none',
    origin: root.origin,
    isQuranic: Boolean(root.isQuranic),
    darulIftaVerified: root.darulIftaVerified,
    citationLabel: root.darulIftaVerified
      ? 'Naam Rakhne ke Ahkam · Darul Ifta Verified Lexicon'
      : 'Classical Islamic Lexicon',
    datasetOrigin: gender === 'boy' ? 'verified_boy_roots' : 'verified_girl_roots',
  };
}

/**
 * Returns every single-word and curated Tier 1–4 / Asma-ul-Husna seed candidate
 * (prior to compound expansion).
 */
export function getAllVerifiedSeedCandidates(): RawNameCandidate[] {
  const boySingleCandidates = VERIFIED_BOY_SINGLE_ROOTS.map((r) =>
    rootToCandidate('boy', r)
  );
  const girlSingleCandidates = VERIFIED_GIRL_SINGLE_ROOTS.map((r) =>
    rootToCandidate('girl', r)
  );

  return [
    ...TIER_1_TO_4_SEEDS,
    ...ASMA_UL_HUSNA_SERVITUDE_SEEDS,
    ...boySingleCandidates,
    ...girlSingleCandidates,
  ];
}
