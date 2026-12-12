import React, { useEffect } from 'react';
import { Platform, View, Text, StyleSheet } from 'react-native';
import { LAWAIH_TOKENS } from '../../theme/tokens';

export type MarketingPageKey =
  | 'home'
  | 'about'
  | 'events'
  | 'legal'
  | 'get-started'
  | 'access'
  | 'publishing'
  | 'guide'
  | 'support';

interface CreatorLandingScreenProps {
  isSignedIn: boolean;
  page?: MarketingPageKey;
  onNavigateCreator: (subPath: string) => void;
}

const PAGE_TO_PATH: Record<MarketingPageKey, string> = {
  home: '/marketing/',
  about: '/marketing/about-us/',
  events: '/marketing/events/',
  legal: '/marketing/legal-notice/',
  'get-started': '/marketing/',
  access: '/marketing/',
  publishing: '/marketing/',
  guide: '/marketing/',
  support: '/marketing/',
};

export const CreatorLandingScreen: React.FC<CreatorLandingScreenProps> = ({
  page = 'home',
}) => {
  const targetPath = PAGE_TO_PATH[page] || '/marketing/';

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.replace(targetPath);
    }
  }, [targetPath]);

  return (
    <View style={styles.container}>
      <Text style={styles.text}>Redirecting to Taffarus...</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgVoid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 16,
  },
});
