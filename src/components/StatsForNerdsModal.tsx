import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Track } from '../types/catalog';
import { useLawaih } from '../context/LawaihContext';
import {
  adaptiveStreamService,
  formatQualityBadge,
  StreamQualityPreference,
  StreamQualityTier,
} from '../services/adaptiveStreamService';
import { TABULAR_NUMS_STYLE, Z_INDEX, formatPosition } from '../constants/encoreTheme';
import { getScholarRoleLabel, resolveScholarRole } from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';

export interface StatsForNerdsModalProps {
  track: Track | null;
  onClose: () => void;
}

export const StatsForNerdsModal: React.FC<StatsForNerdsModalProps> = ({
  track,
  onClose,
}) => {
  const { playback, downloads, showToast } = useLawaih();
  const [tier, setTier] = useState<StreamQualityTier>(() => adaptiveStreamService.getEffectiveTier());
  const [pref, setPref] = useState<StreamQualityPreference>(() => adaptiveStreamService.getPreference());

  useEffect(() => {
    if (!track) return;
    return adaptiveStreamService.subscribe((nextTier, nextPref) => {
      setTier(nextTier);
      setPref(nextPref);
    });
  }, [track]);

  useEffect(() => {
    if (!track || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [track, onClose]);

  if (!track || Platform.OS !== 'web') return null;

  const isCurrent = playback.currentTrack?.id === track.id;
  const isOffline = downloads.some((d) => d.trackId === track.id);
  const net = adaptiveStreamService.getNetworkMetrics();
  const catSlug = track.category?.slug || track.category_slug || '';
  const roleLabel = getScholarRoleLabel(
    resolveScholarRole(track.reciter, catSlug ? [catSlug] : undefined)
  );
  const durationSec = Math.max(
    0,
    Math.floor(
      isCurrent && playback.durationMillis > 0
        ? playback.durationMillis / 1000
        : track.duration_sec || 0
    )
  );
  const posSec = isCurrent ? Math.floor(playback.positionMillis / 1000) : 0;
  const streamUrl = adaptiveStreamService.resolveTrackStreamUrl(track, tier);
  const qualityBadge = formatQualityBadge(pref, tier);

  const rows: { label: string; value: string; mono?: boolean }[] = [
    { label: 'Track ID', value: track.id, mono: true },
    { label: 'Title', value: track.title || 'Untitled' },
    { label: roleLabel, value: track.reciter?.name || 'Taffarus Archive' },
    { label: 'Category', value: track.category?.name || track.category_slug || 'General' },
    {
      label: 'Duration',
      value: track.is_live_stream
        ? '24/7 Live Stream'
        : isCurrent
        ? `${formatPosition(posSec)} / ${formatPosition(durationSec)}`
        : formatPosition(durationSec),
      mono: true,
    },
    {
      label: 'Playback Rate',
      value: `${(playback.playbackRate || 1).toFixed(2).replace(/\.00$/, '')}x`,
      mono: true,
    },
    { label: 'Stream Quality', value: qualityBadge },
    {
      label: 'Source Mode',
      value: isOffline ? 'Offline Cache (Device)' : track.is_live_stream ? 'Live Stream Relay' : 'Adaptive HTTP Range',
    },
    {
      label: 'Network',
      value: `${net.effectiveType.toUpperCase()} · ${net.downlinkMbps.toFixed(1)} Mbps · Buffer ${net.bufferAheadSec.toFixed(1)}s`,
      mono: true,
    },
    {
      label: 'Endpoint',
      value: streamUrl ? streamUrl.replace(/^https?:\/\/[^/]+/i, '') : 'Direct catalog source',
      mono: true,
    },
  ];

  const handleCopyDebug = async () => {
    const summary = rows.map((r) => `${r.label}: ${r.value}`).join('\n');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(summary);
      }
      showToast('Technical stats copied to clipboard');
    } catch {
      showToast('Could not copy stats');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Stats for Nerds"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: Z_INDEX.POPOVER_MENU + 15,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 460,
          backgroundColor: '#141416',
          border: '1px solid rgba(229, 229, 231, 0.1)',
          borderRadius: 14,
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.78)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: '1px solid rgba(229, 229, 231, 0.08)',
            backgroundColor: '#1C1D20',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Ionicons name="analytics-outline" size={18} color="#6FB3B3" />
            <span style={{ color: '#E5E5E7', fontSize: 14.5, fontWeight: 700 }}>
              Stats for Nerds
            </span>
          </div>
          <button
            type="button"
            aria-label="Close Stats for Nerds"
            onClick={onClose}
            style={{
              width: 30,
              height: 30,
              borderRadius: 9999,
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.06)',
              color: '#E5E5E7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Ionicons name="close" size={16} color="currentColor" />
          </button>
        </div>

        <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {rows.map((row) => (
            <div
              key={row.label}
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                gap: 12,
                paddingBottom: 6,
                borderBottom: '1px solid rgba(229, 229, 231, 0.05)',
              }}
            >
              <span style={{ color: '#8E9696', fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
                {row.label}
              </span>
              <span
                dir="auto"
                style={{
                  ...(row.mono ? TABULAR_NUMS_STYLE : {}),
                  color: '#E5E5E7',
                  fontSize: 12,
                  fontWeight: 500,
                  textAlign: 'right',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  minWidth: 0,
                }}
                title={row.value}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '10px 16px 14px',
          }}
        >
          <button
            type="button"
            onClick={handleCopyDebug}
            style={{
              height: 34,
              padding: '0 14px',
              borderRadius: 9999,
              border: '1px solid rgba(111, 179, 179, 0.35)',
              backgroundColor: 'rgba(52, 136, 136, 0.16)',
              color: '#6FB3B3',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Copy Debug Info
          </button>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 34,
              padding: '0 14px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: '#242528',
              color: '#E5E5E7',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
