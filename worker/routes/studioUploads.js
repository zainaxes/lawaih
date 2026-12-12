/**
 * Taffarus Prompt 1 — Single-App Profile Avatar & Direct R2 Upload Endpoints
 *
 * Routes:
 *  - GET    /api/profile/handle-check?slug=<slug>
 *  - POST   /api/profile/avatar
 *  - GET    /api/uploads/mine
 *  - POST   /api/uploads/init
 *  - PUT    /api/uploads/part?key=<r2Key>
 *  - POST   /api/uploads/commit
 *  - PATCH  /api/uploads/:trackId
 *  - DELETE /api/uploads/:trackId
 */

import { UUID_RE, requireAuth, supabaseServiceFetch, v1Json } from '../authMiddleware.js';
import {
  checkBlockedMediaHash,
  checkNewAccountUploadLimit,
  dispatchAutoModeration,
} from './moderation.js';
import { sliceTrackIntoVirtualClips } from '../../shared/virtualClipsEngine.js';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_AUDIO_BYTES = 150 * 1024 * 1024; // 150 MB
const MAX_VIDEO_BYTES = 60 * 1024 * 1024; // 60 MB

const AUDIO_EXT_MAP = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.m4a',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
};

const VIDEO_EXT_MAP = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
};

function sanitizeSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

async function ensureCreatorAndReciter(env, user) {
  const profRes = await supabaseServiceFetch(
    env,
    `creator_profiles?id=eq.${encodeURIComponent(user.id)}&select=*&limit=1`
  );
  const profRows = profRes.ok ? await profRes.json() : [];
  let profile = Array.isArray(profRows) ? profRows[0] : null;

  const fallbackName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    (user.email ? user.email.split('@')[0] : 'Taffarus Creator');

  if (!profile) {
    const slug = `${sanitizeSlug(fallbackName) || 'creator'}-${user.id.slice(0, 6)}`;
    const createProfRes = await supabaseServiceFetch(env, 'creator_profiles', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        id: user.id,
        email: user.email || '',
        display_name: fallbackName,
        slug,
        creator_type: 'Community Archivist',
        bio: '',
        onboarding_completed: true,
        is_verified: true,
      }),
    });
    const created = createProfRes.ok ? await createProfRes.json() : [];
    profile = Array.isArray(created) ? created[0] : null;
  }

  if (profile && !profile.linked_reciter_id) {
    const recSlug = profile.slug || `creator-${user.id.slice(0, 8)}`;
    const existingRecRes = await supabaseServiceFetch(
      env,
      `reciters?slug=eq.${encodeURIComponent(recSlug)}&select=id&limit=1`
    );
    const existingRec = existingRecRes.ok ? await existingRecRes.json() : [];
    let reciterId = Array.isArray(existingRec) && existingRec[0] ? existingRec[0].id : null;

    if (!reciterId) {
      const insertRecRes = await supabaseServiceFetch(env, 'reciters', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          name: profile.display_name || fallbackName,
          slug: recSlug,
          avatar_url: profile.avatar_url || null,
          is_verified_sunni: true,
          verified_badge: Boolean(profile.is_verified),
          role: 'scholar',
          creator_role: profile.creator_type || 'Community Archivist',
        }),
      });
      const recRows = insertRecRes.ok ? await insertRecRes.json() : [];
      reciterId = Array.isArray(recRows) && recRows[0] ? recRows[0].id : null;
    }

    if (reciterId) {
      await supabaseServiceFetch(env, `creator_profiles?id=eq.${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ linked_reciter_id: reciterId }),
      });
      profile.linked_reciter_id = reciterId;
    }
  }

  return profile;
}

export async function generateAndUpsertVirtualClipsForTrack(env, track) {
  if (!track || !track.id) return { ok: false, count: 0 };
  const virtualClips = sliceTrackIntoVirtualClips({
    id: track.id,
    title: track.title,
    audio_320k_url: track.audio_320k_url,
    audio_64k_url: track.audio_64k_url,
    video_url: track.video_url,
    duration_sec: track.duration_sec,
    category_slug: track.category_slug,
    media_type: track.media_type,
    created_at: track.created_at,
  });
  if (!virtualClips.length) return { ok: true, count: 0 };

  const res = await supabaseServiceFetch(env, 'clips?on_conflict=source_id,part_number', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify(virtualClips),
  });
  return { ok: Boolean(res?.ok), count: virtualClips.length };
}

export async function handleStudioUploadsRoutes(request, env, url, pathname, ctx = null) {
  // 1. Handle availability check
  if (pathname === '/api/profile/handle-check' && request.method === 'GET') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const slug = sanitizeSlug(url.searchParams.get('slug') || '');
    if (!slug || slug.length < 3) {
      return v1Json(request, { ok: true, data: { available: false, slug } });
    }
    const res = await supabaseServiceFetch(
      env,
      `creator_profiles?slug=eq.${encodeURIComponent(slug)}&select=id&limit=1`
    );
    const rows = res.ok ? await res.json() : [];
    const owner = Array.isArray(rows) && rows[0] ? rows[0].id : null;
    return v1Json(request, {
      ok: true,
      data: { available: !owner || owner === auth.user.id, slug },
    });
  }

  // 2. Avatar Upload (<= 2 MB compressed image -> LAWAIH_R2)
  if (pathname === '/api/profile/avatar' && request.method === 'POST') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;
    if (!env.LAWAIH_R2) {
      return v1Json(request, { ok: false, error: 'Storage binding unavailable' }, 503);
    }

    let bytes;
    let contentType = 'image/webp';
    const reqCt = (request.headers.get('content-type') || '').toLowerCase();

    if (reqCt.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') {
        return v1Json(request, { ok: false, error: 'Missing avatar file' }, 400);
      }
      contentType = (file.type || 'image/webp').toLowerCase();
      bytes = await file.arrayBuffer();
    } else {
      contentType = reqCt.split(';')[0].trim() || 'image/webp';
      bytes = await request.arrayBuffer();
    }

    if (!['image/webp', 'image/jpeg', 'image/png'].includes(contentType)) {
      return v1Json(request, { ok: false, error: 'Avatar must be WebP, JPG, or PNG' }, 400);
    }
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_AVATAR_BYTES) {
      return v1Json(request, { ok: false, error: 'Avatar exceeds 2 MB limit' }, 413);
    }

    const ext = contentType === 'image/png' ? 'png' : contentType === 'image/jpeg' ? 'jpg' : 'webp';
    const r2Key = `avatars/${auth.user.id}/${Date.now()}.${ext}`;
    await env.LAWAIH_R2.put(r2Key, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });

    const avatarUrl = `https://taffarus.com/r2/${r2Key}`;
    const profile = await ensureCreatorAndReciter(env, auth.user);

    await supabaseServiceFetch(env, `creator_profiles?id=eq.${encodeURIComponent(auth.user.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ avatar_url: avatarUrl, updated_at: new Date().toISOString() }),
    });
    if (profile?.linked_reciter_id) {
      await supabaseServiceFetch(
        env,
        `reciters?id=eq.${encodeURIComponent(profile.linked_reciter_id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ avatar_url: avatarUrl }),
        }
      );
    }

    return v1Json(request, { ok: true, data: { avatar_url: avatarUrl } });
  }

  // 3. List user's own uploads (My Uploads)
  if (pathname === '/api/uploads/mine' && request.method === 'GET') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const res = await supabaseServiceFetch(
      env,
      `tracks?uploaded_by=eq.${encodeURIComponent(auth.user.id)}&select=id,title,category_slug,cover_url,duration_sec,media_type,clip_source,video_url,audio_320k_url,moderation_status,moderation_reason,hot_play_count,created_at&order=created_at.desc&limit=100`
    );
    const tracks = res.ok ? await res.json() : [];
    return v1Json(request, { ok: true, data: { items: Array.isArray(tracks) ? tracks : [] } });
  }

  // 4. Init R2 Upload
  if (pathname === '/api/uploads/init' && request.method === 'POST') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return v1Json(request, { ok: false, error: 'Invalid JSON body' }, 400);
    }

    const mime = String(body?.mime_type || '').toLowerCase().split(';')[0].trim();
    const sizeBytes = Number(body?.size_bytes || 0);
    const sha256 = String(body?.sha256 || '').trim().toLowerCase();

    const isVideo = Boolean(VIDEO_EXT_MAP[mime]);
    const isAudio = Boolean(AUDIO_EXT_MAP[mime]);
    if (!isVideo && !isAudio) {
      return v1Json(request, { ok: false, error: 'Unsupported media format' }, 400);
    }
    const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_AUDIO_BYTES;
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxBytes) {
      return v1Json(
        request,
        { ok: false, error: `File size exceeds ${isVideo ? '60 MB' : '150 MB'} limit` },
        413
      );
    }

    const profile = await ensureCreatorAndReciter(env, auth.user);
    if (profile?.is_banned) {
      return v1Json(request, { ok: false, error: 'Account is suspended from uploading.' }, 403);
    }

    const rateCheck = await checkNewAccountUploadLimit(env, auth.user, profile);
    if (!rateCheck.allowed) {
      return v1Json(request, { ok: false, error: rateCheck.error }, 429);
    }

    // Instant < 50ms SHA-256 block check
    if (sha256) {
      const hashCheck = await checkBlockedMediaHash(env, sha256);
      if (hashCheck.blocked) {
        return v1Json(
          request,
          {
            ok: false,
            error: hashCheck.reason || 'Blocked duplicate media',
            data: { moderation_status: 'rejected' },
          },
          409
        );
      }
    }

    const ext = isVideo ? VIDEO_EXT_MAP[mime] : AUDIO_EXT_MAP[mime];
    const uploadId = crypto.randomUUID();
    const r2Key = `uploads/${auth.user.id}/${uploadId}${ext}`;

    return v1Json(request, {
      ok: true,
      data: {
        upload_id: uploadId,
        r2_key: r2Key,
        upload_url: `/api/uploads/part?key=${encodeURIComponent(r2Key)}`,
        media_type: isVideo ? 'video' : 'audio',
      },
    });
  }

  // 5. PUT direct media binary to R2
  if (pathname === '/api/uploads/part' && request.method === 'PUT') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;
    if (!env.LAWAIH_R2) {
      return v1Json(request, { ok: false, error: 'Storage binding unavailable' }, 503);
    }

    const r2Key = String(url.searchParams.get('key') || '').trim();
    if (!r2Key.startsWith(`uploads/${auth.user.id}/`) || r2Key.includes('..')) {
      return v1Json(request, { ok: false, error: 'Forbidden upload key' }, 403);
    }

    const contentType =
      (request.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();

    await env.LAWAIH_R2.put(r2Key, request.body, {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });

    return v1Json(request, { ok: true, data: { r2_key: r2Key } });
  }

  // 6. Commit upload -> instant hash guard + DB insert (`scanning`) + AI dispatch
  if (pathname === '/api/uploads/commit' && request.method === 'POST') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;
    if (!env.LAWAIH_R2) {
      return v1Json(request, { ok: false, error: 'Storage binding unavailable' }, 503);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return v1Json(request, { ok: false, error: 'Invalid JSON body' }, 400);
    }

    const r2Key = String(body?.r2_key || '').trim();
    const title = String(body?.title || '').trim().slice(0, 180);
    const categorySlug = String(body?.category_slug || 'naat').trim().toLowerCase();
    const durationSec = Math.max(1, Math.round(Number(body?.duration_sec || 0)));
    const mediaType = body?.media_type === 'video' ? 'video' : 'audio';
    const sha256 = String(body?.sha256 || '').trim().toLowerCase() || null;
    const coverUrl = typeof body?.cover_url === 'string' && body.cover_url.trim()
      ? body.cover_url.trim()
      : null;

    if (!r2Key.startsWith(`uploads/${auth.user.id}/`) || r2Key.includes('..')) {
      return v1Json(request, { ok: false, error: 'Forbidden upload key' }, 403);
    }
    if (!title) {
      return v1Json(request, { ok: false, error: 'Title is required' }, 400);
    }

    const headObj = await env.LAWAIH_R2.head(r2Key);
    if (!headObj) {
      return v1Json(request, { ok: false, error: 'Uploaded media object not found in storage' }, 404);
    }

    // Instant hash check
    if (sha256) {
      const hashCheck = await checkBlockedMediaHash(env, sha256);
      if (hashCheck.blocked) {
        await env.LAWAIH_R2.delete(r2Key).catch(() => {});
        return v1Json(
          request,
          {
            ok: false,
            error: hashCheck.reason || 'Blocked duplicate media',
            data: { moderation_status: 'rejected', moderation_reason: hashCheck.reason },
          },
          409
        );
      }
    }

    const profile = await ensureCreatorAndReciter(env, auth.user);
    const catRes = await supabaseServiceFetch(
      env,
      `categories?slug=eq.${encodeURIComponent(categorySlug)}&select=id,slug&limit=1`
    );
    const catRows = catRes.ok ? await catRes.json() : [];
    const fallbackCatRes =
      Array.isArray(catRows) && catRows[0]
        ? null
        : await supabaseServiceFetch(env, 'categories?select=id,slug&limit=1');
    const fallbackCats = fallbackCatRes && fallbackCatRes.ok ? await fallbackCatRes.json() : [];
    const category = (Array.isArray(catRows) && catRows[0]) || fallbackCats[0];

    if (!profile?.linked_reciter_id || !category?.id) {
      return v1Json(request, { ok: false, error: 'Creator profile or category setup incomplete' }, 400);
    }

    const isNativeClip = mediaType === 'video' && durationSec <= 45;
    const mediaPublicUrl = `https://taffarus.com/r2/${r2Key}`;

    const insertPayload = {
      title,
      reciter_id: profile.linked_reciter_id,
      category_id: category.id,
      category_slug: category.slug,
      cover_url: coverUrl || profile.avatar_url || null,
      audio_320k_url: mediaType === 'audio' ? mediaPublicUrl : null,
      audio_64k_url: mediaType === 'audio' ? mediaPublicUrl : null,
      video_url: mediaType === 'video' ? mediaPublicUrl : null,
      video_480p_url: mediaType === 'video' ? mediaPublicUrl : null,
      duration_sec: durationSec,
      media_type: mediaType,
      clip_source: isNativeClip ? 'native_clip' : 'virtual_extract',
      source_track_id: null,
      r2_hot_key: r2Key,
      media_sha256: sha256,
      audio_sha256: sha256,
      storage_provider: 'r2',
      uploaded_by: auth.user.id,
      uploader_user_id: auth.user.id,
      status: 'live',
      is_verified_sunni: true,
      moderation_status: 'scanning',
    };

    const insRes = await supabaseServiceFetch(env, 'tracks', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(insertPayload),
    });

    if (!insRes.ok) {
      const errText = await insRes.text().catch(() => '');
      return v1Json(request, { ok: false, error: errText || 'Could not save track record' }, 400);
    }

    const createdRows = await insRes.json();
    const createdTrack = Array.isArray(createdRows) ? createdRows[0] : null;
    if (createdTrack?.id) {
      const postCommitWork = Promise.allSettled([
        dispatchAutoModeration(env, createdTrack.id),
        generateAndUpsertVirtualClipsForTrack(env, createdTrack),
      ]);
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(postCommitWork);
      } else {
        await postCommitWork;
      }
    }

    return v1Json(request, { ok: true, data: { track: createdTrack } }, 201);
  }

  // 7. Edit / Delete own upload (/api/uploads/:trackId)
  if (pathname.startsWith('/api/uploads/')) {
    const trackId = decodeURIComponent(pathname.slice('/api/uploads/'.length)).trim();
    if (!UUID_RE.test(trackId)) {
      return v1Json(request, { ok: false, error: 'Valid track ID is required' }, 400);
    }

    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const existingRes = await supabaseServiceFetch(
      env,
      `tracks?id=eq.${encodeURIComponent(trackId)}&select=id,uploaded_by,uploader_user_id,r2_hot_key&limit=1`
    );
    const rows = existingRes.ok ? await existingRes.json() : [];
    const track = Array.isArray(rows) ? rows[0] : null;
    if (!track) {
      return v1Json(request, { ok: false, error: 'Upload not found' }, 404);
    }
    if (track.uploaded_by !== auth.user.id && track.uploader_user_id !== auth.user.id) {
      return v1Json(request, { ok: false, error: 'Forbidden: you do not own this upload' }, 403);
    }

    if (request.method === 'PATCH') {
      let body;
      try {
        body = await request.json();
      } catch {
        return v1Json(request, { ok: false, error: 'Invalid JSON body' }, 400);
      }
      const patch = {};
      if (typeof body?.title === 'string' && body.title.trim()) {
        patch.title = body.title.trim().slice(0, 180);
      }
      if (typeof body?.cover_url === 'string') {
        patch.cover_url = body.cover_url.trim() || null;
      }
      if (typeof body?.category_slug === 'string' && body.category_slug.trim()) {
        const catRes = await supabaseServiceFetch(
          env,
          `categories?slug=eq.${encodeURIComponent(body.category_slug.trim().toLowerCase())}&select=id,slug&limit=1`
        );
        const cats = catRes.ok ? await catRes.json() : [];
        if (Array.isArray(cats) && cats[0]) {
          patch.category_id = cats[0].id;
          patch.category_slug = cats[0].slug;
        }
      }
      const updRes = await supabaseServiceFetch(
        env,
        `tracks?id=eq.${encodeURIComponent(trackId)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(patch),
        }
      );
      const updated = updRes.ok ? await updRes.json() : [];
      return v1Json(request, { ok: true, data: { track: updated[0] || null } });
    }

    if (request.method === 'DELETE') {
      if (track.r2_hot_key && env.LAWAIH_R2) {
        await env.LAWAIH_R2.delete(track.r2_hot_key).catch(() => {});
      }
      await supabaseServiceFetch(env, `tracks?id=eq.${encodeURIComponent(trackId)}`, {
        method: 'DELETE',
      });
      return v1Json(request, { ok: true, data: { deleted: true, id: trackId } });
    }
  }

  return null;
}
