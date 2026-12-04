import React, { useState } from 'react';
import {
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { mediaEngine } from '../services/mediaEngine';
import { formatDuration } from '../components/TrackRow';
import { SmartArtwork } from '../components/SmartArtwork';
import { SyncedMushafSheet } from '../components/SyncedMushafSheet';
import { ShareCardModal } from '../components/ShareCardModal';
import { Book } from '../types/catalog';

interface NowPlayingModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenBook?: (book: Book) => void;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
const SLEEP_OPTIONS: Array<{ label: string; value: number | 'end_of_track' | null }> = [
  { label: 'Off', value: null },
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '45m', value: 45 },
  { label: '60m', value: 60 },
  { label: 'End of Track', value: 'end_of_track' },
];

export const NowPlayingModal: React.FC<NowPlayingModalProps> = ({
  visible,
  onClose,
  onOpenBook,
}) => {
  const {
    catalog,
    playback,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    toggleShuffle,
    cycleRepeatMode,
    switchPlaybackMode,
    setPlaybackRate,
    setSleepTimer,
    setLoopPointA,
    setLoopPointB,
    clearABLoop,
    likedTrackIds,
    toggleLike,
    openDownloadSheet,
    openReportModal,
    downloads,
  } = useLawaih();

  const [showSleepPicker, setShowSleepPicker] = useState(false);
  const [shareCard, setShareCard] = useState<{
    visible: boolean;
    quote: string;
    attr: string;
  }>({ visible: false, quote: '', attr: '' });

  const track = playback.currentTrack;
  if (!track) return null;

  const isLive = Boolean(track.is_live_stream);
  const hasVideo = Boolean(track.video_480p_url || track.video_720p_url);
  const isLiked = likedTrackIds.includes(track.id);
  const isDownloaded = downloads.some((d) => d.trackId === track.id);
  const relatedBook = track.related_book_id
    ? catalog?.books.find((b) => b.id === track.related_book_id)
    : null;

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playback.playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
  };

  const sleepRemainingMin = playback.sleepTimerEndsAt
    ? Math.max(1, Math.ceil((playback.sleepTimerEndsAt - Date.now()) / 60000))
    : null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <LinearGradient colors={['#193B2D', '#121212', '#0B0B0B']} style={styles.bg}>
        <SafeAreaView style={styles.safe}>
          <ScrollView contentContainerStyle={styles.scroll}>
            {/* Top Bar */}
            <View style={styles.topBar}>
              <TouchableOpacity onPress={onClose} style={styles.topBtn}>
                <Ionicons name="chevron-down" size={26} color={colors.white} />
              </TouchableOpacity>

              <View style={styles.topCenter}>
                <Text style={styles.topOverline}>
                  {isLive ? 'LIVE STREAM · LAWAIH' : 'PLAYING FROM LAWAIH'}
                </Text>
                <Text style={styles.topCollection} numberOfLines={1}>
                  {track.album_or_collection}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => openReportModal(track)}
                style={styles.topBtn}
              >
                <Ionicons name="flag-outline" size={20} color={colors.greyLight} />
              </TouchableOpacity>
            </View>

            {/* Audio / Video Switcher */}
            {hasVideo && !isLive ? (
              <View style={styles.modeSwitcherWrap}>
                <TouchableOpacity
                  style={[
                    styles.modeTab,
                    playback.mode === 'audio' && styles.modeTabActive,
                  ]}
                  onPress={() => switchPlaybackMode('audio')}
                >
                  <Ionicons
                    name="musical-notes"
                    size={15}
                    color={playback.mode === 'audio' ? '#000' : colors.white}
                  />
                  <Text
                    style={[
                      styles.modeTabText,
                      playback.mode === 'audio' && styles.modeTabTextActive,
                    ]}
                  >
                    Audio Only
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.modeTab,
                    playback.mode === 'video' && styles.modeTabActive,
                  ]}
                  onPress={() => switchPlaybackMode('video')}
                >
                  <Ionicons
                    name="videocam"
                    size={15}
                    color={playback.mode === 'video' ? '#000' : colors.white}
                  />
                  <Text
                    style={[
                      styles.modeTabText,
                      playback.mode === 'video' && styles.modeTabTextActive,
                    ]}
                  >
                    Video Mode
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Artwork or Video Surface */}
            <View style={styles.mediaBox}>
              {playback.mode === 'video' && hasVideo ? (
                Platform.OS === 'web' ? (
                  <video
                    ref={(el) => mediaEngine.registerVideoRef(el)}
                    style={{
                      width: '100%',
                      height: '100%',
                      borderRadius: 12,
                      backgroundColor: '#000',
                      objectFit: 'contain',
                    }}
                    playsInline
                  />
                ) : (
                  <Video
                    ref={(ref) => mediaEngine.registerVideoRef(ref)}
                    style={styles.videoPlayer}
                    resizeMode={ResizeMode.CONTAIN}
                    useNativeControls={false}
                    onPlaybackStatusUpdate={(st) =>
                      mediaEngine.handleNativeStatus(st)
                    }
                  />
                )
              ) : (
                <SmartArtwork
                  uri={track.cover_url}
                  title={track.title}
                  subtitle={track.reciter?.name}
                  size={340}
                  borderRadius={12}
                  style={{ width: '100%', height: '100%' }}
                />
              )}
            </View>

            {/* Title, Reciter, Download & Like */}
            <View style={styles.trackRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.trackTitle} numberOfLines={2}>
                  {track.title}
                </Text>
                <View style={styles.reciterSubRow}>
                  {isLive ? (
                    <View style={styles.livePill}>
                      <Text style={styles.livePillText}>24/7 LIVE</Text>
                    </View>
                  ) : playback.isOfflinePlayback ? (
                    <View style={styles.offlineBadge}>
                      <Text style={styles.offlineBadgeText}>OFFLINE</Text>
                    </View>
                  ) : null}
                  <Text style={styles.trackReciter} numberOfLines={1}>
                    {track.reciter?.name || 'Lawaih'}
                  </Text>
                </View>
              </View>

              {!isLive ? (
                <TouchableOpacity
                  onPress={() => openDownloadSheet(track)}
                  style={{ padding: 8 }}
                >
                  <Ionicons
                    name={
                      isDownloaded
                        ? 'checkmark-circle'
                        : 'arrow-down-circle-outline'
                    }
                    size={25}
                    color={isDownloaded ? colors.brandPrimary : colors.white}
                  />
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                onPress={() => toggleLike(track.id)}
                style={{ padding: 8 }}
              >
                <Ionicons
                  name={isLiked ? 'heart' : 'heart-outline'}
                  size={25}
                  color={isLiked ? colors.brandPrimary : colors.white}
                />
              </TouchableOpacity>
            </View>

            {/* Scrubber (hidden for live streams) */}
            {!isLive ? (
              <View style={styles.scrubberWrap}>
                <Slider
                  style={{ width: '100%', height: 28 }}
                  minimumValue={0}
                  maximumValue={Math.max(1, playback.durationMillis)}
                  value={playback.positionMillis}
                  onSlidingComplete={seekTo}
                  minimumTrackTintColor={colors.brandPrimary}
                  maximumTrackTintColor="rgba(255,255,255,0.22)"
                  thumbTintColor={colors.white}
                />
                <View style={styles.timeRow}>
                  <Text style={styles.timeText}>
                    {formatDuration(playback.positionMillis / 1000)}
                  </Text>
                  <Text style={styles.timeText}>
                    {formatDuration(playback.durationMillis / 1000)}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.liveBar}>
                <View style={styles.liveBarDot} />
                <Text style={styles.liveBarText}>
                  Streaming live · Infinite broadcast
                </Text>
              </View>
            )}

            {/* Transport Controls */}
            <View style={styles.controls}>
              <TouchableOpacity onPress={toggleShuffle} disabled={isLive}>
                <Ionicons
                  name="shuffle"
                  size={24}
                  color={
                    playback.isShuffle && !isLive
                      ? colors.brandPrimary
                      : colors.greyInactive
                  }
                />
              </TouchableOpacity>

              <TouchableOpacity onPress={playPrevious} disabled={isLive}>
                <Ionicons name="play-skip-back" size={32} color={colors.white} />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={togglePlayPause}
                style={styles.playButton}
              >
                <Ionicons
                  name={playback.isPlaying ? 'pause' : 'play'}
                  size={30}
                  color="#000"
                />
              </TouchableOpacity>

              <TouchableOpacity onPress={playNext} disabled={isLive}>
                <Ionicons
                  name="play-skip-forward"
                  size={32}
                  color={colors.white}
                />
              </TouchableOpacity>

              <TouchableOpacity onPress={cycleRepeatMode} disabled={isLive}>
                <Ionicons
                  name="repeat"
                  size={24}
                  color={
                    playback.repeatMode !== 'off' && !isLive
                      ? colors.brandPrimary
                      : colors.greyInactive
                  }
                />
              </TouchableOpacity>
            </View>

            {/* Islamic Listening Controls */}
            {!isLive ? (
              <View style={styles.islamicBar}>
                <TouchableOpacity style={styles.toolPill} onPress={cycleSpeed}>
                  <Ionicons
                    name="speedometer-outline"
                    size={15}
                    color={colors.white}
                  />
                  <Text style={styles.toolText}>{playback.playbackRate}x</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toolPill,
                    (sleepRemainingMin !== null || playback.sleepTimerEndOfTrack) &&
                      styles.toolPillActive,
                  ]}
                  onPress={() => setShowSleepPicker((v) => !v)}
                >
                  <Ionicons
                    name="moon-outline"
                    size={15}
                    color={
                      sleepRemainingMin !== null || playback.sleepTimerEndOfTrack
                        ? '#000'
                        : colors.white
                    }
                  />
                  <Text
                    style={[
                      styles.toolText,
                      (sleepRemainingMin !== null || playback.sleepTimerEndOfTrack) && {
                        color: '#000',
                      },
                    ]}
                  >
                    {playback.sleepTimerEndOfTrack
                      ? 'End of Track'
                      : sleepRemainingMin
                      ? `${sleepRemainingMin}m`
                      : 'Sleep'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toolPill,
                    playback.abLoop.aMillis !== null && styles.toolPillActive,
                  ]}
                  onPress={setLoopPointA}
                >
                  <Text
                    style={[
                      styles.toolText,
                      playback.abLoop.aMillis !== null && { color: '#000' },
                    ]}
                  >
                    {playback.abLoop.aMillis !== null
                      ? `A ${formatDuration(playback.abLoop.aMillis / 1000)}`
                      : 'Set A'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toolPill,
                    playback.abLoop.bMillis !== null && styles.toolPillActive,
                  ]}
                  onPress={setLoopPointB}
                >
                  <Text
                    style={[
                      styles.toolText,
                      playback.abLoop.bMillis !== null && { color: '#000' },
                    ]}
                  >
                    {playback.abLoop.bMillis !== null
                      ? `B ${formatDuration(playback.abLoop.bMillis / 1000)}`
                      : 'Set B'}
                  </Text>
                </TouchableOpacity>

                {playback.abLoop.aMillis !== null ||
                playback.abLoop.bMillis !== null ? (
                  <TouchableOpacity style={styles.toolPill} onPress={clearABLoop}>
                    <Ionicons name="close" size={14} color={colors.white} />
                  </TouchableOpacity>
                ) : null}

                {relatedBook && onOpenBook ? (
                  <TouchableOpacity
                    style={[styles.toolPill, { backgroundColor: colors.goldAccent }]}
                    onPress={() => {
                      onClose();
                      onOpenBook(relatedBook);
                    }}
                  >
                    <Ionicons name="book-outline" size={14} color="#000" />
                    <Text style={[styles.toolText, { color: '#000' }]}>
                      Read PDF
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {showSleepPicker ? (
              <View style={styles.sleepRow}>
                {SLEEP_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.label}
                    style={styles.sleepOption}
                    onPress={() => {
                      setSleepTimer(opt.value);
                      setShowSleepPicker(false);
                    }}
                  >
                    <Text style={styles.sleepOptionText}>{opt.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            {/* Synced Quran Mushaf + Kanz-ul-Iman */}
            {track.category?.slug === 'quran-tilawat' && !isLive ? (
              <SyncedMushafSheet
                track={track}
                positionMillis={playback.positionMillis}
                durationMillis={playback.durationMillis}
                onSeekTo={seekTo}
                onShareAyah={(quote, attr) =>
                  setShareCard({ visible: true, quote, attr })
                }
              />
            ) : null}

            {/* Kalam / Lyrics / Translation Card with Share Button */}
            {track.lyrics_or_translation ? (
              <View style={styles.lyricsCard}>
                <View style={styles.lyricsHeadRow}>
                  <Text style={styles.lyricsHeading}>
                    Kalam · Lyrics & Translation
                  </Text>
                  <TouchableOpacity
                    onPress={() =>
                      setShareCard({
                        visible: true,
                        quote: track.lyrics_or_translation!,
                        attr: `${track.title} — ${track.reciter?.name || 'Lawaih'}`,
                      })
                    }
                  >
                    <Ionicons
                      name="share-social-outline"
                      size={18}
                      color={colors.goldAccent}
                    />
                  </TouchableOpacity>
                </View>
                <Text style={styles.lyricsBody}>
                  {track.lyrics_or_translation}
                </Text>
              </View>
            ) : null}
          </ScrollView>
        </SafeAreaView>
      </LinearGradient>

      <ShareCardModal
        visible={shareCard.visible}
        quoteText={shareCard.quote}
        attribution={shareCard.attr}
        onClose={() => setShareCard({ visible: false, quote: '', attr: '' })}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  bg: {
    flex: 1,
  },
  safe: {
    flex: 1,
  },
  scroll: {
    paddingHorizontal: 22,
    paddingBottom: 44,
    maxWidth: 620,
    width: '100%',
    alignSelf: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  topBtn: {
    padding: 6,
  },
  topCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  topOverline: {
    color: colors.greyLight,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  topCollection: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  modeSwitcherWrap: {
    flexDirection: 'row',
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 22,
    padding: 3,
    marginBottom: 16,
  },
  modeTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
  },
  modeTabActive: {
    backgroundColor: colors.brandPrimary,
  },
  modeTabText: {
    color: colors.white,
    fontSize: 12.5,
    fontWeight: '700',
  },
  modeTabTextActive: {
    color: '#000',
  },
  mediaBox: {
    width: '100%',
    aspectRatio: 1,
    maxHeight: 340,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#1a1a1a',
    alignSelf: 'center',
    marginVertical: 12,
  },
  videoPlayer: {
    width: '100%',
    height: '100%',
    backgroundColor: '#000',
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  trackTitle: {
    color: colors.white,
    fontSize: 21,
    fontWeight: '800',
  },
  reciterSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  offlineBadge: {
    backgroundColor: colors.brandPrimary,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  offlineBadgeText: {
    color: '#000',
    fontSize: 10,
    fontWeight: '800',
  },
  livePill: {
    backgroundColor: '#D9383A',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  livePillText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  trackReciter: {
    color: colors.greyLight,
    fontSize: 15,
    fontWeight: '500',
  },
  scrubberWrap: {
    marginTop: 14,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  timeText: {
    color: colors.greyInactive,
    fontSize: 12,
  },
  liveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 18,
    paddingVertical: 8,
    backgroundColor: 'rgba(217, 56, 58, 0.14)',
    borderRadius: 10,
  },
  liveBarDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#D9383A',
  },
  liveBarText: {
    color: colors.white,
    fontSize: 12.5,
    fontWeight: '700',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    paddingHorizontal: 10,
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  islamicBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 22,
  },
  toolPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  toolPillActive: {
    backgroundColor: colors.brandPrimary,
  },
  toolText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  sleepRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
    backgroundColor: '#1E1E1E',
    padding: 10,
    borderRadius: 12,
  },
  sleepOption: {
    backgroundColor: '#2A2A2A',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  sleepOptionText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
  lyricsCard: {
    backgroundColor: '#1E3A2F',
    borderRadius: 12,
    padding: 16,
    marginTop: 24,
  },
  lyricsHeadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  lyricsHeading: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
  },
  lyricsBody: {
    color: colors.greyLight,
    fontSize: 14,
    lineHeight: 22,
  },
});
