/**
 * Taffarus Phase 0 — Module 4: Authenticated /api/v1/* User Library,
 * Preferences, Playback State, & Account Deletion Compliance Routes
 *
 * Routes handled:
 *  - GET    /api/v1/me/profile
 *  - PATCH  /api/v1/me/preferences
 *  - GET    /api/v1/me/saved
 *  - POST   /api/v1/me/saved/:trackId
 *  - DELETE /api/v1/me/saved/:trackId
 *  - GET    /api/v1/me/playlists
 *  - POST   /api/v1/me/playlists
 *  - POST   /api/v1/me/playlists/:id/tracks
 *  - DELETE /api/v1/me/playlists/:id/tracks/:trackId
 *  - GET    /api/v1/me/playback-state
 *  - PUT    /api/v1/me/playback-state
 *  - DELETE /api/v1/account
 *
 * Security Invariants:
 *  - Every route requires server-side verified Supabase JWT (`requireAuth`)
 *  - Every query/mutation is bound strictly to `auth.user.id` (never trusts client user_id)
 *  - Preferences PATCH allowlists only safe user columns (blocks role/verified_scholar_id escalation)
 *  - Consistent `/api/v1/*` envelope: `{ ok, data, next_cursor, error }`
 */

import {
  UUID_RE,
  getSupabaseConfig,
  requireAuth,
  supabaseServiceFetch,
  v1Json,
} from './authMiddleware.js';

const AUDIO_QUALITY_VALUES = new Set(['auto', 'low', 'high']);
const AYAH_KEY_RE = /^\d{1,3}:\d{1,3}$/;
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function parsePageLimit(rawLimit, defaultLimit = 25, maxLimit = 100) {
  const n = Number(rawLimit);
  if (!Number.isFinite(n) || n <= 0) return defaultLimit;
  return Math.min(maxLimit, Math.max(1, Math.floor(n)));
}

export function decodeCursor(rawCursor) {
  if (!rawCursor) return null;
  const trimmed = String(rawCursor).trim();
  if (ISO_TS_RE.test(trimmed)) return trimmed;
  return null;
}

/**
 * Validates and filters mutable user preference fields.
 * Explicitly strips `role`, `verified_scholar_id`, and `id` to prevent privilege escalation.
 */
export function validatePreferencesPatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object' };
  }

  const patch = {};

  if (body.display_name !== undefined) {
    const name = String(body.display_name).trim();
    if (name.length < 1 || name.length > 80) {
      return { ok: false, error: 'display_name must be between 1 and 80 characters' };
    }
    patch.display_name = name;
  }

  if (body.preferred_languages !== undefined) {
    if (!Array.isArray(body.preferred_languages) || body.preferred_languages.length > 8) {
      return { ok: false, error: 'preferred_languages must be an array of up to 8 language codes' };
    }
    const langs = body.preferred_languages
      .map((l) => String(l || '').trim().toLowerCase())
      .filter((l) => /^[a-z]{2,8}(-[a-z]{2,4})?$/.test(l));
    if (langs.length === 0) {
      return { ok: false, error: 'preferred_languages must contain valid ISO language codes' };
    }
    patch.preferred_languages = Array.from(new Set(langs));
  }

  if (body.default_qari_id !== undefined) {
    if (body.default_qari_id === null || body.default_qari_id === '') {
      patch.default_qari_id = null;
    } else if (UUID_RE.test(String(body.default_qari_id))) {
      patch.default_qari_id = String(body.default_qari_id);
    } else {
      return { ok: false, error: 'default_qari_id must be a valid UUID or null' };
    }
  }

  if (body.audio_quality_pref !== undefined) {
    const q = String(body.audio_quality_pref).trim().toLowerCase();
    if (!AUDIO_QUALITY_VALUES.has(q)) {
      return { ok: false, error: 'audio_quality_pref must be auto, low, or high' };
    }
    patch.audio_quality_pref = q;
  }

  if (body.sleep_exclude_taste !== undefined) {
    if (typeof body.sleep_exclude_taste !== 'boolean') {
      return { ok: false, error: 'sleep_exclude_taste must be a boolean' };
    }
    patch.sleep_exclude_taste = body.sleep_exclude_taste;
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, error: 'No valid preference fields provided' };
  }

  patch.updated_at = new Date().toISOString();
  return { ok: true, patch };
}

/**
 * Validates PUT /api/v1/me/playback-state payload.
 */
export function validatePlaybackStatePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object' };
  }

  const trackId = body.track_id == null || body.track_id === '' ? null : String(body.track_id).trim();
  if (trackId !== null && !UUID_RE.test(trackId)) {
    return { ok: false, error: 'track_id must be a valid UUID or null' };
  }

  const positionMs = Number(body.position_ms ?? 0);
  if (!Number.isFinite(positionMs) || positionMs < 0 || positionMs > 86_400_000) {
    return { ok: false, error: 'position_ms must be between 0 and 86400000' };
  }

  let ayahKey = null;
  if (body.ayah_key !== undefined && body.ayah_key !== null && body.ayah_key !== '') {
    const k = String(body.ayah_key).trim();
    if (!AYAH_KEY_RE.test(k)) {
      return { ok: false, error: 'ayah_key must match format "<surah>:<ayah>" (e.g. "2:255")' };
    }
    ayahKey = k;
  }

  let queueIds = [];
  if (body.queue_ids !== undefined) {
    if (!Array.isArray(body.queue_ids) || body.queue_ids.length > 200) {
      return { ok: false, error: 'queue_ids must be an array of up to 200 track UUIDs' };
    }
    queueIds = body.queue_ids
      .map((id) => String(id || '').trim())
      .filter((id) => UUID_RE.test(id));
  }

  const playbackRate = Number(body.playback_rate ?? 1.0);
  if (!Number.isFinite(playbackRate) || playbackRate < 0.5 || playbackRate > 3.0) {
    return { ok: false, error: 'playback_rate must be between 0.5 and 3.0' };
  }

  return {
    ok: true,
    record: {
      track_id: trackId,
      position_ms: Math.floor(positionMs),
      ayah_key: ayahKey,
      queue_ids: queueIds,
      is_playing: Boolean(body.is_playing),
      playback_rate: playbackRate,
      updated_at: new Date().toISOString(),
    },
  };
}

/**
 * Dispatches all `/api/v1/me/*` and `/api/v1/account` routes.
 */
export async function handleLibraryV1Route(request, env, pathname, url) {
  // DELETE /api/v1/account — App Store & Play Store compliant permanent deletion
  if (pathname === '/api/v1/account') {
    if (request.method !== 'DELETE') {
      return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
    }
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    let cascadeSummary = null;
    try {
      const rpcRes = await supabaseServiceFetch(env, 'rpc/delete_user_account_cascade', {
        method: 'POST',
        body: JSON.stringify({ target_user_id: auth.user.id }),
      });
      if (!rpcRes.ok) {
        return v1Json(request, { ok: false, error: 'Account data deletion failed' }, 500);
      }
      cascadeSummary = await rpcRes.json();
    } catch {
      return v1Json(request, { ok: false, error: 'Unable to execute account deletion cascade' }, 502);
    }

    // Remove the user from Supabase Auth via Admin API
    const { url: sbUrl, serviceKey } = getSupabaseConfig(env);
    try {
      const authDelRes = await fetch(
        `${sbUrl}/auth/v1/admin/users/${encodeURIComponent(auth.user.id)}`,
        {
          method: 'DELETE',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        }
      );
      if (!authDelRes.ok && authDelRes.status !== 404) {
        return v1Json(
          request,
          { ok: false, error: 'User data cleared, but Auth identity removal failed' },
          502
        );
      }
    } catch {
      return v1Json(request, { ok: false, error: 'Unable to reach Auth Admin API' }, 502);
    }

    return v1Json(request, {
      ok: true,
      data: {
        deleted: true,
        user_id: auth.user.id,
        cascade_summary: cascadeSummary,
      },
      next_cursor: null,
      error: null,
    });
  }

  // All other routes live under /api/v1/me/*
  const auth = await requireAuth(request, env);
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;

  // GET /api/v1/me/profile
  if (pathname === '/api/v1/me/profile') {
    if (request.method !== 'GET') {
      return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
    }
    return v1Json(request, {
      ok: true,
      data: {
        id: auth.profile.id,
        email: auth.user.email || null,
        display_name: auth.profile.display_name,
        role: auth.profile.role,
        verified_scholar_id: auth.profile.verified_scholar_id || null,
        preferred_languages: auth.profile.preferred_languages || ['ur', 'ar', 'en'],
        default_qari_id: auth.profile.default_qari_id || null,
        audio_quality_pref: auth.profile.audio_quality_pref || 'auto',
        sleep_exclude_taste: auth.profile.sleep_exclude_taste ?? true,
      },
      next_cursor: null,
      error: null,
    });
  }

  // PATCH /api/v1/me/preferences
  if (pathname === '/api/v1/me/preferences') {
    if (request.method !== 'PATCH') {
      return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return v1Json(request, { ok: false, error: 'Invalid JSON request body' }, 400);
    }
    const validated = validatePreferencesPatch(body);
    if (!validated.ok) {
      return v1Json(request, { ok: false, error: validated.error }, 400);
    }
    try {
      const res = await supabaseServiceFetch(
        env,
        `user_profiles?id=eq.${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(validated.patch),
        }
      );
      if (!res.ok) {
        return v1Json(request, { ok: false, error: 'Failed to update preferences' }, 500);
      }
      const rows = await res.json();
      return v1Json(request, {
        ok: true,
        data: Array.isArray(rows) ? rows[0] || validated.patch : validated.patch,
        next_cursor: null,
        error: null,
      });
    } catch {
      return v1Json(request, { ok: false, error: 'Preferences update error' }, 502);
    }
  }

  // GET /api/v1/me/saved
  if (pathname === '/api/v1/me/saved') {
    if (request.method !== 'GET') {
      return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
    }
    const limit = parsePageLimit(url.searchParams.get('limit'), 25, 100);
    const cursor = decodeCursor(url.searchParams.get('cursor'));
    const cursorFilter = cursor ? `&created_at=lt.${encodeURIComponent(cursor)}` : '';

    try {
      const res = await supabaseServiceFetch(
        env,
        `user_saved_tracks?user_id=eq.${encodeURIComponent(userId)}${cursorFilter}&select=track_id,created_at&order=created_at.desc&limit=${limit + 1}`
      );
      if (!res.ok) {
        return v1Json(request, { ok: false, error: 'Failed to load saved tracks' }, 500);
      }
      const rows = await res.json();
      const hasMore = Array.isArray(rows) && rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows || [];
      const nextCursor = hasMore ? items[items.length - 1]?.created_at || null : null;

      return v1Json(request, {
        ok: true,
        data: items.map((r) => ({
          track_id: r.track_id,
          created_at: r.created_at,
          stream_path: `/api/v1/stream/${r.track_id}`,
        })),
        next_cursor: nextCursor,
        error: null,
      });
    } catch {
      return v1Json(request, { ok: false, error: 'Saved tracks lookup error' }, 502);
    }
  }

  // POST / DELETE /api/v1/me/saved/:trackId
  if (pathname.startsWith('/api/v1/me/saved/')) {
    const trackId = decodeURIComponent(pathname.slice('/api/v1/me/saved/'.length).split('/')[0] || '').trim();
    if (!UUID_RE.test(trackId)) {
      return v1Json(request, { ok: false, error: 'Valid trackId UUID is required' }, 400);
    }

    if (request.method === 'POST') {
      try {
        const res = await supabaseServiceFetch(env, 'user_saved_tracks?on_conflict=user_id,track_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify({ user_id: userId, track_id: trackId }),
        });
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Unable to save track' }, 500);
        }
        return v1Json(
          request,
          { ok: true, data: { track_id: trackId, saved: true }, next_cursor: null, error: null },
          201
        );
      } catch {
        return v1Json(request, { ok: false, error: 'Save track error' }, 502);
      }
    }

    if (request.method === 'DELETE') {
      try {
        const res = await supabaseServiceFetch(
          env,
          `user_saved_tracks?user_id=eq.${encodeURIComponent(userId)}&track_id=eq.${encodeURIComponent(trackId)}`,
          { method: 'DELETE', headers: { Prefer: 'return=minimal' } }
        );
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Unable to remove saved track' }, 500);
        }
        return v1Json(request, {
          ok: true,
          data: { track_id: trackId, saved: false },
          next_cursor: null,
          error: null,
        });
      } catch {
        return v1Json(request, { ok: false, error: 'Delete saved track error' }, 502);
      }
    }

    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  // GET / POST /api/v1/me/playlists
  if (pathname === '/api/v1/me/playlists') {
    if (request.method === 'GET') {
      const limit = parsePageLimit(url.searchParams.get('limit'), 25, 100);
      const cursor = decodeCursor(url.searchParams.get('cursor'));
      const cursorFilter = cursor ? `&updated_at=lt.${encodeURIComponent(cursor)}` : '';
      try {
        const res = await supabaseServiceFetch(
          env,
          `user_playlists?user_id=eq.${encodeURIComponent(userId)}${cursorFilter}&select=id,title,description,is_public,created_at,updated_at,playlist_tracks(track_id,position)&order=updated_at.desc&limit=${limit + 1}`
        );
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Failed to load playlists' }, 500);
        }
        const rows = await res.json();
        const hasMore = Array.isArray(rows) && rows.length > limit;
        const items = hasMore ? rows.slice(0, limit) : rows || [];
        const nextCursor = hasMore ? items[items.length - 1]?.updated_at || null : null;

        return v1Json(request, {
          ok: true,
          data: items.map((pl) => ({
            id: pl.id,
            title: pl.title,
            description: pl.description,
            is_public: pl.is_public,
            created_at: pl.created_at,
            updated_at: pl.updated_at,
            track_count: Array.isArray(pl.playlist_tracks) ? pl.playlist_tracks.length : 0,
            tracks: Array.isArray(pl.playlist_tracks)
              ? pl.playlist_tracks.sort((a, b) => a.position - b.position)
              : [],
          })),
          next_cursor: nextCursor,
          error: null,
        });
      } catch {
        return v1Json(request, { ok: false, error: 'Playlists lookup error' }, 502);
      }
    }

    if (request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return v1Json(request, { ok: false, error: 'Invalid JSON request body' }, 400);
      }
      const title = String(body?.title || '').trim();
      if (title.length < 1 || title.length > 120) {
        return v1Json(
          request,
          { ok: false, error: 'Playlist title must be between 1 and 120 characters' },
          400
        );
      }
      const description = body?.description ? String(body.description).trim().slice(0, 500) : null;
      const isPublic = Boolean(body?.is_public);

      try {
        const res = await supabaseServiceFetch(env, 'user_playlists', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: userId,
            title,
            description,
            is_public: isPublic,
          }),
        });
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Failed to create playlist' }, 500);
        }
        const rows = await res.json();
        return v1Json(
          request,
          {
            ok: true,
            data: Array.isArray(rows) ? rows[0] : rows,
            next_cursor: null,
            error: null,
          },
          201
        );
      } catch {
        return v1Json(request, { ok: false, error: 'Create playlist error' }, 502);
      }
    }

    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  // POST /api/v1/me/playlists/:id/tracks  &  DELETE /api/v1/me/playlists/:id/tracks/:trackId
  const playlistTracksMatch = pathname.match(
    /^\/api\/v1\/me\/playlists\/([^/]+)\/tracks(?:\/([^/]+))?$/
  );
  if (playlistTracksMatch) {
    const playlistId = decodeURIComponent(playlistTracksMatch[1] || '').trim();
    const pathTrackId = playlistTracksMatch[2]
      ? decodeURIComponent(playlistTracksMatch[2]).trim()
      : null;

    if (!UUID_RE.test(playlistId)) {
      return v1Json(request, { ok: false, error: 'Valid playlist UUID is required' }, 400);
    }

    // Verify playlist ownership strictly server-side
    try {
      const ownRes = await supabaseServiceFetch(
        env,
        `user_playlists?id=eq.${encodeURIComponent(playlistId)}&user_id=eq.${encodeURIComponent(userId)}&select=id&limit=1`
      );
      const ownRows = ownRes.ok ? await ownRes.json() : [];
      if (!Array.isArray(ownRows) || ownRows.length === 0) {
        return v1Json(request, { ok: false, error: 'Playlist not found or access denied' }, 404);
      }
    } catch {
      return v1Json(request, { ok: false, error: 'Playlist verification error' }, 502);
    }

    if (request.method === 'POST' && !pathTrackId) {
      let body;
      try {
        body = await request.json();
      } catch {
        return v1Json(request, { ok: false, error: 'Invalid JSON request body' }, 400);
      }
      const trackId = String(body?.track_id || '').trim();
      if (!UUID_RE.test(trackId)) {
        return v1Json(request, { ok: false, error: 'Valid track_id UUID is required' }, 400);
      }
      const position =
        Number.isFinite(Number(body?.position)) && Number(body.position) >= 0
          ? Math.floor(Number(body.position))
          : 0;

      try {
        const res = await supabaseServiceFetch(
          env,
          'playlist_tracks?on_conflict=playlist_id,track_id',
          {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
            body: JSON.stringify({
              playlist_id: playlistId,
              track_id: trackId,
              position,
            }),
          }
        );
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Failed to add track to playlist' }, 500);
        }
        // Touch parent playlist updated_at
        await supabaseServiceFetch(
          env,
          `user_playlists?id=eq.${encodeURIComponent(playlistId)}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ updated_at: new Date().toISOString() }),
          }
        ).catch(() => {});

        return v1Json(
          request,
          {
            ok: true,
            data: { playlist_id: playlistId, track_id: trackId, position },
            next_cursor: null,
            error: null,
          },
          201
        );
      } catch {
        return v1Json(request, { ok: false, error: 'Add playlist track error' }, 502);
      }
    }

    if (request.method === 'DELETE' && pathTrackId) {
      if (!UUID_RE.test(pathTrackId)) {
        return v1Json(request, { ok: false, error: 'Valid trackId UUID is required' }, 400);
      }
      try {
        const res = await supabaseServiceFetch(
          env,
          `playlist_tracks?playlist_id=eq.${encodeURIComponent(playlistId)}&track_id=eq.${encodeURIComponent(pathTrackId)}`,
          { method: 'DELETE', headers: { Prefer: 'return=minimal' } }
        );
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Failed to remove track from playlist' }, 500);
        }
        return v1Json(request, {
          ok: true,
          data: { playlist_id: playlistId, track_id: pathTrackId, removed: true },
          next_cursor: null,
          error: null,
        });
      } catch {
        return v1Json(request, { ok: false, error: 'Remove playlist track error' }, 502);
      }
    }

    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  // GET / PUT /api/v1/me/playback-state
  if (pathname === '/api/v1/me/playback-state') {
    if (request.method === 'GET') {
      try {
        const res = await supabaseServiceFetch(
          env,
          `user_playback_state?user_id=eq.${encodeURIComponent(userId)}&select=track_id,position_ms,ayah_key,queue_ids,is_playing,playback_rate,updated_at&limit=1`
        );
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Failed to load playback state' }, 500);
        }
        const rows = await res.json();
        return v1Json(request, {
          ok: true,
          data: Array.isArray(rows) ? rows[0] || null : null,
          next_cursor: null,
          error: null,
        });
      } catch {
        return v1Json(request, { ok: false, error: 'Playback state lookup error' }, 502);
      }
    }

    if (request.method === 'PUT') {
      let body;
      try {
        body = await request.json();
      } catch {
        return v1Json(request, { ok: false, error: 'Invalid JSON request body' }, 400);
      }
      const validated = validatePlaybackStatePayload(body);
      if (!validated.ok) {
        return v1Json(request, { ok: false, error: validated.error }, 400);
      }

      try {
        const res = await supabaseServiceFetch(
          env,
          'user_playback_state?on_conflict=user_id',
          {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
            body: JSON.stringify({
              user_id: userId,
              ...validated.record,
            }),
          }
        );
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Failed to persist playback state' }, 500);
        }
        const rows = await res.json();
        return v1Json(request, {
          ok: true,
          data: Array.isArray(rows) ? rows[0] || validated.record : validated.record,
          next_cursor: null,
          error: null,
        });
      } catch {
        return v1Json(request, { ok: false, error: 'Playback state persist error' }, 502);
      }
    }

    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  // POST / DELETE /api/v1/me/push-token (Android FCM / iOS APNs / Web Push)
  if (pathname === '/api/v1/me/push-token') {
    if (request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return v1Json(request, { ok: false, error: 'Invalid JSON request body' }, 400);
      }
      const platform = String(body?.platform || 'android_fcm').trim().toLowerCase();
      const token = String(body?.token || '').trim();
      const deviceName = body?.device_name ? String(body.device_name).trim().slice(0, 80) : null;
      if (!['android_fcm', 'ios_apns', 'web_push'].includes(platform)) {
        return v1Json(request, { ok: false, error: 'platform must be android_fcm, ios_apns, or web_push' }, 400);
      }
      if (token.length < 16 || token.length > 512) {
        return v1Json(request, { ok: false, error: 'Valid push token is required' }, 400);
      }
      try {
        const res = await supabaseServiceFetch(env, 'user_push_tokens?on_conflict=user_id,token', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            user_id: userId,
            platform,
            token,
            device_name: deviceName,
            updated_at: new Date().toISOString(),
          }),
        });
        if (!res.ok) {
          return v1Json(request, { ok: false, error: 'Failed to register push token' }, 500);
        }
        return v1Json(
          request,
          { ok: true, data: { registered: true, platform }, next_cursor: null, error: null },
          201
        );
      } catch {
        return v1Json(request, { ok: false, error: 'Push token registration error' }, 502);
      }
    }

    if (request.method === 'DELETE') {
      const token = String(url.searchParams.get('token') || '').trim();
      if (!token) {
        return v1Json(request, { ok: false, error: 'token query param is required' }, 400);
      }
      await supabaseServiceFetch(
        env,
        `user_push_tokens?user_id=eq.${encodeURIComponent(userId)}&token=eq.${encodeURIComponent(token)}`,
        { method: 'DELETE', headers: { Prefer: 'return=minimal' } }
      ).catch(() => {});
      return v1Json(request, { ok: true, data: { removed: true }, next_cursor: null, error: null });
    }

    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  return v1Json(request, { ok: false, error: 'Unknown /api/v1 endpoint' }, 404);
}
