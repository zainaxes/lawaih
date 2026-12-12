import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { formatDuration } from './TrackRow';
import { SmartArtwork } from './SmartArtwork';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface PlayerBarProps {
  onOpenFullPlayer: () => void;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({ onOpenFullPlayer }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    playback,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    toggleShuffle,
    cycleRepeatMode,
    switchPlaybackMode,
    likedTrackIds,
    toggleLike,
    openDownloadSheet,
    downloads,
  } = useLawaih();

  const track = playback.currentTrack;
  if (!track) return null;

  const isLiked = likedTrackIds.includes(track.id);
  const isDownloaded = downloads.some((d) => d.trackId === track.id);
  const hasVideo = Boolean(track.video_480p_url || track.video_720p_url);
  const progressRatio =
    playback.durationMillis > 0
      ? Math.min(1, playback.positionMillis / playback.durationMillis)
      : 0;

  if (!isDesktop) {
    return (
      <TouchableOpacity
        style={styles.mobileBar}
        onPress={onOpenFullPlayer}
        activeOpacity={0.92}
      >
        <View style={styles.mobileContent}>
          <SmartArtwork
            uri={track.cover_url}
            title={track.title}
            subtitle={track.reciter?.name}
            variant="track"
            seedId={track.id}
            scholarAvatarUri={track.reciter?.avatar_url}
            size={40}
            borderRadius={4}
            style={{ marginRight: 10 }}
          />
          <View style={styles.mobileMeta}>
            <Text style={styles.mobileTitle} numberOfLines={1}>
              {track.title}
            </Text>
            <View style={styles.mobileSubRow}>
              {playback.isOfflinePlayback ? (
                <Ionicons
                  name="cloud-offline-outline"
                  size={12}
                  color={colors.brandPrimary}
                  style={{ marginRight: 4 }}
                />
              ) : null}
              <Text style={styles.mobileArtist} numberOfLines={1}>
                {track.reciter?.name || 'Taffarus'}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={() => toggleLike(track.id)}
            style={styles.mobileBtn}
          >
            <Ionicons
              name={isLiked ? 'heart' : 'heart-outline'}
              size={22}
              color={isLiked ? colors.brandPrimary : colors.white}
            />
          </TouchableOpacity>

          <TouchableOpacity onPress={togglePlayPause} style={styles.mobileBtn}>
            <Ionicons
              name={playback.isPlaying ? 'pause' : 'play'}
              size={24}
              color={colors.white}
            />
          </TouchableOpacity>
        </View>
        <View style={styles.mobileProgressTrack}>
          <View
            style={[
              styles.mobileProgressFill,
              { width: `${Math.round(progressRatio * 100)}%` },
            ]}
          />
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.desktopBar}>
      <TouchableOpacity
        style={styles.desktopLeft}
        onPress={onOpenFullPlayer}
        activeOpacity={0.85}
      >
        <SmartArtwork
          uri={track.cover_url}
          title={track.title}
          subtitle={track.reciter?.name}
          variant="track"
          seedId={track.id}
          scholarAvatarUri={track.reciter?.avatar_url}
          size={54}
          borderRadius={6}
          style={{ marginRight: 12 }}
        />
        <View style={styles.desktopMeta}>
          <Text style={styles.desktopTitle} numberOfLines={1}>
            {track.title}
          </Text>
          <Text style={styles.desktopArtist} numberOfLines={1}>
            {track.reciter?.name || 'Taffarus'}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => toggleLike(track.id)}
          style={styles.smallIconBtn}
        >
          <Ionicons
            name={isLiked ? 'heart' : 'heart-outline'}
            size={18}
            color={isLiked ? colors.brandPrimary : colors.greyInactive}
          />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => openDownloadSheet(track)}
          style={styles.smallIconBtn}
        >
          <Ionicons
            name={isDownloaded ? 'checkmark-circle' : 'arrow-down-circle-outline'}
            size={19}
            color={isDownloaded ? colors.brandPrimary : colors.greyInactive}
          />
        </TouchableOpacity>
      </TouchableOpacity>

      <View style={styles.desktopCenter}>
        <View style={styles.controlsRow}>
          <TouchableOpacity onPress={toggleShuffle} style={styles.ctrlBtn}>
            <Ionicons
              name="shuffle"
              size={18}
              color={playback.isShuffle ? colors.brandPrimary : colors.greyInactive}
            />
          </TouchableOpacity>
          <TouchableOpacity onPress={playPrevious} style={styles.ctrlBtn}>
            <Ionicons name="play-skip-back" size={20} color={colors.white} />
          </TouchableOpacity>
          <TouchableOpacity onPress={togglePlayPause} style={styles.playCircle}>
            <Ionicons
              name={playback.isPlaying ? 'pause' : 'play'}
              size={19}
              color="#000"
            />
          </TouchableOpacity>
          <TouchableOpacity onPress={playNext} style={styles.ctrlBtn}>
            <Ionicons name="play-skip-forward" size={20} color={colors.white} />
          </TouchableOpacity>
          <TouchableOpacity onPress={cycleRepeatMode} style={styles.ctrlBtn}>
            <Ionicons
              name="repeat"
              size={18}
              color={
                playback.repeatMode !== 'off'
                  ? colors.brandPrimary
                  : colors.greyInactive
              }
            />
          </TouchableOpacity>
        </View>

        {!track.is_live_stream ? (
          <View style={styles.scrubberRow}>
            <Text style={styles.timeText}>
              {formatDuration(playback.positionMillis / 1000)}
            </Text>
            <Slider
              style={styles.slider}
              minimumValue={0}
              maximumValue={Math.max(1, playback.durationMillis)}
              value={playback.positionMillis}
              onSlidingComplete={seekTo}
              minimumTrackTintColor={colors.brandPrimary}
              maximumTrackTintColor="#4d4d4d"
              thumbTintColor={colors.white}
            />
            <Text style={styles.timeText}>
              {formatDuration(playback.durationMillis / 1000)}
            </Text>
          </View>
        ) : (
          <Text style={{ color: '#D9383A', fontSize: 11, fontWeight: '800', marginTop: 2 }}>
            ● 24/7 LIVE SUNNI STREAM
          </Text>
        )}
      </View>

      <View style={styles.desktopRight}>
        {playback.playbackRate !== 1 ? (
          <TouchableOpacity onPress={onOpenFullPlayer} style={styles.speedPill}>
            <Text style={styles.speedPillText}>{playback.playbackRate}x</Text>
          </TouchableOpacity>
        ) : null}

        {hasVideo ? (
          <TouchableOpacity
            style={[
              styles.modePill,
              playback.mode === 'video' && styles.modePillActive,
            ]}
            onPress={() => {
              switchPlaybackMode(playback.mode === 'video' ? 'audio' : 'video');
              if (playback.mode !== 'video') onOpenFullPlayer();
            }}
          >
            <Ionicons
              name={playback.mode === 'video' ? 'musical-notes' : 'videocam'}
              size={14}
              color={playback.mode === 'video' ? '#000' : colors.white}
            />
            <Text
              style={[
                styles.modePillText,
                playback.mode === 'video' && { color: '#000' },
              ]}
            >
              {playback.mode === 'video' ? 'Audio Only' : 'Switch to Video'}
            </Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity onPress={onOpenFullPlayer} style={styles.smallIconBtn}>
          <Ionicons name="expand-outline" size={18} color={colors.greyInactive} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  mobileBar: {
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    marginHorizontal: 8,
    marginBottom: 4,
    borderRadius: 8,
    overflow: 'hidden',
    elevation: 6,
  },
  mobileContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  mobileMeta: {
    flex: 1,
  },
  mobileTitle: {
    color: colors.white,
    fontSize: 13.5,
    fontWeight: '700',
  },
  mobileSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  mobileArtist: {
    color: colors.greyInactive,
    fontSize: 12,
  },
  mobileBtn: {
    padding: 8,
  },
  mobileProgressTrack: {
    height: 2,
    backgroundColor: '#404040',
  },
  mobileProgressFill: {
    height: 2,
    backgroundColor: colors.brandPrimary,
  },
  desktopBar: {
    height: 84,
    backgroundColor: LAWAIH_TOKENS.bgVoid,
    borderTopWidth: 1,
    borderTopColor: LAWAIH_TOKENS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
  },
  desktopLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '28%',
    minWidth: 200,
  },
  desktopMeta: {
    flex: 1,
    marginRight: 8,
  },
  desktopTitle: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '600',
  },
  desktopArtist: {
    color: colors.greyInactive,
    fontSize: 12,
    marginTop: 2,
  },
  smallIconBtn: {
    padding: 6,
  },
  desktopCenter: {
    flex: 1,
    maxWidth: 560,
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    marginBottom: 4,
  },
  ctrlBtn: {
    padding: 4,
  },
  playCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrubberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 8,
  },
  slider: {
    flex: 1,
    height: 20,
  },
  timeText: {
    color: colors.greyInactive,
    fontSize: 11,
    minWidth: 34,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  desktopRight: {
    width: '24%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
  },
  speedPill: {
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
  },
  speedPillText: {
    color: colors.brandPrimary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#3a3a3a',
  },
  modePillActive: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  modePillText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
});
