import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { Track } from '../types/catalog';
import { SmartArtwork } from './SmartArtwork';

interface TrackRowProps {
  track: Track;
  index?: number;
  queue?: Track[];
  onPress?: () => void;
}

export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  queue,
  onPress,
}) => {
  const {
    playback,
    playTrack,
    downloads,
    downloadProgress,
    openDownloadSheet,
    likedTrackIds,
    toggleLike,
    playlists,
    addTrackToPlaylist,
    createPlaylist,
    addToQueue,
    openReportModal,
  } = useLawaih();

  const [menuOpen, setMenuOpen] = useState(false);

  const isActive = playback.currentTrack?.id === track.id;
  const isDownloaded = downloads.some((d) => d.trackId === track.id);
  const progress = downloadProgress[track.id];
  const isLiked = likedTrackIds.includes(track.id);
  const hasVideo = Boolean(track.video_480p_url || track.video_720p_url);

  const handlePlay = () => {
    if (onPress) {
      onPress();
    } else {
      playTrack(track, queue || [track]);
    }
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.row, isActive && styles.rowActive]}
        onPress={handlePlay}
        activeOpacity={0.7}
      >
        {typeof index === 'number' ? (
          <Text style={[styles.indexText, isActive && styles.activeText]}>
            {isActive && playback.isPlaying ? '▶' : index + 1}
          </Text>
        ) : null}

        <SmartArtwork
          uri={track.cover_url}
          title={track.title}
          subtitle={track.reciter?.name}
          size={48}
          borderRadius={6}
          style={{ marginRight: 12 }}
        />

        <View style={styles.meta}>
          <Text
            style={[styles.title, isActive && styles.activeText]}
            numberOfLines={1}
          >
            {track.title}
          </Text>
          <View style={styles.subRow}>
            {isDownloaded ? (
              <Ionicons
                name="arrow-down-circle"
                size={14}
                color={colors.brandPrimary}
                style={{ marginRight: 5 }}
              />
            ) : null}
            {hasVideo ? (
              <View style={styles.videoPill}>
                <Text style={styles.videoPillText}>VIDEO</Text>
              </View>
            ) : null}
            <Text style={styles.artist} numberOfLines={1}>
              {track.reciter?.name || 'Lawaih'} ·{' '}
              {formatDuration(track.duration_sec)}
            </Text>
          </View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            onPress={() => toggleLike(track.id)}
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={isLiked ? 'heart' : 'heart-outline'}
              size={20}
              color={isLiked ? colors.brandPrimary : colors.greyInactive}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => openDownloadSheet(track)}
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {typeof progress === 'number' ? (
              <ActivityIndicator size="small" color={colors.brandPrimary} />
            ) : (
              <Ionicons
                name={
                  isDownloaded ? 'checkmark-circle' : 'arrow-down-circle-outline'
                }
                size={21}
                color={isDownloaded ? colors.brandPrimary : colors.greyInactive}
              />
            )}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setMenuOpen(true)}
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name="ellipsis-vertical"
              size={18}
              color={colors.greyInactive}
            />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>

      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setMenuOpen(false)}
        >
          <Pressable
            style={styles.menuCard}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={styles.menuTitle} numberOfLines={1}>
              {track.title}
            </Text>
            <Text style={styles.menuSub} numberOfLines={1}>
              {track.reciter?.name || 'Lawaih'}
            </Text>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                addToQueue(track);
                setMenuOpen(false);
              }}
            >
              <Ionicons name="list-outline" size={20} color={colors.white} />
              <Text style={styles.menuItemText}>Add to Queue</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuOpen(false);
                openDownloadSheet(track);
              }}
            >
              <Ionicons
                name="arrow-down-circle-outline"
                size={20}
                color={colors.brandPrimary}
              />
              <Text style={styles.menuItemText}>Download / Quality</Text>
            </TouchableOpacity>

            {playlists.slice(0, 4).map((pl) => (
              <TouchableOpacity
                key={pl.id}
                style={styles.menuItem}
                onPress={async () => {
                  await addTrackToPlaylist(pl.id, track.id);
                  setMenuOpen(false);
                }}
              >
                <Ionicons
                  name="add-circle-outline"
                  size={20}
                  color={colors.white}
                />
                <Text style={styles.menuItemText}>
                  Add to "{pl.name}"
                </Text>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={styles.menuItem}
              onPress={async () => {
                await createPlaylist(track.album_or_collection || 'Saved Reflections', track.id);
                setMenuOpen(false);
              }}
            >
              <Ionicons
                name="albums-outline"
                size={20}
                color={colors.brandPrimary}
              />
              <Text style={styles.menuItemText}>
                Save to New Playlist
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuOpen(false);
                openReportModal(track);
              }}
            >
              <Ionicons
                name="flag-outline"
                size={20}
                color={colors.goldAccent}
              />
              <Text style={styles.menuItemText}>
                Report / Rights Takedown
              </Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  rowActive: {
    backgroundColor: 'rgba(29, 185, 84, 0.12)',
  },
  indexText: {
    width: 24,
    color: colors.greyInactive,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    marginRight: 8,
  },
  meta: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '600',
  },
  activeText: {
    color: colors.brandPrimary,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  videoPill: {
    backgroundColor: '#2b2b2b',
    borderRadius: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    marginRight: 6,
  },
  videoPillText: {
    color: colors.greyLight,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  artist: {
    color: colors.greyInactive,
    fontSize: 13,
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 8,
  },
  iconBtn: {
    padding: 6,
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    padding: 20,
  },
  menuCard: {
    backgroundColor: '#222222',
    borderRadius: 14,
    padding: 18,
    maxWidth: 400,
    width: '100%',
    alignSelf: 'center',
  },
  menuTitle: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '800',
  },
  menuSub: {
    color: colors.greyInactive,
    fontSize: 13,
    marginTop: 2,
    marginBottom: 14,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  menuItemText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '600',
  },
});
