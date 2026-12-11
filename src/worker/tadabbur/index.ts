import { handleAdminCorpusBump } from './adminRoutes';
import { handleTadabburPreflight, tadabburError } from './cors';
import {
  handleHadithCanonicalById,
  handleHadithEditions,
  handleHadithPackDownload,
  handleHadithRegistry,
  handleHadithTranslationsSearch,
} from './hadithPackRoutes';
import {
  handleHadithBookChapters,
  handleHadithChapterEntries,
  handleHadithEntryById,
  handleHadithMeta,
  handleHadithSearch,
} from './hadithRoutes';
import {
  handleMasailBooks,
  handleMasailCategories,
  handleMasailEntryById,
  handleMasailSearch,
} from './masailRoutes';
import type { TadabburWorkerEnv } from './types';

function safeDecodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/**
 * Top-level Cloudflare Worker API router for `/api/tadabbur/*`.
 * Returns a Response for all `/api/tadabbur` & `/api/tadabbur/*` paths,
 * or `null` for unrelated paths so it can be cleanly mounted in the main Worker.
 */
export async function handleTadabburWorkerRequest(
  request: Request,
  env: TadabburWorkerEnv
): Promise<Response | null> {
  const url = new URL(request.url);
  const rawPathname = url.pathname;
  if (rawPathname !== '/api/tadabbur' && !rawPathname.startsWith('/api/tadabbur/')) {
    return null;
  }

  // Handle strict CORS preflight
  if (request.method === 'OPTIONS') {
    return handleTadabburPreflight(request, env);
  }

  const pathname = rawPathname.length > 1 ? rawPathname.replace(/\/+$/, '') : rawPathname;
  const method = request.method.toUpperCase();

  try {
    // -------------------------------------------------------------------------
    // A. Masail Endpoints
    // -------------------------------------------------------------------------
    if (pathname === '/api/tadabbur/masail/categories') {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      return await handleMasailCategories(request, env);
    }

    if (pathname === '/api/tadabbur/masail/search') {
      if (method !== 'POST') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use POST for this endpoint.');
      }
      return await handleMasailSearch(request, env);
    }

    if (pathname === '/api/tadabbur/masail/books') {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      return await handleMasailBooks(request, env);
    }

    const masailEntryMatch = pathname.match(/^\/api\/tadabbur\/masail\/entry\/([^/]+)$/);
    if (masailEntryMatch) {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      const id = safeDecodeSegment(masailEntryMatch[1]);
      if (!id) {
        return tadabburError(request, env, 400, 'INVALID_ENCODING', 'Invalid URL encoding in entry ID.');
      }
      return await handleMasailEntryById(request, env, id);
    }

    // -------------------------------------------------------------------------
    // B. Hadith Endpoints
    // -------------------------------------------------------------------------
    if (pathname === '/api/tadabbur/hadith/meta') {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      return await handleHadithMeta(request, env);
    }

    if (pathname === '/api/tadabbur/hadith/registry') {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      return await handleHadithRegistry(request, env);
    }

    if (pathname === '/api/tadabbur/hadith/editions') {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      return await handleHadithEditions(request, env, url);
    }

    if (pathname === '/api/tadabbur/hadith/search') {
      if (method !== 'POST') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use POST for this endpoint.');
      }
      return await handleHadithSearch(request, env);
    }

    if (pathname === '/api/tadabbur/hadith/translations/search') {
      if (method !== 'POST') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use POST for this endpoint.');
      }
      return await handleHadithTranslationsSearch(request, env);
    }

    const hadithPackMatch = pathname.match(/^\/api\/tadabbur\/hadith\/pack\/([^/]+)\/([^/]+)$/);
    if (hadithPackMatch) {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      const lang = safeDecodeSegment(hadithPackMatch[1]);
      const bookSlug = safeDecodeSegment(hadithPackMatch[2]);
      if (!lang || !bookSlug) {
        return tadabburError(request, env, 400, 'INVALID_ENCODING', 'Invalid URL encoding in pack params.');
      }
      return await handleHadithPackDownload(request, env, lang, bookSlug);
    }

    const hadithCanonicalMatch = pathname.match(/^\/api\/tadabbur\/hadith\/canonical\/([^/]+)$/);
    if (hadithCanonicalMatch) {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      const canonicalId = safeDecodeSegment(hadithCanonicalMatch[1]);
      if (!canonicalId) {
        return tadabburError(request, env, 400, 'INVALID_ENCODING', 'Invalid URL encoding in canonicalId.');
      }
      return await handleHadithCanonicalById(request, env, canonicalId, url);
    }

    const hadithChaptersMatch = pathname.match(/^\/api\/tadabbur\/hadith\/book\/([^/]+)\/chapters$/);
    if (hadithChaptersMatch) {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      const bookSlug = safeDecodeSegment(hadithChaptersMatch[1]);
      if (!bookSlug) {
        return tadabburError(request, env, 400, 'INVALID_ENCODING', 'Invalid URL encoding in bookSlug.');
      }
      return await handleHadithBookChapters(request, env, bookSlug);
    }

    const hadithChapterEntriesMatch = pathname.match(
      /^\/api\/tadabbur\/hadith\/book\/([^/]+)\/chapter\/([^/]+)$/
    );
    if (hadithChapterEntriesMatch) {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      const bookSlug = safeDecodeSegment(hadithChapterEntriesMatch[1]);
      const chapterId = safeDecodeSegment(hadithChapterEntriesMatch[2]);
      if (!bookSlug || !chapterId) {
        return tadabburError(request, env, 400, 'INVALID_ENCODING', 'Invalid URL encoding in route params.');
      }
      return await handleHadithChapterEntries(request, env, bookSlug, chapterId, url);
    }

    const hadithEntryMatch = pathname.match(/^\/api\/tadabbur\/hadith\/entry\/([^/]+)$/);
    if (hadithEntryMatch) {
      if (method !== 'GET') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.');
      }
      const id = safeDecodeSegment(hadithEntryMatch[1]);
      if (!id) {
        return tadabburError(request, env, 400, 'INVALID_ENCODING', 'Invalid URL encoding in entry ID.');
      }
      return await handleHadithEntryById(request, env, id);
    }

    // -------------------------------------------------------------------------
    // C. Admin / Pipeline Endpoint
    // -------------------------------------------------------------------------
    if (pathname === '/api/tadabbur/admin/corpus-bump') {
      if (method !== 'POST') {
        return tadabburError(request, env, 405, 'METHOD_NOT_ALLOWED', 'Use POST for this endpoint.');
      }
      return await handleAdminCorpusBump(request, env);
    }

    return tadabburError(request, env, 404, 'NOT_FOUND', 'Unknown Tadabbur API endpoint.');
  } catch {
    return tadabburError(request, env, 500, 'INTERNAL_ERROR', 'Unexpected internal error.');
  }
}

export * from './types';
export * from './cors';
export * from './searchUtils';
export { MASAIL_DISCLAIMER } from './masailRoutes';
