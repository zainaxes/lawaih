import React, { useMemo, useState } from 'react';
import {
  Platform,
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
import { useLawaih } from '../context/LawaihContext';
import { TrackRow } from '../components/TrackRow';
import { SmartArtwork } from '../components/SmartArtwork';
import { formatBytes } from '../services/offlineStorage';
import { encodeSharedPlaylist } from '../services/playlistShare';
import { CustomPlaylist, Reciter } from '../types/catalog';

export type CompanionRoute = 'salah' | 'tasbih' | 'hijri';

interface LibraryScreenProps {
  initialFilter?: 'all' | 'downloaded' | 'liked' | 'playlists' | 'reciters';
  onOpenReciter: (reciter: Reciter) => void;
  onOpenCompanion: (route: CompanionRoute) => void;
}

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  initialFilter = 'all',
  onOpenReciter,
  onOpenCompanion,
}) => {
  const {
    catalog,
    downloads,
    offlineBooks,
    likedTrackIds,
    playlists,
    createPlaylist,
    deletePlaylist,
    isOnline,
    playTrack,
    openSettings,
  } = useLawaih();

  const [filter, setFilter] = useState<
    'all' | 'downloaded' | 'liked' | 'playlists' | 'reciters'
  >(initialFilter);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const downloadedTracks = useMemo(
    () => downloads.map((d) => d.track),
    [downloads]
  );

  const totalDownloadBytes = useMemo(
    () =>
      downloads.reduce((acc, d) => acc + (d.fileSizeBytes || 0), 0) +
      offlineBooks.reduce((acc, b) => acc + (b.fileSizeBytes || 0), 0),
    [downloads, offlineBooks]
  );

  const likedTracks = useMemo(() => {
    if (!catalog) return [];
    const likedSet = new Set(likedTrackIds);
    return catalog.tracks.filter((t) => likedSet.has(t.id));
  }, [catalog, likedTrackIds]);

  const filters: Array<{
    key: 'all' | 'downloaded' | 'liked' | 'playlists' | 'reciters';
    label: string;
  }> = [
    { key: 'all', label: 'All' },
    { key: 'downloaded', label: `Downloaded (${downloads.length + offlineBooks.length})` },
    { key: 'playlists', label: `Playlists (${playlists.length})` },
    { key: 'liked', label: `Liked (${likedTracks.length})` },
    { key: 'reciters', label: 'Reciters' },
  ];

  const handleCreatePlaylist = async () => {
    if (!newPlaylistName.trim()) return;
    await createPlaylist(newPlaylistName.trim());
    setNewPlaylistName('');
  };

  const handleSharePlaylist = async (pl: CustomPlaylist) => {
    const { webUrl, deepLink } = encodeSharedPlaylist(pl);
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(webUrl).catch(() => {});
      setShareMsg(`Copied accountless share link for "${pl.name}"!`);
    } else {
      await Share.share({
        title: pl.name,
        message: `Listen to "${pl.name}" on Lawaih (100% Free):\n${webUrl}\n(${deepLink})`,
      });
    }
  };

  const companionRows: Array<{
    route: CompanionRoute;
    title: string;
    subtitle: string;
    icon: keyof typeof Ionicons.glyphMap;
  }> = [
    {
      route: 'salah',
      title: 'Salah Times & Qibla',
      subtitle: 'Offline Hanafi schedule & compass',
      icon: 'compass-outline',
    },
    {
      route: 'tasbih',
      title: 'Digital Tasbih',
      subtitle: 'Tactile circular Zikr counter',
      icon: 'radio-button-on-outline',
    },
    {
      route: 'hijri',
      title: 'Hijri Calendar & Occasions',
      subtitle: 'Monthly grid & blessed day feeds',
      icon: 'calendar-outline',
    },
  ];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <Text style={styles.headerTitle}>Your Library</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={styles.freeBadge}>
            <Ionicons
              name="shield-checkmark"
              size={14}
              color={colors.brandPrimary}
            />
            <Text style={styles.freeBadgeText}>Zero Limits</Text>
          </View>
          <TouchableOpacity onPress={openSettings} style={{ padding: 4 }}>
            <Ionicons name="settings-outline" size={22} color={colors.white} />
          </TouchableOpacity>
        </View>
      </View>

      {!isOnline ? (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline" size={18} color="#000" />
          <Text style={styles.offlineBannerText}>
            You are offline. Showing locally saved audio, video, books & tools.
          </Text>
        </View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        {filters.map((f) => {
          const active = filter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setFilter(f.key)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* 3 Compact Spotify-style Drill-Down Action Rows */}
      {filter === 'all' ? (
        <View style={styles.companionBlock}>
          {companionRows.map((item) => (
            <TouchableOpacity
              key={item.route}
              style={styles.companionRow}
              onPress={() => onOpenCompanion(item.route)}
              activeOpacity={0.75}
            >
              <View style={styles.companionIconBox}>
                <Ionicons name={item.icon} size={22} color={colors.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.companionTitle}>{item.title}</Text>
                <Text style={styles.companionSub}>{item.subtitle}</Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.greyInactive}
              />
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {/* Downloaded Section */}
      {filter === 'all' || filter === 'downloaded' ? (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Offline Downloads</Text>
            <Text style={styles.storageText}>
              {formatBytes(totalDownloadBytes)} used
            </Text>
          </View>

          {downloadedTracks.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons
                name="arrow-down-circle-outline"
                size={32}
                color={colors.greyInactive}
              />
              <Text style={styles.emptyTitle}>No offline audio/video yet</Text>
              <Text style={styles.emptySub}>
                Tap the download icon on any track to save locally for 100%
                offline playback.
              </Text>
            </View>
          ) : (
            <>
              <TouchableOpacity
                style={styles.playAllBtn}
                onPress={() => playTrack(downloadedTracks[0], downloadedTracks)}
              >
                <Ionicons name="play" size={16} color="#000" />
                <Text style={styles.playAllText}>Play All Offline</Text>
              </TouchableOpacity>
              {downloadedTracks.map((track, idx) => (
                <TrackRow
                  key={`dl-${track.id}`}
                  track={track}
                  index={idx}
                  queue={downloadedTracks}
                />
              ))}
            </>
          )}
        </View>
      ) : null}

      {/* Custom Playlists Section */}
      {filter === 'all' || filter === 'playlists' ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Custom Playlists (Shareable)</Text>
          <View style={styles.createPlaylistRow}>
            <TextInput
              style={styles.playlistInput}
              placeholder="New playlist name (e.g. Morning Azkar)..."
              placeholderTextColor="#777"
              value={newPlaylistName}
              onChangeText={setNewPlaylistName}
            />
            <TouchableOpacity
              style={styles.createBtn}
              onPress={handleCreatePlaylist}
            >
              <Text style={styles.createBtnText}>Create</Text>
            </TouchableOpacity>
          </View>

          {shareMsg ? <Text style={styles.shareToast}>{shareMsg}</Text> : null}

          {playlists.map((pl) => {
            const plTracks = (catalog?.tracks || []).filter((t) =>
              pl.trackIds.includes(t.id)
            );
            return (
              <View key={pl.id} style={styles.playlistCard}>
                <View style={styles.playlistHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.playlistName}>{pl.name}</Text>
                    <Text style={styles.playlistMeta}>
                      {plTracks.length} {plTracks.length === 1 ? 'item' : 'items'}
                    </Text>
                  </View>
                  {plTracks.length > 0 ? (
                    <>
                      <TouchableOpacity
                        onPress={() => handleSharePlaylist(pl)}
                        style={{ padding: 6 }}
                      >
                        <Ionicons
                          name="share-social-outline"
                          size={18}
                          color={colors.brandPrimary}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => playTrack(plTracks[0], plTracks)}
                        style={styles.smallPlayBtn}
                      >
                        <Ionicons name="play" size={16} color="#000" />
                      </TouchableOpacity>
                    </>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => deletePlaylist(pl.id)}
                    style={{ padding: 6 }}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={18}
                      color={colors.greyInactive}
                    />
                  </TouchableOpacity>
                </View>
                {plTracks.map((t, idx) => (
                  <TrackRow
                    key={`${pl.id}-${t.id}`}
                    track={t}
                    index={idx}
                    queue={plTracks}
                  />
                ))}
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Liked Section */}
      {filter === 'all' || filter === 'liked' ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Liked Reflections</Text>
          {likedTracks.length === 0 ? (
            <Text style={styles.emptySub}>
              Tap the heart icon on any track to save it here.
            </Text>
          ) : (
            likedTracks.map((track, idx) => (
              <TrackRow
                key={`like-${track.id}`}
                track={track}
                index={idx}
                queue={likedTracks}
              />
            ))
          )}
        </View>
      ) : null}

      {/* Reciters Section */}
      {filter === 'all' || filter === 'reciters' ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Verified Reciters & Scholars</Text>
          {(catalog?.reciters || []).map((rec) => (
            <TouchableOpacity
              key={rec.id}
              style={styles.reciterRow}
              onPress={() => onOpenReciter(rec)}
            >
              <SmartArtwork
                uri={rec.avatar_url}
                title={rec.name}
                size={50}
                borderRadius={25}
              />
              <View style={{ flex: 1 }}>
                <View
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                >
                  <Text style={styles.reciterName}>{rec.name}</Text>
                  {rec.verified_badge ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={14}
                      color={colors.brandPrimary}
                    />
                  ) : null}
                </View>
                <Text style={styles.reciterSub}>
                  {rec.monthly_listeners_display}
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.greyInactive}
              />
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.blackBg,
  },
  content: {
    padding: 16,
    paddingBottom: 130,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerTitle: {
    color: colors.white,
    fontSize: 26,
    fontWeight: '800',
  },
  freeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1d2d22',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  freeBadgeText: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.goldAccent,
    padding: 10,
    borderRadius: 8,
    marginBottom: 14,
  },
  offlineBannerText: {
    color: '#000',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  chipsRow: {
    gap: 8,
    marginBottom: 18,
  },
  chip: {
    backgroundColor: '#242424',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
  },
  chipActive: {
    backgroundColor: colors.brandPrimary,
  },
  chipText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#000',
    fontWeight: '700',
  },
  companionBlock: {
    gap: 8,
    marginBottom: 24,
  },
  companionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#181818',
    padding: 10,
    borderRadius: 8,
    gap: 12,
  },
  companionIconBox: {
    width: 48,
    height: 48,
    borderRadius: 6,
    backgroundColor: '#242424',
    alignItems: 'center',
    justifyContent: 'center',
  },
  companionTitle: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  companionSub: {
    color: '#B3B3B3',
    fontSize: 12.5,
    marginTop: 2,
  },
  section: {
    marginBottom: 26,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 10,
  },
  storageText: {
    color: colors.greyInactive,
    fontSize: 12.5,
    fontWeight: '600',
  },
  emptyCard: {
    backgroundColor: colors.surfaceCard,
    borderRadius: 10,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  emptySub: {
    color: colors.greyInactive,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  playAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    marginBottom: 10,
  },
  playAllText: {
    color: '#000',
    fontSize: 13.5,
    fontWeight: '700',
  },
  createPlaylistRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  playlistInput: {
    flex: 1,
    backgroundColor: '#222222',
    color: colors.white,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 42,
    fontSize: 13.5,
  },
  createBtn: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 16,
    borderRadius: 8,
    justifyContent: 'center',
  },
  createBtnText: {
    color: '#000',
    fontSize: 13.5,
    fontWeight: '800',
  },
  shareToast: {
    color: colors.brandPrimary,
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 8,
  },
  playlistCard: {
    backgroundColor: colors.surfaceCard,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  playlistHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  playlistName: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  playlistMeta: {
    color: colors.greyInactive,
    fontSize: 12,
  },
  smallPlayBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reciterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
  },
  reciterName: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  reciterSub: {
    color: colors.greyInactive,
    fontSize: 12.5,
    marginTop: 2,
  },
});
