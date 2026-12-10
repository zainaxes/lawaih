import { readValidatedJsonObject, tadabburError, tadabburJson } from './cors';
import {
  buildSearchCacheKey,
  clampInt,
  classifyMatchConfidence,
  embedTextBgeM3,
  getCorpusVersion,
  reciprocalRankFusion,
  RRF_K,
  safeJsonParse,
  sanitizeEntryId,
  sanitizeSlug,
  SEARCH_CACHE_TTL_SECONDS,
  buildSafeFts5Query,
} from './searchUtils';
import type {
  MasailCategoryNode,
  MasailEntryDto,
  MasailSubcategoryNode,
  TadabburWorkerEnv,
} from './types';

export const MASAIL_DISCLAIMER =
  'Grounded in verified Hanafi texts. Consult a qualified Sunni Mufti for complex personal rulings.';

const DEFAULT_R2_PUBLIC_BASE = 'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev';

interface MasailEntryDbRow {
  id: string;
  book_slug: string;
  book_title_en?: string | null;
  book_title_ur?: string | null;
  book_author_en?: string | null;
  book_author_ur?: string | null;
  book_priority?: number | null;
  language: 'en' | 'ur';
  category_slug: string;
  subcategory_slug: string;
  title_en: string;
  title_ur: string | null;
  ruling_tag: string | null;
  short_answer_en: string;
  short_answer_ur: string | null;
  verbatim_text: string;
  conditions_json: string;
  user_questions_text: string;
  is_essential: number;
  pdf_ref_json: string;
  ocr_confidence: number | null;
  verification_status: 'draft' | 'verified' | 'published';
  content_sha256: string | null;
  updated_at: number;
}

function hydrateMasailEntry(row: MasailEntryDbRow): MasailEntryDto {
  return {
    id: row.id,
    book_slug: row.book_slug,
    book_title_en: row.book_title_en ?? null,
    book_title_ur: row.book_title_ur ?? null,
    book_author_en: row.book_author_en ?? null,
    book_author_ur: row.book_author_ur ?? null,
    book_priority: typeof row.book_priority === 'number' ? row.book_priority : 100,
    language: row.language,
    category_slug: row.category_slug,
    subcategory_slug: row.subcategory_slug,
    title_en: row.title_en,
    title_ur: row.title_ur ?? null,
    ruling_tag: row.ruling_tag ?? null,
    short_answer_en: row.short_answer_en,
    short_answer_ur: row.short_answer_ur ?? null,
    verbatim_text: row.verbatim_text,
    conditions: safeJsonParse<unknown[]>(row.conditions_json, []),
    user_questions_text: row.user_questions_text || '',
    is_essential: Boolean(row.is_essential),
    pdf_ref: safeJsonParse<Record<string, unknown>>(row.pdf_ref_json, {}),
    ocr_confidence: typeof row.ocr_confidence === 'number' ? row.ocr_confidence : null,
    verification_status: row.verification_status,
    content_sha256: row.content_sha256 ?? null,
    updated_at: row.updated_at,
  };
}

/**
 * GET /api/tadabbur/masail/categories
 * Returns all 30 parent categories nested with their exact 5 children + live published counts,
 * cached in SEARCH_KV by corpus_version.
 */
export async function handleMasailCategories(
  request: Request,
  env: TadabburWorkerEnv
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const corpusVersion = await getCorpusVersion(env.TADABBUR_DB);
  const cacheKey = `masail:categories:v${corpusVersion}`;

  if (env.SEARCH_KV) {
    try {
      const cached = (await env.SEARCH_KV.get(cacheKey, 'json')) as Record<string, unknown> | null;
      if (cached && Array.isArray(cached.categories)) {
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
      // Fall through to D1 on transient KV read errors.
    }
  }

  const [catRes, subCountsRes, parentCountsRes] = await Promise.all([
    env.TADABBUR_DB.prepare(
      `SELECT slug, parent_slug, label_en, label_ur, accent_color, display_order, is_essential_topic
       FROM masail_categories
       ORDER BY CASE WHEN parent_slug IS NULL THEN 0 ELSE 1 END, display_order ASC, slug ASC`
    ).all<{
      slug: string;
      parent_slug: string | null;
      label_en: string;
      label_ur: string;
      accent_color: string;
      display_order: number;
      is_essential_topic: number;
    }>(),
    env.TADABBUR_DB.prepare(
      `SELECT subcategory_slug, COUNT(*) AS cnt
       FROM masail_entries
       WHERE verification_status = 'published'
       GROUP BY subcategory_slug`
    ).all<{ subcategory_slug: string; cnt: number }>(),
    env.TADABBUR_DB.prepare(
      `SELECT category_slug, COUNT(*) AS cnt
       FROM masail_entries
       WHERE verification_status = 'published'
       GROUP BY category_slug`
    ).all<{ category_slug: string; cnt: number }>(),
  ]);

  const subCountMap = new Map<string, number>();
  for (const row of subCountsRes.results || []) {
    subCountMap.set(row.subcategory_slug, Number(row.cnt || 0));
  }
  const parentCountMap = new Map<string, number>();
  for (const row of parentCountsRes.results || []) {
    parentCountMap.set(row.category_slug, Number(row.cnt || 0));
  }

  const parents: MasailCategoryNode[] = [];
  const parentMap = new Map<string, MasailCategoryNode>();
  let totalSubcategories = 0;

  for (const row of catRes.results || []) {
    if (row.parent_slug === null) {
      const node: MasailCategoryNode = {
        slug: row.slug,
        parent_slug: null,
        label_en: row.label_en,
        label_ur: row.label_ur,
        accent_color: row.accent_color,
        display_order: row.display_order,
        is_essential_topic: Boolean(row.is_essential_topic),
        published_count: parentCountMap.get(row.slug) ?? 0,
        subcategories: [],
      };
      parents.push(node);
      parentMap.set(row.slug, node);
    }
  }

  for (const row of catRes.results || []) {
    if (row.parent_slug !== null) {
      const parent = parentMap.get(row.parent_slug);
      if (parent) {
        const sub: MasailSubcategoryNode = {
          slug: row.slug,
          parent_slug: row.parent_slug,
          label_en: row.label_en,
          label_ur: row.label_ur,
          accent_color: row.accent_color,
          display_order: row.display_order,
          published_count: subCountMap.get(row.slug) ?? 0,
        };
        parent.subcategories.push(sub);
        totalSubcategories += 1;
      }
    }
  }

  const payload = {
    ok: true,
    corpus_version: corpusVersion,
    total_parents: parents.length,
    total_subcategories: totalSubcategories,
    categories: parents,
  };

  if (env.SEARCH_KV) {
    try {
      await env.SEARCH_KV.put(cacheKey, JSON.stringify(payload), {
        expirationTtl: SEARCH_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal cache write failure.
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
 * POST /api/tadabbur/masail/search
 * - Empty query fast-path (0 AI cost): filtered D1 category rows or is_essential = 1 landing feed.
 * - Non-empty query: KV cache -> parallel Vectorize (@cf/baai/bge-m3) + D1 masail_fts -> RRF (K=60)
 *   -> single IN (...) D1 hydration joined with masail_books.book_priority tie-breaker -> KV cache (24h).
 */
export async function handleMasailSearch(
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
  const categorySlug = sanitizeSlug(rawBody.category_slug);
  const subcategorySlug = sanitizeSlug(rawBody.subcategory_slug);
  const limit = clampInt(rawBody.limit, 20, 1, 50);
  const offset = clampInt(rawBody.offset, 0, 0, 1000);

  if (rawBody.category_slug !== undefined && rawBody.category_slug !== null && rawBody.category_slug !== '' && !categorySlug) {
    return tadabburError(request, env, 400, 'INVALID_CATEGORY_SLUG', 'Invalid category_slug format.');
  }
  if (rawBody.subcategory_slug !== undefined && rawBody.subcategory_slug !== null && rawBody.subcategory_slug !== '' && !subcategorySlug) {
    return tadabburError(request, env, 400, 'INVALID_SUBCATEGORY_SLUG', 'Invalid subcategory_slug format.');
  }

  const corpusVersion = await getCorpusVersion(env.TADABBUR_DB);

  // 1. Empty Query Fast-Path (0 AI / Vectorize cost)
  if (!query) {
    const conditions: string[] = [`e.verification_status = 'published'`];
    const params: unknown[] = [];

    if (categorySlug) {
      conditions.push(`e.category_slug = ?`);
      params.push(categorySlug);
    }
    if (subcategorySlug) {
      conditions.push(`e.subcategory_slug = ?`);
      params.push(subcategorySlug);
    }
    if (!categorySlug && !subcategorySlug) {
      conditions.push(`e.is_essential = 1`);
    }

    params.push(limit, offset);

    const rowsRes = await env.TADABBUR_DB.prepare(
      `SELECT
         e.*,
         b.title_en AS book_title_en,
         b.title_ur AS book_title_ur,
         b.author_en AS book_author_en,
         b.author_ur AS book_author_ur,
         b.book_priority AS book_priority
       FROM masail_entries e
       INNER JOIN masail_books b ON b.slug = e.book_slug
       WHERE ${conditions.join(' AND ')}
       ORDER BY b.book_priority ASC, e.is_essential DESC, e.updated_at DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...params)
      .all<MasailEntryDbRow>();

    const results = (rowsRes.results || []).map(hydrateMasailEntry);
    return tadabburJson(request, env, {
      ok: true,
      corpus_version: corpusVersion,
      cache_hit: false,
      match_confidence: results.length > 0 ? 'EXACT' : 'NO_MATCH',
      disclaimer: MASAIL_DISCLAIMER,
      results,
    });
  }

  // 2. Non-Empty Query: KV Cache Lookup
  const normalizedRequest = {
    query: query.toLowerCase(),
    category_slug: categorySlug ?? null,
    subcategory_slug: subcategorySlug ?? null,
    limit,
    offset,
  };
  const cacheKey = await buildSearchCacheKey('masail', corpusVersion, normalizedRequest);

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
      // Fall through to live hybrid search on KV read error.
    }
  }

  // 3. Parallel Vectorize + D1 FTS5 Retrieval
  const candidateDepth = Math.min(80, Math.max(30, offset + limit + 25));
  const ftsQuery = buildSafeFts5Query(query);

  const vectorSearchPromise = (async (): Promise<{ ids: string[]; topScore: number }> => {
    if (!env.MASAIL_VEC || !env.AI) return { ids: [], topScore: 0 };
    const vector = await embedTextBgeM3(env.AI, query);
    if (!vector) return { ids: [], topScore: 0 };

    const metadataFilter: Record<string, string> = {};
    if (categorySlug) metadataFilter.category_slug = categorySlug;
    if (subcategorySlug) metadataFilter.subcategory_slug = subcategorySlug;

    try {
      const vecRes = await env.MASAIL_VEC.query(vector, {
        topK: candidateDepth,
        filter: Object.keys(metadataFilter).length > 0 ? metadataFilter : undefined,
        returnMetadata: 'indexed',
      });
      const matches = Array.isArray(vecRes?.matches) ? vecRes.matches : [];
      return {
        ids: matches.map((m) => String(m.id || '')).filter(Boolean),
        topScore: matches.length > 0 ? Number(matches[0].score || 0) : 0,
      };
    } catch {
      return { ids: [], topScore: 0 };
    }
  })();

  const ftsSearchPromise = (async (): Promise<string[]> => {
    if (!ftsQuery || !env.TADABBUR_DB) return [];
    const conditions: string[] = [`masail_fts MATCH ?`, `e.verification_status = 'published'`];
    const params: unknown[] = [ftsQuery];

    if (categorySlug) {
      conditions.push(`e.category_slug = ?`);
      params.push(categorySlug);
    }
    if (subcategorySlug) {
      conditions.push(`e.subcategory_slug = ?`);
      params.push(subcategorySlug);
    }
    params.push(candidateDepth);

    try {
      const ftsRes = await env.TADABBUR_DB.prepare(
        `SELECT e.id, bm25(masail_fts) AS rank_score
         FROM masail_fts
         INNER JOIN masail_entries e ON e.rowid = masail_fts.rowid
         WHERE ${conditions.join(' AND ')}
         ORDER BY bm25(masail_fts) ASC
         LIMIT ?`
      )
        .bind(...params)
        .all<{ id: string }>();
      return (ftsRes.results || []).map((r) => String(r.id || '')).filter(Boolean);
    } catch {
      return [];
    }
  })();

  const [vectorRes, ftsIds] = await Promise.all([vectorSearchPromise, ftsSearchPromise]);

  // 4. Reciprocal Rank Fusion (K = 60)
  const fused = reciprocalRankFusion(
    [
      { ids: vectorRes.ids, weight: 1 },
      { ids: ftsIds, weight: 1 },
    ],
    RRF_K
  );

  // Hydrate all top fused candidates (capped at 90 for safe SQLite bind count) in ONE IN (...) query
  const hydrateIds = fused.slice(0, 90).map((item) => item.id);
  const rrfScoreMap = new Map<string, number>(fused.map((item) => [item.id, item.score]));

  let results: MasailEntryDto[] = [];
  if (hydrateIds.length > 0) {
    const placeholders = hydrateIds.map(() => '?').join(', ');
    const filterClauses: string[] = [
      `e.id IN (${placeholders})`,
      `e.verification_status = 'published'`,
    ];
    const bindParams: unknown[] = [...hydrateIds];

    if (categorySlug) {
      filterClauses.push(`e.category_slug = ?`);
      bindParams.push(categorySlug);
    }
    if (subcategorySlug) {
      filterClauses.push(`e.subcategory_slug = ?`);
      bindParams.push(subcategorySlug);
    }

    const hydratedRes = await env.TADABBUR_DB.prepare(
      `SELECT
         e.*,
         b.title_en AS book_title_en,
         b.title_ur AS book_title_ur,
         b.author_en AS book_author_en,
         b.author_ur AS book_author_ur,
         b.book_priority AS book_priority
       FROM masail_entries e
       INNER JOIN masail_books b ON b.slug = e.book_slug
       WHERE ${filterClauses.join(' AND ')}`
    )
      .bind(...bindParams)
      .all<MasailEntryDbRow>();

    const hydrated = (hydratedRes.results || []).map(hydrateMasailEntry);

    // Sort by RRF score DESC, using masail_books.book_priority ASC as tie-breaker
    hydrated.sort((a, b) => {
      const scoreA = rrfScoreMap.get(a.id) ?? 0;
      const scoreB = rrfScoreMap.get(b.id) ?? 0;
      if (Math.abs(scoreB - scoreA) > 1e-9) {
        return scoreB - scoreA;
      }
      const prioA = a.book_priority ?? 100;
      const prioB = b.book_priority ?? 100;
      if (prioA !== prioB) return prioA - prioB;
      return a.id.localeCompare(b.id);
    });

    results = hydrated.slice(offset, offset + limit);
  }

  const matchConfidence = classifyMatchConfidence({
    resultCount: results.length,
    topVectorScore: vectorRes.topScore,
    hasFtsMatch: ftsIds.length > 0,
  });

  const payload = {
    ok: true,
    corpus_version: corpusVersion,
    match_confidence: matchConfidence,
    disclaimer: MASAIL_DISCLAIMER,
    results,
  };

  if (env.SEARCH_KV) {
    try {
      await env.SEARCH_KV.put(cacheKey, JSON.stringify(payload), {
        expirationTtl: SEARCH_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal cache write failure.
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

/**
 * GET /api/tadabbur/masail/entry/:id
 * Single verified Masla + book metadata (powers Saved Masail & Continue Masail deep links).
 */
export async function handleMasailEntryById(
  request: Request,
  env: TadabburWorkerEnv,
  rawId: string
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const id = sanitizeEntryId(rawId);
  if (!id) {
    return tadabburError(request, env, 400, 'INVALID_ENTRY_ID', 'Invalid Masail entry ID.');
  }

  const row = await env.TADABBUR_DB.prepare(
    `SELECT
       e.*,
       b.title_en AS book_title_en,
       b.title_ur AS book_title_ur,
       b.author_en AS book_author_en,
       b.author_ur AS book_author_ur,
       b.book_priority AS book_priority
     FROM masail_entries e
     INNER JOIN masail_books b ON b.slug = e.book_slug
     WHERE e.id = ? AND e.verification_status = 'published'
     LIMIT 1`
  )
    .bind(id)
    .first<MasailEntryDbRow>();

  if (!row) {
    return tadabburError(request, env, 404, 'ENTRY_NOT_FOUND', 'Masail entry not found.');
  }

  return tadabburJson(
    request,
    env,
    {
      ok: true,
      disclaimer: MASAIL_DISCLAIMER,
      entry: hydrateMasailEntry(row),
    },
    { cacheControl: 'public, max-age=300' }
  );
}

/**
 * GET /api/tadabbur/masail/books
 * Lists all verified books in masail_books with resolved R2 manifest URLs.
 */
export async function handleMasailBooks(
  request: Request,
  env: TadabburWorkerEnv
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const r2Base = String(env.R2_PUBLIC_BASE_URL || DEFAULT_R2_PUBLIC_BASE)
    .trim()
    .replace(/\/+$/, '');

  const rowsRes = await env.TADABBUR_DB.prepare(
    `SELECT
       slug, title_en, title_ur, author_en, author_ur, language, madhab,
       book_priority, archive_identifier, total_volumes, volumes_manifest_json,
       is_verified, created_at
     FROM masail_books
     WHERE is_verified = 1
     ORDER BY book_priority ASC, title_en ASC`
  ).all<{
    slug: string;
    title_en: string;
    title_ur: string | null;
    author_en: string | null;
    author_ur: string | null;
    language: 'en' | 'ur';
    madhab: 'hanafi';
    book_priority: number;
    archive_identifier: string | null;
    total_volumes: number;
    volumes_manifest_json: string;
    is_verified: number;
    created_at: number;
  }>();

  const books = (rowsRes.results || []).map((row) => {
    const volumes = safeJsonParse<Array<Record<string, unknown>>>(row.volumes_manifest_json, []).map(
      (vol) => {
        const r2Key = typeof vol.r2_key === 'string' ? vol.r2_key.replace(/^\/+/, '') : '';
        return {
          ...vol,
          r2_url:
            typeof vol.r2_url === 'string' && vol.r2_url
              ? vol.r2_url
              : r2Key
              ? `${r2Base}/${r2Key}`
              : undefined,
        };
      }
    );

    return {
      slug: row.slug,
      title_en: row.title_en,
      title_ur: row.title_ur,
      author_en: row.author_en,
      author_ur: row.author_ur,
      language: row.language,
      madhab: row.madhab,
      book_priority: row.book_priority,
      archive_identifier: row.archive_identifier,
      total_volumes: row.total_volumes,
      is_verified: Boolean(row.is_verified),
      created_at: row.created_at,
      r2_manifest_url: `${r2Base}/tadabbur/masail/books/${encodeURIComponent(row.slug)}/manifest.json`,
      volumes_manifest: volumes,
    };
  });

  return tadabburJson(
    request,
    env,
    {
      ok: true,
      r2_public_base_url: r2Base,
      books,
    },
    { cacheControl: 'public, max-age=300' }
  );
}
