import React, { useEffect, useState } from 'react';
import {
  Platform,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { SalahSettings } from '../types/catalog';
import { getSalahSettings, saveSalahSettings } from '../services/localUserData';
import {
  computeSalahSchedule,
  detectUserCoordinates,
  formatPrayerTime,
  SalahSchedule,
} from '../services/salahService';
import { getHijriDate } from '../services/hijriEvents';

export const SalahQiblaWidget: React.FC = () => {
  const [settings, setSettings] = useState<SalahSettings>({
    madhab: 'hanafi',
    autoPauseOnAdhan: false,
    hijriOffsetDays: 0,
  });
  const [schedule, setSchedule] = useState<SalahSchedule | null>(null);
  const [headingDeg, setHeadingDeg] = useState<number | null>(null);

  useEffect(() => {
    let sub: any = null;
    getSalahSettings().then(async (saved) => {
      let current = saved;
      if (!saved.latitude || !saved.longitude) {
        const coords = await detectUserCoordinates();
        current = { ...saved, ...coords };
        saveSalahSettings(current).catch(() => {});
      }
      setSettings(current);
      setSchedule(computeSalahSchedule(current));
    });

    if (Platform.OS !== 'web') {
      import('expo-sensors')
        .then(({ Magnetometer }) => {
          Magnetometer.setUpdateInterval(250);
          sub = Magnetometer.addListener((data) => {
            let angle = Math.atan2(data.y, data.x) * (180 / Math.PI);
            angle = angle >= 0 ? angle : angle + 360;
            setHeadingDeg(Math.round(angle));
          });
        })
        .catch(() => {});
    }

    const timer = setInterval(() => {
      setSchedule((prev) => (prev ? computeSalahSchedule(settings) : null));
    }, 60000);

    return () => {
      clearInterval(timer);
      if (sub?.remove) sub.remove();
    };
  }, []);

  const updateSettings = (next: SalahSettings) => {
    setSettings(next);
    saveSalahSettings(next).catch(() => {});
    setSchedule(computeSalahSchedule(next));
  };

  const handleRefreshGps = async () => {
    const coords = await detectUserCoordinates();
    updateSettings({ ...settings, ...coords });
  };

  if (!schedule) return null;

  const hijri = getHijriDate(settings.hijriOffsetDays);
  const needleRotation =
    headingDeg !== null
      ? Math.round(schedule.qiblaBearing - headingDeg)
      : Math.round(schedule.qiblaBearing);

  const times = [
    { name: 'Fajr', time: schedule.fajr },
    { name: 'Sunrise', time: schedule.sunrise },
    { name: 'Dhuhr', time: schedule.dhuhr },
    { name: 'Asr', time: schedule.asr },
    { name: 'Maghrib', time: schedule.maghrib },
    { name: 'Isha', time: schedule.isha },
  ];

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.hijri}>{hijri.formatted}</Text>
          <Text style={styles.nextPrayer}>
            Next: {schedule.nextPrayerName} · {formatPrayerTime(schedule.nextPrayerTime)} ({schedule.countdownLabel})
          </Text>
          <Text style={styles.city}>{schedule.cityLabel}</Text>
        </View>

        {/* Qibla Compass Indicator */}
        <TouchableOpacity style={styles.compassBox} onPress={handleRefreshGps}>
          <View
            style={{
              transform: [{ rotate: `${needleRotation}deg` }],
            }}
          >
            <Ionicons name="navigate" size={22} color={colors.brandPrimary} />
          </View>
          <Text style={styles.qiblaDeg}>
            {Math.round(schedule.qiblaBearing)}° Qibla
          </Text>
        </TouchableOpacity>
      </View>

      {/* Prayer Grid */}
      <View style={styles.grid}>
        {times.map((t) => {
          const isNext = t.name === schedule.nextPrayerName;
          return (
            <View
              key={t.name}
              style={[styles.timeCell, isNext && styles.timeCellNext]}
            >
              <Text style={[styles.cellName, isNext && { color: '#000' }]}>
                {t.name}
              </Text>
              <Text style={[styles.cellTime, isNext && { color: '#000' }]}>
                {formatPrayerTime(t.time)}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={styles.saharRow}>
        <Text style={styles.saharText}>
          Sahar Ends: {formatPrayerTime(schedule.saharEnd)} · Iftar:{' '}
          {formatPrayerTime(schedule.iftar)}
        </Text>
      </View>

      {/* Controls: Hanafi / Shafi'i + Hijri Offset + Auto-Pause on Adhan */}
      <View style={styles.controlsRow}>
        <TouchableOpacity
          style={styles.madhabBtn}
          onPress={() =>
            updateSettings({
              ...settings,
              madhab: settings.madhab === 'hanafi' ? 'shafii' : 'hanafi',
            })
          }
        >
          <Text style={styles.madhabText}>
            Asr: {settings.madhab === 'hanafi' ? 'Hanafi' : "Shafi'i"}
          </Text>
        </TouchableOpacity>

        <View style={styles.offsetRow}>
          {([-1, 0, 1] as const).map((off) => (
            <TouchableOpacity
              key={off}
              style={[
                styles.offsetBtn,
                settings.hijriOffsetDays === off && styles.offsetBtnActive,
              ]}
              onPress={() =>
                updateSettings({ ...settings, hijriOffsetDays: off })
              }
            >
              <Text
                style={[
                  styles.offsetText,
                  settings.hijriOffsetDays === off && { color: '#000' },
                ]}
              >
                {off > 0 ? `+${off}d` : `${off}d`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Auto-Pause Playback on Adhan</Text>
        <Switch
          value={settings.autoPauseOnAdhan}
          onValueChange={(v) =>
            updateSettings({ ...settings, autoPauseOnAdhan: v })
          }
          trackColor={{ false: '#3e3e3e', true: colors.brandPrimary }}
          thumbColor="#fff"
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceCard,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 10,
  },
  hijri: {
    color: colors.goldAccent,
    fontSize: 12.5,
    fontWeight: '700',
  },
  nextPrayer: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 2,
  },
  city: {
    color: colors.greyInactive,
    fontSize: 11.5,
    marginTop: 2,
  },
  compassBox: {
    backgroundColor: '#121212',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#282828',
  },
  qiblaDeg: {
    color: colors.greyLight,
    fontSize: 10.5,
    fontWeight: '700',
    marginTop: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  timeCell: {
    width: '31.8%',
    backgroundColor: '#222222',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  timeCellNext: {
    backgroundColor: colors.brandPrimary,
  },
  cellName: {
    color: colors.greyInactive,
    fontSize: 11,
    fontWeight: '700',
  },
  cellTime: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 2,
  },
  saharRow: {
    marginTop: 10,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#262626',
  },
  saharText: {
    color: colors.greyLight,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  madhabBtn: {
    backgroundColor: '#262626',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  madhabText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  offsetRow: {
    flexDirection: 'row',
    gap: 4,
  },
  offsetBtn: {
    backgroundColor: '#262626',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
  },
  offsetBtnActive: {
    backgroundColor: colors.goldAccent,
  },
  offsetText: {
    color: colors.greyLight,
    fontSize: 11,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
  },
  switchLabel: {
    color: colors.greyLight,
    fontSize: 12.5,
    fontWeight: '600',
  },
});
