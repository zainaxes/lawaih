import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE, isRtlText } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { detectSurahNumber, loadSyncedSurahAyahs } from '../../services/quranSyncService';
import { fetchSyncedLyrics, getCachedLyricsSync, SyncedLyricLine } from '../../services/lyricsService';
import { AyahSegment } from '../../types/catalog';
import { SmartArtwork } from '../SmartArtwork';
import { getCanonicalScholarAvatar } from '../../utils/catalogHygiene';

interface RightNowPlayingPanelProps {
  mode: 'now-playing' | 'queue';
  isOverlay?: boolean;
  onChangeMode: (mode: 'now-playing' | 'queue') => void;
  onClose: () => void;
  onNavigate: (path: string) => void;
  onOpenMushaf: () => void;
}

export const RightNowPlayingPanel: React.FC<RightNowPlayingPanelProps> = ({
  mode,
  isOverlay = false,
  onChangeMode,
  onClose,
  onNavigate,
  onOpenMushaf,
}) => {
  const {
    playback,
    likedTrackIds,
    toggleLike,
    followedScholarIds,
    toggleFollowScholar,
    removeFromQueue,
    clearUpcomingQueue,
    playFromQueueIndex,
    showToast,
  } = useLawaih();

  const [ayahs, setAyahs] = useState<AyahSegment[]>([]);
  const [syncedLines, setSyncedLines] = useState<SyncedLyricLine[]>([]);
  const [mushafLang, setMushafLang] = useState<'ur' | 'en'>('ur');
  const track = playback.currentTrack;
  const surahNum = track ? detectSurahNumber(track) : null;
  const effectiveDurationMs =
    playback.durationMillis > 0
      ? playback.durationMillis
      : track && track.duration_sec > 0
      ? track.duration_sec * 1000
      : 0;

  useEffect(() => {
    let active = true;
    if (!track || !surahNum) {
      setAyahs([]);
      setSyncedLines([]);
      return;
    }
    const cached = getCachedLyricsSync(track.id);
    if (cached && cached.lines.length > 0) {
      setSyncedLines(cached.lines);
    } else {
      setSyncedLines([]);
    }
    fetchSyncedLyrics(track, effectiveDurationMs)
      .then((payload) => {
        if (active && payload?.lines?.length > 0) {
          setSyncedLines(payload.lines);
        }
      })
      .catch(() => {});

    loadSyncedSurahAyahs(surahNum, effectiveDurationMs)
      .then((list) => {
        if (active) setAyahs(list);
      })
      .catch(() => {
        if (active) setAyahs([]);
      });
    return () => {
      active = false;
    };
  }, [track?.id, surahNum, effectiveDurationMs]);

  if (Platform.OS !== 'web') return null;

  const isLiked = track ? likedTrackIds.includes(track.id) : false;
  const isFollowing = track?.reciter?.id
    ? followedScholarIds.includes(track.reciter.id)
    : false;

  const upcomingQueue = playback.queue
    .map((item, idx) => ({ item, idx }))
    .filter(({ idx }) => idx > playback.queueIndex);

  const activeSyncedLine = (() => {
    if (syncedLines.length === 0) return null;
    const pos = playback.positionMillis || 0;
    let candidate = syncedLines[0];
    for (let i = 0; i < syncedLines.length; i += 1) {
      const line = syncedLines[i];
      const s = line.startMs ?? Math.round(line.start * 1000);
      const e = line.endMs ?? Math.round(line.end * 1000);
      if (pos >= s && pos <= e) return line;
      if (pos >= s) candidate = line;
    }
    return candidate;
  })();

  const activeAyah = (() => {
    if (ayahs.length === 0) return undefined;
    const pos = playback.positionMillis || 0;
    const exact = ayahs.find((a) => pos >= a.startMillis && pos <= a.endMillis);
    if (exact) return exact;
    let last = ayahs[0];
    for (let i = 0; i < ayahs.length; i += 1) {
      if (pos >= ayahs[i].startMillis) last = ayahs[i];
    }
    return last;
  })();

  const handleCopyLink = async () => {
    if (!track || typeof window === 'undefined' || !navigator.clipboard) return;
    const secs = Math.floor((playback.positionMillis || 0) / 1000);
    const url = `${window.location.origin}/track/${encodeURIComponent(track.id)}${
      secs > 0 && !track.is_live_stream ? `?t=${secs}` : ''
    }`;
    await navigator.clipboard.writeText(url).catch(() => {});
    showToast('Track link copied');
  };

  return (
    <aside
      aria-label="Now Playing View"
      style={{
        width: 320,
        maxWidth: 'calc(100vw - 24px)',
        height: isOverlay ? '100%' : undefined,
        backgroundColor: ENCORE.bgBase,
        borderRadius: ENCORE.radiusPanel,
        border: isOverlay ? `1px solid ${ENCORE.borderSubtle}` : undefined,
        boxShadow: isOverlay ? '-12px 0 32px rgba(0, 0, 0, 0.55)' : undefined,
        padding: 16,
        overflowY: 'auto',
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
          <button
            type="button"
            onClick={() => onChangeMode('now-playing')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              color:
                mode === 'now-playing' ? ENCORE.textPrimary : ENCORE.textSecondary,
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {track?.album_or_collection && mode === 'now-playing'
              ? track.category?.name || 'Now Playing'
              : 'Now Playing'}
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('queue')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              color: mode === 'queue' ? ENCORE.textPrimary : ENCORE.textSecondary,
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Queue ({upcomingQueue.length})
          </button>
        </div>

        <button
          type="button"
          aria-label="Close Now Playing panel"
          onClick={onClose}
          className="encore-sidebar-row"
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            border: 'none',
            background: 'transparent',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: ENCORE.textSecondary,
          }}
        >
          <Ionicons name="close" size={18} color={ENCORE.textSecondary} />
        </button>
      </div>

      {!track ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            color: ENCORE.textSecondary,
            fontSize: 13,
            textAlign: 'center',
            padding: 24,
          }}
        >
          Select any Quran recitation, bayan, naat, or live radio stream to see details here.
        </div>
      ) : mode === 'queue' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 8 }}>
          <div>
            <div
              style={{
                color: ENCORE.textSecondary,
                fontSize: 12,
                fontWeight: 700,
                marginBottom: 8,
              }}
            >
              Now playing
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: 8,
                borderRadius: 6,
                backgroundColor: ENCORE.bgElevated,
              }}
            >
              <SmartArtwork
                uri={track.cover_url}
                title={track.title}
                subtitle={track.reciter?.name}
                variant="track"
                seedId={track.id}
                scholarAvatarUri={track.reciter?.avatar_url}
                size={44}
                borderRadius={4}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  dir="auto"
                  style={{
                    color: ENCORE.accentGreen,
                    fontSize: 14,
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    unicodeBidi: 'plaintext',
                  }}
                >
                  {track.title}
                </div>
                <div
                  style={{
                    color: ENCORE.textSecondary,
                    fontSize: 12,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {track.reciter?.name || 'Lawaih'}
                </div>
              </div>
            </div>
          </div>

          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <span
                style={{
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                Next in queue
              </span>
              {upcomingQueue.length > 0 ? (
                <button
                  type="button"
                  onClick={clearUpcomingQueue}
                  className="encore-link-hover"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    color: ENCORE.textSecondary,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Clear queue
                </button>
              ) : null}
            </div>
            {upcomingQueue.length === 0 ? (
              <div style={{ color: ENCORE.textSubdued, fontSize: 13 }}>
                Queue is empty. Add tracks from any list via the menu.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {upcomingQueue.slice(0, 25).map(({ item, idx }) => (
                  <div
                    key={`${item.id}-${idx}`}
                    className="encore-sidebar-row"
                    onClick={() => playFromQueueIndex(idx)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: 6,
                      borderRadius: 6,
                      cursor: 'pointer',
                    }}
                  >
                    <SmartArtwork
                      uri={item.cover_url}
                      title={item.title}
                      subtitle={item.reciter?.name}
                      variant="track"
                      seedId={item.id}
                      scholarAvatarUri={item.reciter?.avatar_url}
                      size={40}
                      borderRadius={4}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        dir="auto"
                        style={{
                          color: ENCORE.textPrimary,
                          fontSize: 13.5,
                          fontWeight: 500,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          unicodeBidi: 'plaintext',
                        }}
                      >
                        {item.title}
                      </div>
                      <div
                        style={{
                          color: ENCORE.textSecondary,
                          fontSize: 12,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.reciter?.name || 'Lawaih'}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${item.title} from queue`}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFromQueue(idx);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 4,
                        cursor: 'pointer',
                        color: ENCORE.textSecondary,
                      }}
                    >
                      <Ionicons name="close" size={15} color={ENCORE.textSecondary} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* High-Res 1:1 Cover Art */}
          <div style={{ margin: '12px 0' }}>
            <SmartArtwork
              uri={track.cover_url}
              title={track.title}
              subtitle={track.reciter?.name}
              variant="track"
              seedId={track.id}
              scholarAvatarUri={track.reciter?.avatar_url}
              size={288}
              borderRadius={8}
            />
          </div>

          {/* Track Title + Scholar + Heart + Copy Link */}
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                dir="auto"
                onClick={() => onNavigate(`/track/${encodeURIComponent(track.id)}`)}
                className="encore-link-hover"
                style={{
                  color: ENCORE.textPrimary,
                  fontSize: 20,
                  fontWeight: 700,
                  lineHeight: isRtlText(track.title) ? 1.55 : 1.3,
                  cursor: 'pointer',
                  unicodeBidi: 'plaintext',
                }}
              >
                {track.title}
              </div>
              <div
                onClick={() =>
                  track.reciter?.slug &&
                  onNavigate(`/scholar/${encodeURIComponent(track.reciter.slug)}`)
                }
                className={track.reciter?.slug ? 'encore-link-hover' : undefined}
                style={{
                  color: ENCORE.textSecondary,
                  fontSize: 14,
                  marginTop: 4,
                  cursor: track.reciter?.slug ? 'pointer' : 'default',
                }}
              >
                {track.reciter?.name || track.album_or_collection || 'Lawaih'}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                aria-label="Copy track link"
                onClick={handleCopyLink}
                className="encore-icon-hover"
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 6,
                  cursor: 'pointer',
                  color: ENCORE.textSecondary,
                }}
              >
                <Ionicons name="link-outline" size={18} color="currentColor" />
              </button>
              <button
                type="button"
                aria-label={isLiked ? 'Remove from Liked' : 'Save to Liked'}
                onClick={() => toggleLike(track.id)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 6,
                  cursor: 'pointer',
                }}
              >
                <Ionicons
                  name={isLiked ? 'heart' : 'heart-outline'}
                  size={20}
                  color={isLiked ? ENCORE.accentGreen : ENCORE.textSecondary}
                />
              </button>
            </div>
          </div>

          {/* Synced Mushaf Card (for Quran tracks) */}
          {surahNum ? (
            <div
              style={{
                backgroundColor: ENCORE.bgElevated,
                borderRadius: 8,
                padding: 16,
                marginTop: 16,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 10,
                }}
              >
                <span style={{ color: ENCORE.textPrimary, fontSize: 14, fontWeight: 700 }}>
                  Synced Mushaf
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setMushafLang((m) => (m === 'ur' ? 'en' : 'ur'))}
                    style={{
                      backgroundColor: 'rgba(52, 136, 136, 0.16)',
                      border: '1px solid rgba(52, 136, 136, 0.35)',
                      color: ENCORE.accentGreen,
                      fontSize: 11,
                      fontWeight: 700,
                      borderRadius: 9999,
                      padding: '2px 8px',
                      cursor: 'pointer',
                    }}
                  >
                    {mushafLang === 'ur' ? 'اردو' : 'EN'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenMushaf}
                    className="encore-link-hover"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: ENCORE.textSecondary,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Expand
                  </button>
                </div>
              </div>
              {activeSyncedLine ? (
                <>
                  {activeSyncedLine.ayahNumber ? (
                    <div
                      style={{
                        color: ENCORE.accentGreen,
                        fontSize: 11,
                        fontWeight: 700,
                        marginBottom: 4,
                      }}
                    >
                      Ayah {activeSyncedLine.ayahNumber}
                    </div>
                  ) : null}
                  <div
                    dir="rtl"
                    style={{
                      fontFamily: "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif",
                      fontSize: 22,
                      lineHeight: 2.05,
                      color: ENCORE.textPrimary,
                      textAlign: 'right',
                    }}
                  >
                    {activeSyncedLine.words && activeSyncedLine.words.length > 0
                      ? activeSyncedLine.words.map((w, wi) => {
                          const ws = w.startMs ?? Math.round(w.start * 1000);
                          const we = w.endMs ?? Math.round(w.end * 1000);
                          const isWordActive =
                            playback.positionMillis >= ws && playback.positionMillis <= we;
                          return (
                            <span
                              key={`${wi}-${w.word}`}
                              style={{
                                color: isWordActive ? ENCORE.accentGreen : ENCORE.textPrimary,
                                transition: 'color 120ms ease',
                              }}
                            >
                              {w.word}{' '}
                            </span>
                          );
                        })
                      : activeSyncedLine.text}
                  </div>
                  {(mushafLang === 'ur'
                    ? activeSyncedLine.translation || activeSyncedLine.translationEn
                    : activeSyncedLine.translationEn || activeSyncedLine.translation) ? (
                    <div
                      dir={mushafLang === 'ur' ? 'rtl' : 'ltr'}
                      style={{
                        color: ENCORE.textSecondary,
                        fontSize: mushafLang === 'ur' ? 14 : 12.5,
                        lineHeight: mushafLang === 'ur' ? 1.9 : 1.5,
                        marginTop: 8,
                        textAlign: mushafLang === 'ur' ? 'right' : 'left',
                        fontFamily:
                          mushafLang === 'ur'
                            ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                            : 'inherit',
                      }}
                    >
                      {mushafLang === 'ur'
                        ? activeSyncedLine.translation || activeSyncedLine.translationEn
                        : activeSyncedLine.translationEn || activeSyncedLine.translation}
                    </div>
                  ) : null}
                </>
              ) : activeAyah ? (
                <>
                  <div
                    style={{
                      color: ENCORE.accentGreen,
                      fontSize: 11,
                      fontWeight: 700,
                      marginBottom: 4,
                    }}
                  >
                    Ayah {activeAyah.numberInSurah}
                  </div>
                  <div
                    dir="rtl"
                    style={{
                      fontFamily: "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif",
                      fontSize: 22,
                      lineHeight: 2.05,
                      color: ENCORE.textPrimary,
                      textAlign: 'right',
                    }}
                  >
                    {activeAyah.arabic}
                  </div>
                  <div
                    dir={mushafLang === 'ur' ? 'rtl' : 'ltr'}
                    style={{
                      color: ENCORE.textSecondary,
                      fontSize: mushafLang === 'ur' ? 14 : 12.5,
                      lineHeight: mushafLang === 'ur' ? 1.9 : 1.5,
                      marginTop: 8,
                      textAlign: mushafLang === 'ur' ? 'right' : 'left',
                      fontFamily:
                        mushafLang === 'ur'
                          ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                          : 'inherit',
                    }}
                  >
                    {mushafLang === 'ur'
                      ? activeAyah.urduKanz || activeAyah.englishKanz
                      : activeAyah.englishKanz || activeAyah.urduKanz}
                  </div>
                </>
              ) : (
                <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>
                  Tap Expand to view full Uthmani script and Kanz-ul-Iman translation.
                </div>
              )}
            </div>
          ) : null}

          {/* About the Scholar Card */}
          {track.reciter ? (
            <div
              style={{
                backgroundColor: ENCORE.bgElevated,
                borderRadius: 8,
                padding: 16,
                marginTop: 16,
              }}
            >
              <div
                style={{
                  color: ENCORE.textPrimary,
                  fontSize: 14,
                  fontWeight: 700,
                  marginBottom: 12,
                }}
              >
                About the Scholar
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div
                  onClick={() =>
                    onNavigate(`/scholar/${encodeURIComponent(track.reciter!.slug)}`)
                  }
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    minWidth: 0,
                    cursor: 'pointer',
                  }}
                >
                  <SmartArtwork
                    uri={getCanonicalScholarAvatar(track.reciter)}
                    title={track.reciter.name}
                    seedId={track.reciter.id}
                    variant="scholar"
                    size={48}
                    borderRadius={24}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        color: ENCORE.textPrimary,
                        fontSize: 15,
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {track.reciter.name}
                    </div>
                    <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>
                      {track.reciter.monthly_listeners_display || 'Verified Ahl-us-Sunnah'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => toggleFollowScholar(track.reciter!.id)}
                  style={{
                    height: 30,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: `1px solid ${isFollowing ? ENCORE.textPrimary : 'rgba(255,255,255,0.35)'}`,
                    backgroundColor: 'transparent',
                    color: ENCORE.textPrimary,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {isFollowing ? 'Following' : 'Follow'}
                </button>
              </div>
              {track.reciter.bio ? (
                <p
                  style={{
                    margin: '12px 0 0',
                    color: ENCORE.textSecondary,
                    fontSize: 13,
                    lineHeight: 1.5,
                  }}
                >
                  {track.reciter.bio}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Next in Queue Card */}
          <div
            style={{
              backgroundColor: ENCORE.bgElevated,
              borderRadius: 8,
              padding: 12,
              marginTop: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <span style={{ color: ENCORE.textPrimary, fontSize: 14, fontWeight: 700 }}>
                Next in queue
              </span>
              <button
                type="button"
                onClick={() => onChangeMode('queue')}
                className="encore-link-hover"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Open queue
              </button>
            </div>
            {upcomingQueue[0] ? (
              <div
                onClick={() => playFromQueueIndex(upcomingQueue[0].idx)}
                className="encore-sidebar-row"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: 6,
                  borderRadius: 6,
                  cursor: 'pointer',
                }}
              >
                <SmartArtwork
                  uri={upcomingQueue[0].item.cover_url}
                  title={upcomingQueue[0].item.title}
                  subtitle={upcomingQueue[0].item.reciter?.name}
                  variant="track"
                  seedId={upcomingQueue[0].item.id}
                  scholarAvatarUri={upcomingQueue[0].item.reciter?.avatar_url}
                  size={44}
                  borderRadius={4}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    dir="auto"
                    style={{
                      color: ENCORE.textPrimary,
                      fontSize: 14,
                      fontWeight: 500,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      unicodeBidi: 'plaintext',
                    }}
                  >
                    {upcomingQueue[0].item.title}
                  </div>
                  <div
                    style={{
                      color: ENCORE.textSecondary,
                      fontSize: 12,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {upcomingQueue[0].item.reciter?.name || 'Lawaih'}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ color: ENCORE.textSecondary, fontSize: 12.5 }}>
                Nothing queued next.
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};
