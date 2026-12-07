import React, { useEffect, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';

const LAWAIH_LOGO = require('../assets/images/lawaih-logo.png');

interface SettingsModalProps {
  onNavigate?: (path: string) => void;
  onAfterClose?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  onNavigate,
  onAfterClose,
}) => {
  const {
    settingsOpen,
    closeSettings,
    catalog,
    refreshCatalog,
    exportBackupJson,
    importBackupJson,
    openReportModal,
    likedTrackIds,
    playlists,
    downloads,
    offlineBooks,
    openOnboarding,
    showToast,
  } = useLawaih();

  const [importText, setImportText] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleClose = () => {
    closeSettings();
    onAfterClose?.();
  };

  useEffect(() => {
    if (!settingsOpen || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeSettings();
        onAfterClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, closeSettings, onAfterClose]);

  if (!settingsOpen) return null;

  const handleExport = async () => {
    try {
      const json = await exportBackupJson();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `lawaih-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        setStatusMsg('Backup saved.');
      } else {
        await Share.share({
          message: json,
          title: 'Lawaih Library Backup',
        });
        setStatusMsg('Backup shared.');
      }
    } catch (e: any) {
      setStatusMsg(e?.message || 'Export failed.');
    }
  };

  const handleImport = async () => {
    try {
      await importBackupJson(importText);
      setShowImportBox(false);
      setImportText('');
      setStatusMsg('Library restored.');
    } catch (e: any) {
      setStatusMsg(e?.message || 'Invalid backup file.');
    }
  };

  const handleCheckUpdate = async () => {
    try {
      const url =
        Platform.OS === 'web'
          ? '/api/check-update'
          : catalog?.appConfig?.store_update_url ||
            'https://lawaih.zainaxes.com/api/check-update';
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('status');
      const data = await resp.json();
      if (data.updateAvailable) {
        setUpdateInfo(`v${data.latestVersionName} available`);
      } else {
        setUpdateInfo(`Up to date (v${data.latestVersionName || '1.0.0'})`);
      }
    } catch {
      setUpdateInfo('v1.0.0');
    }
  };

  const handleRefreshCatalog = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshCatalog();
      showToast('Catalog synced');
      setStatusMsg('Catalog updated.');
    } finally {
      setRefreshing(false);
    }
  };

  const navigateItem = (path: string) => {
    closeSettings();
    if (onNavigate) onNavigate(path);
  };

  return (
    <Modal
      visible={settingsOpen}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View style={styles.headerRow}>
            <View style={styles.brandRow}>
              <Image
                source={LAWAIH_LOGO}
                style={styles.logo}
                resizeMode="contain"
              />
              <Text style={styles.title}>Settings</Text>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              style={styles.closeBtn}
              accessibilityLabel="Close Settings"
            >
              <Ionicons name="close" size={20} color="#E5E5E7" />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >

            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{likedTrackIds.length}</Text>
                <Text style={styles.statLabel}>Liked</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{playlists.length}</Text>
                <Text style={styles.statLabel}>Playlists</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{downloads.length + offlineBooks.length}</Text>
                <Text style={styles.statLabel}>Offline</Text>
              </View>
            </View>

            <Text style={styles.sectionLabel}>Library</Text>
            <View style={styles.group}>
              <TouchableOpacity style={styles.row} onPress={handleExport}>
                <Ionicons name="download-outline" size={18} color="#B3B3B3" />
                <Text style={styles.rowTitle}>Export backup</Text>
                <Ionicons name="chevron-forward" size={16} color="#727272" />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.row, styles.rowLast]}
                onPress={() => setShowImportBox((v) => !v)}
              >
                <Ionicons name="cloud-upload-outline" size={18} color="#B3B3B3" />
                <Text style={styles.rowTitle}>Import backup</Text>
                <Ionicons name="chevron-forward" size={16} color="#727272" />
              </TouchableOpacity>
            </View>

            {showImportBox ? (
              <View style={styles.importBox}>
                <TextInput
                  style={styles.importInput}
                  multiline
                  placeholder="Paste backup JSON..."
                  placeholderTextColor="#777"
                  value={importText}
                  onChangeText={setImportText}
                />
                <TouchableOpacity style={styles.restoreBtn} onPress={handleImport}>
                  <Text style={styles.restoreBtnText}>Restore</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {statusMsg ? <Text style={styles.statusText}>{statusMsg}</Text> : null}

            <Text style={styles.sectionLabel}>Preferences</Text>
            <View style={styles.group}>
              <TouchableOpacity
                style={styles.row}
                onPress={() => {
                  closeSettings();
                  openOnboarding();
                }}
              >
                <Ionicons name="options-outline" size={18} color="#B3B3B3" />
                <Text style={styles.rowTitle}>Feed preferences</Text>
                <Ionicons name="chevron-forward" size={16} color="#727272" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.row} onPress={handleRefreshCatalog}>
                <Ionicons name="sync-outline" size={18} color="#B3B3B3" />
                <Text style={styles.rowTitle}>
                  {refreshing ? 'Syncing…' : 'Sync catalog'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color="#727272" />
              </TouchableOpacity>

              <TouchableOpacity style={[styles.row, styles.rowLast]} onPress={handleCheckUpdate}>
                <Ionicons name="arrow-up-circle-outline" size={18} color="#B3B3B3" />
                <Text style={styles.rowTitle}>App updates</Text>
                <Text style={styles.rowMeta}>{updateInfo || 'Check'}</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.sectionLabel}>More</Text>
            <View style={styles.group}>
              <TouchableOpacity
                style={styles.row}
                onPress={() => {
                  closeSettings();
                  if (
                    Platform.OS === 'web' &&
                    typeof window !== 'undefined' &&
                    window.location.hostname.toLowerCase() === 'lawaih.zainaxes.com'
                  ) {
                    window.location.href = 'https://creator.lawaih.zainaxes.com/dashboard';
                  } else {
                    onNavigate?.('/creators/dashboard');
                  }
                }}
              >
                <Ionicons name="mic-outline" size={18} color="#B3B3B3" />
                <Text style={styles.rowTitle}>Lawaih for Creators</Text>
                <Ionicons name="chevron-forward" size={16} color="#727272" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.row}
                onPress={() => {
                  closeSettings();
                  openReportModal(null);
                }}
              >
                <Ionicons name="flag-outline" size={18} color="#B3B3B3" />
                <Text style={styles.rowTitle}>Report an issue</Text>
                <Ionicons name="chevron-forward" size={16} color="#727272" />
              </TouchableOpacity>

              {(
                [
                  { label: 'Download native app', path: '/download', icon: 'laptop-outline' as const },
                  { label: 'About', path: '/about', icon: 'information-circle-outline' as const },
                  { label: 'Privacy', path: '/privacy', icon: 'shield-checkmark-outline' as const },
                  { label: 'Terms & Copyright', path: '/terms', icon: 'document-text-outline' as const },
                  { label: 'Contact', path: '/contact', icon: 'mail-outline' as const },
                ] as const
              ).map((item, idx, arr) => (
                <TouchableOpacity
                  key={item.path}
                  style={[styles.row, idx === arr.length - 1 && styles.rowLast]}
                  onPress={() => navigateItem(item.path)}
                >
                  <Ionicons name={item.icon} size={18} color="#B3B3B3" />
                  <Text style={styles.rowTitle}>{item.label}</Text>
                  <Ionicons name="chevron-forward" size={16} color="#727272" />
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.footerText}>Lawaih · ZainAxes</Text>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#121212',
    borderRadius: 14,
    maxWidth: 460,
    maxHeight: '88%',
    width: '100%',
    alignSelf: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: '#162424',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    zIndex: 10,
  },
  scrollBody: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 22,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logo: {
    width: 30,
    height: 30,
  },
  title: {
    color: colors.white,
    fontSize: 19,
    fontWeight: '800',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: '#181818',
    borderRadius: 10,
    paddingVertical: 12,
    marginBottom: 16,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statVal: {
    color: colors.white,
    fontSize: 17,
    fontWeight: '800',
  },
  statLabel: {
    color: '#A7A7A7',
    fontSize: 11.5,
    marginTop: 2,
  },
  sectionLabel: {
    color: '#A7A7A7',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
    marginBottom: 8,
  },
  group: {
    backgroundColor: '#181818',
    borderRadius: 10,
    overflow: 'hidden',
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowTitle: {
    flex: 1,
    color: colors.white,
    fontSize: 14,
    fontWeight: '600',
  },
  rowMeta: {
    color: '#A7A7A7',
    fontSize: 12.5,
    fontWeight: '500',
  },
  importBox: {
    backgroundColor: '#181818',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  importInput: {
    color: colors.white,
    backgroundColor: '#121212',
    borderRadius: 8,
    padding: 10,
    minHeight: 84,
    textAlignVertical: 'top',
    fontSize: 12.5,
  },
  restoreBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 9999,
    paddingVertical: 9,
    alignItems: 'center',
    marginTop: 10,
  },
  restoreBtnText: {
    color: '#000000',
    fontWeight: '700',
    fontSize: 13,
  },
  statusText: {
    color: ENCORE.accentGreen,
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 8,
  },
  footerText: {
    color: '#727272',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 8,
  },
});
