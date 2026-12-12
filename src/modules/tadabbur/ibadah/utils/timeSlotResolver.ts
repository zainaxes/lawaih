/**
 * Taffarus Tadabbur — Deterministic Salah-Aware Time Slot Resolver
 *
 * Resolves the active `TimeSlotContext` (`fajr_morning`, `asr_evening`,
 * `post_isha_sleep`, `anytime`) using injected Salah times when available
 * (e.g. from Taffarus's offline Hanafi Salah Engine), with a deterministic
 * local-clock fallback:
 *  - 04:00 – 09:00 -> `fajr_morning`
 *  - 15:30 – 19:00 -> `asr_evening`
 *  - 20:30 – 03:59 -> `post_isha_sleep`
 *  - Otherwise     -> `anytime`
 */

import type { LocalizedText, TimeSlotContext } from '../types/ibadah.types';

export interface SalahTimesInput {
  fajr?: Date | number;
  sunrise?: Date | number;
  dhuhr?: Date | number;
  asr?: Date | number;
  maghrib?: Date | number;
  isha?: Date | number;
}

export type SequencePackKey =
  | 'subah_azkar'
  | 'shaam_azkar'
  | 'sone_ki_duain'
  | 'manzil'
  | 'wazifah_karimah'
  | 'six_kalimas';

export interface TimeSlotDescriptor {
  slot: TimeSlotContext;
  sequenceKey: SequencePackKey;
  label: LocalizedText;
}

function toTimestampMs(value?: Date | number): number | null {
  if (value === undefined || value === null) return null;
  const ms = value instanceof Date ? value.getTime() : value;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Formats a Date into local calendar key `YYYY-MM-DD` for daily Azkar progress persistence.
 */
export function formatLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Resolves active `TimeSlotContext` from optional Salah schedule + current timestamp.
 */
export function resolveActiveTimeSlot(
  now: Date = new Date(),
  salahTimes?: SalahTimesInput | null
): TimeSlotContext {
  const nowMs = now.getTime();

  if (salahTimes) {
    const fajrMs = toTimestampMs(salahTimes.fajr);
    const sunriseMs = toTimestampMs(salahTimes.sunrise);
    const dhuhrMs = toTimestampMs(salahTimes.dhuhr);
    const asrMs = toTimestampMs(salahTimes.asr);
    const maghribMs = toTimestampMs(salahTimes.maghrib);
    const ishaMs = toTimestampMs(salahTimes.isha);

    // Morning window: Fajr until ~2.5h after Sunrise (or 3.5h after Fajr / before Dhuhr)
    if (fajrMs !== null) {
      const morningEndMs =
        sunriseMs !== null
          ? sunriseMs + 150 * 60 * 1000
          : dhuhrMs !== null
            ? Math.min(dhuhrMs - 60 * 60 * 1000, fajrMs + 240 * 60 * 1000)
            : fajrMs + 240 * 60 * 1000;
      if (nowMs >= fajrMs && nowMs <= morningEndMs) {
        return 'fajr_morning';
      }
    }

    // Evening window: Asr until ~75 min after Maghrib (or before Isha)
    if (asrMs !== null) {
      const eveningEndMs =
        ishaMs !== null
          ? ishaMs
          : maghribMs !== null
            ? maghribMs + 75 * 60 * 1000
            : asrMs + 210 * 60 * 1000;
      if (nowMs >= asrMs && nowMs < eveningEndMs) {
        return 'asr_evening';
      }
    }

    // Sleep window: Isha onwards or before Fajr
    if (ishaMs !== null && nowMs >= ishaMs) {
      return 'post_isha_sleep';
    }
    if (fajrMs !== null && nowMs < fajrMs) {
      return 'post_isha_sleep';
    }

    // If Salah times were explicitly supplied for today and we are between morningEnd & Asr
    if (fajrMs !== null || asrMs !== null || ishaMs !== null) {
      return 'anytime';
    }
  }

  // Deterministic local-clock fallback
  const minutesOfDay = now.getHours() * 60 + now.getMinutes();

  // 04:00 (240) .. 09:00 (540) inclusive
  if (minutesOfDay >= 240 && minutesOfDay <= 540) {
    return 'fajr_morning';
  }
  // 15:30 (930) .. 19:00 (1140) inclusive
  if (minutesOfDay >= 930 && minutesOfDay <= 1140) {
    return 'asr_evening';
  }
  // 20:30 (1230) .. 23:59 OR 00:00 .. 03:59 (239)
  if (minutesOfDay >= 1230 || minutesOfDay < 240) {
    return 'post_isha_sleep';
  }

  return 'anytime';
}

/**
 * Maps an active `TimeSlotContext` to the primary quick-action sequence chip metadata.
 * During midday (`anytime`), defaults to `Subah Azkar` as the primary daily anchor.
 */
export function getPrimaryTimeSlotDescriptor(slot: TimeSlotContext): TimeSlotDescriptor {
  switch (slot) {
    case 'asr_evening':
      return {
        slot,
        sequenceKey: 'shaam_azkar',
        label: { ur: 'شام کے اذکار', en: 'Shaam Azkar' },
      };
    case 'post_isha_sleep':
      return {
        slot,
        sequenceKey: 'sone_ki_duain',
        label: { ur: 'سونے کی دعائیں', en: 'Sone Ki Duain' },
      };
    case 'fajr_morning':
    case 'anytime':
    default:
      return {
        slot,
        sequenceKey: 'subah_azkar',
        label: { ur: 'صبح کے اذکار', en: 'Subah Azkar' },
      };
  }
}
