import React, { useMemo, useState } from 'react';
import {
  Check,
  Crosshair,
  Minus,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { CityRecord } from './data/pakistanCities';
import { searchSalahCities } from './locationService';
import {
  addMinutes,
  CALCULATION_PRESETS,
  CalculationPresetId,
  FARD_PRAYER_ORDER,
  FardPrayerConfig,
  FardPrayerId,
  formatClockTime,
  formatHHMM,
  MadhabId,
  MAX_OFFSET_MIN,
  PRAYER_LABELS,
  PrayerMinuteOffsets,
  resolveJamaatTime,
  SILENT_BUFFER_MIN,
  SilentMode,
} from './salahEngine';

const COLORS = {
  base: '#0A0B0C',
  surface: '#141416',
  surfaceElevated: '#1C1D20',
  border: 'rgba(255,255,255,0.07)',
  borderStrong: 'rgba(255,255,255,0.14)',
  textPrimary: '#E5E5E7',
  textMuted: '#8E9696',
  accent: '#348888',
  accentSurface: '#162424',
};

/* ============================================================================
 * 1. Offline City & GPS Selector Modal
 * ============================================================================ */

interface CitySelectorModalProps {
  open: boolean;
  currentCityId: string;
  detectingGps: boolean;
  gpsError: string | null;
  onClose: () => void;
  onSelectCity: (city: CityRecord) => void;
  onDetectGps: () => void;
}

export const CitySelectorModal: React.FC<CitySelectorModalProps> = ({
  open,
  currentCityId,
  detectingGps,
  gpsError,
  onClose,
  onSelectCity,
  onDetectGps,
}) => {
  const [query, setQuery] = useState('');

  const results = useMemo(() => searchSalahCities(query, 32), [query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Select prayer city"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 950,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 440,
          maxHeight: '82vh',
          backgroundColor: COLORS.surface,
          border: `1px solid ${COLORS.borderStrong}`,
          borderRadius: 12,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: `1px solid ${COLORS.border}`,
          }}
        >
          <span
            style={{
              color: COLORS.textPrimary,
              fontSize: 15,
              fontWeight: 600,
              letterSpacing: '-0.01em',
            }}
          >
            Location
          </span>
          <button
            type="button"
            aria-label="Close location selector"
            onClick={onClose}
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              border: `1px solid ${COLORS.border}`,
              backgroundColor: 'transparent',
              color: COLORS.textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <div
              style={{
                flex: 1,
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <Search
                size={15}
                strokeWidth={1.5}
                color={COLORS.textMuted}
                style={{ position: 'absolute', left: 11, pointerEvents: 'none' }}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search city or tehsil (e.g. Layyah, Multan)"
                aria-label="Search city"
                autoFocus
                style={{
                  width: '100%',
                  height: 38,
                  paddingLeft: 34,
                  paddingRight: 10,
                  borderRadius: 8,
                  border: `1px solid ${COLORS.borderStrong}`,
                  backgroundColor: COLORS.base,
                  color: COLORS.textPrimary,
                  fontSize: 13.5,
                  outline: 'none',
                }}
              />
            </div>

            <button
              type="button"
              onClick={onDetectGps}
              disabled={detectingGps}
              aria-label="Detect location via GPS"
              style={{
                height: 38,
                padding: '0 12px',
                borderRadius: 8,
                border: `1px solid ${COLORS.accent}`,
                backgroundColor: COLORS.accentSurface,
                color: COLORS.textPrimary,
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: detectingGps ? 'wait' : 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <Crosshair size={14} strokeWidth={1.5} color={COLORS.accent} />
              <span>{detectingGps ? 'Locating' : 'GPS'}</span>
            </button>
          </div>

          {gpsError ? (
            <div style={{ fontSize: 12, color: COLORS.textMuted }}>{gpsError}</div>
          ) : null}
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            borderTop: `1px solid ${COLORS.border}`,
          }}
        >
          {results.length === 0 ? (
            <div
              style={{
                padding: '28px 16px',
                textAlign: 'center',
                color: COLORS.textMuted,
                fontSize: 13,
              }}
            >
              No matching city found
            </div>
          ) : (
            results.map((city) => {
              const selected = city.id === currentCityId;
              return (
                <button
                  key={city.id}
                  type="button"
                  onClick={() => {
                    onSelectCity(city);
                    setQuery('');
                  }}
                  style={{
                    width: '100%',
                    minHeight: 44,
                    padding: '10px 16px',
                    border: 'none',
                    borderBottom: `1px solid ${COLORS.border}`,
                    backgroundColor: selected ? COLORS.accentSurface : 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        color: COLORS.textPrimary,
                        fontSize: 13.5,
                        fontWeight: selected ? 600 : 500,
                      }}
                    >
                      {city.name}
                    </div>
                    <div style={{ color: COLORS.textMuted, fontSize: 12 }}>
                      {city.region ? `${city.region} · ${city.country}` : city.country}
                    </div>
                  </div>
                  {selected ? (
                    <Check size={15} strokeWidth={1.75} color={COLORS.accent} />
                  ) : (
                    <span
                      style={{
                        color: COLORS.textMuted,
                        fontSize: 11.5,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {city.countryCode}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. Compact Settings Modal (Madhab, Calculation Method, ±15m Offsets)
 * ============================================================================ */

interface SalahSettingsModalProps {
  open: boolean;
  preset: CalculationPresetId;
  madhab: MadhabId;
  minuteOffsets: PrayerMinuteOffsets;
  autoPauseOnAdhan: boolean;
  onClose: () => void;
  onSelectPreset: (preset: CalculationPresetId) => void;
  onSelectMadhab: (madhab: MadhabId) => void;
  onChangeOffset: (id: FardPrayerId, nextMin: number) => void;
  onResetOffsets: () => void;
  onToggleAutoPause: (enabled: boolean) => void;
}

export const SalahSettingsModal: React.FC<SalahSettingsModalProps> = ({
  open,
  preset,
  madhab,
  minuteOffsets,
  autoPauseOnAdhan,
  onClose,
  onSelectPreset,
  onSelectMadhab,
  onChangeOffset,
  onResetOffsets,
  onToggleAutoPause,
}) => {
  if (!open) return null;

  const hasNonZeroOffset = FARD_PRAYER_ORDER.some((id) => minuteOffsets[id] !== 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Salah calculation settings"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 950,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 440,
          maxHeight: '85vh',
          backgroundColor: COLORS.surface,
          border: `1px solid ${COLORS.borderStrong}`,
          borderRadius: 12,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: `1px solid ${COLORS.border}`,
          }}
        >
          <span style={{ color: COLORS.textPrimary, fontSize: 15, fontWeight: 600 }}>
            Calculation Settings
          </span>
          <button
            type="button"
            aria-label="Close calculation settings"
            onClick={onClose}
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              border: `1px solid ${COLORS.border}`,
              backgroundColor: 'transparent',
              color: COLORS.textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div
          style={{
            overflowY: 'auto',
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {/* Juristic School / Madhab */}
          <div>
            <div style={{ color: COLORS.textMuted, fontSize: 12, marginBottom: 8 }}>
              Asr Juristic Method
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
                padding: 3,
                borderRadius: 9,
                backgroundColor: COLORS.base,
                border: `1px solid ${COLORS.border}`,
              }}
            >
              {(
                [
                  { id: 'hanafi', label: 'Hanafi (2x Shadow)' },
                  { id: 'shafii', label: "Shafi'i (1x Shadow)" },
                ] as const
              ).map((opt) => {
                const active = madhab === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectMadhab(opt.id)}
                    style={{
                      height: 36,
                      borderRadius: 7,
                      border: active ? `1px solid ${COLORS.accent}` : '1px solid transparent',
                      backgroundColor: active ? COLORS.accentSurface : 'transparent',
                      color: active ? COLORS.textPrimary : COLORS.textMuted,
                      fontSize: 12.5,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Calculation Method */}
          <div>
            <div style={{ color: COLORS.textMuted, fontSize: 12, marginBottom: 8 }}>
              Calculation Authority
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {CALCULATION_PRESETS.map((item) => {
                const active = preset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectPreset(item.id)}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: 9,
                      border: `1px solid ${active ? COLORS.accent : COLORS.border}`,
                      backgroundColor: active ? COLORS.accentSurface : COLORS.base,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          color: COLORS.textPrimary,
                          fontSize: 13,
                          fontWeight: active ? 600 : 500,
                        }}
                      >
                        {item.label}
                      </div>
                      <div style={{ color: COLORS.textMuted, fontSize: 11.5 }}>{item.angles}</div>
                    </div>
                    {active ? <Check size={15} strokeWidth={1.75} color={COLORS.accent} /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fine-tune Offsets (±15 min) */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <span style={{ color: COLORS.textMuted, fontSize: 12 }}>
                Fine-Tune Offsets (±{MAX_OFFSET_MIN} min)
              </span>
              {hasNonZeroOffset ? (
                <button
                  type="button"
                  onClick={onResetOffsets}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: COLORS.accent,
                    fontSize: 12,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    cursor: 'pointer',
                  }}
                >
                  <RotateCcw size={12} strokeWidth={1.5} />
                  <span>Reset</span>
                </button>
              ) : null}
            </div>

            <div
              style={{
                borderRadius: 9,
                border: `1px solid ${COLORS.border}`,
                backgroundColor: COLORS.base,
                overflow: 'hidden',
              }}
            >
              {FARD_PRAYER_ORDER.map((id, idx) => {
                const val = minuteOffsets[id];
                return (
                  <div
                    key={id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderBottom:
                        idx < FARD_PRAYER_ORDER.length - 1
                          ? `1px solid ${COLORS.border}`
                          : 'none',
                    }}
                  >
                    <span style={{ color: COLORS.textPrimary, fontSize: 13 }}>
                      {PRAYER_LABELS[id]}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button
                        type="button"
                        aria-label={`Decrease ${PRAYER_LABELS[id]} offset`}
                        disabled={val <= -MAX_OFFSET_MIN}
                        onClick={() => onChangeOffset(id, val - 1)}
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 6,
                          border: `1px solid ${COLORS.borderStrong}`,
                          backgroundColor: COLORS.surfaceElevated,
                          color: COLORS.textPrimary,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: val <= -MAX_OFFSET_MIN ? 'not-allowed' : 'pointer',
                          opacity: val <= -MAX_OFFSET_MIN ? 0.4 : 1,
                        }}
                      >
                        <Minus size={13} strokeWidth={1.5} />
                      </button>
                      <span
                        style={{
                          width: 44,
                          textAlign: 'center',
                          color: val === 0 ? COLORS.textMuted : COLORS.textPrimary,
                          fontSize: 12.5,
                          fontWeight: 600,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {val > 0 ? `+${val}m` : `${val}m`}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${PRAYER_LABELS[id]} offset`}
                        disabled={val >= MAX_OFFSET_MIN}
                        onClick={() => onChangeOffset(id, val + 1)}
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 6,
                          border: `1px solid ${COLORS.borderStrong}`,
                          backgroundColor: COLORS.surfaceElevated,
                          color: COLORS.textPrimary,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: val >= MAX_OFFSET_MIN ? 'not-allowed' : 'pointer',
                          opacity: val >= MAX_OFFSET_MIN ? 0.4 : 1,
                        }}
                      >
                        <Plus size={13} strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Audio Auto-Pause */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 12px',
              borderRadius: 9,
              border: `1px solid ${COLORS.border}`,
              backgroundColor: COLORS.base,
            }}
          >
            <span style={{ color: COLORS.textPrimary, fontSize: 13 }}>
              Auto-pause audio at Azan
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={autoPauseOnAdhan}
              aria-label="Auto-pause audio at Azan"
              onClick={() => onToggleAutoPause(!autoPauseOnAdhan)}
              style={{
                width: 40,
                height: 22,
                borderRadius: 999,
                border: 'none',
                padding: 2,
                backgroundColor: autoPauseOnAdhan ? COLORS.accent : COLORS.surfaceElevated,
                display: 'flex',
                alignItems: 'center',
                justifyContent: autoPauseOnAdhan ? 'flex-end' : 'flex-start',
                cursor: 'pointer',
                transition: 'background-color 150ms ease',
              }}
            >
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  backgroundColor: '#E5E5E7',
                }}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. Jama'at & Auto-Silent Window Editor Modal
 * ============================================================================ */

interface JamaatEditorModalProps {
  prayerId: FardPrayerId | null;
  azanTime: Date | null;
  config: FardPrayerConfig | null;
  utcOffsetMinutes?: number;
  onClose: () => void;
  onSave: (patch: Partial<Omit<FardPrayerConfig, 'id'>>) => void;
}

export const JamaatEditorModal: React.FC<JamaatEditorModalProps> = ({
  prayerId,
  azanTime,
  config,
  utcOffsetMinutes,
  onClose,
  onSave,
}) => {
  const initialJamaat = useMemo(() => {
    if (!azanTime || !config) return '13:30';
    return formatHHMM(resolveJamaatTime(azanTime, config, utcOffsetMinutes), utcOffsetMinutes);
  }, [azanTime, config, utcOffsetMinutes]);

  const [mode, setMode] = useState<'fixed' | 'offset'>(
    config?.jamaatFixedTime ? 'fixed' : 'offset'
  );
  const [fixedTime, setFixedTime] = useState<string>(config?.jamaatFixedTime || initialJamaat);
  const [offsetMin, setOffsetMin] = useState<number>(config?.jamaatOffsetMin ?? 20);
  const [durationMin, setDurationMin] = useState<number>(config?.prayerDurationMin ?? 15);
  const [silentMode, setSilentMode] = useState<SilentMode>(config?.silentMode ?? 'jamaat_only');

  if (!prayerId || !azanTime || !config) return null;

  const previewConfig: FardPrayerConfig = {
    ...config,
    jamaatFixedTime: mode === 'fixed' ? fixedTime : undefined,
    jamaatOffsetMin: offsetMin,
    prayerDurationMin: durationMin,
    silentMode,
  };
  const previewJamaat = resolveJamaatTime(azanTime, previewConfig, utcOffsetMinutes);
  const previewSilentStart = addMinutes(previewJamaat, -SILENT_BUFFER_MIN);
  const previewSilentEnd = addMinutes(previewJamaat, durationMin + SILENT_BUFFER_MIN);

  const handleSave = () => {
    onSave({
      jamaatFixedTime: mode === 'fixed' ? fixedTime : undefined,
      jamaatOffsetMin: offsetMin,
      prayerDurationMin: durationMin,
      silentMode,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${PRAYER_LABELS[prayerId]} Jama'at time`}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 950,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 400,
          backgroundColor: COLORS.surface,
          border: `1px solid ${COLORS.borderStrong}`,
          borderRadius: 12,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: `1px solid ${COLORS.border}`,
          }}
        >
          <div>
            <div style={{ color: COLORS.textPrimary, fontSize: 15, fontWeight: 600 }}>
              {PRAYER_LABELS[prayerId]} Jama&apos;at
            </div>
            <div
              style={{
                color: COLORS.textMuted,
                fontSize: 12,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              Azan {formatClockTime(azanTime, utcOffsetMinutes)}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Jama'at editor"
            onClick={onClose}
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              border: `1px solid ${COLORS.border}`,
              backgroundColor: 'transparent',
              color: COLORS.textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Fixed Time vs Offset */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
              padding: 3,
              borderRadius: 9,
              backgroundColor: COLORS.base,
              border: `1px solid ${COLORS.border}`,
            }}
          >
            {(
              [
                { key: 'fixed', label: 'Fixed Time' },
                { key: 'offset', label: 'After Azan' },
              ] as const
            ).map((opt) => {
              const active = mode === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setMode(opt.key)}
                  style={{
                    height: 34,
                    borderRadius: 7,
                    border: active ? `1px solid ${COLORS.accent}` : '1px solid transparent',
                    backgroundColor: active ? COLORS.accentSurface : 'transparent',
                    color: active ? COLORS.textPrimary : COLORS.textMuted,
                    fontSize: 12.5,
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {mode === 'fixed' ? (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ color: COLORS.textMuted, fontSize: 12 }}>Jama&apos;at Time</span>
              <input
                type="time"
                aria-label="Jama'at fixed time"
                value={fixedTime}
                onChange={(e) => setFixedTime(e.target.value)}
                style={{
                  height: 40,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${COLORS.borderStrong}`,
                  backgroundColor: COLORS.base,
                  color: COLORS.textPrimary,
                  fontSize: 15,
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                  colorScheme: 'dark',
                }}
              />
            </label>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span style={{ color: COLORS.textMuted, fontSize: 12 }}>Offset after Azan</span>
                <span
                  style={{
                    color: COLORS.textPrimary,
                    fontSize: 13,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  +{offsetMin} min ({formatClockTime(previewJamaat, utcOffsetMinutes)})
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[5, 10, 15, 20, 25, 30, 45, 60].map((m) => {
                  const active = offsetMin === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setOffsetMin(m)}
                      style={{
                        height: 32,
                        padding: '0 10px',
                        borderRadius: 7,
                        border: `1px solid ${active ? COLORS.accent : COLORS.border}`,
                        backgroundColor: active ? COLORS.accentSurface : COLORS.base,
                        color: active ? COLORS.textPrimary : COLORS.textMuted,
                        fontSize: 12,
                        fontWeight: 600,
                        fontVariantNumeric: 'tabular-nums',
                        cursor: 'pointer',
                      }}
                    >
                      +{m}m
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Prayer Duration */}
          <div>
            <div style={{ color: COLORS.textMuted, fontSize: 12, marginBottom: 6 }}>
              Prayer Duration
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
              {[10, 15, 20, 25].map((dur) => {
                const active = durationMin === dur;
                return (
                  <button
                    key={dur}
                    type="button"
                    onClick={() => setDurationMin(dur)}
                    style={{
                      height: 34,
                      borderRadius: 7,
                      border: `1px solid ${active ? COLORS.accent : COLORS.border}`,
                      backgroundColor: active ? COLORS.accentSurface : COLORS.base,
                      color: active ? COLORS.textPrimary : COLORS.textMuted,
                      fontSize: 12.5,
                      fontWeight: 600,
                      fontVariantNumeric: 'tabular-nums',
                      cursor: 'pointer',
                    }}
                  >
                    {dur}m
                  </button>
                );
              })}
            </div>
          </div>

          {/* Silent Scope */}
          <div>
            <div style={{ color: COLORS.textMuted, fontSize: 12, marginBottom: 6 }}>
              Auto-Silent Window (±{SILENT_BUFFER_MIN}m)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {(
                [
                  { key: 'jamaat_only', label: "Jama'at only" },
                  { key: 'azan_and_jamaat', label: "Azan & Jama'at" },
                ] as const
              ).map((opt) => {
                const active = silentMode === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSilentMode(opt.key)}
                    style={{
                      height: 34,
                      borderRadius: 7,
                      border: `1px solid ${active ? COLORS.accent : COLORS.border}`,
                      backgroundColor: active ? COLORS.accentSurface : COLORS.base,
                      color: active ? COLORS.textPrimary : COLORS.textMuted,
                      fontSize: 12,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <div
              style={{
                marginTop: 8,
                color: COLORS.textMuted,
                fontSize: 12,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              Silent: {formatClockTime(previewSilentStart, utcOffsetMinutes)} – {formatClockTime(previewSilentEnd, utcOffsetMinutes)}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 8,
                border: `1px solid ${COLORS.border}`,
                backgroundColor: 'transparent',
                color: COLORS.textMuted,
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              style={{
                height: 36,
                padding: '0 16px',
                borderRadius: 8,
                border: `1px solid ${COLORS.accent}`,
                backgroundColor: COLORS.accent,
                color: '#0A0B0C',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
