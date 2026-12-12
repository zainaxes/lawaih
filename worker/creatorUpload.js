/**
 * Taffarus Phase 0 — Module 2: Internet Archive IAS3 Creator Upload Pipeline,
 * Derive Metadata Poller, User Reports, & Admin Moderation API
 *
 * Routes handled:
 *  - POST /api/v1/creator/upload
 *  - GET  /api/v1/creator/uploads/:trackId/sync-derive
 *  - POST /api/v1/reports
 *  - POST /api/v1/admin/moderate/:trackId
 *
 * Security & Content Invariants:
 *  - Creator/Admin JWT verified server-side via Supabase Auth + user_profiles.role
 *  - Strict MIME allowlist & payload size ceilings (250MB audio / 150MB PDF)
 *  - SHA-256 deduplication before streaming to Internet Archive S3 API
 *  - Strict canonical category isolation (PDFs -> pdf_books; audio -> quran_tilawat|bayan|nasheed_naat)
 *  - Never exposes raw archive.org URLs to clients (returns /api/v1/stream/:trackId)
 */

import {
  UUID_RE,
  requireAuth,
  supabaseServiceFetch,
  v1Json,
} from './authMiddleware.js';

export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp4',
  'audio/ogg',
  'audio/flac',
]);

export const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export const ALLOWED_UPLOAD_MIMES = new Set([
  ...ALLOWED_AUDIO_MIMES,
  ...ALLOWED_VIDEO_MIMES,
  'application/pdf',
]);

export const CANONICAL_AUDIO_CATEGORIES = new Set([
  'quran_tilawat',
  'bayan',
  'nasheed_naat',
]);

const MIME_TO_EXT = {
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/ogg': '.ogg',
  'audio/flac': '.flac',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/pdf': '.pdf',
};

const MAX_AUDIO_BYTES = 250 * 1024 * 1024; // 250 MB
const MAX_PDF_BYTES = 150 * 1024 * 1024;   // 150 MB

const IA_IDENTIFIER_RE = /^[a-z0-9][a-z0-9._-]{2,99}$/i;

const REPORT_REASONS = new Set([
  'copyright_dmca',
  'doctrinal_violation',
  'audio_corruption',
  'misclassified_category',
  'other',
]);

const REPORT_TARGETS = new Set(['track', 'book', 'clip']);

const MODERATION_ACTIONS = {
  approve: 'verified',
  reject: 'rejected',
  takedown: 'rejected',
};

/**
 * Computes lowercase hex SHA-256 hash of an ArrayBuffer / Uint8Array.
 */
export async function sha256HexFromBuffer(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Deterministic, IAS3-compliant identifier: `lawaih-<slug>-<shortId>`
 * Strictly lowercase ASCII alphanumerics & hyphens, max 80 chars.
 */
export function buildIaIdentifier(title, sha256Hex) {
  const slug = String(title || 'media')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'media';
  const shortId = String(sha256Hex || '')
    .toLowerCase()
    .replace(/[^a-f0-9]/g, '')
    .slice(0, 12) || Math.random().toString(16).slice(2, 14);
  return `lawaih-${slug}-${shortId}`.slice(0, 80);
}

/**
 * Produces a clean, path-traversal-proof filename matching the validated MIME type.
 */
export function sanitizeArchiveFilename(originalName, mimeType, fallbackSlug = 'master') {
  const ext = MIME_TO_EXT[mimeType] || '.mp3';
  const rawBase = String(originalName || fallbackSlug)
    .split(/[\\/]/)
    .pop()
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const base = rawBase || fallbackSlug;
  return `${base}${ext}`;
}

/**
 * Parses Archive.org `length` metadata field (seconds float or HH:MM:SS / MM:SS).
 */
export function parseArchiveDurationSec(rawLength) {
  if (rawLength == null || rawLength === '') return null;
  if (typeof rawLength === 'number' && Number.isFinite(rawLength) && rawLength > 0) {
    return Math.round(rawLength);
  }
  const str = String(rawLength).trim();
  if (/^\d+(\.\d+)?$/.test(str)) {
    const val = Math.round(parseFloat(str));
    return val > 0 ? val : null;
  }
  const parts = str.split(':').map((p) => Number(p));
  if (parts.length >= 2 && parts.length <= 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    if (parts.length === 2) {
      return Math.round(parts[0] * 60 + parts[1]);
    }
    return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  return null;
}

/**
 * Extracts `ia_file_master`, derived 64kbps MP3 `ia_file_low`, and `duration_sec`
 * from an Archive.org `/metadata/<identifier>` JSON payload.
 */
export function extractArchiveDeriveInfo(metadataJson, existingMaster = null) {
  const files = Array.isArray(metadataJson?.files) ? metadataJson.files : [];
  let masterFile = existingMaster || null;
  let lowFile = null;
  let durationSec = null;

  for (const f of files) {
    if (!f || typeof f.name !== 'string') continue;
    const name = f.name;
    const lower = name.toLowerCase();
    const format = String(f.format || '').toLowerCase();
    const source = String(f.source || '').toLowerCase();

    if (!durationSec && f.length) {
      durationSec = parseArchiveDurationSec(f.length);
    }

    // Identify master original audio
    if (
      !masterFile &&
      source === 'original' &&
      /\.(mp3|m4a|ogg|flac|mp4)$/i.test(lower)
    ) {
      masterFile = name;
    }

    // Identify Archive.org's free derived 64kbps MP3
    if (
      !lowFile &&
      lower.endsWith('.mp3') &&
      (format.includes('64kbps') ||
        format.includes('64 kbps') ||
        lower.includes('_64kb') ||
        (source === 'derivative' && name !== masterFile))
    ) {
      lowFile = name;
    }
  }

  // Fallback: if master was still null, pick first VBR MP3 or audio file
  if (!masterFile) {
    const fallback = files.find(
      (f) => typeof f?.name === 'string' && /\.(mp3|m4a|ogg|flac)$/i.test(f.name)
    );
    if (fallback) masterFile = fallback.name;
  }

  return {
    ia_file_master: masterFile,
    ia_file_low: lowFile,
    duration_sec: durationSec,
    derived_ready: Boolean(lowFile),
  };
}

function sanitizeHeaderMeta(value, maxLen = 200) {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Non-blocking post-derive trigger for Phase 1 BGE-M3 embedding & Whisper queue.
 */
async function triggerPostDerivePipelines(env, trackRow) {
  // 1. Phase 1 BGE-M3 semantic embedding upsert (if Workers AI bound)
  if (env?.AI && trackRow?.id && trackRow?.title) {
    try {
      const embedInput = [
        trackRow.title,
        trackRow.category_slug || '',
        trackRow.language || '',
        trackRow.description || '',
      ]
        .filter(Boolean)
        .join(' — ')
        .slice(0, 1200);
      const aiRes = await env.AI.run('@cf/baai/bge-m3', { text: [embedInput] });
      const vec = Array.isArray(aiRes?.data?.[0]) ? aiRes.data[0] : null;
      if (vec && vec.length > 0) {
        await supabaseServiceFetch(env, 'item_embeddings?on_conflict=track_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            track_id: trackRow.id,
            embedding: `[${vec.join(',')}]`,
            updated_at: new Date().toISOString(),
          }),
        });
      }
    } catch {
      // Non-blocking background job
    }
  }

  // 2. Non-blocking Whisper transcription job marker (if table/pipeline exists)
  if (trackRow?.id && env?.LAWAIH_R2) {
    try {
      await env.LAWAIH_R2.put(
        `jobs/whisper/${trackRow.id}.json`,
        JSON.stringify({
          track_id: trackRow.id,
          ia_identifier: trackRow.ia_identifier,
          ia_file_low: trackRow.ia_file_low,
          ia_file_master: trackRow.ia_file_master,
          queued_at: new Date().toISOString(),
        }),
        { httpMetadata: { contentType: 'application/json' } }
      );
    } catch {
      // Non-blocking
    }
  }
}

/**
 * POST /api/v1/creator/upload
 * Supports multipart/form-data OR direct binary upload with X-Lawaih-* headers.
 */
export async function handleCreatorUpload(request, env) {
  if (request.method !== 'POST') {
    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  const auth = await requireAuth(request, env, ['creator', 'admin']);
  if (!auth.ok) return auth.response;

  const iaAccessKey = String(env?.IA_ACCESS_KEY || '').trim();
  const iaSecretKey = String(env?.IA_SECRET_KEY || '').trim();
  if (!iaAccessKey || !iaSecretKey) {
    return v1Json(
      request,
      { ok: false, error: 'Archive upload storage credentials are not configured' },
      503
    );
  }

  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  let fileBytes = null;
  let mimeType = '';
  let originalFilename = '';
  let title = '';
  let categorySlug = '';
  let scholarName = '';
  let reciterId = null;
  let authorId = null;
  let language = 'ur';
  let description = '';
  let subject = '';
  let durationSec = 0;
  let uploadAsClip = false;
  let videoPosterUrl = null;

  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file.arrayBuffer !== 'function') {
        return v1Json(request, { ok: false, error: 'Missing required "file" field' }, 400);
      }
      mimeType = String(file.type || '').split(';')[0].trim().toLowerCase();
      originalFilename = String(file.name || '');
      const ab = await file.arrayBuffer();
      fileBytes = new Uint8Array(ab);

      title = String(form.get('title') || '').trim();
      categorySlug = String(form.get('category_slug') || '').trim().toLowerCase();
      scholarName = String(form.get('scholar_name') || auth.profile.display_name || 'Verified Scholar').trim();
      reciterId = form.get('reciter_id') ? String(form.get('reciter_id')).trim() : null;
      authorId = form.get('author_id') ? String(form.get('author_id')).trim() : null;
      language = String(form.get('language') || 'ur').trim().toLowerCase().slice(0, 16);
      description = String(form.get('description') || '').trim().slice(0, 1000);
      subject = String(form.get('subject') || '').trim().slice(0, 120);
      durationSec = Math.max(0, Math.round(Number(form.get('duration_sec') || form.get('durationSec') || 0)));
      uploadAsClip = String(form.get('upload_as_clip') || form.get('uploadAsClip') || '').toLowerCase() === 'true';
      videoPosterUrl = form.get('video_poster_url') ? String(form.get('video_poster_url')).trim() : null;
    } else {
      mimeType = contentType.split(';')[0].trim().toLowerCase();
      originalFilename = String(request.headers.get('X-Lawaih-Filename') || 'upload');
      title = String(request.headers.get('X-Lawaih-Title') || '').trim();
      categorySlug = String(request.headers.get('X-Lawaih-Category') || '').trim().toLowerCase();
      scholarName = String(
        request.headers.get('X-Lawaih-Scholar') || auth.profile.display_name || 'Verified Scholar'
      ).trim();
      reciterId = request.headers.get('X-Lawaih-Reciter-Id')
        ? String(request.headers.get('X-Lawaih-Reciter-Id')).trim()
        : null;
      authorId = request.headers.get('X-Lawaih-Author-Id')
        ? String(request.headers.get('X-Lawaih-Author-Id')).trim()
        : null;
      language = String(request.headers.get('X-Lawaih-Language') || 'ur').trim().toLowerCase().slice(0, 16);
      description = String(request.headers.get('X-Lawaih-Description') || '').trim().slice(0, 1000);
      subject = String(request.headers.get('X-Lawaih-Subject') || '').trim().slice(0, 120);
      durationSec = Math.max(0, Math.round(Number(request.headers.get('X-Lawaih-Duration-Sec') || 0)));
      uploadAsClip = String(request.headers.get('X-Lawaih-Upload-As-Clip') || '').toLowerCase() === 'true';
      videoPosterUrl = request.headers.get('X-Lawaih-Poster-Url')
        ? String(request.headers.get('X-Lawaih-Poster-Url')).trim()
        : null;
      const ab = await request.arrayBuffer();
      fileBytes = new Uint8Array(ab);
    }
  } catch {
    return v1Json(request, { ok: false, error: 'Unable to parse upload payload' }, 400);
  }

  // Validate MIME allowlist
  if (!ALLOWED_UPLOAD_MIMES.has(mimeType)) {
    return v1Json(
      request,
      {
        ok: false,
        error:
          'Unsupported file type. Allowed: audio/mpeg, audio/mp4, audio/ogg, audio/flac, video/mp4, video/webm, video/quicktime, application/pdf',
      },
      415
    );
  }

  const isPdf = mimeType === 'application/pdf';
  const isVideo = ALLOWED_VIDEO_MIMES.has(mimeType);
  const isNativeClip = isVideo && ((durationSec > 0 && durationSec <= 45) || uploadAsClip);
  const maxBytes = isPdf ? MAX_PDF_BYTES : MAX_AUDIO_BYTES;
  if (!fileBytes || fileBytes.byteLength === 0) {
    return v1Json(request, { ok: false, error: 'Uploaded file cannot be empty' }, 400);
  }
  if (fileBytes.byteLength > maxBytes) {
    return v1Json(
      request,
      { ok: false, error: `File exceeds maximum allowed size (${isPdf ? '150MB' : '250MB'})` },
      413
    );
  }

  if (!title || title.length < 2 || title.length > 240) {
    return v1Json(
      request,
      { ok: false, error: 'Title is required and must be between 2 and 240 characters' },
      400
    );
  }

  // Enforce strict canonical category isolation
  if (isPdf) {
    categorySlug = 'pdf_books';
  } else {
    if (!CANONICAL_AUDIO_CATEGORIES.has(categorySlug)) {
      return v1Json(
        request,
        {
          ok: false,
          error:
            'Invalid audio category_slug. Allowed canonical categories: quran_tilawat, bayan, nasheed_naat',
        },
        400
      );
    }
  }

  if (reciterId && !UUID_RE.test(reciterId)) {
    return v1Json(request, { ok: false, error: 'Invalid reciter_id UUID' }, 400);
  }
  if (authorId && !UUID_RE.test(authorId)) {
    return v1Json(request, { ok: false, error: 'Invalid author_id UUID' }, 400);
  }

  // SHA-256 deduplication check against Supabase
  const sha256Hex = await sha256HexFromBuffer(fileBytes);
  const tableName = isPdf ? 'books' : 'tracks';
  try {
    const dupRes = await supabaseServiceFetch(
      env,
      `${tableName}?audio_sha256=eq.${encodeURIComponent(sha256Hex)}&select=id,title,ia_identifier,moderation_status&limit=1`
    );
    if (dupRes.ok) {
      const dupRows = await dupRes.json();
      if (Array.isArray(dupRows) && dupRows[0]) {
        return v1Json(
          request,
          {
            ok: false,
            data: {
              duplicate: true,
              existing_id: dupRows[0].id,
              existing_title: dupRows[0].title,
              existing_moderation_status: dupRows[0].moderation_status,
            },
            error: 'Duplicate file detected (matching SHA-256 hash already exists)',
          },
          409
        );
      }
    }
  } catch {
    return v1Json(request, { ok: false, error: 'Unable to verify file deduplication' }, 502);
  }

  // Build deterministic Internet Archive identifier & safe filename
  const iaIdentifier = buildIaIdentifier(title, sha256Hex);
  const safeFilename = sanitizeArchiveFilename(originalFilename, mimeType, iaIdentifier);

  // Stream PUT to Internet Archive S3 API (IAS3)
  const iaEndpoint = `https://s3.us.archive.org/${encodeURIComponent(iaIdentifier)}/${encodeURIComponent(safeFilename)}`;
  const iaHeaders = {
    Authorization: `LOW ${iaAccessKey}:${iaSecretKey}`,
    'Content-Type': mimeType,
    'x-archive-auto-make-bucket': '1',
    'x-archive-meta-mediatype': isPdf ? 'texts' : isVideo ? 'movies' : 'audio',
    'x-archive-meta-collection': isPdf ? 'opensource' : isVideo ? 'opensource_movies' : 'opensource_audio',
    'x-archive-meta-title': sanitizeHeaderMeta(title, 200),
    'x-archive-meta-creator': sanitizeHeaderMeta(scholarName, 140),
    'x-archive-meta-language': sanitizeHeaderMeta(language, 32),
    'x-archive-queue-derive': '1',
    'x-archive-size-hint': String(fileBytes.byteLength),
  };

  let iaRes;
  try {
    iaRes = await fetch(iaEndpoint, {
      method: 'PUT',
      headers: iaHeaders,
      body: fileBytes,
    });
  } catch {
    return v1Json(
      request,
      { ok: false, error: 'Failed to connect to archive upload storage' },
      502
    );
  }

  if (!iaRes.ok) {
    return v1Json(
      request,
      {
        ok: false,
        error: `Archive storage rejected upload (HTTP ${iaRes.status})`,
      },
      502
    );
  }

  // Insert catalog record into Supabase with moderation_status = 'processing'
  const recordPayload = isPdf
    ? {
        title,
        author_id: authorId || null,
        subject: subject || 'Sunni Kutub',
        language,
        description: description || null,
        storage_provider: 'internet_archive',
        ia_identifier: iaIdentifier,
        ia_file_master: safeFilename,
        audio_sha256: sha256Hex,
        moderation_status: 'processing',
        uploader_user_id: auth.user.id,
      }
    : {
        title,
        category_slug: categorySlug,
        reciter_id: reciterId || auth.profile.verified_scholar_id || null,
        language,
        description: description || null,
        storage_provider: 'internet_archive',
        ia_identifier: iaIdentifier,
        ia_file_master: safeFilename,
        audio_sha256: sha256Hex,
        media_type: isVideo ? 'video' : 'audio',
        clip_source: isNativeClip ? 'native_clip' : 'virtual_extract',
        source_track_id: null,
        video_url: isVideo ? `https://archive.org/download/${iaIdentifier}/${safeFilename}` : null,
        video_poster_url: isVideo ? videoPosterUrl : null,
        ...(durationSec > 0 ? { duration_sec: durationSec } : {}),
        moderation_status: 'processing',
        uploader_user_id: auth.user.id,
      };

  let insertedRow = null;
  try {
    const insertRes = await supabaseServiceFetch(env, tableName, {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(recordPayload),
    });
    if (!insertRes.ok) {
      const errText = await insertRes.text();
      return v1Json(
        request,
        { ok: false, error: `Catalog registration failed: ${errText.slice(0, 180)}` },
        500
      );
    }
    const rows = await insertRes.json();
    insertedRow = Array.isArray(rows) ? rows[0] : rows;
  } catch {
    return v1Json(request, { ok: false, error: 'Catalog database write error' }, 502);
  }

  return v1Json(
    request,
    {
      ok: true,
      data: {
        id: insertedRow?.id || null,
        media_kind: isPdf ? 'book' : isVideo ? 'video' : 'audio',
        media_type: isPdf ? 'book' : isVideo ? 'video' : 'audio',
        clip_source: isPdf ? null : isNativeClip ? 'native_clip' : 'virtual_extract',
        title,
        category_slug: categorySlug,
        storage_provider: 'internet_archive',
        ia_identifier: iaIdentifier,
        ia_file_master: safeFilename,
        audio_sha256: sha256Hex,
        moderation_status: 'processing',
        stream_path: !isPdf && insertedRow?.id ? `/api/v1/stream/${insertedRow.id}` : null,
      },
      next_cursor: null,
      error: null,
    },
    201
  );
}

/**
 * GET /api/v1/creator/uploads/:trackId/sync-derive
 * Polls Archive.org metadata for derived 64kbps MP3 + exact duration,
 * updates Supabase, and fires non-blocking Whisper + BGE-M3 pipelines.
 */
export async function handleCreatorSyncDerive(request, env, ctx, trackId) {
  if (request.method !== 'GET') {
    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  if (!UUID_RE.test(trackId)) {
    return v1Json(request, { ok: false, error: 'Valid trackId UUID is required' }, 400);
  }

  const auth = await requireAuth(request, env, ['creator', 'admin']);
  if (!auth.ok) return auth.response;

  // Fetch track and enforce ownership (creator can only sync own uploads; admin can sync any)
  let trackRow = null;
  try {
    const res = await supabaseServiceFetch(
      env,
      `tracks?id=eq.${encodeURIComponent(trackId)}&select=id,title,category_slug,language,description,ia_identifier,ia_file_master,ia_file_low,duration_sec,moderation_status,uploader_user_id&limit=1`
    );
    if (res.ok) {
      const rows = await res.json();
      trackRow = Array.isArray(rows) ? rows[0] : null;
    }
  } catch {
    return v1Json(request, { ok: false, error: 'Catalog lookup failed' }, 502);
  }

  if (!trackRow) {
    return v1Json(request, { ok: false, error: 'Track not found' }, 404);
  }

  if (auth.profile.role !== 'admin' && trackRow.uploader_user_id !== auth.user.id) {
    return v1Json(request, { ok: false, error: 'Forbidden: you do not own this upload' }, 403);
  }

  const iaId = String(trackRow.ia_identifier || '').trim();
  if (!iaId || !IA_IDENTIFIER_RE.test(iaId)) {
    return v1Json(request, { ok: false, error: 'Track has no valid archive identifier' }, 400);
  }

  let metaJson = null;
  try {
    const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(iaId)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'TaffarusWorker/2.0' },
    });
    if (!metaRes.ok) {
      return v1Json(
        request,
        { ok: false, error: `Archive metadata unavailable (HTTP ${metaRes.status})` },
        502
      );
    }
    metaJson = await metaRes.json();
  } catch {
    return v1Json(request, { ok: false, error: 'Failed to poll archive derive metadata' }, 502);
  }

  const derive = extractArchiveDeriveInfo(metaJson, trackRow.ia_file_master);
  const nextStatus =
    trackRow.moderation_status === 'verified'
      ? 'verified'
      : derive.derived_ready || derive.ia_file_master
        ? auth.profile.role === 'admin' || Boolean(auth.profile.verified_scholar_id)
          ? 'verified'
          : 'pending_review'
        : 'processing';

  const patch = {
    ia_file_master: derive.ia_file_master || trackRow.ia_file_master,
    ia_file_low: derive.ia_file_low || trackRow.ia_file_low,
    duration_sec: derive.duration_sec || trackRow.duration_sec,
    moderation_status: nextStatus,
  };

  try {
    const patchRes = await supabaseServiceFetch(
      env,
      `tracks?id=eq.${encodeURIComponent(trackId)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(patch),
      }
    );
    if (!patchRes.ok) {
      return v1Json(request, { ok: false, error: 'Failed to persist derive metadata' }, 500);
    }
  } catch {
    return v1Json(request, { ok: false, error: 'Database update error' }, 502);
  }

  if (ctx && typeof ctx.waitUntil === 'function' && nextStatus !== 'processing') {
    ctx.waitUntil(
      triggerPostDerivePipelines(env, {
        ...trackRow,
        ...patch,
      })
    );
  }

  return v1Json(request, {
    ok: true,
    data: {
      track_id: trackId,
      ia_identifier: iaId,
      derived_ready: derive.derived_ready,
      ia_file_master: patch.ia_file_master,
      ia_file_low: patch.ia_file_low,
      duration_sec: patch.duration_sec,
      moderation_status: nextStatus,
      stream_path: `/api/v1/stream/${trackId}`,
    },
    next_cursor: null,
    error: null,
  });
}

/**
 * POST /api/v1/reports
 * Authenticated listener/creator report or DMCA flag.
 */
export async function handleCreateReport(request, env) {
  if (request.method !== 'POST') {
    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  const auth = await requireAuth(request, env);
  if (!auth.ok) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return v1Json(request, { ok: false, error: 'Invalid JSON request body' }, 400);
  }

  const targetType = String(body?.target_type || '').trim().toLowerCase();
  const targetId = String(body?.target_id || '').trim();
  const reason = String(body?.reason || '').trim().toLowerCase();
  const details = body?.details ? String(body.details).trim().slice(0, 1000) : null;

  if (!REPORT_TARGETS.has(targetType)) {
    return v1Json(request, { ok: false, error: 'target_type must be track, book, or clip' }, 400);
  }
  if (!UUID_RE.test(targetId)) {
    return v1Json(request, { ok: false, error: 'Valid target_id UUID is required' }, 400);
  }
  if (!REPORT_REASONS.has(reason)) {
    return v1Json(
      request,
      {
        ok: false,
        error:
          'Invalid reason. Allowed: copyright_dmca, doctrinal_violation, audio_corruption, misclassified_category, other',
      },
      400
    );
  }

  try {
    const res = await supabaseServiceFetch(env, 'content_reports', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        reporter_user_id: auth.user.id,
        target_type: targetType,
        target_id: targetId,
        reason,
        details,
        status: 'open',
      }),
    });
    if (!res.ok) {
      return v1Json(request, { ok: false, error: 'Unable to submit report' }, 500);
    }
    const rows = await res.json();
    const created = Array.isArray(rows) ? rows[0] : rows;
    return v1Json(
      request,
      {
        ok: true,
        data: {
          report_id: created?.id || null,
          target_type: targetType,
          target_id: targetId,
          reason,
          status: 'open',
        },
        next_cursor: null,
        error: null,
      },
      201
    );
  } catch {
    return v1Json(request, { ok: false, error: 'Report submission error' }, 502);
  }
}

/**
 * POST /api/v1/admin/moderate/:trackId
 * Admin-only moderation approve/reject/takedown with audit note.
 */
export async function handleAdminModerateTrack(request, env, trackId) {
  if (request.method !== 'POST') {
    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  if (!UUID_RE.test(trackId)) {
    return v1Json(request, { ok: false, error: 'Valid trackId UUID is required' }, 400);
  }

  const auth = await requireAuth(request, env, ['admin']);
  if (!auth.ok) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return v1Json(request, { ok: false, error: 'Invalid JSON request body' }, 400);
  }

  const action = String(body?.action || '').trim().toLowerCase();
  const nextStatus = MODERATION_ACTIONS[action];
  const reason = body?.reason ? String(body.reason).trim().slice(0, 500) : null;

  if (!nextStatus) {
    return v1Json(
      request,
      { ok: false, error: 'action must be one of: approve, reject, takedown' },
      400
    );
  }

  try {
    const patchRes = await supabaseServiceFetch(
      env,
      `tracks?id=eq.${encodeURIComponent(trackId)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          moderation_status: nextStatus,
          moderation_reason: reason || (action === 'takedown' ? 'DMCA takedown' : null),
        }),
      }
    );
    if (!patchRes.ok) {
      return v1Json(request, { ok: false, error: 'Moderation update failed' }, 500);
    }
    const rows = await patchRes.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return v1Json(request, { ok: false, error: 'Track not found' }, 404);
    }

    // Resolve any open reports on this track
    await supabaseServiceFetch(
      env,
      `content_reports?target_type=eq.track&target_id=eq.${encodeURIComponent(trackId)}&status=eq.open`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          status: action === 'approve' ? 'dismissed' : 'resolved',
          resolution_note: reason || `Admin action: ${action}`,
          resolved_by: auth.user.id,
          resolved_at: new Date().toISOString(),
        }),
      }
    ).catch(() => {});

    return v1Json(request, {
      ok: true,
      data: {
        track_id: trackId,
        action,
        moderation_status: nextStatus,
        reason,
        moderated_by: auth.user.id,
      },
      next_cursor: null,
      error: null,
    });
  } catch {
    return v1Json(request, { ok: false, error: 'Moderation database error' }, 502);
  }
}
