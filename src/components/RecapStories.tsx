/**
 * Lawaih Phase 3 — "Lawaih Reflection Recap" (Monthly, Ramadan & Annual Wrapped)
 *
 * 6 GPU-animated swipeable/tappable story cards:
 *  1. Total Minutes Listened + Format Split (Quran / Lectures / Naats / Kutub)
 *  2. Top Reciter / Scholar
 *  3. Signature Surah / Reflection (with background audio snippet from `hook_start_sec`)
 *  4. Longest Listening Streak
 *  5. Temporal Identity Badge (e.g. "Fajr Tilawat Regular", "Friday Al-Kahf Keeper")
 *  6. Shareable Recap Summary Card with 1-tap 1080×1920 PNG Story Export
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { SmartArtwork } from './SmartArtwork';
import { fetchUserRecap, RecapSnapshotData } from '../services/phase3Service';
import {
  downloadOrShareCardPng,
  generateRecapStoryCard,
} from '../services/shareCardGenerator';

interface RecapStoriesProps {
  initialPeriod?: string;
  onNavigate: (path: string) => void;
}

const PERIOD_OPTIONS = [
  { key: 'monthly', label: 'This Month' },
  { key: 'ramadan', label: 'Ramadan Recap' },
  { key: 'annual', label: 'Annual Recap' },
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

  // Enrich with local listening history if user hasn't accumulated server events yet
  const hydratedRecap = useMemo<RecapSnapshotData>(() => {
    const base: RecapSnapshotData = recap || {
      user_id: 'local',
      period_key: period,
      total_minutes: 0,
      format_minutes: { quran: 0, lecture: 0, naat: 0, book: 0 },
      temporal_badge: 'Daily Seeker of Light',
      temporal_badge_subtitle: 'Weaving Quran and authentic Sunni knowledge into your day',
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

  // Background audio snippet playback starting from `top_track_hook_sec`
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
    PERIOD_OPTIONS.find((p) => p.key === period)?.label || period.toUpperCase();

  const slides = useMemo(
    () => [
      {
        id: 'minutes',
        eyebrow: `${periodLabel} · Time in Reflection`,
        headline: 'Minutes spent with authentic Islamic audio',
        metric: `${hydratedRecap.total_minutes.toLocaleString()} min`,
        accent: '#1ED760',
        bg: 'linear-gradient(155deg, #0E3A25 0%, #101614 65%, #070908 100%)',
      },
      {
        id: 'scholar',
        eyebrow: `${periodLabel} · Your Guiding Voice`,
        headline: hydratedRecap.top_reciter_name || 'Verified Ahl-us-Sunnah Voices',
        metric: 'Top Scholar',
        accent: '#3D91F4',
        bg: 'linear-gradient(155deg, #102A49 0%, #10141B 65%, #07090D 100%)',
      },
      {
        id: 'track',
        eyebrow: `${periodLabel} · Signature Reflection`,
        headline: hydratedRecap.top_surah_title || hydratedRecap.top_track_title || 'Surah Al-Kahf & Calm Tilawat',
        metric: hydratedRecap.top_track_hook_sec ? `Hook @ ${hydratedRecap.top_track_hook_sec}s` : 'Most Replayed',
        accent: '#F59E0B',
        bg: 'linear-gradient(155deg, #3A290D 0%, #16130E 65%, #090806 100%)',
      },
      {
        id: 'streak',
        eyebrow: `${periodLabel} · Consistency & Barakah`,
        headline: 'Longest consecutive listening streak',
        metric: `${hydratedRecap.longest_streak_days} ${hydratedRecap.longest_streak_days === 1 ? 'Day' : 'Days'}`,
        accent: '#10B981',
        bg: 'linear-gradient(155deg, #0D372E 0%, #0F1715 65%, #070A09 100%)',
      },
      {
        id: 'identity',
        eyebrow: 'Temporal Listening Identity',
        headline: hydratedRecap.temporal_badge,
        metric: 'Badge Unlocked',
        accent: '#1ED760',
        bg: 'linear-gradient(155deg, #173B26 0%, #14191F 65%, #080A0C 100%)',
      },
      {
        id: 'share',
        eyebrow: `Lawaih ${periodLabel}`,
        headline: 'Share your Reflection Recap Story',
        metric: `${hydratedRecap.total_minutes}m`,
        accent: '#1ED760',
        bg: 'linear-gradient(155deg, #0F3424 0%, #121212 70%, #050505 100%)',
      },
    ],
    [hydratedRecap, periodLabel]
  );

  const activeSlide = slides[slideIdx] || slides[0];

  const handleExportPng = async () => {
    setExporting(true);
    try {
      const { dataUrl, blob } = await generateRecapStoryCard({
        periodLabel: `LAWAIH ${periodLabel.toUpperCase()}`,
        headline: hydratedRecap.temporal_badge,
        metricValue: `${hydratedRecap.total_minutes} min`,
        metricLabel: `Top Voice: ${hydratedRecap.top_reciter_name || 'Ahl-us-Sunnah Catalog'}`,
        secondaryLine: `Streak: ${hydratedRecap.longest_streak_days} days · ${
          hydratedRecap.top_track_title || 'Daily Quran & Reflections'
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
        `My Lawaih ${periodLabel}: ${hydratedRecap.total_minutes} mins · ${hydratedRecap.temporal_badge}`,
        'https://lawaih.zainaxes.com/recap'
      );
      showToast('Recap Story PNG saved & ready to share');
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
    <div style={{ minHeight: '100%', padding: '24px 20px 120px', maxWidth: 680, margin: '0 auto' }}>
      <audio ref={previewAudioRef} crossOrigin="anonymous" loop />

      {/* Period Switcher + Sound Toggle */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 18 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                style={{
                  height: 34,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: active ? ENCORE.accentGreen : ENCORE.bgElevated,
                  color: active ? '#000000' : '#FFFFFF',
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
          onClick={() => setSoundEnabled((v) => !v)}
          style={{
            height: 34,
            padding: '0 14px',
            borderRadius: 9999,
            border: `1px solid ${ENCORE.borderSubtle}`,
            backgroundColor: soundEnabled ? 'rgba(30,215,96,0.16)' : '#181818',
            color: soundEnabled ? ENCORE.accentGreen : '#FFFFFF',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Ionicons name={soundEnabled ? 'volume-high' : 'volume-mute'} size={15} color={soundEnabled ? ENCORE.accentGreen : '#FFF'} />
          {soundEnabled ? 'Hook Audio On' : 'Preview Audio'}
        </button>
      </div>

      {/* Story Card Container */}
      <div
        style={{
          background: activeSlide.bg,
          borderRadius: 22,
          padding: '22px 24px 26px',
          minHeight: 540,
          border: `1px solid ${ENCORE.borderSubtle}`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          position: 'relative',
          boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
          transition: 'background 350ms ease',
        }}
      >
        {/* Top Story Progress Bars */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 22 }}>
          {slides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Slide ${idx + 1}`}
              onClick={() => setSlideIdx(idx)}
              style={{
                flex: 1,
                height: 4,
                borderRadius: 9999,
                border: 'none',
                padding: 0,
                backgroundColor: idx <= slideIdx ? activeSlide.accent : 'rgba(255,255,255,0.2)',
                cursor: 'pointer',
              }}
            />
          ))}
        </div>

        {/* Center Slide Content */}
        {loading ? (
          <div style={{ color: ENCORE.textSecondary, fontSize: 15, textAlign: 'center', padding: 60 }}>
            Preparing your {periodLabel}…
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 18 }}>
            <div style={{ color: activeSlide.accent, fontSize: 12.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              {activeSlide.eyebrow}
            </div>

            {activeSlide.id === 'scholar' && (
              <SmartArtwork
                uri={hydratedRecap.top_reciter_avatar || undefined}
                title={hydratedRecap.top_reciter_name || 'Scholar'}
                size={112}
                borderRadius={56}
              />
            )}

            {activeSlide.id === 'track' && (
              <SmartArtwork
                uri={hydratedRecap.top_track_cover_url || undefined}
                title={hydratedRecap.top_track_title || 'Surah'}
                categoryHint="quran"
                size={112}
                borderRadius={12}
              />
            )}

            <h2 style={{ color: '#FFFFFF', fontSize: 32, fontWeight: 800, lineHeight: 1.2, margin: 0 }}>
              {activeSlide.headline}
            </h2>

            <div style={{ color: activeSlide.accent, fontSize: 48, fontWeight: 900, lineHeight: 1.05 }}>
              {activeSlide.metric}
            </div>

            {activeSlide.id === 'minutes' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
                {[
                  { label: 'Quran Tilawat', val: hydratedRecap.format_minutes.quran, color: '#1ED760' },
                  { label: 'Bayans & Tafsir', val: hydratedRecap.format_minutes.lecture, color: '#3D91F4' },
                  { label: 'Naat & Nasheed', val: hydratedRecap.format_minutes.naat, color: '#F59E0B' },
                  { label: 'Sunni Kutub', val: hydratedRecap.format_minutes.book, color: '#A855F7' },
                ].map((row) => (
                  <div key={row.label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: ENCORE.textSecondary, marginBottom: 4 }}>
                      <span>{row.label}</span>
                      <span style={{ color: '#FFFFFF', fontWeight: 700 }}>{row.val} min</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 9999, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.max(4, Math.round((row.val / fmtTotal) * 100))}%`,
                          height: '100%',
                          backgroundColor: row.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeSlide.id === 'identity' && (
              <p style={{ color: '#D7E5DC', fontSize: 16, lineHeight: 1.6, margin: 0 }}>
                {hydratedRecap.temporal_badge_subtitle}
              </p>
            )}

            {activeSlide.id === 'share' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <p style={{ color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.6, margin: 0 }}>
                  Export a crisp 1080×1920 PNG Story card for WhatsApp Status or Instagram Stories — zero ads, 100% free Ahl-us-Sunnah listening.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={handleExportPng}
                    style={{
                      height: 44,
                      padding: '0 22px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: ENCORE.accentGreen,
                      color: '#000000',
                      fontSize: 14,
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <Ionicons name="share-outline" size={18} color="#000" />
                    {exporting ? 'Rendering Story PNG…' : 'Export 9:16 Story PNG'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/blend')}
                    style={{
                      height: 44,
                      padding: '0 18px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: '#181818',
                      color: '#FFFFFF',
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Blend with a Friend
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Bottom Prev / Next Controls */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 24 }}>
          <button
            type="button"
            disabled={slideIdx === 0}
            onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
            style={{
              height: 38,
              padding: '0 16px',
              borderRadius: 9999,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: 'rgba(255,255,255,0.06)',
              color: slideIdx === 0 ? ENCORE.textSubdued : '#FFFFFF',
              fontSize: 13,
              fontWeight: 700,
              cursor: slideIdx === 0 ? 'default' : 'pointer',
            }}
          >
            ← Back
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
              backgroundColor: 'rgba(255,255,255,0.1)',
              color: '#FFFFFF',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Save PNG
          </button>

          <button
            type="button"
            onClick={() => setSlideIdx((i) => (i + 1) % slides.length)}
            style={{
              height: 38,
              padding: '0 18px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: '#FFFFFF',
              color: '#000000',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {slideIdx === slides.length - 1 ? 'Replay ↺' : 'Next →'}
          </button>
        </div>
      </div>
    </div>
  );
};
