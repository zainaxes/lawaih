import React, { useEffect } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE, Z_INDEX } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { Track } from '../../types/catalog';
import { createHalqahRoom } from '../../services/phase3Service';
import {
  downloadOrShareCardPng,
  generateQuoteShareCard,
} from '../../services/shareCardGenerator';

interface ContextMenuModalProps {
  track: Track | null;
  position?: { x: number; y: number } | null;
  onClose: () => void;
  onNavigate: (path: string) => void;
}

export const ContextMenuModal: React.FC<ContextMenuModalProps> = ({
  track,
  position,
  onClose,
  onNavigate,
}) => {
  const {
    likedTrackIds,
    toggleLike,
    addToQueue,
    playNextInQueue,
    playlists,
    addTrackToPlaylist,
    createPlaylist,
    openDownloadSheet,
    openReportModal,
    showToast,
  } = useLawaih();

  useEffect(() => {
    if (!track || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [track, onClose]);

  if (!track) return null;
  const isLiked = likedTrackIds.includes(track.id);

  const handleSaveToDevice = () => {
    const mediaUrl = track.audio_320k_url || track.audio_64k_url;
    if (Platform.OS === 'web' && mediaUrl && typeof document !== 'undefined') {
      const sameOriginHref =
        mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')
          ? `/api/media?url=${encodeURIComponent(mediaUrl)}`
          : mediaUrl;
      const a = document.createElement('a');
      a.href = sameOriginHref;
      a.download = `${track.title.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '') || 'lawaih-audio'}.mp3`;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Started download to device');
    } else {
      openDownloadSheet(track);
    }
    onClose();
  };

  const handleCopyLink = async () => {
    const shareUrl =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? `${window.location.origin}/track/${encodeURIComponent(track.id)}`
        : `https://lawaih.zainaxes.com/track/${encodeURIComponent(track.id)}`;
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
      showToast('Link copied to clipboard');
    }
    onClose();
  };

  const menuItems: Array<{
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    action: () => void;
  }> = [
    {
      label: 'Play Next',
      icon: 'play-forward-outline',
      action: () => {
        playNextInQueue(track);
        onClose();
      },
    },
    {
      label: 'Add to Queue',
      icon: 'list-outline',
      action: () => {
        addToQueue(track);
        onClose();
      },
    },
    {
      label: isLiked ? 'Remove from Liked' : 'Save to Liked',
      icon: isLiked ? 'heart' : 'heart-outline',
      action: () => {
        toggleLike(track.id);
        onClose();
      },
    },
    {
      label: 'Save Offline',
      icon: 'arrow-down-circle-outline',
      action: () => {
        onClose();
        openDownloadSheet(track);
      },
    },
    {
      label: 'Save to Device',
      icon: 'download-outline',
      action: handleSaveToDevice,
    },
    ...(track.reciter?.slug
      ? [
          {
            label: 'Go to Scholar',
            icon: 'person-outline' as const,
            action: () => {
              onClose();
              onNavigate(`/scholar/${encodeURIComponent(track.reciter!.slug)}`);
            },
          },
        ]
      : []),
    {
      label: 'Start Live Halqah',
      icon: 'radio-outline',
      action: async () => {
        onClose();
        const res = await createHalqahRoom({
          templateType: 'custom',
          track,
        });
        if (res.ok && res.room_code) {
          showToast('Halqah room ready — invite link available');
          onNavigate(`/halqah/${encodeURIComponent(res.room_code)}`);
        } else {
          onNavigate('/halqah');
        }
      },
    },
    {
      label: 'Share Quote Card',
      icon: 'image-outline',
      action: async () => {
        onClose();
        const { dataUrl, blob, deepLink } = await generateQuoteShareCard({
          quoteLines: [track.title],
          title: track.title,
          subtitle: track.reciter?.name || 'Verified Ahl-us-Sunnah Scholar',
          surahOrReference: track.category?.name || 'Lawaih Reflection',
          artworkUrl: track.cover_url || track.reciter?.avatar_url || null,
          trackId: track.id,
          aspect: 'story',
        });
        await downloadOrShareCardPng(
          dataUrl,
          blob,
          `lawaih-card-${track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}.png`,
          `Listen to ${track.title} free on Lawaih`,
          deepLink
        );
        if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
          navigator.clipboard.writeText(deepLink).catch(() => {});
        }
        showToast('Share card saved & clip link copied');
      },
    },
    {
      label: 'Copy Link',
      icon: 'link-outline',
      action: handleCopyLink,
    },
    {
      label: 'Report Audio',
      icon: 'flag-outline',
      action: () => {
        onClose();
        openReportModal(track);
      },
    },
  ];

  const computeWebPos = (): React.CSSProperties => {
    if (typeof window === 'undefined' || !position) {
      return {
        position: 'fixed',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
      };
    }
    const menuW = 224;
    const menuH = 340;
    const left = Math.max(12, Math.min(position.x - menuW, window.innerWidth - menuW - 12));
    const top = Math.max(12, Math.min(position.y, window.innerHeight - menuH - 12));
    return { position: 'fixed', top, left };
  };

  if (Platform.OS === 'web') {
    return (
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: Z_INDEX.POPOVER_MENU,
          backgroundColor: 'rgba(15, 17, 18, 0.25)',
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            ...computeWebPos(),
            width: 224,
            backgroundColor: ENCORE.bgCharcoal,
            borderRadius: ENCORE.radiusCard,
            padding: 4,
            boxShadow: '0 16px 32px rgba(0, 0, 0, 0.55)',
            border: `1px solid ${ENCORE.borderSubtle}`,
            display: 'flex',
            flexDirection: 'column',
            maxHeight: '75vh',
            overflowY: 'auto',
          }}
        >
          {menuItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.action}
              className="encore-sidebar-row"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                width: '100%',
                padding: '10px 12px',
                border: 'none',
                borderRadius: 4,
                background: 'transparent',
                color: '#FFFFFF',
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

          <div
            style={{
              height: 1,
              backgroundColor: 'rgba(255,255,255,0.08)',
              margin: '4px 8px',
            }}
          />

          <button
            type="button"
            className="encore-sidebar-row"
            onClick={async () => {
              await createPlaylist(track.album_or_collection || 'Saved Reflections', track.id);
              onClose();
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              width: '100%',
              padding: '10px 12px',
              border: 'none',
              borderRadius: 4,
              background: 'transparent',
              color: '#FFFFFF',
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <Ionicons name="add-outline" size={16} color={ENCORE.accentGreen} />
            <span>New Playlist</span>
          </button>

          {playlists.map((pl) => {
            const alreadyIn = pl.trackIds.includes(track.id);
            return (
              <button
                key={pl.id}
                type="button"
                className="encore-sidebar-row"
                onClick={async () => {
                  if (!alreadyIn) {
                    await addTrackToPlaylist(pl.id, track.id);
                  } else {
                    showToast(`Already in "${pl.name}"`);
                  }
                  onClose();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  width: '100%',
                  padding: '9px 12px',
                  border: 'none',
                  borderRadius: 4,
                  background: 'transparent',
                  color: alreadyIn ? ENCORE.accentGreen : ENCORE.textSecondary,
                  fontSize: 13,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <Ionicons
                  name={alreadyIn ? 'checkmark-circle' : 'musical-notes-outline'}
                  size={15}
                  color={alreadyIn ? ENCORE.accentGreen : ENCORE.textSecondary}
                />
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {alreadyIn ? `In ${pl.name}` : `Add to ${pl.name}`}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {track.title}
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {track.reciter?.name || 'Lawaih'}
          </Text>
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.label}
              style={styles.row}
              onPress={item.action}
            >
              <Ionicons name={item.icon} size={18} color={ENCORE.textSecondary} />
              <Text style={styles.rowLabel}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#282828',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    paddingBottom: 28,
  },
  headerTitle: {
    color: ENCORE.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  headerSub: {
    color: ENCORE.textSecondary,
    fontSize: 13,
    marginTop: 2,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
  },
  rowLabel: {
    color: ENCORE.textPrimary,
    fontSize: 14,
    fontWeight: '500',
  },
});
