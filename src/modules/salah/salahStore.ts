/**
 * Persistent Salah Store & Pure State Transitions.
 *
 * Manages location, Sunni Hanafi calculation preset, ±15m offsets, per-prayer Jama'at
 * times, 1-click All Namaz Alarms, independent Fard/Nafl alarms, and Masjid Auto-Silent.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  CalculationPresetId,
  clampOffsetMinutes,
  DEFAULT_FARD_CONFIGS,
  DEFAULT_MINUTE_OFFSETS,
  DEFAULT_NAFL_CONFIGS,
  FARD_PRAYER_ORDER,
  FardPrayerConfig,
  FardPrayerId,
  MadhabId,
  NaflPrayerConfig,
  NaflPrayerId,
  PrayerMinuteOffsets,
  SalahCalculationConfig,
  SilentMode,
} from './salahEngine';
import {
  getDefaultSalahLocation,
  loadCachedSalahLocation,
  ResolvedSalahLocation,
  saveCachedSalahLocation,
} from './locationService';

export interface SalahStoreState {
  location: ResolvedSalahLocation;
  preset: CalculationPresetId;
  madhab: MadhabId;
  minuteOffsets: PrayerMinuteOffsets;
  fardConfigs: Record<FardPrayerId, FardPrayerConfig>;
  naflConfigs: Record<NaflPrayerId, NaflPrayerConfig>;
  masjidAutoSilentEnabled: boolean;
  autoPauseOnAdhan: boolean;
}

const STORE_STORAGE_KEY = 'lawaih_salah_store_v1';

export function createInitialSalahState(
  location?: ResolvedSalahLocation
): SalahStoreState {
  const loc = location ?? loadCachedSalahLocation() ?? getDefaultSalahLocation();
  return {
    location: loc,
    preset: 'SUNNI_PK_HANAFI',
    madhab: 'hanafi',
    minuteOffsets: { ...DEFAULT_MINUTE_OFFSETS },
    fardConfigs: {
      fajr: { ...DEFAULT_FARD_CONFIGS.fajr },
      dhuhr: { ...DEFAULT_FARD_CONFIGS.dhuhr },
      asr: { ...DEFAULT_FARD_CONFIGS.asr },
      maghrib: { ...DEFAULT_FARD_CONFIGS.maghrib },
      isha: { ...DEFAULT_FARD_CONFIGS.isha },
    },
    naflConfigs: {
      tahajjud: { ...DEFAULT_NAFL_CONFIGS.tahajjud },
      ishraq: { ...DEFAULT_NAFL_CONFIGS.ishraq },
      chasht: { ...DEFAULT_NAFL_CONFIGS.chasht },
    },
    masjidAutoSilentEnabled: false,
    autoPauseOnAdhan: false,
  };
}

export function loadSalahStoreState(): SalahStoreState {
  const base = createInitialSalahState();
  try {
    if (typeof localStorage === 'undefined') return base;
    const raw = localStorage.getItem(STORE_STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<SalahStoreState>;

    const mergedFard = { ...base.fardConfigs };
    if (saved.fardConfigs) {
      for (const id of FARD_PRAYER_ORDER) {
        if (saved.fardConfigs[id]) {
          mergedFard[id] = {
            ...base.fardConfigs[id],
            ...saved.fardConfigs[id],
            id,
          };
        }
      }
    }

    const mergedNafl = { ...base.naflConfigs };
    if (saved.naflConfigs) {
      (['tahajjud', 'ishraq', 'chasht'] as const).forEach((id) => {
        if (saved.naflConfigs?.[id]) {
          mergedNafl[id] = {
            ...base.naflConfigs[id],
            ...saved.naflConfigs[id],
            id,
          };
        }
      });
    }

    const mergedOffsets = { ...base.minuteOffsets };
    if (saved.minuteOffsets) {
      for (const id of FARD_PRAYER_ORDER) {
        if (typeof saved.minuteOffsets[id] === 'number') {
          mergedOffsets[id] = clampOffsetMinutes(saved.minuteOffsets[id]);
        }
      }
    }

    return {
      location: saved.location?.name ? { ...base.location, ...saved.location } : base.location,
      preset: saved.preset || base.preset,
      madhab: saved.madhab === 'shafii' ? 'shafii' : 'hanafi',
      minuteOffsets: mergedOffsets,
      fardConfigs: mergedFard,
      naflConfigs: mergedNafl,
      masjidAutoSilentEnabled: Boolean(saved.masjidAutoSilentEnabled),
      autoPauseOnAdhan: Boolean(saved.autoPauseOnAdhan),
    };
  } catch {
    return base;
  }
}

export function persistSalahStoreState(state: SalahStoreState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORE_STORAGE_KEY, JSON.stringify(state));
    }
    saveCachedSalahLocation(state.location);
  } catch {
    // Ignore storage errors
  }
}

/** True when all 5 Fard prayer reminders are enabled. */
export function areAllNamazAlarmsEnabled(state: SalahStoreState): boolean {
  return FARD_PRAYER_ORDER.every((id) => state.fardConfigs[id].alarmEnabled);
}

/** Count of enabled Fard prayer reminders (0..5). */
export function countEnabledFardAlarms(state: SalahStoreState): number {
  return FARD_PRAYER_ORDER.filter((id) => state.fardConfigs[id].alarmEnabled).length;
}

/** Pure transition: 1-click master All Namaz Alarms toggle flips all 5 Fard prayers simultaneously. */
export function applyToggleAllNamazAlarms(
  state: SalahStoreState,
  enabled?: boolean
): SalahStoreState {
  const target = typeof enabled === 'boolean' ? enabled : !areAllNamazAlarmsEnabled(state);
  const nextFard = { ...state.fardConfigs };
  for (const id of FARD_PRAYER_ORDER) {
    nextFard[id] = { ...nextFard[id], alarmEnabled: target };
  }
  return { ...state, fardConfigs: nextFard };
}

/** Pure transition: Toggle individual Fard prayer 5-min-early alarm. */
export function applyToggleFardAlarm(
  state: SalahStoreState,
  prayerId: FardPrayerId,
  enabled?: boolean
): SalahStoreState {
  const current = state.fardConfigs[prayerId];
  const nextVal = typeof enabled === 'boolean' ? enabled : !current.alarmEnabled;
  return {
    ...state,
    fardConfigs: {
      ...state.fardConfigs,
      [prayerId]: { ...current, alarmEnabled: nextVal },
    },
  };
}

/** Pure transition: Toggle individual Nafl prayer (Tahajjud / Ishraq / Chasht) alarm. */
export function applyToggleNaflAlarm(
  state: SalahStoreState,
  naflId: NaflPrayerId,
  enabled?: boolean
): SalahStoreState {
  const current = state.naflConfigs[naflId];
  const nextVal = typeof enabled === 'boolean' ? enabled : !current.alarmEnabled;
  return {
    ...state,
    naflConfigs: {
      ...state.naflConfigs,
      [naflId]: { ...current, alarmEnabled: nextVal },
    },
  };
}

/** Pure transition: Update Jama'at fixed time ("HH:mm") or offset, duration, silentMode, or autoSilentEnabled. */
export function applyUpdateFardConfig(
  state: SalahStoreState,
  prayerId: FardPrayerId,
  patch: Partial<Omit<FardPrayerConfig, 'id'>>
): SalahStoreState {
  const current = state.fardConfigs[prayerId];
  return {
    ...state,
    fardConfigs: {
      ...state.fardConfigs,
      [prayerId]: {
        ...current,
        ...patch,
        id: prayerId,
      },
    },
  };
}

/** Pure transition: Update per-prayer ±15 min calculation offset. */
export function applyPrayerMinuteOffset(
  state: SalahStoreState,
  prayerId: FardPrayerId,
  offsetMin: number
): SalahStoreState {
  return {
    ...state,
    minuteOffsets: {
      ...state.minuteOffsets,
      [prayerId]: clampOffsetMinutes(offsetMin),
    },
  };
}

/** Pure transition: Update Chasht custom reminder anchor ("HH:mm" or undefined for default). */
export function applyChashtCustomTime(
  state: SalahStoreState,
  customAnchorTime?: string
): SalahStoreState {
  return {
    ...state,
    naflConfigs: {
      ...state.naflConfigs,
      chasht: {
        ...state.naflConfigs.chasht,
        customAnchorTime: customAnchorTime || undefined,
      },
    },
  };
}

/** Extract pure SalahCalculationConfig from store state. */
export function toCalculationConfig(state: SalahStoreState): SalahCalculationConfig {
  return {
    latitude: state.location.latitude,
    longitude: state.location.longitude,
    preset: state.preset,
    madhab: state.madhab,
    minuteOffsets: state.minuteOffsets,
    chashtCustomTime: state.naflConfigs.chasht.customAnchorTime,
  };
}

// Keep legacy localUserData SalahSettings synced so mediaEngine auto-pause & HijriScreen work seamlessly
function syncLegacySalahSettings(state: SalahStoreState): void {
  import('../../services/localUserData')
    .then(async ({ getSalahSettings, saveSalahSettings }) => {
      const existing = await getSalahSettings();
      const legacyMethod =
        state.preset === 'MWL'
          ? 'mwl'
          : state.preset === 'UMM_AL_QURA'
          ? 'umm_al_qura'
          : state.preset === 'ISNA'
          ? 'isna'
          : 'karachi';
      await saveSalahSettings({
        ...existing,
        madhab: state.madhab,
        calculationMethod: legacyMethod,
        latitude: state.location.latitude,
        longitude: state.location.longitude,
        cityLabel: state.location.pillLabel,
        autoPauseOnAdhan: state.autoPauseOnAdhan,
      });
    })
    .catch(() => {
      // Safe no-op in non-app test environments
    });
}

const listeners = new Set<(state: SalahStoreState) => void>();
let sharedState: SalahStoreState | null = null;

function getSharedState(): SalahStoreState {
  if (!sharedState) {
    sharedState = loadSalahStoreState();
  }
  return sharedState;
}

function commitState(next: SalahStoreState): void {
  sharedState = next;
  persistSalahStoreState(next);
  syncLegacySalahSettings(next);
  listeners.forEach((fn) => fn(next));
}

export function useSalahStore() {
  const [state, setState] = useState<SalahStoreState>(() => getSharedState());

  useEffect(() => {
    const onChange = (next: SalahStoreState) => setState(next);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const update = useCallback((updater: (prev: SalahStoreState) => SalahStoreState) => {
    const next = updater(getSharedState());
    commitState(next);
    return next;
  }, []);

  const toggleAllNamazAlarms = useCallback(
    (enabled?: boolean) => update((prev) => applyToggleAllNamazAlarms(prev, enabled)),
    [update]
  );

  const toggleFardAlarm = useCallback(
    (id: FardPrayerId, enabled?: boolean) => update((prev) => applyToggleFardAlarm(prev, id, enabled)),
    [update]
  );

  const toggleNaflAlarm = useCallback(
    (id: NaflPrayerId, enabled?: boolean) => update((prev) => applyToggleNaflAlarm(prev, id, enabled)),
    [update]
  );

  const updateFardConfig = useCallback(
    (id: FardPrayerId, patch: Partial<Omit<FardPrayerConfig, 'id'>>) =>
      update((prev) => applyUpdateFardConfig(prev, id, patch)),
    [update]
  );

  const setMasjidAutoSilentEnabled = useCallback(
    (enabled: boolean) => update((prev) => ({ ...prev, masjidAutoSilentEnabled: enabled })),
    [update]
  );

  const setFardAutoSilent = useCallback(
    (id: FardPrayerId, enabled: boolean) =>
      update((prev) => applyUpdateFardConfig(prev, id, { autoSilentEnabled: enabled })),
    [update]
  );

  const setFardSilentMode = useCallback(
    (id: FardPrayerId, silentMode: SilentMode) =>
      update((prev) => applyUpdateFardConfig(prev, id, { silentMode })),
    [update]
  );

  const setPreset = useCallback(
    (preset: CalculationPresetId) => update((prev) => ({ ...prev, preset })),
    [update]
  );

  const setMadhab = useCallback(
    (madhab: MadhabId) => update((prev) => ({ ...prev, madhab })),
    [update]
  );

  const setPrayerOffset = useCallback(
    (id: FardPrayerId, offsetMin: number) =>
      update((prev) => applyPrayerMinuteOffset(prev, id, offsetMin)),
    [update]
  );

  const setChashtCustomTime = useCallback(
    (hhmm?: string) => update((prev) => applyChashtCustomTime(prev, hhmm)),
    [update]
  );

  const setLocation = useCallback(
    (location: ResolvedSalahLocation) => update((prev) => ({ ...prev, location })),
    [update]
  );

  const setAutoPauseOnAdhan = useCallback(
    (enabled: boolean) => update((prev) => ({ ...prev, autoPauseOnAdhan: enabled })),
    [update]
  );

  return {
    state,
    allNamazAlarmsEnabled: areAllNamazAlarmsEnabled(state),
    enabledFardAlarmCount: countEnabledFardAlarms(state),
    toggleAllNamazAlarms,
    toggleFardAlarm,
    toggleNaflAlarm,
    updateFardConfig,
    setMasjidAutoSilentEnabled,
    setFardAutoSilent,
    setFardSilentMode,
    setPreset,
    setMadhab,
    setPrayerOffset,
    setChashtCustomTime,
    setLocation,
    setAutoPauseOnAdhan,
  };
}
