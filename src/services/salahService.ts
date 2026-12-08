import {
  CalculationMethod,
  CalculationParameters,
  Coordinates,
  Madhab,
  PrayerTimes,
  Qibla,
} from 'adhan';
import { Platform } from 'react-native';
import { PrayerCalculationMethod, SalahSettings } from '../types/catalog';

export interface CityPreset {
  name: string;
  country: string;
  latitude: number;
  longitude: number;
}

export const GLOBAL_CITIES: CityPreset[] = [
  { name: 'Karachi', country: 'Pakistan', latitude: 24.8607, longitude: 67.0011 },
  { name: 'Multan', country: 'Pakistan', latitude: 30.1575, longitude: 71.5249 },
  { name: 'Lahore', country: 'Pakistan', latitude: 31.5204, longitude: 74.3587 },
  { name: 'Islamabad', country: 'Pakistan', latitude: 33.6844, longitude: 73.0479 },
  { name: 'Faisalabad', country: 'Pakistan', latitude: 31.4504, longitude: 73.135 },
  { name: 'Peshawar', country: 'Pakistan', latitude: 34.0151, longitude: 71.5249 },
  { name: 'Rawalpindi', country: 'Pakistan', latitude: 33.5651, longitude: 73.0169 },
  { name: 'Makkah', country: 'Saudi Arabia', latitude: 21.4225, longitude: 39.8262 },
  { name: 'Madinah', country: 'Saudi Arabia', latitude: 24.4672, longitude: 39.6111 },
  { name: 'Riyadh', country: 'Saudi Arabia', latitude: 24.7136, longitude: 46.6753 },
  { name: 'Jeddah', country: 'Saudi Arabia', latitude: 21.4858, longitude: 39.1925 },
  { name: 'Dubai', country: 'UAE', latitude: 25.2048, longitude: 55.2708 },
  { name: 'Abu Dhabi', country: 'UAE', latitude: 24.4539, longitude: 54.3773 },
  { name: 'Doha', country: 'Qatar', latitude: 25.2854, longitude: 51.531 },
  { name: 'Istanbul', country: 'Turkey', latitude: 41.0082, longitude: 28.9784 },
  { name: 'Cairo', country: 'Egypt', latitude: 30.0444, longitude: 31.2357 },
  { name: 'London', country: 'UK', latitude: 51.5072, longitude: -0.1276 },
  { name: 'Birmingham', country: 'UK', latitude: 52.4862, longitude: -1.8904 },
  { name: 'Manchester', country: 'UK', latitude: 53.4808, longitude: -2.2426 },
  { name: 'New York', country: 'USA', latitude: 40.7128, longitude: -74.006 },
  { name: 'Chicago', country: 'USA', latitude: 41.8781, longitude: -87.6298 },
  { name: 'Houston', country: 'USA', latitude: 29.7604, longitude: -95.3698 },
  { name: 'Los Angeles', country: 'USA', latitude: 34.0522, longitude: -118.2437 },
  { name: 'Toronto', country: 'Canada', latitude: 43.6532, longitude: -79.3832 },
  { name: 'Kuala Lumpur', country: 'Malaysia', latitude: 3.139, longitude: 101.6869 },
  { name: 'Jakarta', country: 'Indonesia', latitude: -6.2088, longitude: 106.8456 },
  { name: 'Singapore', country: 'Singapore', latitude: 1.3521, longitude: 103.8198 },
  { name: 'Dhaka', country: 'Bangladesh', latitude: 23.8103, longitude: 90.4125 },
  { name: 'New Delhi', country: 'India', latitude: 28.6139, longitude: 77.209 },
  { name: 'Mumbai', country: 'India', latitude: 19.076, longitude: 72.8777 },
  { name: 'Hyderabad', country: 'India', latitude: 17.385, longitude: 78.4867 },
  { name: 'Sydney', country: 'Australia', latitude: -33.8688, longitude: 151.2093 },
  { name: 'Paris', country: 'France', latitude: 48.8566, longitude: 2.3522 },
  { name: 'Berlin', country: 'Germany', latitude: 52.52, longitude: 13.405 },
  { name: 'Johannesburg', country: 'South Africa', latitude: -26.2041, longitude: 28.0473 },
];

export const CALCULATION_METHOD_OPTIONS: Array<{
  key: PrayerCalculationMethod;
  label: string;
  shortLabel: string;
}> = [
  { key: 'karachi', label: 'University of Islamic Sciences, Karachi', shortLabel: 'Karachi' },
  { key: 'mwl', label: 'Muslim World League (MWL)', shortLabel: 'MWL' },
  { key: 'isna', label: 'Islamic Society of North America (ISNA)', shortLabel: 'ISNA' },
  { key: 'umm_al_qura', label: 'Umm al-Qura (Makkah)', shortLabel: 'Umm al-Qura' },
  { key: 'egyptian', label: 'Egyptian General Authority', shortLabel: 'Egyptian' },
];

export function getCalculationParams(method?: PrayerCalculationMethod): CalculationParameters {
  switch (method) {
    case 'mwl':
      return CalculationMethod.MuslimWorldLeague();
    case 'isna':
      return CalculationMethod.NorthAmerica();
    case 'umm_al_qura':
      return CalculationMethod.UmmAlQura();
    case 'egyptian':
      return CalculationMethod.Egyptian();
    case 'karachi':
    default:
      return CalculationMethod.Karachi();
  }
}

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

async function reverseGeocodeCity(lat: number, lng: number): Promise<string> {
  const coordLabel = `${lat.toFixed(2)}°, ${lng.toFixed(2)}°`;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        String(lat)
      )}&lon=${encodeURIComponent(String(lng))}&zoom=10`,
      {
        signal: controller?.signal,
        headers: { Accept: 'application/json' },
      }
    );
    if (timer) clearTimeout(timer);
    if (!res.ok) return coordLabel;
    const data = await res.json();
    const addr = data?.address || {};
    const city =
      addr.city || addr.town || addr.village || addr.state_district || addr.state || '';
    const country = addr.country || '';
    if (city && country) return `${city}, ${country}`;
    if (city) return city;
    return coordLabel;
  } catch {
    return coordLabel;
  }
}

export async function searchGlobalCities(query: string): Promise<CityPreset[]> {
  const clean = query.trim();
  const qLower = clean.toLowerCase();
  const localMatches = clean
    ? GLOBAL_CITIES.filter(
        (c) =>
          c.name.toLowerCase().includes(qLower) || c.country.toLowerCase().includes(qLower)
      )
    : GLOBAL_CITIES.slice(0, 12);

  if (clean.length < 2) return localMatches;

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        clean
      )}&count=6&language=en&format=json`,
      { signal: controller?.signal }
    );
    if (timer) clearTimeout(timer);
    if (!res.ok) return localMatches;
    const data = await res.json();
    const remote: CityPreset[] = Array.isArray(data?.results)
      ? data.results
          .filter((r: any) => typeof r?.latitude === 'number' && typeof r?.longitude === 'number')
          .map((r: any) => ({
            name: String(r.name || ''),
            country: String(r.country || r.admin1 || ''),
            latitude: Number(r.latitude),
            longitude: Number(r.longitude),
          }))
      : [];
    const seen = new Set(localMatches.map((c) => `${c.name.toLowerCase()}|${c.country.toLowerCase()}`));
    const merged = [...localMatches];
    for (const r of remote) {
      const key = `${r.name.toLowerCase()}|${r.country.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(r);
      }
    }
    return merged.slice(0, 12);
  } catch {
    return localMatches;
  }
}

export async function detectUserCoordinates(): Promise<{
  latitude: number;
  longitude: number;
  cityLabel: string;
  detected: boolean;
}> {
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
      return await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            const cityLabel = await reverseGeocodeCity(lat, lng);
            resolve({
              latitude: lat,
              longitude: lng,
              cityLabel,
              detected: true,
            });
          },
          () => resolve({ ...DEFAULT_COORDS, detected: false }),
          { timeout: 6000 }
        );
      });
    }

    const Location = await import('expo-location');
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return { ...DEFAULT_COORDS, detected: false };

    const loc = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const cityLabel = await reverseGeocodeCity(loc.coords.latitude, loc.coords.longitude);
    return {
      latitude: loc.coords.latitude,
      longitude: loc.coords.longitude,
      cityLabel,
      detected: true,
    };
  } catch {
    return { ...DEFAULT_COORDS, detected: false };
  }
}

export function computeSalahSchedule(
  settings: SalahSettings,
  now = new Date()
): SalahSchedule {
  const lat = settings.latitude ?? DEFAULT_COORDS.latitude;
  const lng = settings.longitude ?? DEFAULT_COORDS.longitude;
  const coords = new Coordinates(lat, lng);

  const params = getCalculationParams(settings.calculationMethod);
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
