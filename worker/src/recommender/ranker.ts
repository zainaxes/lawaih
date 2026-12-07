export interface CandidateTrack {
  track_id: string;
  title: string;
  cover_url?: string | null;
  audio_url?: string | null;
  video_url?: string | null;
  media_type?: string;
  category: string;
  scholar_id?: string | null;
  duration_seconds: number;
  is_lamhat: boolean;
  highlight_start_sec: number;
  highlight_end_sec: number;
  trend_score: number;
  quality_score: number;
  bandit_alpha: number;
  bandit_beta: number;
  collab_score: number;
  long_term_sim: number;
  session_sim: number;
  is_virtual_highlight: boolean;
  heatmap_confidence?: number;
  created_at?: string;
}

export interface RankedCandidate extends CandidateTrack {
  final_score: number;
  thompson_sample: number;
  reason_label: string;
  clip_start_sec: number;
  clip_end_sec: number;
}

export interface TasteProfile {
  actor_id: string;
  total_interactions: number;
  category_weights: Record<string, number>;
  scholar_weights: Record<string, number>;
  recent_track_ids: string[];
  recent_skip_ids: string[];
}

export const SIGNAL_WEIGHTS: Record<string, number> = {
  impression: 0,
  play_start: 0.1,
  skip_fast: -3.0,
  dislike: -5.0,
  watch_mid: 1.5,
  complete: 3.0,
  replay: 5.0,
  like: 4.0,
  download: 4.0,
  share: 5.5,
  jump_to_full: 6.0,
  search_click: 3.5,
  seek_to: 1.0,
};

// Standard normal N(0, 1) via Box-Muller
function randNormal(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Exact Marsaglia-Tsang Gamma sampler (shape > 0).
 */
export function sampleGamma(shape: number): number {
  if (shape <= 0) return 0.001;
  if (shape < 1) {
    const u = Math.max(Math.random(), 1e-12);
    return sampleGamma(shape + 1) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = randNormal();
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = Math.random();
    if (u < 1 - 0.0331 * (x * x) * (x * x)) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/**
 * Exact Beta(alpha, beta) Thompson sample using Gamma ratio.
 */
export function sampleBeta(alpha: number, beta: number): number {
  const a = Math.max(0.5, alpha);
  const b = Math.max(0.5, beta);
  const g1 = sampleGamma(a);
  const g2 = sampleGamma(b);
  const sum = g1 + g2;
  return sum > 0 ? g1 / sum : 0.5;
}

export function l2Normalize(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (!Number.isFinite(norm) || norm <= 1e-9) return vec.slice();
  const out = new Array<number>(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    out[i] = vec[i] / norm;
  }
  return out;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 1e-9 ? dot / denom : 0;
}

export function computeSessionVector(
  positiveVectors: number[][],
  skipVectors: number[][]
): number[] | null {
  if (!positiveVectors.length) return null;
  const weights = [0.40, 0.25, 0.15, 0.12, 0.08];
  const dim = positiveVectors[0].length;
  const acc = new Array<number>(dim).fill(0);

  for (let idx = 0; idx < Math.min(positiveVectors.length, weights.length); idx += 1) {
    const v = positiveVectors[idx];
    const w = weights[idx];
    if (!v || v.length !== dim) continue;
    for (let d = 0; d < dim; d += 1) {
      acc[d] += w * v[d];
    }
  }

  if (skipVectors.length > 0) {
    const skipMean = new Array<number>(dim).fill(0);
    let validSkips = 0;
    for (const sv of skipVectors) {
      if (!sv || sv.length !== dim) continue;
      validSkips += 1;
      for (let d = 0; d < dim; d += 1) skipMean[d] += sv[d];
    }
    if (validSkips > 0) {
      for (let d = 0; d < dim; d += 1) {
        acc[d] -= 0.25 * (skipMean[d] / validSkips);
      }
    }
  }

  return l2Normalize(acc);
}

export function updateLongTermEma(
  oldVec: number[] | null,
  trackVec: number[],
  weight: number
): number[] {
  if (!oldVec || oldVec.length !== trackVec.length) {
    return l2Normalize(trackVec);
  }
  const out = new Array<number>(trackVec.length);
  if (weight > 0) {
    for (let i = 0; i < trackVec.length; i += 1) {
      out[i] = 0.92 * oldVec[i] + 0.08 * trackVec[i];
    }
  } else {
    for (let i = 0; i < trackVec.length; i += 1) {
      out[i] = oldVec[i] - 0.05 * trackVec[i];
    }
  }
  return l2Normalize(out);
}

export interface HijriContext {
  contextBucket: string;
  hijriMonth: number;
  hijriDay: number;
  isFridayWindow: boolean;
  boostTerms: string[];
}

export function getHijriContext(now = new Date(), tzOffsetMinutes = 0): HijriContext {
  const local = new Date(now.getTime() + tzOffsetMinutes * 60_000);
  const hour = local.getUTCHours();
  const dayOfWeek = local.getUTCDay(); // 4=Thu, 5=Fri
  const isFridayWindow = (dayOfWeek === 4 && hour >= 17) || dayOfWeek === 5;

  // Approximate Islamic astronomical Hijri month/day
  const jd = Math.floor(local.getTime() / 86400000 + 2440587.5);
  const l = jd - 1948440 + 10632;
  const n = Math.floor((l - 1) / 10631);
  const l2 = l - 10631 * n + 354;
  const j =
    Math.floor((10985 - l2) / 5316) * Math.floor((50 * l2) / 17719) +
    Math.floor(l2 / 5670) * Math.floor((43 * l2) / 15238);
  const l3 =
    l2 -
    Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
    Math.floor(j / 16) * Math.floor((15238 * j) / 43) +
    29;
  const hijriMonth = Math.floor((24 * l3) / 709); // 1=Muharram, 3=Rabi-ul-Awwal, 9=Ramadan
  const hijriDay = l3 - Math.floor((709 * hijriMonth) / 24);

  let contextBucket = 'morning';
  if (hijriMonth === 9) contextBucket = 'ramadan';
  else if (hijriMonth === 3) contextBucket = 'rabi_ul_awwal';
  else if (hijriMonth === 1) contextBucket = 'muharram';
  else if (isFridayWindow) contextBucket = 'jumuah';
  else if (hour >= 4 && hour < 7) contextBucket = 'fajr';
  else if (hour >= 7 && hour < 12) contextBucket = 'morning';
  else if (hour >= 12 && hour < 17) contextBucket = 'afternoon';
  else if (hour >= 17 && hour < 21) contextBucket = 'evening';
  else contextBucket = 'night';

  const boostTerms: string[] = [];
  if (isFridayWindow) boostTerms.push('kahf', 'durood', 'jumuah', 'jumma');
  if (hijriMonth === 3) boostTerms.push('naat', 'milad', 'seerah', 'mustafa', 'madina');
  if (hijriMonth === 1) boostTerms.push('karbala', 'manqabat', 'husain', 'muharram');
  if (hijriMonth === 9) boostTerms.push('ramadan', 'taraweeh', 'dua', 'tilawat', 'qadr');
  if (hour >= 4 && hour < 7) boostTerms.push('fajr', 'quran', 'tilawat', 'surah');

  return { contextBucket, hijriMonth, hijriDay, isFridayWindow, boostTerms };
}

function normalizeCategoryBucket(raw: string): 'naat' | 'quran' | 'bayan' {
  const low = (raw || '').toLowerCase();
  if (/quran|tilawat|surah|qirat/.test(low)) return 'quran';
  if (/bayan|lecture|tafsir|hadith|dars|seerah|fiqh/.test(low)) return 'bayan';
  return 'naat';
}

export function rankAndDiversify(
  candidates: CandidateTrack[],
  profile: TasteProfile | null,
  hijri: HijriContext,
  options: { surface: 'lamhat' | 'home' | 'autoplay'; limit: number; filterCategory?: string }
): RankedCandidate[] {
  const recentSet = new Set(profile?.recent_track_ids || []);
  const skipSet = new Set(profile?.recent_skip_ids || []);
  const nowMs = Date.now();

  const scored: RankedCandidate[] = candidates.map((c) => {
    const thompson = sampleBeta(c.bandit_alpha ?? 2, c.bandit_beta ?? 2);
    const normTrend = Math.min(1, Math.max(0, (c.trend_score || 0) / 100));

    const titleLow = (c.title + ' ' + c.category).toLowerCase();
    const hijriBoost = hijri.boostTerms.some((t) => titleLow.includes(t)) ? 1.0 : 0.0;

    const ageHours = c.created_at
      ? Math.max(0, (nowMs - new Date(c.created_at).getTime()) / 3600000)
      : 720;
    const freshness = Math.exp(-ageHours / 168);

    const repPenalty = (recentSet.has(c.track_id) ? 0.35 : 0) + (skipSet.has(c.track_id) ? 0.65 : 0);
    const virtualBonus =
      c.is_virtual_highlight && (c.heatmap_confidence || 0) > 0.5 ? 0.08 : 0;

    const score =
      0.30 * Math.max(0, c.session_sim || 0) +
      0.20 * Math.max(0, c.long_term_sim || 0) +
      0.18 * Math.max(0, c.collab_score || 0) +
      0.14 * thompson +
      0.10 * normTrend +
      0.05 * hijriBoost +
      0.03 * freshness +
      virtualBonus -
      repPenalty;

    let reasonLabel = 'Recommended for you';
    if (c.is_virtual_highlight) reasonLabel = 'Most Replayed Moment';
    else if (normTrend > 0.55) reasonLabel = 'Trending Now';
    else if ((c.collab_score || 0) > 0.25 || (c.session_sim || 0) > 0.45) {
      reasonLabel = 'Based on your replays';
    } else if (hijriBoost > 0) {
      reasonLabel = hijri.isFridayWindow ? 'Jumuah Essential' : 'Seasonal Pick';
    }

    const clipStart = c.is_lamhat ? 0 : Math.max(0, c.highlight_start_sec || 0);
    const clipEnd = c.is_lamhat
      ? Math.max(15, c.duration_seconds || 35)
      : Math.max(clipStart + 35, c.highlight_end_sec || clipStart + 35);

    return {
      ...c,
      final_score: score,
      thompson_sample: thompson,
      reason_label: reasonLabel,
      clip_start_sec: clipStart,
      clip_end_sec: clipEnd,
    };
  });

  scored.sort((a, b) => b.final_score - a.final_score);

  // Stage 3: Cold-Start Pacing & Diversity Re-Ranker
  const interactions = profile?.total_interactions ?? 0;
  const coldAlpha = interactions < 12 ? 1 : interactions >= 40 ? 0 : (40 - interactions) / 28;
  const defaultTargets = { naat: 0.55, quran: 0.25, bayan: 0.20 };
  const learnedWeights = profile?.category_weights || {};

  const targetMix = {
    naat: coldAlpha * defaultTargets.naat + (1 - coldAlpha) * (learnedWeights.naat ?? 0.45),
    quran: coldAlpha * defaultTargets.quran + (1 - coldAlpha) * (learnedWeights.quran ?? 0.30),
    bayan: coldAlpha * defaultTargets.bayan + (1 - coldAlpha) * (learnedWeights.bayan ?? 0.25),
  };

  const pool = [...scored];
  const result: RankedCandidate[] = [];
  const counts = { naat: 0, quran: 0, bayan: 0 };

  while (result.length < options.limit && pool.length > 0) {
    const slot = result.length;
    const isExplorationSlot = slot > 0 && slot % 6 === 5;
    const prevScholar = result[slot - 1]?.scholar_id || null;
    const prevCat1 = result[slot - 1]?.category;
    const prevCat2 = result[slot - 2]?.category;

    let bestIdx = -1;
    let bestAdjusted = -Infinity;

    for (let i = 0; i < pool.length; i += 1) {
      const cand = pool[i];
      // Hard Rule 1: never 2 consecutive items from same scholar_id
      if (prevScholar && cand.scholar_id && cand.scholar_id === prevScholar) continue;
      // Hard Rule 2: never > 2 consecutive of same category (unless filtered)
      if (!options.filterCategory && prevCat1 && prevCat2 && cand.category === prevCat1 && cand.category === prevCat2) {
        continue;
      }

      if (isExplorationSlot) {
        if (cand.thompson_sample > bestAdjusted) {
          bestAdjusted = cand.thompson_sample;
          bestIdx = i;
        }
        continue;
      }

      const bucket = normalizeCategoryBucket(cand.category);
      const totalOut = Math.max(1, result.length);
      const currentRatio = counts[bucket] / totalOut;
      const pacingDelta = targetMix[bucket] - currentRatio;
      const pacingBoost = options.surface === 'lamhat' ? pacingDelta * 0.25 : 0;

      const adj = cand.final_score + pacingBoost;
      if (adj > bestAdjusted) {
        bestAdjusted = adj;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) bestIdx = 0; // Fallback if diversity constraints exhaust pool
    const chosen = pool.splice(bestIdx, 1)[0];
    if (isExplorationSlot) {
      chosen.reason_label = 'Fresh Discovery';
    }
    counts[normalizeCategoryBucket(chosen.category)] += 1;
    result.push(chosen);
  }

  return result;
}
