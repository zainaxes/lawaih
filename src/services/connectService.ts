/**
 * Taffarus Phase 4 — "Taffarus Connect" Cross-Device Handoff & Remote Control Client
 *
 * Connects to Cloudflare Durable Object (`UserConnectDO`) over WebSocket Hibernation API:
 *  - Auto-reconnect with exponential backoff + heartbeat & NTP clock offset
 *  - Atomic <200ms cross-device handoff (`transferPlayback` -> `pause_local` / `start_at_position`)
 *  - Remote control commands (`play`, `pause`, `next`, `prev`, `seek`, `volume`)
 *  - Cold-start cursor restore via `GET /api/connect/state`
 */

import { Platform } from 'react-native';
import { telemetryService } from './telemetryService';
import { getApiOrigin } from '../platform/detect';

export interface ConnectDevice {
  id: string;
  name: string;
  type: 'web' | 'android' | 'ios' | 'desktop';
  last_seen_ms: number;
}

export interface ConnectPlaybackSnapshot {
  active_device_id: string | null;
  devices: ConnectDevice[];
  track_id: string | null;
  track_meta?: Record<string, unknown> | null;
  position_ms: number;
  is_playing: boolean;
  playback_rate: number;
  queue_ids: string[];
  server_ts_ms: number;
}

export type RemoteCommandType = 'play' | 'pause' | 'next' | 'prev' | 'seek' | 'volume' | 'playback_rate';

export interface ConnectHandlers {
  onPauseLocal?: () => void;
  onStartAtPosition?: (payload: {
    track_id: string | null;
    track_meta?: Record<string, unknown> | null;
    position_ms: number;
    is_playing: boolean;
    playback_rate: number;
    queue_ids: string[];
  }) => void;
  onRemoteCommand?: (cmd: RemoteCommandType, value: unknown) => void;
}

const DEVICE_ID_KEY = 'lawaih_connect_device_id_v1';
const API_BASE = getApiOrigin();

function detectDeviceMeta(): { id: string; name: string; type: ConnectDevice['type'] } {
  let id = '';
  if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
    id = localStorage.getItem(DEVICE_ID_KEY) || '';
    if (!id) {
      id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
  } else {
    id = `dev_${Platform.OS}_${Math.random().toString(36).slice(2, 8)}`;
  }

  if (Platform.OS === 'android') return { id, name: 'Android Phone', type: 'android' };
  if (Platform.OS === 'ios') return { id, name: 'iPhone / iPad', type: 'ios' };

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isMobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua)
      ? 'Chrome'
      : /Safari/i.test(ua)
        ? 'Safari'
        : /Firefox/i.test(ua)
          ? 'Firefox'
          : 'Browser';
  return {
    id,
    name: `${browser} ${isMobile ? 'Mobile' : 'Desktop'}`,
    type: isMobile ? (/iPhone|iPad/i.test(ua) ? 'ios' : 'android') : 'web',
  };
}

type Listener = (snapshot: ConnectPlaybackSnapshot, connected: boolean) => void;

class LawaihConnectService {
  private ws: WebSocket | null = null;
  private device = detectDeviceMeta();
  private snapshot: ConnectPlaybackSnapshot = {
    active_device_id: null,
    devices: [],
    track_id: null,
    position_ms: 0,
    is_playing: false,
    playback_rate: 1.0,
    queue_ids: [],
    server_ts_ms: Date.now(),
  };
  private connected = false;
  private clockOffsetMs = 0;
  private backoffMs = 1500;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<Listener>();
  private handlers: ConnectHandlers = {};
  private started = false;

  public getDevice(): ConnectDevice {
    return { ...this.device, last_seen_ms: Date.now() };
  }

  public getSnapshot(): ConnectPlaybackSnapshot {
    return this.snapshot;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public isThisDeviceActive(): boolean {
    return !this.snapshot.active_device_id || this.snapshot.active_device_id === this.device.id;
  }

  public setHandlers(handlers: ConnectHandlers) {
    this.handlers = handlers;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot, this.connected);
    if (!this.started) {
      this.connect();
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    this.listeners.forEach((fn) => {
      try {
        fn(this.snapshot, this.connected);
      } catch {
        // ignore listener error
      }
    });
  }

  public connect() {
    if (Platform.OS !== 'web' || typeof WebSocket === 'undefined' || typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    this.started = true;
    const userId = telemetryService.getUserId();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/connect/ws?userId=${encodeURIComponent(
      userId
    )}&deviceId=${encodeURIComponent(this.device.id)}&deviceName=${encodeURIComponent(
      this.device.name
    )}&deviceType=${encodeURIComponent(this.device.type)}`;

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.backoffMs = 1500;
        this.emit();
        this.send({ type: 'clock_ping', client_sent_ms: Date.now() });
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.send({ type: 'clock_ping', client_sent_ms: Date.now() });
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data || '{}'));
          if (msg.type === 'clock_pong' && typeof msg.client_sent_ms === 'number' && typeof msg.server_ts_ms === 'number') {
            const recv = Date.now();
            const rtt = Math.max(0, recv - msg.client_sent_ms);
            this.clockOffsetMs = Math.round(msg.server_ts_ms + rtt / 2 - recv);
          } else if (msg.type === 'connect:state') {
            this.snapshot = {
              active_device_id: msg.active_device_id || null,
              devices: Array.isArray(msg.devices) ? msg.devices : [],
              track_id: msg.track_id || null,
              track_meta: msg.track_meta || null,
              position_ms: Number(msg.position_ms) || 0,
              is_playing: Boolean(msg.is_playing),
              playback_rate: Number(msg.playback_rate) || 1.0,
              queue_ids: Array.isArray(msg.queue_ids) ? msg.queue_ids : [],
              server_ts_ms: Number(msg.server_ts_ms) || Date.now(),
            };
            this.emit();
          } else if (msg.type === 'pause_local') {
            this.handlers.onPauseLocal?.();
          } else if (msg.type === 'start_at_position') {
            // Adjust for NTP clock drift + transit delay for <200ms seamless mid-ayah handoff
            const estimatedServerNow = Date.now() + this.clockOffsetMs;
            const transitMs = Math.max(0, estimatedServerNow - (Number(msg.server_ts_ms) || estimatedServerNow));
            const exactPosMs = msg.is_playing
              ? Math.round((Number(msg.position_ms) || 0) + transitMs * (Number(msg.playback_rate) || 1))
              : Math.round(Number(msg.position_ms) || 0);
            this.handlers.onStartAtPosition?.({
              track_id: msg.track_id || null,
              track_meta: msg.track_meta || null,
              position_ms: exactPosMs,
              is_playing: Boolean(msg.is_playing),
              playback_rate: Number(msg.playback_rate) || 1.0,
              queue_ids: Array.isArray(msg.queue_ids) ? msg.queue_ids : [],
            });
          } else if (msg.type === 'remote_command' && msg.command) {
            this.handlers.onRemoteCommand?.(msg.command as RemoteCommandType, msg.value);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        this.connected = false;
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.emit();
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {}
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delay = Math.min(30000, this.backoffMs);
    this.backoffMs = Math.min(30000, Math.round(this.backoffMs * 1.8));
    this.reconnectTimer = setTimeout(() => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        this.connect();
      }
    }, delay);
  }

  private send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {
        // ignore send errors
      }
    }
  }

  public reportPlaybackState(params: {
    trackId: string | null;
    trackMeta?: Record<string, unknown> | null;
    positionMs: number;
    isPlaying: boolean;
    playbackRate?: number;
    queueIds?: string[];
    claimActive?: boolean;
  }) {
    this.send({
      type: 'state_update',
      track_id: params.trackId,
      track_meta: params.trackMeta || null,
      position_ms: Math.max(0, Math.round(params.positionMs)),
      is_playing: params.isPlaying,
      playback_rate: params.playbackRate ?? 1.0,
      queue_ids: (params.queueIds || []).slice(0, 50),
      claim_active: params.claimActive ?? false,
    });
  }

  public transferPlayback(targetDeviceId?: string, autoPlay = true) {
    this.send({
      type: 'transfer_playback',
      target_device_id: targetDeviceId || this.device.id,
      auto_play: autoPlay,
    });
  }

  public sendRemoteCommand(command: RemoteCommandType, value?: unknown) {
    this.send({
      type: 'remote_command',
      command,
      value: value ?? null,
    });
  }

  public async fetchColdStartState(): Promise<ConnectPlaybackSnapshot | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    try {
      const userId = telemetryService.getUserId();
      const res = await fetch(`${API_BASE}/api/connect/state?userId=${encodeURIComponent(userId)}`);
      if (!res.ok) return null;
      const data = await res.json();
      return data?.state || null;
    } catch {
      return null;
    }
  }
}

export const connectService = new LawaihConnectService();
