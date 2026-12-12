/**
 * Taffarus Tadabbur — Feature #4: Baby Names Library Cloudflare Worker Router
 * (`worker/routes/tadabburNames.ts`)
 *
 * Exposes read-only, edge-cached, cursor-paginated endpoints backed by Cloudflare D1 (`env.TADABBUR_DB`):
 *  - GET /api/tadabbur/names/search     (FTS5 search + structured filters)
 *  - GET /api/tadabbur/names/by-letter  (A-Z / ا-ے letter-rail pagination)
 *  - GET /api/tadabbur/names/by-tier    (5-Tier historical catalog pagination)
 *
 * Security invariants:
 *  - Strictly parameterized D1 `.bind(...)` queries (zero raw interpolation)
 *  - FTS5 user input sanitized to safe quoted prefix tokens (prevents MATCH syntax injection)
 *  - Strict enum validation on gender/tier/roleTag/origin/script & hard cap `limit <= 50`
 *  - Strict CORS allowlist parsed from `env.TADABBUR_ALLOWED_ORIGINS` (never wildcard `*`)
 *  - Edge caching header `Cache-Control: public, max-age=3600` on successful GET responses
 */

import {
  NAME_HISTORICAL_TIERS,
  NAME_ORIGINS,
  NAME_ROLE_TAGS,
  type NameEntry,
  type NameGender,
  type NameHistoricalTier,
  type NameOrigin,
  type NameRoleTag,
} from '../../src/modules/tadabbur/names/types/names.types';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface TadabburNamesWorkerEnv {
  TADABBUR_DB: D1DatabaseLike;
  TADABBUR_ALLOWED_ORIGINS?: string;
}

export interface NameEntryDbRow {
  id: string;
  gender: NameGender;
  arabic: string;
  arabic_norm?: string;
  urdu: string;
  english: string;
  phonetic: string;
  meaning_en: string;
  meaning_ur: string;
  first_letter_en: string;
  first_letter_ur: string;
  tier: NameHistoricalTier;
  role_tag: NameRoleTag;
  origin: NameOrigin;
  is_quranic: number;
  quran_reference?: string | null;
  historical_note_en?: string | null;
  historical_note_ur?: string | null;
  darul_ifta_verified: number;
  citation_label?: string | null;
}

export const MAX_NAMES_PAGE_LIMIT = 50;
export const DEFAULT_NAMES_PAGE_LIMIT = 30;
export const NAMES_CACHE_CONTROL = 'public, max-age=3600';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://taffarus.com',
  'https://www.taffarus.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:8081',
];

const VALID_GENDERS = new Set<string>(['boy', 'girl']);
const VALID_TIERS = new Set<string>(NAME_HISTORICAL_TIERS);
const VALID_ROLES = new Set<string>(NAME_ROLE_TAGS);
const VALID_ORIGINS = new Set<string>(NAME_ORIGINS);

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu;

export function normalizeArabicForQuery(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ى/gu, 'ي')
    .replace(/ة/gu, 'ه')
    .replace(/ی/gu, 'ي')
    .replace(/ک/gu, 'ك')
    .trim();
}

/**
 * Converts untrusted user input into a safe SQLite FTS5 MATCH expression by
 * stripping all FTS5 operator syntax and wrapping each clean Unicode word as `"token"*`.
 */
export function sanitizeFts5Query(rawQuery: string): string | null {
  const normalized = normalizeArabicForQuery(rawQuery || '').slice(0, 120);
  // Keep only Unicode letters, numbers, and whitespace
  const cleaned = normalized.replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim();
  if (!cleaned) return null;

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^(?:AND|OR|NOT|NEAR)$/i.test(t))
    .slice(0, 6);

  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' ');
}

export function parsePageLimit(raw: string | null): number {
  if (!raw) return DEFAULT_NAMES_PAGE_LIMIT;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_NAMES_PAGE_LIMIT;
  return Math.min(MAX_NAMES_PAGE_LIMIT, parsed);
}

export function encodeUtf8Base64Url(payload: string): string {
  const bytes = new TextEncoder().encode(payload);
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  return Buffer.from(bytes).toString('base64url');
}

export function decodeUtf8Base64Url(cursor: string): string {
  if (typeof atob === 'function') {
    const normalized = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const binary = atob(normalized + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  return Buffer.from(cursor, 'base64url').toString('utf8');
}

export function encodeOffsetCursor(offset: number, queryContext?: string): string {
  const obj: { o: number; q?: string } = { o: Math.max(0, Math.floor(offset)) };
  if (queryContext) {
    obj.q = queryContext.slice(0, 64);
  }
  return encodeUtf8Base64Url(JSON.stringify(obj));
}

export function decodeOffsetCursor(cursor: string | null): number {
  if (!cursor) return 0;
  try {
    const raw = decodeUtf8Base64Url(cursor);
    const parsed = JSON.parse(raw) as { o?: unknown };
    if (typeof parsed.o === 'number' && Number.isInteger(parsed.o) && parsed.o >= 0) {
      return Math.min(parsed.o, 100_000);
    }
    return 0;
  } catch {
    return 0;
  }
}

export function mapDbRowToNameEntry(row: NameEntryDbRow): NameEntry {
  const entry: NameEntry = {
    id: row.id,
    gender: row.gender,
    arabic: row.arabic,
    urdu: row.urdu,
    english: row.english,
    phonetic: row.phonetic,
    meaning: {
      en: row.meaning_en,
      ur: row.meaning_ur,
    },
    firstLetterEn: row.first_letter_en,
    firstLetterUr: row.first_letter_ur,
    tier: row.tier,
    roleTag: row.role_tag,
    origin: row.origin,
    isQuranic: Boolean(row.is_quranic),
    darulIftaVerified: Boolean(row.darul_ifta_verified),
  };

  if (row.quran_reference) {
    entry.quranReference = row.quran_reference;
  }
  if (row.historical_note_en || row.historical_note_ur) {
    entry.historicalNote = {
      en: row.historical_note_en ?? '',
      ur: row.historical_note_ur ?? '',
    };
  }
  if (row.citation_label) {
    entry.citationLabel = row.citation_label;
  }
  return entry;
}

function resolveAllowedOrigins(env: TadabburNamesWorkerEnv): Set<string> {
  const raw = env.TADABBUR_ALLOWED_ORIGINS?.trim();
  if (!raw) return new Set(DEFAULT_ALLOWED_ORIGINS);
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

function buildCorsHeaders(request: Request, env: TadabburNamesWorkerEnv): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowed = resolveAllowedOrigins(env);
  const headers: Record<string, string> = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
  };
  if (origin && allowed.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  cacheControl?: string
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders,
  };
  if (cacheControl) {
    headers['Cache-Control'] = cacheControl;
  }
  return new Response(JSON.stringify(body), { status, headers });
}

interface ParsedCommonFilters {
  gender?: NameGender;
  tier?: NameHistoricalTier;
  roleTag?: NameRoleTag;
  origin?: NameOrigin;
  isQuranic?: boolean;
  darulIftaVerified?: boolean;
  maxLength?: number;
  error?: string;
}

function parseCommonFilters(params: URLSearchParams): ParsedCommonFilters {
  const out: ParsedCommonFilters = {};

  const gender = params.get('gender')?.trim();
  if (gender) {
    if (!VALID_GENDERS.has(gender)) return { error: `Invalid gender "${gender}"` };
    out.gender = gender as NameGender;
  }

  const tier = params.get('tier')?.trim();
  if (tier) {
    if (!VALID_TIERS.has(tier)) return { error: `Invalid tier "${tier}"` };
    out.tier = tier as NameHistoricalTier;
  }

  const roleTag = params.get('roleTag')?.trim();
  if (roleTag) {
    if (!VALID_ROLES.has(roleTag)) return { error: `Invalid roleTag "${roleTag}"` };
    out.roleTag = roleTag as NameRoleTag;
  }

  const origin = params.get('origin')?.trim();
  if (origin) {
    if (!VALID_ORIGINS.has(origin)) return { error: `Invalid origin "${origin}"` };
    out.origin = origin as NameOrigin;
  }

  const isQuranic = params.get('isQuranic')?.trim();
  if (isQuranic === '1' || isQuranic === 'true') out.isQuranic = true;
  else if (isQuranic === '0' || isQuranic === 'false') out.isQuranic = false;

  const darulIftaVerified = params.get('darulIftaVerified')?.trim();
  if (darulIftaVerified === '1' || darulIftaVerified === 'true') out.darulIftaVerified = true;
  else if (darulIftaVerified === '0' || darulIftaVerified === 'false') out.darulIftaVerified = false;

  const maxLengthRaw = params.get('maxLength')?.trim();
  if (maxLengthRaw) {
    const ml = Number.parseInt(maxLengthRaw, 10);
    if (!Number.isFinite(ml) || ml < 1 || ml > 64) {
      return { error: 'Invalid maxLength parameter (must be 1..64)' };
    }
    out.maxLength = ml;
  }

  return out;
}

function appendCommonWhereClauses(
  filters: ParsedCommonFilters,
  aliasPrefix: string,
  clauses: string[],
  bindings: unknown[]
): void {
  if (filters.gender) {
    clauses.push(`${aliasPrefix}gender = ?`);
    bindings.push(filters.gender);
  }
  if (filters.tier) {
    clauses.push(`${aliasPrefix}tier = ?`);
    bindings.push(filters.tier);
  }
  if (filters.roleTag) {
    clauses.push(`${aliasPrefix}role_tag = ?`);
    bindings.push(filters.roleTag);
  }
  if (filters.origin) {
    clauses.push(`${aliasPrefix}origin = ?`);
    bindings.push(filters.origin);
  }
  if (typeof filters.isQuranic === 'boolean') {
    clauses.push(`${aliasPrefix}is_quranic = ?`);
    bindings.push(filters.isQuranic ? 1 : 0);
  }
  if (typeof filters.darulIftaVerified === 'boolean') {
    clauses.push(`${aliasPrefix}darul_ifta_verified = ?`);
    bindings.push(filters.darulIftaVerified ? 1 : 0);
  }
  if (typeof filters.maxLength === 'number') {
    clauses.push(`${aliasPrefix}english_length <= ?`);
    bindings.push(filters.maxLength);
  }
}

const SELECT_COLUMNS = `
  n.id, n.gender, n.arabic, n.urdu, n.english, n.phonetic,
  n.meaning_en, n.meaning_ur, n.first_letter_en, n.first_letter_ur,
  n.tier, n.role_tag, n.origin, n.is_quranic, n.quran_reference,
  n.historical_note_en, n.historical_note_ur, n.darul_ifta_verified,
  n.citation_label
`;

export async function handleTadabburNamesRequest(
  request: Request,
  env: TadabburNamesWorkerEnv
): Promise<Response> {
  const corsHeaders = buildCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    const origin = request.headers.get('Origin');
    if (origin && !corsHeaders['Access-Control-Allow-Origin']) {
      return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405, corsHeaders);
  }

  if (!env?.TADABBUR_DB) {
    return jsonResponse({ error: 'Database binding unavailable' }, 503, corsHeaders);
  }

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '');
  const params = url.searchParams;
  const limit = parsePageLimit(params.get('limit'));
  const offset = decodeOffsetCursor(params.get('cursor'));
  const fetchLimit = limit + 1;

  const filters = parseCommonFilters(params);
  if (filters.error) {
    return jsonResponse({ error: filters.error }, 400, corsHeaders);
  }

  try {
    // 1. GET /api/tadabbur/names/search
    if (pathname === '/api/tadabbur/names/search') {
      const rawQ = params.get('q') ?? params.get('query') ?? '';
      const ftsQuery = sanitizeFts5Query(rawQ);
      const clauses: string[] = [];
      const bindings: unknown[] = [];

      if (ftsQuery) {
        clauses.push('names_fts MATCH ?');
        bindings.push(ftsQuery);
      }
      appendCommonWhereClauses(filters, 'n.', clauses, bindings);

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const sql = ftsQuery
        ? `SELECT ${SELECT_COLUMNS}
           FROM names_fts
           JOIN names_entries n ON n.rowid = names_fts.rowid
           ${whereSql}
           ORDER BY bm25(names_fts), n.order_rank ASC, n.english ASC, n.id ASC
           LIMIT ? OFFSET ?`
        : `SELECT ${SELECT_COLUMNS}
           FROM names_entries n
           ${whereSql}
           ORDER BY n.order_rank ASC, n.english ASC, n.id ASC
           LIMIT ? OFFSET ?`;

      bindings.push(fetchLimit, offset);
      const { results } = await env.TADABBUR_DB.prepare(sql)
        .bind(...bindings)
        .all<NameEntryDbRow>();

      const hasMore = results.length > limit;
      const pageRows = hasMore ? results.slice(0, limit) : results;
      const nextCursor = hasMore ? encodeOffsetCursor(offset + limit) : null;

      return jsonResponse(
        {
          items: pageRows.map(mapDbRowToNameEntry),
          nextCursor,
          hasMore,
          limit,
        },
        200,
        corsHeaders,
        NAMES_CACHE_CONTROL
      );
    }

    // 2. GET /api/tadabbur/names/by-letter
    if (pathname === '/api/tadabbur/names/by-letter') {
      const script = (params.get('script') || 'en').trim().toLowerCase();
      if (script !== 'en' && script !== 'ur') {
        return jsonResponse({ error: 'Invalid script parameter (expected "en" or "ur")' }, 400, corsHeaders);
      }

      const letterRaw = (params.get('letter') || '').trim();
      if (!letterRaw || letterRaw.length > 4) {
        return jsonResponse({ error: 'Missing or invalid letter parameter' }, 400, corsHeaders);
      }

      const letter = script === 'en' ? letterRaw.toUpperCase() : letterRaw;
      if (script === 'en' && !/^[A-Z]$/.test(letter)) {
        return jsonResponse({ error: 'English letter must be A-Z' }, 400, corsHeaders);
      }

      const clauses: string[] = [
        script === 'en' ? 'n.first_letter_en = ?' : 'n.first_letter_ur = ?',
      ];
      const bindings: unknown[] = [letter];
      appendCommonWhereClauses(filters, 'n.', clauses, bindings);

      const orderCol = script === 'en' ? 'n.english' : 'n.urdu';
      const sql = `SELECT ${SELECT_COLUMNS}
        FROM names_entries n
        WHERE ${clauses.join(' AND ')}
        ORDER BY ${orderCol} ASC, n.id ASC
        LIMIT ? OFFSET ?`;

      bindings.push(fetchLimit, offset);
      const { results } = await env.TADABBUR_DB.prepare(sql)
        .bind(...bindings)
        .all<NameEntryDbRow>();

      const hasMore = results.length > limit;
      const pageRows = hasMore ? results.slice(0, limit) : results;
      const nextCursor = hasMore ? encodeOffsetCursor(offset + limit) : null;

      return jsonResponse(
        {
          items: pageRows.map(mapDbRowToNameEntry),
          letter,
          script,
          nextCursor,
          hasMore,
          limit,
        },
        200,
        corsHeaders,
        NAMES_CACHE_CONTROL
      );
    }

    // 3. GET /api/tadabbur/names/by-tier
    if (pathname === '/api/tadabbur/names/by-tier') {
      const tier = params.get('tier')?.trim();
      if (!tier || !VALID_TIERS.has(tier)) {
        return jsonResponse({ error: 'Missing or invalid tier parameter' }, 400, corsHeaders);
      }

      const clauses: string[] = ['n.tier = ?'];
      const bindings: unknown[] = [tier];
      appendCommonWhereClauses({ ...filters, tier: undefined }, 'n.', clauses, bindings);

      const sql = `SELECT ${SELECT_COLUMNS}
        FROM names_entries n
        WHERE ${clauses.join(' AND ')}
        ORDER BY n.order_rank ASC, n.english ASC, n.id ASC
        LIMIT ? OFFSET ?`;

      bindings.push(fetchLimit, offset);
      const { results } = await env.TADABBUR_DB.prepare(sql)
        .bind(...bindings)
        .all<NameEntryDbRow>();

      const hasMore = results.length > limit;
      const pageRows = hasMore ? results.slice(0, limit) : results;
      const nextCursor = hasMore ? encodeOffsetCursor(offset + limit) : null;

      return jsonResponse(
        {
          items: pageRows.map(mapDbRowToNameEntry),
          tier,
          nextCursor,
          hasMore,
          limit,
        },
        200,
        corsHeaders,
        NAMES_CACHE_CONTROL
      );
    }

    return jsonResponse({ error: 'Not Found' }, 404, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Failed to query names catalog' }, 500, corsHeaders);
  }
}
