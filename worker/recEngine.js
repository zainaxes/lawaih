/**
 * Taffarus Engine V2 — Spotify + YouTube Music Superior Fusion (Cloudflare Worker)
 *
 * Implements:
 *  - 8-Engine Multi-Retriever Fan-Out (`fanout_candidates_v2` RPC)
 *  - Split User State (0.65 session + 0.35 long-term) + Rocchio Negative Repulsion + Taste Isolation
 *  - 4-Tier Ranking Funnel (L0 Filter -> L1 Pre-Rank -> L2 MMoE + Log-Q Debiasing -> L3 Slate Optimizer)
 *  - L3 Optimizer: Spotify SPDD + Dynamic Skip Guard + Exit-Rescue Comfort Anchor + Steck Calibration
 *    + Acoustic Continuity (LUFS/Energy Pacing) + Engineered Emotional Wave
 *  - Nostalgia Window (Days 0-7 cooldown, Days 21-60 Gaussian resurgence boost)
 *  - Shelf-Level Thompson Sampling Contextual Bandit (`shelf_bandit_stats`)
 *  - Hyper-Specific Mirror Naming & 1-Line Discovery Framing
 *  - Subconscious Micro-Signal Radar (`rewind_10s`, `mushaf_dwell`, `volume_up/down`, `background_survival`)
 *  - Triple-Hybrid Personalized Search (`GET /api/search`: pg_trgm + bge-m3 + long_term_vector)
 *  - Behavioral Entropy Anti-Gaming Filter & Upload Quality Guard
 */

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

const ALLOWED_EVENT_TYPES = new Set([
  'play_start',
  'heartbeat_30s',
  'complete',
  'skip_early',
  'save',
  'playlist_add',
  'share',
  'clip_replay',
  'mood_tap',
  'not_interested',
  'rewind_10s',
  'mushaf_dwell',
  'volume_up',
  'volume_down',
  'background_survival',
  'search_click',
]);
const ALLOWED_ITEM_TYPES = new Set(['quran', 'lecture', 'naat', 'book', 'radio', 'playlist']);
const ALLOWED_SURFACES = new Set([
  'home_shelf',
  'autoplay',
  'radio',
  'daily_mix',
  'reflection_clips',
  'search',
]);

// Multi-Objective Scoring Weights (YouTube MMoE + Weighted Listen Time + Log-Q Debiasing)
export const SCORE_WEIGHTS = Object.freeze({
  w_sim: 2.8,
  w_eng: 1.6,
  w_sat: 1.2,
  w_ctx: 1.15,
  w_nostalgia: 1.1,
  w_graph: 0.9,
  w_acoustic: 0.75,
  w_velocity: 0.35,
  log_q_gamma: 0.35,
  w_skip: 1.0, // multiplied by earlySkipRate * 4.5
  w_fat: 1.4,  // multiplied by (1 - exp(-0.5 * ignored_impressions)) when >= 3
});

const MOOD_TAG_PROFILES = Object.freeze({
  calm: ['calm', 'peace', 'tilawat', 'quran', 'azkar', 'sleep', 'fajr', 'murattal'],
  'heart-softening': ['heart-softening', 'naat', 'durood', 'munajat', 'seerah', 'ishq', 'surah-rahman', 'surah-yasin'],
  focus: ['focus', 'quran', 'tilawat', 'murattal', 'tafsir', 'dars', 'study'],
  tafsir: ['tafsir', 'tafsir-dars', 'dars', 'fiqh', 'hadith', 'lecture', 'bayan', 'book'],
  naat: ['naat', 'naats', 'hamd', 'manqabat', 'salam', 'nasheed', 'nasheeds'],
  sleep: ['sleep', 'calm', 'night', 'tahajjud', 'mulk', 'yasin', 'azkar', 'quran'],
});

const REC_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Lawaih-User',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function recJson(data, status = 200, cacheSec = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSec > 0 ? `public, max-age=${cacheSec}` : 'no-store',
      ...REC_CORS_HEADERS,
    },
  });
}

function getSupabaseConfig(env) {
  return {
    url: (env?.SUPABASE_URL || env?.EXPO_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, ''),
    anonKey: env?.SUPABASE_ANON_KEY || env?.EXPO_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY,
    serviceKey: env?.SUPABASE_SERVICE_ROLE_KEY || '',
  };
}

async function sbFetch(env, pathAndQuery, { method = 'GET', body = null, useService = false, prefer = '' } = {}) {
  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const key = useService && serviceKey ? serviceKey : anonKey;
  if (useService && !serviceKey) {
    return { ok: false, status: 503, data: null, error: 'SUPABASE_SERVICE_ROLE_KEY not configured on Worker' };
  }
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
  if (prefer) headers.Prefer = prefer;
  const shouldFilterNativeClips =
    method === 'GET' &&
    pathAndQuery.startsWith('public_verified_tracks?') &&
    !pathAndQuery.includes('clip_source=');
  const primaryPath = shouldFilterNativeClips
    ? `${pathAndQuery}&clip_source=neq.native_clip`
    : pathAndQuery;
  try {
    let res = await fetch(`${url}/rest/v1/${primaryPath}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    if (!res.ok && shouldFilterNativeClips && res.status === 400) {
      res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      });
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { ok: res.ok, status: res.status, data, error: res.ok ? null : text.slice(0, 300) };
  } catch (err) {
    return { ok: false, status: 502, data: null, error: err?.message || 'Supabase fetch failed' };
  }
}

function sanitizeUserId(raw) {
  const s = String(raw || '').trim();
  if (!s || !SAFE_USER_ID_RE.test(s)) return null;
  return s;
}

function clampInt(val, min, max, fallback) {
  const n = Number.parseInt(String(val ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampFloat(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function mapCategoryToItemType(categorySlug, fallback = 'lecture') {
  const s = String(categorySlug || '').toLowerCase();
  if (s === 'quran' || s.includes('quran')) return 'quran';
  if (s === 'naats' || s === 'nasheeds' || s.includes('naat') || s.includes('nasheed')) return 'naat';
  if (s === 'radios' || s.includes('radio')) return 'radio';
  if (s === 'books' || s === 'book') return 'book';
  if (s === 'azkar' || s === 'bayans' || s === 'tafsir-dars') return 'lecture';
  return fallback;
}

export function withCanonicalCreatorFields(track) {
  if (!track || typeof track !== 'object') return track;
  return {
    ...track,
    creator_id: track.reciter_id ?? track.creator_id ?? null,
    creator_name: track.reciter_name ?? track.creator_name ?? null,
    creator_slug: track.reciter_slug ?? track.creator_slug ?? null,
    creator_avatar_url: track.reciter_avatar_url ?? track.creator_avatar_url ?? null,
  };
}

// ============================================================================
// 1. VECTOR MATH: SPLIT USER STATE + ROCCHIO NEGATIVE REPULSION + TASTE ISOLATION
// ============================================================================
export function computeRocchioBlendedQuery(sessionVec, longTermVec, negVec = null, beta = 0.35) {
  const hasSess = Array.isArray(sessionVec) && sessionVec.length > 0;
  const hasLong = Array.isArray(longTermVec) && longTermVec.length > 0;
  if (!hasSess && !hasLong) return null;

  const dim = hasSess ? sessionVec.length : longTermVec.length;
  const clampedBeta = clampFloat(beta, 0.0, 0.5, 0.35);
  const out = new Array(dim).fill(0);

  for (let i = 0; i < dim; i += 1) {
    const s = hasSess ? Number(sessionVec[i]) || 0 : 0;
    const l = hasLong ? Number(longTermVec[i]) || 0 : 0;
    const pos = hasSess && hasLong ? 0.65 * s + 0.35 * l : hasSess ? s : l;
    const neg = Array.isArray(negVec) && negVec.length === dim ? Number(negVec[i]) || 0 : 0;
    out[i] = pos - clampedBeta * neg;
  }

  let normSq = 0;
  for (let i = 0; i < dim; i += 1) normSq += out[i] * out[i];
  const norm = Math.sqrt(normSq);
  if (norm <= 1e-8) return out;
  return out.map((v) => Number((v / norm).toFixed(6)));
}

export function shouldIsolateTasteProfile(event = {}) {
  const mood = String(event.mood || event.metadata?.mood || '').toLowerCase();
  const surface = String(event.source_surface || event.metadata?.surface || '').toLowerCase();
  const title = String(event.playlist_title || event.metadata?.title || '').toLowerCase();
  if (Boolean(event.is_taste_isolated) || Boolean(event.is_ambient)) return true;
  if (mood === 'sleep' || surface === 'sleep' || surface === 'kids') return true;
  if (/\b(sleep|white\s*noise|rain|kids|children|lullaby|bedtime)\b/i.test(title)) return true;
  return false;
}

// ============================================================================
// 2. NOSTALGIA WINDOW (FORGETTING-CURVE RESURGENCE) & COMFORT ANCHOR
// ============================================================================
export function computeNostalgiaBoost(repeatCount = 0, daysSinceLastPlayed = null) {
  const repeats = Math.max(0, Number(repeatCount) || 0);
  if (repeats < 5 || daysSinceLastPlayed == null || !Number.isFinite(Number(daysSinceLastPlayed))) {
    return 0;
  }
  const days = Math.max(0, Number(daysSinceLastPlayed));

  // Days 0-7: strong burnout cooldown so beloved tracks never feel overplayed
  if (days <= 7) {
    return Number((-0.65 * (1 - days / 7)).toFixed(4));
  }
  // Days 21-60: Gaussian bell-curve resurgence peaking around Day 38
  if (days >= 14 && days <= 75) {
    const center = 38;
    const sigma = 14;
    const bell = Math.exp(-0.5 * ((days - center) / sigma) ** 2);
    const repeatAmp = Math.min(1.35, 0.85 + Math.log1p(repeats - 4) * 0.2);
    return Number((1.15 * bell * repeatAmp).toFixed(4));
  }
  return 0.1;
}

export function isComfortAnchorCandidate(c) {
  const repeats = Number(c?.user_repeat_count) || 0;
  const days = c?.days_since_last_played != null ? Number(c.days_since_last_played) : null;
  if (repeats >= 5 && days !== null && days >= 14 && days <= 45) return true;
  if (repeats >= 5 && days === null) return true;
  return false;
}

// ============================================================================
// 3. ISLAMIC TEMPORAL CONTEXT + HYPER-SPECIFIC MIRROR NAMING + 1-LINE FRAMING
// ============================================================================
export function resolveIslamicTemporalContext(localHour = 12, dayOfWeek = 1) {
  const hour = clampInt(localHour, 0, 23, 12);
  const dow = clampInt(dayOfWeek, 0, 6, 1);
  const isFriday = dow === 5;

  if (isFriday && hour >= 6 && hour <= 17) {
    return {
      slot: 'friday_jumuah',
      isFriday: true,
      greeting: 'Jumu’ah Mubarak',
      shelfTitle: 'Jumu’ah Sunnah & Surah Al-Kahf',
      shelfSubtitle: 'Resume Surah Al-Kahf with synced Mushaf, Durood Sharif & Jumu’ah Bayans',
      preferredTags: ['surah-kahf', 'quran', 'durood', 'naat', 'jummah', 'heart-softening'],
      preferredCategories: ['quran', 'naats', 'azkar', 'bayans'],
      recommendSleepTimer: false,
      highlightSurahNumber: 18,
    };
  }

  if (hour >= 4 && hour < 7) {
    return {
      slot: 'fajr',
      isFriday,
      greeting: 'Blessed Fajr & Pre-Dawn',
      shelfTitle: 'Fajr Tilawat & Morning Adhkar',
      shelfSubtitle: 'Serene Murattal Quran recitations & authentic Morning Azkar to open your day',
      preferredTags: ['fajr', 'calm', 'azkar', 'quran', 'murattal', 'peace'],
      preferredCategories: ['quran', 'azkar', 'naats'],
      recommendSleepTimer: false,
      highlightSurahNumber: isFriday ? 18 : 36,
    };
  }

  if (hour >= 7 && hour < 17) {
    return {
      slot: 'daytime',
      isFriday,
      greeting: hour < 12 ? 'Assalamu Alaikum — Morning Focus' : 'Assalamu Alaikum — Midday Knowledge',
      shelfTitle: 'Commute & Focus: Concise Bayans, Tafsir & Tilawat',
      shelfSubtitle: 'Focused 10–25 min Bayans, structured Tafsir-e-Quran & steady Murattal',
      preferredTags: ['focus', 'tafsir', 'dars', 'lecture', 'bayan', 'quran', 'book'],
      preferredCategories: ['bayans', 'tafsir-dars', 'quran'],
      recommendSleepTimer: false,
      highlightSurahNumber: isFriday ? 18 : null,
    };
  }

  if (hour >= 17 && hour < 22) {
    return {
      slot: 'evening',
      isFriday,
      greeting: 'Peaceful Maghrib & Evening',
      shelfTitle: 'Evening Adhkar, Naat Sharif & Heart-Softening Reflections',
      shelfSubtitle: 'Unwind with pure vocal Naat Sharif, Evening Azkar & Seerah reminders',
      preferredTags: ['heart-softening', 'naat', 'azkar', 'calm', 'seerah'],
      preferredCategories: ['naats', 'azkar', 'bayans', 'quran'],
      recommendSleepTimer: false,
      highlightSurahNumber: null,
    };
  }

  return {
    slot: 'night',
    isFriday,
    greeting: 'Serene Night & Tahajjud',
    shelfTitle: 'Night Recitations: Surah Al-Mulk & Calm Tilawat',
    shelfSubtitle: 'Low-energy, heart-softening Quran recitations — Sleep Timer ready',
    preferredTags: ['sleep', 'night', 'tahajjud', 'calm', 'mulk', 'heart-softening', 'quran'],
    preferredCategories: ['quran', 'azkar', 'naats'],
    recommendSleepTimer: true,
    highlightSurahNumber: 67,
  };
}

export function buildMirrorShelfTitle({ temporalSlot, activeMood, topReciterName, languages = [] }) {
  const langLabel = languages.slice(0, 2).join(' & ');
  const reciterSuffix = topReciterName ? `${topReciterName} & Peace` : langLabel || 'Verified Sunni Voices';

  if (activeMood) {
    const moodNames = {
      calm: 'Quiet Serenity',
      'heart-softening': 'Heart-Softening Reflections',
      focus: 'Steady Focus Flow',
      tafsir: 'Deep Tafsir & Dars',
      naat: 'Pure Vocal Naat & Kalam',
      sleep: 'Late-Night Tranquil Rest',
    };
    const label = moodNames[activeMood] || activeMood;
    return `${label} • ${reciterSuffix}`;
  }

  switch (temporalSlot) {
    case 'friday_jumuah':
      return `Jumu'ah Noor • Surah Al-Kahf & ${topReciterName || 'Durood'}`;
    case 'fajr':
      return `Quiet Fajr Tilawat • ${reciterSuffix}`;
    case 'night':
      return `Late-Night Heart-Softening • ${langLabel || reciterSuffix}`;
    case 'evening':
      return `Maghrib Serenity • ${reciterSuffix}`;
    default:
      return `Daytime Focus & Knowledge • ${reciterSuffix}`;
  }
}

export function buildDiscoveryReason(candidate, { lastPlayedTitle = '' } = {}) {
  if (candidate._slot_reason === 'exit_rescue_comfort_anchor') {
    return 'A beloved favorite you have returned to again and again';
  }
  if (candidate._nostalgia_boost && candidate._nostalgia_boost > 0.5) {
    const d = Math.round(Number(candidate.days_since_last_played) || 30);
    return `You loved this ${d} days ago — brought back for this moment`;
  }
  if (candidate.candidate_source === 'acoustic_vocal_timbre') {
    return 'Matched to the calm vocal tone and cadence you enjoy';
  }
  if (candidate.candidate_source === 'hgnn_2hop_graph') {
    return lastPlayedTitle
      ? `Pairs naturally with ${lastPlayedTitle}`
      : 'Bridges your Quran and Sunni lecture reflections';
  }
  if (candidate.is_cold_start_candidate) {
    return 'Fresh verified Sunni upload matched to your taste';
  }
  if (candidate.candidate_source === 'velocity_spike') {
    return 'Rising among Taffarus listeners right now';
  }
  if (lastPlayedTitle) {
    return `Because you listened to ${lastPlayedTitle}`;
  }
  return 'Tuned for your current time of day and mood';
}

export function computeTemporalContextMatch(localHour, dayOfWeek, itemTags = [], categorySlug = '', activeMood = '') {
  const ctx = resolveIslamicTemporalContext(localHour, dayOfWeek);
  const tagSet = new Set([
    ...(Array.isArray(itemTags) ? itemTags.map((t) => String(t).toLowerCase()) : []),
    String(categorySlug || '').toLowerCase(),
  ]);

  let score = 0;
  if (ctx.preferredCategories.includes(String(categorySlug || '').toLowerCase())) {
    score += 0.55;
  }
  const tagMatches = ctx.preferredTags.filter((t) => tagSet.has(t)).length;
  score += Math.min(0.45, tagMatches * 0.18);

  if (activeMood) {
    const moodKey = String(activeMood).toLowerCase().trim();
    const moodTokens = MOOD_TAG_PROFILES[moodKey] || [moodKey];
    const moodHits = moodTokens.filter((t) => tagSet.has(t)).length;
    if (moodHits > 0) {
      score += 0.85;
    } else {
      score -= 0.35;
    }
  }

  return Math.max(-0.5, Math.min(1.5, score));
}

// ============================================================================
// 4. ANTI-GAMING BEHAVIORAL ENTROPY FILTER
// ============================================================================
export function computeBehavioralEntropyWeights(events) {
  if (!Array.isArray(events) || events.length === 0) return [];

  const heartbeats = events.filter((e) => e.event_type === 'heartbeat_30s' || e.event_type === 'complete');
  const listenSecs = heartbeats.map((e) => Number(e.listen_sec) || 0).filter((n) => n > 0);
  let roboticLoopSuspected = false;
  if (listenSecs.length >= 3) {
    const mean = listenSecs.reduce((a, b) => a + b, 0) / listenSecs.length;
    const variance = listenSecs.reduce((a, b) => a + (b - mean) ** 2, 0) / listenSecs.length;
    if (mean >= 29 && mean <= 36 && variance < 2.5) {
      roboticLoopSuspected = true;
    }
  }

  const uniqueItems = new Set(events.map((e) => e.item_id));
  const repeatedSameTrackBurst = events.length >= 6 && uniqueItems.size === 1;

  return events.map((e) => {
    let weight = 1.0;
    const vol = clampFloat(e.volume_level, 0, 1, 1);
    const hour = clampInt(e.local_hour, 0, 23, 12);

    if (vol <= 0.02 && (hour >= 23 || hour <= 5) && (e.event_type === 'heartbeat_30s' || e.event_type === 'complete')) {
      weight *= 0.08;
    } else if (vol <= 0.02) {
      weight *= 0.25;
    }

    if (roboticLoopSuspected) weight *= 0.15;
    if (repeatedSameTrackBurst) weight *= 0.2;

    // Micro-signal multipliers for genuine deep human engagement
    if (e.event_type === 'rewind_10s' && vol > 0.05) weight = Math.min(1.0, weight);
    if (e.event_type === 'mushaf_dwell' && Number(e.mushaf_dwell_sec) >= 15) weight = Math.min(1.0, weight);

    return Number(Math.max(0.05, Math.min(1.0, weight)).toFixed(3));
  });
}

// ============================================================================
// 5. L2 MULTI-HEAD MMoE SCORER + LOG-Q POPULARITY DEBIASING + NOSTALGIA WINDOW
// ============================================================================
export function scoreCandidateMultiObjective(candidate, { localHour, dayOfWeek, activeMood = '' } = {}) {
  const sim = clampFloat(candidate.cosine_sim, 0, 1, 0.5);
  const compRate = clampFloat(candidate.expected_completion_rate, 0, 1, 0.55);
  const streamsPerListener = Math.max(0, Number(candidate.streams_per_listener) || 1.0);
  const saveRate = clampFloat(candidate.save_rate, 0, 1, 0.05);
  const plRate = clampFloat(candidate.playlist_add_rate, 0, 1, 0.02);
  const shareRate = clampFloat(candidate.share_rate, 0, 1, 0.01);
  const rewindRate = clampFloat(candidate.rewind_rate, 0, 1, 0.0);
  const earlySkip = clampFloat(candidate.early_skip_rate_30s, 0, 1, 0.1);
  const graphAff = clampFloat(candidate.graph_affinity, 0, 1, 0);
  const acousticSim = clampFloat(candidate.acoustic_sim, 0, 1, 0);
  const velocityZ = clampFloat(candidate.velocity_zscore, -2, 5, 0);
  const globalPlays = Math.max(0, Number(candidate.global_plays) || 0);
  const ignored = Math.max(0, Number(candidate.ignored_impressions) || 0);

  const ctxMatch = computeTemporalContextMatch(
    localHour,
    dayOfWeek,
    candidate.mood_tags || [],
    candidate.category_slug || '',
    activeMood
  );

  const nostalgiaBoost = computeNostalgiaBoost(
    candidate.user_repeat_count || 0,
    candidate.days_since_last_played
  );

  // Satisfaction head: Rewind is a 6x ultra-high-intent signal alongside Save/Playlist/Share
  const satHead = saveRate * 5.0 + plRate * 4.0 + shareRate * 4.0 + rewindRate * 6.0;

  // Log-Q Popularity Debiasing denominator so mega-famous Qaris don't drown rising scholars
  const popularityDebias = Math.pow(Math.log(Math.E + globalPlays), SCORE_WEIGHTS.log_q_gamma);

  // Impression Fatigue Decay Rule: shown 3+ times without click -> 1 - exp(-0.5 * ignored)
  const fatiguePenalty = ignored >= 3 ? 1.0 - Math.exp(-0.5 * ignored) : 0;

  // Stage 2 quality throttle: early skip rate > 30% actively throttles algorithmic push
  const skipThrottlePenalty = earlySkip > 0.3 ? (earlySkip - 0.3) * 3.0 : 0;

  const positiveNumerator =
    SCORE_WEIGHTS.w_sim * sim +
    SCORE_WEIGHTS.w_eng * compRate * Math.log1p(streamsPerListener) +
    SCORE_WEIGHTS.w_sat * satHead +
    SCORE_WEIGHTS.w_ctx * ctxMatch +
    SCORE_WEIGHTS.w_nostalgia * nostalgiaBoost +
    SCORE_WEIGHTS.w_graph * graphAff +
    SCORE_WEIGHTS.w_acoustic * acousticSim +
    SCORE_WEIGHTS.w_velocity * Math.max(0, velocityZ);

  const score =
    positiveNumerator / Math.max(1.0, popularityDebias) -
    SCORE_WEIGHTS.w_skip * earlySkip * 4.5 -
    skipThrottlePenalty -
    SCORE_WEIGHTS.w_fat * fatiguePenalty;

  return Number(score.toFixed(4));
}

// ============================================================================
// 6. L3 LISTWISE SLATE OPTIMIZER
//    SPDD + Exit-Rescue Comfort Anchor + Steck Calibration + Acoustic Continuity + Emotional Wave
// ============================================================================
export function spddRerankSlate(candidates, options = {}) {
  const {
    limit = 10,
    favoriteReciterIds = [],
    skipGuardRemaining = 0,
    exitRescueTriggered = false,
    isSequentialSurah = false,
    explorationRate = 0.08,
    formatCalibrationRatios = null,
    lastPlayedTitle = '',
    rng = Math.random,
  } = options;

  if (!Array.isArray(candidates) || candidates.length === 0) return [];

  const favRecSet = new Set((favoriteReciterIds || []).map((x) => String(x)));
  const sorted = [...candidates].sort((a, b) => (b._score || 0) - (a._score || 0));

  const comfortAnchorPool = [];
  const familiarPool = [];
  const discoveryPool = [];
  const auxiliaryPool = [];

  for (const c of sorted) {
    const isFavReciter = c.reciter_id && favRecSet.has(String(c.reciter_id));
    const isColdStart = Boolean(c.is_cold_start_candidate || c.cold_start_stage === 0 || c.cold_start_stage === 1);
    const isCrossFormatAux = c.candidate_source === 'hgnn_2hop_graph' || c.item_type === 'book';
    const isAnchor = isComfortAnchorCandidate(c);

    if (isAnchor) comfortAnchorPool.push(c);

    if (isColdStart && (c.cosine_sim ?? 0) >= 0.78) {
      auxiliaryPool.push(c);
    } else if (isFavReciter || isAnchor || (c.cosine_sim ?? 0) >= 0.72) {
      familiarPool.push(c);
    } else if (isCrossFormatAux) {
      auxiliaryPool.push(c);
    } else {
      discoveryPool.push(c);
    }
  }

  if (familiarPool.length < limit) {
    for (const c of sorted) {
      if (!familiarPool.includes(c)) familiarPool.push(c);
      if (familiarPool.length >= limit * 2) break;
    }
  }

  const slate = [];
  const usedIds = new Set();
  const formatCounts = {};
  let lastItem = null;

  const acousticPenalty = (prev, curr) => {
    if (!prev || !curr) return 0;
    const lufsDiff = Math.abs((Number(prev.lufs) || -14) - (Number(curr.lufs) || -14));
    const energyDiff = Math.abs((Number(prev.acoustic_energy) || 0.35) - (Number(curr.acoustic_energy) || 0.35));
    const langJump = prev.language && curr.language && prev.language !== curr.language ? 0.18 : 0;
    return (lufsDiff > 4 ? (lufsDiff - 4) * 0.12 : 0) + energyDiff * 0.6 + langJump;
  };

  const calibrationAdjustment = (itemType, currentPos) => {
    if (!formatCalibrationRatios || currentPos === 0) return 0;
    const targetRatio = Number(formatCalibrationRatios[itemType]) || 0.15;
    const currentRatio = (formatCounts[itemType] || 0) / Math.max(1, currentPos);
    // Boost underrepresented formats, gently damp overrepresented formats (Steck Calibration)
    return clampFloat((targetRatio - currentRatio) * 1.25, -0.45, 0.45, 0);
  };

  const pickNextFrom = (pool, { allowSameReciter = isSequentialSurah, stochastic = false, pos = 0 } = {}) => {
    const eligible = pool.filter((item) => {
      if (usedIds.has(item.item_id)) return false;
      if (
        !allowSameReciter &&
        lastItem?.reciter_id &&
        item.reciter_id &&
        String(item.reciter_id) === String(lastItem.reciter_id)
      ) {
        return false;
      }
      return true;
    });
    if (eligible.length === 0) {
      const relaxed = pool.find((item) => !usedIds.has(item.item_id));
      return relaxed ? { item: relaxed, poolSize: 1 } : null;
    }
    if (stochastic && eligible.length > 1) {
      const idx = Math.floor(rng() * Math.min(eligible.length, 8));
      return { item: eligible[idx], poolSize: Math.min(eligible.length, 8) };
    }
    // Rerank top eligible by Acoustic Continuity + Steck Calibration
    let best = eligible[0];
    let bestVal = -Infinity;
    for (let i = 0; i < Math.min(eligible.length, 10); i += 1) {
      const cand = eligible[i];
      const base = Number(cand._score) || 0;
      const val = base - acousticPenalty(lastItem, cand) + calibrationAdjustment(cand.item_type || 'lecture', pos);
      if (val > bestVal) {
        bestVal = val;
        best = cand;
      }
    }
    return { item: best, poolSize: eligible.length };
  };

  // Exit-Rescue immediately activates 3-slot comfort protection + forces Comfort Anchor at Slot #1!
  const effectiveSkipGuard = exitRescueTriggered
    ? Math.max(3, Number(skipGuardRemaining) || 0)
    : Math.max(0, Math.min(3, Number(skipGuardRemaining) || 0));

  const targetFamiliarCount = Math.round(limit * 0.75);
  let familiarCount = 0;
  let auxInjected = 0;

  for (let pos = 0; pos < limit; pos += 1) {
    let chosen = null;
    let isExploration = false;
    let loggingPropensity = 1.0;
    let slotReason = 'familiar_affinity';

    if (pos === 0 && exitRescueTriggered && comfortAnchorPool.length > 0) {
      // EXIT-RESCUE COMFORT ANCHOR: 99%-confidence beloved favorite hot-swapped into Up Next #1
      const res = pickNextFrom(comfortAnchorPool, { pos });
      if (res) {
        chosen = res.item;
        slotReason = 'exit_rescue_comfort_anchor';
      }
    } else if (pos < effectiveSkipGuard) {
      // DYNAMIC SKIP GUARD ACTIVE: protect retention with high-affinity comfort tracks
      const res = pickNextFrom(familiarPool, { pos });
      if (res) {
        chosen = res.item;
        slotReason = 'skip_guard_comfort';
      }
    } else if (pos === 2 && auxInjected < 1 && auxiliaryPool.length > 0 && effectiveSkipGuard === 0) {
      // SPDD Adaptive Auxiliary Injection (Stage 0/1 coherent cold-start upload or 2-hop cross-format bridge)
      const res = pickNextFrom(auxiliaryPool, { stochastic: true, pos });
      if (res) {
        chosen = res.item;
        auxInjected += 1;
        isExploration = Boolean(chosen.is_cold_start_candidate);
        loggingPropensity = Number(Math.max(0.01, (1 / Math.max(1, res.poolSize)) * 0.25).toFixed(4));
        slotReason = chosen.is_cold_start_candidate ? 'cold_start_cohort_exploration' : 'spdd_auxiliary_injection';
      }
    } else if (pos === 4 && comfortAnchorPool.length > 0 && effectiveSkipGuard === 0) {
      // Engineered Emotional Wave Slot #5: Nostalgia / Comfort Anchor
      const res = pickNextFrom(comfortAnchorPool, { pos });
      if (res) {
        chosen = res.item;
        familiarCount += 1;
        slotReason = 'emotional_wave_nostalgia_anchor';
      }
    } else if (pos === 3 && discoveryPool.length > 0 && effectiveSkipGuard === 0) {
      // Engineered Emotional Wave Slot #4: Calculated Discovery
      const res = pickNextFrom(discoveryPool, { pos });
      if (res) {
        chosen = res.item;
        slotReason = 'emotional_wave_discovery';
      }
    } else if (rng() < explorationRate && (auxiliaryPool.length > 0 || discoveryPool.length > 0)) {
      // Controlled 5-10% Off-Policy Stochastic Exploration (SNIPS propensity logged)
      const expPool = auxiliaryPool.length > 0 ? auxiliaryPool : discoveryPool;
      const res = pickNextFrom(expPool, { stochastic: true, pos });
      if (res) {
        chosen = res.item;
        isExploration = true;
        loggingPropensity = Number(Math.max(0.005, explorationRate / Math.max(1, res.poolSize)).toFixed(4));
        slotReason = 'stochastic_exploration';
      }
    } else if (familiarCount < targetFamiliarCount || discoveryPool.length === 0) {
      const res = pickNextFrom(familiarPool, { pos });
      if (res) {
        chosen = res.item;
        familiarCount += 1;
        slotReason = pos === 0 ? 'emotional_wave_comfort_hook' : 'familiar_affinity';
      }
    } else {
      const res = pickNextFrom(discoveryPool.length > 0 ? discoveryPool : auxiliaryPool, { pos });
      if (res) {
        chosen = res.item;
        slotReason = 'calculated_novelty';
      }
    }

    if (!chosen) {
      const fallback = pickNextFrom(sorted, { allowSameReciter: true, pos });
      if (!fallback) break;
      chosen = fallback.item;
      slotReason = 'fallback_scored';
    }

    usedIds.add(chosen.item_id);
    lastItem = chosen;
    const fmtKey = chosen.item_type || 'lecture';
    formatCounts[fmtKey] = (formatCounts[fmtKey] || 0) + 1;

    const enriched = {
      ...chosen,
      _position: pos,
      _is_exploration: isExploration,
      _logging_propensity: loggingPropensity,
      _slot_reason: slotReason,
    };
    enriched._framing_reason = buildDiscoveryReason(enriched, { lastPlayedTitle });
    slate.push(enriched);
  }

  return slate;
}

// ============================================================================
// 7. SHELF-LEVEL CONTEXTUAL BANDIT (THOMPSON SAMPLING)
// ============================================================================
function sampleGamma(shape, rng = Math.random) {
  if (shape < 1) {
    return sampleGamma(shape + 1, rng) * Math.pow(Math.max(1e-9, rng()), 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let iter = 0; iter < 30; iter += 1) {
    let x;
    let v;
    do {
      const u1 = Math.max(1e-9, rng());
      const u2 = rng();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(Math.max(1e-9, u)) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  return shape;
}

export function rankShelvesWithThompsonSampling(shelfIds, banditRows = [], rng = Math.random) {
  const statsMap = new Map();
  for (const row of banditRows || []) {
    statsMap.set(row.shelf_id, {
      alpha: Math.max(1, Number(row.alpha) || 2),
      beta: Math.max(1, Number(row.beta) || 2),
    });
  }

  return shelfIds
    .map((shelfId, idx) => {
      const st = statsMap.get(shelfId) || { alpha: 2.5 - idx * 0.15, beta: 2.0 };
      const gA = sampleGamma(Math.max(0.5, st.alpha), rng);
      const gB = sampleGamma(Math.max(0.5, st.beta), rng);
      const sampledScore = gA / Math.max(1e-9, gA + gB);
      return { shelfId, sampledScore };
    })
    .sort((a, b) => b.sampledScore - a.sampledScore)
    .map((x) => x.shelfId);
}

// ============================================================================
// 8. ROUTE A: POST /api/events/batch (Micro-Signal Radar + Entropy + Exit-Rescue)
// ============================================================================
export async function handleEventsBatchApi(request, env, ctx) {
  if (request.method !== 'POST') return recJson({ error: 'Method not allowed' }, 405);

  let payload;
  try {
    payload = await request.json();
  } catch {
    return recJson({ error: 'Invalid JSON body' }, 400);
  }

  const userId = sanitizeUserId(payload?.userId || payload?.user_id || request.headers.get('X-Lawaih-User'));
  if (!userId) return recJson({ error: 'Valid userId is required' }, 400);

  const rawEvents = Array.isArray(payload?.events) ? payload.events.slice(0, 50) : [];
  const rawImpressions = Array.isArray(payload?.impressions) ? payload.impressions.slice(0, 60) : [];

  if (rawEvents.length === 0 && rawImpressions.length === 0) {
    return recJson({ ok: true, acceptedEvents: 0, acceptedImpressions: 0 });
  }

  const validEvents = [];
  const rewindUpdates = [];
  const memoryUpdates = [];

  for (const ev of rawEvents) {
    if (!ev || !UUID_RE.test(String(ev.item_id || ''))) continue;
    if (!ALLOWED_EVENT_TYPES.has(String(ev.event_type || ''))) continue;
    const itemType = ALLOWED_ITEM_TYPES.has(String(ev.item_type || '')) ? String(ev.item_type) : 'lecture';
    const isolated = shouldIsolateTasteProfile(ev);
    const listenSec = clampInt(ev.listen_sec, 0, 86400, 0);
    const rewindTs = ev.rewind_timestamp_sec != null ? clampInt(ev.rewind_timestamp_sec, 0, 86400, 0) : null;

    validEvents.push({
      user_id: userId,
      session_id: typeof ev.session_id === 'string' ? ev.session_id.slice(0, 64) : null,
      item_id: String(ev.item_id),
      item_type: itemType,
      event_type: String(ev.event_type),
      listen_sec: listenSec,
      duration_sec: clampInt(ev.duration_sec, 0, 86400, 0),
      volume_level: clampFloat(ev.volume_level, 0, 1, 1.0),
      volume_delta: clampFloat(ev.volume_delta, -1, 1, 0.0),
      rewind_timestamp_sec: rewindTs,
      mushaf_dwell_sec: clampInt(ev.mushaf_dwell_sec, 0, 3600, 0),
      is_background: Boolean(ev.is_background),
      is_ambient: Boolean(ev.is_ambient),
      is_taste_isolated: isolated,
      playlist_title: typeof ev.playlist_title === 'string' ? ev.playlist_title.trim().slice(0, 120) : null,
      local_hour: ev.local_hour != null ? clampInt(ev.local_hour, 0, 23, 12) : null,
      day_of_week: ev.day_of_week != null ? clampInt(ev.day_of_week, 0, 6, 1) : null,
      metadata: ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {},
      event_uuid: typeof ev.event_uuid === 'string' ? ev.event_uuid.trim().slice(0, 64) : null,
    });

    if (ev.event_type === 'rewind_10s' && rewindTs !== null) {
      rewindUpdates.push({
        item_id: String(ev.item_id),
        bucket_5s: Math.floor(rewindTs / 5),
      });
    }

    if (['heartbeat_30s', 'complete', 'save', 'rewind_10s'].includes(String(ev.event_type))) {
      memoryUpdates.push({
        user_id: userId,
        item_id: String(ev.item_id),
        item_type: itemType,
        last_position_sec: listenSec,
        last_played_at: new Date().toISOString(),
        saved: ev.event_type === 'save',
      });
    }
  }

  const weights = computeBehavioralEntropyWeights(validEvents);
  const enrichedEvents = validEvents.map((ev, idx) => ({
    ...ev,
    entropy_weight: weights[idx] ?? 1.0,
  }));

  const validImpressions = [];
  for (const imp of rawImpressions) {
    if (!imp || !UUID_RE.test(String(imp.item_id || ''))) continue;
    const itemType = ALLOWED_ITEM_TYPES.has(String(imp.item_type || '')) ? String(imp.item_type) : 'lecture';
    const surface = ALLOWED_SURFACES.has(String(imp.surface || '')) ? String(imp.surface) : 'home_shelf';
    validImpressions.push({
      user_id: userId,
      item_id: String(imp.item_id),
      item_type: itemType,
      surface,
      shelf_id: typeof imp.shelf_id === 'string' ? imp.shelf_id.slice(0, 64) : null,
      position: clampInt(imp.position, 0, 200, 0),
      logging_propensity: clampFloat(imp.logging_propensity, 0.001, 1.0, 1.0),
      is_exploration: Boolean(imp.is_exploration),
      clicked: Boolean(imp.clicked),
    });
  }

  const rapidSkipsInBatch = enrichedEvents.filter(
    (e) => (e.event_type === 'skip_early' && e.listen_sec < 20) || e.event_type === 'not_interested'
  ).length;
  const skipGuardTriggered = enrichedEvents.some(
    (e) => (e.event_type === 'skip_early' && e.listen_sec < 30) || e.event_type === 'not_interested'
  );
  const exitRescueTriggered = rapidSkipsInBatch >= 2;

  const persistTask = async () => {
    if (enrichedEvents.length > 0) {
      const hasUuids = enrichedEvents.some((e) => Boolean(e.event_uuid));
      await sbFetch(env, hasUuids ? 'user_events?on_conflict=event_uuid' : 'user_events', {
        method: 'POST',
        body: enrichedEvents,
        useService: true,
        prefer: hasUuids ? 'resolution=ignore-duplicates,return=minimal' : 'return=minimal',
      });
      await sbFetch(env, 'rpc/update_user_vectors_v2', {
        method: 'POST',
        body: { p_user_id: userId },
        useService: true,
      });
    }
    if (rewindUpdates.length > 0) {
      for (const rw of rewindUpdates.slice(0, 5)) {
        await sbFetch(env, 'track_rewind_heatmaps?on_conflict=item_id,bucket_5s', {
          method: 'POST',
          body: [{ item_id: rw.item_id, bucket_5s: rw.bucket_5s, rewind_count: 1, updated_at: new Date().toISOString() }],
          useService: true,
          prefer: 'resolution=merge-duplicates,return=minimal',
        });
        await sbFetch(env, 'rpc/compute_track_hook_start', {
          method: 'POST',
          body: { p_item_id: rw.item_id },
          useService: true,
        });
      }
    }
    if (memoryUpdates.length > 0) {
      await sbFetch(env, 'user_track_memory?on_conflict=user_id,item_id', {
        method: 'POST',
        body: memoryUpdates.slice(0, 10),
        useService: true,
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    }
    if (validImpressions.length > 0) {
      await sbFetch(env, 'impression_logs', {
        method: 'POST',
        body: validImpressions,
        useService: true,
        prefer: 'return=minimal',
      });
    }
  };

  if (ctx?.waitUntil) {
    ctx.waitUntil(persistTask());
  } else {
    await persistTask();
  }

  return recJson({
    ok: true,
    acceptedEvents: enrichedEvents.length,
    acceptedImpressions: validImpressions.length,
    skipGuardTriggered,
    skipGuardRemaining: skipGuardTriggered ? 3 : undefined,
    exitRescueTriggered,
    entropySummary: {
      downweightedCount: enrichedEvents.filter((e) => e.entropy_weight < 0.5).length,
      tasteIsolatedCount: enrichedEvents.filter((e) => e.is_taste_isolated).length,
    },
  });
}

// ============================================================================
// 9. ROUTE B: POST /api/embed/item (T=0 bge-m3 Vectorization + LUFS/Acoustic)
// ============================================================================
function inferInitialMoodTags({ title = '', category_slug = '', language = '', surah_number = null }) {
  const tags = new Set();
  const slug = String(category_slug || '').toLowerCase();
  const lower = `${title} ${slug} ${language}`.toLowerCase();

  if (slug === 'quran') {
    tags.add('quran');
    tags.add('tilawat');
    tags.add('calm');
    tags.add('focus');
  }
  if (slug === 'naats' || slug === 'nasheeds') {
    tags.add('naat');
    tags.add('heart-softening');
  }
  if (slug === 'bayans' || slug === 'tafsir-dars') {
    tags.add('tafsir');
    tags.add('lecture');
    tags.add('focus');
  }
  if (slug === 'azkar') {
    tags.add('azkar');
    tags.add('calm');
    tags.add('fajr');
    tags.add('sleep');
  }
  if (surah_number === 18 || lower.includes('kahf')) {
    tags.add('surah-kahf');
    tags.add('jummah');
  }
  if (surah_number === 67 || lower.includes('mulk') || lower.includes('tahajjud') || lower.includes('night')) {
    tags.add('mulk');
    tags.add('night');
    tags.add('sleep');
    tags.add('calm');
  }
  if (surah_number === 36 || lower.includes('yasin') || lower.includes('yaseen') || lower.includes('rahman')) {
    tags.add('heart-softening');
    tags.add('calm');
  }
  if (lower.includes('durood') || lower.includes('salawat') || lower.includes('salam')) {
    tags.add('durood');
    tags.add('jummah');
    tags.add('heart-softening');
  }
  return Array.from(tags);
}

async function authorizeEmbedRequest(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return false;

  if (env.REC_ADMIN_SECRET && bearer === env.REC_ADMIN_SECRET) return true;
  if (env.SUPABASE_SERVICE_ROLE_KEY && bearer === env.SUPABASE_SERVICE_ROLE_KEY) return true;

  const { url, anonKey } = getSupabaseConfig(env);
  try {
    const uRes = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${bearer}` },
    });
    if (!uRes.ok) return false;
    const user = await uRes.json();
    if (!user?.id || !UUID_RE.test(user.id)) return false;

    const cpRes = await sbFetch(env, `creator_profiles?id=eq.${user.id}&select=role,is_verified,is_banned&limit=1`, {
      useService: true,
    });
    const cp = Array.isArray(cpRes.data) ? cpRes.data[0] : null;
    if (!cp || cp.is_banned) return false;
    return cp.role === 'admin' || cp.role === 'super_admin' || Boolean(cp.is_verified);
  } catch {
    return false;
  }
}

export async function handleEmbedItemApi(request, env) {
  if (request.method !== 'POST') return recJson({ error: 'Method not allowed' }, 405);

  const authorized = await authorizeEmbedRequest(request, env);
  if (!authorized) return recJson({ error: 'Unauthorized: server secret or verified creator token required' }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return recJson({ error: 'Invalid JSON body' }, 400);
  }

  const itemId = String(body?.item_id || '').trim();
  if (!UUID_RE.test(itemId)) return recJson({ error: 'Valid UUID item_id is required' }, 400);

  const categorySlug = String(body?.category_slug || '').toLowerCase().trim();
  const itemType = ALLOWED_ITEM_TYPES.has(String(body?.item_type || ''))
    ? String(body.item_type)
    : mapCategoryToItemType(categorySlug, 'lecture');

  const title = String(body?.title || '').trim().slice(0, 240);
  const scholarName = String(body?.scholar_name || body?.reciter_name || '').trim().slice(0, 140);
  const language = String(body?.language || 'Arabic').trim().slice(0, 40);
  const surahNumber = body?.surah_number != null ? clampInt(body.surah_number, 1, 114, null) : null;
  const reciterId = UUID_RE.test(String(body?.reciter_id || '')) ? String(body.reciter_id) : null;
  const audioFingerprint = typeof body?.audio_fingerprint === 'string' ? body.audio_fingerprint.trim().slice(0, 128) : null;

  // Psycho-acoustic metadata (LUFS, True Peak, vocal timbre, hook start)
  const lufs = clampFloat(body?.lufs ?? body?.acoustic_profile?.lufs, -36, -4, -14.0);
  const truePeakDb = clampFloat(body?.true_peak_db ?? body?.acoustic_profile?.true_peak_db, -12, 0, -1.0);
  const hookStartSec = clampInt(body?.hook_start_sec, 0, 3600, 0);
  const acousticEnergy = clampFloat(
    body?.acoustic_energy ?? body?.acoustic_profile?.energy,
    0,
    1,
    categorySlug === 'quran' || categorySlug === 'azkar' ? 0.28 : 0.55
  );
  const acousticCalmness = clampFloat(
    body?.acoustic_calmness ?? body?.acoustic_profile?.calmness,
    0,
    1,
    categorySlug === 'quran' || categorySlug === 'azkar' ? 0.85 : 0.55
  );
  const acousticCadence = clampFloat(body?.acoustic_cadence ?? body?.acoustic_profile?.vocal_cadence, 0, 1, 0.5);

  let transcriptExcerpt = String(body?.transcript_excerpt || '').trim().slice(0, 1500);
  if (!transcriptExcerpt && env.LAWAIH_R2) {
    const r2Key = typeof body?.r2_transcript_key === 'string'
      ? body.r2_transcript_key.replace(/^\/+/, '').slice(0, 240)
      : `lyrics/${itemId}.json`;
    if (r2Key && !r2Key.includes('..')) {
      try {
        const obj = await env.LAWAIH_R2.get(r2Key);
        if (obj) {
          const rawTxt = await obj.text();
          transcriptExcerpt = rawTxt.slice(0, 1500);
        }
      } catch {
        // ignore missing R2 whisper transcript
      }
    }
  }

  const explicitMoods = Array.isArray(body?.mood_tags)
    ? body.mood_tags.map((m) => String(m).toLowerCase().trim()).filter(Boolean)
    : [];
  const moodTags = Array.from(
    new Set([
      ...explicitMoods,
      ...inferInitialMoodTags({ title, category_slug: categorySlug, language, surah_number: surahNumber }),
    ])
  );

  // Upload Quality Guard: check duplicate audio fingerprint
  let uploadQualityFlag = null;
  if (audioFingerprint) {
    const dup = await sbFetch(
      env,
      `item_embeddings?audio_fingerprint=eq.${encodeURIComponent(audioFingerprint)}&item_id=neq.${itemId}&select=item_id&limit=1`,
      { useService: true }
    );
    if (dup.ok && Array.isArray(dup.data) && dup.data.length > 0) {
      uploadQualityFlag = 'duplicate_audio_fingerprint';
    }
  }

  const semanticDocument = [
    `Title: ${title}`,
    scholarName ? `Scholar/Reciter: ${scholarName}` : '',
    categorySlug ? `Category: ${categorySlug}` : '',
    language ? `Language: ${language}` : '',
    surahNumber ? `Surah: ${surahNumber}` : '',
    moodTags.length > 0 ? `Mood & Intent: ${moodTags.join(', ')}` : '',
    transcriptExcerpt ? `Excerpt: ${transcriptExcerpt}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3000);

  if (!env.AI) return recJson({ error: 'Cloudflare Workers AI binding (env.AI) is not configured' }, 503);

  let vector;
  try {
    const aiResp = await env.AI.run('@cf/baai/bge-m3', { text: [semanticDocument] });
    vector = aiResp?.data?.[0];
    if (!Array.isArray(vector) || vector.length !== 1024) {
      return recJson({ error: `Unexpected bge-m3 embedding dimensions: ${vector?.length || 0}` }, 502);
    }
  } catch (err) {
    return recJson({ error: `Workers AI @cf/baai/bge-m3 failed: ${err?.message || 'unknown'}` }, 502);
  }

  const upsertRow = {
    item_id: itemId,
    item_type: itemType,
    embedding: `[${vector.join(',')}]`,
    category_slug: categorySlug || null,
    reciter_id: reciterId,
    language,
    surah_number: surahNumber,
    mood_tags: moodTags,
    lufs,
    true_peak_db: truePeakDb,
    hook_start_sec: hookStartSec,
    acoustic_energy: acousticEnergy,
    acoustic_calmness: acousticCalmness,
    acoustic_cadence: acousticCadence,
    acoustic_profile: {
      lufs,
      true_peak_db: truePeakDb,
      energy: acousticEnergy,
      calmness: acousticCalmness,
      vocal_cadence: acousticCadence,
      reverb_profile: body?.acoustic_profile?.reverb_profile || (categorySlug === 'quran' ? 'masjid_warm' : 'studio_dry'),
    },
    transcript_excerpt: transcriptExcerpt || null,
    audio_fingerprint: audioFingerprint,
    is_ambient: Boolean(body?.is_ambient),
    cold_start_stage: 0,
    upload_quality_flag: uploadQualityFlag,
    updated_at: new Date().toISOString(),
  };

  const res = await sbFetch(env, 'item_embeddings?on_conflict=item_id,item_type', {
    method: 'POST',
    body: [upsertRow],
    useService: true,
    prefer: 'resolution=merge-duplicates,return=minimal',
  });

  if (!res.ok) return recJson({ error: `Failed to store embedding: ${res.error}` }, 502);

  return recJson({
    ok: true,
    item_id: itemId,
    item_type: itemType,
    dimensions: vector.length,
    lufs,
    hook_start_sec: hookStartSec,
    mood_tags: moodTags,
    cold_start_stage: 0,
    upload_quality_flag: uploadQualityFlag,
  });
}

// ============================================================================
// 9B. BATCH EMBEDDING BACKFILL (Cron + Admin POST /api/embed/backfill)
// ============================================================================
export async function runEmbeddingBackfillBatch(env, limit = 50) {
  if (!env?.AI) return { ok: false, reason: 'missing_ai_binding', embedded: 0 };
  if (!env?.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, reason: 'missing_service_key', embedded: 0 };

  const clampedLimit = clampInt(limit, 1, 200, 50);
  const rpcRes = await sbFetch(env, 'rpc/get_unembedded_tracks', {
    method: 'POST',
    body: { p_limit: clampedLimit },
    useService: true,
  });
  if (!rpcRes.ok || !Array.isArray(rpcRes.data)) {
    return { ok: false, reason: rpcRes.error || 'rpc_failed', embedded: 0 };
  }
  const rows = rpcRes.data;
  if (rows.length === 0) {
    return { ok: true, pending: 0, embedded: 0 };
  }

  let embedded = 0;
  let failed = 0;
  const CHUNK_SIZE = 20;

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const docs = chunk.map((r) => {
      const cat = String(r.category_slug || '').toLowerCase();
      const lang = cat === 'quran' ? 'Arabic' : Array.isArray(r.genre_tags) && r.genre_tags[0] ? String(r.genre_tags[0]) : 'Urdu';
      const moods = inferInitialMoodTags({
        title: r.title || '',
        category_slug: cat,
        language: lang,
        surah_number: r.surah_number ?? null,
      });
      return [
        `Title: ${r.title || ''}`,
        r.reciter_name ? `Creator/Scholar: ${r.reciter_name}` : '',
        cat ? `Category: ${cat}` : '',
        r.album_or_collection ? `Collection: ${r.album_or_collection}` : '',
        r.surah_number ? `Surah: ${r.surah_number}` : '',
        `Language: ${lang}`,
        moods.length > 0 ? `Mood & Intent: ${moods.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 2000);
    });

    try {
      const aiResp = await env.AI.run('@cf/baai/bge-m3', { text: docs });
      const vectors = Array.isArray(aiResp?.data) ? aiResp.data : [];
      const upsertRows = [];
      for (let j = 0; j < chunk.length; j += 1) {
        const vec = vectors[j];
        if (!Array.isArray(vec) || vec.length !== 1024) {
          failed += 1;
          continue;
        }
        const r = chunk[j];
        const cat = String(r.category_slug || '').toLowerCase();
        const lang = cat === 'quran' ? 'Arabic' : 'Urdu';
        const moods = inferInitialMoodTags({
          title: r.title || '',
          category_slug: cat,
          language: lang,
          surah_number: r.surah_number ?? null,
        });
        upsertRows.push({
          item_id: r.id,
          item_type: mapCategoryToItemType(cat, 'lecture'),
          embedding: `[${vec.join(',')}]`,
          category_slug: cat || null,
          reciter_id: UUID_RE.test(String(r.reciter_id || '')) ? r.reciter_id : null,
          language: lang,
          surah_number: r.surah_number ?? null,
          mood_tags: moods,
          cold_start_stage: 2,
          updated_at: new Date().toISOString(),
        });
      }
      if (upsertRows.length > 0) {
        const upRes = await sbFetch(env, 'item_embeddings?on_conflict=item_id,item_type', {
          method: 'POST',
          body: upsertRows,
          useService: true,
          prefer: 'resolution=merge-duplicates,return=minimal',
        });
        if (upRes.ok) {
          embedded += upsertRows.length;
        } else {
          failed += upsertRows.length;
        }
      }
    } catch {
      failed += chunk.length;
    }
  }

  return { ok: true, fetched: rows.length, embedded, failed };
}

export async function handleEmbedBackfillApi(request, env) {
  if (request.method !== 'POST') return recJson({ error: 'Method not allowed' }, 405);
  const authorized = await authorizeEmbedRequest(request, env);
  if (!authorized) {
    return recJson({ ok: false, error: 'Unauthorized: server secret or verified creator token required' }, 401);
  }
  const url = new URL(request.url);
  const limit = clampInt(url.searchParams.get('limit'), 1, 200, 60);
  const stats = await runEmbeddingBackfillBatch(env, limit);
  return recJson(stats, stats.ok ? 200 : 502);
}

// ============================================================================
// 10. ROUTE C: POST /api/onboarding/seed-taste & /api/onboarding/import-taste
// ============================================================================
export async function handleSeedTasteApi(request, env) {
  if (request.method !== 'POST') return recJson({ error: 'Method not allowed' }, 405);
  let body;
  try {
    body = await request.json();
  } catch {
    return recJson({ error: 'Invalid JSON body' }, 400);
  }

  const userId = sanitizeUserId(body?.userId || body?.user_id || request.headers.get('X-Lawaih-User'));
  if (!userId) return recJson({ error: 'Valid userId required' }, 400);

  const scholarIds = Array.isArray(body?.scholarIds || body?.scholar_ids)
    ? (body.scholarIds || body.scholar_ids).filter((id) => UUID_RE.test(String(id))).slice(0, 30)
    : [];
  const languages = Array.isArray(body?.languages)
    ? body.languages.map((l) => String(l).trim().slice(0, 32)).filter(Boolean).slice(0, 10)
    : [];
  const intents = Array.isArray(body?.intents)
    ? body.intents.map((i) => String(i).toLowerCase().trim().slice(0, 32)).filter(Boolean).slice(0, 12)
    : [];

  const rpc = await sbFetch(env, 'rpc/seed_user_taste_from_onboarding', {
    method: 'POST',
    body: {
      p_user_id: userId,
      p_scholar_ids: scholarIds,
      p_languages: languages,
      p_intents: intents,
    },
    useService: true,
  });

  return recJson({
    ok: true,
    seededInDb: rpc.ok,
    scholarCount: scholarIds.length,
    languages,
    intents,
  });
}

export async function handleImportTasteApi(request, env) {
  if (request.method !== 'POST') return recJson({ error: 'Method not allowed' }, 405);
  let body;
  try {
    body = await request.json();
  } catch {
    return recJson({ error: 'Invalid JSON body' }, 400);
  }

  const rawInput = String(body?.rawInput || body?.input || '').trim().slice(0, 2000);
  if (!rawInput) return recJson({ error: 'Paste a Spotify/YouTube link or scholar/reciter names' }, 400);

  // SSRF-safe local URL/text token extraction — NEVER performs outbound HTTP fetches on user URLs
  const cleanedTokens = rawInput
    .replace(/https?:\/\/[^\s]+/gi, (m) => {
      try {
        const u = new URL(m);
        return ` ${u.pathname.replace(/[/_-]+/g, ' ')} ${u.searchParams.get('list') || ''} ${u.searchParams.get('q') || ''} `;
      } catch {
        return ' ';
      }
    })
    .split(/[\n,;|]+/)
    .map((line) => line.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 3)
    .slice(0, 20);

  const recitersRes = await sbFetch(env, 'reciters?is_verified_sunni=eq.true&select=id,name,slug,avatar_url&limit=400');
  const allReciters = Array.isArray(recitersRes.data) ? recitersRes.data : [];

  const matchedReciters = [];
  const seenRecIds = new Set();

  for (const token of cleanedTokens) {
    const lower = token.toLowerCase();
    const words = lower.split(/\s+/).filter((w) => w.length >= 3);
    for (const r of allReciters) {
      if (seenRecIds.has(r.id)) continue;
      const rName = String(r.name || '').toLowerCase();
      const rSlug = String(r.slug || '').toLowerCase();
      const hit =
        rName.includes(lower) ||
        rSlug.includes(lower.replace(/\s+/g, '-')) ||
        (words.length >= 2 && words.every((w) => rName.includes(w)));
      if (hit) {
        seenRecIds.add(r.id);
        matchedReciters.push(r);
      }
    }
  }

  let starterTracks = [];
  if (matchedReciters.length > 0) {
    const idList = matchedReciters.slice(0, 8).map((r) => r.id).join(',');
    const trRes = await sbFetch(
      env,
      `public_verified_tracks?reciter_id=in.(${idList})&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,category_slug,category_name,surah_number,audio_320k_url,audio_64k_url,cover_url,duration_sec,is_live_stream,is_featured,genre_tags,album_or_collection&limit=16`
    );
    if (Array.isArray(trRes.data)) starterTracks = trRes.data;
  }

  return recJson({
    ok: true,
    matchedScholars: matchedReciters.slice(0, 12),
    starterTracks,
    extractedTokens: cleanedTokens,
    message:
      matchedReciters.length > 0
        ? `Matched ${matchedReciters.length} verified Sunni voices and ${starterTracks.length} starter tracks.`
        : 'No direct scholar match found — try typing scholar names like "Mishary", "Owais Raza Qadri", or "Saqib Raza".',
  });
}

// ============================================================================
// 11. SHARED 8-RETRIEVER CANDIDATE FETCH & L1/L2 SCORING HELPER
// ============================================================================
async function fetchScoredTracksForUser(env, { userId, seedTrackId = null, localHour, dayOfWeek, activeMood = '', limit = 60 }) {
  let profile = null;
  let rawCandidates = [];

  if (userId && userId !== 'anon_guest') {
    const [pRes, cRes] = await Promise.all([
      sbFetch(
        env,
        `user_taste_profiles?user_id=eq.${encodeURIComponent(userId)}&select=user_id,favorite_reciter_ids,preferred_languages,onboarding_intents,skip_guard_remaining,rapid_skip_streak,format_calibration_ratios,temporal_prefs&limit=1`,
        { useService: true }
      ),
      sbFetch(env, 'rpc/fanout_candidates_v2', {
        method: 'POST',
        body: {
          p_user_id: userId,
          p_seed_item_id: UUID_RE.test(String(seedTrackId || '')) ? seedTrackId : null,
          p_local_hour: localHour,
          p_day_of_week: dayOfWeek,
          p_beta: 0.35,
          p_limit: Math.min(200, limit * 2),
        },
        useService: true,
      }),
    ]);

    if (pRes.ok && Array.isArray(pRes.data) && pRes.data[0]) profile = pRes.data[0];
    if (cRes.ok && Array.isArray(cRes.data)) rawCandidates = cRes.data;
  }

  // Hydrate full track metadata from public_verified_tracks
  let trackRows = [];
  if (rawCandidates.length > 0) {
    const ids = rawCandidates.map((c) => c.item_id).filter((id) => UUID_RE.test(String(id))).slice(0, 120);
    if (ids.length > 0) {
      const trRes = await sbFetch(
        env,
        `public_verified_tracks?id=in.(${ids.join(',')})&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,category_slug,category_name,surah_number,quran_com_reciter_id,audio_320k_url,audio_64k_url,cover_url,duration_sec,is_live_stream,is_featured,genre_tags,album_or_collection&limit=120`
      );
      if (Array.isArray(trRes.data)) trackRows = trRes.data;
    }
  }

  // Graceful cold catalog fallback if item_embeddings is not yet populated
  if (trackRows.length < 15) {
    const fallbackRes = await sbFetch(
      env,
      'public_verified_tracks?select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,category_slug,category_name,surah_number,quran_com_reciter_id,audio_320k_url,audio_64k_url,cover_url,duration_sec,is_live_stream,is_featured,genre_tags,album_or_collection&order=is_featured.desc,created_at.desc&limit=120'
    );
    const seen = new Set(trackRows.map((t) => t.id));
    if (Array.isArray(fallbackRes.data)) {
      for (const row of fallbackRes.data) {
        if (!seen.has(row.id)) {
          seen.add(row.id);
          trackRows.push(row);
        }
      }
    }
  }

  const candById = new Map(rawCandidates.map((c) => [c.item_id, c]));
  const scoredCandidates = trackRows.map((tr) => {
    const c = candById.get(tr.id) || {};
    const inferredTags = Array.isArray(c.mood_tags) && c.mood_tags.length > 0
      ? c.mood_tags
      : inferInitialMoodTags({
          title: tr.title,
          category_slug: tr.category_slug,
          surah_number: tr.surah_number,
        });

    const enriched = {
      item_id: tr.id,
      item_type: c.item_type || mapCategoryToItemType(tr.category_slug, 'lecture'),
      category_slug: tr.category_slug,
      reciter_id: tr.reciter_id,
      language: c.language || 'Arabic',
      surah_number: tr.surah_number,
      mood_tags: inferredTags,
      lufs: c.lufs ?? -14.0,
      hook_start_sec: c.hook_start_sec ?? 0,
      acoustic_energy: c.acoustic_energy ?? (tr.category_slug === 'quran' ? 0.28 : 0.55),
      acoustic_calmness: c.acoustic_calmness ?? (tr.category_slug === 'quran' ? 0.85 : 0.55),
      cold_start_stage: c.cold_start_stage ?? 3,
      cosine_sim: c.cosine_sim ?? (profile?.favorite_reciter_ids?.includes(tr.reciter_id) ? 0.82 : 0.58),
      graph_affinity: c.graph_affinity ?? 0,
      acoustic_sim: c.acoustic_sim ?? 0,
      velocity_zscore: c.velocity_zscore ?? 0,
      candidate_source: c.candidate_source || 'catalog_fallback',
      is_cold_start_candidate: Boolean(c.is_cold_start_candidate),
      expected_completion_rate: c.expected_completion_rate ?? 0.62,
      early_skip_rate_30s: c.early_skip_rate_30s ?? 0.08,
      save_rate: c.save_rate ?? 0.06,
      playlist_add_rate: c.playlist_add_rate ?? 0.03,
      share_rate: c.share_rate ?? 0.01,
      rewind_rate: c.rewind_rate ?? 0.02,
      streams_per_listener: c.streams_per_listener ?? 1.4,
      global_plays: c.global_plays ?? 20,
      ignored_impressions: c.ignored_impressions ?? 0,
      user_repeat_count: c.user_repeat_count ?? 0,
      days_since_last_played: c.days_since_last_played ?? null,
      track: {
        ...tr,
        lufs: c.lufs ?? -14.0,
        hook_start_sec: c.hook_start_sec ?? 0,
      },
    };

    enriched._nostalgia_boost = computeNostalgiaBoost(enriched.user_repeat_count, enriched.days_since_last_played);
    enriched._score = scoreCandidateMultiObjective(enriched, { localHour, dayOfWeek, activeMood });
    return enriched;
  });

  // L1 Pre-Ranker: keep top 80 candidates cleanly inside Worker CPU budget
  scoredCandidates.sort((a, b) => b._score - a._score);
  return { profile, scoredCandidates: scoredCandidates.slice(0, 80) };
}

// ============================================================================
// 12. ROUTE D: GET /api/feed/home (Shelf Bandit + 8-Retriever + Mirror Titles)
// ============================================================================
export async function handleHomeFeedApi(request, env, ctx) {
  const url = new URL(request.url);
  const userId = sanitizeUserId(url.searchParams.get('userId') || request.headers.get('X-Lawaih-User')) || 'anon_guest';
  const localHour = clampInt(url.searchParams.get('localHour'), 0, 23, new Date().getUTCHours());
  const dayOfWeek = clampInt(url.searchParams.get('dayOfWeek'), 0, 6, new Date().getUTCDay());
  const activeMood = String(url.searchParams.get('mood') || '').toLowerCase().trim().slice(0, 32);
  const device = String(url.searchParams.get('device') || 'web').toLowerCase().trim().slice(0, 16);

  const temporalContext = resolveIslamicTemporalContext(localHour, dayOfWeek);
  const [{ profile, scoredCandidates }, banditRes] = await Promise.all([
    fetchScoredTracksForUser(env, { userId, localHour, dayOfWeek, activeMood, limit: 60 }),
    sbFetch(
      env,
      `shelf_bandit_stats?time_bucket=eq.${encodeURIComponent(temporalContext.slot)}&device_type=eq.${encodeURIComponent(device)}&select=shelf_id,alpha,beta&limit=20`,
      { useService: true }
    ),
  ]);

  const reranked = spddRerankSlate(scoredCandidates, {
    limit: 24,
    favoriteReciterIds: profile?.favorite_reciter_ids || [],
    skipGuardRemaining: profile?.skip_guard_remaining || 0,
    exitRescueTriggered: (profile?.rapid_skip_streak || 0) >= 2,
    formatCalibrationRatios: profile?.format_calibration_ratios || null,
    explorationRate: 0.08,
  });

  const topReciterName = reranked[0]?.track?.reciter_name || '';
  const mirrorTitle = buildMirrorShelfTitle({
    temporalSlot: temporalContext.slot,
    activeMood,
    topReciterName,
    languages: profile?.preferred_languages || [],
  });

  // Thompson Sampling Shelf Order
  const candidateShelfOrder = ['temporalShelf', 'quickPicks', 'dailyMix', 'reflectionClips', 'weeklyNoor'];
  const shelfOrder = rankShelvesWithThompsonSampling(
    candidateShelfOrder,
    banditRes.ok && Array.isArray(banditRes.data) ? banditRes.data : []
  );

  const temporalItems = reranked
    .filter((x) => !activeMood ? temporalContext.preferredCategories.includes(x.category_slug) : true)
    .slice(0, 12);

  const clipCandidates = reranked.slice(0, 8).map((x) => ({
    trackId: x.item_id,
    title: x.track.title,
    reciterName: x.track.reciter_name,
    categorySlug: x.category_slug,
    hookStartSec: x.hook_start_sec || 0,
    framingReason: x._framing_reason,
  }));

  if (ctx?.waitUntil && userId !== 'anon_guest' && reranked.length > 0 && env.SUPABASE_SERVICE_ROLE_KEY) {
    ctx.waitUntil(
      sbFetch(env, 'impression_logs', {
        method: 'POST',
        body: reranked.slice(0, 12).map((item, idx) => ({
          user_id: userId,
          item_id: item.item_id,
          item_type: item.item_type,
          surface: 'home_shelf',
          shelf_id: activeMood ? `mood_${activeMood}` : temporalContext.slot,
          position: idx,
          logging_propensity: item._logging_propensity || 1.0,
          is_exploration: Boolean(item._is_exploration),
          clicked: false,
        })),
        useService: true,
        prefer: 'return=minimal',
      })
    );
  }

  return recJson(
    {
      ok: true,
      temporalContext: {
        ...temporalContext,
        shelfTitle: mirrorTitle,
      },
      activeMood: activeMood || null,
      skipGuardRemaining: profile?.skip_guard_remaining || 0,
      shelfOrder,
      shelves: {
        temporalShelf: temporalItems.map((x) =>
          withCanonicalCreatorFields({
            ...x.track,
            _framingReason: x._framing_reason,
          })
        ),
        quickPicks: reranked.slice(0, 8).map((x) => withCanonicalCreatorFields(x.track)),
        dailyMix: reranked.slice(0, 15).map((x) =>
          withCanonicalCreatorFields({
            ...x.track,
            _recMeta: {
              score: x._score,
              source: x.candidate_source,
              slotReason: x._slot_reason,
              framingReason: x._framing_reason,
              isExploration: x._is_exploration,
              loggingPropensity: x._logging_propensity,
              lufs: x.lufs,
              hookStartSec: x.hook_start_sec,
            },
          })
        ),
        reflectionClips: clipCandidates,
        weeklyNoor: reranked
          .filter((x) => x._slot_reason !== 'familiar_affinity' || x.cold_start_stage >= 3)
          .slice(0, 10)
          .map((x) =>
            withCanonicalCreatorFields({ ...x.track, _framingReason: x._framing_reason })
          ),
      },
    },
    200,
    30
  );
}

// ============================================================================
// 13. ROUTE E: GET /api/queue/autoplay (Infinite Lean-Back + Exit-Rescue)
// ============================================================================
export async function handleAutoplayQueueApi(request, env, ctx) {
  const url = new URL(request.url);
  const seedTrackId = String(url.searchParams.get('seedTrackId') || '').trim();
  const userId = sanitizeUserId(url.searchParams.get('userId') || request.headers.get('X-Lawaih-User')) || 'anon_guest';
  const localHour = clampInt(url.searchParams.get('localHour'), 0, 23, new Date().getUTCHours());
  const dayOfWeek = clampInt(url.searchParams.get('dayOfWeek'), 0, 6, new Date().getUTCDay());
  const activeMood = String(url.searchParams.get('mood') || '').toLowerCase().trim().slice(0, 32);
  const clientSkipGuard = clampInt(url.searchParams.get('skipGuard'), 0, 5, 0);
  const exitRescueParam = url.searchParams.get('exitRescue') === '1' || url.searchParams.get('exitRescue') === 'true';
  const limit = clampInt(url.searchParams.get('limit'), 3, 20, 10);

  const excludeSet = new Set(
    String(url.searchParams.get('excludeIds') || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => UUID_RE.test(s))
      .slice(0, 50)
  );
  if (UUID_RE.test(seedTrackId)) excludeSet.add(seedTrackId);

  let seedTrack = null;
  if (UUID_RE.test(seedTrackId)) {
    const sRes = await sbFetch(
      env,
      `public_verified_tracks?id=eq.${seedTrackId}&select=id,title,category_slug,reciter_id,surah_number,quran_com_reciter_id&limit=1`
    );
    seedTrack = Array.isArray(sRes.data) ? sRes.data[0] : null;
  }

  // Sequential Surah Autoplay Continuity (unless Exit-Rescue fired)
  if (!exitRescueParam && seedTrack?.category_slug === 'quran' && seedTrack.surah_number && seedTrack.reciter_id) {
    const nextSurahRes = await sbFetch(
      env,
      `public_verified_tracks?category_slug=eq.quran&reciter_id=eq.${seedTrack.reciter_id}&surah_number=gt.${seedTrack.surah_number}&order=surah_number.asc&limit=${limit}&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,category_slug,category_name,surah_number,quran_com_reciter_id,audio_320k_url,audio_64k_url,cover_url,duration_sec,is_live_stream,is_featured,genre_tags,album_or_collection`
    );
    if (Array.isArray(nextSurahRes.data) && nextSurahRes.data.length > 0) {
      return recJson({
        ok: true,
        mode: 'sequential_surah_continuity',
        skipGuardActive: false,
        exitRescueActive: false,
        tracks: nextSurahRes.data.map(withCanonicalCreatorFields),
      });
    }
  }

  const { profile, scoredCandidates } = await fetchScoredTracksForUser(env, {
    userId,
    seedTrackId,
    localHour,
    dayOfWeek,
    activeMood,
    limit: 60,
  });

  const filtered = scoredCandidates.filter((c) => !excludeSet.has(c.item_id));
  const exitRescueActive = exitRescueParam || (Number(profile?.rapid_skip_streak) || 0) >= 2;
  const effectiveSkipGuard = exitRescueActive
    ? 3
    : Math.max(clientSkipGuard, Number(profile?.skip_guard_remaining) || 0);

  if (seedTrack?.category_slug && !activeMood && !exitRescueActive) {
    for (const c of filtered) {
      if (c.category_slug === seedTrack.category_slug) c._score += 0.75;
    }
  }

  const slate = spddRerankSlate(filtered, {
    limit,
    favoriteReciterIds: [
      ...(profile?.favorite_reciter_ids || []),
      ...(seedTrack?.reciter_id ? [seedTrack.reciter_id] : []),
    ],
    skipGuardRemaining: effectiveSkipGuard,
    exitRescueTriggered: exitRescueActive,
    formatCalibrationRatios: profile?.format_calibration_ratios || null,
    lastPlayedTitle: seedTrack?.title || '',
    isSequentialSurah: false,
    explorationRate: effectiveSkipGuard > 0 ? 0 : 0.08,
  });

  if (ctx?.waitUntil && userId !== 'anon_guest' && slate.length > 0 && env.SUPABASE_SERVICE_ROLE_KEY) {
    ctx.waitUntil(
      sbFetch(env, 'impression_logs', {
        method: 'POST',
        body: slate.map((item, idx) => ({
          user_id: userId,
          item_id: item.item_id,
          item_type: item.item_type,
          surface: 'autoplay',
          shelf_id: seedTrack?.category_slug || 'autoplay',
          position: idx,
          logging_propensity: item._logging_propensity || 1.0,
          is_exploration: Boolean(item._is_exploration),
          clicked: false,
        })),
        useService: true,
        prefer: 'return=minimal',
      })
    );
  }

  return recJson({
    ok: true,
    mode: exitRescueActive
      ? 'exit_rescue_comfort_anchor'
      : effectiveSkipGuard > 0
      ? 'spdd_skip_guard_comfort'
      : 'spdd_emotional_wave_v2',
    skipGuardActive: effectiveSkipGuard > 0,
    exitRescueActive,
    skipGuardSlots: Math.min(3, effectiveSkipGuard),
    tracks: slate.map((s) =>
      withCanonicalCreatorFields({
        ...s.track,
        _recMeta: {
          score: s._score,
          slotReason: s._slot_reason,
          framingReason: s._framing_reason,
          isExploration: s._is_exploration,
          loggingPropensity: s._logging_propensity,
          candidateSource: s.candidate_source,
          lufs: s.lufs,
          hookStartSec: s.hook_start_sec,
        },
      })
    ),
  });
}

// ============================================================================
// 14. ROUTE F: GET /api/search (Triple-Hybrid Personalized Search)
//     pg_trgm typo/transliteration + bge-m3 semantic + long_term_vector rerank
// ============================================================================
export async function handleHybridSearchApi(request, env) {
  const url = new URL(request.url);
  const query = String(url.searchParams.get('q') || '').trim().slice(0, 160);
  const userId = sanitizeUserId(url.searchParams.get('userId') || request.headers.get('X-Lawaih-User'));
  const limit = clampInt(url.searchParams.get('limit'), 5, 40, 20);

  if (!query) return recJson({ ok: true, query: '', tracks: [], mode: 'empty' });

  // 1. Optional Workers AI bge-m3 query embedding for semantic intent queries
  let queryVecStr = null;
  if (env.AI && query.length >= 3) {
    try {
      const aiResp = await env.AI.run('@cf/baai/bge-m3', { text: [query] });
      const vec = aiResp?.data?.[0];
      if (Array.isArray(vec) && vec.length === 1024) {
        queryVecStr = `[${vec.join(',')}]`;
      }
    } catch {
      // degrade gracefully to lexical trigram search
    }
  }

  // 2. Call Supabase Triple-Hybrid Personalized Search RPC
  const rpcRes = await sbFetch(env, 'rpc/hybrid_search_personalized', {
    method: 'POST',
    body: {
      p_query: query,
      p_query_embedding: queryVecStr,
      p_user_id: userId,
      p_limit: limit,
    },
    useService: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
  });

  if (rpcRes.ok && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
    const ids = rpcRes.data.map((r) => r.item_id).filter((id) => UUID_RE.test(String(id)));
    const trRes = await sbFetch(
      env,
      `public_verified_tracks?id=in.(${ids.join(',')})&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,category_slug,category_name,surah_number,quran_com_reciter_id,audio_320k_url,audio_64k_url,cover_url,duration_sec,is_live_stream,is_featured,genre_tags,album_or_collection&limit=${limit}`
    );
    const byId = new Map((Array.isArray(trRes.data) ? trRes.data : []).map((t) => [t.id, t]));
    const ordered = rpcRes.data
      .map((r) => {
        const tr = byId.get(r.item_id);
        if (!tr) return null;
        return withCanonicalCreatorFields({
          ...tr,
          _searchMeta: {
            lexicalScore: r.lexical_score,
            semanticScore: r.semantic_score,
            personalScore: r.personal_score,
            combinedScore: r.combined_score,
          },
        });
      })
      .filter(Boolean);

    return recJson(
      {
        ok: true,
        query,
        mode: queryVecStr ? 'triple_hybrid_vector_trgm_personal' : 'lexical_trgm_personal',
        tracks: ordered,
      },
      200,
      15
    );
  }

  // 3. Safe parameterized fallback against public_verified_tracks
  const cleanPattern = query.replace(/[%_,()]/g, ' ').trim();
  const fallbackRes = await sbFetch(
    env,
    `public_verified_tracks?or=(title.ilike.*${encodeURIComponent(cleanPattern)}*,reciter_name.ilike.*${encodeURIComponent(cleanPattern)}*)&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,category_slug,category_name,surah_number,quran_com_reciter_id,audio_320k_url,audio_64k_url,cover_url,duration_sec,is_live_stream,is_featured,genre_tags,album_or_collection&limit=${limit}`
  );

  return recJson(
    {
      ok: true,
      query,
      mode: 'lexical_fallback',
      tracks: (Array.isArray(fallbackRes.data) ? fallbackRes.data : []).map(withCanonicalCreatorFields),
    },
    200,
    15
  );
}

// ============================================================================
// 15. ROUTE G: GET /api/feed/trending-now (Seeded 3x4 Trending Now Slate)
// ============================================================================
function fnvSeedHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

const TRENDING_GARBAGE_TITLE_RE =
  /^(?:n\d+|t\d+|track\s*\d+|audio\s*\d+|test(?:\s*\d*)?|sample(?:\s*\d*)?|untitled(?:\s*\d*)?|clip\s*\d+|file\s*\d+|rec\s*\d+|new\s*recording.*)$/i;
const TRENDING_GARBAGE_SCHOLAR_RE = /^(?:greentech|test|unknown|admin|demo|sample)$/i;
const TRENDING_QUARANTINE_RE =
  /(watan\s+ki\s+mitti\s+gawah\s+rehna|top\s+\d+\s+poetry\s+you\s+must\s+read|milli\s+naghma|national\s+anthem|dj\s+remix|bollywood|qawali\s+music)/i;

const MUSHAF_CURATED_COVERS = [
  '/categories/quran-tilawat.jpg',
  '/categories/haramain-hajj.jpg',
  '/categories/madinah-courtyard.jpg',
  '/categories/tafsir-manuscript.jpg',
  '/categories/azan-minaret.jpg',
  '/categories/aulia-architecture.jpg',
  '/categories/islamic-arch.jpg',
  '/categories/namaz-prayer.jpg',
];

function classifyTrendingBucket(t) {
  const hay = `${t.category_slug || ''} ${t.category_name || ''} ${t.album_or_collection || ''}`.toLowerCase();
  if (/\b(naat|naats|nasheed|nasheeds|hamd|manqabat|salam|milad)\b/.test(hay)) return 'naat';
  if (/\b(quran|tilawat|surah|mushaf|tajwid)\b/.test(hay)) return 'quran';
  if (/\b(bayan|bayans|seerah|tafsir|dars|fiqh|fiqah|lecture|khutbah|azkar|dua)\b/.test(hay)) return 'bayan';
  return 'bayan';
}

export async function handleTrendingNowApi(request, env) {
  const url = new URL(request.url);
  const actorId =
    sanitizeUserId(
      url.searchParams.get('actor_id') ||
        url.searchParams.get('userId') ||
        request.headers.get('X-Lawaih-Actor') ||
        request.headers.get('X-Lawaih-User')
    ) || 'anon_guest';
  const seed = String(url.searchParams.get('seed') || Date.now()).slice(0, 64);
  const limit = clampInt(url.searchParams.get('limit'), 12, 36, 36);
  const isFriday = new Date().getUTCDay() === 5;

  const [trRes, chartRes, profRes] = await Promise.all([
    sbFetch(
      env,
      'public_verified_tracks?select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,category_id,category_slug,category_name,surah_number,quran_com_reciter_id,audio_320k_url,audio_64k_url,cover_url,duration_sec,is_live_stream,is_featured,genre_tags,album_or_collection,created_at&order=is_featured.desc,created_at.desc&limit=240'
    ),
    sbFetch(
      env,
      'chart_snapshots?chart_key=eq.weekly:GLOBAL:track&select=entity_id,plays_count,score&order=rank.asc&limit=100'
    ),
    actorId && actorId !== 'anon_guest'
      ? sbFetch(
          env,
          `user_taste_profiles?user_id=eq.${encodeURIComponent(actorId)}&select=favorite_reciter_ids,preferred_languages&limit=1`,
          { useService: Boolean(env.SUPABASE_SERVICE_ROLE_KEY) }
        )
      : Promise.resolve({ ok: false, data: null }),
  ]);

  const rawTracks = Array.isArray(trRes.data) ? trRes.data : [];
  const chartMap = new Map(
    (Array.isArray(chartRes.data) ? chartRes.data : []).map((c) => [c.entity_id, c])
  );
  const profile = profRes.ok && Array.isArray(profRes.data) ? profRes.data[0] : null;
  const favReciters = new Set(profile?.favorite_reciter_ids || []);
  const prefLangs = new Set((profile?.preferred_languages || []).map((l) => String(l).toLowerCase()));

  const clean = rawTracks.filter((t) => {
    if (!t || !t.id || t.is_live_stream) return false;
    const title = String(t.title || '').trim();
    if (title.length <= 3) return false;
    if (TRENDING_GARBAGE_TITLE_RE.test(title) || TRENDING_QUARANTINE_RE.test(title)) return false;
    const recName = String(t.reciter_name || '').trim();
    if (recName && TRENDING_GARBAGE_SCHOLAR_RE.test(recName)) return false;
    return Boolean(t.audio_64k_url || t.audio_320k_url);
  });

  const scored = clean.map((t, idx) => {
    const snap = chartMap.get(t.id);
    const playCount = Number(snap?.plays_count) || (t.is_featured ? Math.max(400, 4800 - idx * 24) : 0);
    const popNorm = Math.log1p(Math.max(0, playCount)) / Math.log1p(10000);
    const prefBoost =
      (favReciters.has(t.reciter_id) ? 0.35 : 0) +
      (Array.isArray(t.genre_tags) && t.genre_tags.some((g) => prefLangs.has(String(g).toLowerCase()))
        ? 0.15
        : 0);
    const featuredBoost = t.is_featured ? 0.25 : 0;
    const artBoost = t.cover_url || t.reciter_avatar_url ? 0.15 : 0;
    const fridayKahfBoost =
      isFriday && (t.surah_number === 18 || /\b(al[-\s]?kahf|kahf)\b/i.test(t.title || ''))
        ? 1.5
        : 0;
    const jitter = fnvSeedHash(`${seed}:${t.id}`) * 0.42;
    return {
      track: { ...t, play_count: playCount || undefined },
      bucket: classifyTrendingBucket(t),
      score: popNorm + prefBoost + featuredBoost + artBoost + fridayKahfBoost + jitter,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const buckets = {
    naat: scored.filter((s) => s.bucket === 'naat').map((s) => s.track),
    bayan: scored.filter((s) => s.bucket === 'bayan').map((s) => s.track),
    quran: scored.filter((s) => s.bucket === 'quran').map((s) => s.track),
  };

  // Weighted 12-slot pattern: 6 Naats (50%) / 3 Bayans (25%) / 3 Quran (25%) interleaved
  const SLOT_PATTERN = [
    'naat', 'bayan', 'naat', 'quran',
    'naat', 'bayan', 'naat', 'quran',
    'naat', 'bayan', 'naat', 'quran',
  ];

  const selected = [];
  const usedIds = new Set();
  const reciterCounts = new Map();

  const pickFromBucket = (bucketName, prevReciterId) => {
    const arr = buckets[bucketName];
    for (let i = 0; i < arr.length; i += 1) {
      const cand = arr[i];
      if (usedIds.has(cand.id)) continue;
      if ((reciterCounts.get(cand.reciter_id) || 0) >= 2) continue;
      if (prevReciterId && cand.reciter_id === prevReciterId) continue;
      arr.splice(i, 1);
      return cand;
    }
    return null;
  };

  while (selected.length < limit) {
    const slotBucket = SLOT_PATTERN[selected.length % SLOT_PATTERN.length];
    const prevReciterId = selected.length > 0 ? selected[selected.length - 1].reciter_id : null;
    const order = [slotBucket, ...['naat', 'bayan', 'quran'].filter((b) => b !== slotBucket)];
    let picked = null;
    for (const bName of order) {
      picked = pickFromBucket(bName, prevReciterId);
      if (picked) break;
    }
    if (!picked) {
      // Relax adjacent reciter constraint if buckets are nearly exhausted
      for (const bName of order) {
        const arr = buckets[bName];
        const idx = arr.findIndex((c) => !usedIds.has(c.id));
        if (idx >= 0) {
          picked = arr.splice(idx, 1)[0];
          break;
        }
      }
    }
    if (!picked) break;
    usedIds.add(picked.id);
    selected.push(picked);
    reciterCounts.set(picked.reciter_id, (reciterCounts.get(picked.reciter_id) || 0) + 1);
  }

  return recJson({
    ok: true,
    seed,
    ratio: '6_naat_3_bayan_3_quran',
    tracks: selected.map(withCanonicalCreatorFields),
  });
}
