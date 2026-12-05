import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useQiblaCompass } from 'react-native-qibla-compass';
import { colors } from '../../constants';
import { ENCORE } from '../../constants/encoreTheme';
import { SalahSettings } from '../../types/catalog';
import { getSalahSettings, saveSalahSettings } from '../../services/localUserData';
import {
  computeSalahSchedule,
  detectUserCoordinates,
  formatPrayerTime,
  SalahSchedule,
} from '../../services/salahService';

interface SalahScreenProps {
  onBack: () => void;
}

function formatHMS(target: Date, now: Date): string {
  const diffSec = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export const SalahScreen: React.FC<SalahScreenProps> = ({ onBack }) => {
  const [settings, setSettings] = useState<SalahSettings>({
    madhab: 'hanafi',
    autoPauseOnAdhan: false,
    hijriOffsetDays: 0,
  });
  const [now, setNow] = useState(() => new Date());
  const [schedule, setSchedule] = useState<SalahSchedule | null>(null);

  const { qiblad, kabaRotate, compassDirection, compassDegree, error } =
    useQiblaCompass();

  useEffect(() => {
    getSalahSettings().then(async (saved) => {
      let current = saved;
      if (!saved.latitude || !saved.longitude) {
        const coords = await detectUserCoordinates();
        current = { ...saved, ...coords };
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

  const updateSettings = (next: SalahSettings) => {
    setSettings(next);
    saveSalahSettings(next).catch(() => {});
  };

  if (!schedule) return null;

  const rows = [
    { name: 'Fajr', time: schedule.fajr },
    { name: 'Dhuhr', time: schedule.dhuhr },
    { name: 'Asr', time: schedule.asr },
    { name: 'Maghrib', time: schedule.maghrib },
    { name: 'Isha', time: schedule.isha },
  ];

  const bearingDeg = Math.round(qiblad || schedule.qiblaBearing);
  const needleRot = error ? bearingDeg : Math.round(kabaRotate);

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.white} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Salah Times & Qibla</Text>
            <Text style={styles.headerSub}>{schedule.cityLabel}</Text>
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
                      active && { color: '#000', fontWeight: '800' },
                    ]}
                  >
                    {m === 'hanafi' ? 'Hanafi' : "Shafi'i"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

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

        {/* 5-Row Schedule Table */}
        <View style={styles.tableCard}>
          {rows.map((r) => {
            const isActive = r.name === schedule.nextPrayerName;
            return (
              <View
                key={r.name}
                style={[styles.prayerRow, isActive && styles.prayerRowActive]}
              >
                <View
                  style={[
                    styles.leftIndicator,
                    isActive && { backgroundColor: colors.brandPrimary },
                  ]}
                />
                <Text style={[styles.prayerName, isActive && { color: colors.white }]}>
                  {r.name}
                </Text>
                <Text
                  style={[
                    styles.prayerTime,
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
            trackColor={{ false: '#3e3e3e', true: colors.brandPrimary }}
            thumbColor="#fff"
          />
        </View>

        {/* Bottom Section — Qibla Compass */}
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
                fill="#121212"
              />
              <Circle
                cx={100}
                cy={100}
                r={72}
                stroke="rgba(212, 175, 55, 0.25)"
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
                fill={colors.goldAccent}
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
              : `Heading ${compassDegree}° ${compassDirection} · Align gold needle upward`}
          </Text>
        </View>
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
    backgroundColor: '#181818',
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
  segmented: {
    flexDirection: 'row',
    backgroundColor: '#181818',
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
  heroCard: {
    backgroundColor: '#181818',
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    marginBottom: 14,
  },
  nextOverline: {
    color: colors.greyInactive,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  nextName: {
    color: colors.white,
    fontSize: 28,
    fontWeight: '800',
    marginTop: 4,
  },
  countdown: {
    color: colors.brandPrimary,
    fontSize: 34,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 4,
  },
  fastingMeta: {
    color: colors.greyLight,
    fontSize: 12.5,
    marginTop: 10,
  },
  tableCard: {
    backgroundColor: '#181818',
    marginHorizontal: 16,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 14,
  },
  prayerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingRight: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#222222',
  },
  prayerRowActive: {
    backgroundColor: '#202020',
  },
  leftIndicator: {
    width: 4,
    height: 24,
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginRight: 14,
  },
  prayerName: {
    flex: 1,
    color: colors.greyLight,
    fontSize: 15.5,
    fontWeight: '700',
  },
  prayerTime: {
    color: colors.white,
    fontSize: 15.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#181818',
    marginHorizontal: 16,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 18,
  },
  switchLabel: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '600',
  },
  compassCard: {
    backgroundColor: '#181818',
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
    color: colors.goldAccent,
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
