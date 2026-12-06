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
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onNavigate }) => {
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

  useEffect(() => {
    if (!settingsOpen || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSettings();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, closeSettings]);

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
        setStatusMsg('Backup JSON downloaded.');
      } else {
        await Share.share({
          message: json,
          title: 'Lawaih Library Backup (.json)',
        });
        setStatusMsg('Backup shared.');
      }
    } catch (e: any) {
      setStatusMsg(e?.message || 'Failed to export backup.');
    }
  };

  const handleImport = async () => {
    try {
      await importBackupJson(importText);
      setShowImportBox(false);
      setImportText('');
      setStatusMsg('Library restored successfully!');
    } catch (e: any) {
      setStatusMsg(e?.message || 'Invalid backup JSON.');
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
        setUpdateInfo(
          `New version v${data.latestVersionName} available!`
        );
      } else {
        setUpdateInfo(`You are on the latest version (v${data.latestVersionName || '1.0.0'}).`);
      }
    } catch {
      setUpdateInfo('Lawaih v1.0.0 · Connected to live catalog.');
    }
  };

  const handleRefreshCatalog = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshCatalog();
      showToast('Catalog refreshed');
      setStatusMsg('Catalog synced with latest verified Sunni sources.');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Modal
      visible={settingsOpen}
      transparent
      animationType="slide"
      onRequestClose={closeSettings}
    >
      <Pressable style={styles.backdrop} onPress={closeSettings}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.headerRow}>
              <View style={styles.brandRow}>
                <Image
                  source={LAWAIH_LOGO}
                  style={styles.logo}
                  resizeMode="contain"
                />
                <View>
                  <Text style={styles.title}>Lawaih Settings</Text>
                  <Text style={styles.subtitle}>
                    100% Free · Zero Login · Ahl-us-Sunnah & Halal
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={closeSettings}>
                <Ionicons name="close" size={24} color={colors.greyInactive} />
              </TouchableOpacity>
            </View>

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

            <Text style={styles.sectionLabel}>LOCAL BACKUP & RESTORE (.JSON)</Text>
            <TouchableOpacity style={styles.actionRow} onPress={handleExport}>
              <Ionicons
                name="download-outline"
                size={20}
                color={colors.brandPrimary}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>Export Library Backup (.json)</Text>
                <Text style={styles.actionSub}>
                  Transfer liked tracks, playlists & resume position without login
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => setShowImportBox((v) => !v)}
            >
              <Ionicons
                name="cloud-upload-outline"
                size={20}
                color={colors.white}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>Import Library Backup (.json)</Text>
                <Text style={styles.actionSub}>
                  Paste previously exported Lawaih JSON data
                </Text>
              </View>
            </TouchableOpacity>

            {showImportBox ? (
              <View style={styles.importBox}>
                <TextInput
                  style={styles.importInput}
                  multiline
                  placeholder="Paste Lawaih backup JSON here..."
                  placeholderTextColor="#777"
                  value={importText}
                  onChangeText={setImportText}
                />
                <TouchableOpacity style={styles.restoreBtn} onPress={handleImport}>
                  <Text style={styles.restoreBtnText}>Restore Library</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {statusMsg ? <Text style={styles.statusText}>{statusMsg}</Text> : null}

            <Text style={styles.sectionLabel}>UPDATES & GOVERNANCE</Text>
            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => {
                closeSettings();
                openOnboarding();
              }}
            >
              <Ionicons
                name="sparkles-outline"
                size={20}
                color={ENCORE.accentGreen}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>Personalize Your Feed</Text>
                <Text style={styles.actionSub}>
                  Choose favorite scholars and preferred languages
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.actionRow} onPress={handleRefreshCatalog}>
              <Ionicons
                name="sync-outline"
                size={20}
                color={ENCORE.accentGreen}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>
                  {refreshing ? 'Refreshing Catalog...' : 'Refresh Verified Catalog'}
                </Text>
                <Text style={styles.actionSub}>
                  Sync latest Quran Tilawat, Bayans, Naats, and Sunni Kutub
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.actionRow} onPress={handleCheckUpdate}>
              <Ionicons
                name="refresh-circle-outline"
                size={20}
                color={ENCORE.accentGreen}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>Check App Updates</Text>
                <Text style={styles.actionSub}>
                  {updateInfo || 'lawaih.zainaxes.com · Version & OTA check'}
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => {
                closeSettings();
                openReportModal(null);
              }}
            >
              <Ionicons name="flag-outline" size={20} color={colors.goldAccent} />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>
                  Report Content / Rights Takedown
                </Text>
                <Text style={styles.actionSub}>
                  Flag non-halal audio, Aqidah concerns, or copyright claims
                </Text>
              </View>
            </TouchableOpacity>

            <Text style={styles.sectionLabel}>CREATORS, ABOUT &amp; LEGAL</Text>
            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => {
                closeSettings();
                if (
                  Platform.OS === 'web' &&
                  typeof window !== 'undefined' &&
                  window.location.hostname.toLowerCase() === 'lawaih.zainaxes.com'
                ) {
                  window.location.href = 'https://creators.lawaih.zainaxes.com/';
                } else if (onNavigate) {
                  onNavigate('/creators');
                }
              }}
            >
              <Ionicons name="mic-outline" size={20} color={ENCORE.accentGreen} />
              <View style={{ flex: 1 }}>
                <Text style={styles.actionTitle}>Lawaih for Creators</Text>
                <Text style={styles.actionSub}>
                  Publish Quran, Naats, Bayans &amp; Sunni Kutub free
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.greyInactive} />
            </TouchableOpacity>
            {(
              [
                { label: 'About Lawaih', sub: 'ZainAxes · Zain Ul Abidin', path: '/about', icon: 'information-circle-outline' as const },
                { label: 'Privacy Policy', sub: 'No account · Local device storage', path: '/privacy', icon: 'shield-checkmark-outline' as const },
                { label: 'Terms & Conditions', sub: 'Free Islamic knowledge · No media hosting', path: '/terms', icon: 'document-text-outline' as const },
                { label: 'Copyright & Removal (DMCA)', sub: 'report@zainaxes.com', path: '/dmca', icon: 'alert-circle-outline' as const },
                { label: 'Contact', sub: 'contact@zainaxes.com · zainaxes.com', path: '/contact', icon: 'mail-outline' as const },
              ] as const
            ).map((item) => (
              <TouchableOpacity
                key={item.path}
                style={styles.actionRow}
                onPress={() => {
                  closeSettings();
                  if (onNavigate) onNavigate(item.path);
                }}
              >
                <Ionicons name={item.icon} size={20} color={colors.greyLight} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.actionTitle}>{item.label}</Text>
                  <Text style={styles.actionSub}>{item.sub}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.greyInactive} />
              </TouchableOpacity>
            ))}

            <Text style={styles.footerText}>
              ZainAxes (zainaxes.com) · Zain Ul Abidin{'\n'}
              contact@zainaxes.com · report@zainaxes.com
            </Text>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: ENCORE.bgCardSolid,
    borderRadius: 12,
    padding: 20,
    maxWidth: 500,
    maxHeight: '88%',
    width: '100%',
    alignSelf: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logo: {
    width: 46,
    height: 46,
  },
  title: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    color: ENCORE.accentGreen,
    fontSize: 11.5,
    fontWeight: '600',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 18,
  },
  statBox: {
    flex: 1,
    backgroundColor: ENCORE.bgElevated,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statVal: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
  },
  statLabel: {
    color: colors.greyInactive,
    fontSize: 11.5,
  },
  sectionLabel: {
    color: colors.greyInactive,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 8,
    marginBottom: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: ENCORE.bgElevated,
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  actionTitle: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
  actionSub: {
    color: colors.greyInactive,
    fontSize: 12,
    marginTop: 2,
  },
  importBox: {
    backgroundColor: '#262626',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  importInput: {
    color: colors.white,
    backgroundColor: '#181818',
    borderRadius: 8,
    padding: 10,
    minHeight: 90,
    textAlignVertical: 'top',
    fontSize: 12,
  },
  restoreBtn: {
    backgroundColor: colors.brandPrimary,
    borderRadius: 18,
    paddingVertical: 9,
    alignItems: 'center',
    marginTop: 8,
  },
  restoreBtnText: {
    color: '#000',
    fontWeight: '800',
    fontSize: 13,
  },
  statusText: {
    color: colors.brandPrimary,
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 8,
  },
  footerText: {
    color: colors.greyInactive,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 12,
  },
});
