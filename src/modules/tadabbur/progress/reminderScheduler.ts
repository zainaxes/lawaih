/**
 * Taffarus Tadabbur — Platform-Agnostic 20-Hour Local Reminder Scheduler
 *
 * - Exact constant delay: 20 hours (72,000,000 ms)
 * - Fixed single notification ID: 2001 (cancels/overwrites prior schedule; never stacks)
 * - Immediate cancel on return to Tadabbur
 * - Single-shot (fires at most once per missed 20-hour window)
 * - Supports Android/Capacitor LocalNotifications, Desktop Tauri v2, and graceful Web fallback
 */

import { joinTadabburPath } from '../hub/routeParser';
import { drawNextReminderCopy } from './reminderCopyDeck';
import type {
  ReminderPrefs,
  ScheduledReminderRecord,
  StartupTarget,
} from './types';

export const REMINDER_DELAY_MS = 20 * 60 * 60 * 1000; // 72,000,000 ms
export const LAWAIH_WIRD_REMINDER_ID = 2001;
export const PENDING_REMINDER_STORAGE_KEY = 'lawaih_tadabbur_pending_reminder_v1';

let activeWebTimer: ReturnType<typeof setTimeout> | null = null;

function safeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildReminderDeepLinkRoute(
  target: StartupTarget,
  basePath = '/tadabbur'
): string {
  switch (target.kind) {
    case 'EXPLICIT_STOP':
      return joinTadabburPath(
        basePath,
        `/quran/${target.anchor.surahId}/${target.anchor.ayahNumber}?from=reminder`
      );
    case 'PAGE_SELECTION':
      return joinTadabburPath(
        basePath,
        `/quran/${target.anchor.surahId}/${target.anchor.ayahNumber}?from=reminder`
      );
    case 'VIEWED_PAGE':
      return joinTadabburPath(
        basePath,
        `/quran/${target.anchor.surahId}?page=${Math.max(1, target.anchor.pageNumber)}&from=reminder`
      );
    case 'DEFAULT_START':
    default:
      return joinTadabburPath(
        basePath,
        `/quran/${target.surahId}/${target.ayahNumber}?from=reminder`
      );
  }
}

/**
 * Pure schedule record builder (deterministic & unit-testable).
 */
export function buildScheduledReminderRecord(
  target: StartupTarget,
  prefs: ReminderPrefs,
  nowMs = Date.now(),
  rng: () => number = Math.random,
  basePath = '/tadabbur'
): { record: ScheduledReminderRecord; nextPrefs: ReminderPrefs } {
  const { title, body, templateIndex, nextPrefs } = drawNextReminderCopy(prefs, target, rng);
  const route = buildReminderDeepLinkRoute(target, basePath);

  const surahId = target.kind === 'DEFAULT_START' ? target.surahId : target.anchor.surahId;
  const surahName =
    target.kind === 'DEFAULT_START' ? 'Al-Faatiha' : target.anchor.surahName;
  const ayahNumber =
    target.kind === 'VIEWED_PAGE'
      ? target.anchor.topVisibleAyahNumber
      : target.kind === 'DEFAULT_START'
        ? target.ayahNumber
        : target.anchor.ayahNumber;
  const pageNumber =
    target.kind === 'DEFAULT_START' ? 1 : target.anchor.pageNumber;

  const record: ScheduledReminderRecord = {
    id: LAWAIH_WIRD_REMINDER_ID,
    scheduledAt: nowMs,
    triggerAt: nowMs + REMINDER_DELAY_MS,
    templateIndex,
    title,
    body,
    route,
    targetKind: target.kind,
    surahId,
    surahName,
    ayahNumber,
    pageNumber,
    fired: false,
  };

  return { record, nextPrefs };
}

/**
 * Pure due-check guaranteeing at-most-once firing per missed 20-hour window.
 */
export function evaluateDueReminderRecord(
  record: ScheduledReminderRecord | null,
  nowMs = Date.now()
): { shouldFire: boolean; updated: ScheduledReminderRecord | null } {
  if (!record || record.fired) {
    return { shouldFire: false, updated: record };
  }
  if (nowMs >= record.triggerAt) {
    return {
      shouldFire: true,
      updated: { ...record, fired: true },
    };
  }
  return { shouldFire: false, updated: record };
}

export function loadPendingReminderRecord(
  storage: Pick<Storage, 'getItem'> | null = safeStorage()
): ScheduledReminderRecord | null {
  const raw = storage?.getItem(PENDING_REMINDER_STORAGE_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    if (
      p?.id === LAWAIH_WIRD_REMINDER_ID &&
      typeof p?.triggerAt === 'number' &&
      typeof p?.title === 'string' &&
      typeof p?.body === 'string' &&
      typeof p?.route === 'string'
    ) {
      return p as ScheduledReminderRecord;
    }
  } catch {
    // ignore
  }
  return null;
}

function savePendingReminderRecord(
  record: ScheduledReminderRecord | null,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = safeStorage()
): void {
  if (!storage) return;
  try {
    if (!record) {
      storage.removeItem(PENDING_REMINDER_STORAGE_KEY);
    } else {
      storage.setItem(PENDING_REMINDER_STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // ignore
  }
}

function getCapacitorLocalNotifications(): any | null {
  try {
    return (globalThis as any)?.Capacitor?.Plugins?.LocalNotifications ?? null;
  } catch {
    return null;
  }
}

function getTauriNotificationApi(): any | null {
  try {
    return (globalThis as any)?.__TAURI__?.notification ?? null;
  } catch {
    return null;
  }
}

function fireImmediatePlatformNotification(record: ScheduledReminderRecord): void {
  // Desktop Tauri v2 notification plugin
  const tauriNotif = getTauriNotificationApi();
  if (tauriNotif?.sendNotification) {
    try {
      tauriNotif.sendNotification({ title: record.title, body: record.body });
      return;
    } catch {
      // fall through to Web Notification
    }
  }

  // Graceful Web Notification API fallback
  try {
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      window.Notification.permission === 'granted'
    ) {
      const n = new window.Notification(record.title, {
        body: record.body,
        tag: `lawaih-wird-${LAWAIH_WIRD_REMINDER_ID}`,
      });
      n.onclick = () => {
        try {
          window.focus();
          window.location.assign(record.route);
        } catch {
          // ignore
        }
      };
    }
  } catch {
    // ignore unsupported environments
  }
}

/**
 * Respectful permission request — invoked ONLY when user explicitly taps "Enable"
 * on the inline opt-in prompt (never on initial app launch).
 */
export async function requestReminderPermission(): Promise<boolean> {
  const capNotif = getCapacitorLocalNotifications();
  if (capNotif?.requestPermissions) {
    try {
      const res = await capNotif.requestPermissions();
      return res?.display === 'granted';
    } catch {
      return false;
    }
  }

  const tauriNotif = getTauriNotificationApi();
  if (tauriNotif?.requestPermission) {
    try {
      const res = await tauriNotif.requestPermission();
      return res === 'granted';
    } catch {
      return false;
    }
  }

  try {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (window.Notification.permission === 'granted') return true;
      const perm = await window.Notification.requestPermission();
      return perm === 'granted';
    }
  } catch {
    // ignore
  }

  // Allow local persistence schedule even in headless/web contexts without Notification API
  return true;
}

/**
 * Cancels fixed notification ID 2001 across Capacitor, Web timers, and localStorage.
 */
export function cancelPendingReminder(): void {
  if (activeWebTimer !== null) {
    clearTimeout(activeWebTimer);
    activeWebTimer = null;
  }
  savePendingReminderRecord(null);

  const capNotif = getCapacitorLocalNotifications();
  if (capNotif?.cancel) {
    try {
      void capNotif.cancel({ notifications: [{ id: LAWAIH_WIRD_REMINDER_ID }] });
    } catch {
      // ignore
    }
  }
}

/**
 * Cancels any existing ID 2001 notification and schedules exactly one new
 * 20-hour local reminder anchored to `nowMs`. Returns the updated `ReminderPrefs`.
 */
export function scheduleReminderForTarget(
  target: StartupTarget,
  prefs: ReminderPrefs,
  nowMs = Date.now(),
  basePath = '/tadabbur'
): { record: ScheduledReminderRecord | null; nextPrefs: ReminderPrefs } {
  cancelPendingReminder();

  if (!prefs.enabled) {
    return { record: null, nextPrefs: prefs };
  }

  const { record, nextPrefs } = buildScheduledReminderRecord(
    target,
    prefs,
    nowMs,
    Math.random,
    basePath
  );
  savePendingReminderRecord(record);

  const capNotif = getCapacitorLocalNotifications();
  if (capNotif?.schedule) {
    try {
      void capNotif.schedule({
        notifications: [
          {
            id: record.id,
            title: record.title,
            body: record.body,
            schedule: { at: new Date(record.triggerAt) },
            extra: { route: record.route },
          },
        ],
      });
    } catch {
      // ignore
    }
  } else if (typeof window !== 'undefined') {
    const delay = Math.max(0, record.triggerAt - Date.now());
    if (delay <= 2_147_483_647) {
      activeWebTimer = setTimeout(() => {
        checkAndFireDueReminder();
      }, delay);
    }
  }

  return { record, nextPrefs };
}

export function checkAndFireDueReminder(nowMs = Date.now()): boolean {
  const current = loadPendingReminderRecord();
  const { shouldFire, updated } = evaluateDueReminderRecord(current, nowMs);
  if (!shouldFire || !updated) return false;
  savePendingReminderRecord(updated);
  fireImmediatePlatformNotification(updated);
  return true;
}

export const reminderScheduler = {
  cancelPending: cancelPendingReminder,
  schedule: scheduleReminderForTarget,
  requestPermission: requestReminderPermission,
  checkAndFireDue: checkAndFireDueReminder,
  loadPending: loadPendingReminderRecord,
};
