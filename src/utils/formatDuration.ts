import verifiedDurationsData from '../data/verifiedDurations.json';

interface VerifiedDurationsSchema {
  fakeSeededValues?: number[];
  byId?: Record<string, number>;
}

const DATA = verifiedDurationsData as VerifiedDurationsSchema;
const FAKE_SEEDED = new Set<number>(DATA.fakeSeededValues || [260, 360, 420]);
const VERIFIED_BY_ID: Record<string, number> = DATA.byId || {};
const HEALED_DURATIONS = new Map<string, number>();

export function setHealedDuration(trackId: string, durationSec: number): void {
  if (!trackId) return;
  const clean = Math.round(Number(durationSec));
  if (Number.isFinite(clean) && clean > 0 && clean < 86400) {
    HEALED_DURATIONS.set(trackId, clean);
  }
}

export function resolveVerifiedDurationSec(
  trackId?: string | null,
  rawDurationSec?: number | null,
  _title?: string | null,
  categorySlug?: string | null
): number {
  if ((categorySlug || '').toLowerCase() === 'radios') return 0;

  if (trackId) {
    const healed = HEALED_DURATIONS.get(trackId);
    if (healed && healed > 0) return healed;

    const verified = VERIFIED_BY_ID[trackId];
    if (typeof verified === 'number' && Number.isFinite(verified) && verified > 0) {
      return Math.round(verified);
    }
  }

  const num = Number(rawDurationSec);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const rounded = Math.round(num);
  if (FAKE_SEEDED.has(rounded)) return 0;
  return rounded;
}

export function formatPosition(seconds?: number | null): string {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDuration(
  seconds?: number | null,
  isLive = false
): string {
  if (isLive) return 'LIVE';
  const safe = Math.floor(Number(seconds) || 0);
  if (!Number.isFinite(safe) || safe <= 0) return '--:--';
  return formatPosition(safe);
}

export function formatCollectionDuration(
  itemCount: number,
  totalSeconds?: number | null
): string {
  const count = Math.max(0, Math.floor(Number(itemCount) || 0));
  const itemLabel = count === 1 ? '1 track' : `${count} tracks`;
  const secs = Math.floor(Number(totalSeconds) || 0);
  if (!Number.isFinite(secs) || secs <= 0) {
    return itemLabel;
  }
  const hrs = Math.floor(secs / 3600);
  const mins = Math.max(1, Math.round((secs % 3600) / 60));
  if (hrs > 0) {
    return `${itemLabel} · ${hrs} hr ${mins} min`;
  }
  return `${itemLabel} · ${mins} min`;
}
