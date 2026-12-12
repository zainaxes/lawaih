/**
 * Canonical Cloudflare Worker bindings and API contracts for
 * Taffarus Tadabbur Phase 3 Edge Knowledge Engine (D1 + FTS5 + Vectorize + KV + R2).
 */

export interface D1ResultMeta {
  changes?: number;
  duration?: number;
  last_row_id?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: D1ResultMeta;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface VectorizeMatchLike {
  id: string;
  score: number;
  metadata?: Record<string, unknown>;
}

export interface VectorizeMatchesLike {
  matches: VectorizeMatchLike[];
  count?: number;
}

export interface VectorizeQueryOptionsLike {
  topK?: number;
  filter?: Record<string, string | number | boolean>;
  returnMetadata?: 'none' | 'indexed' | 'all' | boolean;
  returnValues?: boolean;
}

export interface VectorizeIndexLike {
  query(vector: number[], options?: VectorizeQueryOptionsLike): Promise<VectorizeMatchesLike>;
  upsert?(
    vectors: Array<{ id: string; values: number[]; metadata?: Record<string, string | number | boolean> }>
  ): Promise<unknown>;
  deleteByIds?(ids: string[]): Promise<unknown>;
}

export interface KVPutOptionsLike {
  expirationTtl?: number;
}

export interface KVNamespaceLike {
  get(key: string, type?: 'text' | 'json'): Promise<unknown>;
  put(key: string, value: string, options?: KVPutOptionsLike): Promise<void>;
  delete?(key: string): Promise<void>;
}

export interface R2ObjectLike {
  key: string;
  size?: number;
  httpEtag?: string;
  json<T = unknown>(): Promise<T>;
  text(): Promise<string>;
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  head?(key: string): Promise<R2ObjectLike | null>;
}

export interface WorkersAiLike {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export interface TadabburWorkerEnv {
  TADABBUR_DB?: D1DatabaseLike;
  MASAIL_VEC?: VectorizeIndexLike;
  HADITH_VEC?: VectorizeIndexLike;
  SEARCH_KV?: KVNamespaceLike;
  BOOKS_R2?: R2BucketLike;
  AI?: WorkersAiLike;
  TADABBUR_ALLOWED_ORIGINS?: string;
  R2_PUBLIC_BASE_URL?: string;
  TADABBUR_ADMIN_TOKEN?: string;
}

export type MatchConfidence = 'EXACT' | 'RELATED' | 'NO_MATCH';

export interface MasailSubcategoryNode {
  slug: string;
  parent_slug: string;
  label_en: string;
  label_ur: string;
  accent_color: string;
  display_order: number;
  published_count: number;
}

export interface MasailCategoryNode {
  slug: string;
  parent_slug: null;
  label_en: string;
  label_ur: string;
  accent_color: string;
  display_order: number;
  is_essential_topic: boolean;
  published_count: number;
  subcategories: MasailSubcategoryNode[];
}

export interface MasailEntryDto {
  id: string;
  book_slug: string;
  book_title_en?: string | null;
  book_title_ur?: string | null;
  book_author_en?: string | null;
  book_author_ur?: string | null;
  book_priority?: number;
  language: 'en' | 'ur';
  category_slug: string;
  subcategory_slug: string;
  title_en: string;
  title_ur: string | null;
  ruling_tag: string | null;
  short_answer_en: string;
  short_answer_ur: string | null;
  verbatim_text: string;
  conditions: unknown[];
  user_questions_text: string;
  is_essential: boolean;
  pdf_ref: Record<string, unknown>;
  ocr_confidence: number | null;
  verification_status: 'draft' | 'verified' | 'published';
  content_sha256: string | null;
  updated_at: number;
}

export interface HadithEntryDto {
  id: string;
  book_slug: string;
  book_title_en?: string | null;
  book_title_ur?: string | null;
  book_title_ar?: string | null;
  chapter_id: string | null;
  chapter_number?: number | null;
  chapter_title_en?: string | null;
  chapter_title_ur?: string | null;
  chapter_title_ar?: string | null;
  hadith_number: string;
  hadith_number_int: number;
  narrator_en: string | null;
  narrator_ur: string | null;
  text_arabic: string;
  text_urdu: string | null;
  text_english: string | null;
  classical_grade: 'Sahih' | 'Hasan' | 'Daif' | null;
  classical_grader: string | null;
  portion_tag: 'aqeedah_foundations' | 'everyday_sunnah' | null;
  topic_slug: string | null;
  is_featured: boolean;
  arabic_sha256: string | null;
  verification_status: 'draft' | 'verified' | 'published';
  updated_at: number;
}

export interface HadithEditionDto {
  edition_id: string;
  book_slug: string;
  lang: string;
  title_native: string;
  title_en: string;
  translator: string;
  publisher: string;
  aqeedah_school: string;
  r2_pack_key: string;
  r2_audit_key: string;
  total_records: number;
  non_empty_records: number;
  audit_pass: string;
  sha256: string;
  verified_at: string;
}

export interface HadithTranslationDto {
  id: number;
  canonical_id: string;
  book_slug: string;
  hadith_number: string;
  edition_id: string;
  lang: string;
  chapter_id: number | null;
  chapter_title: string | null;
  narrator: string | null;
  text_display: string;
  sunni_grades: Array<{ name: string; grade: string }>;
  edition_local_num: string | null;
  pdf_r2_key: string | null;
  pdf_page_index: number | null;
  title_native: string | null;
  title_en: string | null;
  translator: string | null;
  publisher: string | null;
  aqeedah_school: string | null;
  r2_pack_key: string | null;
  audit_pass: string;
}

