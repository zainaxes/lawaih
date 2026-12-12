/**
 * Taffarus Phase 3 — Halqah Real-Time Synced Listening Rooms
 * Cloudflare Durable Object (`HalqahRoomDO`)
 *
 * Implements:
 *  - Server-authoritative playback clock (`track_id`, `playback_state`, `position_ms`, `server_timestamp_ms`, `host_id`)
 *  - Sub-150ms NTP-style clock drift sync (`clock_ping` -> `clock_pong` with exact server timestamp)
 *  - Respectful room controls (`host_only` or `collaborative` queue modes)
 *  - Gentle silent reactions (`heart`, `dua`, `subhanallah`, `alhamdulillah`, `ameen`) rate-limited per socket (no chat spam)
 *  - Zero-friction guest join & automatic presence tracking
 */

const ALLOWED_REACTIONS = new Set(['heart', 'dua', 'subhanallah', 'alhamdulillah', 'ameen']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Pure helper computing authoritative playback position at `nowMs` given last state snapshot.
 * Exported for deterministic NTP clock-sync verification tests.
 */
export function computeAuthoritativePositionMs(roomState, nowMs = Date.now()) {
  const basePos = Math.max(0, Number(roomState?.position_ms) || 0);
  if (roomState?.playback_state !== 'playing') return basePos;
  const elapsed = Math.max(0, Number(nowMs) - (Number(roomState?.server_timestamp_ms) || nowMs));
  return Math.round(basePos + elapsed);
}

/**
 * Pure client-side NTP clock offset + drift calculator (also tested in verification suite).
 */
export function computeNtpClockSync({ clientSentMs, serverNowMs, clientRecvMs }) {
  const rttMs = Math.max(0, clientRecvMs - clientSentMs);
  const oneWayMs = rttMs / 2;
  const clockOffsetMs = serverNowMs + oneWayMs - clientRecvMs;
  return {
    rttMs: Math.round(rttMs),
    clockOffsetMs: Math.round(clockOffsetMs),
  };
}

export function sanitizeRoomText(raw, maxLen = 100) {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export class HalqahRoomDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map(); // WebSocket -> { userId, displayName, joinedAt, lastReactionAt }
    this.roomState = {
      room_code: '',
      title: 'Taffarus Halqah',
      template_type: 'custom',
      host_id: '',
      host_name: 'Host',
      queue_mode: 'host_only',
      track_id: null,
      track_meta: null,
      queue: [],
      playback_state: 'paused',
      position_ms: 0,
      server_timestamp_ms: Date.now(),
    };
    this.initialized = false;
  }

  async ensureLoaded() {
    if (this.initialized) return;
    const saved = await this.state.storage.get('room_state');
    if (saved && typeof saved === 'object') {
      this.roomState = { ...this.roomState, ...saved };
    }
    this.initialized = true;
  }

  async persistState() {
    await this.state.storage.put('room_state', this.roomState);
  }

  getParticipantSummary() {
    const list = [];
    for (const meta of this.sessions.values()) {
      list.push({
        userId: meta.userId,
        displayName: meta.displayName,
        isHost: meta.userId === this.roomState.host_id,
      });
    }
    return list;
  }

  buildSyncPayload() {
    const nowMs = Date.now();
    return {
      type: 'room:state',
      room_code: this.roomState.room_code,
      title: this.roomState.title,
      template_type: this.roomState.template_type,
      host_id: this.roomState.host_id,
      host_name: this.roomState.host_name,
      queue_mode: this.roomState.queue_mode,
      track_id: this.roomState.track_id,
      track_meta: this.roomState.track_meta,
      queue: this.roomState.queue.slice(0, 30),
      playback_state: this.roomState.playback_state,
      position_ms: computeAuthoritativePositionMs(this.roomState, nowMs),
      server_timestamp_ms: nowMs,
      listener_count: this.sessions.size,
      participants: this.getParticipantSummary().slice(0, 25),
    };
  }

  broadcast(payload, excludeWs = null) {
    const encoded = JSON.stringify(payload);
    for (const ws of this.sessions.keys()) {
      if (ws === excludeWs) continue;
      try {
        ws.send(encoded);
      } catch {
        this.sessions.delete(ws);
      }
    }
  }

  async fetch(request) {
    await this.ensureLoaded();
    const url = new URL(request.url);

    // Internal HTTP init from Worker when creating a new Halqah room
    if (request.method === 'POST' && url.pathname.endsWith('/init')) {
      let body = {};
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
      }
      this.roomState = {
        ...this.roomState,
        room_code: sanitizeRoomText(body.room_code || this.roomState.room_code, 24),
        title: sanitizeRoomText(body.title || 'Taffarus Halqah', 80) || 'Taffarus Halqah',
        template_type: ['custom', 'friday_kahf', 'tahajjud_mulk', 'seerah_circle', 'naat_mehfil'].includes(body.template_type)
          ? body.template_type
          : 'custom',
        host_id: sanitizeRoomText(body.host_id || this.roomState.host_id, 80),
        host_name: sanitizeRoomText(body.host_name || 'Host', 40) || 'Host',
        queue_mode: body.queue_mode === 'collaborative' ? 'collaborative' : 'host_only',
        track_id: UUID_RE.test(String(body.track_id || '')) ? String(body.track_id) : this.roomState.track_id,
        track_meta: body.track_meta && typeof body.track_meta === 'object' ? body.track_meta : this.roomState.track_meta,
        playback_state: body.playback_state === 'playing' ? 'playing' : 'paused',
        position_ms: Math.max(0, Number(body.position_ms) || 0),
        server_timestamp_ms: Date.now(),
      };
      await this.persistState();
      return new Response(JSON.stringify({ ok: true, state: this.buildSyncPayload() }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Read-only state snapshot over HTTP
    if (request.method === 'GET' && url.pathname.endsWith('/state')) {
      return new Response(JSON.stringify(this.buildSyncPayload()), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // WebSocket upgrade for live synced listening
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      const userId = sanitizeRoomText(url.searchParams.get('userId') || `guest_${crypto.randomUUID().slice(0, 8)}`, 80);
      const displayName = sanitizeRoomText(url.searchParams.get('name') || 'Guest Listener', 40) || 'Guest Listener';
      const roomCode = sanitizeRoomText(url.searchParams.get('code') || this.roomState.room_code, 24);

      if (!this.roomState.room_code && roomCode) {
        this.roomState.room_code = roomCode;
      }
      if (!this.roomState.host_id) {
        this.roomState.host_id = userId;
        this.roomState.host_name = displayName;
      }

      server.accept();
      this.sessions.set(server, {
        userId,
        displayName,
        joinedAt: Date.now(),
        lastReactionAt: 0,
      });

      // Immediately send full authoritative state on connect
      server.send(JSON.stringify(this.buildSyncPayload()));

      // Notify existing listeners of updated presence
      this.broadcast(
        {
          type: 'room:presence',
          listener_count: this.sessions.size,
          participants: this.getParticipantSummary().slice(0, 25),
        },
        server
      );

      server.addEventListener('message', async (evt) => {
        const meta = this.sessions.get(server);
        if (!meta) return;

        let msg;
        try {
          msg = JSON.parse(String(evt.data || '{}'));
        } catch {
          return;
        }

        const type = String(msg?.type || '');
        const nowMs = Date.now();

        // 1. Sub-150ms NTP Clock-Drift Sync Ping/Pong
        if (type === 'clock_ping') {
          server.send(
            JSON.stringify({
              type: 'clock_pong',
              client_sent_ms: Number(msg.client_sent_ms) || nowMs,
              server_now_ms: nowMs,
            })
          );
          return;
        }

        // 2. Gentle Silent Emoji / Dua Pulse Reaction (rate-limited, zero chat spam)
        if (type === 'reaction') {
          const emojiKey = String(msg.reaction || '').toLowerCase();
          if (!ALLOWED_REACTIONS.has(emojiKey)) return;
          if (nowMs - meta.lastReactionAt < 1500) return;
          meta.lastReactionAt = nowMs;
          this.broadcast({
            type: 'room:reaction',
            reaction: emojiKey,
            sender_name: meta.displayName,
            server_timestamp_ms: nowMs,
          });
          return;
        }

        const isHost = meta.userId === this.roomState.host_id;

        // 3. Collaborative or Host Queue Addition (idempotent check)
        if (type === 'queue:add') {
          if (!isHost && this.roomState.queue_mode !== 'collaborative') return;
          const track = msg.track;
          if (!track || !UUID_RE.test(String(track.id || ''))) return;
          if (!this.roomState.queue.some((q) => q.id === track.id)) {
            this.roomState.queue = [
              ...this.roomState.queue.slice(0, 29),
              {
                id: String(track.id),
                title: sanitizeRoomText(track.title, 140),
                reciter_name: sanitizeRoomText(track.reciter_name || track.reciter?.name || 'Verified Scholar', 80),
                category_slug: sanitizeRoomText(track.category_slug || 'quran', 32),
                cover_url: typeof track.cover_url === 'string' ? track.cover_url.slice(0, 500) : null,
                audio_url: typeof track.audio_url === 'string' ? track.audio_url.slice(0, 600) : null,
                duration_sec: Math.max(0, Number(track.duration_sec) || 0),
                added_by: meta.displayName,
              },
            ];
            await this.persistState();
            this.broadcast(this.buildSyncPayload());
          }
          return;
        }

        // 4. Host-Authoritative Playback Control Mutations
        if (!isHost) {
          server.send(JSON.stringify({ type: 'room:error', message: 'Only the Halqah host can control playback.' }));
          return;
        }

        if (type === 'host:set_track') {
          const track = msg.track;
          if (!track || !UUID_RE.test(String(track.id || ''))) return;
          this.roomState.track_id = String(track.id);
          this.roomState.track_meta = {
            id: String(track.id),
            title: sanitizeRoomText(track.title, 140),
            reciter_name: sanitizeRoomText(track.reciter_name || track.reciter?.name || 'Verified Scholar', 80),
            category_slug: sanitizeRoomText(track.category_slug || 'quran', 32),
            cover_url: typeof track.cover_url === 'string' ? track.cover_url.slice(0, 500) : null,
            audio_url: typeof track.audio_url === 'string' ? track.audio_url.slice(0, 600) : null,
            duration_sec: Math.max(0, Number(track.duration_sec) || 0),
            surah_number: Number.isInteger(track.surah_number) ? track.surah_number : null,
            quran_com_reciter_id: Number.isInteger(track.quran_com_reciter_id) ? track.quran_com_reciter_id : null,
          };
          this.roomState.position_ms = Math.max(0, Number(msg.position_ms) || 0);
          this.roomState.playback_state = msg.auto_play === false ? 'paused' : 'playing';
          this.roomState.server_timestamp_ms = nowMs;
          await this.persistState();
          this.broadcast(this.buildSyncPayload());
          return;
        }

        if (type === 'host:playback') {
          const nextState = msg.playback_state === 'playing' ? 'playing' : 'paused';
          const posMs =
            msg.position_ms != null
              ? Math.max(0, Number(msg.position_ms) || 0)
              : computeAuthoritativePositionMs(this.roomState, nowMs);
          this.roomState.playback_state = nextState;
          this.roomState.position_ms = Math.round(posMs);
          this.roomState.server_timestamp_ms = nowMs;
          await this.persistState();
          this.broadcast(this.buildSyncPayload());
          return;
        }

        if (type === 'host:queue_mode') {
          this.roomState.queue_mode = msg.queue_mode === 'collaborative' ? 'collaborative' : 'host_only';
          await this.persistState();
          this.broadcast(this.buildSyncPayload());
          return;
        }

        if (type === 'host:next') {
          if (this.roomState.queue.length > 0) {
            const [nextTrack, ...rest] = this.roomState.queue;
            this.roomState.queue = rest;
            this.roomState.track_id = nextTrack.id;
            this.roomState.track_meta = nextTrack;
            this.roomState.position_ms = 0;
            this.roomState.playback_state = 'playing';
            this.roomState.server_timestamp_ms = nowMs;
            await this.persistState();
            this.broadcast(this.buildSyncPayload());
          }
        }
      });

      const handleDisconnect = () => {
        this.sessions.delete(server);
        this.broadcast({
          type: 'room:presence',
          listener_count: this.sessions.size,
          participants: this.getParticipantSummary().slice(0, 25),
        });
      };

      server.addEventListener('close', handleDisconnect);
      server.addEventListener('error', handleDisconnect);

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  }
}
