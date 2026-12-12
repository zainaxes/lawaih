/**
 * Offline-First Location Service for Taffarus Salah Engine.
 *
 * Primary: GPS coordinates (enableHighAccuracy: false, timeout: 8000) reverse-resolved
 * purely offline to the nearest bundled Pakistan district/tehsil or international city.
 * Cached in localStorage so prayer times work instantaneously offline.
 */

import {
  CityRecord,
  DEFAULT_PAKISTAN_CITY,
  findNearestOfflineCity,
  formatCityPillLabel,
  searchOfflineCities,
} from './data/pakistanCities';

export interface ResolvedSalahLocation {
  cityId: string;
  name: string;
  region: string;
  country: string;
  countryCode: string;
  pillLabel: string; // e.g. "Layyah, PK"
  latitude: number;
  longitude: number;
  source: 'gps' | 'manual' | 'default';
  updatedAt: number;
}

const LOCATION_STORAGE_KEY = 'lawaih_salah_location_v1';

export function cityRecordToLocation(
  city: CityRecord,
  source: 'gps' | 'manual' | 'default',
  overrideCoords?: { lat: number; lng: number }
): ResolvedSalahLocation {
  return {
    cityId: city.id,
    name: city.name,
    region: city.region,
    country: city.country,
    countryCode: city.countryCode,
    pillLabel: formatCityPillLabel(city),
    latitude: overrideCoords ? overrideCoords.lat : city.lat,
    longitude: overrideCoords ? overrideCoords.lng : city.lng,
    source,
    updatedAt: Date.now(),
  };
}

export function getDefaultSalahLocation(): ResolvedSalahLocation {
  return cityRecordToLocation(DEFAULT_PAKISTAN_CITY, 'default');
}

export function loadCachedSalahLocation(): ResolvedSalahLocation | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ResolvedSalahLocation>;
    if (
      typeof parsed.latitude === 'number' &&
      Number.isFinite(parsed.latitude) &&
      typeof parsed.longitude === 'number' &&
      Number.isFinite(parsed.longitude) &&
      typeof parsed.name === 'string' &&
      parsed.name.length > 0
    ) {
      return {
        cityId: parsed.cityId || 'custom',
        name: parsed.name,
        region: parsed.region || '',
        country: parsed.country || 'Pakistan',
        countryCode: parsed.countryCode || 'PK',
        pillLabel: parsed.pillLabel || `${parsed.name}, ${parsed.countryCode || 'PK'}`,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        source: parsed.source === 'gps' || parsed.source === 'manual' ? parsed.source : 'default',
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCachedSalahLocation(loc: ResolvedSalahLocation): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Pure offline reverse-resolver for raw GPS coordinates.
 * Maps to the nearest bundled city (Pakistan tehsil/district or global city)
 * while preserving the exact GPS latitude/longitude for astronomical precision.
 */
export function resolveCoordinatesOffline(
  latitude: number,
  longitude: number
): ResolvedSalahLocation {
  const { city, distanceKm } = findNearestOfflineCity(latitude, longitude);
  if (distanceKm <= 160) {
    return cityRecordToLocation(city, 'gps', { lat: latitude, lng: longitude });
  }
  const coordName = `${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`;
  return {
    cityId: 'gps-coords',
    name: coordName,
    region: '',
    country: '',
    countryCode: 'GPS',
    pillLabel: coordName,
    latitude,
    longitude,
    source: 'gps',
    updatedAt: Date.now(),
  };
}

/**
 * Detect user's location via GPS (enableHighAccuracy: false, timeout: 8000).
 * Never makes a network call; resolves city label 100% offline.
 */
export async function detectGpsSalahLocation(): Promise<{
  ok: boolean;
  location: ResolvedSalahLocation;
  error?: string;
}> {
  const fallback = loadCachedSalahLocation() ?? getDefaultSalahLocation();

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = resolveCoordinatesOffline(pos.coords.latitude, pos.coords.longitude);
          saveCachedSalahLocation(loc);
          resolve({ ok: true, location: loc });
        },
        (err) => {
          resolve({
            ok: false,
            location: fallback,
            error: err?.message || 'Location permission denied',
          });
        },
        {
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: 300_000,
        }
      );
    });
  }

  return {
    ok: false,
    location: fallback,
    error: 'GPS unavailable on this device',
  };
}

export function selectManualCity(city: CityRecord): ResolvedSalahLocation {
  const loc = cityRecordToLocation(city, 'manual');
  saveCachedSalahLocation(loc);
  return loc;
}

export function searchSalahCities(query: string, limit = 24): CityRecord[] {
  return searchOfflineCities(query, limit);
}
