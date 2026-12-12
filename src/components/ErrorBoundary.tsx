import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ENCORE } from '../constants/encoreTheme';
import { LawaihMarkSvg } from './encore/GlobalTopBar';
import { isChunkFetchError, triggerGuardedChunkReload } from '../utils/lazyWithRetry';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    if (typeof console !== 'undefined') {
      console.error('[Taffarus ErrorBoundary]', error);
    }
    if (Platform.OS === 'web' && isChunkFetchError(error)) {
      triggerGuardedChunkReload();
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  handleResetCache = async () => {
    try {
      await AsyncStorage.multiRemove([
        'lawaih_remote_catalog_v6',
        'lawaih_remote_catalog_v5',
        'lawaih_remote_catalog_v4',
      ]);
      if (Platform.OS === 'web' && typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // ignore
    }
    this.handleReload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <View style={styles.root}>
        <View style={styles.card}>
          <View style={{ marginBottom: 14 }}>
            <LawaihMarkSvg size={48} />
          </View>
          <Text style={styles.title}>Something interrupted playback</Text>
          <Text style={styles.body}>
            Taffarus encountered an unexpected error. Your saved playlists and offline library remain safe.
          </Text>
          {this.state.errorMessage ? (
            <Text style={styles.detail} numberOfLines={3}>
              {this.state.errorMessage}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <TouchableOpacity style={styles.primaryBtn} onPress={this.handleReload}>
              <Text style={styles.primaryBtnText}>Reload Taffarus</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={this.handleResetCache}>
              <Text style={styles.secondaryBtnText}>Reset Cache</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ENCORE.bgBlack,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: ENCORE.bgCardSolid,
    borderRadius: 8,
    padding: 24,
    borderWidth: 1,
    borderColor: ENCORE.borderSubtle,
  },
  title: {
    color: ENCORE.textPrimary,
    fontSize: 20,
    fontWeight: '700',
  },
  body: {
    color: ENCORE.textSecondary,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 10,
  },
  detail: {
    color: ENCORE.textSubdued,
    fontSize: 12,
    marginTop: 10,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  primaryBtn: {
    backgroundColor: ENCORE.accentGreen,
    borderRadius: 9999,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  primaryBtnText: {
    color: ENCORE.bgBlack,
    fontSize: 13,
    fontWeight: '700',
  },
  secondaryBtn: {
    backgroundColor: ENCORE.bgChip,
    borderRadius: 9999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  secondaryBtnText: {
    color: ENCORE.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
});
