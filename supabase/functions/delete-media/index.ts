// Supabase Edge Function: delete-media
// Deploy: supabase functions deploy delete-media
// Required Secrets: IA_ACCESS_KEY, IA_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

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
      return jsonResponse({ error: 'Server Supabase configuration missing.' }, 500, cors);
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
    const callerId = userData.user.id;

    const { data: callerProfile } = await adminClient
      .from('creator_profiles')
      .select('role, is_banned')
      .eq('id', callerId)
      .single();

    if (callerProfile?.is_banned) {
      return jsonResponse({ error: 'Account is suspended.' }, 403, cors);
    }
    const isAdmin = callerProfile?.role === 'admin';

    const payload = await req.json().catch(() => null);
    const kind = String(payload?.kind || '').toLowerCase() as 'audio' | 'book';
    const id = String(payload?.id || '').trim();
    const removalReason = String(payload?.reason || '').trim().slice(0, 300);
    if ((kind !== 'audio' && kind !== 'book') || !id) {
      return jsonResponse({ error: 'Expected kind ("audio" | "book") and item id.' }, 400, cors);
    }

    const table = kind === 'book' ? 'books' : 'tracks';
    const { data: item, error: fetchErr } = await adminClient
      .from(table)
      .select('id, title, uploaded_by, ia_identifier, ia_filename, status')
      .eq('id', id)
      .single();

    if (fetchErr || !item) {
      return jsonResponse({ error: 'Item not found.' }, 404, cors);
    }

    if (!isAdmin && item.uploaded_by !== callerId) {
      return jsonResponse({ error: 'Forbidden: you do not own this upload.' }, 403, cors);
    }

    const notifyOwnerRemoval = async () => {
      if (!item.uploaded_by || item.uploaded_by === callerId) return;
      const itemTitle = String(item.title || 'Uploaded release').trim();
      const message = removalReason
        ? `"${itemTitle}" was removed due to policy violations: ${removalReason}`
        : `"${itemTitle}" was removed due to policy violations.`;
      await adminClient.from('user_notifications').insert({
        user_id: item.uploaded_by,
        kind: 'content_removed',
        title: 'Content Removed',
        message,
        related_item_id: item.id,
        related_item_title: itemTitle,
      });
    };

    // 1. Immediately hide item from public catalog in Supabase
    await adminClient
      .from(table)
      .update({ status: 'pending_ia_delete', is_quarantined: true })
      .eq('id', id);

    // 2. Delete backing file from Internet Archive IAS3 if tracked
    let iaDeleted = true;
    let iaStatus = 200;

    if (item.ia_identifier && item.ia_filename) {
      if (!iaAccessKey || !iaSecretKey) {
        iaDeleted = false;
        iaStatus = 503;
      } else {
        const s3Url = `https://s3.us.archive.org/${encodeURIComponent(
          item.ia_identifier
        )}/${encodeURIComponent(item.ia_filename)}`;

        const iaRes = await fetch(s3Url, {
          method: 'DELETE',
          headers: {
            Authorization: `LOW ${iaAccessKey}:${iaSecretKey}`,
            'x-archive-cascade-delete': '1',
          },
        }).catch(() => null);

        iaStatus = iaRes ? iaRes.status : 503;
        // 200, 204, or 404 (already gone) mean IA cleanup is complete
        if (!iaRes || (!iaRes.ok && iaRes.status !== 404)) {
          iaDeleted = false;
        }
      }
    }

    if (iaDeleted) {
      // Remove database row cleanly once archive object is removed
      await adminClient.from(table).delete().eq('id', id);
      await notifyOwnerRemoval().catch(() => {});
      return jsonResponse({ ok: true, id, kind, status: 'deleted', iaStatus }, 200, cors);
    }

    // On 409 / 503 / transient IA lock, keep hidden with pending_ia_delete for 1-click Admin retry
    await adminClient
      .from(table)
      .update({ status: 'pending_ia_delete', is_quarantined: true })
      .eq('id', id);
    await notifyOwnerRemoval().catch(() => {});

    return jsonResponse(
      {
        ok: true,
        id,
        kind,
        status: 'pending_ia_delete',
        iaStatus,
        message: 'Removed from public Lawaih catalog; Internet Archive deletion queued for retry.',
      },
      202,
      cors
    );
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Unexpected delete error.' }, 500, cors);
  }
});
