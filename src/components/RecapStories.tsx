import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { SmartArtwork } from './SmartArtwork';
import { fetchUserRecap, RecapSnapshotData } from '../services/phase3Service';
import {
  downloadOrShareCardPng,
  generateRecapStoryCard,
} from '../services/shareCardGenerator';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface RecapStoriesProps {
  initialPeriod?: string;
  onNavigate: (path: string) => void;
}

const PERIOD_OPTIONS = [
  { key: 'monthly', label: 'Month' },
  { key: 'ramadan', label: 'Ramadan' },
  { key: 'annual', label: 'Year' },
] as const;

export const RecapStories: React.FC<RecapStoriesProps> = ({ initialPeriod, onNavigate }) => {
  const { showToast, recentTrackIds, catalog } = useLawaih();

  const [period, setPeriod] = useState<string>(initialPeriod || 'monthly');
  const [recap, setRecap] = useState<RecapSnapshotData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [slideIdx, setSlideIdx] = useState<number>(0);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSlideIdx(0);
    fetchUserRecap(period)
      .then((res) => {
        if (!active) return;
        if (res.ok && res.recap) {
          setRecap(res.recap);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [period]);

  const hydratedRecap = useMemo<RecapSnapshotData>(() => {
    const base: RecapSnapshotData = recap || {
      user_id: 'local',
      period_key: period,
      total_minutes: 0,
      format_minutes: { quran: 0, lecture: 0, naat: 0, book: 0 },
      temporal_badge: 'Regular Listener',
      temporal_badge_subtitle: 'Quran & daily listening highlights',
      longest_streak_days: 1,
    };

    if (base.total_minutes > 0 || recentTrackIds.length === 0) return base;

    const byId = new Map((catalog?.tracks || []).map((t) => [t.id, t]));
    const localTracks = recentTrackIds
      .map((id: string) => byId.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
    if (localTracks.length === 0) return base;

    const topTrack = localTracks[0];
    const approxMins = Math.max(
      12,
      Math.round(localTracks.reduce((acc: number, t) => acc + (t.duration_sec || 300), 0) / 60)
    );
    const fmt = { quran: 0, lecture: 0, naat: 0, book: 0 };
    localTracks.forEach((t) => {
      const slug = (t.category?.slug || '').toLowerCase();
      const m = Math.max(3, Math.round((t.duration_sec || 240) / 60));
      if (slug.includes('quran')) fmt.quran += m;
      else if (slug.includes('naat') || slug.includes('nasheed')) fmt.naat += m;
      else fmt.lecture += m;
    });

    return {
      ...base,
      total_minutes: approxMins,
      format_minutes: fmt,
      top_reciter_name: base.top_reciter_name || topTrack.reciter?.name || 'Verified Qari',
      top_reciter_avatar: base.top_reciter_avatar || topTrack.reciter?.avatar_url || null,
      top_track_id: base.top_track_id || topTrack.id,
      top_track_title: base.top_track_title || topTrack.title,
      top_track_audio_url: base.top_track_audio_url || topTrack.audio_320k_url || topTrack.audio_64k_url || null,
      top_track_cover_url: base.top_track_cover_url || topTrack.cover_url || null,
      top_track_hook_sec: base.top_track_hook_sec ?? 20,
      top_surah_title: base.top_surah_title || (topTrack.surah_number ? topTrack.title : null),
    };
  }, [recap, period, recentTrackIds, catalog?.tracks]);

  useEffect(() => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (!soundEnabled || !hydratedRecap.top_track_audio_url) {
      el.pause();
      return;
    }
    const raw = hydratedRecap.top_track_audio_url;
    const src = raw.startsWith('http://') || raw.startsWith('https://')
      ? `/api/media?url=${encodeURIComponent(raw)}`
      : raw;
    if (el.dataset.src !== src) {
      el.dataset.src = src;
      el.src = src;
      el.load();
    }
    const hookSec = Math.max(0, Number(hydratedRecap.top_track_hook_sec) || 0);
    const startPlayback = () => {
      try {
        if (hookSec > 0 && Math.abs(el.currentTime - hookSec) > 3) {
          el.currentTime = hookSec;
        }
      } catch {}
      el.volume = 0.55;
      el.play().catch(() => {});
    };
    if (el.readyState >= 1) startPlayback();
    else el.addEventListener('loadedmetadata', startPlayback, { once: true });
  }, [soundEnabled, hydratedRecap.top_track_audio_url, hydratedRecap.top_track_hook_sec]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) previewAudioRef.current.pause();
    };
  }, []);

  const periodLabel =
    PERIOD_OPTIONS.find((p) => p.key === period)?.label || period;

  const slides = useMemo(
    () => [
      {
        id: 'minutes',
        eyebrow: `${periodLabel} · Time Listened`,
        headline: `${hydratedRecap.total_minutes.toLocaleString()} minutes`,
        metric: null as string | null,
        accent: LAWAIH_TOKENS.accentPrimary,
        bg: 'linear-gradient(160deg, #103221 0%, #121212 65%)',
      },
      {
        id: 'scholar',
        eyebrow: `${periodLabel} · Top Voice`,
        headline: hydratedRecap.top_reciter_name || 'Your top reciter',
        metric: null as string | null,
        accent: '#FFFFFF',
        bg: 'linear-gradient(160deg, #1B2838 0%, #121212 65%)',
      },
      {
        id: 'track',
        eyebrow: `${periodLabel} · Most Replayed`,
        headline: hydratedRecap.top_surah_title || hydratedRecap.top_track_title || 'Surah Al-Kahf',
        metric: null as string | null,
        accent: '#FFFFFF',
        bg: 'linear-gradient(160deg, #2E2416 0%, #121212 65%)',
      },
      {
        id: 'streak',
        eyebrow: `${periodLabel} · Streak`,
        headline: `${hydratedRecap.longest_streak_days} ${hydratedRecap.longest_streak_days === 1 ? 'Day' : 'Days'}`,
        metric: 'Longest listening streak' as string | null,
        accent: LAWAIH_TOKENS.accentPrimary,
        bg: 'linear-gradient(160deg, #0E2F28 0%, #121212 65%)',
      },
      {
        id: 'identity',
        eyebrow: 'Listening Habit',
        headline: hydratedRecap.temporal_badge,
        metric: null as string | null,
        accent: '#FFFFFF',
        bg: 'linear-gradient(160deg, #1E242B 0%, #121212 65%)',
      },
      {
        id: 'share',
        eyebrow: `Taffarus ${periodLabel}`,
        headline: 'Share Recap',
        metric: `${hydratedRecap.total_minutes} min listened` as string | null,
        accent: LAWAIH_TOKENS.accentPrimary,
        bg: 'linear-gradient(160deg, #122E21 0%, #121212 65%)',
      },
    ],
    [hydratedRecap, periodLabel]
  );

  const activeSlide = slides[slideIdx] || slides[0];

  const handleExportPng = async () => {
    setExporting(true);
    try {
      const { dataUrl, blob } = await generateRecapStoryCard({
        periodLabel: `TAFFARUS ${periodLabel.toUpperCase()}`,
        headline: hydratedRecap.temporal_badge,
        metricValue: `${hydratedRecap.total_minutes} min`,
        metricLabel: hydratedRecap.top_reciter_name || 'Taffarus',
        secondaryLine: `${hydratedRecap.longest_streak_days}d streak · ${
          hydratedRecap.top_track_title || 'Daily Listening'
        }`,
        badgeTitle: hydratedRecap.temporal_badge,
        badgeSubtitle: hydratedRecap.temporal_badge_subtitle,
        artworkUrl: hydratedRecap.top_track_cover_url || hydratedRecap.top_reciter_avatar || null,
        accentHex: activeSlide.accent,
      });
      await downloadOrShareCardPng(
        dataUrl,
        blob,
        `lawaih-recap-${period}.png`,
        `My Taffarus ${periodLabel}: ${hydratedRecap.total_minutes} min`,
        'https://taffarus.com/recap'
      );
      showToast('Recap image saved');
    } finally {
      setExporting(false);
    }
  };

  if (Platform.OS !== 'web') return null;

  const fmtTotal = Math.max(
    1,
    hydratedRecap.format_minutes.quran +
      hydratedRecap.format_minutes.lecture +
      hydratedRecap.format_minutes.naat +
      hydratedRecap.format_minutes.book
  );

  return (
    <div style={{ minHeight: '100%', padding: '24px 20px 120px', maxWidth: 560, margin: '0 auto' }}>
      <audio ref={previewAudioRef} crossOrigin="anonymous" loop />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 18 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: active ? '#FFFFFF' : LAWAIH_TOKENS.bgCharcoal,
                  color: active ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label={soundEnabled ? 'Mute preview audio' : 'Play preview audio'}
          onClick={() => setSoundEnabled((v) => !v)}
          style={{
            width: 34,
            height: 34,
            borderRadius: '50%',
            border: 'none',
            backgroundColor: soundEnabled ? 'rgba(52, 136, 136,0.16)' : LAWAIH_TOKENS.bgCharcoal,
            color: soundEnabled ? ENCORE.accentGreen : '#B3B3B3',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name={soundEnabled ? 'volume-high' : 'volume-mute'} size={16} color="currentColor" />
        </button>
      </div>

      <div
        style={{
          background: activeSlide.bg,
          borderRadius: 16,
          padding: '22px 24px 24px',
          minHeight: 490,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          boxShadow: '0 24px 56px rgba(0,0,0,0.55)',
          transition: 'background 300ms ease',
        }}
      >
        <div style={{ display: 'flex', gap: 5, marginBottom: 24 }}>
          {slides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Slide ${idx + 1}`}
              onClick={() => setSlideIdx(idx)}
              style={{
                flex: 1,
                height: 3,
                borderRadius: 9999,
                border: 'none',
                padding: 0,
                backgroundColor: idx <= slideIdx ? '#FFFFFF' : 'rgba(255,255,255,0.2)',
                cursor: 'pointer',
              }}
            />
          ))}
        </div>

        {loading ? (
          <div style={{ color: ENCORE.textSecondary, fontSize: 14, textAlign: 'center', padding: 60 }}>
            Loading recap…
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 18 }}>
            <div style={{ color: ENCORE.textSecondary, fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              {activeSlide.eyebrow}
            </div>

            {activeSlide.id === 'scholar' && (
              <SmartArtwork
                uri={hydratedRecap.top_reciter_avatar || undefined}
                title={hydratedRecap.top_reciter_name || 'Scholar'}
                size={108}
                borderRadius={54}
              />
            )}

            {activeSlide.id === 'track' && (
              <SmartArtwork
                uri={hydratedRecap.top_track_cover_url || undefined}
                title={hydratedRecap.top_track_title || 'Track'}
                categoryHint="quran"
                size={108}
                borderRadius={10}
              />
            )}

            <h2 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 36, fontWeight: 800, lineHeight: 1.15, letterSpacing: '-0.02em', margin: 0 }}>
              {activeSlide.headline}
            </h2>

            {activeSlide.metric ? (
              <div style={{ color: activeSlide.accent, fontSize: 15, fontWeight: 600 }}>
                {activeSlide.metric}
              </div>
            ) : null}

            {activeSlide.id === 'minutes' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
                {[
                  { label: 'Quran', val: hydratedRecap.format_minutes.quran, color: LAWAIH_TOKENS.accentPrimary },
                  { label: 'Bayans', val: hydratedRecap.format_minutes.lecture, color: '#60A5FA' },
                  { label: 'Naats', val: hydratedRecap.format_minutes.naat, color: '#FBBF24' },
                  { label: 'Kutub', val: hydratedRecap.format_minutes.book, color: '#C084FC' },
                ].map((row) => (
                  <div key={row.label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: ENCORE.textSecondary, marginBottom: 4 }}>
                      <span>{row.label}</span>
                      <span style={{ color: LAWAIH_TOKENS.textPrimary, fontWeight: 700 }}>{row.val}m</span>
                    </div>
                    <div style={{ height: 5, borderRadius: 9999, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.max(3, Math.round((row.val / fmtTotal) * 100))}%`,
                          height: '100%',
                          backgroundColor: row.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeSlide.id === 'identity' && hydratedRecap.temporal_badge_subtitle ? (
              <p style={{ color: ENCORE.textSecondary, fontSize: 15, lineHeight: 1.5, margin: 0 }}>
                {hydratedRecap.temporal_badge_subtitle}
              </p>
            ) : null}

            {activeSlide.id === 'share' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportPng}
                  style={{
                    height: 40,
                    padding: '0 20px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentGreen,
                    color: LAWAIH_TOKENS.bgVoid,
                    fontSize: 13.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Ionicons name="share-outline" size={16} color="#000" />
                  {exporting ? 'Saving…' : 'Save Story'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/blend')}
                  style={{
                    height: 40,
                    padding: '0 18px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: 'rgba(255,255,255,0.1)',
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 13.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Start a Blend
                </button>
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 24 }}>
          <button
            type="button"
            disabled={slideIdx === 0}
            onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
            style={{
              height: 36,
              padding: '0 14px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.08)',
              color: slideIdx === 0 ? ENCORE.textSubdued : '#FFFFFF',
              fontSize: 13,
              fontWeight: 600,
              cursor: slideIdx === 0 ? 'default' : 'pointer',
            }}
          >
            Back
          </button>

          <button
            type="button"
            onClick={handleExportPng}
            disabled={exporting}
            style={{
              height: 36,
              padding: '0 14px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: 'transparent',
              color: '#B3B3B3',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Save image
          </button>

          <button
            type="button"
            onClick={() => setSlideIdx((i) => (i + 1) % slides.length)}
            style={{
              height: 36,
              padding: '0 18px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: '#FFFFFF',
              color: LAWAIH_TOKENS.bgVoid,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {slideIdx === slides.length - 1 ? 'Replay' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
};
