/**
 * Taffarus 7-Day Salah Reminder & Native Android Masjid Auto-Silent Scheduler.
 *
 * - Strictly schedules reminders 5 minutes BEFORE each prayer / Nafl time across the next 7 days.
 * - On Android (Capacitor): dispatches exact AlarmManager intents via the native LawaihSilentPlugin
 *   for both true Do-Not-Disturb Auto-Silent (±5 min buffer) and background prayer reminders.
 * - On Desktop / Web: runs foreground Notification API timers + midnight rollover refresh.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  addMinutes,
  AnyPrayerId,
  computeDailySalahSchedule,
  computeSilentWindowsForDay,
  FARD_PRAYER_ORDER,
  formatClockTime,
  mergeSilentIntervals,
  NAFL_PRAYER_ORDER,
  PRAYER_LABELS,
  REMINDER_LEAD_MIN,
  SilentInterval,
} from './salahEngine';
import { SalahStoreState, toCalculationConfig } from './salahStore';

export interface ScheduledPrayerReminder {
  id: string;
  prayerId: AnyPrayerId;
  prayerLabel: string;
  kind: 'fard' | 'nafl';
  exactTimeMs: number;
  fireAtMs: number; // Strictly exactTimeMs - 5 minutes
  title: string;
  body: string;
}

export interface LawaihSilentNativePlugin {
  checkPermission(): Promise<{
    granted: boolean;
    canScheduleExactAlarms?: boolean;
    notificationsGranted?: boolean;
  }>;
  requestPermission(): Promise<{ opened: boolean }>;
  scheduleSilentWindows(options: {
    windows: Array<{
      id: string;
      prayerId: string;
      prayerLabel: string;
      startMs: number;
      endMs: number;
    }>;
  }): Promise<{ scheduled: number }>;
  cancelAllSilentWindows(): Promise<{ cancelled: boolean }>;
  schedulePrayerReminders(options: {
    reminders: Array<{
      id: string;
      prayerId: string;
      title: string;
      body: string;
      fireAtMs: number;
    }>;
  }): Promise<{ scheduled: number }>;
  cancelAllPrayerReminders(): Promise<{ cancelled: boolean }>;
}

const LawaihSilent = registerPlugin<LawaihSilentNativePlugin>('LawaihSilent');

export function isAndroidCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function isTauriDesktop(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI__?: unknown }).__TAURI__)
  );
}

/**
 * Pure 7-day reminder plan builder.
 * Every enabled Fard and Nafl prayer generates a reminder strictly at (exactTime - 5 min).
 */
function getBaseCalendarDateParts(
  now: Date,
  utcOffsetMin?: number
): { year: number; month: number; day: number } {
  if (typeof utcOffsetMin === 'number' && Number.isFinite(utcOffsetMin)) {
    const shifted = new Date(now.getTime() + utcOffsetMin * 60_000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth(),
      day: shifted.getUTCDate(),
    };
  }
  return {
    year: now.getFullYear(),
    month: now.getMonth(),
    day: now.getDate(),
  };
}

export function buildSevenDayReminderPlan(
  state: SalahStoreState,
  now: Date = new Date(),
  days = 7
): ScheduledPrayerReminder[] {
  const calcConfig = toCalculationConfig(state);
  const utcOffsetMin = state.location.countryCode === 'PK' ? 300 : undefined;
  const base = getBaseCalendarDateParts(now, utcOffsetMin);
  const nowMs = now.getTime();
  const reminders: ScheduledPrayerReminder[] = [];

  for (let dayOffset = 0; dayOffset < days; dayOffset += 1) {
    const targetDay = new Date(base.year, base.month, base.day + dayOffset, 12, 0, 0, 0);
    const schedule = computeDailySalahSchedule(calcConfig, targetDay);

    for (const id of FARD_PRAYER_ORDER) {
      if (!state.fardConfigs[id].alarmEnabled) continue;
      const exactTime = schedule.fard[id];
      const fireAt = addMinutes(exactTime, -REMINDER_LEAD_MIN);
      if (fireAt.getTime() <= nowMs) continue;
      const label = PRAYER_LABELS[id];
      reminders.push({
        id: `fard-${schedule.dateKey}-${id}`,
        prayerId: id,
        prayerLabel: label,
        kind: 'fard',
        exactTimeMs: exactTime.getTime(),
        fireAtMs: fireAt.getTime(),
        title: `${label} in 5 minutes`,
        body: `${label} begins at ${formatClockTime(exactTime, utcOffsetMin)} · ${state.location.pillLabel}`,
      });
    }

    for (const id of NAFL_PRAYER_ORDER) {
      if (!state.naflConfigs[id].alarmEnabled) continue;
      const exactTime = schedule.nawafil[id].anchor;
      const fireAt = addMinutes(exactTime, -REMINDER_LEAD_MIN);
      if (fireAt.getTime() <= nowMs) continue;
      const label = PRAYER_LABELS[id];
      reminders.push({
        id: `nafl-${schedule.dateKey}-${id}`,
        prayerId: id,
        prayerLabel: label,
        kind: 'nafl',
        exactTimeMs: exactTime.getTime(),
        fireAtMs: fireAt.getTime(),
        title: `${label} in 5 minutes`,
        body: `${label} time at ${formatClockTime(exactTime, utcOffsetMin)} · ${state.location.pillLabel}`,
      });
    }
  }

  reminders.sort((a, b) => a.fireAtMs - b.fireAtMs);
  return reminders;
}

/**
 * Pure 7-day Masjid Auto-Silent window plan builder (with ±5 min buffer & overlap merge).
 */
export function buildSevenDaySilentPlan(
  state: SalahStoreState,
  now: Date = new Date(),
  days = 7
): SilentInterval[] {
  if (!state.masjidAutoSilentEnabled) return [];
  const calcConfig = toCalculationConfig(state);
  const utcOffsetMin = state.location.countryCode === 'PK' ? 300 : undefined;
  const base = getBaseCalendarDateParts(now, utcOffsetMin);
  const nowMs = now.getTime();
  const allWindows: SilentInterval[] = [];

  for (let dayOffset = 0; dayOffset < days; dayOffset += 1) {
    const targetDay = new Date(base.year, base.month, base.day + dayOffset, 12, 0, 0, 0);
    const schedule = computeDailySalahSchedule(calcConfig, targetDay);
    const dayWindows = computeSilentWindowsForDay(schedule, state.fardConfigs, utcOffsetMin);
    for (const w of dayWindows) {
      if (w.endMs > nowMs) {
        allWindows.push(w);
      }
    }
  }

  return mergeSilentIntervals(allWindows);
}

// Foreground web/desktop timer handles
let activeWebTimers: Array<ReturnType<typeof setTimeout>> = [];
let midnightTimer: ReturnType<typeof setTimeout> | null = null;

function clearWebTimers(): void {
  for (const t of activeWebTimers) {
    clearTimeout(t);
  }
  activeWebTimers = [];
  if (midnightTimer) {
    clearTimeout(midnightTimer);
    midnightTimer = null;
  }
}

export async function requestWebNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const perm = await Notification.requestPermission();
    return perm === 'granted';
  } catch {
    return false;
  }
}

function fireWebReminder(reminder: ScheduledPrayerReminder): void {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(reminder.title, {
        body: reminder.body,
        tag: reminder.id,
        silent: false,
      });
    }
  } catch {
    // Ignore browser notification errors
  }
}

export async function checkAndroidSilentPermission(): Promise<{
  supported: boolean;
  granted: boolean;
}> {
  if (!isAndroidCapacitor()) {
    return { supported: false, granted: false };
  }
  try {
    const res = await LawaihSilent.checkPermission();
    return { supported: true, granted: Boolean(res?.granted) };
  } catch {
    return { supported: true, granted: false };
  }
}

export async function requestAndroidSilentPermission(): Promise<boolean> {
  if (!isAndroidCapacitor()) return false;
  try {
    const res = await LawaihSilent.requestPermission();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

/**
 * Sync 7-day 5-min-early reminders and Android Masjid Auto-Silent windows.
 * Safe to invoke on app open, location/settings change, and midnight rollover.
 */
export async function syncSalahSchedules(
  state: SalahStoreState,
  now: Date = new Date()
): Promise<{
  remindersCount: number;
  silentWindowsCount: number;
}> {
  const reminders = buildSevenDayReminderPlan(state, now, 7);
  const silentWindows = buildSevenDaySilentPlan(state, now, 7);

  if (isAndroidCapacitor()) {
    try {
      if (reminders.length > 0) {
        await LawaihSilent.schedulePrayerReminders({
          reminders: reminders.map((r) => ({
            id: r.id,
            prayerId: r.prayerId,
            title: r.title,
            body: r.body,
            fireAtMs: r.fireAtMs,
          })),
        });
      } else {
        await LawaihSilent.cancelAllPrayerReminders();
      }
    } catch {
      // Non-fatal if native plugin unavailable
    }

    try {
      const perm = await LawaihSilent.checkPermission();
      if (state.masjidAutoSilentEnabled && perm.granted && silentWindows.length > 0) {
        await LawaihSilent.scheduleSilentWindows({
          windows: silentWindows.map((w) => ({
            id: w.id,
            prayerId: w.prayerId,
            prayerLabel: w.prayerLabel,
            startMs: w.startMs,
            endMs: w.endMs,
          })),
        });
      } else {
        await LawaihSilent.cancelAllSilentWindows();
      }
    } catch {
      // Non-fatal if native plugin unavailable
    }

    return {
      remindersCount: reminders.length,
      silentWindowsCount: silentWindows.length,
    };
  }

  // Web & Tauri foreground timers for the next 24h + midnight rollover refresh
  clearWebTimers();
  const nowMs = now.getTime();
  const horizonMs = nowMs + 24 * 60 * 60 * 1000;

  for (const reminder of reminders) {
    if (reminder.fireAtMs > horizonMs) break;
    const delayMs = reminder.fireAtMs - nowMs;
    if (delayMs > 0 && delayMs <= 2_147_483_000) {
      const handle = setTimeout(() => fireWebReminder(reminder), delayMs);
      activeWebTimers.push(handle);
    }
  }

  // Schedule midnight rollover refresh (+5s past local midnight)
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    5,
    0
  );
  const untilMidnightMs = Math.max(5_000, nextMidnight.getTime() - nowMs);
  if (untilMidnightMs <= 2_147_483_000) {
    midnightTimer = setTimeout(() => {
      syncSalahSchedules(state, new Date()).catch(() => {});
    }, untilMidnightMs);
  }

  return {
    remindersCount: reminders.length,
    silentWindowsCount: silentWindows.length,
  };
}
