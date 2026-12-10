/**
 * Lawaih Unified Audio Identifier — Worker Dual Matching Orchestrator
 *
 * Path A (`mode === 'quran_cloud_boost'` OR Arabic-script transcript):
 *  - Runs normalized 3-gram inverted index + Levenshtein matcher over Lawaih's
 *    verified 6,236-Ayah corpus (`quran-kanzuliman-all.json`), enforcing strict
 *    Mutashabihat lock gating (`>= 0.78`, margin `>= 0.30`).
 *
 * Path B (`mode === 'ecosystem'`):
 *  - Queries Lawaih's verified catalog in parallel under a strict 2.5s timeout guard:
 *      1. `track_lyrics` (ready rows -> R2 `lyrics/<trackId>/original.json`) for exact
 *         lyric-line timestamp (`matched_ms`) matching.
 *      2. `public_verified_tracks` (sanitized title / scholar search) for chorus/title hits.
 *  - Enforces strict confidence floor (`>= 0.62`, lead margin `>= 0.15`).
 */

import {
  scoreLyricsLinesMatch,
  scoreTrackMetadataMatch,
  selectConfidentCatalogMatch,
  type CatalogTrackRow,
  type LyricsLineInput,
  type MatchedLawaihTrackPayload,
  type ScoredCatalogCandidate,
} from './catalogMatcher';
import {
  cleanTranscriptQuery,
  extractMeaningfulTokens,
  isArabicScriptTranscript,
  sanitizePostgrestToken,
} from './normalize';
import {
  buildQuranCorpusIndex,
  matchQuranTranscript,
  type QuranCorpusFile,
  type QuranCorpusIndex,
} from './quranMatcher';

export type IdentifyWorkerMode = 'ecosystem' | 'quran_cloud_boost';

export type IdentifyMatchOutcome =
  | {
      status: 'quran_locked';
      surah: number;
      ayah: number;
      confidence: number;
    }
  | {
      status: 'quran_ambiguous';
      candidates: Array<{ surah: number; ayah: number; confidence: number }>;
    }
  | {
      status: 'lawaih_track';
      track: MatchedLawaihTrackPayload;
    }
  | {
      status: 'not_in_ecosystem';
      transcript: string;
      detected_language: string;
      cleaned_query: string;
    };

export interface IdentifyWorkerEnv {
  ASSETS?: { fetch(req: Request | string): Promise<Response> };
  LAWAIH_R2?: { get(key: string): Promise<{ json<T = unknown>(): Promise<T> } | null> };
  BOOKS_R2?: { get(key: string): Promise<{ json<T = unknown>(): Promise<T> } | null> };
  TADABBUR_DB?: {
    prepare(query: string): {
      bind(...values: unknown[]): {
        all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
      };
    };
  };
  SEARCH_KV?: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  };
  AI?: {
    run(model: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  GROQ_API_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  TADABBUR_ALLOWED_ORIGINS?: string;
}

const CATALOG_QUERY_TIMEOUT_MS = 2500;
const FALLBACK_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

let cachedQuranIndex: QuranCorpusIndex | null = null;
let quranIndexPromise: Promise<QuranCorpusIndex | null> | null = null;

function getSupabaseConfig(env: IdentifyWorkerEnv): { url: string; key: string } {
  const url = String(env.SUPABASE_URL || FALLBACK_SUPABASE_URL).replace(/\/+$/, '');
  const key = String(
    env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || FALLBACK_SUPABASE_ANON_KEY
  ).trim();
  return { url, key };
}

async function fetchSupabaseJson<T>(
  env: IdentifyWorkerEnv,
  pathAndQuery: string,
  signal: AbortSignal
): Promise<T | null> {
  const { url, key } = getSupabaseConfig(env);
  try {
    const res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loadWorkerQuranIndex(
  env: IdentifyWorkerEnv,
  originUrl?: string
): Promise<QuranCorpusIndex | null> {
  if (cachedQuranIndex) return cachedQuranIndex;
  if (quranIndexPromise) return quranIndexPromise;

  quranIndexPromise = (async () => {
    let corpus: QuranCorpusFile | null = null;

    if (env.ASSETS) {
      try {
        const assetReq = new Request(
          `${(originUrl || 'https://lawaih.zainaxes.com').replace(/\/+$/, '')}/tadabbur-data/quran-kanzuliman-all.json`
        );
        const res = await env.ASSETS.fetch(assetReq);
        if (res.ok) {
          corpus = (await res.json()) as QuranCorpusFile;
        }
      } catch {
        corpus = null;
      }
    }

    if (!corpus && env.BOOKS_R2) {
      try {
        const obj = await env.BOOKS_R2.get('tadabbur/packs/quran-kanzuliman-all.json');
        if (obj) corpus = await obj.json<QuranCorpusFile>();
      } catch {
        corpus = null;
      }
    }

    if (!corpus && env.LAWAIH_R2) {
      try {
        const obj = await env.LAWAIH_R2.get('tadabbur-data/quran-kanzuliman-all.json');
        if (obj) corpus = await obj.json<QuranCorpusFile>();
      } catch {
        corpus = null;
      }
    }

    if (!corpus || !Array.isArray(corpus.surahs) || corpus.surahs.length === 0) {
      quranIndexPromise = null;
      return null;
    }

    cachedQuranIndex = buildQuranCorpusIndex(corpus);
    return cachedQuranIndex;
  })();

  return quranIndexPromise;
}

interface TrackLyricsMetaRow {
  track_id: string;
  r2_original_key?: string | null;
  language?: string | null;
}

async function searchIndexedTrackLyrics(
  env: IdentifyWorkerEnv,
  transcript: string,
  signal: AbortSignal
): Promise<ScoredCatalogCandidate[]> {
  if (!env.LAWAIH_R2) return [];

  const lyricsMeta = await fetchSupabaseJson<TrackLyricsMetaRow[]>(
    env,
    'track_lyrics?status=eq.ready&r2_original_key=not.is.null&select=track_id,r2_original_key,language&order=updated_at.desc&limit=48',
    signal
  );

  if (!Array.isArray(lyricsMeta) || lyricsMeta.length === 0) {
    return [];
  }

  const hits: Array<{ trackId: string; score: number; matchedMs: number }> = [];

  await Promise.allSettled(
    lyricsMeta.slice(0, 32).map(async (row) => {
      if (signal.aborted || !row.track_id || !row.r2_original_key) return;
      try {
        const obj = await env.LAWAIH_R2!.get(row.r2_original_key);
        if (!obj || signal.aborted) return;
        const doc = await obj.json<{ lines?: LyricsLineInput[] }>();
        if (!doc || !Array.isArray(doc.lines) || doc.lines.length === 0) return;

        const { score, matchedMs } = scoreLyricsLinesMatch(transcript, doc.lines);
        if (score >= 0.42) {
          hits.push({ trackId: row.track_id, score, matchedMs });
        }
      } catch {
        // Skip unreadable R2 lyrics object
      }
    })
  );

  if (hits.length === 0 || signal.aborted) return [];

  hits.sort((a, b) => b.score - a.score);
  const topHits = hits.slice(0, 6);
  const idList = topHits
    .map((h) => h.trackId)
    .filter((id) => /^[0-9a-f-]{8,64}$/i.test(id))
    .map((id) => encodeURIComponent(id))
    .join(',');

  if (!idList) return [];

  const tracks = await fetchSupabaseJson<CatalogTrackRow[]>(
    env,
    `public_verified_tracks?id=in.(${idList})&is_live_stream=eq.false&select=id,title,reciter_name,category_slug,category_name,cover_url,reciter_avatar_url,album_or_collection&limit=12`,
    signal
  );

  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  const scored: ScoredCatalogCandidate[] = [];
  for (const hit of topHits) {
    const track = trackMap.get(hit.trackId);
    if (!track) continue;
    scored.push({
      track,
      score: hit.score,
      matchedMs: hit.matchedMs,
      source: 'lyrics',
    });
  }
  return scored;
}

async function searchVerifiedTrackMetadata(
  env: IdentifyWorkerEnv,
  transcript: string,
  cleanedQuery: string,
  signal: AbortSignal
): Promise<ScoredCatalogCandidate[]> {
  const tokens = extractMeaningfulTokens(cleanedQuery || transcript)
    .map((t) => sanitizePostgrestToken(t))
    .filter((t) => t.length >= 3)
    .slice(0, 4);

  const orClauses: string[] = [];
  const fullPhrase = sanitizePostgrestToken(cleanedQuery).slice(0, 36);
  if (fullPhrase.length >= 4) {
    const enc = encodeURIComponent(`*${fullPhrase}*`);
    orClauses.push(`title.ilike.${enc}`, `reciter_name.ilike.${enc}`);
  }
  for (const tok of tokens) {
    const enc = encodeURIComponent(`*${tok}*`);
    orClauses.push(`title.ilike.${enc}`, `reciter_name.ilike.${enc}`);
  }

  if (orClauses.length === 0) return [];

  const queryPath = `public_verified_tracks?is_live_stream=eq.false&category_slug=neq.quran&or=(${orClauses
    .slice(0, 8)
    .join(
      ','
    )})&select=id,title,reciter_name,category_slug,category_name,cover_url,reciter_avatar_url,album_or_collection&limit=40`;

  const rows = await fetchSupabaseJson<CatalogTrackRow[]>(env, queryPath, signal);
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const scored: ScoredCatalogCandidate[] = [];
  for (const row of rows) {
    const score = scoreTrackMetadataMatch(cleanedQuery || transcript, row);
    if (score >= 0.42) {
      scored.push({
        track: row,
        score,
        matchedMs: 0,
        source: 'metadata',
      });
    }
  }
  return scored;
}

export async function runDualIdentifyMatch(params: {
  env: IdentifyWorkerEnv;
  mode: IdentifyWorkerMode;
  transcript: string;
  detectedLanguage: string;
  originUrl?: string;
  quranIndexOverride?: QuranCorpusIndex | null;
}): Promise<IdentifyMatchOutcome> {
  const { env, mode, transcript, detectedLanguage, originUrl, quranIndexOverride } = params;
  const cleanedQuery = cleanTranscriptQuery(transcript);
  const lang = String(detectedLanguage || 'unknown').toLowerCase().slice(0, 12);

  const shouldCheckQuran =
    mode === 'quran_cloud_boost' || isArabicScriptTranscript(transcript, lang);

  if (shouldCheckQuran) {
    const quranIndex =
      quranIndexOverride !== undefined
        ? quranIndexOverride
        : await loadWorkerQuranIndex(env, originUrl);

    if (quranIndex) {
      const quranRes = matchQuranTranscript(transcript, quranIndex);
      if (quranRes.status === 'quran_locked' || quranRes.status === 'quran_ambiguous') {
        return quranRes;
      }
    }

    if (mode === 'quran_cloud_boost') {
      return {
        status: 'not_in_ecosystem',
        transcript,
        detected_language: lang || 'ar',
        cleaned_query: cleanedQuery,
      };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CATALOG_QUERY_TIMEOUT_MS);

  try {
    const [lyricsCandidates, metadataCandidates] = await Promise.all([
      searchIndexedTrackLyrics(env, transcript, controller.signal).catch(() => []),
      searchVerifiedTrackMetadata(env, transcript, cleanedQuery, controller.signal).catch(() => []),
    ]);

    const selected = selectConfidentCatalogMatch([...lyricsCandidates, ...metadataCandidates]);
    if (selected.matched) {
      return {
        status: 'lawaih_track',
        track: selected.track,
      };
    }
  } finally {
    clearTimeout(timer);
  }

  return {
    status: 'not_in_ecosystem',
    transcript,
    detected_language: lang || 'ur',
    cleaned_query: cleanedQuery,
  };
}
