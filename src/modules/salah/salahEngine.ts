/**
 * Taffarus Verified Sunni (Hanafi) Offline Astronomical Salah Engine.
 *
 * Uses `adhan` for 100% offline deterministic prayer math with zero network calls.
 * Default preset: SUNNI_PK_HANAFI — University of Islamic Sciences, Karachi (Fajr 18°, Isha 18°),
 * Madhab.Hanafi (Mithl Thani / 2x shadow length), HighLatitudeRule.MiddleOfTheNight.
 */

import {
  CalculationMethod,
  CalculationParameters,
  Coordinates,
  HighLatitudeRule,
  Madhab,
  PrayerTimes,
  Qibla,
} from 'adhan';

export type FardPrayerId = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type NaflPrayerId = 'ishraq' | 'chasht' | 'tahajjud';
export type AnyPrayerId = FardPrayerId | NaflPrayerId;

export type CalculationPresetId =
  | 'SUNNI_PK_HANAFI'
  | 'MWL'
  | 'UMM_AL_QURA'
  | 'ISNA';

export type MadhabId = 'hanafi' | 'shafii';
export type SilentMode = 'jamaat_only' | 'azan_and_jamaat';

export interface FardPrayerConfig {
  id: FardPrayerId;
  alarmEnabled: boolean; // fires 5 min before Azan/Waqt start
  autoSilentEnabled: boolean;
  jamaatOffsetMin: number; // default minutes after Azan
  jamaatFixedTime?: string; // optional "HH:mm" override
  prayerDurationMin: number; // default 15 (Maghrib 10)
  silentMode: SilentMode; // default 'jamaat_only'
}

export interface NaflPrayerConfig {
  id: NaflPrayerId;
  alarmEnabled: boolean; // fires 5 min before reminder anchor
  customAnchorTime?: string; // optional "HH:mm" user override (primarily Chasht)
}

export type PrayerMinuteOffsets = Record<FardPrayerId, number>;

export interface SalahCalculationConfig {
  latitude: number;
  longitude: number;
  preset: CalculationPresetId;
  madhab: MadhabId;
  minuteOffsets: PrayerMinuteOffsets;
  chashtCustomTime?: string; // optional "HH:mm"
}

export interface TimeWindow {
  start: Date;
  end: Date;
}

export interface DailySalahSchedule {
  dateKey: string; // YYYY-MM-DD local
  fard: Record<FardPrayerId, Date>;
  makruh: {
    sunrise: TimeWindow; // Tulu: Sunrise .. Sunrise + 15m
    zawal: TimeWindow; // Zawal: Dhuhr - 10m .. Dhuhr
    sunset: TimeWindow; // Ghurub: Maghrib - 10m .. Maghrib
  };
  nawafil: {
    ishraq: { start: Date; end: Date; anchor: Date }; // Sunrise + 20m .. Sunrise + 50m
    chasht: { start: Date; end: Date; anchor: Date }; // Sunrise + 20m .. Zawal.start
    tahajjud: { start: Date; end: Date; anchor: Date }; // Maghrib + 2/3*(NextFajr - Maghrib) .. NextFajr
  };
  qiblaBearing: number;
}

export interface PrayerProgressState {
  currentPrayerId: FardPrayerId | null;
  currentPrayerLabel: string;
  nextPrayerId: FardPrayerId;
  nextPrayerLabel: string;
  nextPrayerTime: Date;
  countdownShort: string; // e.g. "in 1h 24m"
  countdownHms: string; // e.g. "01:24:10"
  progressRatio: number; // 0..1
}

export interface SilentInterval {
  id: string;
  prayerId: FardPrayerId;
  prayerLabel: string;
  startMs: number;
  endMs: number;
  reason: 'jamaat' | 'azan' | 'azan_and_jamaat';
}

export const FARD_PRAYER_ORDER: readonly FardPrayerId[] = [
  'fajr',
  'dhuhr',
  'asr',
  'maghrib',
  'isha',
];

export const NAFL_PRAYER_ORDER: readonly NaflPrayerId[] = [
  'tahajjud',
  'ishraq',
  'chasht',
];

export const PRAYER_LABELS: Record<AnyPrayerId, string> = {
  fajr: 'Fajr',
  dhuhr: 'Dhuhr',
  asr: 'Asr',
  maghrib: 'Maghrib',
  isha: 'Isha',
  tahajjud: 'Tahajjud',
  ishraq: 'Ishraq',
  chasht: 'Chasht',
};

export const CALCULATION_PRESETS: ReadonlyArray<{
  id: CalculationPresetId;
  label: string;
  shortLabel: string;
  angles: string;
}> = [
  {
    id: 'SUNNI_PK_HANAFI',
    label: 'Karachi 18° / 18°',
    shortLabel: 'Karachi 18°/18°',
    angles: 'Fajr 18° · Isha 18°',
  },
  {
    id: 'MWL',
    label: 'Muslim World League',
    shortLabel: 'MWL',
    angles: 'Fajr 18° · Isha 17°',
  },
  {
    id: 'UMM_AL_QURA',
    label: 'Umm al-Qura',
    shortLabel: 'Umm al-Qura',
    angles: 'Fajr 18.5° · Isha +90m',
  },
  {
    id: 'ISNA',
    label: 'ISNA',
    shortLabel: 'ISNA',
    angles: 'Fajr 15° · Isha 15°',
  },
];

export const SILENT_BUFFER_MIN = 5;
export const REMINDER_LEAD_MIN = 5;
export const MAX_OFFSET_MIN = 15;

export const DEFAULT_MINUTE_OFFSETS: PrayerMinuteOffsets = {
  fajr: 0,
  dhuhr: 0,
  asr: 0,
  maghrib: 0,
  isha: 0,
};

export const DEFAULT_FARD_CONFIGS: Record<FardPrayerId, FardPrayerConfig> = {
  fajr: {
    id: 'fajr',
    alarmEnabled: false,
    autoSilentEnabled: true,
    jamaatOffsetMin: 25,
    prayerDurationMin: 15,
    silentMode: 'jamaat_only',
  },
  dhuhr: {
    id: 'dhuhr',
    alarmEnabled: false,
    autoSilentEnabled: true,
    jamaatOffsetMin: 45,
    prayerDurationMin: 15,
    silentMode: 'jamaat_only',
  },
  asr: {
    id: 'asr',
    alarmEnabled: false,
    autoSilentEnabled: true,
    jamaatOffsetMin: 20,
    prayerDurationMin: 15,
    silentMode: 'jamaat_only',
  },
  maghrib: {
    id: 'maghrib',
    alarmEnabled: false,
    autoSilentEnabled: true,
    jamaatOffsetMin: 5,
    prayerDurationMin: 10,
    silentMode: 'jamaat_only',
  },
  isha: {
    id: 'isha',
    alarmEnabled: false,
    autoSilentEnabled: true,
    jamaatOffsetMin: 20,
    prayerDurationMin: 15,
    silentMode: 'jamaat_only',
  },
};

export const DEFAULT_NAFL_CONFIGS: Record<NaflPrayerId, NaflPrayerConfig> = {
  tahajjud: { id: 'tahajjud', alarmEnabled: false },
  ishraq: { id: 'ishraq', alarmEnabled: false },
  chasht: { id: 'chasht', alarmEnabled: false },
};

const MIN_MS = 60_000;

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * MIN_MS);
}

export function clampOffsetMinutes(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-MAX_OFFSET_MIN, Math.min(MAX_OFFSET_MIN, Math.round(value)));
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildAdhanParameters(
  preset: CalculationPresetId,
  madhab: MadhabId
): CalculationParameters {
  let params: CalculationParameters;
  switch (preset) {
    case 'MWL':
      params = CalculationMethod.MuslimWorldLeague();
      break;
    case 'UMM_AL_QURA':
      params = CalculationMethod.UmmAlQura();
      break;
    case 'ISNA':
      params = CalculationMethod.NorthAmerica();
      break;
    case 'SUNNI_PK_HANAFI':
    default:
      params = CalculationMethod.Karachi();
      // Explicitly guarantee University of Islamic Sciences, Karachi 18° / 18°
      params.fajrAngle = 18;
      params.ishaAngle = 18;
      break;
  }

  // Strictly Mithl Thani (2x shadow length) for Hanafi default
  params.madhab = madhab === 'shafii' ? Madhab.Shafi : Madhab.Hanafi;
  params.highLatitudeRule = HighLatitudeRule.MiddleOfTheNight;
  return params;
}

/**
 * Parse "HH:mm" into a Date on the same calendar day as `baseDate`.
 * When `utcOffsetMinutes` is provided (e.g. 300 for PKT UTC+5), interprets HH:mm
 * in that fixed UTC offset; otherwise uses device local timezone.
 */
export function parseHHMMOnDate(
  hhmm: string | undefined,
  baseDate: Date,
  utcOffsetMinutes?: number
): Date | null {
  if (!hhmm) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;

  if (typeof utcOffsetMinutes === 'number' && Number.isFinite(utcOffsetMinutes)) {
    const shifted = new Date(baseDate.getTime() + utcOffsetMinutes * MIN_MS);
    const utcMs =
      Date.UTC(
        shifted.getUTCFullYear(),
        shifted.getUTCMonth(),
        shifted.getUTCDate(),
        hours,
        mins,
        0,
        0
      ) -
      utcOffsetMinutes * MIN_MS;
    return new Date(utcMs);
  }

  return new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    hours,
    mins,
    0,
    0
  );
}

/** Format a Date as 24-hour "HH:mm" string suitable for <input type="time">. */
export function formatHHMM(date: Date, utcOffsetMinutes?: number): string {
  if (typeof utcOffsetMinutes === 'number' && Number.isFinite(utcOffsetMinutes)) {
    const shifted = new Date(date.getTime() + utcOffsetMinutes * MIN_MS);
    const h = String(shifted.getUTCHours()).padStart(2, '0');
    const m = String(shifted.getUTCMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/** Format a Date in crisp 12-hour clock format e.g. "5:12 AM". */
export function formatClockTime(date: Date, utcOffsetMinutes?: number): string {
  let h24: number;
  let mNum: number;
  if (typeof utcOffsetMinutes === 'number' && Number.isFinite(utcOffsetMinutes)) {
    const shifted = new Date(date.getTime() + utcOffsetMinutes * MIN_MS);
    h24 = shifted.getUTCHours();
    mNum = shifted.getUTCMinutes();
  } else {
    h24 = date.getHours();
    mNum = date.getMinutes();
  }
  const m = String(mNum).padStart(2, '0');
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m} ${suffix}`;
}

/**
 * Exact Islamic Last Third of Night for Tahajjud:
 * Maghrib + (2/3) * (NextFajr - Maghrib)
 */
export function computeTahajjudStart(maghrib: Date, nextFajr: Date): Date {
  const nightDurationMs = nextFajr.getTime() - maghrib.getTime();
  return new Date(Math.round(maghrib.getTime() + (2 / 3) * nightDurationMs));
}

/**
 * Compute complete deterministic daily schedule (5 Fard + 3 Makruh + 3 Nawafil + Qibla)
 * for a given local date. 100% offline, zero network calls.
 */
export function computeDailySalahSchedule(
  config: SalahCalculationConfig,
  date: Date = new Date()
): DailySalahSchedule {
  const coords = new Coordinates(config.latitude, config.longitude);
  const params = buildAdhanParameters(config.preset, config.madhab);

  const localDay = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
  const nextDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12, 0, 0, 0);

  const pt = new PrayerTimes(coords, localDay, params);
  const ptNext = new PrayerTimes(coords, nextDay, params);

  const offsets = config.minuteOffsets ?? DEFAULT_MINUTE_OFFSETS;

  const fajr = addMinutes(pt.fajr, clampOffsetMinutes(offsets.fajr));
  const dhuhr = addMinutes(pt.dhuhr, clampOffsetMinutes(offsets.dhuhr));
  const asr = addMinutes(pt.asr, clampOffsetMinutes(offsets.asr));
  const maghrib = addMinutes(pt.maghrib, clampOffsetMinutes(offsets.maghrib));
  const isha = addMinutes(pt.isha, clampOffsetMinutes(offsets.isha));
  const nextFajr = addMinutes(ptNext.fajr, clampOffsetMinutes(offsets.fajr));

  // Makruh / Forbidden Windows
  const sunriseStart = pt.sunrise;
  const sunriseForbiddenEnd = addMinutes(sunriseStart, 15);
  const zawalStart = addMinutes(dhuhr, -10);
  const zawalEnd = dhuhr;
  const sunsetStart = addMinutes(maghrib, -10);
  const sunsetEnd = maghrib;

  // Nawafil Windows
  const ishraqStart = addMinutes(sunriseStart, 20);
  const ishraqEnd = addMinutes(sunriseStart, 50);

  const chashtStart = addMinutes(sunriseStart, 20);
  const chashtEnd = zawalStart;
  const defaultChashtAnchor = new Date(
    Math.min(
      chashtEnd.getTime() - 10 * MIN_MS,
      Math.max(chashtStart.getTime(), addMinutes(sunriseStart, 45).getTime())
    )
  );
  const customChasht = parseHHMMOnDate(config.chashtCustomTime, localDay);
  const chashtAnchor =
    customChasht &&
    customChasht.getTime() >= chashtStart.getTime() &&
    customChasht.getTime() <= chashtEnd.getTime()
      ? customChasht
      : defaultChashtAnchor;

  const tahajjudStart = computeTahajjudStart(maghrib, nextFajr);

  return {
    dateKey: toLocalDateKey(localDay),
    fard: { fajr, dhuhr, asr, maghrib, isha },
    makruh: {
      sunrise: { start: sunriseStart, end: sunriseForbiddenEnd },
      zawal: { start: zawalStart, end: zawalEnd },
      sunset: { start: sunsetStart, end: sunsetEnd },
    },
    nawafil: {
      ishraq: { start: ishraqStart, end: ishraqEnd, anchor: ishraqStart },
      chasht: { start: chashtStart, end: chashtEnd, anchor: chashtAnchor },
      tahajjud: { start: tahajjudStart, end: nextFajr, anchor: tahajjudStart },
    },
    qiblaBearing: Qibla(coords),
  };
}

/**
 * Resolve the Jama'at start Date for a Fard prayer on a given day.
 * Uses `jamaatFixedTime` ("HH:mm") when set, otherwise `azanTime + jamaatOffsetMin`.
 */
export function resolveJamaatTime(
  azanTime: Date,
  prayerConfig: FardPrayerConfig,
  utcOffsetMinutes?: number
): Date {
  const fixed = parseHHMMOnDate(prayerConfig.jamaatFixedTime, azanTime, utcOffsetMinutes);
  if (fixed) return fixed;
  const offset = Number.isFinite(prayerConfig.jamaatOffsetMin)
    ? Math.max(0, Math.min(180, Math.round(prayerConfig.jamaatOffsetMin)))
    : 0;
  return addMinutes(azanTime, offset);
}

/**
 * Merge overlapping or contiguous silent intervals into continuous blocks.
 * E.g. Maghrib in 'azan_and_jamaat' mode merges [azan-5m..azan+5m] and [jamaat-5m..jamaat+10m+5m].
 */
export function mergeSilentIntervals(intervals: SilentInterval[]): SilentInterval[] {
  if (intervals.length <= 1) return [...intervals];
  const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs);
  const merged: SilentInterval[] = [{ ...sorted[0] }];

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.startMs <= prev.endMs) {
      prev.endMs = Math.max(prev.endMs, curr.endMs);
      if (prev.prayerId === curr.prayerId) {
        prev.reason = 'azan_and_jamaat';
        prev.id = `${prev.prayerId}-${prev.startMs}-${prev.endMs}`;
      }
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/**
 * Compute safe ±5 min Masjid Auto-Silent intervals for a single day.
 *
 * Strict rule:
 *  - silentStart = windowStart - 5 min
 *  - silentEnd   = windowStart + prayerDurationMin + 5 min
 *  - In 'azan_and_jamaat' mode: cover [azan - 5m .. azan + 5m] AND
 *    [jamaat - 5m .. jamaat + duration + 5m], automatically merging overlaps.
 */
export function computeSilentWindowsForDay(
  schedule: DailySalahSchedule,
  fardConfigs: Record<FardPrayerId, FardPrayerConfig>,
  utcOffsetMinutes?: number
): SilentInterval[] {
  const raw: SilentInterval[] = [];

  for (const id of FARD_PRAYER_ORDER) {
    const cfg = fardConfigs[id];
    if (!cfg || !cfg.autoSilentEnabled) continue;

    const azan = schedule.fard[id];
    const jamaat = resolveJamaatTime(azan, cfg, utcOffsetMinutes);
    const duration = Math.max(5, Math.min(60, Math.round(cfg.prayerDurationMin || 15)));
    const label = PRAYER_LABELS[id];

    const jamaatWindow: SilentInterval = {
      id: `${schedule.dateKey}-${id}-jamaat`,
      prayerId: id,
      prayerLabel: label,
      startMs: addMinutes(jamaat, -SILENT_BUFFER_MIN).getTime(),
      endMs: addMinutes(jamaat, duration + SILENT_BUFFER_MIN).getTime(),
      reason: 'jamaat',
    };

    if (cfg.silentMode === 'azan_and_jamaat') {
      const azanWindow: SilentInterval = {
        id: `${schedule.dateKey}-${id}-azan`,
        prayerId: id,
        prayerLabel: label,
        startMs: addMinutes(azan, -SILENT_BUFFER_MIN).getTime(),
        endMs: addMinutes(azan, SILENT_BUFFER_MIN).getTime(),
        reason: 'azan',
      };
      raw.push(...mergeSilentIntervals([azanWindow, jamaatWindow]));
    } else {
      raw.push(jamaatWindow);
    }
  }

  return mergeSilentIntervals(raw);
}

/**
 * Compute current/next prayer, countdown strings, and 0..1 progress bar ratio.
 */
export function computePrayerProgress(
  config: SalahCalculationConfig,
  now: Date = new Date()
): PrayerProgressState {
  const today = computeDailySalahSchedule(config, now);
  const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0, 0, 0);
  const yesterdayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0, 0);
  const tomorrow = computeDailySalahSchedule(config, tomorrowDate);
  const yesterday = computeDailySalahSchedule(config, yesterdayDate);

  const timeline: Array<{ id: FardPrayerId; time: Date }> = [
    { id: 'fajr', time: today.fard.fajr },
    { id: 'dhuhr', time: today.fard.dhuhr },
    { id: 'asr', time: today.fard.asr },
    { id: 'maghrib', time: today.fard.maghrib },
    { id: 'isha', time: today.fard.isha },
  ];

  const nowMs = now.getTime();
  let nextIdx = timeline.findIndex((item) => item.time.getTime() > nowMs);

  let prevId: FardPrayerId;
  let prevTime: Date;
  let nextId: FardPrayerId;
  let nextTime: Date;

  if (nextIdx === -1) {
    // After today's Isha -> next is tomorrow's Fajr
    prevId = 'isha';
    prevTime = today.fard.isha;
    nextId = 'fajr';
    nextTime = tomorrow.fard.fajr;
  } else if (nextIdx === 0) {
    // Before today's Fajr -> previous was yesterday's Isha
    prevId = 'isha';
    prevTime = yesterday.fard.isha;
    nextId = 'fajr';
    nextTime = today.fard.fajr;
  } else {
    prevId = timeline[nextIdx - 1].id;
    prevTime = timeline[nextIdx - 1].time;
    nextId = timeline[nextIdx].id;
    nextTime = timeline[nextIdx].time;
  }

  // If past sunrise and before dhuhr, Fajr has ended
  const isPostSunriseBeforeDhuhr =
    nextId === 'dhuhr' && nowMs >= today.makruh.sunrise.start.getTime();
  const currentPrayerId: FardPrayerId | null = isPostSunriseBeforeDhuhr ? null : prevId;
  const currentPrayerLabel = currentPrayerId ? PRAYER_LABELS[currentPrayerId] : 'Duha';

  const diffMs = Math.max(0, nextTime.getTime() - nowMs);
  const totalSec = Math.floor(diffMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  const countdownShort = hrs > 0 ? `in ${hrs}h ${mins}m` : `in ${mins}m`;
  const countdownHms = `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;

  const spanMs = Math.max(1, nextTime.getTime() - prevTime.getTime());
  const elapsedMs = Math.max(0, Math.min(spanMs, nowMs - prevTime.getTime()));
  const progressRatio = elapsedMs / spanMs;

  return {
    currentPrayerId,
    currentPrayerLabel,
    nextPrayerId: nextId,
    nextPrayerLabel: PRAYER_LABELS[nextId],
    nextPrayerTime: nextTime,
    countdownShort,
    countdownHms,
    progressRatio,
  };
}
