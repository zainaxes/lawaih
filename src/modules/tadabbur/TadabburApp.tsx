import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { TadabburBridgeProvider } from './TadabburBridgeProvider';
import { TadabburReader } from './TadabburReader';
import type { TadabburBridge } from './bridge';
import type { SurahPackContent } from './types';

export interface TadabburRouteState {
  section: 'reader' | 'saved' | 'offline' | 'masail' | 'admin_verify' | 'admin_masail';
  surah?: number;
  ayah?: number;
  masailSlug?: string;
}

export function parseTadabburSubPath(subPath: string): TadabburRouteState {
  const clean = (subPath || '/').replace(/^\/+|\/+$/g, '');
  if (!clean) return { section: 'reader', surah: 1 };
  const parts = clean.split('/').filter(Boolean);
  if (parts[0] === 'saved') return { section: 'saved' };
  if (parts[0] === 'offline') return { section: 'offline' };
  if (parts[0] === 'masail') return { section: 'masail', masailSlug: parts[1] };
  if (parts[0] === 'admin' && parts[1] === 'verify') return { section: 'admin_verify' };
  if (parts[0] === 'admin' && parts[1] === 'masail') return { section: 'admin_masail' };

  const surahNum = Number.parseInt(parts[0], 10);
  const ayahNum = parts[1] ? Number.parseInt(parts[1], 10) : undefined;
  if (Number.isInteger(surahNum) && surahNum >= 1 && surahNum <= 114) {
    return {
      section: 'reader',
      surah: surahNum,
      ayah: ayahNum && Number.isInteger(ayahNum) && ayahNum >= 1 ? ayahNum : undefined,
    };
  }
  return { section: 'reader', surah: 1 };
}

export interface TadabburAppProps {
  bridge: TadabburBridge;
  subPath?: string;
  packContent?: SurahPackContent | null;
  guideEnabled?: boolean;
  renderGuideDrawer?: (props: {
    open: boolean;
    onClose: () => void;
    initialAyahKey?: string;
    initialWordId?: string;
  }) => React.ReactNode;
  renderMasailPublic?: (slug?: string) => React.ReactNode;
  renderAdminConsole?: (mode: 'verify' | 'masail') => React.ReactNode;
}

export const TadabburApp: React.FC<TadabburAppProps> = ({
  bridge,
  subPath = '/',
  packContent = null,
  guideEnabled = false,
  renderGuideDrawer,
  renderMasailPublic,
  renderAdminConsole,
}) => {
  const parsed = parseTadabburSubPath(subPath);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideContext, setGuideContext] = useState<{ ayahKey?: string; wordId?: string }>({});

  return (
    <TadabburBridgeProvider bridge={bridge}>
      <View style={{ flex: 1, backgroundColor: '#0A0B0C' }}>
        {parsed.section === 'masail' ? (
          renderMasailPublic ? (
            renderMasailPublic(parsed.masailSlug)
          ) : (
            <View style={{ flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center', gap: 10 }}>
              <Text style={{ color: '#E5E5E7', fontSize: 18, fontWeight: '600' }}>
                Verified Masail Library
              </Text>
              <Text style={{ color: '#AAB4B4', fontSize: 14, textAlign: 'center', maxWidth: 520 }}>
                No approved Masail record is published for this slug yet. Rulings appear only after Mufti sign-off.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={bridge.onNavigateBack}
                style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: '#26282B' }}
              >
                <Text style={{ color: '#E5E5E7', fontSize: 14 }}>Back</Text>
              </Pressable>
            </View>
          )
        ) : parsed.section === 'admin_verify' || parsed.section === 'admin_masail' ? (
          renderAdminConsole ? (
            renderAdminConsole(parsed.section === 'admin_verify' ? 'verify' : 'masail')
          ) : (
            <View style={{ flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center' }}>
              <Text style={{ color: '#E5E5E7', fontSize: 16 }}>
                Protected verification route requires server-verified reviewer credentials.
              </Text>
            </View>
          )
        ) : (
          <TadabburReader
            initialSurah={parsed.surah ?? 1}
            initialAyah={parsed.ayah}
            initialSection={parsed.section === 'saved' ? 'saved' : parsed.section === 'offline' ? 'offline' : 'reader'}
            packContent={packContent}
            guideEnabled={guideEnabled}
            onOpenGuide={(ctx) => {
              setGuideContext({ ayahKey: ctx.ayahKey, wordId: ctx.wordId });
              setGuideOpen(true);
            }}
          />
        )}

        {guideEnabled && renderGuideDrawer
          ? renderGuideDrawer({
              open: guideOpen,
              onClose: () => setGuideOpen(false),
              initialAyahKey: guideContext.ayahKey,
              initialWordId: guideContext.wordId,
            })
          : null}
      </View>
    </TadabburBridgeProvider>
  );
};

export default TadabburApp;
