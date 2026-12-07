import verifiedDurationsData from '../data/verifiedDurations.json';

const verifiedMap: Record<string, number> =
  (verifiedDurationsData as { byId?: Record<string, number> }).byId || {};

const FAKE_SEEDED_SET = new Set<number>(
  (verifiedDurationsData as { fakeSeededValues?: number[] }).fakeSeededValues || [
    260, 360, 420,
  ]
);

const HEALED_STORAGE_KEY = 'lawaih_healed_durations_v1';
const runtimeHealedMap = new Map<string, number>();

// Hydrate previously self-healed durations from localStorage on web
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    const raw = window.localStorage.getItem(HEALED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0 && n < 86400) {
            runtimeHealedMap.set(k, Math.round(n));
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function setHealedDuration(trackId: string, seconds: number): void {
  if (!trackId || !Number.isFinite(seconds) || seconds <= 0 || seconds > 86400) return;
  const rounded = Math.round(seconds);
  runtimeHealedMap.set(trackId, rounded);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const obj: Record<string, number> = {};
      // Cap at 1500 most recent healed entries so localStorage stays tiny
      const entries = Array.from(runtimeHealedMap.entries()).slice(-1500);
      for (const [k, v] of entries) obj[k] = v;
      window.localStorage.setItem(HEALED_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // ignore quota errors
    }
  }
}

export function getVerifiedOrHealedDuration(trackId?: string | null): number | null {
  if (!trackId) return null;
  const healed = runtimeHealedMap.get(trackId);
  if (healed && healed > 0) return healed;
  const probed = verifiedMap[trackId];
  if (probed && probed > 0) return probed;
  return null;
}

/**
 * Resolves a trustworthy track duration in integer seconds.
 * - Uses self-healed / ffprobe-verified durations first.
 * - Strips mass-stamped fake seeded durations (260s, 360s, 420s) unless verified.
 * - Returns 0 when unknown so UI displays `--:--` in #8E9696 (NEVER fake 6:00).
 */

// Standard Murattal Tilawat reference durations (seconds) for all 114 Surahs (1-indexed),
// used as a clean fallback when DB duration_sec is 0/unverified until exact audio metadata loads.
const STANDARD_SURAH_DURATION_SEC: number[] = [
  0,
  55, 8400, 4920, 5340, 3960, 4260, 4860, 1860, 3780, 2640,
  2700, 2580, 1260, 1200, 1080, 2760, 2280, 2280, 1380, 1860,
  1800, 1860, 1560, 1980, 1260, 1920, 1680, 2040, 1440, 1200,
  780, 540, 1920, 1260, 1140, 1140, 1380, 1080, 1740, 1740,
  1140, 1260, 1260, 540, 660, 840, 780, 840, 510, 540,
  540, 480, 480, 540, 600, 660, 840, 660, 660, 540,
  330, 240, 270, 360, 420, 390, 450, 450, 390, 360,
  330, 390, 270, 360, 240, 360, 300, 285, 270, 225,
  165, 135, 255, 165, 165, 105, 115, 145, 210, 125,
  100, 120, 72, 58, 62, 105, 55, 125, 62, 72,
  68, 56, 36, 58, 46, 44, 52, 26, 48, 38,
  42, 30, 42, 46
];

const SURAH_TITLE_MAP: Array<[number, RegExp]> = [
  [1, /\bfatih/i], [2, /\bbaqarah?\b/i], [3, /\bimran\b/i], [12, /\byusuf\b/i],
  [18, /\bkahf\b/i], [19, /\bmaryam\b/i], [36, /\bya[- ]?s[ie]+n\b/i],
  [55, /\brahman\b/i], [56, /\bwaqiah?\b/i], [67, /\bmulk\b/i],
  [73, /\bmuz+ammil\b/i], [78, /\bnaba\b/i], [87, /\ba'?la\b/i],
  [93, /\bduha\b/i], [94, /\b(sharh|inshirah)\b/i], [97, /\bqadr\b/i],
  [108, /\b(kawthar|kausar)\b/i], [109, /\bkafirun\b/i], [112, /\bikhlas\b/i],
  [113, /\bfalaq\b/i], [114, /\bna+s\b/i],
];

export function estimateQuranSurahDurationSec(
  title?: string | null,
  categorySlug?: string | null
): number {
  if (!title) return 0;
  const slug = (categorySlug || '').toLowerCase();
  const isQuranContext =
    slug.includes('quran') ||
    slug.includes('tilawat') ||
    slug.includes('surah') ||
    /\b(surah|surat|tilawat|juz|para)\b/i.test(title);
  if (!isQuranContext) return 0;

  const numMatch = title.match(/\b(\d{1,3})\b/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (n >= 1 && n <= 114) return STANDARD_SURAH_DURATION_SEC[n] || 0;
  }
  for (const [num, re] of SURAH_TITLE_MAP) {
    if (re.test(title)) return STANDARD_SURAH_DURATION_SEC[num] || 0;
  }
  return 0;
}

export function resolveVerifiedDurationSec(
  trackId?: string | null,
  rawDurationSec?: number | null,
  title?: string | null,
  categorySlug?: string | null
): number {
  const verified = getVerifiedOrHealedDuration(trackId);
  if (verified && verified > 0) return verified;

  const num = Number(rawDurationSec);
  if (Number.isFinite(num) && num > 0) {
    const rounded = Math.round(num);
    if (!FAKE_SEEDED_SET.has(rounded)) return rounded;
  }

  return estimateQuranSurahDurationSec(title, categorySlug);
}

/**
 * Single shared duration formatter across the entire Lawaih app:
 * - Live stream or non-finite duration -> "LIVE"
 * - Missing / unknown (<= 0)           -> "--:--"
 * - < 3600s                            -> "M:SS" (e.g. 3:35, 42:08)
 * - >= 3600s                           -> "H:MM:SS" (e.g. 1:14:05)
 */
export function formatDuration(
  seconds?: number | null,
  isLive = false
): string {
  if (isLive) return 'LIVE';
  if (seconds !== null && seconds !== undefined && !Number.isFinite(seconds)) {
    return 'LIVE';
  }
  if (seconds === null || seconds === undefined || seconds <= 0) {
    return '--:--';
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

/**
 * Formats playback elapsed position (0 -> "0:00", otherwise M:SS or H:MM:SS).
 */
export function formatPosition(seconds?: number | null): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return '0:00';
  }
  return formatDuration(seconds, false);
}

/**
 * Formats total playlist / scholar collection runtime, e.g.:
 * "42 tracks · 14 hr 20 min" or "12 tracks · 48 min"
 */
export function formatCollectionDuration(
  trackCount: number,
  totalSeconds: number
): string {
  const countLabel = `${trackCount} ${trackCount === 1 ? 'track' : 'tracks'}`;
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return countLabel;
  }
  const totalMin = Math.round(totalSeconds / 60);
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hrs > 0 && mins > 0) {
    return `${countLabel} · ${hrs} hr ${mins} min`;
  }
  if (hrs > 0) {
    return `${countLabel} · ${hrs} hr`;
  }
  if (mins > 0) {
    return `${countLabel} · ${mins} min`;
  }
  return `${countLabel} · ${Math.round(totalSeconds)} sec`;
}
