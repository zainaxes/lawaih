import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  ChevronDown,
  ChevronUp,
  Compass,
  MapPin,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CityRecord } from './data/pakistanCities';
import { detectGpsSalahLocation, selectManualCity } from './locationService';
import {
  CALCULATION_PRESETS,
  computeDailySalahSchedule,
  computePrayerProgress,
  FARD_PRAYER_ORDER,
  FardPrayerId,
  formatClockTime,
  formatHHMM,
  NAFL_PRAYER_ORDER,
  PRAYER_LABELS,
  resolveJamaatTime,
} from './salahEngine';
import {
  checkAndroidSilentPermission,
  isAndroidCapacitor,
  requestAndroidSilentPermission,
  requestWebNotificationPermission,
  syncSalahSchedules,
} from './salahScheduler';
import { toCalculationConfig, useSalahStore } from './salahStore';
import {
  CitySelectorModal,
  JamaatEditorModal,
  SalahSettingsModal,
} from './SalahModals';

export interface SalahScreenProps {
  onBack?: () => void;
  initialSection?: 'times' | 'qibla';
}

const C = {
  base: '#0A0B0C',
  surface: '#141416',
  surfaceElevated: '#1C1D20',
  hairline: 'rgba(255,255,255,0.07)',
  hairlineStrong: 'rgba(255,255,255,0.12)',
  textPrimary: '#E5E5E7',
  textMuted: '#8E9696',
  accent: '#348888',
  accentSurface: '#162424',
};

const ToggleSwitch: React.FC<{
  checked: boolean;
  label: string;
  onChange: () => void;
}> = ({ checked, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onChange}
    style={{
      width: 40,
      height: 22,
      borderRadius: 999,
      border: 'none',
      padding: 2,
      backgroundColor: checked ? C.accent : C.surfaceElevated,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: checked ? 'flex-end' : 'flex-start',
      cursor: 'pointer',
      flexShrink: 0,
      transition: 'background-color 150ms ease',
    }}
  >
    <span
      style={{
        width: 18,
        height: 18,
        borderRadius: '50%',
        backgroundColor: C.textPrimary,
      }}
    />
  </button>
);

export const SalahScreen: React.FC<SalahScreenProps> = ({
  onBack,
  initialSection = 'times',
}) => {
  const {
    state,
    allNamazAlarmsEnabled,
    toggleAllNamazAlarms,
    toggleFardAlarm,
    toggleNaflAlarm,
    updateFardConfig,
    setMasjidAutoSilentEnabled,
    setFardAutoSilent,
    setPreset,
    setMadhab,
    setPrayerOffset,
    setChashtCustomTime,
    setLocation,
    setAutoPauseOnAdhan,
  } = useSalahStore();

  const [now, setNow] = useState(() => new Date());
  const [activeView, setActiveView] = useState<'times' | 'qibla'>(initialSection);
  const [cityModalOpen, setCityModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [editingJamaatPrayer, setEditingJamaatPrayer] = useState<FardPrayerId | null>(null);
  const [nawafilExpanded, setNawafilExpanded] = useState(true);
  const [editingChasht, setEditingChasht] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const isAndroid = useMemo(() => isAndroidCapacitor(), []);
  const [dndGranted, setDndGranted] = useState<boolean>(false);

  useEffect(() => {
    setActiveView(initialSection);
  }, [initialSection]);

  // 1-second live tick for countdown & midnight rollover
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Check native Android DND permission when mounting or returning to app
  useEffect(() => {
    if (!isAndroid) return;
    let mounted = true;
    const refreshPerm = () => {
      checkAndroidSilentPermission().then((res) => {
        if (mounted) setDndGranted(res.granted);
      });
    };
    refreshPerm();
    const onFocus = () => refreshPerm();
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onFocus);
      document.addEventListener('visibilitychange', onFocus);
    }
    return () => {
      mounted = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onFocus);
        document.removeEventListener('visibilitychange', onFocus);
      }
    };
  }, [isAndroid]);

  // Re-sync 7-day 5-min-early reminders & Auto-Silent windows whenever state changes
  useEffect(() => {
    syncSalahSchedules(state, new Date()).catch(() => {});
  }, [state]);

  const calcConfig = useMemo(() => toCalculationConfig(state), [state]);
  const utcOffsetMin = state.location.countryCode === 'PK' ? 300 : undefined;
  const schedule = useMemo(
    () => computeDailySalahSchedule(calcConfig, now),
    [calcConfig, now]
  );
  const progress = useMemo(
    () => computePrayerProgress(calcConfig, now),
    [calcConfig, now]
  );

  const presetShortLabel = useMemo(() => {
    return (
      CALCULATION_PRESETS.find((p) => p.id === state.preset)?.shortLabel || 'Karachi 18°/18°'
    );
  }, [state.preset]);

  const handleToggleAllAlarms = () => {
    const nextVal = !allNamazAlarmsEnabled;
    if (nextVal && !isAndroid) {
      requestWebNotificationPermission().catch(() => {});
    }
    toggleAllNamazAlarms(nextVal);
  };

  const handleToggleFardBell = (id: FardPrayerId) => {
    const nextVal = !state.fardConfigs[id].alarmEnabled;
    if (nextVal && !isAndroid) {
      requestWebNotificationPermission().catch(() => {});
    }
    toggleFardAlarm(id, nextVal);
  };

  const handleToggleNaflBell = (id: 'tahajjud' | 'ishraq' | 'chasht') => {
    const nextVal = !state.naflConfigs[id].alarmEnabled;
    if (nextVal && !isAndroid) {
      requestWebNotificationPermission().catch(() => {});
    }
    toggleNaflAlarm(id, nextVal);
  };

  const handleToggleMasjidAutoSilent = async () => {
    if (!isAndroid) return;
    if (!state.masjidAutoSilentEnabled) {
      const perm = await checkAndroidSilentPermission();
      setDndGranted(perm.granted);
      if (!perm.granted) {
        await requestAndroidSilentPermission();
        return;
      }
      setMasjidAutoSilentEnabled(true);
    } else {
      setMasjidAutoSilentEnabled(false);
    }
  };

  const handleSelectCity = (city: CityRecord) => {
    const loc = selectManualCity(city);
    setLocation(loc);
    setGpsError(null);
    setCityModalOpen(false);
  };

  const handleDetectGps = async () => {
    setDetectingGps(true);
    setGpsError(null);
    try {
      const res = await detectGpsSalahLocation();
      if (res.ok) {
        setLocation(res.location);
        setCityModalOpen(false);
      } else {
        setGpsError(res.error || 'Unable to detect GPS location');
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const bearingDeg = Math.round(schedule.qiblaBearing);

  return (
    <div
      style={{
        minHeight: '100%',
        backgroundColor: C.base,
        color: C.textPrimary,
        padding: '14px 16px 120px',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 720,
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        {/* Top Header: Back + City Selector + Qibla + Settings */}
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            minHeight: 44,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            {onBack ? (
              <button
                type="button"
                aria-label="Back"
                onClick={onBack}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 8,
                  border: `1px solid ${C.hairline}`,
                  backgroundColor: C.surface,
                  color: C.textPrimary,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <ArrowLeft size={16} strokeWidth={1.5} />
              </button>
            ) : null}

            <button
              type="button"
              aria-label={`Change location, current ${state.location.pillLabel}`}
              onClick={() => setCityModalOpen(true)}
              style={{
                height: 36,
                padding: '0 12px',
                borderRadius: 8,
                border: `1px solid ${C.hairline}`,
                backgroundColor: C.surface,
                color: C.textPrimary,
                fontSize: 13.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                maxWidth: 230,
                whiteSpace: 'nowrap',
              }}
            >
              <MapPin size={14} strokeWidth={1.5} color={C.accent} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {state.location.pillLabel}
              </span>
              <ChevronDown
                size={14}
                strokeWidth={1.5}
                color={C.textMuted}
                style={{ flexShrink: 0 }}
              />
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              aria-label={activeView === 'qibla' ? 'Show prayer times' : 'Show Qibla compass'}
              aria-pressed={activeView === 'qibla'}
              onClick={() => setActiveView((v) => (v === 'qibla' ? 'times' : 'qibla'))}
              style={{
                height: 36,
                padding: '0 11px',
                borderRadius: 8,
                border: `1px solid ${activeView === 'qibla' ? C.accent : C.hairline}`,
                backgroundColor: activeView === 'qibla' ? C.accentSurface : C.surface,
                color: activeView === 'qibla' ? C.textPrimary : C.textMuted,
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <Compass
                size={14}
                strokeWidth={1.5}
                color={activeView === 'qibla' ? C.accent : C.textMuted}
              />
              <span>{bearingDeg}°</span>
            </button>

            <button
              type="button"
              aria-label="Salah calculation settings"
              onClick={() => setSettingsModalOpen(true)}
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                border: `1px solid ${C.hairline}`,
                backgroundColor: C.surface,
                color: C.textPrimary,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Settings2 size={16} strokeWidth={1.5} />
            </button>
          </div>
        </header>

        {activeView === 'qibla' ? (
          /* Minimalist Qibla View */
          <section
            aria-label="Qibla Compass"
            style={{
              backgroundColor: C.surface,
              border: `1px solid ${C.hairline}`,
              borderRadius: 12,
              padding: '24px 16px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: C.textPrimary, fontSize: 16, fontWeight: 600 }}>
                Qibla Direction
              </div>
              <div
                style={{
                  color: C.accent,
                  fontSize: 22,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  marginTop: 2,
                }}
              >
                {bearingDeg}° from North
              </div>
            </div>

            <svg width="200" height="200" viewBox="0 0 200 200" role="img" aria-label={`Qibla bearing ${bearingDeg} degrees`}>
              <circle
                cx="100"
                cy="100"
                r="88"
                stroke={C.hairlineStrong}
                strokeWidth="1.5"
                fill={C.base}
              />
              <circle
                cx="100"
                cy="100"
                r="66"
                stroke="rgba(52,136,136,0.28)"
                strokeWidth="1"
                fill="none"
              />
              <text
                x="100"
                y="26"
                textAnchor="middle"
                fill={C.textMuted}
                fontSize="11"
                fontWeight="600"
              >
                N
              </text>
              <polygon
                points="100,32 108,104 100,92 92,104"
                fill={C.accent}
                transform={`rotate(${bearingDeg} 100 100)`}
              />
              <polygon
                points="100,168 106,104 100,112 94,104"
                fill="#2E3034"
                transform={`rotate(${bearingDeg} 100 100)`}
              />
              <circle cx="100" cy="100" r="5" fill={C.textPrimary} />
            </svg>

            <div style={{ color: C.textMuted, fontSize: 12 }}>
              {state.location.pillLabel} · {state.location.latitude.toFixed(2)}°N,{' '}
              {state.location.longitude.toFixed(2)}°E
            </div>
          </section>
        ) : (
          <>
            {/* Compact Hero Strip */}
            <section
              aria-label="Next prayer summary"
              style={{
                backgroundColor: C.surface,
                border: `1px solid ${C.hairline}`,
                borderRadius: 12,
                padding: '14px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
                  <span
                    style={{
                      color: C.textPrimary,
                      fontSize: 22,
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                    }}
                  >
                    {progress.nextPrayerLabel}
                  </span>
                  <span
                    style={{
                      color: C.accent,
                      fontSize: 14,
                      fontWeight: 600,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {progress.countdownShort}
                  </span>
                </div>

                <div
                  style={{
                    color: C.textPrimary,
                    fontSize: 15,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formatClockTime(progress.nextPrayerTime, utcOffsetMin)}
                </div>
              </div>

              {/* Hairline #348888 Progress Bar */}
              <div
                aria-hidden="true"
                style={{
                  width: '100%',
                  height: 2,
                  backgroundColor: C.hairline,
                  borderRadius: 2,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.round(progress.progressRatio * 100)}%`,
                    height: '100%',
                    backgroundColor: C.accent,
                    transition: 'width 400ms linear',
                  }}
                />
              </div>

              {/* Single Muted Makruh / Sun Boundary Row */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  color: C.textMuted,
                  fontSize: 12,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <span>
                  Sunrise {formatClockTime(schedule.makruh.sunrise.start, utcOffsetMin)} · Zawal{' '}
                  {formatClockTime(schedule.makruh.zawal.start, utcOffsetMin)} · Sunset{' '}
                  {formatClockTime(schedule.makruh.sunset.start, utcOffsetMin)}
                </span>
                <span>
                  {state.madhab === 'hanafi' ? 'Hanafi' : "Shafi'i"} · {presetShortLabel}
                </span>
              </div>
            </section>

            {/* Quick Controls Row */}
            <section
              aria-label="Alarm and Auto-Silent controls"
              style={{
                backgroundColor: C.surface,
                border: `1px solid ${C.hairline}`,
                borderRadius: 12,
                padding: '12px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Bell
                    size={15}
                    strokeWidth={1.5}
                    color={allNamazAlarmsEnabled ? C.accent : C.textMuted}
                  />
                  <span style={{ color: C.textPrimary, fontSize: 13.5, fontWeight: 600 }}>
                    All Namaz Alarms
                  </span>
                </div>
                <ToggleSwitch
                  checked={allNamazAlarmsEnabled}
                  label="All Namaz Alarms"
                  onChange={handleToggleAllAlarms}
                />
              </div>

              <div style={{ height: 1, backgroundColor: C.hairline }} />

              {isAndroid ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <VolumeX
                      size={15}
                      strokeWidth={1.5}
                      color={state.masjidAutoSilentEnabled ? C.accent : C.textMuted}
                    />
                    <span style={{ color: C.textPrimary, fontSize: 13.5, fontWeight: 600 }}>
                      Masjid Auto-Silent
                    </span>
                    <span
                      style={{
                        color: C.textMuted,
                        fontSize: 11.5,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      ±5m
                    </span>
                    {!dndGranted ? (
                      <span style={{ color: C.accent, fontSize: 11.5 }}>· Allow DND</span>
                    ) : null}
                  </div>
                  <ToggleSwitch
                    checked={state.masjidAutoSilentEnabled}
                    label="Masjid Auto-Silent"
                    onChange={handleToggleMasjidAutoSilent}
                  />
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    color: C.textMuted,
                    fontSize: 12.5,
                  }}
                >
                  <VolumeX size={14} strokeWidth={1.5} color={C.textMuted} />
                  <span>Auto-Silent available on Taffarus Android app</span>
                </div>
              )}

              <div style={{ color: C.textMuted, fontSize: 11.5 }}>
                Reminders fire 5 min before each time
              </div>
            </section>

            {/* 5 Fard Prayer Tabular List */}
            <section
              aria-label="Daily Fard prayers"
              style={{
                backgroundColor: C.surface,
                border: `1px solid ${C.hairline}`,
                borderRadius: 12,
                overflow: 'hidden',
              }}
            >
              {/* Column Headers */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(74px, 1.1fr) minmax(74px, 1fr) minmax(82px, 1fr) 40px 40px',
                  alignItems: 'center',
                  gap: 6,
                  padding: '9px 14px',
                  borderBottom: `1px solid ${C.hairline}`,
                  color: C.textMuted,
                  fontSize: 11.5,
                  fontWeight: 500,
                }}
              >
                <span>Prayer</span>
                <span style={{ textAlign: 'right' }}>Azan</span>
                <span style={{ textAlign: 'right' }}>Jama&apos;at</span>
                <span style={{ textAlign: 'center' }}>Alert</span>
                <span style={{ textAlign: 'center' }}>Silent</span>
              </div>

              {FARD_PRAYER_ORDER.map((id, idx) => {
                const cfg = state.fardConfigs[id];
                const azanTime = schedule.fard[id];
                const jamaatTime = resolveJamaatTime(azanTime, cfg, utcOffsetMin);
                const isNextOrCurrent = progress.nextPrayerId === id;
                const label = PRAYER_LABELS[id];

                return (
                  <div
                    key={id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(74px, 1.1fr) minmax(74px, 1fr) minmax(82px, 1fr) 40px 40px',
                      alignItems: 'center',
                      gap: 6,
                      minHeight: 50,
                      padding: '6px 14px',
                      borderBottom:
                        idx < FARD_PRAYER_ORDER.length - 1 ? `1px solid ${C.hairline}` : 'none',
                      borderLeft: isNextOrCurrent
                        ? `2px solid ${C.accent}`
                        : '2px solid transparent',
                      backgroundColor: isNextOrCurrent ? C.accentSurface : 'transparent',
                    }}
                  >
                    {/* Prayer Name */}
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          color: C.textPrimary,
                          fontSize: 14,
                          fontWeight: isNextOrCurrent ? 600 : 500,
                        }}
                      >
                        {label}
                      </div>
                    </div>

                    {/* Azan Time */}
                    <div
                      style={{
                        textAlign: 'right',
                        color: C.textPrimary,
                        fontSize: 13,
                        fontWeight: 500,
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {formatClockTime(azanTime, utcOffsetMin)}
                    </div>

                    {/* Tappable Jama'at Time */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        aria-label={`Edit ${label} Jama'at time, currently ${formatClockTime(jamaatTime, utcOffsetMin)}`}
                        onClick={() => setEditingJamaatPrayer(id)}
                        style={{
                          height: 32,
                          padding: '0 8px',
                          borderRadius: 6,
                          border: `1px solid ${C.hairline}`,
                          backgroundColor: C.surfaceElevated,
                          color: C.textPrimary,
                          fontSize: 12.5,
                          fontWeight: 600,
                          fontVariantNumeric: 'tabular-nums',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatClockTime(jamaatTime, utcOffsetMin)}
                      </button>
                    </div>

                    {/* Bell Toggle (5m early) */}
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                      <button
                        type="button"
                        aria-label={`${cfg.alarmEnabled ? 'Disable' : 'Enable'} ${label} 5-minute reminder`}
                        aria-pressed={cfg.alarmEnabled}
                        onClick={() => handleToggleFardBell(id)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 8,
                          border: `1px solid ${cfg.alarmEnabled ? C.accent : 'transparent'}`,
                          backgroundColor: cfg.alarmEnabled ? C.accentSurface : 'transparent',
                          color: cfg.alarmEnabled ? C.accent : C.textMuted,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        {cfg.alarmEnabled ? (
                          <Bell size={15} strokeWidth={1.6} />
                        ) : (
                          <BellOff size={15} strokeWidth={1.5} />
                        )}
                      </button>
                    </div>

                    {/* Per-Prayer Silent Toggle */}
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                      <button
                        type="button"
                        aria-label={`${cfg.autoSilentEnabled ? 'Disable' : 'Enable'} ${label} auto-silent`}
                        aria-pressed={cfg.autoSilentEnabled}
                        onClick={() => setFardAutoSilent(id, !cfg.autoSilentEnabled)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 8,
                          border: `1px solid ${
                            cfg.autoSilentEnabled && (isAndroid ? state.masjidAutoSilentEnabled : true)
                              ? C.hairlineStrong
                              : 'transparent'
                          }`,
                          backgroundColor: 'transparent',
                          color: cfg.autoSilentEnabled
                            ? isAndroid && state.masjidAutoSilentEnabled
                              ? C.accent
                              : C.textPrimary
                            : C.textMuted,
                          opacity: isAndroid ? 1 : 0.65,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        {cfg.autoSilentEnabled ? (
                          <VolumeX size={15} strokeWidth={1.5} />
                        ) : (
                          <Volume2 size={15} strokeWidth={1.5} />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Collapsible Nawafil Section (Tahajjud, Ishraq, Chasht) */}
            <section
              aria-label="Nawafil prayer times"
              style={{
                backgroundColor: C.surface,
                border: `1px solid ${C.hairline}`,
                borderRadius: 12,
                overflow: 'hidden',
              }}
            >
              <button
                type="button"
                aria-expanded={nawafilExpanded}
                onClick={() => setNawafilExpanded((v) => !v)}
                style={{
                  width: '100%',
                  minHeight: 44,
                  padding: '10px 16px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ color: C.textPrimary, fontSize: 13.5, fontWeight: 600 }}>
                    Nawafil
                  </span>
                  <span style={{ color: C.textMuted, fontSize: 12 }}>
                    Tahajjud · Ishraq · Chasht
                  </span>
                </div>
                {nawafilExpanded ? (
                  <ChevronUp size={16} strokeWidth={1.5} color={C.textMuted} />
                ) : (
                  <ChevronDown size={16} strokeWidth={1.5} color={C.textMuted} />
                )}
              </button>

              {nawafilExpanded ? (
                <div style={{ borderTop: `1px solid ${C.hairline}` }}>
                  {NAFL_PRAYER_ORDER.map((id, idx) => {
                    const naflData = schedule.nawafil[id];
                    const cfg = state.naflConfigs[id];
                    const label = PRAYER_LABELS[id];
                    const subtitle =
                      id === 'tahajjud'
                        ? `Last third · until ${formatClockTime(naflData.end, utcOffsetMin)}`
                        : id === 'ishraq'
                        ? `Sunrise +20m`
                        : `${formatClockTime(naflData.start, utcOffsetMin)} – ${formatClockTime(naflData.end, utcOffsetMin)}`;

                    return (
                      <div
                        key={id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          minHeight: 48,
                          padding: '8px 16px',
                          borderBottom:
                            idx < NAFL_PRAYER_ORDER.length - 1
                              ? `1px solid ${C.hairline}`
                              : 'none',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ color: C.textPrimary, fontSize: 13.5, fontWeight: 500 }}>
                            {label}
                          </div>
                          <div
                            style={{
                              color: C.textMuted,
                              fontSize: 11.5,
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {subtitle}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {id === 'chasht' && editingChasht ? (
                            <input
                              type="time"
                              aria-label="Chasht reminder time"
                              value={formatHHMM(naflData.anchor, utcOffsetMin)}
                              onChange={(e) => {
                                setChashtCustomTime(e.target.value);
                                setEditingChasht(false);
                              }}
                              onBlur={() => setEditingChasht(false)}
                              autoFocus
                              style={{
                                height: 30,
                                padding: '0 8px',
                                borderRadius: 6,
                                border: `1px solid ${C.accent}`,
                                backgroundColor: C.base,
                                color: C.textPrimary,
                                fontSize: 12.5,
                                fontVariantNumeric: 'tabular-nums',
                                colorScheme: 'dark',
                              }}
                            />
                          ) : id === 'chasht' ? (
                            <button
                              type="button"
                              aria-label={`Edit Chasht reminder time, currently ${formatClockTime(naflData.anchor, utcOffsetMin)}`}
                              onClick={() => setEditingChasht(true)}
                              style={{
                                height: 30,
                                padding: '0 8px',
                                borderRadius: 6,
                                border: `1px solid ${C.hairline}`,
                                backgroundColor: C.surfaceElevated,
                                color: C.textPrimary,
                                fontSize: 12.5,
                                fontWeight: 600,
                                fontVariantNumeric: 'tabular-nums',
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {formatClockTime(naflData.anchor, utcOffsetMin)}
                            </button>
                          ) : (
                            <span
                              style={{
                                color: C.textPrimary,
                                fontSize: 13,
                                fontWeight: 600,
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {formatClockTime(naflData.anchor, utcOffsetMin)}
                            </span>
                          )}

                          <button
                            type="button"
                            aria-label={`${cfg.alarmEnabled ? 'Disable' : 'Enable'} ${label} 5-minute reminder`}
                            aria-pressed={cfg.alarmEnabled}
                            onClick={() => handleToggleNaflBell(id)}
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 8,
                              border: `1px solid ${cfg.alarmEnabled ? C.accent : 'transparent'}`,
                              backgroundColor: cfg.alarmEnabled ? C.accentSurface : 'transparent',
                              color: cfg.alarmEnabled ? C.accent : C.textMuted,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            {cfg.alarmEnabled ? (
                              <Bell size={15} strokeWidth={1.6} />
                            ) : (
                              <BellOff size={15} strokeWidth={1.5} />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>
          </>
        )}
      </div>

      {/* Modals */}
      <CitySelectorModal
        open={cityModalOpen}
        currentCityId={state.location.cityId}
        detectingGps={detectingGps}
        gpsError={gpsError}
        onClose={() => setCityModalOpen(false)}
        onSelectCity={handleSelectCity}
        onDetectGps={handleDetectGps}
      />

      <SalahSettingsModal
        open={settingsModalOpen}
        preset={state.preset}
        madhab={state.madhab}
        minuteOffsets={state.minuteOffsets}
        autoPauseOnAdhan={state.autoPauseOnAdhan}
        onClose={() => setSettingsModalOpen(false)}
        onSelectPreset={setPreset}
        onSelectMadhab={setMadhab}
        onChangeOffset={setPrayerOffset}
        onResetOffsets={() => {
          FARD_PRAYER_ORDER.forEach((id) => setPrayerOffset(id, 0));
        }}
        onToggleAutoPause={setAutoPauseOnAdhan}
      />

      <JamaatEditorModal
        key={editingJamaatPrayer || 'none'}
        prayerId={editingJamaatPrayer}
        azanTime={editingJamaatPrayer ? schedule.fard[editingJamaatPrayer] : null}
        config={editingJamaatPrayer ? state.fardConfigs[editingJamaatPrayer] : null}
        utcOffsetMinutes={utcOffsetMin}
        onClose={() => setEditingJamaatPrayer(null)}
        onSave={(patch) => {
          if (editingJamaatPrayer) {
            updateFardConfig(editingJamaatPrayer, patch);
          }
        }}
      />
    </div>
  );
};
