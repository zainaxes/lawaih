/**
 * Taffarus Tadabbur Phase 4 — Masail Desk & PDF Deep Viewer Contracts
 *
 * Mirrors Phase 3 `/api/tadabbur/masail/*` JSON envelopes + pure URL/BBox helpers.
 */

export type MasailMatchConfidence = 'EXACT' | 'RELATED' | 'NO_MATCH';

export type NormalizedBBox = [number, number, number, number]; // [x0, y0, x1, y1] in [0..1]

export interface MasailSubcategory {
  slug: string;
  parent_slug: string;
  label_en: string;
  label_ur: string;
  accent_color: string;
  display_order: number;
  published_count: number;
}

export interface MasailCategory {
  slug: string;
  parent_slug: null;
  label_en: string;
  label_ur: string;
  accent_color: string;
  display_order: number;
  is_essential_topic: boolean;
  published_count: number;
  subcategories: MasailSubcategory[];
}

export interface MasailPdfRef {
  pdf_id?: string;
  r2_key?: string;
  volume?: number | string;
  part?: number | string;
  printed_page?: number | string;
  page?: number | string;
  pdf_page_index?: number;
  pdf_end_page_index?: number;
  highlight_bbox_norm?: NormalizedBBox | null;
  overflow_bbox_norm?: NormalizedBBox | null;
}

export interface MasailEntry {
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
  conditions: string[];
  user_questions_text: string;
  is_essential: boolean;
  pdf_ref: MasailPdfRef;
  ocr_confidence: number | null;
  verification_status: 'draft' | 'verified' | 'published';
  content_sha256: string | null;
  updated_at: number;
}

export interface MasailCategoriesResponse {
  ok: boolean;
  corpus_version: string;
  total_parents: number;
  total_subcategories: number;
  categories: MasailCategory[];
}

export interface MasailSearchResponse {
  ok: boolean;
  corpus_version?: string;
  cache_hit?: boolean;
  match_confidence: MasailMatchConfidence;
  disclaimer: string;
  results: MasailEntry[];
}

export interface MasailPdfViewerParams {
  pdfId: string;
  page: number;
  endPage?: number;
  bbox?: NormalizedBBox | null;
  overflowBbox?: NormalizedBBox | null;
  maslaId?: string;
  printedPage?: string;
  bookTitle?: string;
  r2Key?: string;
  returnTo?: string;
}

export type RulingBadgeTone = 'emerald' | 'amber' | 'rose';

export const DEFAULT_MASAIL_DISCLAIMER =
  'Grounded in verified Hanafi texts. Consult a qualified Sunni Mufti for complex personal rulings.';

export const DEFAULT_R2_PUBLIC_BASE_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev';

/**
 * Parses and strictly clamps a normalized [0..1] bounding box from either a
 * comma-separated query param (`"0.12,0.25,0.88,0.42"`) or numeric tuple.
 */
export function parseNormalizedBbox(
  raw?: string | ReadonlyArray<number> | null
): NormalizedBBox | null {
  if (!raw) return null;
  const parts = Array.isArray(raw)
    ? raw.map((n) => Number(n))
    : String(raw)
        .split(',')
        .map((s) => Number.parseFloat(s.trim()));

  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }

  const x0 = Math.max(0, Math.min(1, parts[0]));
  const y0 = Math.max(0, Math.min(1, parts[1]));
  const x1 = Math.max(0, Math.min(1, parts[2]));
  const y1 = Math.max(0, Math.min(1, parts[3]));

  if (x1 <= x0 || y1 <= y0) return null;
  return [x0, y0, x1, y1];
}

export function formatNormalizedBbox(bbox?: NormalizedBBox | null): string | undefined {
  if (!bbox) return undefined;
  const parsed = parseNormalizedBbox(bbox);
  if (!parsed) return undefined;
  return parsed.map((v) => Number(v.toFixed(4))).join(',');
}

/**
 * Maps a Masla ruling_tag to its semantic tone:
 * - emerald: Permissible / Sunnah / Valid / Recommended
 * - amber: Wajib / Fard / Conditional / Makruh
 * - rose: Impermissible / Haram / Breaks Fast / Breaks Salah / Nullifies Wudu
 */
export function classifyRulingTone(rulingTag?: string | null): RulingBadgeTone {
  const s = String(rulingTag || '').toLowerCase();
  if (
    s.includes('impermissible') ||
    s.includes('haram') ||
    s.includes('breaks') ||
    s.includes('nullif') ||
    s.includes('invalid') ||
    s.includes('forbidden')
  ) {
    return 'rose';
  }
  if (
    s.includes('wajib') ||
    s.includes('fard') ||
    s.includes('conditional') ||
    s.includes('makruh') ||
    s.includes('obligatory') ||
    s.includes('qada') ||
    s.includes('kaffarah')
  ) {
    return 'amber';
  }
  return 'emerald';
}

export function formatRulingLabel(rulingTag?: string | null): string {
  const raw = String(rulingTag || '').trim();
  if (!raw) return 'Verified Ruling';
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatMasailCitationLabel(entry: MasailEntry): string {
  const book = entry.book_title_en || entry.book_slug || 'Bahar-e-Shariat';
  const ref = entry.pdf_ref || {};
  const parts: string[] = [];
  if (ref.volume !== undefined && ref.volume !== null && String(ref.volume).trim()) {
    parts.push(`Vol ${ref.volume}`);
  }
  if (ref.part !== undefined && ref.part !== null && String(ref.part).trim()) {
    parts.push(`Part ${ref.part}`);
  }
  const printed = ref.printed_page ?? ref.page;
  if (printed !== undefined && printed !== null && String(printed).trim()) {
    parts.push(`p. ${printed}`);
  }
  return parts.length > 0 ? `${book} · ${parts.join(', ')}` : book;
}

export function buildMasailPdfViewerRelativeUrl(
  entry: MasailEntry,
  returnTo?: string
): string {
  const ref = entry.pdf_ref || {};
  const pdfId =
    (typeof ref.pdf_id === 'string' && ref.pdf_id.trim()) ||
    `${entry.book_slug}-v${ref.volume ?? 1}`;
  const page = Number.isInteger(ref.pdf_page_index) && (ref.pdf_page_index as number) >= 1
    ? (ref.pdf_page_index as number)
    : Number.parseInt(String(ref.printed_page ?? ref.page ?? '1'), 10) || 1;

  const params = new URLSearchParams();
  params.set('page', String(page));

  if (
    typeof ref.pdf_end_page_index === 'number' &&
    Number.isInteger(ref.pdf_end_page_index) &&
    ref.pdf_end_page_index > page
  ) {
    params.set('endPage', String(ref.pdf_end_page_index));
  }

  const bboxStr = formatNormalizedBbox(ref.highlight_bbox_norm);
  if (bboxStr) params.set('bbox', bboxStr);

  const ovStr = formatNormalizedBbox(ref.overflow_bbox_norm);
  if (ovStr) params.set('overflowBbox', ovStr);

  params.set('maslaId', entry.id);

  const printed = ref.printed_page ?? ref.page;
  if (printed !== undefined && printed !== null && String(printed).trim()) {
    params.set('printedPage', String(printed));
  }

  const bookTitle = entry.book_title_en || entry.book_slug;
  if (bookTitle) params.set('bookTitle', bookTitle);

  if (typeof ref.r2_key === 'string' && ref.r2_key.trim()) {
    params.set('r2Key', ref.r2_key.trim());
  }

  if (returnTo && returnTo.startsWith('/')) {
    params.set('returnTo', returnTo);
  }

  return `/masail/book/${encodeURIComponent(pdfId)}?${params.toString()}`;
}

/**
 * Safely constructs the R2 PDF URL for Range-Streaming without permitting
 * untrusted external hosts, javascript:/data: schemes, or path traversal.
 */
export function resolveSafeR2PdfUrl(
  pdfId: string,
  r2Key?: string,
  r2PublicBaseUrl: string = DEFAULT_R2_PUBLIC_BASE_URL
): string {
  const cleanBase = (r2PublicBaseUrl || DEFAULT_R2_PUBLIC_BASE_URL).replace(/\/+$/, '');
  const sanitizedKey = String(r2Key || '')
    .trim()
    .replace(/^\/+/, '');

  if (
    sanitizedKey &&
    !sanitizedKey.includes('..') &&
    !sanitizedKey.includes('\\') &&
    !/^[a-z]+:/i.test(sanitizedKey) &&
    /^[a-zA-Z0-9/_\-.]+\.pdf$/i.test(sanitizedKey)
  ) {
    return `${cleanBase}/${sanitizedKey}`;
  }

  const safePdfId = String(pdfId || 'bahar-e-shariat-en-v1').replace(/[^a-zA-Z0-9._-]/g, '');
  const volMatch = safePdfId.match(/^(.+?)-(?:v|vol[_-]?)(\d+)$/i);
  if (volMatch) {
    const slug = volMatch[1];
    const volPadded = String(Number.parseInt(volMatch[2], 10)).padStart(2, '0');
    return `${cleanBase}/tadabbur/books/${slug}/vol_${volPadded}.pdf`;
  }
  return `${cleanBase}/tadabbur/books/${safePdfId}/vol_01.pdf`;
}
