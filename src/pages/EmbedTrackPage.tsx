import React, { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { fetchTrackByIdOrSlug } from '../services/catalogService';
import { useLawaih } from '../context/LawaihContext';
import { Track } from '../types/catalog';
import { LAWAIH_TOKENS, TABULAR_NUMS_STYLE } from '../theme/tokens';
import { SmartArtwork } from '../components/SmartArtwork';
import { formatDuration } from '../utils/formatDuration';

interface EmbedTrackPageProps {
  trackId: string;
}

export const EmbedTrackPage: React.FC<EmbedTrackPageProps> = ({ trackId }) => {
  const { catalog } = useLawaih();
  const [track, setTrack] = useState<Track | null>(() => {
    const all = catalog?.tracks || [];
    return all.find((t) => t.id === trackId) || null;
  });
  const [loading, setLoading] = useState<boolean>(!track);
  const [playing, setPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchTrackByIdOrSlug(trackId, catalog)
      .then((found: Track | null) => {
        if (!cancelled && found) {
          setTrack(found);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trackId, catalog]);

  if (Platform.OS !== 'web') {
    return <View />;
  }

  const audioUrl = track?.audio_320k_url || track?.audio_64k_url || '';
  const canonicalUrl = `https://taffarus.com/track/${encodeURIComponent(track?.id || trackId)}`;
  const effectiveDur = duration > 0 ? duration : track?.duration_sec || 0;
  const pct = effectiveDur > 0 ? Math.min(100, (currentTime / effectiveDur) * 100) : 0;

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        color: LAWAIH_TOKENS.textPrimary,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 10,
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 640,
          backgroundColor: LAWAIH_TOKENS.bgCanvas,
          border: '1px solid rgba(52, 136, 136, 0.3)',
          borderRadius: 12,
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          boxSizing: 'border-box',
        }}
      >
        {loading && !track ? (
          <div style={{ fontSize: 13, color: LAWAIH_TOKENS.textSubdued }}>
            Loading recording from Taffarus...
          </div>
        ) : !track ? (
          <div style={{ fontSize: 13, color: LAWAIH_TOKENS.textSubdued }}>
            Recording unavailable.{' '}
            <a
              href={canonicalUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: LAWAIH_TOKENS.accentPrimaryHover }}
            >
              Listen on Taffarus
            </a>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <SmartArtwork
                uri={track.cover_url || track.reciter?.avatar_url}
                seedId={track.id}
                title={track.title}
                categoryHint={track.category_slug || 'quran'}
                size={60}
                borderRadius={8}
              />

              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 14.5,
                    fontWeight: 700,
                    color: LAWAIH_TOKENS.textHeading,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {track.title}
                </div>
                <div
                  style={{
                    fontSize: 12.5,
                    color: LAWAIH_TOKENS.textSubdued,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    marginTop: 2,
                  }}
                >
                  {track.reciter?.name || 'Taffarus'}
                </div>
              </div>

              <button
                type="button"
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={togglePlay}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.accentPrimary,
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <Ionicons
                  name={playing ? 'pause' : 'play'}
                  size={18}
                  color="#FFFFFF"
                  style={playing ? undefined : { marginLeft: 2 }}
                />
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ ...TABULAR_NUMS_STYLE, fontSize: 11.5, color: LAWAIH_TOKENS.textSubdued }}>
                {formatDuration(currentTime, false)}
              </span>
              <input
                type="range"
                min={0}
                max={effectiveDur || 100}
                value={currentTime}
                aria-label="Seek audio position"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (audioRef.current) {
                    audioRef.current.currentTime = v;
                  }
                  setCurrentTime(v);
                }}
                style={{
                  flex: 1,
                  accentColor: LAWAIH_TOKENS.accentPrimaryHover,
                  cursor: 'pointer',
                  background: `linear-gradient(to right, ${LAWAIH_TOKENS.accentPrimary} ${pct}%, rgba(255,255,255,0.16) ${pct}%)`,
                  height: 4,
                }}
              />
              <span style={{ ...TABULAR_NUMS_STYLE, fontSize: 11.5, color: LAWAIH_TOKENS.textSubdued }}>
                {formatDuration(effectiveDur, false)}
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 11.5,
                color: LAWAIH_TOKENS.textSubdued,
              }}
            >
              <span>Taffarus · Ad-Free Islamic Audio</span>
              <a
                href={canonicalUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  color: LAWAIH_TOKENS.accentPrimaryHover,
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                Listen on Taffarus
              </a>
            </div>

            {audioUrl ? (
              <audio
                ref={audioRef}
                src={audioUrl}
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
};
