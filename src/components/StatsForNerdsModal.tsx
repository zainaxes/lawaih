import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TABULAR_NUMS_STYLE, Z_INDEX, formatDuration } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { adaptiveStreamService, formatQualityBadge } from '../services/adaptiveStreamService';
import { getScholarRoleLabel, resolveScholarRole } from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';

function detectAudioOrigin(url?: string | null): string {
  if (!url) return 'Unavailable';
  const lower = url.toLowerCase();
  if (lower.includes('/api/stream/') || lower.includes('r2.cloudflarestorage') || lower.includes('/r2/')) {
    return 'Cloudflare R2 Edge CDN';
  }
  if (lower.includes('archive.org')) return 'Internet Archive (IAS3)';
  if (lower.includes('quranicaudio') || lower.includes('mp3quran')) return 'Verified Quran Mirror';
  if (lower.startsWith('blob:') || lower.startsWith('file:')) return 'Local Offline Cache (IndexedDB)';
  return 'Lawaih Edge Media Proxy';
}

export const StatsForNerdsModal: React.FC = () => {
  const { statsForNerdsTrack, closeStatsForNerds, playback, showToast } = useLawaih();

  useEffect(() => {
    if (!statsForNerdsTrack || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeStatsForNerds();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [statsForNerdsTrack, closeStatsForNerds]);

  if (!statsForNerdsTrack || Platform.OS !== 'web') return null;

  const isActive = playback.currentTrack?.id === statsForNerdsTrack.id;
  const activeUrl = statsForNerdsTrack.audio_320k_url || statsForNerdsTrack.audio_64k_url || '';
  const qualityPref = adaptiveStreamService.getPreference();
  const effectiveTier = adaptiveStreamService.getEffectiveTier();
  const qualitySummary = formatQualityBadge(qualityPref, effectiveTier);
  const roleLabel = getScholarRoleLabel(resolveScholarRole(statsForNerdsTrack.reciter));
  const durationSec =
    isActive && playback.durationMillis > 0
      ? Math.round(playback.durationMillis / 1000)
      : statsForNerdsTrack.duration_sec;

  const rows: { label: string; value: string }[] = [
    { label: 'Track ID', value: statsForNerdsTrack.id },
    { label: 'Creator Role', value: `${statsForNerdsTrack.reciter?.name || 'Lawaih'} (${roleLabel})` },
    { label: 'Category', value: statsForNerdsTrack.category?.name || statsForNerdsTrack.category_slug || 'Audio' },
    { label: 'Audio Origin', value: playback.isOfflinePlayback && isActive ? 'Offline Storage (0 KB/s)' : detectAudioOrigin(activeUrl) },
    { label: 'Stream Quality', value: `${qualitySummary} (${statsForNerdsTrack.audio_320k_url ? 'Up to 320 kbps' : '64 kbps'})` },
    { label: 'Loudness Target', value: '-14.0 LUFS · Vocals-Only Normalized (+0.0 dB)' },
    { label: 'Buffer Health', value: isActive ? (playback.isBuffering ? 'Buffering stream...' : playback.isPlaying ? 'Healthy (Streaming)' : 'Ready (Paused)') : 'Idle' },
    { label: 'Playback Speed', value: `${isActive ? playback.playbackRate : 1}× · ${formatDuration(durationSec, Boolean(statsForNerdsTrack.is_live_stream))}` },
  ];

  const handleCopy = () => {
    const text = rows.map((r) => `${r.label}: ${r.value}`).join('\n');
    navigator.clipboard?.writeText(text).catch(() => {});
    showToast('Diagnostic info copied');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Stats for nerds"
      onClick={closeStatsForNerds}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        zIndex: Z_INDEX.MODAL_CONTENT,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 460,
          backgroundColor: '#1C1D20',
          border: '1px solid rgba(229, 229, 231, 0.08)',
          borderRadius: 12,
          boxShadow: '0 24px 56px rgba(0, 0, 0, 0.72)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid rgba(229, 229, 231, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Ionicons name="analytics-outline" size={18} color={LAWAIH_TOKENS.accentPrimaryHover} />
            <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 15, fontWeight: 700 }}>Stats for nerds</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={handleCopy}
              style={{
                padding: '4px 10px',
                borderRadius: 6,
                border: '1px solid rgba(229, 229, 231, 0.12)',
                backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Copy debug info
            </button>
            <button
              type="button"
              onClick={closeStatsForNerds}
              aria-label="Close"
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                border: 'none',
                background: 'transparent',
                color: LAWAIH_TOKENS.textSubdued,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Ionicons name="close" size={18} color="currentColor" />
            </button>
          </div>
        </div>

        <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {rows.map((row) => (
            <div
              key={row.label}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 14,
                fontSize: 12.5,
                lineHeight: 1.45,
              }}
            >
              <span style={{ color: LAWAIH_TOKENS.textSubdued, flexShrink: 0 }}>{row.label}</span>
              <span
                style={{
                  ...TABULAR_NUMS_STYLE,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  fontSize: 11.5,
                  textAlign: 'right',
                  wordBreak: 'break-all',
                }}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
