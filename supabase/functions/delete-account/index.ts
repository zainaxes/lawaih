// Supabase Edge Function: delete-account
// Self-service GDPR / privacy right-to-erasure endpoint for Lawaih for Creators.
// Permanently deletes the authenticated creator's Auth user, creator_profiles,
// uploaded tracks/books, Internet Archive IAS3 objects, track_lyrics,
// Storage assets (avatars/banners/covers), and unreferenced reciter/author rows.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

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
    'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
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

async function deleteIaObject(
  iaAccessKey: string,
  iaSecretKey: string,
  iaIdentifier: string,
  iaFilename: string
): Promise<boolean> {
  if (!iaAccessKey || !iaSecretKey || !iaIdentifier || !iaFilename) return true;
  const s3Url = `https://s3.us.archive.org/${encodeURIComponent(iaIdentifier)}/${encodeURIComponent(
    iaFilename
  )}`;
  try {
    const res = await fetch(s3Url, {
      method: 'DELETE',
      headers: {
        Authorization: `LOW ${iaAccessKey}:${iaSecretKey}`,
        'x-archive-cascade-delete': '1',
      },
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    return jsonResponse({ error: 'Method not allowed' }, 405, cors);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const iaAccessKey = Deno.env.get('IA_ACCESS_KEY') || '';
    const iaSecretKey = Deno.env.get('IA_SECRET_KEY') || '';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server configuration missing.' }, 500, cors);
    }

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

    const payload = await req.json().catch(() => ({}));
    if (String(payload?.confirm || '').trim().toUpperCase() !== 'DELETE') {
      return jsonResponse(
        { error: 'Please type DELETE to confirm permanent account and data deletion.' },
        400,
        cors
      );
    }

    const { data: profile } = await adminClient
      .from('creator_profiles')
      .select('id, role, linked_reciter_id, linked_author_id')
      .eq('id', userId)
      .maybeSingle();

    if (profile?.role === 'admin') {
      return jsonResponse(
        { error: 'Administrator accounts cannot be self-deleted from Creator Studio.' },
        403,
        cors
      );
    }

    // 1. Gather all tracks & books uploaded by this user
    const [{ data: tracks }, { data: books }] = await Promise.all([
      adminClient
        .from('tracks')
        .select('id, ia_identifier, ia_filename')
        .eq('uploaded_by', userId),
      adminClient
        .from('books')
        .select('id, ia_identifier, ia_filename')
        .eq('uploaded_by', userId),
    ]);

    const userTracks = tracks || [];
    const userBooks = books || [];

    // 2. Delete Internet Archive IAS3 objects in parallel (best-effort)
    let iaCleaned = 0;
    const iaTasks: Array<Promise<void>> = [];
    for (const item of [...userTracks, ...userBooks]) {
      if (item.ia_identifier && item.ia_filename) {
        iaTasks.push(
          deleteIaObject(iaAccessKey, iaSecretKey, item.ia_identifier, item.ia_filename).then(
            (ok) => {
              if (ok) iaCleaned += 1;
            }
          )
        );
      }
    }
    await Promise.all(iaTasks);

    // 3. Delete track_lyrics authored by user or belonging to user's tracks
    const trackIds = userTracks.map((t) => t.id);
    await adminClient.from('track_lyrics').delete().eq('created_by', userId);
    if (trackIds.length > 0) {
      await adminClient.from('track_lyrics').delete().in('track_id', trackIds);
    }

    // 4. Delete tracks & books rows uploaded by this user
    if (userTracks.length > 0) {
      await adminClient.from('tracks').delete().eq('uploaded_by', userId);
    }
    if (userBooks.length > 0) {
      await adminClient.from('books').delete().eq('uploaded_by', userId);
    }

    // 5. Remove user's uploaded images from Supabase Storage buckets
    let deletedStorageObjects = 0;
    for (const bucket of ['creator-avatars', 'creator-banners', 'creator-covers']) {
      const { data: listed } = await adminClient.storage.from(bucket).list(userId, { limit: 100 });
      if (listed && listed.length > 0) {
        const paths = listed.map((f) => `${userId}/${f.name}`);
        const { error: rmErr } = await adminClient.storage.from(bucket).remove(paths);
        if (!rmErr) deletedStorageObjects += paths.length;
      }
    }

    // 6. Clean up public reciter & author entities if no other catalog rows reference them
    const linkedReciterId = profile?.linked_reciter_id || null;
    const linkedAuthorId = profile?.linked_author_id || null;

    await adminClient.from('creator_profiles').delete().eq('id', userId);

    if (linkedReciterId) {
      const { count } = await adminClient
        .from('tracks')
        .select('id', { count: 'exact', head: true })
        .eq('reciter_id', linkedReciterId);
      if ((count || 0) === 0) {
        await adminClient.from('reciters').delete().eq('id', linkedReciterId);
      }
    }

    if (linkedAuthorId) {
      const { count } = await adminClient
        .from('books')
        .select('id', { count: 'exact', head: true })
        .eq('author_id', linkedAuthorId);
      if ((count || 0) === 0) {
        await adminClient.from('authors').delete().eq('id', linkedAuthorId);
      }
    }

    // 7. Delete Auth user permanently
    const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(userId);
    if (delAuthErr) {
      return jsonResponse(
        { error: delAuthErr.message || 'Failed to delete authentication identity.' },
        500,
        cors
      );
    }

    return jsonResponse(
      {
        ok: true,
        deletedTracks: userTracks.length,
        deletedBooks: userBooks.length,
        deletedStorageObjects,
        iaCleaned,
      },
      200,
      cors
    );
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Unexpected account deletion error.' }, 500, cors);
  }
});
