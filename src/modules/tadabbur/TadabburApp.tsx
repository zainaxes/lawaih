import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, View, Text, Pressable } from 'react-native';
import { TadabburBridgeProvider } from './TadabburBridgeProvider';
import type { TadabburBridge } from './bridge';
import type { SurahPackContent } from './types';
import {
  LAWAIH_AI_GUIDE_ENABLED,
  TADABBUR_PALETTE,
  loadTadabburTheme,
  saveTadabburTheme,
  type TadabburColorScheme,
  type TadabburSpace,
} from './tadabburState';
import { TadabburRouter } from './hub/TadabburRouter';
import { TadabburQuranReader } from './TadabburQuranReader';
import { TadabburHadithSpace } from './TadabburHadithSpace';
import { TadabburMasailSpace } from './TadabburMasailSpace';
import { TadabburGuideSpace } from './TadabburGuideSpace';
import type { GuideAttachedContext } from './guideStreamClient';

export interface TadabburRouteState {
  space: TadabburSpace;
  surah?: number;
  ayah?: number;
  page?: number;
  fromReminder?: boolean;
  masailSlug?: string;
}

export function parseTadabburSubPath(subPath: string, search = ''): TadabburRouteState {
  const [rawPath, inlineQuery = ''] = (subPath || '/').split('?');
  const queryString = inlineQuery || (search ? search.replace(/^\?/, '') : '');
  let page: number | undefined;
  let fromReminder = false;

  if (queryString) {
    try {
      const params = new URLSearchParams(queryString);
      const rawPage = params.get('page');
      if (rawPage) {
        const parsedPage = Number.parseInt(rawPage, 10);
        if (Number.isInteger(parsedPage) && parsedPage >= 1) page = parsedPage;
      }
      fromReminder = params.get('from') === 'reminder';
    } catch {
      // ignore malformed query string
    }
  }

  const clean = (rawPath || '/').replace(/^\/+|\/+$/g, '');
  if (!clean) return { space: 'quran', page, fromReminder };
  const parts = clean.split('/').filter(Boolean);
  const head = (parts[0] || '').toLowerCase();

  if (head === 'hadith') return { space: 'hadith' };
  if (head === 'masail') return { space: 'masail', masailSlug: parts[1] };
  if (head === 'guide') return { space: LAWAIH_AI_GUIDE_ENABLED ? 'guide' : 'quran' };
  if (head === 'quran') {
    const s = parts[1] ? Number.parseInt(parts[1], 10) : undefined;
    const a = parts[2] ? Number.parseInt(parts[2], 10) : undefined;
    return {
      space: 'quran',
      surah: s && Number.isInteger(s) && s >= 1 && s <= 114 ? s : undefined,
      ayah: a && Number.isInteger(a) && a >= 1 ? a : undefined,
      page,
      fromReminder,
    };
  }

  const surahNum = Number.parseInt(parts[0], 10);
  const ayahNum = parts[1] ? Number.parseInt(parts[1], 10) : undefined;
  if (Number.isInteger(surahNum) && surahNum >= 1 && surahNum <= 114) {
    return {
      space: 'quran',
      surah: surahNum,
      ayah: ayahNum && Number.isInteger(ayahNum) && ayahNum >= 1 ? ayahNum : undefined,
      page,
      fromReminder,
    };
  }
  return { space: 'quran', page, fromReminder };
}

export interface TadabburAppProps {
  bridge: TadabburBridge;
  subPath?: string;
  packContent?: SurahPackContent | null;
  guideEnabled?: boolean;
  onNavigateApp?: (path: string) => void;
  onAskGuide?: (ctx: GuideAttachedContext) => void;
  renderGuideDrawer?: (props: {
    open: boolean;
    onClose: () => void;
    initialAyahKey?: string;
    initialWordId?: string;
  }) => React.ReactNode;
  renderMasailPublic?: (slug?: string) => React.ReactNode;
  renderAdminConsole?: (mode: 'verify' | 'masail') => React.ReactNode;
}

const ALL_SPACES: ReadonlyArray<{ id: TadabburSpace; label: string; path: string }> = [
  { id: 'quran', label: 'Quran', path: '/tadabbur/quran' },
  { id: 'hadith', label: 'Hadith', path: '/tadabbur/hadith' },
  { id: 'masail', label: 'Masail', path: '/tadabbur/masail' },
  { id: 'guide', label: 'Guide', path: '/tadabbur/guide' },
];

const SPACES = LAWAIH_AI_GUIDE_ENABLED
  ? ALL_SPACES
  : ALL_SPACES.filter((s) => s.id !== 'guide');

export const TadabburApp: React.FC<TadabburAppProps> = ({
  bridge,
  subPath = '/',
  onNavigateApp,
  onAskGuide,
}) => {
  const parsed = useMemo(() => {
    const search =
      Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.search : '';
    return parseTadabburSubPath(subPath, search);
  }, [subPath]);
  const [activeSpace, setActiveSpace] = useState<TadabburSpace>(parsed.space);
  const [theme, setTheme] = useState<TadabburColorScheme>(() => loadTadabburTheme());

  useEffect(() => {
    setActiveSpace(parsed.space);
  }, [parsed.space]);

  const palette = TADABBUR_PALETTE[theme];

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: TadabburColorScheme = prev === 'dark' ? 'light' : 'dark';
      saveTadabburTheme(next);
      return next;
    });
  }, []);

  const handleSwitchSpace = useCallback(
    (space: TadabburSpace, path: string) => {
      setActiveSpace(space);
      onNavigateApp?.(path);
    },
    [onNavigateApp]
  );

  const handleAskGuide = useCallback(
    (ctx: GuideAttachedContext) => {
      if (!LAWAIH_AI_GUIDE_ENABLED) return;
      onAskGuide?.(ctx);
    },
    [onAskGuide]
  );

  const handleBackToLawaih = useCallback(() => {
    if (onNavigateApp) {
      onNavigateApp('/explore');
    } else {
      bridge.onNavigateBack();
    }
  }, [onNavigateApp, bridge]);

  const handlePlayExternalTrack = useCallback(
    async (trackId: string, startSec: number) => {
      try {
        const lease = await bridge.media.acquireFocus();
        try {
          await bridge.media.playExternalTrack({
            trackId,
            startSec: Math.max(0, Math.floor(startSec)),
            leaseId: lease.leaseId,
          });
        } finally {
          lease.release();
        }
      } catch {
        // Non-fatal fallback if host player lease fails
      }
    },
    [bridge]
  );

  if (Platform.OS !== 'web') {
    return (
      <TadabburBridgeProvider bridge={bridge}>
        <View style={{ flex: 1, backgroundColor: palette.bg }}>
          <View
            style={{
              height: 52,
              paddingHorizontal: 16,
              borderBottomWidth: 1,
              borderBottomColor: palette.border,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Pressable onPress={handleBackToLawaih}>
              <Text style={{ color: palette.textSecondary, fontSize: 13 }}>← Explore</Text>
            </Pressable>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              {SPACES.map((s) => (
                <Pressable key={s.id} onPress={() => handleSwitchSpace(s.id, s.path)}>
                  <Text
                    style={{
                      color: activeSpace === s.id ? palette.text : palette.textMuted,
                      fontWeight: activeSpace === s.id ? '600' : '400',
                      fontSize: 13,
                    }}
                  >
                    {s.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable onPress={handleToggleTheme}>
              <Text style={{ color: palette.textSecondary, fontSize: 12 }}>
                {theme === 'dark' ? 'Light' : 'Dark'}
              </Text>
            </Pressable>
          </View>
          {activeSpace === 'quran' ? (
            <TadabburQuranReader
              theme={theme}
              initialSurah={parsed.surah}
              initialAyah={parsed.ayah}
              initialPage={parsed.page}
              fromReminder={parsed.fromReminder}
              onAskGuide={handleAskGuide}
            />
          ) : activeSpace === 'hadith' ? (
            <TadabburHadithSpace theme={theme} onAskGuide={handleAskGuide} />
          ) : activeSpace === 'masail' ? (
            <TadabburMasailSpace
              theme={theme}
              initialSlug={parsed.masailSlug}
              onAskGuide={handleAskGuide}
            />
          ) : (
            <TadabburGuideSpace theme={theme} />
          )}
        </View>
      </TadabburBridgeProvider>
    );
  }

  return (
    <TadabburBridgeProvider bridge={bridge}>
      <TadabburRouter
        basePath={bridge.config.routeBase || '/tadabbur'}
        apiBaseUrl={bridge.config.apiBaseUrl}
        packBaseUrl={bridge.config.packBaseUrl}
        subPath={subPath}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onNavigateApp={onNavigateApp}
        onExitToHost={handleBackToLawaih}
        onAskGuide={handleAskGuide}
        onPauseHostAudio={bridge.media.pauseExternalAudio}
        onPlayExternalTrack={handlePlayExternalTrack}
        requestWakeLock={bridge.requestWakeLock}
      />
    </TadabburBridgeProvider>
  );
};

export default TadabburApp;
