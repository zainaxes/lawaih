import {
  CalculationMethod,
  Coordinates,
  Madhab,
  PrayerTimes,
  Qibla,
} from 'adhan';
import { Platform } from 'react-native';
import { SalahSettings } from '../types/catalog';

export interface SalahSchedule {
  fajr: Date;
  sunrise: Date;
  dhuhr: Date;
  asr: Date;
  maghrib: Date;
  isha: Date;
  saharEnd: Date;
  iftar: Date;
  nextPrayerName: string;
  nextPrayerTime: Date;
  countdownLabel: string;
  qiblaBearing: number;
  cityLabel: string;
}

const DEFAULT_COORDS = {
  latitude: 24.8607, // Karachi fallback if location permission denied
  longitude: 67.0011,
  cityLabel: 'Default (Karachi)',
};

export async function detectUserCoordinates(): Promise<{
  latitude: number;
  longitude: number;
  cityLabel: string;
}> {
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
      return await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              cityLabel: `${pos.coords.latitude.toFixed(2)}°, ${pos.coords.longitude.toFixed(2)}°`,
            }),
          () => resolve(DEFAULT_COORDS),
          { timeout: 5000 }
        );
      });
    }

    const Location = await import('expo-location');
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return DEFAULT_COORDS;

    const loc = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      latitude: loc.coords.latitude,
      longitude: loc.coords.longitude,
      cityLabel: `${loc.coords.latitude.toFixed(2)}°, ${loc.coords.longitude.toFixed(2)}°`,
    };
  } catch {
    return DEFAULT_COORDS;
  }
}

export function computeSalahSchedule(
  settings: SalahSettings,
  now = new Date()
): SalahSchedule {
  const lat = settings.latitude ?? DEFAULT_COORDS.latitude;
  const lng = settings.longitude ?? DEFAULT_COORDS.longitude;
  const coords = new Coordinates(lat, lng);

  const params = CalculationMethod.Karachi();
  params.madhab =
    settings.madhab === 'shafii' ? Madhab.Shafi : Madhab.Hanafi;

  const pt = new PrayerTimes(coords, now, params);
  const saharEnd = new Date(pt.fajr.getTime() - 10 * 60 * 1000);
  const iftar = pt.maghrib;

  const upcoming: Array<{ name: string; time: Date }> = [
    { name: 'Fajr', time: pt.fajr },
    { name: 'Dhuhr', time: pt.dhuhr },
    { name: 'Asr', time: pt.asr },
    { name: 'Maghrib', time: pt.maghrib },
    { name: 'Isha', time: pt.isha },
  ];

  let next = upcoming.find((p) => p.time.getTime() > now.getTime());
  if (!next) {
    const tomorrow = new Date(now.getTime() + 86400000);
    const ptTomorrow = new PrayerTimes(coords, tomorrow, params);
    next = { name: 'Fajr', time: ptTomorrow.fajr };
  }

  const diffMs = Math.max(0, next.time.getTime() - now.getTime());
  const hrs = Math.floor(diffMs / 3600000);
  const mins = Math.floor((diffMs % 3600000) / 60000);
  const countdownLabel =
    hrs > 0 ? `in ${hrs}h ${mins}m` : `in ${mins}m`;

  const qiblaBearing = Qibla(coords);

  return {
    fajr: pt.fajr,
    sunrise: pt.sunrise,
    dhuhr: pt.dhuhr,
    asr: pt.asr,
    maghrib: pt.maghrib,
    isha: pt.isha,
    saharEnd,
    iftar,
    nextPrayerName: next.name,
    nextPrayerTime: next.time,
    countdownLabel,
    qiblaBearing,
    cityLabel: settings.cityLabel || DEFAULT_COORDS.cityLabel,
  };
}

export function formatPrayerTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function isAdhanMinuteNow(schedule: SalahSchedule, now = new Date()): string | null {
  const check = [
    { name: 'Fajr', time: schedule.fajr },
    { name: 'Dhuhr', time: schedule.dhuhr },
    { name: 'Asr', time: schedule.asr },
    { name: 'Maghrib', time: schedule.maghrib },
    { name: 'Isha', time: schedule.isha },
  ];
  const nowMs = now.getTime();
  for (const item of check) {
    if (Math.abs(nowMs - item.time.getTime()) < 30000) {
      return item.name;
    }
  }
  return null;
}
