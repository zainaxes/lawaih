import React, { useEffect, useState } from 'react';
import {
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQiblaCompass } from 'react-native-qibla-compass';
import { colors } from '../../constants';
import { ENCORE } from '../../constants/encoreTheme';
import { PrayerCalculationMethod, SalahSettings } from '../../types/catalog';
import { getSalahSettings, saveSalahSettings } from '../../services/localUserData';
import {
  CALCULATION_METHOD_OPTIONS,
  CityPreset,
  computeSalahSchedule,
  detectUserCoordinates,
  formatPrayerTime,
  GLOBAL_CITIES,
  SalahSchedule,
  searchGlobalCities,
} from '../../services/salahService';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface SalahScreenProps {
  onBack: () => void;
  initialSection?: 'times' | 'qibla';
}

function formatHMS(target: Date, now: Date): string {
  const diffSec = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export const SalahScreen: React.FC<SalahScreenProps> = ({
  onBack,
  initialSection = 'times',
}) => {
  const [settings, setSettings] = useState<SalahSettings>({
    madhab: 'hanafi',
    calculationMethod: 'karachi',
    autoPauseOnAdhan: false,
    hijriOffsetDays: 0,
  });
  const [now, setNow] = useState(() => new Date());
  const [schedule, setSchedule] = useState<SalahSchedule | null>(null);
  const [activeSection, setActiveSection] = useState<'times' | 'qibla'>(initialSection);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<CityPreset[]>(GLOBAL_CITIES.slice(0, 12));
  const [detectingGps, setDetectingGps] = useState(false);

  const { qiblad, kabaRotate, compassDirection, compassDegree, error } =
    useQiblaCompass();

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    getSalahSettings().then(async (saved) => {
      let current: SalahSettings = {
        calculationMethod: 'karachi',
        ...saved,
      };
      if (!saved.latitude || !saved.longitude) {
        const coords = await detectUserCoordinates();
        current = {
          ...current,
          latitude: coords.latitude,
          longitude: coords.longitude,
          cityLabel: coords.cityLabel,
        };
        saveSalahSettings(current).catch(() => {});
      }
      setSettings(current);
      setSchedule(computeSalahSchedule(current, new Date()));
    });

    const interval = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    setSchedule(computeSalahSchedule(settings, now));
  }, [settings, now]);

  useEffect(() => {
    if (!locationPickerOpen) return;
    let active = true;
    const t = setTimeout(() => {
      searchGlobalCities(cityQuery).then((res) => {
        if (active) setCityResults(res);
      });
    }, 150);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [cityQuery, locationPickerOpen]);

  const updateSettings = (next: SalahSettings) => {
    setSettings(next);
    saveSalahSettings(next).catch(() => {});
  };

  const handleSelectCity = (city: CityPreset) => {
    updateSettings({
      ...settings,
      latitude: city.latitude,
      longitude: city.longitude,
      cityLabel: `${city.name}, ${city.country}`,
    });
    setLocationPickerOpen(false);
    setCityQuery('');
  };

  const handleUseGps = async () => {
    setDetectingGps(true);
    try {
      const coords = await detectUserCoordinates();
      if (coords.detected) {
        updateSettings({
          ...settings,
          latitude: coords.latitude,
          longitude: coords.longitude,
          cityLabel: coords.cityLabel,
        });
        setLocationPickerOpen(false);
      }
    } finally {
      setDetectingGps(false);
    }
  };

  if (!schedule) return null;

  const rows: Array<{ name: string; time: Date; subtitle?: string; isBoundary?: boolean }> = [
    { name: 'Fajr', time: schedule.fajr },
    { name: 'Sunrise', time: schedule.sunrise, subtitle: 'Fajr ends', isBoundary: true },
    { name: 'Dhuhr', time: schedule.dhuhr },
    { name: 'Asr', time: schedule.asr },
    { name: 'Maghrib', time: schedule.maghrib },
    { name: 'Isha', time: schedule.isha },
  ];

  const bearingDeg = Math.round(
    Platform.OS === 'web' || error || !qiblad ? schedule.qiblaBearing : qiblad
  );
  const needleRot = Platform.OS === 'web' || error ? bearingDeg : Math.round(kabaRotate);

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.white} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Salah Times & Qibla</Text>
            <TouchableOpacity
              onPress={() => setLocationPickerOpen((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel="Change prayer location"
              style={styles.locationPill}
            >
              <Ionicons name="location-outline" size={13} color={colors.brandPrimary} />
              <Text style={styles.locationPillText} numberOfLines={1}>
                {schedule.cityLabel}
              </Text>
              <Ionicons
                name={locationPickerOpen ? 'chevron-up' : 'chevron-down'}
                size={13}
                color={colors.greyLight}
              />
            </TouchableOpacity>
          </View>
          <View style={styles.segmented}>
            {(['hanafi', 'shafii'] as const).map((m) => {
              const active = settings.madhab === m;
              return (
                <TouchableOpacity
                  key={m}
                  style={[styles.segBtn, active && styles.segBtnActive]}
                  onPress={() => updateSettings({ ...settings, madhab: m })}
                >
                  <Text
                    style={[
                      styles.segText,
                      active && { color: LAWAIH_TOKENS.textPrimary, fontWeight: '800' },
                    ]}
                  >
                    {m === 'hanafi' ? 'Hanafi' : "Shafi'i"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Inline Calculation Method Selector */}
        <View style={styles.methodRow}>
          <Text style={styles.methodLabel}>Method</Text>
          {Platform.OS === 'web' ? (
            <select
              aria-label="Prayer calculation method"
              value={settings.calculationMethod || 'karachi'}
              onChange={(e) =>
                updateSettings({
                  ...settings,
                  calculationMethod: e.target.value as PrayerCalculationMethod,
                })
              }
              style={{
                flex: 1,
                height: 32,
                borderRadius: 8,
                border: '1px solid rgba(229, 229, 231, 0.14)',
                backgroundColor: '#1B1C20',
                color: '#E5E5E7',
                padding: '0 10px',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {CALCULATION_METHOD_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <TouchableOpacity
              style={styles.methodNativeBtn}
              onPress={() => {
                const idx = CALCULATION_METHOD_OPTIONS.findIndex(
                  (o) => o.key === (settings.calculationMethod || 'karachi')
                );
                const next =
                  CALCULATION_METHOD_OPTIONS[(idx + 1) % CALCULATION_METHOD_OPTIONS.length];
                updateSettings({ ...settings, calculationMethod: next.key });
              }}
            >
              <Text style={styles.methodNativeText}>
                {CALCULATION_METHOD_OPTIONS.find(
                  (o) => o.key === (settings.calculationMethod || 'karachi')
                )?.shortLabel || 'Karachi'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Inline Interactive City / GPS Location Picker */}
        {locationPickerOpen ? (
          <View style={styles.locationCard}>
            <View style={styles.locationSearchRow}>
              <TextInput
                style={styles.locationInput}
                placeholder="Search any city (e.g. Makkah, Multan, London)..."
                placeholderTextColor={ENCORE.textSubdued}
                value={cityQuery}
                onChangeText={setCityQuery}
                accessibilityLabel="Search city for prayer times"
              />
              <TouchableOpacity
                style={styles.gpsBtn}
                onPress={handleUseGps}
                disabled={detectingGps}
                accessibilityLabel="Use my location via GPS"
              >
                <Ionicons name="navigate" size={14} color="#FFFFFF" />
                <Text style={styles.gpsBtnText}>
                  {detectingGps ? 'Locating...' : 'Use GPS'}
                </Text>
              </TouchableOpacity>
            </View>
            <View style={styles.cityGrid}>
              {cityResults.map((c) => (
                <TouchableOpacity
                  key={`${c.name}-${c.country}-${c.latitude}`}
                  style={styles.cityChip}
                  onPress={() => handleSelectCity(c)}
                >
                  <Text style={styles.cityChipName}>{c.name}</Text>
                  <Text style={styles.cityChipCountry}>{c.country}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : null}

        {/* Compact Section Switcher: Prayer Times | Qibla */}
        <View style={styles.sectionToggleRow}>
          {(
            [
              { key: 'times', label: 'Prayer Times', icon: 'time-outline' as const },
              { key: 'qibla', label: `Qibla (${bearingDeg}°)`, icon: 'compass-outline' as const },
            ] as const
          ).map((item) => {
            const selected = activeSection === item.key;
            return (
              <TouchableOpacity
                key={item.key}
                style={[styles.sectionPill, selected && styles.sectionPillActive]}
                onPress={() => setActiveSection(item.key)}
              >
                <Ionicons
                  name={item.icon}
                  size={14}
                  color={selected ? LAWAIH_TOKENS.bgVoid : colors.greyLight}
                />
                <Text
                  style={[
                    styles.sectionPillText,
                    selected && styles.sectionPillTextActive,
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {activeSection === 'qibla' ? (
          <View style={styles.compassCard}>
            <Text style={styles.compassTitle}>Qibla Direction</Text>
            <Text style={styles.compassBearing}>{bearingDeg}° from North</Text>

            <View style={styles.compassWrap}>
              <Svg width={200} height={200} viewBox="0 0 200 200">
                <Circle
                  cx={100}
                  cy={100}
                  r={90}
                  stroke="#2E2E2E"
                  strokeWidth={3}
                  fill={LAWAIH_TOKENS.bgBase}
                />
                <Circle
                  cx={100}
                  cy={100}
                  r={72}
                  stroke="rgba(52, 136, 136, 0.35)"
                  strokeWidth={1}
                  fill="none"
                />
                <Line
                  x1={100}
                  y1={14}
                  x2={100}
                  y2={24}
                  stroke={colors.greyInactive}
                  strokeWidth={2}
                />
                <Polygon
                  points="100,24 110,104 100,92 90,104"
                  fill={colors.brandPrimary}
                  transform={`rotate(${needleRot} 100 100)`}
                />
                <Polygon
                  points="100,174 108,104 100,112 92,104"
                  fill="#444444"
                  transform={`rotate(${needleRot} 100 100)`}
                />
                <Circle cx={100} cy={100} r={6} fill={colors.white} />
              </Svg>
            </View>

            <Text style={styles.compassNote}>
              {error
                ? `Exact Qibla bearing: ${bearingDeg}° (sensor compass available on mobile devices)`
                : `Heading ${compassDegree}° ${compassDirection} · Align teal needle upward`}
            </Text>
          </View>
        ) : (
          <>
            {/* Top Section — Next Prayer Hero */}
            <View style={styles.heroCard}>
              <Text style={styles.nextOverline}>NEXT PRAYER</Text>
              <Text style={styles.nextName}>{schedule.nextPrayerName}</Text>
              <Text style={styles.countdown}>
                {formatHMS(schedule.nextPrayerTime, now)}
              </Text>
              <Text style={styles.fastingMeta}>
                Sahar Ends {formatPrayerTime(schedule.saharEnd)} · Iftar{' '}
                {formatPrayerTime(schedule.iftar)}
              </Text>
            </View>

            {/* 6-Row Schedule Table (including Sunrise boundary) */}
            <View style={styles.tableCard}>
              {rows.map((r) => {
                const isActive = !r.isBoundary && r.name === schedule.nextPrayerName;
                return (
                  <View
                    key={r.name}
                    style={[
                      styles.prayerRow,
                      isActive && styles.prayerRowActive,
                      r.isBoundary && styles.sunriseRow,
                    ]}
                  >
                    <View
                      style={[
                        styles.leftIndicator,
                        isActive && { backgroundColor: colors.brandPrimary },
                      ]}
                    />
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text
                        style={[
                          styles.prayerName,
                          { flex: 0 },
                          r.isBoundary && styles.sunriseText,
                          isActive && { color: colors.white },
                        ]}
                      >
                        {r.name}
                      </Text>
                      {r.subtitle ? (
                        <Text style={styles.boundaryHint}>{r.subtitle}</Text>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.prayerTime,
                        r.isBoundary && styles.sunriseTime,
                        isActive && { color: colors.brandPrimary },
                      ]}
                    >
                      {formatPrayerTime(r.time)}
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* Auto-pause Toggle */}
            <View style={styles.switchCard}>
              <Text style={styles.switchLabel}>Auto-pause playback at Adhan</Text>
              <Switch
                value={settings.autoPauseOnAdhan}
                onValueChange={(v) =>
                  updateSettings({ ...settings, autoPauseOnAdhan: v })
                }
                trackColor={{ false: LAWAIH_TOKENS.bgCharcoal, true: colors.brandPrimary }}
                thumbColor="#fff"
              />
            </View>

            {/* Compact Qibla Preview Card (also reachable via top Qibla tab) */}
            <TouchableOpacity
              style={styles.qiblaCompactCard}
              onPress={() => setActiveSection('qibla')}
              activeOpacity={0.85}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name="compass-outline" size={20} color={colors.brandPrimary} />
                <View>
                  <Text style={styles.qiblaCompactTitle}>Qibla Compass</Text>
                  <Text style={styles.qiblaCompactSub}>{bearingDeg}° from North</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.greyInactive} />
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  content: {
    paddingBottom: 130,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: colors.white,
    fontSize: 19,
    fontWeight: '800',
  },
  headerSub: {
    color: colors.greyInactive,
    fontSize: 12,
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#1B1C20',
    borderWidth: 1,
    borderColor: 'rgba(229, 229, 231, 0.12)',
    maxWidth: 230,
  },
  locationPillText: {
    color: colors.greyLight,
    fontSize: 12,
    fontWeight: '600',
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  methodLabel: {
    color: colors.greyInactive,
    fontSize: 12,
    fontWeight: '700',
  },
  methodNativeBtn: {
    backgroundColor: '#1B1C20',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(229, 229, 231, 0.12)',
  },
  methodNativeText: {
    color: colors.white,
    fontSize: 12.5,
    fontWeight: '600',
  },
  locationCard: {
    backgroundColor: '#1B1C20',
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(229, 229, 231, 0.12)',
  },
  locationSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  locationInput: {
    flex: 1,
    height: 36,
    backgroundColor: LAWAIH_TOKENS.bgCanvas,
    color: colors.white,
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 13,
    borderWidth: 1,
    borderColor: 'rgba(229, 229, 231, 0.1)',
  },
  gpsBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colors.brandPrimary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  gpsBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  cityGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  cityChip: {
    backgroundColor: LAWAIH_TOKENS.bgCanvas,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(229, 229, 231, 0.08)',
  },
  cityChipName: {
    color: colors.white,
    fontSize: 12.5,
    fontWeight: '700',
  },
  cityChipCountry: {
    color: colors.greyInactive,
    fontSize: 10.5,
  },
  sunriseRow: {
    backgroundColor: 'rgba(229, 229, 231, 0.025)',
  },
  sunriseText: {
    color: colors.greyInactive,
    fontSize: 13,
    fontWeight: '600',
  },
  boundaryHint: {
    color: colors.greyInactive,
    fontSize: 11,
  },
  sunriseTime: {
    color: colors.greyLight,
    fontSize: 13,
    fontWeight: '600',
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    borderRadius: 16,
    padding: 3,
  },
  segBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 13,
  },
  segBtnActive: {
    backgroundColor: colors.brandPrimary,
  },
  segText: {
    color: colors.greyLight,
    fontSize: 11.5,
    fontWeight: '600',
  },
  sectionToggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  sectionPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
  },
  sectionPillActive: {
    backgroundColor: '#FFFFFF',
  },
  sectionPillText: {
    color: colors.greyLight,
    fontSize: 12.5,
    fontWeight: '700',
  },
  sectionPillTextActive: {
    color: LAWAIH_TOKENS.bgVoid,
  },
  heroCard: {
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    marginHorizontal: 16,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginBottom: 10,
  },
  nextOverline: {
    color: colors.greyInactive,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  nextName: {
    color: colors.white,
    fontSize: 24,
    fontWeight: '800',
    marginTop: 2,
  },
  countdown: {
    color: colors.brandPrimary,
    fontSize: 28,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  fastingMeta: {
    color: colors.greyLight,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    marginTop: 6,
  },
  tableCard: {
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    marginHorizontal: 16,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 10,
  },
  prayerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingRight: 16,
    borderBottomWidth: 1,
    borderBottomColor: LAWAIH_TOKENS.borderSubtle,
  },
  prayerRowActive: {
    backgroundColor: LAWAIH_TOKENS.bgElevated,
  },
  leftIndicator: {
    width: 4,
    height: 20,
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginRight: 14,
  },
  prayerName: {
    flex: 1,
    color: colors.greyLight,
    fontSize: 14.5,
    fontWeight: '700',
  },
  prayerTime: {
    color: colors.white,
    fontSize: 14.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    marginHorizontal: 16,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  switchLabel: {
    color: colors.white,
    fontSize: 13.5,
    fontWeight: '600',
  },
  qiblaCompactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    marginHorizontal: 16,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: 'rgba(52, 136, 136, 0.35)',
  },
  qiblaCompactTitle: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
  qiblaCompactSub: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 1,
  },
  compassCard: {
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
  },
  compassTitle: {
    color: colors.white,
    fontSize: 17,
    fontWeight: '800',
  },
  compassBearing: {
    color: colors.brandPrimary,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 4,
  },
  compassWrap: {
    marginVertical: 18,
  },
  compassNote: {
    color: colors.greyInactive,
    fontSize: 12,
    textAlign: 'center',
  },
});
