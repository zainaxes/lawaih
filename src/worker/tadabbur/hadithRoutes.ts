import { readValidatedJsonObject, tadabburError, tadabburJson } from './cors';
import {
  buildSafeFts5Query,
  buildSearchCacheKey,
  clampInt,
  classifyMatchConfidence,
  detectHadithCitation,
  embedTextBgeM3,
  getCorpusVersion,
  reciprocalRankFusion,
  RRF_K,
  sanitizeEntryId,
  sanitizeSlug,
  SEARCH_CACHE_TTL_SECONDS,
} from './searchUtils';
import type { HadithEntryDto, TadabburWorkerEnv } from './types';

interface HadithEntryDbRow {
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
  is_featured: number;
  arabic_sha256: string | null;
  verification_status: 'draft' | 'verified' | 'published';
  updated_at: number;
}

function hydrateHadithEntry(row: HadithEntryDbRow): HadithEntryDto {
  return {
    id: row.id,
    book_slug: row.book_slug,
    book_title_en: row.book_title_en ?? null,
    book_title_ur: row.book_title_ur ?? null,
    book_title_ar: row.book_title_ar ?? null,
    chapter_id: row.chapter_id ?? null,
    chapter_number: typeof row.chapter_number === 'number' ? row.chapter_number : null,
    chapter_title_en: row.chapter_title_en ?? null,
    chapter_title_ur: row.chapter_title_ur ?? null,
    chapter_title_ar: row.chapter_title_ar ?? null,
    hadith_number: row.hadith_number,
    hadith_number_int: row.hadith_number_int,
    narrator_en: row.narrator_en ?? null,
    narrator_ur: row.narrator_ur ?? null,
    text_arabic: row.text_arabic,
    text_urdu: row.text_urdu ?? null,
    text_english: row.text_english ?? null,
    classical_grade: row.classical_grade ?? null,
    classical_grader: row.classical_grader ?? null,
    portion_tag: row.portion_tag ?? null,
    topic_slug: row.topic_slug ?? null,
    is_featured: Boolean(row.is_featured),
    arabic_sha256: row.arabic_sha256 ?? null,
    verification_status: row.verification_status,
    updated_at: row.updated_at,
  };
}

/**
 * GET /api/tadabbur/hadith/meta
 * Returns all 6 Sihah Sitta books, portion1_topics (4), portion2_topics (8),
 * and up to 6 featured_foundations narrations (is_featured = 1 AND portion_tag = 'aqeedah_foundations').
 */
export async function handleHadithMeta(
  request: Request,
  env: TadabburWorkerEnv
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const corpusVersion = await getCorpusVersion(env.TADABBUR_DB);
  const cacheKey = `hadith:meta:v${corpusVersion}`;

  if (env.SEARCH_KV) {
    try {
      const cached = (await env.SEARCH_KV.get(cacheKey, 'json')) as Record<string, unknown> | null;
      if (cached && Array.isArray(cached.books)) {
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

  const [booksRes, topicsRes, featuredRes] = await Promise.all([
    env.TADABBUR_DB.prepare(
      `SELECT
         slug, title_en, title_ur, title_ar, compiler_en, compiler_ur,
         collection_tier, total_hadiths, cover_accent_color, display_order, is_published
       FROM hadith_books
       ORDER BY display_order ASC, slug ASC`
    ).all<{
      slug: string;
      title_en: string;
      title_ur: string;
      title_ar: string;
      compiler_en: string;
      compiler_ur: string;
      collection_tier: 1 | 2;
      total_hadiths: number;
      cover_accent_color: string;
      display_order: number;
      is_published: number;
    }>(),
    env.TADABBUR_DB.prepare(
      `SELECT slug, portion, label_en, label_ur, subtitle_en, accent_color, display_order
       FROM hadith_topics
       ORDER BY display_order ASC, slug ASC`
    ).all<{
      slug: string;
      portion: 'aqeedah_foundations' | 'everyday_sunnah';
      label_en: string;
      label_ur: string;
      subtitle_en: string;
      accent_color: string;
      display_order: number;
    }>(),
    env.TADABBUR_DB.prepare(
      `SELECT
         e.*,
         b.title_en AS book_title_en,
         b.title_ur AS book_title_ur,
         b.title_ar AS book_title_ar,
         c.chapter_number AS chapter_number,
         c.title_en AS chapter_title_en,
         c.title_ur AS chapter_title_ur,
         c.title_ar AS chapter_title_ar
       FROM hadith_entries e
       INNER JOIN hadith_books b ON b.slug = e.book_slug
       LEFT JOIN hadith_chapters c ON c.id = e.chapter_id
       WHERE e.verification_status = 'published'
         AND e.is_featured = 1
         AND e.portion_tag = 'aqeedah_foundations'
       ORDER BY e.updated_at DESC, e.hadith_number_int ASC
       LIMIT 6`
    ).all<HadithEntryDbRow>(),
  ]);

  const books = (booksRes.results || []).map((b) => ({
    ...b,
    is_published: Boolean(b.is_published),
  }));

  const topics = topicsRes.results || [];
  const portion1Topics = topics.filter((t) => t.portion === 'aqeedah_foundations');
  const portion2Topics = topics.filter((t) => t.portion === 'everyday_sunnah');
  const featuredFoundations = (featuredRes.results || []).map(hydrateHadithEntry);

  const payload = {
    ok: true,
    corpus_version: corpusVersion,
    books,
    portion1_topics: portion1Topics,
    portion2_topics: portion2Topics,
    featured_foundations: featuredFoundations,
  };

  if (env.SEARCH_KV) {
    try {
      await env.SEARCH_KV.put(cacheKey, JSON.stringify(payload), {
        expirationTtl: SEARCH_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal KV write error.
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
 * POST /api/tadabbur/hadith/search
 * - Exact Citation Fast-Path ("bukhari 1", "muslim 2564", "tirmidhi 12") -> pinned at Rank #1.
 * - Hybrid Search: Parallel HADITH_VEC (@cf/baai/bge-m3) + D1 hadith_fts -> RRF (K = 60), KV-cached.
 */
export async function handleHadithSearch(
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
  const bookSlug = sanitizeSlug(rawBody.book_slug);
  const topicSlug = sanitizeSlug(rawBody.topic_slug);
  const rawPortion = typeof rawBody.portion_tag === 'string' ? rawBody.portion_tag.trim() : '';
  const portionTag =
    rawPortion === 'aqeedah_foundations' || rawPortion === 'everyday_sunnah'
      ? rawPortion
      : undefined;

  if (rawPortion && !portionTag) {
    return tadabburError(
      request,
      env,
      400,
      'INVALID_PORTION_TAG',
      "portion_tag must be 'aqeedah_foundations' or 'everyday_sunnah'."
    );
  }
  if (rawBody.book_slug !== undefined && rawBody.book_slug !== null && rawBody.book_slug !== '' && !bookSlug) {
    return tadabburError(request, env, 400, 'INVALID_BOOK_SLUG', 'Invalid book_slug format.');
  }
  if (rawBody.topic_slug !== undefined && rawBody.topic_slug !== null && rawBody.topic_slug !== '' && !topicSlug) {
    return tadabburError(request, env, 400, 'INVALID_TOPIC_SLUG', 'Invalid topic_slug format.');
  }

  const limit = clampInt(rawBody.limit, 20, 1, 50);
  const offset = clampInt(rawBody.offset, 0, 0, 1000);
  const corpusVersion = await getCorpusVersion(env.TADABBUR_DB);

  // 1. Empty Query Fast-Path (0 AI cost)
  if (!query) {
    const conditions: string[] = [`e.verification_status = 'published'`];
    const params: unknown[] = [];

    if (bookSlug) {
      conditions.push(`e.book_slug = ?`);
      params.push(bookSlug);
    }
    if (portionTag) {
      conditions.push(`e.portion_tag = ?`);
      params.push(portionTag);
    }
    if (topicSlug) {
      conditions.push(`e.topic_slug = ?`);
      params.push(topicSlug);
    }

    params.push(limit, offset);

    const rowsRes = await env.TADABBUR_DB.prepare(
      `SELECT
         e.*,
         b.title_en AS book_title_en,
         b.title_ur AS book_title_ur,
         b.title_ar AS book_title_ar,
         c.chapter_number AS chapter_number,
         c.title_en AS chapter_title_en,
         c.title_ur AS chapter_title_ur,
         c.title_ar AS chapter_title_ar
       FROM hadith_entries e
       INNER JOIN hadith_books b ON b.slug = e.book_slug
       LEFT JOIN hadith_chapters c ON c.id = e.chapter_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.is_featured DESC, e.hadith_number_int ASC
       LIMIT ? OFFSET ?`
    )
      .bind(...params)
      .all<HadithEntryDbRow>();

    const results = (rowsRes.results || []).map(hydrateHadithEntry);
    return tadabburJson(request, env, {
      ok: true,
      corpus_version: corpusVersion,
      cache_hit: false,
      exact_citation_matched: false,
      match_confidence: results.length > 0 ? 'EXACT' : 'NO_MATCH',
      results,
    });
  }

  // 2. KV Cache Lookup
  const normalizedRequest = {
    query: query.toLowerCase(),
    book_slug: bookSlug ?? null,
    portion_tag: portionTag ?? null,
    topic_slug: topicSlug ?? null,
    limit,
    offset,
  };
  const cacheKey = await buildSearchCacheKey('hadith', corpusVersion, normalizedRequest);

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

  // 3. Exact Citation Fast-Path + Parallel Vectorize & D1 FTS5
  const detectedCitation = detectHadithCitation(query);
  const candidateDepth = Math.min(80, Math.max(30, offset + limit + 25));
  const ftsQuery = buildSafeFts5Query(query);

  const exactCitationPromise = (async (): Promise<string[]> => {
    if (!detectedCitation || !env.TADABBUR_DB) return [];
    // Respect explicit book_slug filter if caller constrained to another book.
    if (bookSlug && bookSlug !== detectedCitation.book_slug) return [];

    const conditions: string[] = [
      `verification_status = 'published'`,
      `book_slug = ?`,
      `hadith_number_int = ?`,
    ];
    const params: unknown[] = [detectedCitation.book_slug, detectedCitation.hadith_number_int];

    if (portionTag) {
      conditions.push(`portion_tag = ?`);
      params.push(portionTag);
    }
    if (topicSlug) {
      conditions.push(`topic_slug = ?`);
      params.push(topicSlug);
    }

    const res = await env.TADABBUR_DB.prepare(
      `SELECT id
       FROM hadith_entries
       WHERE ${conditions.join(' AND ')}
       ORDER BY hadith_number ASC
       LIMIT 5`
    )
      .bind(...params)
      .all<{ id: string }>();

    return (res.results || []).map((r) => String(r.id || '')).filter(Boolean);
  })();

  const vectorSearchPromise = (async (): Promise<{ ids: string[]; topScore: number }> => {
    if (!env.HADITH_VEC || !env.AI) return { ids: [], topScore: 0 };
    const vector = await embedTextBgeM3(env.AI, query);
    if (!vector) return { ids: [], topScore: 0 };

    const metadataFilter: Record<string, string> = {};
    if (bookSlug) metadataFilter.book_slug = bookSlug;
    if (portionTag) metadataFilter.portion_tag = portionTag;
    if (topicSlug) metadataFilter.topic_slug = topicSlug;

    try {
      const vecRes = await env.HADITH_VEC.query(vector, {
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
    const conditions: string[] = [`hadith_fts MATCH ?`, `e.verification_status = 'published'`];
    const params: unknown[] = [ftsQuery];

    if (bookSlug) {
      conditions.push(`e.book_slug = ?`);
      params.push(bookSlug);
    }
    if (portionTag) {
      conditions.push(`e.portion_tag = ?`);
      params.push(portionTag);
    }
    if (topicSlug) {
      conditions.push(`e.topic_slug = ?`);
      params.push(topicSlug);
    }
    params.push(candidateDepth);

    try {
      const ftsRes = await env.TADABBUR_DB.prepare(
        `SELECT e.id, bm25(hadith_fts) AS rank_score
         FROM hadith_fts
         INNER JOIN hadith_entries e ON e.rowid = hadith_fts.rowid
         WHERE ${conditions.join(' AND ')}
         ORDER BY bm25(hadith_fts) ASC
         LIMIT ?`
      )
        .bind(...params)
        .all<{ id: string }>();
      return (ftsRes.results || []).map((r) => String(r.id || '')).filter(Boolean);
    } catch {
      return [];
    }
  })();

  const [exactIds, vectorRes, ftsIds] = await Promise.all([
    exactCitationPromise,
    vectorSearchPromise,
    ftsSearchPromise,
  ]);

  const fused = reciprocalRankFusion(
    [
      { ids: vectorRes.ids, weight: 1 },
      { ids: ftsIds, weight: 1 },
    ],
    RRF_K
  );

  // Pin exact citation matches at Rank #1 before hybrid RRF results (deduplicated)
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const id of exactIds) {
    if (!seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }
  for (const item of fused) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      orderedIds.push(item.id);
    }
  }

  const hydrateIds = orderedIds.slice(0, 90);
  const rankPosition = new Map<string, number>(hydrateIds.map((id, idx) => [id, idx]));

  let results: HadithEntryDto[] = [];
  if (hydrateIds.length > 0) {
    const placeholders = hydrateIds.map(() => '?').join(', ');
    const filterClauses: string[] = [
      `e.id IN (${placeholders})`,
      `e.verification_status = 'published'`,
    ];
    const bindParams: unknown[] = [...hydrateIds];

    if (bookSlug) {
      filterClauses.push(`e.book_slug = ?`);
      bindParams.push(bookSlug);
    }
    if (portionTag) {
      filterClauses.push(`e.portion_tag = ?`);
      bindParams.push(portionTag);
    }
    if (topicSlug) {
      filterClauses.push(`e.topic_slug = ?`);
      bindParams.push(topicSlug);
    }

    const hydratedRes = await env.TADABBUR_DB.prepare(
      `SELECT
         e.*,
         b.title_en AS book_title_en,
         b.title_ur AS book_title_ur,
         b.title_ar AS book_title_ar,
         c.chapter_number AS chapter_number,
         c.title_en AS chapter_title_en,
         c.title_ur AS chapter_title_ur,
         c.title_ar AS chapter_title_ar
       FROM hadith_entries e
       INNER JOIN hadith_books b ON b.slug = e.book_slug
       LEFT JOIN hadith_chapters c ON c.id = e.chapter_id
       WHERE ${filterClauses.join(' AND ')}`
    )
      .bind(...bindParams)
      .all<HadithEntryDbRow>();

    const hydrated = (hydratedRes.results || []).map(hydrateHadithEntry);
    hydrated.sort((a, b) => (rankPosition.get(a.id) ?? 9999) - (rankPosition.get(b.id) ?? 9999));
    results = hydrated.slice(offset, offset + limit);
  }

  const matchConfidence = classifyMatchConfidence({
    resultCount: results.length,
    topVectorScore: vectorRes.topScore,
    hasFtsMatch: ftsIds.length > 0,
    hasExactCitation: exactIds.length > 0,
  });

  const payload = {
    ok: true,
    corpus_version: corpusVersion,
    exact_citation_matched: exactIds.length > 0,
    match_confidence: matchConfidence,
    results,
  };

  if (env.SEARCH_KV) {
    try {
      await env.SEARCH_KV.put(cacheKey, JSON.stringify(payload), {
        expirationTtl: SEARCH_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal KV write failure.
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
 * GET /api/tadabbur/hadith/book/:bookSlug/chapters
 * Ordered chapter list with Hadith counts.
 */
export async function handleHadithBookChapters(
  request: Request,
  env: TadabburWorkerEnv,
  rawBookSlug: string
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const bookSlug = sanitizeSlug(rawBookSlug);
  if (!bookSlug) {
    return tadabburError(request, env, 400, 'INVALID_BOOK_SLUG', 'Invalid book slug.');
  }

  const [bookRow, chaptersRes] = await Promise.all([
    env.TADABBUR_DB.prepare(
      `SELECT
         slug, title_en, title_ur, title_ar, compiler_en, compiler_ur,
         collection_tier, total_hadiths, cover_accent_color, display_order, is_published
       FROM hadith_books
       WHERE slug = ?
       LIMIT 1`
    )
      .bind(bookSlug)
      .first<Record<string, unknown>>(),
    env.TADABBUR_DB.prepare(
      `SELECT
         c.id,
         c.book_slug,
         c.chapter_number,
         c.title_en,
         c.title_ur,
         c.title_ar,
         c.hadith_count,
         (
           SELECT COUNT(*)
           FROM hadith_entries e
           WHERE e.chapter_id = c.id AND e.verification_status = 'published'
         ) AS published_count
       FROM hadith_chapters c
       WHERE c.book_slug = ?
       ORDER BY c.chapter_number ASC`
    )
      .bind(bookSlug)
      .all<Record<string, unknown>>(),
  ]);

  if (!bookRow) {
    return tadabburError(request, env, 404, 'BOOK_NOT_FOUND', 'Hadith book not found.');
  }

  return tadabburJson(
    request,
    env,
    {
      ok: true,
      book: {
        ...bookRow,
        is_published: Boolean(bookRow.is_published),
      },
      chapters: chaptersRes.results || [],
    },
    { cacheControl: 'public, max-age=300' }
  );
}

/**
 * GET /api/tadabbur/hadith/book/:bookSlug/chapter/:chapterId?page=1&limit=25
 * Paginated verified Hadiths ordered by hadith_number_int ASC.
 */
export async function handleHadithChapterEntries(
  request: Request,
  env: TadabburWorkerEnv,
  rawBookSlug: string,
  rawChapterId: string,
  url: URL
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const bookSlug = sanitizeSlug(rawBookSlug);
  const chapterId = sanitizeEntryId(rawChapterId);
  if (!bookSlug || !chapterId) {
    return tadabburError(request, env, 400, 'INVALID_PARAMS', 'Invalid bookSlug or chapterId.');
  }

  const page = clampInt(url.searchParams.get('page'), 1, 1, 1000);
  const limit = clampInt(url.searchParams.get('limit'), 25, 1, 100);
  const offset = (page - 1) * limit;

  const [chapterRow, countRow, entriesRes] = await Promise.all([
    env.TADABBUR_DB.prepare(
      `SELECT id, book_slug, chapter_number, title_en, title_ur, title_ar, hadith_count
       FROM hadith_chapters
       WHERE id = ? AND book_slug = ?
       LIMIT 1`
    )
      .bind(chapterId, bookSlug)
      .first<Record<string, unknown>>(),
    env.TADABBUR_DB.prepare(
      `SELECT COUNT(*) AS total
       FROM hadith_entries
       WHERE verification_status = 'published' AND book_slug = ? AND chapter_id = ?`
    )
      .bind(bookSlug, chapterId)
      .first<{ total?: number }>(),
    env.TADABBUR_DB.prepare(
      `SELECT
         e.*,
         b.title_en AS book_title_en,
         b.title_ur AS book_title_ur,
         b.title_ar AS book_title_ar,
         c.chapter_number AS chapter_number,
         c.title_en AS chapter_title_en,
         c.title_ur AS chapter_title_ur,
         c.title_ar AS chapter_title_ar
       FROM hadith_entries e
       INNER JOIN hadith_books b ON b.slug = e.book_slug
       LEFT JOIN hadith_chapters c ON c.id = e.chapter_id
       WHERE e.verification_status = 'published'
         AND e.book_slug = ?
         AND e.chapter_id = ?
       ORDER BY e.hadith_number_int ASC, e.hadith_number ASC
       LIMIT ? OFFSET ?`
    )
      .bind(bookSlug, chapterId, limit, offset)
      .all<HadithEntryDbRow>(),
  ]);

  if (!chapterRow) {
    return tadabburError(request, env, 404, 'CHAPTER_NOT_FOUND', 'Hadith chapter not found.');
  }

  const total = Number(countRow?.total || 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return tadabburJson(
    request,
    env,
    {
      ok: true,
      book_slug: bookSlug,
      chapter: chapterRow,
      page,
      limit,
      total,
      total_pages: totalPages,
      results: (entriesRes.results || []).map(hydrateHadithEntry),
    },
    { cacheControl: 'public, max-age=300' }
  );
}

/**
 * GET /api/tadabbur/hadith/entry/:id
 * Single Hadith fetch for deep links, Saved Hadith, and Continue Hadith.
 */
export async function handleHadithEntryById(
  request: Request,
  env: TadabburWorkerEnv,
  rawId: string
): Promise<Response> {
  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const id = sanitizeEntryId(rawId);
  if (!id) {
    return tadabburError(request, env, 400, 'INVALID_ENTRY_ID', 'Invalid Hadith entry ID.');
  }

  const row = await env.TADABBUR_DB.prepare(
    `SELECT
       e.*,
       b.title_en AS book_title_en,
       b.title_ur AS book_title_ur,
       b.title_ar AS book_title_ar,
       c.chapter_number AS chapter_number,
       c.title_en AS chapter_title_en,
       c.title_ur AS chapter_title_ur,
       c.title_ar AS chapter_title_ar
     FROM hadith_entries e
     INNER JOIN hadith_books b ON b.slug = e.book_slug
     LEFT JOIN hadith_chapters c ON c.id = e.chapter_id
     WHERE e.id = ? AND e.verification_status = 'published'
     LIMIT 1`
  )
    .bind(id)
    .first<HadithEntryDbRow>();

  if (!row) {
    return tadabburError(request, env, 404, 'ENTRY_NOT_FOUND', 'Hadith entry not found.');
  }

  const [prevRow, nextRow] = await Promise.all([
    env.TADABBUR_DB.prepare(
      `SELECT e.id, e.book_slug, e.hadith_number, e.chapter_id, c.chapter_number AS chapter_number
       FROM hadith_entries e
       LEFT JOIN hadith_chapters c ON c.id = e.chapter_id
       WHERE e.verification_status = 'published'
         AND e.book_slug = ?
         AND (
           e.hadith_number_int < ?
           OR (e.hadith_number_int = ? AND e.hadith_number < ?)
         )
       ORDER BY e.hadith_number_int DESC, e.hadith_number DESC
       LIMIT 1`
    )
      .bind(row.book_slug, row.hadith_number_int, row.hadith_number_int, row.hadith_number)
      .first<Record<string, unknown>>(),
    env.TADABBUR_DB.prepare(
      `SELECT e.id, e.book_slug, e.hadith_number, e.chapter_id, c.chapter_number AS chapter_number
       FROM hadith_entries e
       LEFT JOIN hadith_chapters c ON c.id = e.chapter_id
       WHERE e.verification_status = 'published'
         AND e.book_slug = ?
         AND (
           e.hadith_number_int > ?
           OR (e.hadith_number_int = ? AND e.hadith_number > ?)
         )
       ORDER BY e.hadith_number_int ASC, e.hadith_number ASC
       LIMIT 1`
    )
      .bind(row.book_slug, row.hadith_number_int, row.hadith_number_int, row.hadith_number)
      .first<Record<string, unknown>>(),
  ]);

  const toNeighbor = (r: Record<string, unknown> | null) =>
    r
      ? {
          id: String(r.id),
          book_slug: String(r.book_slug),
          hadith_number: String(r.hadith_number),
          chapter_id: r.chapter_id ? String(r.chapter_id) : null,
          chapter_number: typeof r.chapter_number === 'number' ? r.chapter_number : null,
        }
      : null;

  return tadabburJson(
    request,
    env,
    {
      ok: true,
      entry: hydrateHadithEntry(row),
      neighbors: {
        prev: toNeighbor(prevRow),
        next: toNeighbor(nextRow),
      },
    },
    { cacheControl: 'public, max-age=300' }
  );
}
