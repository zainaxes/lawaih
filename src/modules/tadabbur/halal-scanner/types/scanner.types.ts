/**
 * Taffarus Tadabbur — Feature #3: Halal Scanner & Boycott Check
 * Shared Contracts across Phases 1, 2 & 3 (`src/modules/tadabbur/halal-scanner/types/scanner.types.ts`)
 *
 * Strictly decouples Shariah Fiqh Halal/Haram rulings from corporate Boycott intelligence.
 */

export interface BilingualText {
  en: string;
  ur: string;
}

export type ScannerLang = 'en' | 'ur';

export type HalalVerdict = 'HALAL' | 'MASHBOOH' | 'HARAM' | 'INSUFFICIENT_DATA';

export type HalalTier = 'HALAL' | 'MASHBOOH' | 'HARAM';

export type AdditiveVerdict = HalalTier;

export type BoycottVerdict =
  | 'BOYCOTT_LISTED'
  | 'ISRAELI_BARCODE_729'
  | 'NOT_LISTED';

export type BoycottTieType =
  | 'Israeli HQ'
  | 'Direct Factory'
  | 'R&D / Acquisition'
  | 'Supply Chain'
  | 'BDS Priority';

export type BoycottMacroCategory =
  | 'Food & Drinks'
  | 'Household'
  | 'Tech'
  | 'Apparel'
  | 'Fast Food'
  | 'Travel & Finance';

export const BOYCOTT_MACRO_CATEGORIES: readonly BoycottMacroCategory[] = [
  'Food & Drinks',
  'Household',
  'Tech',
  'Apparel',
  'Fast Food',
  'Travel & Finance',
] as const;

export type ScannerMode = 'halal' | 'boycott';

export type ScannerShellTab = 'scan' | 'ecodes' | 'brands' | 'fiqh_guide';

export interface ECodeEntry {
  /** Canonical code without spaces, e.g. "E120", "E471", "E407", "GELATIN". */
  code: string;
  /** Primary numeric INS code if applicable, e.g. "120", "471". */
  insNumber?: string;
  /** All INS/code aliases used on packaging (e.g. ["INS 471", "471", "E-471"]). */
  insAliases?: string[];
  name: BilingualText;
  aliases: string[];
  category:
    | 'colorant'
    | 'emulsifier'
    | 'thickener'
    | 'preservative'
    | 'flavor_enhancer'
    | 'glazing_agent'
    | 'enzyme'
    | 'animal_derivative'
    | 'alcohol'
    | 'acid_regulator'
    | 'sweetener'
    | 'other';
  verdict: HalalTier;
  hanafiRuling: BilingualText;
  /** Concise actionable check note for MASHBOOH items (e.g. "Verify plant/vegetarian label"). */
  actionNote?: BilingualText;
  citationLabel: string;
  citationUrl?: string;
  /** Optional self-hosted Cloudflare R2 fast-start MP4 key (`videos/halal-scanner/...mp4`). */
  r2Key?: string;
  posterR2Key?: string;
  scholarName?: string;
  /** True if explicit plant/soy/vegetable/microbial qualifier upgrades Mashbooh -> Halal. */
  allowsPlantQualifier?: boolean;
  /** True if explicit halal/zabihah/fish qualifier upgrades Haram/Mashbooh -> Halal with note. */
  allowsHalalQualifier?: boolean;
}

/** Phase 3 canonical aliases for ECodeEntry. */
export type ECodeRecord = ECodeEntry;
export type IngredientRule = ECodeEntry;

export interface FlaggedIngredient {
  code: string;
  matchedText: string;
  name: BilingualText;
  verdict: AdditiveVerdict;
  baseVerdict: AdditiveVerdict;
  hanafiRuling: BilingualText;
  actionNote?: BilingualText;
  citationLabel: string;
  citationUrl?: string;
  r2Key?: string;
  posterR2Key?: string;
  scholarName?: string;
  qualifierNote?: BilingualText;
}

export interface HanafiHalalEvaluation {
  verdict: HalalVerdict;
  summary: BilingualText;
  flaggedIngredients: FlaggedIngredient[];
  rawIngredientsText: string;
  evaluatedTokenCount: number;
}

export interface BoycottAlternative {
  name: string;
  region: 'PK' | 'GLOBAL';
  category: string;
  note?: string;
}

export interface BoycottProofSource {
  label: string;
  url: string;
}

export interface BoycottBrandRecord {
  id: string;
  brandName: string;
  /** Canonical parent company display name. */
  parentName: string;
  parentCompany: string;
  aliases: string[];
  category: string;
  /** Macro filter chip bucket in the Brands directory. */
  macroCategory: BoycottMacroCategory;
  /** Default fine-grained product category slug (e.g. "cola_soda", "potato_chips"). */
  defaultCategory: string;
  /** Optional map of normalized sub-brand alias -> specific category slug (e.g. { lays: "potato_chips" }). */
  subBrandCategories?: Record<string, string>;
  /** Optional category-specific alternatives overriding the default alternatives list. */
  alternativesByCategory?: Record<string, BoycottAlternative[]>;
  tieType: BoycottTieType;
  reason: BilingualText;
  proofSources: BoycottProofSource[];
  alternatives: BoycottAlternative[];
  barcodePrefixes?: string[];
}

/** Phase 3 canonical alias for BoycottBrandRecord. */
export type BoycottCompanyRecord = BoycottBrandRecord;

export interface BoycottEvaluation {
  status: BoycottVerdict;
  matchedBrand?: string;
  parentCompany?: string;
  category?: string;
  categoryId?: string;
  tieType?: BoycottTieType;
  reason: BilingualText;
  proofSources: BoycottProofSource[];
  localAlternativesPk: BoycottAlternative[];
  globalAlternatives: BoycottAlternative[];
  isIsraeliPrefix729: boolean;
}

export interface FiqhGuideVideoClip {
  id: string;
  label: BilingualText;
  r2Key: string;
  posterR2Key?: string;
  scholarName: string;
}

export interface FiqhHalalGuideCard {
  id: string;
  title: BilingualText;
  subtitle: BilingualText;
  summary: BilingualText;
  bullets: BilingualText[];
  sourceCitation: string;
  sourceUrl?: string;
  r2Key?: string;
  posterR2Key?: string;
  scholarName?: string;
  /** Multi-clip topics (e.g. Alcohol: Medicine vs Perfume vs Sanitizer) mount at most 1 native video at a time. */
  videoClips?: FiqhGuideVideoClip[];
  orderIndex: number;
}

export interface ScannerPackV1 {
  schemaVersion: '1.0';
  version: string;
  publishedAtIso: string;
  eCodes: ECodeEntry[];
  boycottBrands: BoycottBrandRecord[];
  fiqhGuides: FiqhHalalGuideCard[];
}

export interface ScannerPackMeta {
  packVersion: string;
  sha256: string;
  etag?: string;
  source: 'golden_seed' | 'r2_synced';
  storedAtIso: string;
}

export interface CachedScannerPack {
  pack: ScannerPackV1;
  meta: ScannerPackMeta;
}

export interface OpenFoodFactsProduct {
  barcode: string;
  productName: string;
  brand: string;
  ingredientsText: string;
  additivesTags: string[];
  labelsTags: string[];
  categoriesTags: string[];
  imageUrl?: string;
}

export type OpenFoodFactsLookupResult =
  | { status: 'FOUND'; product: OpenFoodFactsProduct }
  | { status: 'NOT_FOUND'; barcode: string }
  | { status: 'OFFLINE_OR_ERROR'; barcode: string; message: string };

export interface DualScanEvaluation {
  id: string;
  barcode: string | null;
  productName: string;
  brand: string;
  imageUrl?: string;
  source: 'barcode_off' | 'barcode_729_offline' | 'ocr_label' | 'manual_entry';
  halal: HanafiHalalEvaluation;
  boycott: BoycottEvaluation;
  scannedAtIso: string;
}

export type ScanFlowState =
  | 'SCANNING'
  | 'LOOKING_UP'
  | 'RESULT_READY'
  | 'NOT_FOUND_FALLBACK'
  | 'OCR_PROCESSING'
  | 'CAMERA_DENIED';
