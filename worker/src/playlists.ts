// ============================================================================
// Taffarus Playlists API — Cloudflare Worker Module (JWT-authenticated)
// Routes:
//   GET    /api/playlists
//   POST   /api/playlists
//   PATCH  /api/playlists/:id
//   DELETE /api/playlists/:id
//   POST   /api/playlists/:id/items
//   DELETE /api/playlists/:id/items/:trackId
// ============================================================================

import { requireAuth } from '../authMiddleware.js';

export interface PlaylistWorkerEnv {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
}

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_VISIBILITIES = new Set(['private', 'public', 'unlisted']);

function jsonResp(
  body: unknown,
  status = 200,
  cors: Record<string, string> = {},
  cacheSec = 0
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSec > 0 ? `public, max-age=${cacheSec}` : 'no-store',
    },
  });
}

function getSbConfig(env: PlaylistWorkerEnv) {
  const url = String(env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || '').trim();
  return { url, key };
}

async function sbRest(
  env: PlaylistWorkerEnv,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const { url, key } = getSbConfig(env);
  const headers = new Headers(init.headers || {});
  if (key) {
    headers.set('apikey', key);
    headers.set('Authorization', `Bearer ${key}`);
  }
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${url}/rest/v1/${path}`, { ...init, headers });
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

async function verifyPlaylistOwnership(
  env: PlaylistWorkerEnv,
  playlistId: string,
  userId: string
): Promise<{ ok: boolean; status: number; playlist?: any; error?: string }> {
  const res = await sbRest(
    env,
    `playlists?id=eq.${encodeURIComponent(playlistId)}&select=id,owner_actor_id,title,description,visibility,cover_url,created_at,updated_at&limit=1`
  );
  if (!res.ok) {
    return { ok: false, status: 503, error: 'Playlists service temporarily unavailable' };
  }
  const rows = (await res.json().catch(() => [])) as any[];
  const pl = Array.isArray(rows) ? rows[0] : null;
  if (!pl) {
    return { ok: false, status: 404, error: 'Playlist not found' };
  }
  if (pl.owner_actor_id !== userId && pl.owner_actor_id !== `user:${userId}`) {
    return { ok: false, status: 403, error: 'You do not have permission to modify this playlist' };
  }
  return { ok: true, status: 200, playlist: pl };
}

async function handleListPlaylists(
  userId: string,
  env: PlaylistWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const ownerFilter = `in.(${encodeURIComponent(userId)},${encodeURIComponent(`user:${userId}`)})`;
  const plRes = await sbRest(
    env,
    `playlists?owner_actor_id=${ownerFilter}&select=id,owner_actor_id,title,description,visibility,is_editorial,cover_url,created_at,updated_at&order=updated_at.desc&limit=100`
  );
  if (!plRes.ok) {
    return jsonResp({ ok: true, playlists: [], degraded: true }, 200, cors, 0);
  }
  const playlists = (await plRes.json().catch(() => [])) as any[];
  if (!Array.isArray(playlists) || playlists.length === 0) {
    return jsonResp({ ok: true, playlists: [] }, 200, cors, 0);
  }

  const playlistIds = playlists.map((p) => p.id).filter((id) => UUID_RE.test(String(id)));
  const itemsByPlaylist = new Map<string, { trackIds: string[]; artworkUrls: string[] }>();
  playlistIds.forEach((id) => itemsByPlaylist.set(id, { trackIds: [], artworkUrls: [] }));

  if (playlistIds.length > 0) {
    const inClause = playlistIds.map((id) => encodeURIComponent(id)).join(',');
    const itemsRes = await sbRest(
      env,
      `playlist_items?playlist_id=in.(${inClause})&select=playlist_id,track_id,position,added_at&order=position.asc,added_at.asc&limit=1500`
    );
    if (itemsRes.ok) {
      const items = (await itemsRes.json().catch(() => [])) as any[];
      const firstTrackIds = new Set<string>();
      for (const item of items) {
        const bucket = itemsByPlaylist.get(item.playlist_id);
        if (!bucket) continue;
        bucket.trackIds.push(item.track_id);
        if (bucket.trackIds.length <= 4 && UUID_RE.test(String(item.track_id))) {
          firstTrackIds.add(item.track_id);
        }
      }

      if (firstTrackIds.size > 0) {
        const trackIn = Array.from(firstTrackIds).slice(0, 120).join(',');
        const trRes = await sbRest(
          env,
          `public_verified_tracks?id=in.(${trackIn})&select=id,cover_url,reciter_avatar_url&limit=120`
        );
        if (trRes.ok) {
          const tracks = (await trRes.json().catch(() => [])) as any[];
          const coverByTrack = new Map<string, string>();
          for (const t of tracks) {
            const art = t.cover_url || t.reciter_avatar_url || '';
            if (art) coverByTrack.set(t.id, art);
          }
          for (const bucket of itemsByPlaylist.values()) {
            const arts: string[] = [];
            for (const tid of bucket.trackIds.slice(0, 4)) {
              const art = coverByTrack.get(tid);
              if (art && !arts.includes(art)) arts.push(art);
            }
            bucket.artworkUrls = arts;
          }
        }
      }
    }
  }

  const enriched = playlists.map((p) => {
    const bucket = itemsByPlaylist.get(p.id) || { trackIds: [], artworkUrls: [] };
    return {
      id: p.id,
      title: p.title,
      description: p.description || '',
      visibility: p.visibility || 'private',
      is_editorial: Boolean(p.is_editorial),
      cover_url: p.cover_url || bucket.artworkUrls[0] || null,
      track_count: bucket.trackIds.length,
      track_ids: bucket.trackIds,
      artwork_urls: bucket.artworkUrls,
      created_at: p.created_at,
      updated_at: p.updated_at,
    };
  });

  return jsonResp({ ok: true, playlists: enriched }, 200, cors, 0);
}

async function handleCreatePlaylist(
  request: Request,
  userId: string,
  env: PlaylistWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const title = sanitizeText(body.title ?? body.name, 120);
  if (!title) {
    return jsonResp({ ok: false, error: 'Playlist title is required' }, 400, cors);
  }
  const description = sanitizeText(body.description, 400);
  const rawVis = typeof body.visibility === 'string' ? body.visibility.toLowerCase() : 'private';
  const visibility = ALLOWED_VISIBILITIES.has(rawVis) ? rawVis : 'private';

  const insertRes = await sbRest(env, 'playlists', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      owner_actor_id: userId,
      title,
      description,
      visibility,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!insertRes.ok) {
    const errText = await insertRes.text().catch(() => '');
    return jsonResp({ ok: false, error: 'Failed to create playlist', detail: errText.slice(0, 180) }, 502, cors);
  }
  const createdRows = (await insertRes.json().catch(() => [])) as any[];
  const created = Array.isArray(createdRows) ? createdRows[0] : null;
  if (!created?.id) {
    return jsonResp({ ok: false, error: 'Playlist creation did not return a record' }, 500, cors);
  }

  const initialTrackIds: string[] = [];
  if (typeof body.track_id === 'string' && UUID_RE.test(body.track_id.trim())) {
    initialTrackIds.push(body.track_id.trim());
  }
  if (Array.isArray(body.track_ids)) {
    for (const rawId of body.track_ids) {
      if (typeof rawId === 'string' && UUID_RE.test(rawId.trim()) && !initialTrackIds.includes(rawId.trim())) {
        initialTrackIds.push(rawId.trim());
      }
    }
  }

  if (initialTrackIds.length > 0) {
    const rowsToInsert = initialTrackIds.slice(0, 100).map((trackId, idx) => ({
      playlist_id: created.id,
      track_id: trackId,
      position: idx,
    }));
    await sbRest(env, 'playlist_items?on_conflict=playlist_id,track_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates' },
      body: JSON.stringify(rowsToInsert),
    }).catch(() => {});
  }

  return jsonResp(
    {
      ok: true,
      playlist: {
        id: created.id,
        title: created.title,
        description: created.description || '',
        visibility: created.visibility || 'private',
        cover_url: created.cover_url || null,
        track_count: initialTrackIds.length,
        track_ids: initialTrackIds,
        artwork_urls: [],
        created_at: created.created_at,
        updated_at: created.updated_at,
      },
    },
    201,
    cors
  );
}

async function handlePatchPlaylist(
  request: Request,
  userId: string,
  env: PlaylistWorkerEnv,
  playlistId: string,
  cors: Record<string, string>
): Promise<Response> {
  if (!UUID_RE.test(playlistId)) {
    return jsonResp({ ok: false, error: 'Invalid playlist id' }, 400, cors);
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const ownership = await verifyPlaylistOwnership(env, playlistId, userId);
  if (!ownership.ok) {
    return jsonResp({ ok: false, error: ownership.error }, ownership.status, cors);
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.title !== undefined || body.name !== undefined) {
    const t = sanitizeText(body.title ?? body.name, 120);
    if (!t) return jsonResp({ ok: false, error: 'Title cannot be empty' }, 400, cors);
    patch.title = t;
  }
  if (body.description !== undefined) {
    patch.description = sanitizeText(body.description, 400);
  }
  if (typeof body.visibility === 'string') {
    const vis = body.visibility.toLowerCase();
    if (!ALLOWED_VISIBILITIES.has(vis)) {
      return jsonResp({ ok: false, error: 'Invalid visibility value' }, 400, cors);
    }
    patch.visibility = vis;
  }

  const res = await sbRest(env, `playlists?id=eq.${encodeURIComponent(playlistId)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    return jsonResp({ ok: false, error: 'Failed to update playlist' }, 502, cors);
  }
  const rows = (await res.json().catch(() => [])) as any[];
  return jsonResp({ ok: true, playlist: rows[0] || ownership.playlist }, 200, cors);
}

async function handleDeletePlaylist(
  userId: string,
  env: PlaylistWorkerEnv,
  playlistId: string,
  cors: Record<string, string>
): Promise<Response> {
  if (!UUID_RE.test(playlistId)) {
    return jsonResp({ ok: false, error: 'Invalid playlist id' }, 400, cors);
  }
  const ownership = await verifyPlaylistOwnership(env, playlistId, userId);
  if (!ownership.ok) {
    return jsonResp({ ok: false, error: ownership.error }, ownership.status, cors);
  }
  const delRes = await sbRest(env, `playlists?id=eq.${encodeURIComponent(playlistId)}`, {
    method: 'DELETE',
  });
  if (!delRes.ok) {
    return jsonResp({ ok: false, error: 'Failed to delete playlist' }, 502, cors);
  }
  return jsonResp({ ok: true, deleted: playlistId }, 200, cors);
}

async function handleAddPlaylistItem(
  request: Request,
  userId: string,
  env: PlaylistWorkerEnv,
  playlistId: string,
  cors: Record<string, string>
): Promise<Response> {
  if (!UUID_RE.test(playlistId)) {
    return jsonResp({ ok: false, error: 'Invalid playlist id' }, 400, cors);
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const trackId = typeof body.track_id === 'string' ? body.track_id.trim() : '';
  if (!UUID_RE.test(trackId)) {
    return jsonResp({ ok: false, error: 'Valid track_id UUID is required' }, 400, cors);
  }

  const ownership = await verifyPlaylistOwnership(env, playlistId, userId);
  if (!ownership.ok) {
    return jsonResp({ ok: false, error: ownership.error }, ownership.status, cors);
  }

  // Find current max position
  const posRes = await sbRest(
    env,
    `playlist_items?playlist_id=eq.${encodeURIComponent(playlistId)}&select=position&order=position.desc&limit=1`
  );
  let nextPos = 0;
  if (posRes.ok) {
    const posRows = (await posRes.json().catch(() => [])) as any[];
    if (Array.isArray(posRows) && posRows[0] && Number.isFinite(Number(posRows[0].position))) {
      nextPos = Number(posRows[0].position) + 1;
    }
  }

  const addRes = await sbRest(env, 'playlist_items?on_conflict=playlist_id,track_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({
      playlist_id: playlistId,
      track_id: trackId,
      position: nextPos,
    }),
  });
  if (!addRes.ok) {
    return jsonResp({ ok: false, error: 'Failed to add track to playlist' }, 502, cors);
  }

  await sbRest(env, `playlists?id=eq.${encodeURIComponent(playlistId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ updated_at: new Date().toISOString() }),
  }).catch(() => {});

  return jsonResp({ ok: true, playlist_id: playlistId, track_id: trackId }, 200, cors);
}

async function handleRemovePlaylistItem(
  userId: string,
  env: PlaylistWorkerEnv,
  playlistId: string,
  trackId: string,
  cors: Record<string, string>
): Promise<Response> {
  if (!UUID_RE.test(playlistId) || !UUID_RE.test(trackId)) {
    return jsonResp({ ok: false, error: 'Invalid playlist_id or track_id' }, 400, cors);
  }
  const ownership = await verifyPlaylistOwnership(env, playlistId, userId);
  if (!ownership.ok) {
    return jsonResp({ ok: false, error: ownership.error }, ownership.status, cors);
  }

  const delRes = await sbRest(
    env,
    `playlist_items?playlist_id=eq.${encodeURIComponent(playlistId)}&track_id=eq.${encodeURIComponent(trackId)}`,
    { method: 'DELETE' }
  );
  if (!delRes.ok) {
    return jsonResp({ ok: false, error: 'Failed to remove track from playlist' }, 502, cors);
  }

  await sbRest(env, `playlists?id=eq.${encodeURIComponent(playlistId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ updated_at: new Date().toISOString() }),
  }).catch(() => {});

  return jsonResp({ ok: true, playlist_id: playlistId, removed_track_id: trackId }, 200, cors);
}

export async function handlePlaylistsRoutes(
  request: Request,
  env: PlaylistWorkerEnv,
  url: URL,
  cors: Record<string, string>
): Promise<Response | null> {
  const { pathname } = url;
  if (pathname !== '/api/playlists' && !pathname.startsWith('/api/playlists/')) {
    return null;
  }

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return jsonResp({ ok: false, error: 'Authentication required.' }, 401, cors, 0);
  }
  const userId = auth.user.id;

  if (pathname === '/api/playlists') {
    if (request.method === 'GET') return handleListPlaylists(userId, env, cors);
    if (request.method === 'POST') return handleCreatePlaylist(request, userId, env, cors);
    return jsonResp({ ok: false, error: 'Method not allowed' }, 405, cors);
  }

  // /api/playlists/:id/items/:trackId
  const itemDelMatch = pathname.match(/^\/api\/playlists\/([^/]+)\/items\/([^/]+)$/);
  if (itemDelMatch) {
    if (request.method === 'DELETE') {
      return handleRemovePlaylistItem(
        userId,
        env,
        decodeURIComponent(itemDelMatch[1]),
        decodeURIComponent(itemDelMatch[2]),
        cors
      );
    }
    return jsonResp({ ok: false, error: 'Method not allowed' }, 405, cors);
  }

  // /api/playlists/:id/items
  const itemAddMatch = pathname.match(/^\/api\/playlists\/([^/]+)\/items$/);
  if (itemAddMatch) {
    if (request.method === 'POST') {
      return handleAddPlaylistItem(request, userId, env, decodeURIComponent(itemAddMatch[1]), cors);
    }
    return jsonResp({ ok: false, error: 'Method not allowed' }, 405, cors);
  }

  // /api/playlists/:id
  const singleMatch = pathname.match(/^\/api\/playlists\/([^/]+)$/);
  if (singleMatch) {
    const pid = decodeURIComponent(singleMatch[1]);
    if (request.method === 'PATCH') return handlePatchPlaylist(request, userId, env, pid, cors);
    if (request.method === 'DELETE') return handleDeletePlaylist(userId, env, pid, cors);
    return jsonResp({ ok: false, error: 'Method not allowed' }, 405, cors);
  }

  return jsonResp({ ok: false, error: 'Playlist endpoint not found' }, 404, cors);
}
