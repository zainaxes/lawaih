import React from 'react';
import { Platform, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface UploadScreenProps {
  onNavigate: (path: string) => void;
}

const CREATOR_STUDIO_URL = 'https://creator.lawaih.zainaxes.com/dashboard';

export const UploadScreen: React.FC<UploadScreenProps> = ({ onNavigate }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  if (Platform.OS !== 'web') {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: LAWAIH_TOKENS.bgCanvas,
          padding: 24,
          justifyContent: 'center',
          alignItems: 'center',
          gap: 14,
        }}
      >
        <Ionicons name="cloud-upload-outline" size={36} color={LAWAIH_TOKENS.accentPrimaryHover} />
        <Text style={{ color: LAWAIH_TOKENS.textHeading, fontSize: 22, fontWeight: '700' }}>
          Lawaih for Creators
        </Text>
        <Text
          style={{
            color: LAWAIH_TOKENS.textSubdued,
            fontSize: 14,
            textAlign: 'center',
            maxWidth: 340,
          }}
        >
          Upload recitations, lectures, and naats from the Creator Studio web portal.
        </Text>
        <TouchableOpacity
          onPress={() => onNavigate('/creator-guidelines')}
          style={{
            paddingHorizontal: 20,
            paddingVertical: 10,
            borderRadius: 9999,
            backgroundColor: LAWAIH_TOKENS.accentPrimary,
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' }}>
            Creator Guidelines
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <div
      style={{
        minHeight: '100%',
        backgroundColor: LAWAIH_TOKENS.bgCanvas,
        padding: isDesktop ? '64px 32px' : '40px 20px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 540,
          padding: isDesktop ? 40 : 28,
          borderRadius: 16,
          backgroundColor: LAWAIH_TOKENS.bgSurface,
          border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 18,
        }}
      >
        <Ionicons
          name="cloud-upload-outline"
          size={32}
          color={LAWAIH_TOKENS.accentPrimaryHover}
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h1
            style={{
              margin: 0,
              color: LAWAIH_TOKENS.textHeading,
              fontSize: isDesktop ? 28 : 22,
              fontWeight: 800,
              letterSpacing: -0.5,
            }}
          >
            Share authentic Islamic audio with the world
          </h1>
          <p
            style={{
              margin: 0,
              color: LAWAIH_TOKENS.textSubdued,
              fontSize: 14.5,
              lineHeight: 1.55,
            }}
          >
            Publish verified Quran recitations, scholarly lectures, Naats, and manuscripts
            through the dedicated Lawaih Creator Studio with lossless mastering and
            analytics.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 4 }}>
          <a
            href={CREATOR_STUDIO_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              height: 40,
              padding: '0 22px',
              borderRadius: 9999,
              backgroundColor: LAWAIH_TOKENS.accentPrimary,
              color: '#FFFFFF',
              fontSize: 13.5,
              fontWeight: 700,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>Open Creator Studio</span>
            <Ionicons name="open-outline" size={15} color="#FFFFFF" />
          </a>

          <a
            href="https://creator.lawaih.zainaxes.com/guide"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              height: 40,
              padding: '0 18px',
              borderRadius: 9999,
              border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
              backgroundColor: 'transparent',
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 13.5,
              fontWeight: 600,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span>Creator Guidelines</span>
            <Ionicons name="open-outline" size={14} color={LAWAIH_TOKENS.textPrimary} />
          </a>
        </div>
      </div>
    </div>
  );
};
