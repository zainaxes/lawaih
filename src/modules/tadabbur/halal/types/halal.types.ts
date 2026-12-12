/**
 * Taffarus Tadabbur — Feature #3: Halal Scanner (Hanafi Fiqh Engine)
 * Phase 1 Data Contracts & Domain Types
 *
 * Strictly standalone & subpath-agnostic: zero imports from host LawaihContext,
 * Home, Clips, Explore, or other Tadabbur modules.
 */

export type HalalStatus = 'halal' | 'conditional_halal' | 'mashbooh' | 'haram';

export const HALAL_STATUSES: readonly HalalStatus[] = [
  'halal',
  'conditional_halal',
  'mashbooh',
  'haram',
] as const;

export type IngredientCategory =
  | 'emulsifier'
  | 'colorant'
  | 'preservative'
  | 'thickener_gelling'
  | 'flavor_enhancer'
  | 'sweetener'
  | 'enzyme'
  | 'acid_regulator'
  | 'glazing_agent'
  | 'solvent_carrier'
  | 'animal_derivative'
  | 'alcohol_ferment'
  | 'other';

export const INGREDIENT_CATEGORIES: readonly IngredientCategory[] = [
  'emulsifier',
  'colorant',
  'preservative',
  'thickener_gelling',
  'flavor_enhancer',
  'sweetener',
  'enzyme',
  'acid_regulator',
  'glazing_agent',
  'solvent_carrier',
  'animal_derivative',
  'alcohol_ferment',
  'other',
] as const;

export type SourceOrigin =
  | 'plant'
  | 'synthetic'
  | 'mineral'
  | 'animal_halal_zabihah'
  | 'animal_haram_porcine'
  | 'animal_non_zabihah_risk'
  | 'insect'
  | 'microbial_fermentation'
  | 'alcohol_derived'
  | 'human_or_animal_hair'
  | 'mixed_unknown';

export interface LocalizedText {
  ur: string;
  en: string;
}

export interface HanafiFiqhBasis {
  /** Concise Hanafi ruling explanation in Urdu and English. */
  summary: LocalizedText;
  /** Classical or authoritative Sunni Hanafi reference (e.g., Bahar-e-Shariat, Dar-ul-Ifta Ahl-e-Sunnat). */
  sourceBook: string;
  /** Specific volume, part, fatwa reference, or SANHA/HMC technical monograph. */
  referenceDetail?: string;
  /** Optional Istihala (chemical metamorphosis) clarification per Hanafi Fiqh. */
  istihalaNote?: LocalizedText;
  /** What the user should verify on the label or with the manufacturer when status is Mashbooh/Conditional. */
  verificationGuidance?: LocalizedText;
}

export interface AdditiveRecord {
  /** Stable canonical slug (e.g., "e471_mono_diglycerides", "ing_porcine_gelatin"). */
  id: string;
  /** Canonical E-code if applicable (e.g., "E471", "E120", "E472e"). Null for non-E-coded raw ingredients. */
  eCode: string | null;
  /** Numeric INS code string without prefix (e.g., "471", "120", "472e"). */
  insCode: string | null;
  names: {
    en: string;
    ur: string;
    ar?: string;
    /** Known commercial, British/US spelling, and chemical aliases used on food labels. */
    aliases: string[];
  };
  /** Roman Urdu search keywords ("charbi", "suar", "keeda", "sharab", etc.). */
  romanUrduKeywords: string[];
  category: IngredientCategory;
  defaultStatus: HalalStatus;
  possibleOrigins: SourceOrigin[];
  hanafiRuling: HanafiFiqhBasis;
  /**
   * When true, explicit plant/synthetic/microbial qualifiers directly adjacent to this token
   * (e.g., "soy lecithin", "plant-based E471", "microbial rennet") can elevate a `mashbooh`
   * ingredient to `conditional_halal` (or `halal` when strictly plant/mineral).
   * Always false for intrinsically Haram items like E120 Carmine, Pork, or Khamr.
   */
  allowsPlantQualifierUpgrade: boolean;
  /**
   * When true, an explicit "halal" / "halal beef" / "zabihah" qualifier adjacent to the token
   * elevates `mashbooh` / `conditional_halal` animal-derived items (e.g., "halal beef gelatin")
   * with a verification note. Never true for porcine or insect-derived additives.
   */
  allowsHalalAnimalQualifier: boolean;
  orderIndex: number;
}

export type CertifierTrustTier =
  | 'hanafi_strict_hand_slaughter'
  | 'trusted_halal_verify_stunning'
  | 'caution_verify_stunning_mechanical';

export interface HalalCertifierRecord {
  id: string;
  code: string;
  name: LocalizedText;
  countryOrRegion: string;
  trustTier: CertifierTrustTier;
  stunningPolicy: LocalizedText;
  mechanicalSlaughterPolicy: LocalizedText;
  hanafiAlignmentNote: LocalizedText;
  website?: string;
  /** Aliases matched against OpenFoodFacts `labels_tags` or packaging text. */
  labelAliases: string[];
  orderIndex: number;
}

export interface HalalPackV1 {
  schemaVersion: '1.0';
  version: string;
  publishedAtIso: string;
  additives: AdditiveRecord[];
  certifiers: HalalCertifierRecord[];
}

export interface HalalPackManifest {
  packVersion: string;
  sha256: string;
  r2PackUrl: string;
  publishedAtIso?: string;
  byteLength?: number;
  counts?: {
    additives: number;
    certifiers: number;
  };
}

export interface HalalPackMeta {
  packVersion: string;
  sha256: string;
  etag?: string;
  source: 'golden_seed' | 'r2_synced';
  storedAtIso: string;
  counts: {
    additives: number;
    certifiers: number;
  };
}

export interface CachedHalalPackRecord {
  pack: HalalPackV1;
  meta: HalalPackMeta;
}

export type HalalPackSyncStatus =
  | 'booted_from_cache'
  | 'booted_from_seed'
  | 'up_to_date'
  | 'updated'
  | 'network_error'
  | 'rejected_checksum'
  | 'rejected_validation';

export interface HalalPackSyncResult {
  status: HalalPackSyncStatus;
  packVersion: string;
  sha256: string;
  source: 'golden_seed' | 'r2_synced';
  bootDurationMs?: number;
  errorMessage?: string;
}

export type BarcodeFormat = 'EAN-13' | 'EAN-8' | 'UPC-A' | 'GTIN-14' | 'UNKNOWN';

export interface BarcodeValidationResult {
  valid: boolean;
  normalized: string;
  format: BarcodeFormat;
  errorReason?: string;
}

export interface IngredientScanMatch {
  additiveId: string;
  eCode: string | null;
  matchedText: string;
  canonicalNameEn: string;
  canonicalNameUr: string;
  category: IngredientCategory;
  baseStatus: HalalStatus;
  effectiveStatus: HalalStatus;
  qualifierApplied?: {
    type: 'plant_or_synthetic' | 'halal_zabihah' | 'porcine_or_haram_explicit';
    matchedPhrase: string;
    note: LocalizedText;
  };
  hanafiRuling: HanafiFiqhBasis;
}

export interface IngredientAnalysisReport {
  overallStatus: HalalStatus;
  rawInput: string;
  normalizedTokens: string[];
  matches: IngredientScanMatch[];
  counts: {
    haram: number;
    mashbooh: number;
    conditionalHalal: number;
    halal: number;
    totalMatched: number;
  };
  unmatchedTokens: string[];
  /** 0..100 heuristic confidence based on token coverage & presence of explicit qualifiers. */
  confidenceScore: number;
  summary: LocalizedText;
  verificationTips: LocalizedText[];
  analyzedAtIso: string;
}

export type ProductScanSource = 'openfoodfacts' | 'manual_ingredients' | 'local_cache';

export interface ScannedProductRecord {
  id: string;
  barcode: string | null;
  productName: string;
  brand?: string;
  ingredientsRaw: string;
  detectedCertifiers: HalalCertifierRecord[];
  analysis: IngredientAnalysisReport;
  source: ProductScanSource;
  scannedAtIso: string;
  imageUrl?: string;
}

export type HalalSearchResultKind = 'additive' | 'certifier';

export interface HalalSearchOptions {
  kind?: HalalSearchResultKind | 'all';
  status?: HalalStatus;
  category?: IngredientCategory;
  limit?: number;
}

export interface HalalSearchHit {
  kind: HalalSearchResultKind;
  id: string;
  score: number;
  matchedField:
    | 'ecode_exact'
    | 'ecode_prefix'
    | 'name_exact'
    | 'name_prefix'
    | 'alias_exact'
    | 'keyword_exact'
    | 'keyword_prefix'
    | 'name_substring'
    | 'ruling_text';
  additive?: AdditiveRecord;
  certifier?: HalalCertifierRecord;
}
