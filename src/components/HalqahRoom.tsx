/**
 * Taffarus Phase 3 — "Halqah" Real-Time Synced Listening Rooms
 *
 * Powered by Cloudflare Durable Objects (`HalqahRoomDO`) over WebSockets:
 *  - Sub-150ms NTP-style clock-drift playback sync across host & guests
 *  - Zero-friction guest join via `/halqah/<code>` (plays immediately; soft prompt at 60s)
 *  - Friday Surah Al-Kahf, Night Surah Al-Mulk, Seerah Circle & Naat Mehfil room templates
 *  - Host-only vs. Collaborative queue toggle
 *  - Silent emoji/dua reactions (`🤲`, `💚`, `✨`, `📿`, `🤍`) — zero chat spam
 *  - Built-in Synced Mushaf drawer so every listener follows the exact Ayah together
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, Z_INDEX } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { Track } from '../types/catalog';
import { SmartArtwork } from './SmartArtwork';
import { SyncedMushafSheet } from './SyncedMushafSheet';
import { audioPhysics } from '../services/audioPhysics';
import {
  buildHalqahWsUrl,
  createHalqahRoom,
  getPhase3UserId,
  HalqahRoomState,
  HalqahTemplateType,
  HalqahTrackSummary,
  reportHalqahCoListen,
  trackToHalqahSummary,
} from '../services/phase3Service';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface HalqahRoomProps {
  roomCode?: string;
  onNavigate: (path: string) => void;
}

interface FloatingReaction {
  id: string;
  emoji: string;
  from: string;
  offsetPct: number;
}

const REACTION_OPTIONS: Array<{ key: string; emoji: string; label: string }> = [
  { key: 'dua', emoji: '🤲', label: 'Dua' },
  { key: 'heart', emoji: '💚', label: 'Heart' },
  { key: 'subhanallah', emoji: '✨', label: 'SubhanAllah' },
  { key: 'alhamdulillah', emoji: '📿', label: 'Alhamdulillah' },
  { key: 'ameen', emoji: '🤍', label: 'Ameen' },
];
const REACTION_EMOJI_MAP: Record<string, string> = Object.fromEntries(
  REACTION_OPTIONS.map((r) => [r.key, r.emoji])
);

const ROOM_TEMPLATES: Array<{
  id: HalqahTemplateType;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string;
}> = [
  {
    id: 'friday_kahf',
    title: 'Friday Surah Al-Kahf',
    subtitle: 'Pre-loaded Jumu’ah recitation room with Synced Mushaf',
    icon: 'sunny-outline',
    accent: LAWAIH_TOKENS.accentPrimary,
  },
  {
    id: 'tahajjud_mulk',
    title: 'Night Surah Al-Mulk',
    subtitle: 'Tranquil evening recitation for family before sleep',
    icon: 'moon-outline',
    accent: '#3D91F4',
  },
  {
    id: 'seerah_circle',
    title: 'Seerah & Bayan Circle',
    subtitle: 'Listen to authentic Ahl-us-Sunnah discourses together',
    icon: 'mic-outline',
    accent: ENCORE.accentWarm,
  },
  {
    id: 'naat_mehfil',
    title: 'Mehfil-e-Naat & Durood',
    subtitle: 'Pure vocals-only Naat Sharif & Salam gathering',
    icon: 'heart-outline',
    accent: '#EC4899',
  },
];

function computeAuthoritativePositionMs(
  state: Pick<HalqahRoomState, 'playback_state' | 'position_ms' | 'server_timestamp_ms'>,
  estimatedServerNowMs: number
): number {
  const base = Math.max(0, Number(state.position_ms) || 0);
  if (state.playback_state !== 'playing') return base;
  const elapsed = Math.max(0, estimatedServerNowMs - (Number(state.server_timestamp_ms) || estimatedServerNowMs));
  return Math.round(base + elapsed);
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const HalqahRoom: React.FC<HalqahRoomProps> = ({ roomCode, onNavigate }) => {
  const { catalog, playback, showToast, openOnboarding } = useLawaih();
  const userId = useMemo(() => getPhase3UserId(), []);

  const [displayName, setDisplayName] = useState<string>(() => {
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      return localStorage.getItem('lawaih_halqah_name') || 'Listener';
    }
    return 'Listener';
  });
  const [creatingTemplate, setCreatingTemplate] = useState<HalqahTemplateType | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [queueModeChoice, setQueueModeChoice] = useState<'host_only' | 'collaborative'>('host_only');

  // Live room state (server-authoritative from HalqahRoomDO)
  const [roomState, setRoomState] = useState<HalqahRoomState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'connecting' | 'connected' | 'reconnecting'>('idle');
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [syncDriftMs, setSyncDriftMs] = useState<number>(0);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(false);
  const [localPositionMs, setLocalPositionMs] = useState<number>(0);
  const [localDurationMs, setLocalDurationMs] = useState<number>(0);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [showMushaf, setShowMushaf] = useState<boolean>(false);
  const [queuePickerOpen, setQueuePickerOpen] = useState<boolean>(false);
  const [queueSearch, setQueueSearch] = useState<string>('');
  const [guestSoftPromptVisible, setGuestSoftPromptVisible] = useState<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const clockOffsetRef = useRef<number>(0);
  const roomStateRef = useRef<HalqahRoomState | null>(null);
  const playedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    roomStateRef.current = roomState;
  }, [roomState]);

  const isHost = Boolean(roomState && roomState.host_id === userId);
  const canEnqueue = Boolean(isHost || roomState?.queue_mode === 'collaborative');

  const resolvedTrack = useMemo<Track | null>(() => {
    const meta = roomState?.track_meta;
    if (!meta) return null;
    const fromCat = (catalog?.tracks || []).find((t) => t.id === meta.id);
    if (fromCat) return fromCat;
    return {
      id: meta.id,
      title: meta.title,
      audio_320k_url: meta.audio_url || '',
      audio_64k_url: meta.audio_url || '',
      cover_url: meta.cover_url || undefined,
      duration_sec: meta.duration_sec || 300,
      surah_number: meta.surah_number ?? undefined,
      quran_com_reciter_id: meta.quran_com_reciter_id ?? undefined,
      reciter: {
        id: 'halqah',
        name: meta.reciter_name || 'Verified Qari',
        slug: 'scholar',
      },
      category: {
        id: 'halqah-cat',
        name: meta.category_slug || 'Quran',
        slug: meta.category_slug || 'quran',
      },
    } as Track;
  }, [roomState?.track_meta, catalog?.tracks]);

  // Report co-listening edges into `item_cooccurrence` when 2+ tracks play in the same Halqah
  useEffect(() => {
    const tid = roomState?.track_id;
    if (!roomCode || !tid) return;
    playedIdsRef.current.add(tid);
    if (playedIdsRef.current.size >= 2) {
      void reportHalqahCoListen(roomCode, Array.from(playedIdsRef.current));
    }
  }, [roomCode, roomState?.track_id]);

  // 60-second soft prompt for guest listeners (never blocks audio playback)
  useEffect(() => {
    if (!roomCode || isHost) return;
    if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return;
    const alreadyOnboarded = Boolean(localStorage.getItem('lawaih_onboarding_complete_v1'));
    if (alreadyOnboarded) return;
    const timer = window.setTimeout(() => {
      setGuestSoftPromptVisible(true);
    }, 60000);
    return () => window.clearTimeout(timer);
  }, [roomCode, isHost]);

  // Sync HTMLAudioElement with server-authoritative clock (<150ms drift correction)
  const syncAudioElementToState = useCallback(
    (state: HalqahRoomState, forceSeek = false) => {
      const el = audioRef.current;
      if (!el || !state.track_meta?.audio_url) return;

      const rawUrl = state.track_meta.audio_url;
      const playableUrl =
        rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
          ? `/api/media?url=${encodeURIComponent(rawUrl)}`
          : rawUrl;

      if (el.dataset.trackId !== state.track_meta.id) {
        el.dataset.trackId = state.track_meta.id;
        el.src = playableUrl;
        el.load();
        if (resolvedTrack) {
          audioPhysics.applyLoudnessNormalization(el, resolvedTrack, 1, false);
        }
      }

      const estimatedServerNow = Date.now() + clockOffsetRef.current;
      const targetMs = computeAuthoritativePositionMs(state, estimatedServerNow);
      const currentMs = Math.round((el.currentTime || 0) * 1000);
      const drift = Math.abs(targetMs - currentMs);
      setSyncDriftMs(drift);

      if (forceSeek || drift > 150) {
        try {
          el.currentTime = Math.max(0, targetMs / 1000);
        } catch {
          // Wait until metadata loaded
        }
      }

      if (state.playback_state === 'playing') {
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => setAudioUnlocked(true)).catch(() => setAudioUnlocked(false));
        }
      } else {
        el.pause();
      }
    },
    [resolvedTrack]
  );

  // Connect to Cloudflare Durable Object WebSocket when roomCode is active
  useEffect(() => {
    if (!roomCode || Platform.OS !== 'web' || typeof WebSocket === 'undefined') return;

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let pingInterval: number | null = null;

    const connect = () => {
      if (cancelled) return;
      setConnectionStatus((prev) => (prev === 'idle' ? 'connecting' : 'reconnecting'));
      const wsUrl = buildHalqahWsUrl(roomCode, userId, displayName);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setConnectionStatus('connected');
        // Initial NTP clock sync handshake
        ws.send(JSON.stringify({ type: 'clock_ping', client_sent_ms: Date.now() }));
        pingInterval = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'clock_ping', client_sent_ms: Date.now() }));
          }
        }, 12000);
      };

      ws.onmessage = (evt) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(String(evt.data || '{}'));
          if (msg.type === 'clock_pong' && typeof msg.client_sent_ms === 'number' && typeof msg.server_now_ms === 'number') {
            const clientRecvMs = Date.now();
            const rtt = Math.max(0, clientRecvMs - msg.client_sent_ms);
            const offset = Math.round(msg.server_now_ms + rtt / 2 - clientRecvMs);
            clockOffsetRef.current = offset;
            setClockOffsetMs(offset);
            if (roomStateRef.current) {
              syncAudioElementToState(roomStateRef.current, false);
            }
          } else if (msg.type === 'room:state') {
            const nextState: HalqahRoomState = {
              room_code: msg.room_code || roomCode,
              title: msg.title || 'Taffarus Halqah',
              template_type: msg.template_type || 'custom',
              host_id: msg.host_id || '',
              host_name: msg.host_name || 'Host',
              queue_mode: msg.queue_mode === 'collaborative' ? 'collaborative' : 'host_only',
              track_id: msg.track_id || null,
              track_meta: msg.track_meta || null,
              playback_state: msg.playback_state === 'playing' ? 'playing' : 'paused',
              position_ms: Number(msg.position_ms) || 0,
              server_timestamp_ms: Number(msg.server_timestamp_ms) || Date.now(),
              queue: Array.isArray(msg.queue) ? msg.queue : [],
              listener_count: Number(msg.listener_count) || 1,
            };
            setRoomState(nextState);
            syncAudioElementToState(nextState, false);
          } else if (msg.type === 'room:presence' && typeof msg.listener_count === 'number') {
            setRoomState((prev) =>
              prev ? { ...prev, listener_count: msg.listener_count } : prev
            );
          } else if (msg.type === 'room:reaction' && msg.reaction) {
            const emoji = REACTION_EMOJI_MAP[String(msg.reaction)] || '🤲';
            const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const offsetPct = 15 + Math.floor(Math.random() * 70);
            setReactions((prev) => [
              ...prev.slice(-12),
              { id, emoji, from: msg.sender_name || '', offsetPct },
            ]);
            window.setTimeout(() => {
              setReactions((prev) => prev.filter((r) => r.id !== id));
            }, 2600);
          } else if (msg.type === 'room:error' && msg.message) {
            showToast(msg.message);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (pingInterval) window.clearInterval(pingInterval);
        if (!cancelled) {
          setConnectionStatus('reconnecting');
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (pingInterval) window.clearInterval(pingInterval);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, [roomCode, userId, displayName, showToast, syncAudioElementToState]);

  // Smooth local progress ticker & continuous <150ms drift watchdog
  useEffect(() => {
    if (!roomCode || Platform.OS !== 'web') return;
    const id = window.setInterval(() => {
      const el = audioRef.current;
      const state = roomStateRef.current;
      if (el) {
        setLocalPositionMs(Math.round((el.currentTime || 0) * 1000));
        if (Number.isFinite(el.duration) && el.duration > 0) {
          setLocalDurationMs(Math.round(el.duration * 1000));
        }
      }
      if (el && state && state.playback_state === 'playing' && !el.paused) {
        const expected = computeAuthoritativePositionMs(state, Date.now() + clockOffsetRef.current);
        const drift = Math.abs(expected - Math.round((el.currentTime || 0) * 1000));
        setSyncDriftMs(drift);
        if (drift > 220) {
          try {
            el.currentTime = expected / 1000;
          } catch {}
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [roomCode]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const handleCreateRoom = async (templateType: HalqahTemplateType, customTrack?: Track | null) => {
    setCreatingTemplate(templateType);
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      localStorage.setItem('lawaih_halqah_name', displayName.trim() || 'Host');
    }
    const res = await createHalqahRoom({
      hostName: displayName.trim() || 'Host',
      templateType,
      queueMode: queueModeChoice,
      track: customTrack ?? (templateType === 'custom' ? playback.currentTrack : null),
    });
    setCreatingTemplate(null);
    if (res.ok && res.room_code) {
      showToast('Halqah room created — share the link to listen together');
      onNavigate(`/halqah/${encodeURIComponent(res.room_code)}`);
    } else {
      showToast(res.error || 'Could not create Halqah room');
    }
  };

  const handleCopyInvite = async () => {
    if (!roomCode || typeof navigator === 'undefined') return;
    const url = `https://taffarus.com/halqah/${encodeURIComponent(roomCode)}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    showToast('Halqah invite link copied');
  };

  const handleTogglePlayPause = () => {
    if (!isHost || !roomState) return;
    const el = audioRef.current;
    const posMs = el ? Math.round((el.currentTime || 0) * 1000) : roomState.position_ms;
    sendWs({
      type: 'host:playback',
      playback_state: roomState.playback_state === 'playing' ? 'paused' : 'playing',
      position_ms: posMs,
    });
  };

  const handleSeek = (nextMs: number) => {
    if (!isHost || !roomState) return;
    sendWs({
      type: 'host:playback',
      playback_state: roomState.playback_state,
      position_ms: Math.max(0, Math.round(nextMs)),
    });
  };

  const handleEnqueueTrack = (t: Track) => {
    const summary: HalqahTrackSummary = trackToHalqahSummary(t);
    if (isHost && !roomState?.track_meta) {
      sendWs({ type: 'host:set_track', track: summary, position_ms: 0, auto_play: true });
    } else {
      sendWs({ type: 'queue:add', track: summary });
    }
    showToast(`Added "${t.title}" to Halqah queue`);
    setQueuePickerOpen(false);
  };

  const filteredCatalogTracks = useMemo(() => {
    const all = (catalog?.tracks || []).filter((t) => !t.is_live_stream);
    const q = queueSearch.trim().toLowerCase();
    if (!q) return all.slice(0, 24);
    return all
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.reciter?.name || '').toLowerCase().includes(q) ||
          (t.category?.slug || '').toLowerCase().includes(q)
      )
      .slice(0, 24);
  }, [catalog?.tracks, queueSearch]);

  if (Platform.OS !== 'web') return null;

  // -------------------------------------------------------------------------
  // LOBBY VIEW (/halqah without a room code)
  // -------------------------------------------------------------------------
  if (!roomCode) {
    return (
      <div style={{ minHeight: '100%', padding: '28px 24px 120px', maxWidth: 980, margin: '0 auto' }}>
        <div
          style={{
            background: 'linear-gradient(135deg, #102B1F 0%, #121212 65%)',
            borderRadius: 16,
            padding: 28,
            border: `1px solid ${ENCORE.borderSubtle}`,
            marginBottom: 24,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <span
              style={{
                backgroundColor: 'rgba(52, 136, 136,0.16)',
                color: ENCORE.accentGreen,
                padding: '4px 10px',
                borderRadius: 9999,
                fontSize: 11.5,
                fontWeight: 800,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
              }}
            >
              Live Synced Circles
            </span>
            <span style={{ color: ENCORE.textSecondary, fontSize: 12.5 }}>
              Sub-150ms WebSocket Clock Sync · Zero Login Required
            </span>
          </div>
          <h1 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 32, fontWeight: 800, margin: '0 0 10px' }}>
            Taffarus Halqah
          </h1>
          <p style={{ color: ENCORE.textSecondary, fontSize: 15, lineHeight: 1.6, maxWidth: 680, margin: '0 0 22px' }}>
            Listen to Surah Al-Kahf on Fridays, Quran Tilawat, Bayans, or Naat Sharif in perfect lockstep with family and friends anywhere in the world.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your display name"
              style={{
                height: 42,
                padding: '0 14px',
                borderRadius: 8,
                border: `1px solid ${ENCORE.borderSubtle}`,
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 14,
                minWidth: 190,
              }}
            />

            <button
              type="button"
              onClick={() =>
                setQueueModeChoice((m) => (m === 'host_only' ? 'collaborative' : 'host_only'))
              }
              style={{
                height: 42,
                padding: '0 14px',
                borderRadius: 8,
                border: `1px solid ${ENCORE.borderSubtle}`,
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Queue: {queueModeChoice === 'host_only' ? 'Host Only' : 'Collaborative'}
            </button>

            <button
              type="button"
              disabled={creatingTemplate !== null}
              onClick={() => handleCreateRoom('custom', playback.currentTrack)}
              style={{
                height: 42,
                padding: '0 22px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: LAWAIH_TOKENS.bgVoid,
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Ionicons name="radio" size={18} color="#000" />
              {creatingTemplate === 'custom'
                ? 'Creating Room...'
                : playback.currentTrack
                  ? 'Start Halqah with Now Playing'
                  : 'Start Live Halqah'}
            </button>
          </div>
        </div>

        {/* Join an existing Halqah by code */}
        <div
          style={{
            backgroundColor: ENCORE.bgCardSolid,
            borderRadius: 12,
            padding: 18,
            border: `1px solid ${ENCORE.borderSubtle}`,
            marginBottom: 28,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <Ionicons name="enter-outline" size={20} color={ENCORE.accentGreen} />
          <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 14, fontWeight: 700 }}>Have a Halqah code?</span>
          <input
            type="text"
            value={joinCodeInput}
            onChange={(e) => setJoinCodeInput(e.target.value)}
            placeholder="Paste code or link (e.g. a7k2p9x)"
            style={{
              flex: 1,
              minWidth: 200,
              height: 38,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: LAWAIH_TOKENS.bgBase,
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 13.5,
            }}
          />
          <button
            type="button"
            onClick={() => {
              const cleaned = joinCodeInput
                .trim()
                .replace(/^.*\/halqah\//i, '')
                .replace(/[^a-zA-Z0-9_-]/g, '');
              if (!cleaned) {
                showToast('Enter a valid Halqah room code');
                return;
              }
              onNavigate(`/halqah/${encodeURIComponent(cleaned)}`);
            }}
            style={{
              height: 38,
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
            Join Room
          </button>
        </div>

        {/* Curated Room Templates (Friday Surah Al-Kahf, Night Al-Mulk, etc.) */}
        <h2 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 20, fontWeight: 700, margin: '0 0 14px' }}>
          Instant Spiritual Circle Templates
        </h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: 14,
          }}
        >
          {ROOM_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              disabled={creatingTemplate !== null}
              onClick={() => handleCreateRoom(tpl.id)}
              style={{
                textAlign: 'left',
                padding: 18,
                borderRadius: 12,
                backgroundColor: ENCORE.bgCardSolid,
                border: `1px solid ${ENCORE.borderSubtle}`,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  backgroundColor: `${tpl.accent}22`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name={tpl.icon} size={22} color={tpl.accent} />
              </div>
              <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 16, fontWeight: 700 }}>{tpl.title}</div>
              <div style={{ color: ENCORE.textSecondary, fontSize: 13, lineHeight: 1.5 }}>{tpl.subtitle}</div>
              <div style={{ marginTop: 'auto', color: tpl.accent, fontSize: 12.5, fontWeight: 700 }}>
                {creatingTemplate === tpl.id ? 'Starting room…' : 'Launch Circle →'}
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // ACTIVE LIVE ROOM VIEW (/halqah/:code)
  // -------------------------------------------------------------------------
  const effectiveDurationMs =
    localDurationMs || ((roomState?.track_meta?.duration_sec || 300) * 1000);
  const progressPct =
    effectiveDurationMs > 0 ? Math.min(100, (localPositionMs / effectiveDurationMs) * 100) : 0;

  return (
    <div style={{ minHeight: '100%', padding: '20px 24px 120px', maxWidth: 960, margin: '0 auto', position: 'relative' }}>
      {/* Dedicated synced audio element for Halqah */}
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        preload="auto"
        onEnded={() => {
          if (isHost) sendWs({ type: 'host:next' });
        }}
      />

      {/* Floating Silent Dua / Emoji Reactions */}
      <div
        style={{
          pointerEvents: 'none',
          position: 'fixed',
          inset: 0,
          overflow: 'hidden',
          zIndex: Z_INDEX.POPOVER_MENU,
        }}
      >
        {reactions.map((r) => (
          <div
            key={r.id}
            style={{
              position: 'absolute',
              bottom: 130,
              left: `${r.offsetPct}%`,
              fontSize: 32,
              filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.45))',
              animation: 'fadeIn 250ms ease',
            }}
          >
            {r.emoji}
          </div>
        ))}
      </div>

      {/* Top Room Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 20,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            onClick={() => onNavigate('/halqah')}
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: ENCORE.bgElevated,
              color: LAWAIH_TOKENS.textPrimary,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="arrow-back" size={18} color="#FFF" />
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  backgroundColor: connectionStatus === 'connected' ? ENCORE.accentPrimary : ENCORE.accentWarm,
                }}
              />
              <span style={{ color: ENCORE.accentGreen, fontSize: 12, fontWeight: 700, textTransform: 'uppercase' }}>
                {connectionStatus === 'connected' ? 'Live Halqah' : 'Syncing Room…'}
              </span>
              <span style={{ color: ENCORE.textSecondary, fontSize: 12 }}>
                · {roomState?.listener_count || 1} listening · Drift {syncDriftMs}ms
              </span>
            </div>
            <h1 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 22, fontWeight: 800, margin: '2px 0 0' }}>
              {roomState?.title || `Halqah #${roomCode}`}
            </h1>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={handleCopyInvite}
            style={{
              height: 38,
              padding: '0 16px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: ENCORE.accentGreen,
              color: LAWAIH_TOKENS.bgVoid,
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Ionicons name="share-social" size={16} color="#000" />
            Invite Link
          </button>
          <button
            type="button"
            onClick={() => setShowMushaf((v) => !v)}
            style={{
              height: 38,
              padding: '0 14px',
              borderRadius: 9999,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: showMushaf ? '#FFFFFF' : ENCORE.bgElevated,
              color: showMushaf ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {showMushaf ? 'Hide Mushaf' : 'Synced Mushaf'}
          </button>
        </div>
      </div>

      {/* Guest Audio Unlock Prompt (for browsers blocking autoplay until first tap) */}
      {!audioUnlocked && roomState?.playback_state === 'playing' && roomState?.track_meta ? (
        <div
          style={{
            backgroundColor: 'rgba(52, 136, 136,0.14)',
            border: '1px solid rgba(52, 136, 136,0.4)',
            borderRadius: 12,
            padding: '12px 16px',
            marginBottom: 18,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 13.5, fontWeight: 600 }}>
            Tap to tune in live with {roomState.host_name}&apos;s Halqah audio
          </span>
          <button
            type="button"
            onClick={() => {
              if (roomState) syncAudioElementToState(roomState, true);
            }}
            style={{
              height: 34,
              padding: '0 16px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: ENCORE.accentGreen,
              color: '#000',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Join Audio Live
          </button>
        </div>
      ) : null}

      {/* 60-Second Soft Onboarding Prompt for New Guests */}
      {guestSoftPromptVisible ? (
        <div
          style={{
            backgroundColor: '#1C2A22',
            border: `1px solid ${ENCORE.accentGreen}`,
            borderRadius: 12,
            padding: '12px 16px',
            marginBottom: 18,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 13.5 }}>
            Enjoying this Halqah? Personalize your free, ad-free Taffarus feed in 15 seconds.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => {
                setGuestSoftPromptVisible(false);
                openOnboarding();
              }}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#000',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Personalize Feed
            </button>
            <button
              type="button"
              onClick={() => setGuestSoftPromptVisible(false)}
              style={{
                height: 32,
                padding: '0 10px',
                borderRadius: 9999,
                border: 'none',
                background: 'transparent',
                color: ENCORE.textSecondary,
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              Later
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Stage Player Card */}
      <div
        style={{
          background: 'linear-gradient(160deg, #163024 0%, #161616 70%)',
          borderRadius: 16,
          padding: 24,
          border: `1px solid ${ENCORE.borderSubtle}`,
          marginBottom: 20,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'center' }}>
          <SmartArtwork
            uri={roomState?.track_meta?.cover_url || undefined}
            title={roomState?.track_meta?.title || 'Taffarus Halqah'}
            categoryHint={roomState?.track_meta?.category_slug || 'quran'}
            size={128}
            borderRadius={12}
          />
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ color: ENCORE.accentGreen, fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              HOSTED BY {(roomState?.host_name || 'HOST').toUpperCase()} · {isHost ? 'YOU ARE HOST' : 'LISTENER'}
            </div>
            <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 24, fontWeight: 800, marginBottom: 4 }}>
              {roomState?.track_meta?.title || 'Select a Surah, Bayan, or Naat to begin'}
            </div>
            <div style={{ color: ENCORE.textSecondary, fontSize: 14, marginBottom: 16 }}>
              {roomState?.track_meta?.reciter_name || 'Verified Ahl-us-Sunnah Catalog'}
            </div>

            {/* Progress Bar */}
            <div style={{ marginBottom: 14 }}>
              <div
                onClick={(e) => {
                  if (!isHost || !effectiveDurationMs) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  handleSeek(ratio * effectiveDurationMs);
                }}
                style={{
                  height: 6,
                  borderRadius: 9999,
                  backgroundColor: 'rgba(255,255,255,0.16)',
                  cursor: isHost ? 'pointer' : 'default',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${progressPct}%`,
                    height: '100%',
                    backgroundColor: ENCORE.accentGreen,
                    transition: 'width 250ms linear',
                  }}
                />
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginTop: 6,
                  color: ENCORE.textSecondary,
                  fontSize: 11.5,
                }}
              >
                <span>{formatMs(localPositionMs)}</span>
                <span>Clock offset {clockOffsetMs >= 0 ? `+${clockOffsetMs}` : clockOffsetMs}ms</span>
                <span>{formatMs(effectiveDurationMs)}</span>
              </div>
            </div>

            {/* Playback & Reaction Controls */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              {isHost ? (
                <>
                  <button
                    type="button"
                    onClick={handleTogglePlayPause}
                    style={{
                      height: 42,
                      padding: '0 22px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: '#FFFFFF',
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 14,
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <Ionicons
                      name={roomState?.playback_state === 'playing' ? 'pause' : 'play'}
                      size={18}
                      color="#000"
                    />
                    {roomState?.playback_state === 'playing' ? 'Pause Circle' : 'Play Circle'}
                  </button>
                  <button
                    type="button"
                    onClick={() => sendWs({ type: 'host:next' })}
                    style={{
                      height: 42,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: ENCORE.bgElevated,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Next Track
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      sendWs({
                        type: 'host:queue_mode',
                        queue_mode: roomState?.queue_mode === 'host_only' ? 'collaborative' : 'host_only',
                      })
                    }
                    style={{
                      height: 42,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: 'transparent',
                      color: ENCORE.textSecondary,
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {roomState?.queue_mode === 'collaborative' ? 'Collaborative Queue' : 'Host-Only Queue'}
                  </button>
                </>
              ) : null}

              {/* Silent Dua / Emoji Reactions (Zero chat spam) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
                {REACTION_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    aria-label={`Send ${opt.label} reaction`}
                    title={opt.label}
                    onClick={() => sendWs({ type: 'reaction', reaction: opt.key })}
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: '50%',
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      fontSize: 18,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {opt.emoji}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Synced Mushaf Drawer inside Halqah */}
      {showMushaf && resolvedTrack ? (
        <div
          style={{
            backgroundColor: ENCORE.bgCardSolid,
            borderRadius: 14,
            padding: 18,
            border: `1px solid ${ENCORE.borderSubtle}`,
            marginBottom: 20,
          }}
        >
          <SyncedMushafSheet
            track={resolvedTrack}
            positionMillis={localPositionMs}
            durationMillis={effectiveDurationMs}
            onSeekTo={(ms) => {
              if (isHost) handleSeek(ms);
            }}
            onShareAyah={(quote) => {
              navigator.clipboard?.writeText(quote).catch(() => {});
              showToast('Ayah copied');
            }}
          />
        </div>
      ) : null}

      {/* Shared Queue */}
      <div
        style={{
          backgroundColor: ENCORE.bgCardSolid,
          borderRadius: 14,
          padding: 18,
          border: `1px solid ${ENCORE.borderSubtle}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div>
            <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 16, fontWeight: 700 }}>
              Up Next in Halqah ({roomState?.queue?.length || 0})
            </div>
            <div style={{ color: ENCORE.textSecondary, fontSize: 12.5 }}>
              {roomState?.queue_mode === 'collaborative'
                ? 'Anyone in the room can add verified tracks to the queue'
                : 'Only the host controls the queue'}
            </div>
          </div>
          {canEnqueue ? (
            <button
              type="button"
              onClick={() => setQueuePickerOpen((v) => !v)}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.bgElevated,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {queuePickerOpen ? 'Close Picker' : '+ Add Track'}
            </button>
          ) : null}
        </div>

        {queuePickerOpen ? (
          <div style={{ marginBottom: 16, padding: 12, borderRadius: 10, backgroundColor: LAWAIH_TOKENS.bgBase }}>
            <input
              type="text"
              value={queueSearch}
              onChange={(e) => setQueueSearch(e.target.value)}
              placeholder="Search Surahs, Bayans, or Naats…"
              style={{
                width: '100%',
                height: 38,
                padding: '0 12px',
                borderRadius: 8,
                border: `1px solid ${ENCORE.borderSubtle}`,
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 13.5,
                marginBottom: 10,
                boxSizing: 'border-box',
              }}
            />
            <div style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {filteredCatalogTracks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleEnqueueTrack(t)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: LAWAIH_TOKENS.bgEditorial,
                    color: LAWAIH_TOKENS.textPrimary,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {t.title}
                    </div>
                    <div style={{ fontSize: 12, color: ENCORE.textSecondary }}>
                      {t.reciter?.name || 'Verified Scholar'}
                    </div>
                  </div>
                  <Ionicons name="add-circle-outline" size={20} color={ENCORE.accentGreen} />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {(roomState?.queue || []).length === 0 ? (
          <div style={{ color: ENCORE.textSecondary, fontSize: 13.5, padding: '12px 0' }}>
            Queue is empty. {canEnqueue ? 'Tap "+ Add Track" to line up the next Surah, Bayan, or Naat.' : ''}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(roomState?.queue || []).map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 10px',
                  borderRadius: 8,
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                }}
              >
                <span style={{ color: ENCORE.textSecondary, fontSize: 12.5, width: 20 }}>{idx + 1}</span>
                <SmartArtwork
                  uri={item.cover_url || undefined}
                  title={item.title}
                  categoryHint={item.category_slug || 'quran'}
                  size={40}
                  borderRadius={6}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.title}
                  </div>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12.5 }}>
                    {item.reciter_name || 'Verified Scholar'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
