// ============================================================================
// Taffarus Collection, Listener Profiles, Follow Graph & Save for Later API
// Routes:
//   GET    /api/collection/mixes?actor_id=...
//   GET    /api/collection/playlists?actor_id=...&sort=recents|az
//   GET    /api/collection/albums?actor_id=...
//   GET    /api/collection/tracks?actor_id=...
//   GET    /api/collection/books?actor_id=...
//   GET    /api/collection/profiles?actor_id=...&tab=users|creators
//   GET    /api/collection/saved?actor_id=...
//   POST   /api/collection/toggle
//   GET    /api/profiles/me?actor_id=...
//   POST   /api/profiles/me
//   PATCH  /api/profiles/me
//   POST   /api/profiles/follow
//   GET    /api/profiles/:handle
// ============================================================================

export interface CollectionWorkerEnv {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
}

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTOR_RE = /^[a-zA-Z0-9_.:-]{4,96}$/;
const HANDLE_RE = /^[a-z0-9_]{3,32}$/;

const VALID_BUCKETS = new Set([
  'liked_track',
  'saved_album',
  'saved_book',
  'saved_mix',
  'save_for_later',
]);
const VALID_ENTITY_TYPES = new Set(['track', 'release', 'book', 'mix', 'radio', 'clip']);
const VALID_TARGET_TYPES = new Set(['user_profile', 'creator']);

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

function getSbConfig(env: CollectionWorkerEnv) {
  const url = String(env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || '').trim();
  return { url, key };
}

async function sbRest(
  env: CollectionWorkerEnv,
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

function extractActorId(request: Request, url: URL, body?: Record<string, unknown>): string {
  const raw =
    (typeof body?.actor_id === 'string' ? body.actor_id : '') ||
    url.searchParams.get('actor_id') ||
    request.headers.get('X-Lawaih-Actor') ||
    request.headers.get('X-Lawaih-User') ||
    '';
  const trimmed = raw.trim();
  return ACTOR_RE.test(trimmed) ? trimmed : '';
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function normalizeHandle(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 32);
}

function slugify(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeTrackRow(t: any) {
  return {
    id: t.id,
    title: t.title,
    reciter_id: t.reciter_id,
    category_id: t.category_id,
    category_slug: t.category_slug || null,
    category_name: t.category_name || null,
    surah_number: t.surah_number ?? null,
    release_id: t.release_id ?? null,
    album_or_collection: t.album_or_collection || 'Taffarus',
    cover_url: t.cover_url || t.reciter_avatar_url || null,
    audio_64k_url: t.audio_64k_url || null,
    audio_320k_url: t.audio_320k_url || null,
    duration_sec: Number(t.duration_sec) || 0,
    is_featured: Boolean(t.is_featured),
    is_live_stream: Boolean(t.is_live_stream),
    created_at: t.created_at || null,
    reciter: {
      id: t.reciter_id,
      name: t.reciter_name || 'Verified Reciter',
      slug: t.reciter_slug || slugify(t.reciter_name || 'reciter'),
      role: t.reciter_creator_role || t.reciter_role || 'scholar',
      avatar_url: t.reciter_avatar_url || null,
      verified_badge: Boolean(t.reciter_verified),
      monthly_listeners_display: t.reciter_listeners || '',
    },
    category: t.category_slug
      ? {
          id: t.category_id,
          slug: t.category_slug,
          name: t.category_name || t.category_slug,
          gradient_colors: ['#162424', '#0F1112'],
          sort_order: 0,
          is_active: true,
        }
      : null,
  };
}

async function fetchCollectionRows(
  env: CollectionWorkerEnv,
  actorId: string,
  bucket: string,
  limit = 200
): Promise<any[]> {
  if (!actorId) return [];
  const res = await sbRest(
    env,
    `user_collection_items?actor_id=eq.${encodeURIComponent(actorId)}&bucket=eq.${encodeURIComponent(
      bucket
    )}&select=actor_id,bucket,entity_type,entity_id,metadata,created_at&order=created_at.desc&limit=${limit}`
  );
  if (!res.ok) return [];
  const rows = (await res.json().catch(() => [])) as any[];
  return Array.isArray(rows) ? rows : [];
}

async function hydrateTracksByIds(env: CollectionWorkerEnv, ids: string[]): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  const uuids = Array.from(new Set(ids.filter((id) => UUID_RE.test(String(id))))).slice(0, 150);
  if (uuids.length === 0) return map;
  const res = await sbRest(
    env,
    `public_verified_tracks?id=in.(${uuids.join(',')})&select=id,title,reciter_id,reciter_name,reciter_slug,reciter_avatar_url,reciter_verified,category_id,category_slug,category_name,surah_number,release_id,album_or_collection,cover_url,audio_64k_url,audio_320k_url,duration_sec,is_featured,is_live_stream,created_at&limit=150`
  );
  if (!res.ok) return map;
  const rows = (await res.json().catch(() => [])) as any[];
  if (Array.isArray(rows)) {
    rows.forEach((r) => map.set(r.id, normalizeTrackRow(r)));
  }
  return map;
}

async function hydrateReleasesByIds(env: CollectionWorkerEnv, ids: string[]): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  const uuids = Array.from(new Set(ids.filter((id) => UUID_RE.test(String(id))))).slice(0, 100);
  if (uuids.length === 0) return map;
  const res = await sbRest(
    env,
    `releases?id=in.(${uuids.join(',')})&select=id,slug,creator_id,release_type,title,description,cover_url,release_year,language,published_at&limit=100`
  );
  if (!res.ok) return map;
  const rels = (await res.json().catch(() => [])) as any[];
  if (!Array.isArray(rels) || rels.length === 0) return map;

  const creatorIds = Array.from(
    new Set(rels.map((r) => r.creator_id).filter((id) => UUID_RE.test(String(id))))
  );
  const creatorMap = new Map<string, any>();
  if (creatorIds.length > 0) {
    const recRes = await sbRest(
      env,
      `public_verified_reciters?id=in.(${creatorIds.join(',')})&select=id,name,slug,role,creator_role,avatar_url,verified_badge&limit=100`
    );
    if (recRes.ok) {
      const recs = (await recRes.json().catch(() => [])) as any[];
      if (Array.isArray(recs)) recs.forEach((c) => creatorMap.set(c.id, c));
    }
  }
  rels.forEach((rel) => {
    const creator = creatorMap.get(rel.creator_id) || null;
    map.set(rel.id, {
      ...rel,
      cover_url: rel.cover_url || creator?.avatar_url || null,
      creator,
    });
  });
  return map;
}

async function hydrateBooksByIds(env: CollectionWorkerEnv, ids: string[]): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  const uuids = Array.from(new Set(ids.filter((id) => UUID_RE.test(String(id))))).slice(0, 100);
  if (uuids.length === 0) return map;
  const res = await sbRest(
    env,
    `public_verified_books?id=in.(${uuids.join(',')})&select=id,title,author_id,author_name,language,category,cover_url,pdf_url,page_count,file_size_mb,description,is_featured&limit=100`
  );
  if (!res.ok) return map;
  const rows = (await res.json().catch(() => [])) as any[];
  if (Array.isArray(rows)) {
    rows.forEach((b) =>
      map.set(b.id, {
        ...b,
        author: {
          id: b.author_id,
          name: b.author_name || 'Sunni Scholar',
          slug: slugify(b.author_name || 'scholar'),
          era: 'Classical',
          is_verified_sunni: true,
        },
      })
    );
  }
  return map;
}

// ----------------------------------------------------------------------------
// Route Handlers
// ----------------------------------------------------------------------------
async function handleCollectionMixes(
  actorId: string,
  env: CollectionWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const [savedRows, liveRes] = await Promise.all([
    fetchCollectionRows(env, actorId, 'saved_mix', 100),
    sbRest(
      env,
      'public_verified_live_streams?select=id,slug,title,subtitle,stream_url,cover_url,category,is_verified_sunni,sort_order&order=sort_order.asc&limit=24'
    ),
  ]);
  const liveStreams = liveRes.ok ? ((await liveRes.json().catch(() => [])) as any[]) : [];
  const savedIds = savedRows.map((r) => r.entity_id);
  const savedSet = new Set(savedIds);
  const mixes = savedRows
    .filter((r) => r.entity_type === 'mix')
    .map((r) => ({
      id: r.entity_id,
      title: r.metadata?.title || 'Taffarus Mix',
      subtitle: r.metadata?.subtitle || 'Saved Mix',
      cover_url: r.metadata?.cover_url || null,
      created_at: r.created_at,
      metadata: r.metadata || {},
    }));
  const savedRadios = savedRows
    .filter((r) => r.entity_type === 'radio')
    .map((r) => {
      const liveMatch = Array.isArray(liveStreams)
        ? liveStreams.find((s) => s.id === r.entity_id || `radio-live-${s.id}` === r.entity_id)
        : null;
      return (
        liveMatch || {
          id: r.entity_id,
          title: r.metadata?.title || '24/7 Radio',
          subtitle: r.metadata?.subtitle || 'Live Stream',
          cover_url: r.metadata?.cover_url || null,
          stream_url: r.metadata?.stream_url || null,
          is_live_stream: true,
        }
      );
    });

  return jsonResp(
    {
      mixes,
      radios: savedRadios,
      featured_radios: Array.isArray(liveStreams)
        ? liveStreams.map((s) => ({ ...s, saved: savedSet.has(s.id) }))
        : [],
      saved_ids: savedIds,
    },
    200,
    cors
  );
}

async function handleCollectionPlaylists(
  actorId: string,
  sort: string,
  env: CollectionWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  if (!actorId) return jsonResp({ playlists: [] }, 200, cors);
  const order = sort === 'az' ? 'title.asc' : 'updated_at.desc';
  const res = await sbRest(
    env,
    `playlists?owner_actor_id=eq.${encodeURIComponent(
      actorId
    )}&select=id,owner_actor_id,title,description,visibility,is_editorial,cover_url,created_at,updated_at&order=${order}&limit=100`
  );
  if (!res.ok) return jsonResp({ playlists: [], degraded: true }, 200, cors);
  const playlists = (await res.json().catch(() => [])) as any[];
  if (!Array.isArray(playlists) || playlists.length === 0) {
    return jsonResp({ playlists: [] }, 200, cors);
  }
  const ids = playlists.map((p) => p.id).filter((id) => UUID_RE.test(String(id)));
  const countMap = new Map<string, number>();
  if (ids.length > 0) {
    const itRes = await sbRest(
      env,
      `playlist_items?playlist_id=in.(${ids.join(',')})&select=playlist_id,track_id&limit=1500`
    );
    if (itRes.ok) {
      const items = (await itRes.json().catch(() => [])) as any[];
      if (Array.isArray(items)) {
        for (const it of items) {
          countMap.set(it.playlist_id, (countMap.get(it.playlist_id) || 0) + 1);
        }
      }
    }
  }
  return jsonResp(
    {
      playlists: playlists.map((p) => ({
        ...p,
        track_count: countMap.get(p.id) || 0,
      })),
    },
    200,
    cors
  );
}

async function handleCollectionAlbums(
  actorId: string,
  env: CollectionWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const rows = await fetchCollectionRows(env, actorId, 'saved_album', 100);
  const relMap = await hydrateReleasesByIds(
    env,
    rows.map((r) => r.entity_id)
  );
  const albums = rows.map((r) => {
    const rel = relMap.get(r.entity_id);
    return (
      rel || {
        id: r.entity_id,
        slug: r.metadata?.slug || r.entity_id,
        title: r.metadata?.title || 'Saved Album',
        release_type: r.metadata?.release_type || 'album',
        cover_url: r.metadata?.cover_url || null,
        creator: r.metadata?.creator_name ? { name: r.metadata.creator_name } : null,
        saved_at: r.created_at,
      }
    );
  });
  return jsonResp({ albums }, 200, cors);
}

async function handleCollectionTracks(
  actorId: string,
  env: CollectionWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const rows = await fetchCollectionRows(env, actorId, 'liked_track', 200);
  const trackMap = await hydrateTracksByIds(
    env,
    rows.map((r) => r.entity_id)
  );
  const tracks = rows
    .map((r) => trackMap.get(r.entity_id))
    .filter(Boolean);
  return jsonResp({ tracks, saved_ids: rows.map((r) => r.entity_id) }, 200, cors);
}

async function handleCollectionBooks(
  actorId: string,
  env: CollectionWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const rows = await fetchCollectionRows(env, actorId, 'saved_book', 120);
  const bookMap = await hydrateBooksByIds(
    env,
    rows.map((r) => r.entity_id)
  );
  const books = rows
    .map((r) => bookMap.get(r.entity_id))
    .filter(Boolean);
  return jsonResp({ books, saved_ids: rows.map((r) => r.entity_id) }, 200, cors);
}

async function handleCollectionProfiles(
  actorId: string,
  tab: string,
  env: CollectionWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const isCreators = tab === 'creators';
  const targetType = isCreators ? 'creator' : 'user_profile';
  const followRes = actorId
    ? await sbRest(
        env,
        `profile_follows?follower_actor_id=eq.${encodeURIComponent(
          actorId
        )}&target_type=eq.${targetType}&select=target_id,created_at&order=created_at.desc&limit=100`
      )
    : null;
  const follows = followRes && followRes.ok ? ((await followRes.json().catch(() => [])) as any[]) : [];
  const targetIds = Array.isArray(follows) ? follows.map((f) => f.target_id).filter(Boolean) : [];

  if (isCreators) {
    let creators: any[] = [];
    const uuids = targetIds.filter((id) => UUID_RE.test(String(id)));
    if (uuids.length > 0) {
      const recRes = await sbRest(
        env,
        `public_verified_reciters?id=in.(${uuids.join(',')})&select=id,name,slug,role,creator_role,avatar_url,verified_badge,monthly_listeners_display&limit=100`
      );
      if (recRes.ok) {
        creators = ((await recRes.json().catch(() => [])) as any[]) || [];
      }
    }
    return jsonResp({ tab: 'creators', creators, followed_ids: targetIds }, 200, cors);
  }

  let followedUsers: any[] = [];
  if (targetIds.length > 0) {
    const inClause = targetIds.map((id) => `"${String(id).replace(/"/g, '')}"`).join(',');
    const uRes = await sbRest(
      env,
      `listener_profiles?actor_id=in.(${encodeURIComponent(
        inClause
      )})&is_public=eq.true&select=actor_id,handle,display_name,bio,avatar_url,is_public,created_at&limit=100`
    );
    if (uRes.ok) {
      followedUsers = ((await uRes.json().catch(() => [])) as any[]) || [];
    }
  }

  // Also return public discoverable listener profiles so users can browse & follow listeners
  const discRes = await sbRest(
    env,
    `listener_profiles?is_public=eq.true&select=actor_id,handle,display_name,bio,avatar_url,is_public,created_at&order=updated_at.desc&limit=24`
  );
  const discover = discRes.ok ? (((await discRes.json().catch(() => [])) as any[]) || []) : [];

  return jsonResp(
    {
      tab: 'users',
      profiles: followedUsers,
      discover_profiles: discover.filter((p) => p.actor_id !== actorId),
      followed_ids: targetIds,
    },
    200,
    cors
  );
}

async function handleCollectionSaved(
  actorId: string,
  env: CollectionWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const rows = await fetchCollectionRows(env, actorId, 'save_for_later', 150);
  const trackIds = rows.filter((r) => r.entity_type === 'track').map((r) => r.entity_id);
  const releaseIds = rows.filter((r) => r.entity_type === 'release').map((r) => r.entity_id);
  const bookIds = rows.filter((r) => r.entity_type === 'book').map((r) => r.entity_id);

  const [trackMap, relMap, bookMap] = await Promise.all([
    hydrateTracksByIds(env, trackIds),
    hydrateReleasesByIds(env, releaseIds),
    hydrateBooksByIds(env, bookIds),
  ]);

  const items = rows.map((r) => {
    let entity: any = null;
    if (r.entity_type === 'track') entity = trackMap.get(r.entity_id) || null;
    else if (r.entity_type === 'release') entity = relMap.get(r.entity_id) || null;
    else if (r.entity_type === 'book') entity = bookMap.get(r.entity_id) || null;
    return {
      entity_type: r.entity_type,
      entity_id: r.entity_id,
      metadata: r.metadata || {},
      saved_at: r.created_at,
      entity,
    };
  });

  return jsonResp({ items }, 200, cors);
}

async function handleCollectionToggle(
  request: Request,
  env: CollectionWorkerEnv,
  url: URL,
  cors: Record<string, string>
): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const actorId = extractActorId(request, url, body);
  if (!actorId) return jsonResp({ error: 'Valid actor_id is required' }, 400, cors);

  const bucket = String(body.bucket || '').trim();
  const entityType = String(body.entity_type || '').trim();
  const entityId = sanitizeText(body.entity_id, 128);
  const metadata =
    body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
      ? body.metadata
      : {};

  if (!VALID_BUCKETS.has(bucket)) {
    return jsonResp({ error: 'Invalid collection bucket' }, 400, cors);
  }
  if (!VALID_ENTITY_TYPES.has(entityType)) {
    return jsonResp({ error: 'Invalid entity_type' }, 400, cors);
  }
  if (!entityId) {
    return jsonResp({ error: 'entity_id is required' }, 400, cors);
  }

  const checkRes = await sbRest(
    env,
    `user_collection_items?actor_id=eq.${encodeURIComponent(actorId)}&bucket=eq.${encodeURIComponent(
      bucket
    )}&entity_type=eq.${encodeURIComponent(entityType)}&entity_id=eq.${encodeURIComponent(
      entityId
    )}&select=entity_id&limit=1`
  );
  const existing = checkRes.ok ? ((await checkRes.json().catch(() => [])) as any[]) : [];
  if (Array.isArray(existing) && existing.length > 0) {
    await sbRest(
      env,
      `user_collection_items?actor_id=eq.${encodeURIComponent(actorId)}&bucket=eq.${encodeURIComponent(
        bucket
      )}&entity_type=eq.${encodeURIComponent(entityType)}&entity_id=eq.${encodeURIComponent(
        entityId
      )}`,
      { method: 'DELETE' }
    );
    return jsonResp({ ok: true, saved: false, bucket, entity_type: entityType, entity_id: entityId }, 200, cors);
  }

  const insRes = await sbRest(env, 'user_collection_items', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({
      actor_id: actorId,
      bucket,
      entity_type: entityType,
      entity_id: entityId,
      metadata,
    }),
  });
  if (!insRes.ok) {
    return jsonResp({ error: 'Could not save collection item' }, 502, cors);
  }
  return jsonResp({ ok: true, saved: true, bucket, entity_type: entityType, entity_id: entityId }, 200, cors);
}

async function handleProfileMe(
  request: Request,
  env: CollectionWorkerEnv,
  url: URL,
  cors: Record<string, string>
): Promise<Response> {
  if (request.method === 'GET') {
    const actorId = extractActorId(request, url);
    if (!actorId) return jsonResp({ profile: null }, 200, cors);
    const res = await sbRest(
      env,
      `listener_profiles?actor_id=eq.${encodeURIComponent(
        actorId
      )}&select=actor_id,user_id,handle,display_name,bio,avatar_url,is_public,created_at,updated_at&limit=1`
    );
    const rows = res.ok ? ((await res.json().catch(() => [])) as any[]) : [];
    return jsonResp({ profile: Array.isArray(rows) ? rows[0] || null : null }, 200, cors);
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const actorId = extractActorId(request, url, body);
  if (!actorId) return jsonResp({ error: 'Valid actor_id is required' }, 400, cors);

  const handle = normalizeHandle(body.handle);
  const displayName = sanitizeText(body.display_name, 80);
  const bio = sanitizeText(body.bio, 240);
  const avatarUrl = sanitizeText(body.avatar_url, 400) || null;
  const isPublic = body.is_public !== false;

  if (!HANDLE_RE.test(handle)) {
    return jsonResp(
      { error: 'Handle must be 3-32 lowercase letters, numbers, or underscores' },
      400,
      cors
    );
  }
  if (!displayName) {
    return jsonResp({ error: 'Display name is required' }, 400, cors);
  }

  const clashRes = await sbRest(
    env,
    `listener_profiles?handle=eq.${encodeURIComponent(handle)}&select=actor_id&limit=1`
  );
  const clashRows = clashRes.ok ? ((await clashRes.json().catch(() => [])) as any[]) : [];
  if (Array.isArray(clashRows) && clashRows[0] && clashRows[0].actor_id !== actorId) {
    return jsonResp({ error: `Handle @${handle} is already taken` }, 409, cors);
  }

  const userIdMatch = actorId.startsWith('user:') && UUID_RE.test(actorId.slice(5))
    ? actorId.slice(5)
    : null;

  const upsertRes = await sbRest(env, 'listener_profiles', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({
      actor_id: actorId,
      user_id: userIdMatch,
      handle,
      display_name: displayName,
      bio,
      avatar_url: avatarUrl,
      is_public: isPublic,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!upsertRes.ok) {
    return jsonResp({ error: 'Failed to save profile' }, 502, cors);
  }
  const saved = (await upsertRes.json().catch(() => [])) as any[];
  return jsonResp({ ok: true, profile: Array.isArray(saved) ? saved[0] : null }, 200, cors);
}

async function handleProfileByHandle(
  rawHandle: string,
  callerActorId: string,
  env: CollectionWorkerEnv,
  cors: Record<string, string>
): Promise<Response> {
  const handle = normalizeHandle(rawHandle);
  if (!HANDLE_RE.test(handle)) {
    return jsonResp({ error: 'Invalid profile handle' }, 400, cors);
  }
  const profRes = await sbRest(
    env,
    `listener_profiles?handle=eq.${encodeURIComponent(
      handle
    )}&select=actor_id,handle,display_name,bio,avatar_url,is_public,created_at&limit=1`
  );
  const rows = profRes.ok ? ((await profRes.json().catch(() => [])) as any[]) : [];
  const profile = Array.isArray(rows) ? rows[0] || null : null;
  if (!profile || (!profile.is_public && profile.actor_id !== callerActorId)) {
    return jsonResp({ error: 'Profile not found' }, 404, cors);
  }

  const [followersRes, playlistsRes, isFollowingRes] = await Promise.all([
    sbRest(
      env,
      `profile_follows?target_type=eq.user_profile&target_id=eq.${encodeURIComponent(
        profile.actor_id
      )}&select=follower_actor_id&limit=500`
    ),
    sbRest(
      env,
      `playlists?owner_actor_id=eq.${encodeURIComponent(
        profile.actor_id
      )}&visibility=eq.public&select=id,title,description,cover_url,created_at,updated_at&order=updated_at.desc&limit=50`
    ),
    callerActorId
      ? sbRest(
          env,
          `profile_follows?follower_actor_id=eq.${encodeURIComponent(
            callerActorId
          )}&target_type=eq.user_profile&target_id=eq.${encodeURIComponent(
            profile.actor_id
          )}&select=target_id&limit=1`
        )
      : Promise.resolve(null),
  ]);

  const followers = followersRes.ok ? ((await followersRes.json().catch(() => [])) as any[]) : [];
  const playlists = playlistsRes.ok ? ((await playlistsRes.json().catch(() => [])) as any[]) : [];
  const followCheck =
    isFollowingRes && isFollowingRes.ok
      ? ((await isFollowingRes.json().catch(() => [])) as any[])
      : [];

  return jsonResp(
    {
      profile: {
        ...profile,
        follower_count: Array.isArray(followers) ? followers.length : 0,
        is_following: Array.isArray(followCheck) && followCheck.length > 0,
      },
      playlists: Array.isArray(playlists) ? playlists : [],
    },
    200,
    cors
  );
}

async function handleProfileFollow(
  request: Request,
  env: CollectionWorkerEnv,
  url: URL,
  cors: Record<string, string>
): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const followerActorId =
    sanitizeText(body.follower_actor_id, 96) || extractActorId(request, url, body);
  const targetType = String(body.target_type || '').trim();
  const targetId = sanitizeText(body.target_id, 128);

  if (!ACTOR_RE.test(followerActorId)) {
    return jsonResp({ error: 'Valid follower_actor_id is required' }, 400, cors);
  }
  if (!VALID_TARGET_TYPES.has(targetType)) {
    return jsonResp({ error: 'Invalid target_type' }, 400, cors);
  }
  if (!targetId || (targetType === 'user_profile' && targetId === followerActorId)) {
    return jsonResp({ error: 'Invalid target_id' }, 400, cors);
  }

  const checkRes = await sbRest(
    env,
    `profile_follows?follower_actor_id=eq.${encodeURIComponent(
      followerActorId
    )}&target_type=eq.${encodeURIComponent(targetType)}&target_id=eq.${encodeURIComponent(
      targetId
    )}&select=target_id&limit=1`
  );
  const existing = checkRes.ok ? ((await checkRes.json().catch(() => [])) as any[]) : [];
  if (Array.isArray(existing) && existing.length > 0) {
    await sbRest(
      env,
      `profile_follows?follower_actor_id=eq.${encodeURIComponent(
        followerActorId
      )}&target_type=eq.${encodeURIComponent(targetType)}&target_id=eq.${encodeURIComponent(
        targetId
      )}`,
      { method: 'DELETE' }
    );
    return jsonResp({ ok: true, following: false, target_type: targetType, target_id: targetId }, 200, cors);
  }

  const insRes = await sbRest(env, 'profile_follows', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({
      follower_actor_id: followerActorId,
      target_type: targetType,
      target_id: targetId,
    }),
  });
  if (!insRes.ok) {
    return jsonResp({ error: 'Could not update follow state' }, 502, cors);
  }
  return jsonResp({ ok: true, following: true, target_type: targetType, target_id: targetId }, 200, cors);
}

export async function handleCollectionRoutes(
  request: Request,
  env: CollectionWorkerEnv,
  url: URL,
  cors: Record<string, string>
): Promise<Response | null> {
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'GET' && pathname === '/api/collection/mixes') {
    return handleCollectionMixes(extractActorId(request, url), env, cors);
  }
  if (request.method === 'GET' && pathname === '/api/collection/playlists') {
    const sort = url.searchParams.get('sort') === 'az' ? 'az' : 'recents';
    return handleCollectionPlaylists(extractActorId(request, url), sort, env, cors);
  }
  if (request.method === 'GET' && pathname === '/api/collection/albums') {
    return handleCollectionAlbums(extractActorId(request, url), env, cors);
  }
  if (request.method === 'GET' && pathname === '/api/collection/tracks') {
    return handleCollectionTracks(extractActorId(request, url), env, cors);
  }
  if (request.method === 'GET' && pathname === '/api/collection/books') {
    return handleCollectionBooks(extractActorId(request, url), env, cors);
  }
  if (request.method === 'GET' && pathname === '/api/collection/profiles') {
    const tab = url.searchParams.get('tab') === 'creators' ? 'creators' : 'users';
    return handleCollectionProfiles(extractActorId(request, url), tab, env, cors);
  }
  if (request.method === 'GET' && pathname === '/api/collection/saved') {
    return handleCollectionSaved(extractActorId(request, url), env, cors);
  }
  if (request.method === 'POST' && pathname === '/api/collection/toggle') {
    return handleCollectionToggle(request, env, url, cors);
  }

  if (pathname === '/api/profiles/me' && (request.method === 'GET' || request.method === 'POST' || request.method === 'PATCH')) {
    return handleProfileMe(request, env, url, cors);
  }
  if (pathname === '/api/profiles/follow' && request.method === 'POST') {
    return handleProfileFollow(request, env, url, cors);
  }
  if (request.method === 'GET' && pathname.startsWith('/api/profiles/')) {
    const handle = decodeURIComponent(pathname.slice('/api/profiles/'.length));
    return handleProfileByHandle(handle, extractActorId(request, url), env, cors);
  }

  return null;
}
