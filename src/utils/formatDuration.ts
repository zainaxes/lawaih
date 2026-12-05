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
 * - Returns 0 when unknown so UI displays `--:--` in #6A6A6A (NEVER fake 6:00).
 */
export function resolveVerifiedDurationSec(
  trackId?: string | null,
  rawDurationSec?: number | null
): number {
  const verified = getVerifiedOrHealedDuration(trackId);
  if (verified && verified > 0) return verified;

  const num = Number(rawDurationSec);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const rounded = Math.round(num);
  if (FAKE_SEEDED_SET.has(rounded)) return 0;
  return rounded;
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
