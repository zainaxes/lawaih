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
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../constants';
import { ENCORE } from '../constants/encoreTheme';
import { Z_INDEX } from '../theme/zIndex';
import { useLawaih } from '../context/LawaihContext';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { RestoreBackupModal } from './RestoreBackupModal';
import {
  checkForAppUpdates,
  forceRefreshAppBundle,
  getUpdateSnapshot,
  subscribeUpdateSnapshot,
  UpdateSnapshot,
} from '../platform/otaUpdater';
import { LawaihPlatform } from '../platform/detect';

const LAWAIH_LOGO = require('../assets/images/lawaih-logo.png');

const PLATFORM_LABELS: Record<LawaihPlatform, string> = {
  android: 'Android App',
  ios: 'iPhone (iOS)',
  ipados: 'iPad (iPadOS)',
  macos: 'macOS Desktop',
  windows: 'Windows Desktop',
  linux: 'Linux Desktop',
  web: 'Web / Installed PWA',
};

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
    openReportModal,
    likedTracks,
    playlists,
    downloads,
    offlineBooks,
    openOnboarding,
    showToast,
  } = useLawaih();

  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [updateSnap, setUpdateSnap] = useState<UpdateSnapshot>(() => getUpdateSnapshot());
  const [refreshing, setRefreshing] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);

  const handleClose = () => {
    closeSettings();
    onAfterClose?.();
  };

  useEffect(() => {
    if (!settingsOpen) return;
    return subscribeUpdateSnapshot((snap) => setUpdateSnap(snap));
  }, [settingsOpen]);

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
        setStatusMsg({ text: 'Backup saved.', tone: 'success' });
      } else {
        await Share.share({
          message: json,
          title: 'Lawaih Library Backup',
        });
        setStatusMsg({ text: 'Backup shared.', tone: 'success' });
      }
    } catch (e: any) {
      setStatusMsg({ text: e?.message || 'Export failed.', tone: 'error' });
    }
  };

  const handleCheckUpdate = async () => {
    if (updateSnap.status === 'checking' || updateSnap.status === 'downloading') return;
    const snap = await checkForAppUpdates({ manual: true });
    if (snap.status === 'ready') {
      showToast('Update ready to install');
    } else if (snap.status === 'native_available') {
      showToast(`New version v${snap.latestVersion || ''} available`);
    } else if (snap.status === 'up_to_date') {
      showToast('Lawaih is up to date');
    }
  };

  const handleApplyOrForceSync = async () => {
    if (applyingUpdate) return;
    setApplyingUpdate(true);
    try {
      await forceRefreshAppBundle();
    } catch {
      setStatusMsg({ text: 'Could not apply update. Please try again.', tone: 'error' });
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleRefreshCatalog = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshCatalog();
      showToast('Catalog synced');
      setStatusMsg({ text: 'Catalog updated.', tone: 'success' });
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
              <Ionicons name="close" size={20} color={LAWAIH_TOKENS.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >

            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{likedTracks.length}</Text>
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
                <Ionicons name="download-outline" size={18} color={ENCORE.textSecondary} />
                <Text style={styles.rowTitle}>Export backup</Text>
                <Ionicons name="chevron-forward" size={16} color={ENCORE.textSubdued} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.row, styles.rowLast]}
                onPress={() => setRestoreModalOpen(true)}
              >
                <Ionicons name="cloud-upload-outline" size={18} color={ENCORE.textSecondary} />
                <Text style={styles.rowTitle}>Import backup</Text>
                <Ionicons name="chevron-forward" size={16} color={ENCORE.textSubdued} />
              </TouchableOpacity>
            </View>

            {statusMsg ? (
              <Text
                style={statusMsg.tone === 'error' ? styles.statusErrorText : styles.statusText}
                accessibilityRole={statusMsg.tone === 'error' ? 'alert' : undefined}
              >
                {statusMsg.text}
              </Text>
            ) : null}

            <RestoreBackupModal
              visible={restoreModalOpen}
              onClose={() => setRestoreModalOpen(false)}
              onRestored={() => setStatusMsg({ text: 'Library restored.', tone: 'success' })}
            />

            <Text style={styles.sectionLabel}>Preferences</Text>
            <View style={styles.group}>
              <TouchableOpacity
                style={styles.row}
                onPress={() => {
                  closeSettings();
                  openOnboarding();
                }}
              >
                <Ionicons name="options-outline" size={18} color={ENCORE.textSecondary} />
                <Text style={styles.rowTitle}>Feed preferences</Text>
                <Ionicons name="chevron-forward" size={16} color={ENCORE.textSubdued} />
              </TouchableOpacity>

              <TouchableOpacity style={styles.row} onPress={handleRefreshCatalog}>
                <Ionicons name="sync-outline" size={18} color={ENCORE.textSecondary} />
                <Text style={styles.rowTitle}>
                  {refreshing ? 'Syncing…' : 'Sync catalog'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={ENCORE.textSubdued} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.row, styles.rowLast]}
                onPress={handleCheckUpdate}
                disabled={updateSnap.status === 'checking' || updateSnap.status === 'downloading'}
              >
                <Ionicons name="arrow-up-circle-outline" size={18} color={ENCORE.textSecondary} />
                <View style={styles.updateTextCol}>
                  <Text style={styles.rowTitle}>App updates</Text>
                  <Text style={styles.updateSubText}>
                    {PLATFORM_LABELS[updateSnap.platform]} · {updateSnap.message}
                  </Text>
                  {typeof updateSnap.progressPct === 'number' &&
                  updateSnap.status === 'downloading' ? (
                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          { width: `${Math.max(4, Math.min(100, updateSnap.progressPct))}%` },
                        ]}
                      />
                    </View>
                  ) : null}
                </View>
                <Text style={styles.rowMeta}>
                  {updateSnap.status === 'checking'
                    ? 'Checking…'
                    : updateSnap.status === 'downloading'
                    ? `${updateSnap.progressPct ?? 0}%`
                    : 'Check'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.updateActionsRow}>
              {updateSnap.readyToApply ? (
                <TouchableOpacity
                  style={styles.updatePrimaryBtn}
                  onPress={handleApplyOrForceSync}
                  disabled={applyingUpdate}
                >
                  <Ionicons name="refresh-circle-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.updatePrimaryBtnText}>
                    {applyingUpdate
                      ? 'Applying…'
                      : updateSnap.status === 'native_available'
                      ? `Install v${(updateSnap.latestVersion || '').replace(/^v/i, '')}`
                      : 'Restart & apply update'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.updateSecondaryBtn}
                  onPress={handleApplyOrForceSync}
                  disabled={applyingUpdate || updateSnap.status === 'checking' || updateSnap.status === 'downloading'}
                >
                  <Ionicons name="cloud-download-outline" size={15} color={ENCORE.textPrimary} />
                  <Text style={styles.updateSecondaryBtnText}>
                    {applyingUpdate ? 'Syncing…' : 'Force sync latest build'}
                  </Text>
                </TouchableOpacity>
              )}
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
                <Ionicons name="mic-outline" size={18} color={ENCORE.textSecondary} />
                <Text style={styles.rowTitle}>Lawaih for Creators</Text>
                <Ionicons name="chevron-forward" size={16} color={ENCORE.textSubdued} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.row}
                onPress={() => {
                  closeSettings();
                  openReportModal(null);
                }}
              >
                <Ionicons name="flag-outline" size={18} color={ENCORE.textSecondary} />
                <Text style={styles.rowTitle}>Report an issue</Text>
                <Ionicons name="chevron-forward" size={16} color={ENCORE.textSubdued} />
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
                  <Ionicons name={item.icon} size={18} color={ENCORE.textSecondary} />
                  <Text style={styles.rowTitle}>{item.label}</Text>
                  <Ionicons name="chevron-forward" size={16} color={ENCORE.textSubdued} />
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
    backgroundColor: ENCORE.bgBase,
    borderRadius: 12,
    maxWidth: 460,
    maxHeight: '88%',
    width: '100%',
    alignSelf: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: ENCORE.borderSubtle,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: ENCORE.bgEditorial,
    borderBottomWidth: 1,
    borderBottomColor: ENCORE.borderSubtle,
    zIndex: Z_INDEX.STICKY_HEADER,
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
    color: ENCORE.textPrimary,
    fontSize: 19,
    fontWeight: '800',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(229,229,231,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: ENCORE.bgCharcoal,
    borderRadius: 8,
    paddingVertical: 12,
    marginBottom: 16,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statVal: {
    color: ENCORE.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    color: ENCORE.textSecondary,
    fontSize: 11.5,
    marginTop: 2,
  },
  sectionLabel: {
    color: ENCORE.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
    marginBottom: 8,
  },
  group: {
    backgroundColor: ENCORE.bgCharcoal,
    borderRadius: 8,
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
    borderBottomColor: ENCORE.borderSubtle,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowTitle: {
    flex: 1,
    color: ENCORE.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  rowMeta: {
    color: ENCORE.textSecondary,
    fontSize: 12.5,
    fontWeight: '500',
  },
  updateTextCol: {
    flex: 1,
    gap: 2,
  },
  updateSubText: {
    color: ENCORE.textSecondary,
    fontSize: 11.5,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
    marginTop: 5,
  },
  progressFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: ENCORE.accentPrimary,
  },
  updateActionsRow: {
    marginTop: -4,
    marginBottom: 12,
  },
  updatePrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: ENCORE.accentPrimary,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  updatePrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  updateSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: ENCORE.bgCharcoal,
    borderWidth: 1,
    borderColor: ENCORE.borderSubtle,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  updateSecondaryBtnText: {
    color: ENCORE.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  importBox: {
    backgroundColor: ENCORE.bgCharcoal,
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  importInput: {
    color: ENCORE.textPrimary,
    backgroundColor: ENCORE.bgBase,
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
    color: ENCORE.bgVoid,
    fontWeight: '700',
    fontSize: 13,
  },
  statusText: {
    color: '#6FB3B3',
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 8,
  },
  statusErrorText: {
    color: '#F87171',
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 8,
  },
  footerText: {
    color: ENCORE.textSubdued,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 8,
  },
});
