import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.zainaxes.lawaih',
  appName: 'Taffarus',
  webDir: 'dist',
  backgroundColor: '#121212',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
    allowNavigation: [
      'taffarus.com',
      'www.taffarus.com',
      'creator.taffarus.com',
      'creators.taffarus.com',
      '*.supabase.co',
      'archive.org',
      '*.archive.org',
    ],
  },
  android: {
    backgroundColor: '#121212',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    backgroundColor: '#121212',
    contentInset: 'automatic',
    allowsLinkPreview: false,
    scrollEnabled: true,
    preferredContentMode: 'recommended',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#121212',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#121212',
      overlaysWebView: false,
    },
    CapacitorUpdater: {
      autoUpdate: false,
    },
  },
};

export default config;
