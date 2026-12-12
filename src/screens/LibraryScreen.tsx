import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, Z_INDEX } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { Track } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { CoverMosaic } from '../components/encore/CoverMosaic';
import { EncoreCard } from '../components/encore/EncoreCard';
import { EncoreTrackRow } from '../components/encore/EncoreTrackRow';
import { MigrationImporter } from '../components/MigrationImporter';
import { RestoreBackupModal } from '../components/RestoreBackupModal';
import { cleanTrackTitle } from '../services/artworkResolver';
import { getCanonicalScholarAvatar, normalizeBookTitle } from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';

export type CompanionRoute = 'salah' | 'tasbih' | 'hijri';

interface LibraryScreenProps {
  initialTab?: 'all' | 'offline';
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

type LibraryFilter = 'all' | 'liked' | 'playlists' | 'scholars' | 'offline';

function formatBytesMB(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  initialTab = 'all',
  onNavigate,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    catalog,
    likedTracks,
    playlists,
    createPlaylist,
    followedScholarIds,
    downloads,
    deleteDownload,
    offlineBooks,
    deleteBookDownload,
    playTrack,
    exportBackupJson,
    showToast,
  } = useLawaih();

  const [filter, setFilter] = useState<LibraryFilter>(
    initialTab === 'offline' ? 'offline' : 'all'
  );
  const [migrationOpen, setMigrationOpen] = useState<boolean>(false);
  const [restoreModalOpen, setRestoreModalOpen] = useState<boolean>(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [storageEstimate, setStorageEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const deleteTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    setFilter(initialTab === 'offline' ? 'offline' : 'all');
  }, [initialTab]);

  const tracksById = useMemo(() => {
    const map = new Map<string, Track>();
    (catalog?.tracks || []).forEach((t) => map.set(t.id, t));
    downloads.forEach((d) => map.set(d.trackId, d.track));
    return map;
  }, [catalog, downloads]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.storage?.estimate) {
      return;
    }
    let active = true;
    navigator.storage
      .estimate()
      .then((est) => {
        if (!active) return;
        const usage = typeof est.usage === 'number' ? est.usage : 0;
        const quota = typeof est.quota === 'number' ? est.quota : 0;
        setStorageEstimate({ usage, quota });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [downloads.length, offlineBooks.length]);

  useEffect(() => {
    return () => {
      deleteTimersRef.current.forEach((timer, trackId) => {
        clearTimeout(timer);
        deleteDownload(trackId).catch(() => {});
      });
      deleteTimersRef.current.clear();
    };
  }, [deleteDownload]);

  const visibleDownloads = useMemo(() => {
    const hidden = new Set(pendingDeleteIds);
    return downloads
      .filter((d) => !hidden.has(d.trackId))
      .map((d) => ({
        ...d,
        track: {
          ...d.track,
          title: cleanTrackTitle(d.track.title, 'Untitled Recitation'),
        },
      }));
  }, [downloads, pendingDeleteIds]);

  const handleRequestRemoveDownload = (trackId: string, title: string) => {
    const existingTimer = deleteTimersRef.current.get(trackId);
    if (existingTimer) clearTimeout(existingTimer);

    setPendingDeleteIds((prev) => (prev.includes(trackId) ? prev : [...prev, trackId]));

    const timer = setTimeout(() => {
      deleteTimersRef.current.delete(trackId);
      setPendingDeleteIds((prev) => prev.filter((id) => id !== trackId));
      deleteDownload(trackId).catch(() => {});
    }, 5000);

    deleteTimersRef.current.set(trackId, timer);

    showToast(`Removed "${cleanTrackTitle(title)}" from offline`, {
      actionLabel: 'Undo',
      durationMs: 5000,
      onAction: () => {
        const pending = deleteTimersRef.current.get(trackId);
        if (pending) {
          clearTimeout(pending);
          deleteTimersRef.current.delete(trackId);
        }
        setPendingDeleteIds((prev) => prev.filter((id) => id !== trackId));
        showToast('Offline track restored');
      },
    });
  };

  const followedScholars = useMemo(() => {
    const set = new Set(followedScholarIds);
    return (catalog?.reciters || []).filter((r) => set.has(r.id));
  }, [catalog, followedScholarIds]);

  const totalOfflineBytes = useMemo(() => {
    const audioBytes = visibleDownloads.reduce((s, d) => s + (d.fileSizeBytes || 0), 0);
    const bookBytes = offlineBooks.reduce((s, b) => s + (b.fileSizeBytes || 0), 0);
    return audioBytes + bookBytes;
  }, [visibleDownloads, offlineBooks]);

  const handleCreatePlaylist = async () => {
    const pl = await createPlaylist(`My Playlist #${playlists.length + 1}`);
    onNavigate(`/playlist/${encodeURIComponent(pl.id)}`);
  };

  const handleExportBackup = async () => {
    try {
      const json = await exportBackupJson();
      if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `lawaih-library-backup-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('Library backup downloaded');
      }
    } catch {
      showToast('Could not export library backup');
    }
  };

  if (Platform.OS === 'web') {
    return (
      <div
        style={{
          minHeight: '100%',
          backgroundColor: ENCORE.bgBase,
          padding: isDesktop ? '24px 24px 48px' : '16px 16px 144px',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
        }}
      >
        {/* Header — single-line title + 2 primary actions + overflow menu */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h1
              style={{
                margin: 0,
                color: ENCORE.textPrimary,
                fontSize: isDesktop ? 32 : 24,
                fontWeight: 800,
                letterSpacing: -0.6,
                whiteSpace: 'nowrap',
              }}
            >
              {filter === 'offline' ? 'Offline Downloads' : 'Your Library'}
            </h1>
            <div style={{ color: ENCORE.textSecondary, fontSize: 13, marginTop: 4 }}>
              {likedTracks.length} liked · {playlists.length}{' '}
              {playlists.length === 1 ? 'playlist' : 'playlists'} ·{' '}
              {visibleDownloads.length + offlineBooks.length} offline ({formatBytesMB(totalOfflineBytes)})
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexShrink: 0,
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={() => setMigrationOpen(true)}
              title="Import playlists or favorite reciters from Spotify or YouTube"
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 9999,
                border: `1px solid ${ENCORE.borderSubtle}`,
                backgroundColor: ENCORE.bgElevated,
                color: ENCORE.textPrimary,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                whiteSpace: 'nowrap',
              }}
            >
              <Ionicons name="swap-horizontal" size={14} color={ENCORE.accentGreen} />
              <span>Import</span>
            </button>

            <button
              type="button"
              onClick={handleCreatePlaylist}
              style={{
                height: 36,
                padding: '0 16px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: LAWAIH_TOKENS.bgVoid,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                whiteSpace: 'nowrap',
              }}
            >
              <Ionicons name="add" size={18} color={LAWAIH_TOKENS.bgVoid} />
              <span>New Playlist</span>
            </button>

            <button
              type="button"
              aria-label="More library actions"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((v) => !v)}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: `1px solid ${ENCORE.borderSubtle}`,
                backgroundColor: moreMenuOpen ? LAWAIH_TOKENS.bgCharcoal : ENCORE.bgElevated,
                color: ENCORE.textPrimary,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="ellipsis-horizontal" size={18} color={ENCORE.textPrimary} />
            </button>

            {moreMenuOpen ? (
              <>
                <div
                  onClick={() => setMoreMenuOpen(false)}
                  style={{ position: 'fixed', inset: 0, zIndex: Z_INDEX.DRAWER_BACKDROP }}
                />
                <div
                  role="menu"
                  style={{
                    position: 'absolute',
                    top: 44,
                    right: 0,
                    minWidth: 210,
                    backgroundColor: ENCORE.bgCharcoal,
                    borderRadius: ENCORE.radiusCard,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    boxShadow: '0 16px 36px rgba(0, 0, 0, 0.55)',
                    padding: 4,
                    zIndex: Z_INDEX.POPOVER_MENU,
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  {(
                    [
                      {
                        label: 'Export Library Backup',
                        icon: 'download-outline' as const,
                        action: () => handleExportBackup(),
                      },
                      {
                        label: 'Restore Backup JSON',
                        icon: 'cloud-upload-outline' as const,
                        action: () => setRestoreModalOpen(true),
                      },
                      {
                        label: 'Live Halqah',
                        icon: 'radio-outline' as const,
                        action: () => onNavigate('/halqah'),
                      },
                      {
                        label: 'Taffarus Blend',
                        icon: 'people-outline' as const,
                        action: () => onNavigate('/blend'),
                      },
                      {
                        label: 'Reflection Recap',
                        icon: 'sparkles-outline' as const,
                        action: () => onNavigate('/recap'),
                      },
                      {
                        label: 'Creator Studio',
                        icon: 'mic-outline' as const,
                        action: () => onNavigate('/studio'),
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      role="menuitem"
                      className="encore-sidebar-row"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        item.action();
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '9px 12px',
                        borderRadius: 6,
                        border: 'none',
                        background: 'transparent',
                        color: ENCORE.textPrimary,
                        fontSize: 13,
                        fontWeight: 500,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <Ionicons name={item.icon} size={16} color={ENCORE.textSecondary} />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            <MigrationImporter
              visible={migrationOpen}
              onClose={() => setMigrationOpen(false)}
              onComplete={({ playlistId }) => {
                onNavigate(`/playlist/${encodeURIComponent(playlistId)}`);
              }}
            />
          </div>
        </div>

        {/* Filter Chips */}
        <div
          className="encore-no-scrollbar"
          style={{ display: 'flex', gap: 8, overflowX: 'auto' }}
        >
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'liked', label: `Liked (${likedTracks.length})` },
              { key: 'playlists', label: `Playlists (${playlists.length})` },
              { key: 'scholars', label: `Scholars (${followedScholars.length})` },
              {
                key: 'offline',
                label: `Offline (${downloads.length + offlineBooks.length})`,
              },
            ] as Array<{ key: LibraryFilter; label: string }>
          ).map((chip) => {
            const active = filter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setFilter(chip.key)}
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: active ? ENCORE.textPrimary : ENCORE.bgChip,
                  color: active ? ENCORE.bgBlack : ENCORE.textPrimary,
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Playlists Section */}
        {(filter === 'all' || filter === 'playlists') && playlists.length > 0 ? (
          <section>
            <h2
              style={{
                margin: '0 0 12px',
                color: ENCORE.textPrimary,
                fontSize: 20,
                fontWeight: 700,
              }}
            >
              Playlists
            </h2>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(184px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 12,
              }}
            >
              {playlists.map((pl) => {
                const plTracks = pl.trackIds
                  .map((id) => tracksById.get(id))
                  .filter((t): t is Track => Boolean(t));
                return (
                  <div
                    key={pl.id}
                    className="encore-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => onNavigate(`/playlist/${encodeURIComponent(pl.id)}`)}
                    style={{
                      padding: 12,
                      borderRadius: 6,
                      backgroundColor: ENCORE.bgCardSolid,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <CoverMosaic
                      tracks={plTracks}
                      title={pl.name}
                      size={isDesktop ? 160 : 124}
                      borderRadius={6}
                    />
                    <div>
                      <div
                        style={{
                          color: ENCORE.textPrimary,
                          fontSize: 15,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {pl.name}
                      </div>
                      <div style={{ color: ENCORE.textSecondary, fontSize: 13, marginTop: 2 }}>
                        Playlist · {pl.trackIds.length} {pl.trackIds.length === 1 ? 'track' : 'tracks'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Liked Reflections */}
        {filter === 'all' || filter === 'liked' ? (
          <section>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <h2
                style={{
                  margin: 0,
                  color: ENCORE.textPrimary,
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                Liked Reflections
              </h2>
              {likedTracks.length > 0 ? (
                <button
                  type="button"
                  onClick={() => playTrack(likedTracks[0], likedTracks)}
                  style={{
                    height: 32,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentPrimary,
                    color: '#FFFFFF',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Play all
                </button>
              ) : null}
            </div>
            {likedTracks.length === 0 ? (
              <div
                style={{
                  padding: 24,
                  borderRadius: 8,
                  backgroundColor: ENCORE.bgCardSolid,
                  color: ENCORE.textSecondary,
                  fontSize: 13.5,
                }}
              >
                Tap the heart icon on any Quran recitation, bayan, or naat to save it here.
              </div>
            ) : (
              likedTracks.map((track, idx) => (
                <EncoreTrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queue={likedTracks}
                  showCategory={isDesktop}
                  compact={!isDesktop}
                  onScholarPress={(s) => onNavigate(`/scholar/${encodeURIComponent(s)}`)}
                  onTrackLinkPress={(t) => onNavigate(`/track/${encodeURIComponent(t.id)}`)}
                  onOpenMenu={onOpenMenu}
                />
              ))
            )}
          </section>
        ) : null}

        {/* Followed Scholars */}
        {(filter === 'all' || filter === 'scholars') && followedScholars.length > 0 ? (
          <section>
            <h2
              style={{
                margin: '0 0 12px',
                color: ENCORE.textPrimary,
                fontSize: 20,
                fontWeight: 700,
              }}
            >
              Followed Scholars
            </h2>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(184px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 12,
              }}
            >
              {followedScholars.map((rec) => (
                <EncoreCard
                  key={rec.id}
                  seedId={rec.id}
                  variant="scholar"
                  shape="circle"
                  title={rec.name}
                  subtitle="Scholar"
                  imageUri={getCanonicalScholarAvatar(rec)}
                  compact={!isDesktop}
                  onPress={() => onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)}
                />
              ))}
            </div>
          </section>
        ) : null}

        {/* Offline Downloads Manager */}
        {filter === 'offline' || filter === 'all' ? (
          <section>
            <div style={{ marginBottom: 14 }}>
              <h2
                style={{
                  margin: '0 0 8px',
                  color: ENCORE.textPrimary,
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                Offline Storage ({formatBytesMB(totalOfflineBytes)})
              </h2>
              {(() => {
                const usedBytes = Math.max(totalOfflineBytes, storageEstimate?.usage || 0);
                const quotaBytes = Math.max(
                  512 * 1024 * 1024,
                  storageEstimate?.quota || 0,
                  usedBytes * 2
                );
                const pct =
                  totalOfflineBytes > 0
                    ? Math.min(100, Math.max(3, (totalOfflineBytes / quotaBytes) * 100))
                    : storageEstimate?.usage
                    ? Math.min(100, Math.max(2, (storageEstimate.usage / quotaBytes) * 100))
                    : 0;
                return (
                  <div style={{ maxWidth: 420 }}>
                    <div
                      role="progressbar"
                      aria-label="Offline storage usage"
                      aria-valuenow={Math.round(pct)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      style={{
                        width: '100%',
                        height: 6,
                        borderRadius: 9999,
                        backgroundColor: 'rgba(229, 229, 231, 0.1)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          borderRadius: 9999,
                          backgroundColor: '#348888',
                          transition: 'width 200ms ease',
                        }}
                      />
                    </div>
                    {storageEstimate?.quota ? (
                      <div style={{ color: ENCORE.textSecondary, fontSize: 11.5, marginTop: 5 }}>
                        {formatBytesMB(totalOfflineBytes)} saved · {formatBytesMB(storageEstimate.quota)} device quota available
                      </div>
                    ) : null}
                  </div>
                );
              })()}
            </div>

            {visibleDownloads.length === 0 && offlineBooks.length === 0 ? (
              <div
                style={{
                  padding: 24,
                  borderRadius: 8,
                  backgroundColor: ENCORE.bgCardSolid,
                  color: ENCORE.textSecondary,
                  fontSize: 13.5,
                }}
              >
                No offline audio or PDF books saved yet. Tap the download icon on any track or book for offline access.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {visibleDownloads.map((dl) => (
                  <div
                    key={dl.trackId}
                    className="encore-track-row"
                    onClick={() => playTrack(dl.track, visibleDownloads.map((d) => d.track))}
                    style={{
                      height: 60,
                      padding: '0 12px',
                      borderRadius: 6,
                      backgroundColor: ENCORE.bgCardSolid,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <SmartArtwork
                      uri={dl.track.cover_url}
                      title={dl.track.title}
                      subtitle={dl.track.reciter?.name}
                      variant="track"
                      seedId={dl.track.id}
                      scholarAvatarUri={dl.track.reciter?.avatar_url}
                      size={44}
                      borderRadius={4}
                    />
                    <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                      <div
                        style={{
                          color: ENCORE.textPrimary,
                          fontSize: 14.5,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          textAlign: 'left',
                          unicodeBidi: 'plaintext',
                        }}
                      >
                        {dl.track.title}
                      </div>
                      <div style={{ color: ENCORE.textSecondary, fontSize: 12, textAlign: 'left' }}>
                        {dl.track.reciter?.name || 'Audio'} · {formatBytesMB(dl.fileSizeBytes)}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove offline track"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRequestRemoveDownload(dl.trackId, dl.track.title);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 8,
                        cursor: 'pointer',
                      }}
                    >
                      <Ionicons name="trash-outline" size={18} color={ENCORE.textSecondary} />
                    </button>
                  </div>
                ))}

                {offlineBooks.map((ob) => (
                  <div
                    key={ob.bookId}
                    className="encore-track-row"
                    onClick={() => onNavigate(`/book/${encodeURIComponent(ob.bookId)}`)}
                    style={{
                      height: 60,
                      padding: '0 12px',
                      borderRadius: 6,
                      backgroundColor: ENCORE.bgCardSolid,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <SmartArtwork
                      uri={ob.book.cover_url}
                      title={normalizeBookTitle(ob.book.title)}
                      subtitle={ob.book.author?.name}
                      subject={ob.book.category}
                      variant="book"
                      seedId={ob.book.id}
                      size={40}
                      height={50}
                      borderRadius={4}
                    />
                    <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                      <div
                        style={{
                          color: ENCORE.textPrimary,
                          fontSize: 14.5,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          textAlign: 'left',
                          unicodeBidi: 'plaintext',
                        }}
                      >
                        {normalizeBookTitle(ob.book.title)}
                      </div>
                      <div style={{ color: ENCORE.textSecondary, fontSize: 12, textAlign: 'left' }}>
                        Offline PDF · {formatBytesMB(ob.fileSizeBytes)}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove offline book"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteBookDownload(ob.bookId);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 8,
                        cursor: 'pointer',
                      }}
                    >
                      <Ionicons name="trash-outline" size={18} color={ENCORE.textSecondary} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* Companion Tools Quick Row (Mobile & Desktop) */}
        <section>
          <h2
            style={{
              margin: '0 0 12px',
              color: ENCORE.textPrimary,
              fontSize: 20,
              fontWeight: 700,
            }}
          >
            Companion Tools
          </h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isDesktop
                ? 'repeat(3, minmax(0, 1fr))'
                : 'repeat(1, minmax(0, 1fr))',
              gap: 10,
            }}
          >
            {(
              [
                {
                  path: '/tools/salah',
                  title: 'Salah & Qibla',
                  sub: 'Prayer times & Qibla direction',
                  icon: 'compass-outline' as const,
                },
                {
                  path: '/tools/tasbih',
                  title: 'Digital Tasbih',
                  sub: 'Daily Zikr counter',
                  icon: 'radio-button-on-outline' as const,
                },
                {
                  path: '/tools/hijri',
                  title: 'Hijri Calendar',
                  sub: 'Islamic months & dates',
                  icon: 'calendar-outline' as const,
                },
              ]
            ).map((tool) => (
              <button
                key={tool.path}
                type="button"
                onClick={() => onNavigate(tool.path)}
                className="encore-card"
                style={{
                  padding: 16,
                  borderRadius: 8,
                  border: 'none',
                  backgroundColor: ENCORE.bgCardSolid,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 6,
                    backgroundColor: ENCORE.bgElevated,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name={tool.icon} size={20} color={ENCORE.accentGreen} />
                </div>
                <div>
                  <div style={{ color: ENCORE.textPrimary, fontSize: 15, fontWeight: 700 }}>
                    {tool.title}
                  </div>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                    {tool.sub}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        <RestoreBackupModal
          visible={restoreModalOpen}
          onClose={() => setRestoreModalOpen(false)}
        />
        <MigrationImporter
          visible={migrationOpen}
          onClose={() => setMigrationOpen(false)}
          onComplete={({ playlistId }) => {
            setMigrationOpen(false);
            if (playlistId) {
              onNavigate(`/playlist/${encodeURIComponent(playlistId)}`);
            }
          }}
        />
      </div>
    );
  }

  return (
    <ScrollView
      style={styles.nativeContainer}
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 140 }}
    >
      <Text style={styles.nativeTitle}>Your Library</Text>
      {likedTracks.map((t, idx) => (
        <EncoreTrackRow
          key={t.id}
          track={t}
          index={idx}
          queue={likedTracks}
          onOpenMenu={onOpenMenu}
        />
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  nativeContainer: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  nativeTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 24,
    fontWeight: '800',
  },
});
