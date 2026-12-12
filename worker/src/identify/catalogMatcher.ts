/**
 * Taffarus Unified Audio Identifier — Worker Path B: Taffarus Ecosystem Catalog Matcher
 *
 * Scores transcript matches against:
 *  1. Verified R2-cached track lyrics (`lyrics/<trackId>/original.json`) to find exact
 *     line timestamps (`matched_ms` in milliseconds).
 *  2. Verified track metadata (`public_verified_tracks` title / scholar / album).
 *
 * Enforces strict confidence gating (`MIN_CATALOG_CONFIDENCE = 0.62`,
 * `MIN_CATALOG_LEAD_MARGIN = 0.15`) to prevent wrong-track false positives.
 */

import {
  buildCharNgrams,
  diceSimilarity,
  extractMeaningfulTokens,
  normalizeEcosystemText,
} from './normalize';

export const MIN_CATALOG_CONFIDENCE = 0.62;
export const MIN_CATALOG_LEAD_MARGIN = 0.15;

export interface LyricsLineInput {
  s: number; // start timestamp in milliseconds
  e?: number;
  t: string;
  tr?: string;
}

export interface CatalogTrackRow {
  id: string;
  title: string;
  reciter_name?: string | null;
  category_slug?: string | null;
  category_name?: string | null;
  cover_url?: string | null;
  reciter_avatar_url?: string | null;
  album_or_collection?: string | null;
}

export interface MatchedLawaihTrackPayload {
  id: string;
  title: string;
  scholar_name: string;
  category: 'naat' | 'bayan' | 'nasheed';
  cover_url: string | null;
  matched_ms: number;
  confidence: number;
}

export interface ScoredCatalogCandidate {
  track: CatalogTrackRow;
  score: number;
  matchedMs: number;
  source: 'lyrics' | 'metadata';
}

export function normalizeCatalogCategory(
  slug?: string | null,
  name?: string | null
): 'naat' | 'bayan' | 'nasheed' {
  const combined = `${slug || ''} ${name || ''}`.toLowerCase();
  if (
    combined.includes('bayan') ||
    combined.includes('lecture') ||
    combined.includes('dars') ||
    combined.includes('khutbah') ||
    combined.includes('speech') ||
    combined.includes('tafseer')
  ) {
    return 'bayan';
  }
  if (combined.includes('nasheed') || combined.includes('anasheed') || combined.includes('qasida')) {
    return 'nasheed';
  }
  return 'naat';
}

export function sanitizeSafeCoverUrl(raw?: string | null): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  if (val.startsWith('/') && !val.startsWith('//')) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function tokenOverlapScore(queryTokens: string[], targetTokens: string[]): number {
  if (queryTokens.length === 0 || targetTokens.length === 0) return 0;
  const targetSet = new Set(targetTokens);
  let matched = 0;
  for (const qt of queryTokens) {
    if (targetSet.has(qt)) {
      matched += 1;
      continue;
    }
    if (qt.length >= 4) {
      for (const tt of targetSet) {
        if (tt.length >= 4 && (tt.startsWith(qt) || qt.startsWith(tt))) {
          matched += 0.8;
          break;
        }
      }
    }
  }
  const recall = matched / queryTokens.length;
  const precision = matched / targetTokens.length;
  if (recall + precision === 0) return 0;
  return (2 * recall * precision) / (recall + precision);
}

/**
 * Matches a spoken transcript against a track's timed lyrics lines and returns
 * the best similarity score (0..1) plus the exact line timestamp (`matchedMs`).
 */
export function scoreLyricsLinesMatch(
  transcript: string,
  lines: LyricsLineInput[]
): { score: number; matchedMs: number } {
  const qNorm = normalizeEcosystemText(transcript);
  if (!qNorm || !Array.isArray(lines) || lines.length === 0) {
    return { score: 0, matchedMs: 0 };
  }

  const qTokens = extractMeaningfulTokens(qNorm);
  const qGrams = buildCharNgrams(qNorm, 3);
  let bestScore = 0;
  let bestMs = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineMs = Math.max(0, Math.round(Number(line.s) || 0));
    const singleRaw = `${line.t || ''} ${line.tr || ''}`.trim();
    const pairRaw =
      i + 1 < lines.length
        ? `${singleRaw} ${lines[i + 1].t || ''} ${lines[i + 1].tr || ''}`.trim()
        : '';

    const candidates = pairRaw ? [singleRaw, pairRaw] : [singleRaw];
    for (const cand of candidates) {
      const cNorm = normalizeEcosystemText(cand);
      if (!cNorm || cNorm.length < 4) continue;

      if (cNorm.includes(qNorm) || qNorm.includes(cNorm)) {
        const lenRatio =
          Math.min(qNorm.length, cNorm.length) / Math.max(qNorm.length, cNorm.length);
        const exactBoost = 0.78 + lenRatio * 0.22;
        if (exactBoost > bestScore) {
          bestScore = exactBoost;
          bestMs = lineMs;
        }
        continue;
      }

      const cTokens = extractMeaningfulTokens(cNorm);
      const tokSim = tokenOverlapScore(qTokens, cTokens);
      const gramSim = diceSimilarity(qGrams, buildCharNgrams(cNorm, 3));
      const combined = tokSim * 0.6 + gramSim * 0.4;
      if (combined > bestScore) {
        bestScore = combined;
        bestMs = lineMs;
      }
    }
  }

  return {
    score: Math.round(bestScore * 10000) / 10000,
    matchedMs: bestMs,
  };
}

/**
 * Scores a transcript against a verified Taffarus track's title / scholar / collection metadata.
 */
export function scoreTrackMetadataMatch(transcript: string, track: CatalogTrackRow): number {
  const qNorm = normalizeEcosystemText(transcript);
  if (!qNorm) return 0;

  const titleNorm = normalizeEcosystemText(track.title || '');
  const fullNorm = normalizeEcosystemText(
    `${track.title || ''} ${track.reciter_name || ''} ${track.album_or_collection || ''}`
  );
  if (!titleNorm && !fullNorm) return 0;

  const qTokens = extractMeaningfulTokens(qNorm);
  const qGrams = buildCharNgrams(qNorm, 3);

  const scoreAgainst = (targetNorm: string): number => {
    if (!targetNorm || targetNorm.length < 3) return 0;
    if (qNorm.includes(targetNorm) && targetNorm.length >= 6) {
      return 0.86;
    }
    if (targetNorm.includes(qNorm) && qNorm.length >= 6) {
      return 0.84;
    }
    const tTokens = extractMeaningfulTokens(targetNorm);
    const tokSim = tokenOverlapScore(qTokens, tTokens);
    const gramSim = diceSimilarity(qGrams, buildCharNgrams(targetNorm, 3));
    return tokSim * 0.62 + gramSim * 0.38;
  };

  const titleScore = scoreAgainst(titleNorm);
  const fullScore = scoreAgainst(fullNorm) * 0.96;
  return Math.round(Math.max(titleScore, fullScore) * 10000) / 10000;
}

/**
 * Enforces the strict catalog match gate (`>= 0.62` confidence and `>= 0.15` lead over runner-up).
 */
export function selectConfidentCatalogMatch(
  candidates: ScoredCatalogCandidate[],
  options?: { minConfidence?: number; minLeadMargin?: number }
): { matched: true; track: MatchedLawaihTrackPayload } | { matched: false } {
  if (!candidates || candidates.length === 0) return { matched: false };

  const minConfidence = options?.minConfidence ?? MIN_CATALOG_CONFIDENCE;
  const minLeadMargin = options?.minLeadMargin ?? MIN_CATALOG_LEAD_MARGIN;

  const byTrack = new Map<string, ScoredCatalogCandidate>();
  for (const cand of candidates) {
    const prev = byTrack.get(cand.track.id);
    if (!prev || cand.score > prev.score || (cand.score === prev.score && cand.matchedMs > prev.matchedMs)) {
      byTrack.set(cand.track.id, cand);
    }
  }

  const ranked = Array.from(byTrack.values()).sort((a, b) => b.score - a.score);
  const top = ranked[0];
  const runnerUp = ranked[1];
  const margin = runnerUp ? top.score - runnerUp.score : 1;

  if (top.score < minConfidence || margin < minLeadMargin) {
    return { matched: false };
  }

  const cover = sanitizeSafeCoverUrl(top.track.cover_url || top.track.reciter_avatar_url);

  return {
    matched: true,
    track: {
      id: top.track.id,
      title: String(top.track.title || '').trim(),
      scholar_name: String(top.track.reciter_name || 'Taffarus Scholar').trim(),
      category: normalizeCatalogCategory(top.track.category_slug, top.track.category_name),
      cover_url: cover,
      matched_ms: Math.max(0, Math.round(top.matchedMs || 0)),
      confidence: Math.round(top.score * 10000) / 10000,
    },
  };
}
