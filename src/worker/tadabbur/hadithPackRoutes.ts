import { readValidatedJsonObject, tadabburError, tadabburJson } from './cors';
import {
  buildSafeFts5Query,
  buildSearchCacheKey,
  clampInt,
  classifyMatchConfidence,
  embedTextBgeM3,
  getCorpusVersion,
  reciprocalRankFusion,
  RRF_K,
  SEARCH_CACHE_TTL_SECONDS,
} from './searchUtils';
import type {
  HadithEditionDto,
  HadithTranslationDto,
  TadabburWorkerEnv,
} from './types';

const ALLOWED_HADITH_LANGS = new Set(['ar', 'en', 'ur', 'tr', 'bn', 'ms']);
const SAFE_PACK_SLUG_RE = /^[a-z0-9_]{2,48}$/;
const SAFE_EDITION_ID_RE = /^[a-z0-9_]{2,64}$/;
const SAFE_CANONICAL_ID_RE = /^[a-z0-9_]{2,48}:[a-z0-9_.-]{1,32}$/i;

function sanitizeHadithLang(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  return ALLOWED_HADITH_LANGS.has(norm) ? norm : null;
}

function sanitizePackSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  return SAFE_PACK_SLUG_RE.test(norm) ? norm : null;
}

function sanitizeEditionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  return SAFE_EDITION_ID_RE.test(norm) ? norm : null;
}

function sanitizeCanonicalId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  return SAFE_CANONICAL_ID_RE.test(norm) ? norm : null;
}

function safeParseGradesJson(raw: unknown): Array<{ name: string; grade: string }> {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        name: String(item.name ?? '').trim(),
        grade: String(item.grade ?? '').trim(),
      }))
      .filter((item) => item.name.length > 0);
  } catch {
    return [];
  }
}

interface HadithTranslationJoinedRow {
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
  sunni_grades_json: string;
  edition_local_num: string | null;
  pdf_r2_key: string | null;
  pdf_page_index: number | null;
  title_native?: string | null;
  title_en?: string | null;
  translator?: string | null;
  publisher?: string | null;
  aqeedah_school?: string | null;
  r2_pack_key?: string | null;
  audit_pass?: string | null;
}

function hydrateTranslationRow(row: HadithTranslationJoinedRow): HadithTranslationDto {
  return {
    id: row.id,
    canonical_id: row.canonical_id,
    book_slug: row.book_slug,
    hadith_number: row.hadith_number,
    edition_id: row.edition_id,
    lang: row.lang,
    chapter_id: row.chapter_id ?? null,
    chapter_title: row.chapter_title ?? null,
    narrator: row.narrator ?? null,
    text_display: row.text_display,
    sunni_grades: safeParseGradesJson(row.sunni_grades_json),
    edition_local_num: row.edition_local_num ?? null,
    pdf_r2_key: row.pdf_r2_key ?? null,
    pdf_page_index: typeof row.pdf_page_index === 'number' ? row.pdf_page_index : null,
    title_native: row.title_native ?? null,
    title_en: row.title_en ?? null,
    translator: row.translator ?? null,
    publisher: row.publisher ?? null,
    aqeedah_school: row.aqeedah_school ?? null,
    r2_pack_key: row.r2_pack_key ?? null,
    audit_pass: row.audit_pass ?? '2/2',
  };
}

/**
 * GET /api/tadabbur/hadith/registry
 * Serves the master verified `hadith/v1/manifests/hadith_registry.json` from R2,
 * falling back to D1 `hadith_editions` if the R2 manifest is not yet uploaded.
 */
export async function handleHadithRegistry(
  request: Request,
  env: TadabburWorkerEnv
): Promise<Response> {
  if (env.BOOKS_R2) {
    try {
      const obj = await env.BOOKS_R2.get('hadith/v1/manifests/hadith_registry.json');
      if (obj) {
        const manifest = await obj.json<Record<string, unknown>>();
        return tadabburJson(
          request,
          env,
          { ok: true, source: 'r2', ...manifest },
          {
            cacheControl: 'public, max-age=300',
            extraHeaders: obj.httpEtag ? { ETag: obj.httpEtag } : undefined,
          }
        );
      }
    } catch {
      // Fall through to D1 fallback.
    }
  }

  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'STORAGE_UNAVAILABLE', 'Neither R2 registry nor D1 is available.');
  }

  const res = await env.TADABBUR_DB.prepare(
    `SELECT
       edition_id, book_slug, lang, title_native, title_en, translator, publisher,
       aqeedah_school, r2_pack_key, r2_audit_key, total_records, non_empty_records,
       audit_pass, sha256, verified_at
     FROM hadith_editions
     WHERE audit_pass = '2/2'
     ORDER BY lang ASC, book_slug ASC`
  ).all<HadithEditionDto>();

  const editions = res.results || [];
  return tadabburJson(
    request,
    env,
    {
      ok: true,
      source: 'd1',
      schema_version: '1.0.0',
      bucket: 'ltadabbur-storage',
      total_editions: editions.length,
      editions,
    },
    { cacheControl: 'public, max-age=300' }
  );
}

/**
 * GET /api/tadabbur/hadith/editions?lang=ar&book_slug=bukhari
 * Lists verified (audit_pass = '2/2') multilingual Hadith editions from D1 (KV-cached).
 */
export async function handleHadithEditions(
  request: Request,
  env: TadabburWorkerEnv,
  url: URL
): Promise<Response> {
  const rawLang = url.searchParams.get('lang');
  const rawBook = url.searchParams.get('book_slug');

  const lang = rawLang ? sanitizeHadithLang(rawLang) : null;
  if (rawLang && !lang) {
    return tadabburError(request, env, 400, 'INVALID_LANG', "lang must be one of: ar, en, ur, tr, bn, ms.");
  }

  const bookSlug = rawBook ? sanitizePackSlug(rawBook) : null;
  if (rawBook && !bookSlug) {
    return tadabburError(request, env, 400, 'INVALID_BOOK_SLUG', 'Invalid book_slug format.');
  }

  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const corpusVersion = await getCorpusVersion(env.TADABBUR_DB);
  const cacheKey = `hadith:editions:v${corpusVersion}:${lang ?? 'all'}:${bookSlug ?? 'all'}`;

  if (env.SEARCH_KV) {
    try {
      const cached = (await env.SEARCH_KV.get(cacheKey, 'json')) as Record<string, unknown> | null;
      if (cached && Array.isArray(cached.editions)) {
        return tadabburJson(
          request,
          env,
          { ...cached, cache_hit: true },
          {
            cacheControl: 'public, max-age=300',
            extraHeaders: { 'X-Tadabbur-Cache': 'HIT' },
          }
        );
      }
    } catch {
      // Fall through to D1.
    }
  }

  const conditions: string[] = [`audit_pass = '2/2'`];
  const params: unknown[] = [];
  if (lang) {
    conditions.push(`lang = ?`);
    params.push(lang);
  }
  if (bookSlug) {
    conditions.push(`book_slug = ?`);
    params.push(bookSlug);
  }

  const rowsRes = await env.TADABBUR_DB.prepare(
    `SELECT
       edition_id, book_slug, lang, title_native, title_en, translator, publisher,
       aqeedah_school, r2_pack_key, r2_audit_key, total_records, non_empty_records,
       audit_pass, sha256, verified_at
     FROM hadith_editions
     WHERE ${conditions.join(' AND ')}
     ORDER BY lang ASC, book_slug ASC`
  )
    .bind(...params)
    .all<HadithEditionDto>();

  const payload = {
    ok: true,
    corpus_version: corpusVersion,
    editions: rowsRes.results || [],
  };

  if (env.SEARCH_KV) {
    try {
      await env.SEARCH_KV.put(cacheKey, JSON.stringify(payload), {
        expirationTtl: SEARCH_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal KV failure.
    }
  }

  return tadabburJson(
    request,
    env,
    { ...payload, cache_hit: false },
    {
      cacheControl: 'public, max-age=300',
      extraHeaders: { 'X-Tadabbur-Cache': 'MISS' },
    }
  );
}

/**
 * GET /api/tadabbur/hadith/pack/:lang/:bookSlug
 * Streams ONLY verified R2 live packs (`hadith/v1/live/packs/{lang}/{bookSlug}.json`).
 * Strictly rejects any invalid lang/slug or traversal attempt; never serves `staging/`.
 */
export async function handleHadithPackDownload(
  request: Request,
  env: TadabburWorkerEnv,
  rawLang: string,
  rawBookSlug: string
): Promise<Response> {
  if (!env.BOOKS_R2) {
    return tadabburError(request, env, 503, 'R2_UNAVAILABLE', 'BOOKS_R2 binding is unavailable.');
  }

  const lang = sanitizeHadithLang(rawLang);
  const bookSlug = sanitizePackSlug(rawBookSlug);
  if (!lang || !bookSlug) {
    return tadabburError(
      request,
      env,
      400,
      'INVALID_PACK_KEY',
      'Invalid language or book slug for verified R2 pack.'
    );
  }

  const r2Key = `hadith/v1/live/packs/${lang}/${bookSlug}.json`;
  const obj = await env.BOOKS_R2.get(r2Key);
  if (!obj) {
    return tadabburError(request, env, 404, 'PACK_NOT_FOUND', `Verified pack not found at ${r2Key}.`);
  }

  const packJson = await obj.json<Record<string, unknown>>();
  return tadabburJson(
    request,
    env,
    packJson,
    {
      cacheControl: 'public, max-age=3600',
      extraHeaders: obj.httpEtag ? { ETag: obj.httpEtag } : undefined,
    }
  );
}

/**
 * GET /api/tadabbur/hadith/canonical/:canonicalId
 * Fetches all verified language translations anchored to a canonical Arabic ID (e.g. `nawawi40:1`).
 */
export async function handleHadithCanonicalById(
  request: Request,
  env: TadabburWorkerEnv,
  rawCanonicalId: string,
  url: URL
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const canonicalId = sanitizeCanonicalId(rawCanonicalId);
  if (!canonicalId) {
    return tadabburError(
      request,
      env,
      400,
      'INVALID_CANONICAL_ID',
      "canonicalId must match '{book_slug}:{number}' (e.g. 'bukhari:1' or 'nawawi40:1')."
    );
  }

  const rawLang = url.searchParams.get('lang');
  const lang = rawLang ? sanitizeHadithLang(rawLang) : null;
  if (rawLang && !lang) {
    return tadabburError(request, env, 400, 'INVALID_LANG', "lang must be one of: ar, en, ur, tr, bn, ms.");
  }

  const conditions: string[] = [`t.canonical_id = ?`, `e.audit_pass = '2/2'`];
  const params: unknown[] = [canonicalId];
  if (lang) {
    conditions.push(`t.lang = ?`);
    params.push(lang);
  }

  const rowsRes = await env.TADABBUR_DB.prepare(
    `SELECT
       t.id, t.canonical_id, t.book_slug, t.hadith_number, t.edition_id, t.lang,
       t.chapter_id, t.chapter_title, t.narrator, t.text_display, t.sunni_grades_json,
       t.edition_local_num, t.pdf_r2_key, t.pdf_page_index,
       e.title_native, e.title_en, e.translator, e.publisher, e.aqeedah_school,
       e.r2_pack_key, e.audit_pass
     FROM hadith_translations t
     INNER JOIN hadith_editions e ON e.edition_id = t.edition_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY CASE t.lang WHEN 'ar' THEN 0 WHEN 'en' THEN 1 WHEN 'ur' THEN 2 WHEN 'tr' THEN 3 WHEN 'bn' THEN 4 WHEN 'ms' THEN 5 ELSE 6 END ASC`
  )
    .bind(...params)
    .all<HadithTranslationJoinedRow>();

  const translations = (rowsRes.results || []).map(hydrateTranslationRow);
  if (translations.length === 0) {
    return tadabburError(request, env, 404, 'CANONICAL_NOT_FOUND', 'No verified translations found for canonical_id.');
  }

  return tadabburJson(
    request,
    env,
    {
      ok: true,
      canonical_id: canonicalId,
      translations,
    },
    { cacheControl: 'public, max-age=300' }
  );
}

/**
 * POST /api/tadabbur/hadith/translations/search
 * Multilingual FTS5 (`hadith_translations_fts`) + Vectorize (`HADITH_VEC` @cf/baai/bge-m3)
 * hybrid search over verified `audit_pass = '2/2'` Hadith packs (ar/en/ur/tr/bn).
 */
export async function handleHadithTranslationsSearch(
  request: Request,
  env: TadabburWorkerEnv
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const bodyResult = await readValidatedJsonObject(request);
  if (!bodyResult.ok) {
    return tadabburError(request, env, bodyResult.status, bodyResult.code, bodyResult.message);
  }

  const rawBody = bodyResult.data;
  const query = typeof rawBody.query === 'string' ? rawBody.query.trim().slice(0, 300) : '';
  const lang = rawBody.lang ? sanitizeHadithLang(rawBody.lang) : null;
  const bookSlug = rawBody.book_slug ? sanitizePackSlug(rawBody.book_slug) : null;
  const editionId = rawBody.edition_id ? sanitizeEditionId(rawBody.edition_id) : null;

  if (rawBody.lang && !lang) {
    return tadabburError(request, env, 400, 'INVALID_LANG', "lang must be one of: ar, en, ur, tr, bn, ms.");
  }
  if (rawBody.book_slug && !bookSlug) {
    return tadabburError(request, env, 400, 'INVALID_BOOK_SLUG', 'Invalid book_slug format.');
  }
  if (rawBody.edition_id && !editionId) {
    return tadabburError(request, env, 400, 'INVALID_EDITION_ID', 'Invalid edition_id format.');
  }

  const limit = clampInt(rawBody.limit, 20, 1, 50);
  const offset = clampInt(rawBody.offset, 0, 0, 1000);
  const corpusVersion = await getCorpusVersion(env.TADABBUR_DB);

  // Empty query browse path (0 AI cost)
  if (!query) {
    const conditions: string[] = [`e.audit_pass = '2/2'`];
    const params: unknown[] = [];
    if (lang) {
      conditions.push(`t.lang = ?`);
      params.push(lang);
    }
    if (bookSlug) {
      conditions.push(`t.book_slug = ?`);
      params.push(bookSlug);
    }
    if (editionId) {
      conditions.push(`t.edition_id = ?`);
      params.push(editionId);
    }
    params.push(limit, offset);

    const rowsRes = await env.TADABBUR_DB.prepare(
      `SELECT
         t.id, t.canonical_id, t.book_slug, t.hadith_number, t.edition_id, t.lang,
         t.chapter_id, t.chapter_title, t.narrator, t.text_display, t.sunni_grades_json,
         t.edition_local_num, t.pdf_r2_key, t.pdf_page_index,
         e.title_native, e.title_en, e.translator, e.publisher, e.aqeedah_school,
         e.r2_pack_key, e.audit_pass
       FROM hadith_translations t
       INNER JOIN hadith_editions e ON e.edition_id = t.edition_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY t.id ASC
       LIMIT ? OFFSET ?`
    )
      .bind(...params)
      .all<HadithTranslationJoinedRow>();

    const results = (rowsRes.results || []).map(hydrateTranslationRow);
    return tadabburJson(request, env, {
      ok: true,
      corpus_version: corpusVersion,
      cache_hit: false,
      match_confidence: results.length > 0 ? 'EXACT' : 'NO_MATCH',
      results,
    });
  }

  const cacheKey = await buildSearchCacheKey('hadith', corpusVersion, {
    scope: 'translations',
    query: query.toLowerCase(),
    lang,
    book_slug: bookSlug,
    edition_id: editionId,
    limit,
    offset,
  });

  if (env.SEARCH_KV) {
    try {
      const cached = (await env.SEARCH_KV.get(cacheKey, 'json')) as Record<string, unknown> | null;
      if (cached && Array.isArray(cached.results)) {
        return tadabburJson(
          request,
          env,
          { ...cached, cache_hit: true },
          {
            cacheControl: 'public, max-age=60',
            extraHeaders: { 'X-Tadabbur-Cache': 'HIT' },
          }
        );
      }
    } catch {
      // Fall through to live search.
    }
  }

  const candidateDepth = Math.min(80, Math.max(30, offset + limit + 25));
  const ftsQuery = buildSafeFts5Query(query);
  const directCanonical = sanitizeCanonicalId(query);

  const exactPromise = (async (): Promise<string[]> => {
    if (!directCanonical || !env.TADABBUR_DB) return [];
    const conditions: string[] = [`t.canonical_id = ?`, `e.audit_pass = '2/2'`];
    const params: unknown[] = [directCanonical];
    if (lang) {
      conditions.push(`t.lang = ?`);
      params.push(lang);
    }
    if (editionId) {
      conditions.push(`t.edition_id = ?`);
      params.push(editionId);
    }
    const res = await env.TADABBUR_DB.prepare(
      `SELECT t.id
       FROM hadith_translations t
       INNER JOIN hadith_editions e ON e.edition_id = t.edition_id
       WHERE ${conditions.join(' AND ')}
       LIMIT 10`
    )
      .bind(...params)
      .all<{ id: number }>();
    return (res.results || []).map((r) => String(r.id));
  })();

  const ftsPromise = (async (): Promise<string[]> => {
    if (!ftsQuery || !env.TADABBUR_DB) return [];
    const conditions: string[] = [`hadith_translations_fts MATCH ?`, `e.audit_pass = '2/2'`];
    const params: unknown[] = [ftsQuery];
    if (lang) {
      conditions.push(`t.lang = ?`);
      params.push(lang);
    }
    if (bookSlug) {
      conditions.push(`t.book_slug = ?`);
      params.push(bookSlug);
    }
    if (editionId) {
      conditions.push(`t.edition_id = ?`);
      params.push(editionId);
    }
    params.push(candidateDepth);

    try {
      const ftsRes = await env.TADABBUR_DB.prepare(
        `SELECT t.id, bm25(hadith_translations_fts) AS rank_score
         FROM hadith_translations_fts
         INNER JOIN hadith_translations t ON t.id = hadith_translations_fts.rowid
         INNER JOIN hadith_editions e ON e.edition_id = t.edition_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY bm25(hadith_translations_fts) ASC
         LIMIT ?`
      )
        .bind(...params)
        .all<{ id: number }>();
      return (ftsRes.results || []).map((r) => String(r.id));
    } catch {
      return [];
    }
  })();

  const vectorPromise = (async (): Promise<{ keys: Array<{ edition_id: string; canonical_id: string }>; topScore: number }> => {
    if (!env.HADITH_VEC || !env.AI) return { keys: [], topScore: 0 };
    const vector = await embedTextBgeM3(env.AI, query);
    if (!vector) return { keys: [], topScore: 0 };

    const filter: Record<string, string> = {};
    if (lang) filter.lang = lang;
    if (bookSlug) filter.book_slug = bookSlug;
    if (editionId) filter.edition_id = editionId;

    try {
      const vecRes = await env.HADITH_VEC.query(vector, {
        topK: candidateDepth,
        filter: Object.keys(filter).length > 0 ? filter : undefined,
        returnMetadata: 'indexed',
      });
      const matches = Array.isArray(vecRes?.matches) ? vecRes.matches : [];
      const keys = matches
        .map((m) => {
          const meta = m.metadata || {};
          const ed = sanitizeEditionId(meta.edition_id);
          const cid = sanitizeCanonicalId(meta.canonical_id);
          return ed && cid ? { edition_id: ed, canonical_id: cid } : null;
        })
        .filter((x): x is { edition_id: string; canonical_id: string } => Boolean(x));
      return {
        keys,
        topScore: matches.length > 0 ? Number(matches[0].score || 0) : 0,
      };
    } catch {
      return { keys: [], topScore: 0 };
    }
  })();

  const [exactIds, ftsIds, vecRes] = await Promise.all([exactPromise, ftsPromise, vectorPromise]);

  // Resolve any Vectorize (edition_id, canonical_id) pairs to integer row IDs in D1
  const vecRowIds: string[] = [];
  if (vecRes.keys.length > 0) {
    const pairClauses = vecRes.keys.map(() => `(t.edition_id = ? AND t.canonical_id = ?)`).join(' OR ');
    const pairParams: unknown[] = [];
    for (const k of vecRes.keys) {
      pairParams.push(k.edition_id, k.canonical_id);
    }
    const resolved = await env.TADABBUR_DB.prepare(
      `SELECT t.id, t.edition_id, t.canonical_id
       FROM hadith_translations t
       INNER JOIN hadith_editions e ON e.edition_id = t.edition_id
       WHERE e.audit_pass = '2/2' AND (${pairClauses})`
    )
      .bind(...pairParams)
      .all<{ id: number; edition_id: string; canonical_id: string }>();

    const keyToId = new Map<string, string>();
    for (const row of resolved.results || []) {
      keyToId.set(`${row.edition_id}|${row.canonical_id}`, String(row.id));
    }
    for (const k of vecRes.keys) {
      const id = keyToId.get(`${k.edition_id}|${k.canonical_id}`);
      if (id) vecRowIds.push(id);
    }
  }

  const fused = reciprocalRankFusion(
    [
      { ids: vecRowIds, weight: 1 },
      { ids: ftsIds, weight: 1 },
    ],
    RRF_K
  );

  const orderedIds: number[] = [];
  const seen = new Set<string>();
  for (const id of exactIds) {
    if (!seen.has(id)) {
      seen.add(id);
      orderedIds.push(Number(id));
    }
  }
  for (const item of fused) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      orderedIds.push(Number(item.id));
    }
  }

  const hydrateIds = orderedIds.slice(0, 90);
  const rankMap = new Map<number, number>(hydrateIds.map((id, idx) => [id, idx]));

  let results: HadithTranslationDto[] = [];
  if (hydrateIds.length > 0) {
    const placeholders = hydrateIds.map(() => '?').join(', ');
    const hydratedRes = await env.TADABBUR_DB.prepare(
      `SELECT
         t.id, t.canonical_id, t.book_slug, t.hadith_number, t.edition_id, t.lang,
         t.chapter_id, t.chapter_title, t.narrator, t.text_display, t.sunni_grades_json,
         t.edition_local_num, t.pdf_r2_key, t.pdf_page_index,
         e.title_native, e.title_en, e.translator, e.publisher, e.aqeedah_school,
         e.r2_pack_key, e.audit_pass
       FROM hadith_translations t
       INNER JOIN hadith_editions e ON e.edition_id = t.edition_id
       WHERE t.id IN (${placeholders}) AND e.audit_pass = '2/2'`
    )
      .bind(...hydrateIds)
      .all<HadithTranslationJoinedRow>();

    const hydrated = (hydratedRes.results || []).map(hydrateTranslationRow);
    hydrated.sort((a, b) => (rankMap.get(a.id) ?? 9999) - (rankMap.get(b.id) ?? 9999));
    results = hydrated.slice(offset, offset + limit);
  }

  const matchConfidence = classifyMatchConfidence({
    resultCount: results.length,
    topVectorScore: vecRes.topScore,
    hasFtsMatch: ftsIds.length > 0,
    hasExactCitation: exactIds.length > 0,
  });

  const payload = {
    ok: true,
    corpus_version: corpusVersion,
    match_confidence: matchConfidence,
    results,
  };

  if (env.SEARCH_KV) {
    try {
      await env.SEARCH_KV.put(cacheKey, JSON.stringify(payload), {
        expirationTtl: SEARCH_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal KV failure.
    }
  }

  return tadabburJson(
    request,
    env,
    { ...payload, cache_hit: false },
    {
      cacheControl: 'public, max-age=60',
      extraHeaders: { 'X-Tadabbur-Cache': 'MISS' },
    }
  );
}
