import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import * as Updates from 'expo-updates';

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // Check silently at most every 5 minutes

/**
 * Silent, zero-prompt background OTA auto-updater for Android & iOS.
 *
 * Whenever a new commit is pushed to GitHub and deployed to Cloudflare Pages,
 * `/api/ota/manifest` serves the fresh Expo Updates v1 manifest.
 * This hook silently downloads the updated JS bundle + assets in the background
 * without showing any prompt or requiring an APK reinstall.
 * If audio is not actively playing when the download completes, it applies
 * immediately; otherwise it applies seamlessly on the very next app launch.
 */
export function useSilentAutoUpdate(isPlayingAudio: boolean) {
  const lastCheckRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(isPlayingAudio);

  useEffect(() => {
    isPlayingRef.current = isPlayingAudio;
  }, [isPlayingAudio]);

  useEffect(() => {
    if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) {
      return;
    }

    const checkAndApplySilently = async () => {
      const now = Date.now();
      if (inFlightRef.current || now - lastCheckRef.current < CHECK_INTERVAL_MS) {
        return;
      }
      inFlightRef.current = true;
      lastCheckRef.current = now;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (result.isAvailable) {
          const fetched = await Updates.fetchUpdateAsync();
          if (fetched.isNew && !isPlayingRef.current) {
            await Updates.reloadAsync();
          }
        }
      } catch {
        // Silent failure when offline or manifest unchanged — never interrupt user
      } finally {
        inFlightRef.current = false;
      }
    };

    // Initial check shortly after startup (non-blocking)
    const startupTimer = setTimeout(() => {
      checkAndApplySilently();
    }, 2500);

    // Re-check silently whenever the user returns to the app
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        checkAndApplySilently();
      }
    });

    return () => {
      clearTimeout(startupTimer);
      sub.remove();
    };
  }, []);
}
