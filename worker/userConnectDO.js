/**
 * Taffarus Phase 4 — "Taffarus Connect" Cross-Device Handoff & Remote Control
 * Cloudflare Durable Object (`UserConnectDO`) using the WebSocket Hibernation API
 *
 * Capabilities:
 *  - One Durable Object per user_id (`USER_CONNECT_DO`)
 *  - Uses `ctx.acceptWebSocket` + `webSocketMessage` + `webSocketClose` (near-zero idle cost)
 *  - Atomic Device Handoff (`transfer_playback`): sends `pause_local` to previous active device
 *    and `start_at_position` with exact server timestamp to new active device (<200ms handoff)
 *  - Remote Control (`remote_command`): forwards `play`, `pause`, `next`, `prev`, `seek`, `volume`
 *    to `active_device_id` without moving audio
 *  - Debounced Cold-Start Persistence to Supabase `user_playback_state` every 15s and on pause/disconnect
 */

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;
const ALLOWED_REMOTE_CMDS = new Set(['play', 'pause', 'next', 'prev', 'seek', 'volume', 'playback_rate']);

export function sanitizeDeviceText(raw, maxLen = 64, fallback = 'Taffarus Device') {
  const s = String(raw || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, maxLen);
  return s || fallback;
}

export function normalizeDeviceType(raw) {
  const t = String(raw || '').toLowerCase();
  if (t === 'android' || t === 'ios' || t === 'desktop' || t === 'web') return t;
  return 'web';
}

/**
 * Pure authoritative position estimator for atomic <200ms cross-device handoff.
 * Exported for deterministic unit testing.
 */
export function computeConnectPositionMs(state, nowMs = Date.now()) {
  const base = Math.max(0, Number(state?.position_ms) || 0);
  if (!state?.is_playing) return Math.round(base);
  const rate = Math.max(0.5, Math.min(2.5, Number(state?.playback_rate) || 1.0));
  const elapsed = Math.max(0, Number(nowMs) - (Number(state?.server_ts_ms) || nowMs));
  return Math.round(base + elapsed * rate);
}

/**
 * Pure atomic handoff planner — verifies Device A gets `pause_local` and Device B
 * receives `start_at_position` at the exact computed millisecond.
 */
export function planAtomicDeviceHandoff(state, targetDeviceId, nowMs = Date.now()) {
  const previousActiveId = state?.active_device_id || null;
  const authoritativePosMs = computeConnectPositionMs(state, nowMs);
  const nextState = {
    ...state,
    active_device_id: targetDeviceId,
    position_ms: authoritativePosMs,
    server_ts_ms: nowMs,
  };
  return {
    previousActiveId,
    targetDeviceId,
    pausePrevious: Boolean(previousActiveId && previousActiveId !== targetDeviceId),
    authoritativePosMs,
    nextState,
  };
}

export class UserConnectDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.playbackState = null;
    this.lastSupabaseFlushMs = 0;
  }

  async ensureStateLoaded(userIdHint = '') {
    if (this.playbackState) return this.playbackState;
    const saved = await this.ctx.storage.get('connect_state_v1');
    if (saved && typeof saved === 'object') {
      this.playbackState = saved;
      return this.playbackState;
    }
    this.playbackState = {
      user_id: userIdHint || '',
      active_device_id: null,
      track_id: null,
      track_meta: null,
      position_ms: 0,
      is_playing: false,
      playback_rate: 1.0,
      queue_ids: [],
      server_ts_ms: Date.now(),
    };
    return this.playbackState;
  }

  getConnectedDevices() {
    const sockets = this.ctx.getWebSockets();
    const byId = new Map();
    for (const ws of sockets) {
      const att = ws.deserializeAttachment() || {};
      if (!att.device_id) continue;
      byId.set(att.device_id, {
        id: att.device_id,
        name: att.device_name || 'Taffarus Device',
        type: att.device_type || 'web',
        last_seen_ms: att.last_seen_ms || Date.now(),
      });
    }
    return Array.from(byId.values());
  }

  buildSnapshotPayload(nowMs = Date.now()) {
    const st = this.playbackState || {};
    return {
      type: 'connect:state',
      active_device_id: st.active_device_id || null,
      devices: this.getConnectedDevices(),
      track_id: st.track_id || null,
      track_meta: st.track_meta || null,
      position_ms: computeConnectPositionMs(st, nowMs),
      is_playing: Boolean(st.is_playing),
      playback_rate: Number(st.playback_rate) || 1.0,
      queue_ids: Array.isArray(st.queue_ids) ? st.queue_ids.slice(0, 50) : [],
      server_ts_ms: nowMs,
    };
  }

  broadcastAll(payload, excludeWs = null) {
    const encoded = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      try {
        ws.send(encoded);
      } catch {
        // Stale socket closed on next hibernation cycle
      }
    }
  }

  sendToDevice(deviceId, payload) {
    if (!deviceId) return;
    const encoded = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() || {};
      if (att.device_id === deviceId) {
        try {
          ws.send(encoded);
        } catch {
          // Ignore closed socket
        }
      }
    }
  }

  async persistLocal() {
    if (this.playbackState) {
      await this.ctx.storage.put('connect_state_v1', this.playbackState);
    }
  }

  async flushToSupabase(force = false) {
    const nowMs = Date.now();
    if (!force && nowMs - this.lastSupabaseFlushMs < 15000) return;
    const st = this.playbackState;
    if (!st || !st.user_id || !this.env?.SUPABASE_SERVICE_ROLE_KEY) return;

    this.lastSupabaseFlushMs = nowMs;
    const sbUrl = (this.env.SUPABASE_URL || this.env.EXPO_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, '');
    const key = this.env.SUPABASE_SERVICE_ROLE_KEY;
    const devices = this.getConnectedDevices();
    const activeDev = devices.find((d) => d.id === st.active_device_id);
    const safeTrackId = UUID_RE.test(String(st.track_id || '')) ? st.track_id : null;

    try {
      await fetch(`${sbUrl}/rest/v1/user_playback_state?on_conflict=user_id`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify([
          {
            user_id: st.user_id,
            active_device_id: st.active_device_id || null,
            active_device_name: activeDev?.name || null,
            active_device_type: activeDev?.type || 'web',
            track_id: safeTrackId,
            position_ms: computeConnectPositionMs(st, nowMs),
            is_playing: Boolean(st.is_playing),
            playback_rate: Number(st.playback_rate) || 1.0,
            queue_ids: Array.isArray(st.queue_ids) ? st.queue_ids.slice(0, 50) : [],
            updated_at: new Date(nowMs).toISOString(),
          },
        ]),
      });
    } catch {
      // Non-fatal persistence retry on next tick
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const userId = sanitizeDeviceText(url.searchParams.get('userId') || '', 80, '');
    await this.ensureStateLoaded(userId);
    if (userId && !this.playbackState.user_id) {
      this.playbackState.user_id = userId;
    }

    // Read-only state snapshot over HTTP (for cold-start resume)
    if (request.method === 'GET' && url.pathname.endsWith('/state')) {
      return new Response(JSON.stringify(this.buildSnapshotPayload()), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // WebSocket Upgrade using Cloudflare WebSocket Hibernation API
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const deviceIdRaw = url.searchParams.get('deviceId') || `dev_${crypto.randomUUID().slice(0, 10)}`;
      const deviceId = SAFE_ID_RE.test(deviceIdRaw) ? deviceIdRaw : `dev_${crypto.randomUUID().slice(0, 10)}`;
      const deviceName = sanitizeDeviceText(url.searchParams.get('deviceName') || 'Web Browser', 60);
      const deviceType = normalizeDeviceType(url.searchParams.get('deviceType') || 'web');

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      // Hibernation API: DO sleeps automatically between frames with zero idle compute cost
      this.ctx.acceptWebSocket(server, [deviceId]);
      server.serializeAttachment({
        user_id: this.playbackState.user_id || userId,
        device_id: deviceId,
        device_name: deviceName,
        device_type: deviceType,
        last_seen_ms: Date.now(),
      });

      if (!this.playbackState.active_device_id) {
        this.playbackState.active_device_id = deviceId;
        await this.persistLocal();
      }

      const snapshot = this.buildSnapshotPayload();
      server.send(JSON.stringify(snapshot));
      this.broadcastAll(snapshot, server);

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  }

  async webSocketMessage(ws, rawMessage) {
    const att = ws.deserializeAttachment() || {};
    await this.ensureStateLoaded(att.user_id || '');

    let msg;
    try {
      msg = JSON.parse(String(rawMessage || '{}'));
    } catch {
      return;
    }

    const type = String(msg?.type || '');
    const nowMs = Date.now();
    const senderDeviceId = att.device_id || '';

    // Refresh last_seen_ms in hibernation attachment
    if (senderDeviceId) {
      ws.serializeAttachment({ ...att, last_seen_ms: nowMs });
    }

    // 1. Heartbeat + NTP Clock Sync
    if (type === 'clock_ping' || type === 'ping') {
      ws.send(
        JSON.stringify({
          type: 'clock_pong',
          client_sent_ms: Number(msg.client_sent_ms) || nowMs,
          server_ts_ms: nowMs,
        })
      );
      return;
    }

    // 2. Active Device State Report (position, track, play/pause, queue)
    if (type === 'state_update') {
      const claimActive = Boolean(msg.claim_active) || !this.playbackState.active_device_id;
      if (!claimActive && this.playbackState.active_device_id !== senderDeviceId) {
        return;
      }
      const wasPlaying = Boolean(this.playbackState.is_playing);
      this.playbackState = {
        ...this.playbackState,
        active_device_id: senderDeviceId || this.playbackState.active_device_id,
        track_id: msg.track_id !== undefined ? (msg.track_id ? String(msg.track_id) : null) : this.playbackState.track_id,
        track_meta: msg.track_meta && typeof msg.track_meta === 'object' ? msg.track_meta : this.playbackState.track_meta,
        position_ms: Math.max(0, Math.round(Number(msg.position_ms) || 0)),
        is_playing: Boolean(msg.is_playing),
        playback_rate: Math.max(0.5, Math.min(2.5, Number(msg.playback_rate) || 1.0)),
        queue_ids: Array.isArray(msg.queue_ids)
          ? msg.queue_ids.map((id) => String(id)).slice(0, 50)
          : this.playbackState.queue_ids,
        server_ts_ms: nowMs,
      };
      await this.persistLocal();
      this.broadcastAll(this.buildSnapshotPayload(nowMs), ws);
      // Force immediate Supabase flush when pausing, otherwise debounced every 15s
      this.ctx.waitUntil(this.flushToSupabase(wasPlaying && !this.playbackState.is_playing));
      return;
    }

    // 3. Atomic Cross-Device Handoff (<200ms)
    if (type === 'transfer_playback') {
      const targetDeviceId =
        typeof msg.target_device_id === 'string' && SAFE_ID_RE.test(msg.target_device_id)
          ? msg.target_device_id
          : senderDeviceId;
      if (!targetDeviceId) return;

      const plan = planAtomicDeviceHandoff(this.playbackState, targetDeviceId, nowMs);
      this.playbackState = {
        ...plan.nextState,
        is_playing: msg.auto_play === false ? this.playbackState.is_playing : true,
      };
      await this.persistLocal();

      if (plan.pausePrevious && plan.previousActiveId) {
        this.sendToDevice(plan.previousActiveId, {
          type: 'pause_local',
          transferred_to: targetDeviceId,
          server_ts_ms: nowMs,
        });
      }

      this.sendToDevice(targetDeviceId, {
        type: 'start_at_position',
        track_id: this.playbackState.track_id,
        track_meta: this.playbackState.track_meta,
        position_ms: plan.authoritativePosMs,
        is_playing: this.playbackState.is_playing,
        playback_rate: this.playbackState.playback_rate,
        queue_ids: this.playbackState.queue_ids,
        server_ts_ms: nowMs,
      });

      this.broadcastAll(this.buildSnapshotPayload(nowMs));
      this.ctx.waitUntil(this.flushToSupabase(true));
      return;
    }

    // 4. Remote Control Command (control active device without moving audio)
    if (type === 'remote_command') {
      const cmd = String(msg.command || '').toLowerCase();
      if (!ALLOWED_REMOTE_CMDS.has(cmd)) return;
      const targetId = this.playbackState.active_device_id;
      if (!targetId) return;
      this.sendToDevice(targetId, {
        type: 'remote_command',
        command: cmd,
        value: msg.value ?? null,
        from_device_id: senderDeviceId,
        server_ts_ms: nowMs,
      });
    }
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment() || {};
    await this.ensureStateLoaded(att.user_id || '');
    const remaining = this.getConnectedDevices().filter((d) => d.id !== att.device_id);
    if (this.playbackState.active_device_id === att.device_id) {
      this.playbackState.position_ms = computeConnectPositionMs(this.playbackState, Date.now());
      this.playbackState.is_playing = false;
      this.playbackState.server_ts_ms = Date.now();
      this.playbackState.active_device_id = remaining[0]?.id || null;
      await this.persistLocal();
      this.ctx.waitUntil(this.flushToSupabase(true));
    }
    this.broadcastAll(this.buildSnapshotPayload());
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
