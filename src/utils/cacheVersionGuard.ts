import AsyncStorage from '@react-native-async-storage/async-storage';

const CACHE_VERSION_KEY = 'lawaih_cache_schema_version';
const CURRENT_CACHE_VERSION = '2026-12-08-v1';

export async function ensureCacheVersionFresh(): Promise<boolean> {
  try {
    const existing = await AsyncStorage.getItem(CACHE_VERSION_KEY);
    if (existing === CURRENT_CACHE_VERSION) {
      return false;
    }
    await AsyncStorage.setItem(CACHE_VERSION_KEY, CURRENT_CACHE_VERSION);
    return true;
  } catch {
    return false;
  }
}
