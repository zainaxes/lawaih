/**
 * Lawaih Tadabbur — 25,000+ Verified Muslim Baby Names Pipeline
 * Strict Ingestion, Provenance, Quarantine & Release Report Contracts
 * (`scripts/names/types/pipeline.types.ts`)
 */

import type {
  NameEntry,
  NameGender,
  NameHistoricalTier,
  NameOrigin,
  NameRoleTag,
} from '../../../src/modules/tadabbur/names/types/names.types';

export type MeaningProvenanceSource =
  | 'darul_ifta_fatwa'
  | 'classical_biography'
  | 'arabic_lexicon'
  | 'persian_urdu_lexicon'
  | 'turkish_islamic_lexicon'
  | 'verified_compound_roots';

export const VALID_MEANING_SOURCES: readonly MeaningProvenanceSource[] = [
  'darul_ifta_fatwa',
  'classical_biography',
  'arabic_lexicon',
  'persian_urdu_lexicon',
  'turkish_islamic_lexicon',
  'verified_compound_roots',
] as const;

export type QuarantineReasonCode =
  | 'EMPTY_OR_SHORT_MEANING_EN'
  | 'EMPTY_OR_SHORT_MEANING_UR'
  | 'MEANING_IDENTICAL_TO_NAME'
  | 'PLACEHOLDER_OR_SEO_SPAM_MEANING'
  | 'INVALID_MEANING_SOURCE'
  | 'INVALID_ARABIC_SCRIPT'
  | 'NON_URDU_SCRIPT_IN_MEANING_UR'
  | 'NON_LATIN_SCRIPT_IN_MEANING_EN'
  | 'UNPREFIXED_ALLAH_EXCLUSIVE_NAME'
  | 'TYRANT_IDOL_OR_DISBELIEVER_NAME'
  | 'FORBIDDEN_NEGATIVE_MEANING'
  | 'AASIYAH_DISOBEDIENT_VARIANT'
  | 'ASTROLOGY_OR_NUMEROLOGY_TAG'
  | 'INVALID_GENDER_OR_TIER'
  | 'INVALID_NAME_FIELDS';

export interface RawNameCandidate {
  id?: string;
  gender: NameGender;
  english: string;
  arabic: string;
  urdu: string;
  phonetic?: string;
  meaningEn: string;
  meaningUr: string;
  meaningSource: MeaningProvenanceSource | string;
  rootArabic?: string;
  tier: NameHistoricalTier;
  roleTag?: NameRoleTag;
  origin: NameOrigin;
  isQuranic?: boolean;
  quranReference?: string;
  shortBioEn?: string;
  shortBioUr?: string;
  darulIftaVerified?: boolean;
  citationLabel?: string;
  sourceUrl?: string;
  metadataTags?: string[];
  datasetOrigin?: string;
}

export interface VerifiedNameRecord extends NameEntry {
  arabicNorm: string;
  meaningSource: MeaningProvenanceSource;
  rootArabic?: string;
  englishLength: number;
  orderRank: number;
  datasetOrigin: string;
}

export interface TruthVerificationResult {
  passed: boolean;
  reasons: QuarantineReasonCode[];
  details: string[];
}

export interface QuarantinedNameRecord {
  english: string;
  arabic: string;
  urdu: string;
  gender: string;
  meaningEn: string;
  meaningUr: string;
  meaningSource: string;
  datasetOrigin: string;
  reasons: QuarantineReasonCode[];
  details: string[];
}

export interface NamesCoreManifest {
  schemaVersion: '1.0';
  version: string;
  generatedAtIso: string;
  coreCount: number;
  rawJsonBytes: number;
  gzipBytes: number;
  maxGzipBytes: number;
  sha256Json: string;
  sha256Gzip: string;
  boysCount: number;
  girlsCount: number;
  darulIftaVerifiedCount: number;
  tierCounts: Record<NameHistoricalTier, number>;
  roleCounts: Record<NameRoleTag, number>;
}

export interface TruthAuditReport {
  generatedAtIso: string;
  totalCandidatesProcessed: number;
  totalQuarantined: number;
  totalDuplicatesMerged: number;
  totalVerifiedD1: number;
  totalCorePackR2: number;
  coreGzipBytes: number;
  d1ChunkCount: number;
  d1ChunkSize: number;
  boysCount: number;
  girlsCount: number;
  darulIftaVerifiedCount: number;
  quranicCount: number;
  meaningCoveragePct: number;
  byMeaningSource: Record<MeaningProvenanceSource, number>;
  byTier: Record<NameHistoricalTier, number>;
  byRole: Record<NameRoleTag, number>;
  byOrigin: Record<NameOrigin, number>;
  quarantineByReason: Record<string, number>;
  enLettersCovered: string[];
  urLettersCovered: string[];
}
