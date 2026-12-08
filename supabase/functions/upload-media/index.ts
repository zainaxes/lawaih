// Supabase Edge Function: upload-media
// Deploy: supabase functions deploy upload-media
// Required Secrets: IA_ACCESS_KEY, IA_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB strict ceiling
const ALLOWED_ORIGINS = new Set([
  'https://creator.lawaih.zainaxes.com', 'https://creators.lawaih.zainaxes.com',
  'https://lawaih.zainaxes.com',
  'http://localhost:3000',
  'http://localhost:8081',
]);

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowOrigin =
    ALLOWED_ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin)
      ? origin
      : 'https://creator.lawaih.zainaxes.com';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  };
}

function jsonResponse(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cors,
    },
  });
}

function toAsciiSlug(input: string): string {
  const clean = String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'lawaih-item';
}

function randomShortId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function validateMagicBytes(
  kind: 'audio' | 'video' | 'book',
  head: Uint8Array,
  ext: string
): { ok: boolean; mime: string } {
  if (head.length < 12) return { ok: false, mime: '' };

  if (kind === 'book') {
    // %PDF-
    const isPdf =
      head[0] === 0x25 &&
      head[1] === 0x50 &&
      head[2] === 0x44 &&
      head[3] === 0x46 &&
      head[4] === 0x2d;
    return { ok: isPdf, mime: 'application/pdf' };
  }

  // ISO BMFF 'ftyp' / QuickTime 'moov' / 'mdat' / 'wide' / 'free' at byte offset 4
  const isFtyp =
    head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70;
  const isQtAtom =
    (head[4] === 0x6d && head[5] === 0x6f && head[6] === 0x6f && head[7] === 0x76) ||
    (head[4] === 0x6d && head[5] === 0x64 && head[6] === 0x61 && head[7] === 0x74) ||
    (head[4] === 0x77 && head[5] === 0x69 && head[6] === 0x64 && head[7] === 0x65) ||
    (head[4] === 0x66 && head[5] === 0x72 && head[6] === 0x65 && head[7] === 0x65);
  // WebM EBML header: 0x1A 0x45 0xDF 0xA3
  const isEbml =
    head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;

  if (kind === 'video') {
    if (ext === 'webm' && isEbml) return { ok: true, mime: 'video/webm' };
    if (ext === 'mov' && (isFtyp || isQtAtom)) return { ok: true, mime: 'video/quicktime' };
    if (isFtyp || isQtAtom) return { ok: true, mime: ext === 'mov' ? 'video/quicktime' : 'video/mp4' };
    if (isEbml) return { ok: true, mime: 'video/webm' };
    return { ok: false, mime: '' };
  }

  // MP3: ID3 tag or MPEG frame sync (0xFF 0xE0..0xFF)
  const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
  const isMpegSync = head[0] === 0xff && (head[1] & 0xe0) === 0xe0;

  if (ext === 'm4a' && isFtyp) {
    return { ok: true, mime: 'audio/mp4' };
  }
  if ((isId3 || isMpegSync) && ext === 'mp3') {
    return { ok: true, mime: 'audio/mpeg' };
  }
  if (isId3 || isMpegSync) {
    return { ok: true, mime: 'audio/mpeg' };
  }
  if (isFtyp) {
    return { ok: true, mime: 'audio/mp4' };
  }
  return { ok: false, mime: '' };
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, cors);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const iaAccessKey = Deno.env.get('IA_ACCESS_KEY') || '';
    const iaSecretKey = Deno.env.get('IA_SECRET_KEY') || '';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server Supabase configuration missing.' }, 500, cors);
    }
    if (!iaAccessKey || !iaSecretKey) {
      return jsonResponse(
        { error: 'Archive storage credentials are not configured on this server.' },
        503,
        cors
      );
    }

    // 1. Authenticate Supabase JWT
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return jsonResponse({ error: 'Authentication required.' }, 401, cors);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Invalid or expired session.' }, 401, cors);
    }
    const userId = userData.user.id;

    // 2. Load Creator Profile & Check Ban / Onboarding / Daily Upload Limit
    const { data: profile, error: profErr } = await adminClient
      .from('creator_profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (profErr || !profile) {
      return jsonResponse({ error: 'Creator profile not found. Complete onboarding first.' }, 403, cors);
    }
    if (profile.is_banned) {
      return jsonResponse({ error: 'This creator account has been suspended.' }, 403, cors);
    }
    if (!profile.onboarding_completed || !profile.slug) {
      return jsonResponse({ error: 'Please complete your profile onboarding before uploading.' }, 403, cors);
    }

    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [{ count: trackCount }, { count: bookCount }] = await Promise.all([
      adminClient
        .from('tracks')
        .select('id', { count: 'exact', head: true })
        .eq('uploaded_by', userId)
        .gte('created_at', sinceIso),
      adminClient
        .from('books')
        .select('id', { count: 'exact', head: true })
        .eq('uploaded_by', userId)
        .gte('created_at', sinceIso),
    ]);

    const usedToday = (trackCount || 0) + (bookCount || 0);
    const limit = typeof profile.daily_upload_limit === 'number' ? profile.daily_upload_limit : 5;
    if (profile.role !== 'admin' && usedToday >= limit) {
      return jsonResponse(
        { error: `Daily upload limit reached (${limit}/24h). Please try again tomorrow.` },
        429,
        cors
      );
    }

    // 3. Parse Multipart Form Data & Validate File
    const form = await req.formData();
    const kind = String(form.get('kind') || '').trim().toLowerCase() as 'audio' | 'video' | 'book';
    if (kind !== 'audio' && kind !== 'video' && kind !== 'book') {
      return jsonResponse({ error: 'Invalid upload kind (expected audio, video, or book).' }, 400, cors);
    }

    const rightsConfirmed = String(form.get('rightsConfirmed') || '') === 'true';
    if (!rightsConfirmed) {
      return jsonResponse(
        { error: 'You must confirm rights and Ahl-us-Sunnah guidelines before publishing.' },
        400,
        cors
      );
    }

    const file = form.get('file');
    if (!(file instanceof File)) {
      return jsonResponse({ error: 'Missing media file.' }, 400, cors);
    }
    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      return jsonResponse(
        { error: 'File must be non-empty and 50 MB or smaller.' },
        413,
        cors
      );
    }

    const rawTitle = String(form.get('title') || '').trim();
    if (rawTitle.length < 2 || rawTitle.length > 180) {
      return jsonResponse({ error: 'Title must be between 2 and 180 characters.' }, 400, cors);
    }

    const rawNameExt = (file.name.split('.').pop() || '').toLowerCase();
    const mimeLower = String(file.type || '').split(';')[0].trim().toLowerCase();
    const effectiveKind: 'audio' | 'video' | 'book' =
      kind === 'book'
        ? 'book'
        : kind === 'video' || mimeLower.startsWith('video/') || rawNameExt === 'mp4' || rawNameExt === 'webm' || rawNameExt === 'mov'
        ? 'video'
        : 'audio';
    const ext =
      effectiveKind === 'book'
        ? 'pdf'
        : effectiveKind === 'video'
        ? rawNameExt === 'webm'
          ? 'webm'
          : rawNameExt === 'mov'
          ? 'mov'
          : 'mp4'
        : rawNameExt === 'm4a'
        ? 'm4a'
        : 'mp3';

    const fileBytes = new Uint8Array(await file.arrayBuffer());
    const magic = validateMagicBytes(effectiveKind, fileBytes.subarray(0, 16), ext);
    if (!magic.ok) {
      return jsonResponse(
        {
          error:
            effectiveKind === 'book'
              ? 'Invalid PDF file signature. Upload a genuine PDF document.'
              : effectiveKind === 'video'
              ? 'Invalid video file signature. Upload a valid MP4, WebM, or MOV video.'
              : 'Invalid audio file signature. Upload a valid MP3 or M4A recording.',
        },
        415,
        cors
      );
    }

    // 4. Construct ASCII-Safe Internet Archive Target & Stream PUT
    const year = new Date().getUTCFullYear();
    const iaIdentifier =
      effectiveKind === 'book'
        ? `lawaih-community-books-${year}`
        : effectiveKind === 'video'
        ? `lawaih-community-clips-${year}`
        : `lawaih-community-audio-${year}`;
    const iaFilename = `${toAsciiSlug(rawTitle)}-${randomShortId()}.${ext}`;
    const s3Url = `https://s3.us.archive.org/${iaIdentifier}/${iaFilename}`;

    const iaRes = await fetch(s3Url, {
      method: 'PUT',
      headers: {
        Authorization: `LOW ${iaAccessKey}:${iaSecretKey}`,
        'Content-Type': magic.mime,
        'Content-Length': String(fileBytes.byteLength),
        'x-archive-auto-make-bucket': '1',
        'x-archive-meta-mediatype': effectiveKind === 'book' ? 'texts' : effectiveKind === 'video' ? 'movies' : 'audio',
        'x-archive-meta-title': `Lawaih Community ${effectiveKind === 'book' ? 'Books' : effectiveKind === 'video' ? 'Clips' : 'Audio'} ${year}`,
        'x-archive-queue-derive': '0',
      },
      body: fileBytes,
    });

    if (!iaRes.ok) {
      const iaErrText = (await iaRes.text().catch(() => '')).slice(0, 240);
      return jsonResponse(
        {
          error: `Archive storage rejected upload (HTTP ${iaRes.status}). Please retry shortly.`,
          detail: iaErrText,
        },
        502,
        cors
      );
    }

    const publicArchiveUrl = `https://archive.org/download/${iaIdentifier}/${iaFilename}`;
    const coverUrl = String(form.get('coverUrl') || '').trim() || null;
    const videoPosterUrlInput = String(form.get('videoPosterUrl') || '').trim() || null;
    const uploadAsClipFlag = String(form.get('uploadAsClip') || '').toLowerCase() === 'true';
    const nativeTitle = String(form.get('nativeTitle') || '').trim() || null;
    const language = String(form.get('language') || 'Urdu').trim() || 'Urdu';
    const description = String(form.get('description') || '').trim() || null;
    const attributionMode = String(form.get('attributionMode') || 'self').trim();

    // 5. Insert Database Record
    if (effectiveKind === 'audio' || effectiveKind === 'video') {
      const CANONICAL_SLUGS = new Set([
        'quran',
        'naats',
        'bayans',
        'azkar',
        'nasheeds',
        'tafsir-dars',
        'radios',
      ]);
      const LEGACY_TO_CANONICAL: Record<string, string> = {
        'quran-tilawat': 'quran',
        'naat-sharif': 'naats',
        bayan: 'bayans',
        'bayan-lectures': 'bayans',
        nasheed: 'nasheeds',
        'vocals-only-nasheed': 'nasheeds',
      };
      const rawSlug = String(form.get('categorySlug') || 'naats').trim().toLowerCase();
      const categorySlug = LEGACY_TO_CANONICAL[rawSlug] || rawSlug;
      if (!CANONICAL_SLUGS.has(categorySlug)) {
        return jsonResponse(
          { error: `Invalid category "${categorySlug}". Must be one of the 7 canonical Lawaih categories.` },
          400,
          cors
        );
      }

      const durationSec = Math.max(0, Math.round(Number(form.get('durationSec') || 0)));
      if (categorySlug !== 'radios' && durationSec <= 0) {
        return jsonResponse(
          { error: 'Audio duration could not be verified (duration must be greater than 0 seconds).' },
          400,
          cors
        );
      }

      const collection = String(form.get('collection') || '').trim() || 'Single Release';
      const surahNumberRaw = Number(form.get('surahNumber') || 0);
      const parsedSurah =
        Number.isInteger(surahNumberRaw) && surahNumberRaw >= 1 && surahNumberRaw <= 114
          ? surahNumberRaw
          : null;

      if (categorySlug === 'quran' && parsedSurah === null) {
        return jsonResponse(
          { error: 'Quran Tilawat uploads MUST specify a valid Surah number (1–114).' },
          400,
          cors
        );
      }
      // Strict isolation: non-Quran tracks ALWAYS store surah_number = null
      const surahNumber = categorySlug === 'quran' ? parsedSurah : null;

      const poetName = String(form.get('poetName') || '').trim() || null;
      const kalamText = String(form.get('kalamText') || '').trim();
      const kalamLang = String(form.get('kalamLang') || 'ur').trim().toLowerCase();
      const scholarIdParam = String(form.get('reciterId') || '').trim();

      // Resolve exact canonical category ID (no fallback cross-category guessing!)
      const { data: matchedCat } = await adminClient
        .from('categories')
        .select('id, slug')
        .eq('slug', categorySlug)
        .eq('is_active', true)
        .maybeSingle();
      if (!matchedCat) {
        return jsonResponse({ error: `Category "${categorySlug}" not found in catalog.` }, 400, cors);
      }

      // Resolve reciter ID (self profile vs existing verified scholar)
      let reciterId = profile.linked_reciter_id as string | null;
      if (attributionMode === 'scholar' && scholarIdParam) {
        const { data: existingRec } = await adminClient
          .from('reciters')
          .select('id')
          .eq('id', scholarIdParam)
          .single();
        if (existingRec?.id) {
          reciterId = existingRec.id;
        }
      }

      if (!reciterId) {
        return jsonResponse({ error: 'Could not resolve scholar profile for this track.' }, 400, cors);
      }

      const isNativeVideoClip =
        effectiveKind === 'video' &&
        ((durationSec > 0 && durationSec <= 45) || uploadAsClipFlag);
      const mediaType = effectiveKind === 'video' ? 'video' : 'audio';
      const clipSource = isNativeVideoClip ? 'native_clip' : 'virtual_extract';

      const { data: insertedTrack, error: insErr } = await adminClient
        .from('tracks')
        .insert({
          title: rawTitle,
          native_title: nativeTitle,
          reciter_id: reciterId,
          category_id: matchedCat.id,
          category_slug: categorySlug,
          album_or_collection: collection,
          cover_url: coverUrl,
          audio_320k_url: publicArchiveUrl,
          audio_64k_url: publicArchiveUrl,
          duration_sec: categorySlug === 'radios' ? 0 : durationSec,
          is_live_stream: categorySlug === 'radios',
          genre_tags: [language, categorySlug],
          language,
          surah_number: surahNumber,
          poet_name: poetName,
          uploaded_by: userId,
          created_by: userId,
          ia_identifier: iaIdentifier,
          ia_filename: iaFilename,
          media_type: mediaType,
          clip_source: clipSource,
          source_track_id: null,
          video_url: effectiveKind === 'video' ? publicArchiveUrl : null,
          video_poster_url: effectiveKind === 'video' ? (videoPosterUrlInput || coverUrl) : null,
          status: 'live',
          is_verified_sunni: true,
          is_quarantined: false,
          is_featured: false,
        })
        .select('*')
        .single();

      if (insErr || !insertedTrack) {
        return jsonResponse(
          { error: insErr?.message || 'Failed to save audio track metadata.' },
          500,
          cors
        );
      }

      // HARD ZERO-AI / ZERO-USER-EDIT QURAN POLICY:
      // NEVER write to track_lyrics when category_slug === 'quran' or surah_number != null!
      if (categorySlug !== 'quran' && surahNumber === null && kalamText.length > 0) {
        const safeLang = ['ur', 'ar', 'en', 'hi', 'fa'].includes(kalamLang) ? kalamLang : 'ur';
        const plainLines = kalamText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((text, idx) => ({
            start_ms: idx * 4000,
            end_ms: (idx + 1) * 4000,
            text,
            translations: {},
            words: [],
          }));

        await adminClient.from('track_lyrics').upsert(
          {
            track_id: insertedTrack.id,
            poet_name: poetName,
            language: safeLang,
            primary_lang: safeLang,
            is_rtl: safeLang === 'ur' || safeLang === 'ar' || safeLang === 'fa',
            is_verified: profile.role === 'admin',
            sync_type: kalamText.includes('[0') ? 'line' : 'static',
            plain_text: kalamText,
            lrc_content: kalamText.includes('[0') ? kalamText : null,
            lines_json: plainLines,
            created_by: userId,
          },
          { onConflict: 'track_id' }
        );
      }

      return jsonResponse(
        {
          ok: true,
          kind: effectiveKind,
          clipSource,
          item: insertedTrack,
          publicUrl: publicArchiveUrl,
          propagationNotice: 'Finalizing archive (~20–30s) before worldwide CDN playback settles.',
        },
        201,
        cors
      );
    }

    // Book insert
    const subject = String(form.get('subject') || 'Islamic Studies').trim();
    const publisher = String(form.get('publisher') || '').trim() || null;
    const authorIdParam = String(form.get('authorId') || '').trim();
    const pageCount = Math.max(0, Math.round(Number(form.get('pageCount') || 0)));
    const fileSizeMb = Number((fileBytes.byteLength / (1024 * 1024)).toFixed(2));

    let authorId = profile.linked_author_id as string | null;
    if (attributionMode === 'scholar' && authorIdParam) {
      const { data: existingAuthor } = await adminClient
        .from('authors')
        .select('id')
        .eq('id', authorIdParam)
        .single();
      if (existingAuthor?.id) {
        authorId = existingAuthor.id;
      }
    }

    if (!authorId) {
      return jsonResponse({ error: 'Could not resolve author profile for this book.' }, 400, cors);
    }

    const { data: insertedBook, error: bookErr } = await adminClient
      .from('books')
      .insert({
        title: rawTitle,
        native_title: nativeTitle,
        author_id: authorId,
        language,
        category: subject,
        cover_url: coverUrl,
        pdf_url: publicArchiveUrl,
        page_count: pageCount,
        file_size_mb: fileSizeMb,
        description,
        publisher,
        uploaded_by: userId,
        ia_identifier: iaIdentifier,
        ia_filename: iaFilename,
        status: 'live',
        is_verified_sunni: true,
        is_quarantined: false,
        is_featured: false,
      })
      .select('*')
      .single();

    if (bookErr || !insertedBook) {
      return jsonResponse(
        { error: bookErr?.message || 'Failed to save book metadata.' },
        500,
        cors
      );
    }

    return jsonResponse(
      {
        ok: true,
        kind: 'book',
        item: insertedBook,
        publicUrl: publicArchiveUrl,
        propagationNotice: 'Finalizing archive (~20–30s) before worldwide PDF streaming settles.',
      },
      201,
      cors
    );
  } catch (err: any) {
    return jsonResponse(
      { error: err?.message || 'Unexpected error during upload.' },
      500,
      cors
    );
  }
});
