import React, { useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { fetchTrackHeatmap } from '../services/recommendationSdk';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface MostReplayedHeatmapBarProps {
  trackId?: string;
  durationSec: number;
  currentSec: number;
  onSeekToSec: (sec: number) => void;
}

export const MostReplayedHeatmapBar: React.FC<MostReplayedHeatmapBarProps> = ({
  trackId,
  durationSec,
  currentSec,
  onSeekToSec,
}) => {
  const [heatmap, setHeatmap] = useState<number[]>([]);
  const [hoverSec, setHoverSec] = useState<number | null>(null);

  useEffect(() => {
    if (!trackId) {
      setHeatmap([]);
      return;
    }
    let active = true;
    fetchTrackHeatmap(trackId)
      .then((bins) => {
        if (active) setHeatmap(bins);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [trackId]);

  const peakInfo = useMemo(() => {
    if (!heatmap.length) return { peakSec: 0, pathD: '' };
    let maxVal = 0;
    let peakIdx = 0;
    heatmap.forEach((v, i) => {
      if (v > maxVal) {
        maxVal = v;
        peakIdx = i;
      }
    });
    const w = 100;
    const h = 22;
    const pts = heatmap.map((v, idx) => {
      const x = heatmap.length > 1 ? (idx / (heatmap.length - 1)) * w : 0;
      const y = h - Math.max(0.08, v) * (h - 3);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    });
    const pathD = `${pts.join(' ')} L100,${h} L0,${h} Z`;
    return { peakSec: peakIdx * 5, pathD };
  }, [heatmap]);

  if (Platform.OS !== 'web' || !peakInfo.pathD || durationSec <= 0) {
    return null;
  }

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: 22,
        marginBottom: -4,
        userSelect: 'none',
      }}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        setHoverSec(Math.round(ratio * durationSec));
      }}
      onMouseLeave={() => setHoverSec(null)}
    >
      <svg
        viewBox="0 0 100 22"
        preserveAspectRatio="none"
        style={{ width: '100%', height: '100%', display: 'block', cursor: 'pointer' }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          onSeekToSec(Math.round(ratio * durationSec));
        }}
      >
        <path d={peakInfo.pathD} fill="rgba(52, 136, 136, 0.35)" />
        <line
          x1={(peakInfo.peakSec / Math.max(1, durationSec)) * 100}
          y1={0}
          x2={(peakInfo.peakSec / Math.max(1, durationSec)) * 100}
          y2={22}
          stroke={LAWAIH_TOKENS.accentPrimary}
          strokeWidth={0.9}
        />
      </svg>

      {hoverSec !== null ? (
        <button
          type="button"
          onClick={() => onSeekToSec(peakInfo.peakSec)}
          style={{
            position: 'absolute',
            top: -26,
            right: 0,
            backgroundColor: LAWAIH_TOKENS.bgEditorial,
            color: LAWAIH_TOKENS.textPrimary,
            border: '1px solid rgba(52, 136, 136, 0.28)',
            borderRadius: 6,
            padding: '2px 8px',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Jump to Peak Moment ({Math.floor(peakInfo.peakSec / 60)}:{String(peakInfo.peakSec % 60).padStart(2, '0')})
        </button>
      ) : null}
    </div>
  );
};
