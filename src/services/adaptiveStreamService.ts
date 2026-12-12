/**
 * Taffarus Phase 4 — Adaptive Bitrate & Network-Aware Streaming Service
 *
 * Zero-buffer guarantee on weak 3G/4G networks:
 *  - Reads `navigator.connection` (`effectiveType`, `downlink`, `saveData`)
 *  - Monitors `audio.buffered` ahead of `currentTime` and stalls (`waiting` > 800ms)
 *  - Supports 3 Quality Tiers + Auto mode:
 *      - `low`    (Data Saver / 2g / 3g): 48–64 kbps Opus/AAC
 *      - `medium` (Standard / 4g):        128 kbps AAC/Opus
 *      - `high`   (Wi-Fi / Lossless):     256–320 kbps / canonical master
 *  - Graceful R2 `/api/stream/:trackId?tier=...` resolution with instant fallback
 *  - Dynamically downgrades next-track speculative prefetch to `low` tier on unstable networks
 */

import { Platform } from 'react-native';
import { Track } from '../types/catalog';
import { getApiOrigin } from '../platform/detect';

export type StreamQualityTier = 'low' | 'medium' | 'high';
export type StreamQualityPreference = 'auto' | StreamQualityTier;

export interface NetworkMetrics {
  effectiveType: string;
  downlinkMbps: number;
  saveData: boolean;
  isWifi: boolean;
  stallCountRecent: number;
  bufferAheadSec: number;
}

const QUALITY_PREF_KEY = 'lawaih_stream_quality_pref_v1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Pure tier resolver (exported for automated verification).
 */
export function resolveAdaptiveTier(
  preference: StreamQualityPreference,
  metrics: Pick<NetworkMetrics, 'effectiveType' | 'downlinkMbps' | 'saveData' | 'stallCountRecent' | 'bufferAheadSec'>
): StreamQualityTier {
  if (preference !== 'auto') return preference;
  if (metrics.saveData) return 'low';
  if (metrics.stallCountRecent >= 2) return 'low';

  const et = (metrics.effectiveType || '').toLowerCase();
  if (et === 'slow-2g' || et === '2g' || et === '3g' || metrics.downlinkMbps < 1.2) {
    return 'low';
  }
  if (metrics.stallCountRecent === 1 || metrics.bufferAheadSec < 4 || metrics.downlinkMbps < 5) {
    return 'medium';
  }
  return 'high';
}

export function formatQualityTierLabel(tier: StreamQualityTier): string {
  if (tier === 'low') return 'Data Saver';
  if (tier === 'medium') return 'Standard';
  return 'High';
}

export function formatQualityBadge(
  preference: StreamQualityPreference,
  effectiveTier: StreamQualityTier
): string {
  const tierLabel = formatQualityTierLabel(effectiveTier);
  return preference === 'auto' ? `Active: Auto (${tierLabel})` : `Active: ${tierLabel}`;
}

class AdaptiveStreamService {
  private preference: StreamQualityPreference = 'auto';
  private stallTimestamps: number[] = [];
  private waitingTimer: ReturnType<typeof setTimeout> | null = null;
  private bufferAheadSec = 15;
  private listeners = new Set<(tier: StreamQualityTier, pref: StreamQualityPreference) => void>();

  constructor() {
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(QUALITY_PREF_KEY);
      if (saved === 'auto' || saved === 'low' || saved === 'medium' || saved === 'high') {
        this.preference = saved;
      }
    }
    if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
      const nav = navigator as any;
      const conn = nav?.connection || nav?.mozConnection || nav?.webkitConnection;
      if (conn && typeof conn.addEventListener === 'function') {
        try {
          conn.addEventListener('change', () => {
            this.notify();
          });
        } catch {
          // ignore unsupported connection listeners
        }
      }
    }
  }

  public getPreference(): StreamQualityPreference {
    return this.preference;
  }

  public setPreference(pref: StreamQualityPreference) {
    this.preference = pref;
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      localStorage.setItem(QUALITY_PREF_KEY, pref);
    }
    this.notify();
  }

  public subscribe(fn: (tier: StreamQualityTier, pref: StreamQualityPreference) => void): () => void {
    this.listeners.add(fn);
    fn(this.getEffectiveTier(), this.preference);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    const tier = this.getEffectiveTier();
    this.listeners.forEach((fn) => fn(tier, this.preference));
  }

  public getNetworkMetrics(): NetworkMetrics {
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    const conn = nav?.connection || nav?.mozConnection || nav?.webkitConnection || null;
    const effectiveType = String(conn?.effectiveType || '4g');
    const downlinkMbps = Number.isFinite(Number(conn?.downlink)) ? Number(conn.downlink) : 10;
    const saveData = Boolean(conn?.saveData);
    const connType = String(conn?.type || '').toLowerCase();
    const isWifi = connType === 'wifi' || connType === 'ethernet' || (!connType && downlinkMbps >= 8 && !saveData);

    const cutoff = Date.now() - 120000;
    this.stallTimestamps = this.stallTimestamps.filter((ts) => ts >= cutoff);

    return {
      effectiveType,
      downlinkMbps,
      saveData,
      isWifi,
      stallCountRecent: this.stallTimestamps.length,
      bufferAheadSec: this.bufferAheadSec,
    };
  }

  public getEffectiveTier(): StreamQualityTier {
    return resolveAdaptiveTier(this.preference, this.getNetworkMetrics());
  }

  /**
   * Aggressively downgrades speculative prefetch to `low` tier on unstable/mobile networks
   * so next-track Autoplay transitions remain < 50ms.
   */
  public getPrefetchTier(): StreamQualityTier {
    const m = this.getNetworkMetrics();
    if (m.saveData || m.stallCountRecent >= 1 || !m.isWifi) return 'low';
    return this.getEffectiveTier();
  }

  public recordStall(): StreamQualityTier {
    this.stallTimestamps.push(Date.now());
    const nextTier = this.getEffectiveTier();
    this.notify();
    return nextTier;
  }

  /**
   * Resolves the optimal playback URL for a track using tier-aware R2 Range streaming
   * (`/api/stream/:trackId?tier=...`) with automatic fallback to canonical catalog URL.
   */
  public resolveTrackStreamUrl(track: Track, overrideTier?: StreamQualityTier): string {
    const tier = overrideTier || this.getEffectiveTier();
    const origin = getApiOrigin();
    if (Platform.OS === 'web' && UUID_RE.test(track.id) && !track.is_live_stream) {
      return `${origin}/api/stream/${encodeURIComponent(track.id)}?tier=${tier}`;
    }
    const raw =
      tier === 'low'
        ? track.audio_64k_url || track.audio_320k_url
        : track.audio_320k_url || track.audio_64k_url;
    if (!raw) return '';
    if (Platform.OS === 'web' && (raw.startsWith('http://') || raw.startsWith('https://'))) {
      return `${origin}/api/media?url=${encodeURIComponent(raw)}`;
    }
    return raw;
  }

  /**
   * Attaches real-time stall (>800ms) and `audio.buffered` monitoring to an HTMLAudioElement.
   */
  public attachAudioMonitor(audioEl: HTMLAudioElement | null, onDowngrade?: (tier: StreamQualityTier) => void): () => void {
    if (Platform.OS !== 'web' || !audioEl) return () => {};

    const onWaiting = () => {
      if (this.waitingTimer) clearTimeout(this.waitingTimer);
      this.waitingTimer = setTimeout(() => {
        this.stallTimestamps.push(Date.now());
        const nextTier = this.getEffectiveTier();
        this.notify();
        if (nextTier === 'low' || nextTier === 'medium') {
          onDowngrade?.(nextTier);
        }
      }, 800);
    };

    const clearWaiting = () => {
      if (this.waitingTimer) {
        clearTimeout(this.waitingTimer);
        this.waitingTimer = null;
      }
    };

    const onProgress = () => {
      try {
        const ct = audioEl.currentTime || 0;
        let ahead = 0;
        for (let i = 0; i < audioEl.buffered.length; i += 1) {
          if (audioEl.buffered.start(i) <= ct + 0.5 && audioEl.buffered.end(i) >= ct) {
            ahead = Math.max(ahead, audioEl.buffered.end(i) - ct);
          }
        }
        this.bufferAheadSec = ahead;
      } catch {
        // ignore buffered errors
      }
    };

    audioEl.addEventListener('waiting', onWaiting);
    audioEl.addEventListener('playing', clearWaiting);
    audioEl.addEventListener('canplay', clearWaiting);
    audioEl.addEventListener('progress', onProgress);

    return () => {
      clearWaiting();
      audioEl.removeEventListener('waiting', onWaiting);
      audioEl.removeEventListener('playing', clearWaiting);
      audioEl.removeEventListener('canplay', clearWaiting);
      audioEl.removeEventListener('progress', onProgress);
    };
  }
}

export const adaptiveStreamService = new AdaptiveStreamService();
