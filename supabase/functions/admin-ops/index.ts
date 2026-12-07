// Supabase Edge Function: admin-ops
// Privileged server-side endpoints for Official Profiles, Admin Impersonation,
// Multi-Tier Badge Management, and Audit Logging.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { randomBytes, scryptSync } from 'node:crypto';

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
      : 'https://lawaih.zainaxes.com';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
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

function hashPasswordScrypt(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$16384$8$1$${salt}$${derived}`;
}

function getClientIp(req: Request): string | null {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    null
  );
}

function sanitizeSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

async function writeAuditLog(
  adminClient: any,
  adminId: string,
  action: string,
  targetUserId: string | null,
  metadata: Record<string, unknown>,
  ipAddress: string | null
) {
  await adminClient.from('admin_audit_logs').insert({
    admin_id: adminId,
    action,
    target_user_id: targetUserId,
    metadata_json: metadata,
    ip_address: ipAddress,
  });
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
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

    const { data: callerData, error: callerErr } = await adminClient.auth.getUser(token);
    if (callerErr || !callerData?.user) {
      return jsonResponse({ error: 'Invalid or expired session.' }, 401, cors);
    }
    const adminId = callerData.user.id;

    const { data: callerProfile } = await adminClient
      .from('creator_profiles')
      .select('id, email, role, is_banned')
      .eq('id', adminId)
      .single();

    if (
      !callerProfile ||
      callerProfile.is_banned ||
      !['admin', 'super_admin'].includes(callerProfile.role)
    ) {
      return jsonResponse({ error: 'Forbidden: administrator privileges required.' }, 403, cors);
    }

    const url = new URL(req.url);
    const fnPath = url.pathname.replace(/^.*\/admin-ops\/?/, '').replace(/^\/+|\/+$/g, '');
    const ipAddress = getClientIp(req);

    // 1. POST /profiles -> Create Official Admin-Managed Profile
    if (req.method === 'POST' && fnPath === 'profiles') {
      const body = await req.json().catch(() => ({}));
      const displayName = String(body.display_name || '').trim();
      const username = sanitizeSlug(String(body.username || ''));
      const creatorType = String(body.creator_type || 'Scholar / Speaker').trim();
      const bio = String(body.bio || '').trim();
      const avatarUrl = String(body.avatar_url || '').trim() || null;
      const coverUrl = String(body.cover_url || '').trim() || null;
      const contactEmailRaw = String(body.contact_email || '').trim().toLowerCase();
      const enableDirectLogin = Boolean(body.enable_direct_login);
      const temporaryPassword = String(body.temporary_password || '');
      let badgeTierId = String(body.badge_tier_id || '').trim() || null;

      if (displayName.length < 2 || displayName.length > 100) {
        return jsonResponse({ error: 'Display name must be between 2 and 100 characters.' }, 400, cors);
      }
      if (!/^[a-z0-9][a-z0-9-]{2,47}$/.test(username)) {
        return jsonResponse(
          { error: 'Username/handle must be 3–48 lowercase letters, numbers, or hyphens.' },
          400,
          cors
        );
      }
      if (enableDirectLogin && temporaryPassword.length < 8) {
        return jsonResponse(
          { error: 'Temporary password must be at least 8 characters when direct login is enabled.' },
          400,
          cors
        );
      }

      const { data: slugCheck } = await adminClient.rpc('is_creator_slug_available', {
        p_slug: username,
        p_user_id: null,
      });
      if (!slugCheck?.available) {
        return jsonResponse(
          { error: slugCheck?.reason || 'This handle/username is already taken.' },
          409,
          cors
        );
      }

      if (!badgeTierId) {
        const { data: officialTier } = await adminClient
          .from('badge_tiers')
          .select('id')
          .eq('slug', 'official')
          .maybeSingle();
        badgeTierId = officialTier?.id || null;
      }

      const effectiveEmail =
        contactEmailRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmailRaw)
          ? contactEmailRaw
          : `official-${username}-${randomBytes(3).toString('hex')}@internal.lawaih.zainaxes.com`;

      const { data: existingEmailProfile } = await adminClient
        .from('creator_profiles')
        .select('id')
        .ilike('email', effectiveEmail)
        .maybeSingle();
      if (existingEmailProfile) {
        return jsonResponse(
          { error: 'An account with this contact email already exists.' },
          409,
          cors
        );
      }

      const initialPassword =
        enableDirectLogin && temporaryPassword
          ? temporaryPassword
          : randomBytes(24).toString('base64url');

      const { data: createdAuth, error: createAuthErr } = await adminClient.auth.admin.createUser({
        email: effectiveEmail,
        password: initialPassword,
        email_confirm: true,
        user_metadata: {
          full_name: displayName,
          account_origin: 'admin_created',
          is_official: true,
        },
      });

      if (createAuthErr || !createdAuth?.user) {
        return jsonResponse(
          { error: createAuthErr?.message || 'Failed to create official user account.' },
          400,
          cors
        );
      }

      const newUserId = createdAuth.user.id;
      const hasPassword = Boolean(enableDirectLogin && temporaryPassword);

      const { error: profUpdateErr } = await adminClient
        .from('creator_profiles')
        .upsert(
          {
            id: newUserId,
            email: effectiveEmail,
            display_name: displayName,
            slug: username,
            creator_type: creatorType,
            bio,
            avatar_url: avatarUrl,
            banner_url: coverUrl,
            account_origin: 'admin_created',
            created_by_admin_id: adminId,
            is_official: true,
            email_verified: true,
            badge_tier_id: badgeTierId,
            is_verified: Boolean(badgeTierId),
            onboarding_completed: true,
            has_password: hasPassword,
            password_updated_at: hasPassword ? new Date().toISOString() : null,
            oauth_hijack_locked: true,
          },
          { onConflict: 'id' }
        );

      if (profUpdateErr) {
        await adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
        return jsonResponse({ error: profUpdateErr.message }, 400, cors);
      }

      await adminClient.rpc('provision_creator_workspace', { p_user_id: newUserId });

      if (hasPassword) {
        await adminClient.from('creator_auth_secrets').upsert(
          {
            user_id: newUserId,
            password_hash: hashPasswordScrypt(temporaryPassword),
            password_updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        );
      }

      await writeAuditLog(
        adminClient,
        adminId,
        'create_official_profile',
        newUserId,
        {
          display_name: displayName,
          slug: username,
          badge_tier_id: badgeTierId,
          enable_direct_login: hasPassword,
        },
        ipAddress
      );

      const { data: createdProfile } = await adminClient
        .from('creator_profiles')
        .select('*, badge_tier:badge_tiers(*)')
        .eq('id', newUserId)
        .single();

      return jsonResponse({ ok: true, profile: createdProfile }, 201, cors);
    }

    // 2. POST /impersonate/:targetProfileId -> Mint short-lived Studio session for Official Profile
    if (req.method === 'POST' && fnPath.startsWith('impersonate/')) {
      const targetProfileId = fnPath.slice('impersonate/'.length).trim();
      if (!targetProfileId) {
        return jsonResponse({ error: 'Target profile ID is required.' }, 400, cors);
      }

      const { data: targetProfile, error: targetErr } = await adminClient
        .from('creator_profiles')
        .select('*, badge_tier:badge_tiers(*)')
        .eq('id', targetProfileId)
        .single();

      if (targetErr || !targetProfile) {
        return jsonResponse({ error: 'Target profile not found.' }, 404, cors);
      }
      if (targetProfile.account_origin !== 'admin_created') {
        return jsonResponse(
          { error: 'Admin impersonation is restricted to admin-created Official profiles.' },
          403,
          cors
        );
      }
      if (targetProfile.is_banned) {
        return jsonResponse({ error: 'Cannot impersonate a banned profile.' }, 403, cors);
      }

      const { data: targetAuthUser, error: authLookupErr } =
        await adminClient.auth.admin.getUserById(targetProfileId);
      if (authLookupErr || !targetAuthUser?.user?.email) {
        return jsonResponse({ error: 'Target auth account could not be resolved.' }, 404, cors);
      }

      const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'magiclink',
        email: targetAuthUser.user.email,
      });
      const hashedToken = linkData?.properties?.hashed_token;
      if (linkErr || !hashedToken) {
        return jsonResponse(
          { error: linkErr?.message || 'Could not generate impersonation session.' },
          500,
          cors
        );
      }

      const verifyClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
        auth: { persistSession: false },
      });
      const { data: otpData, error: otpErr } = await verifyClient.auth.verifyOtp({
        token_hash: hashedToken,
        type: 'magiclink',
      });
      if (otpErr || !otpData?.session) {
        return jsonResponse(
          { error: otpErr?.message || 'Failed to exchange impersonation token.' },
          500,
          cors
        );
      }

      await writeAuditLog(
        adminClient,
        adminId,
        'impersonate_start',
        targetProfileId,
        {
          target_slug: targetProfile.slug,
          target_display_name: targetProfile.display_name,
        },
        ipAddress
      );

      return jsonResponse(
        {
          ok: true,
          session: otpData.session,
          targetProfile,
          actorAdminId: adminId,
          actorAdminEmail: callerProfile.email,
        },
        200,
        cors
      );
    }

    // 3. POST /badges/assign -> Assign / remove badge tier on a user + audit log
    if (req.method === 'POST' && fnPath === 'badges/assign') {
      const body = await req.json().catch(() => ({}));
      const targetUserId = String(body.target_user_id || '').trim();
      const badgeTierId = body.badge_tier_id ? String(body.badge_tier_id).trim() : null;
      const note = String(body.note || '').trim() || null;

      if (!targetUserId) {
        return jsonResponse({ error: 'target_user_id is required.' }, 400, cors);
      }

      let tierName = 'None';
      if (badgeTierId) {
        const { data: tier } = await adminClient
          .from('badge_tiers')
          .select('id, name, slug')
          .eq('id', badgeTierId)
          .single();
        if (!tier) {
          return jsonResponse({ error: 'Selected badge tier not found.' }, 404, cors);
        }
        tierName = tier.name;
      }

      const { error: updErr } = await adminClient
        .from('creator_profiles')
        .update({
          badge_tier_id: badgeTierId,
          is_verified: Boolean(badgeTierId),
        })
        .eq('id', targetUserId);

      if (updErr) {
        return jsonResponse({ error: updErr.message }, 400, cors);
      }

      await writeAuditLog(
        adminClient,
        adminId,
        'assign_badge_tier',
        targetUserId,
        { badge_tier_id: badgeTierId, tier_name: tierName, note },
        ipAddress
      );

      return jsonResponse({ ok: true }, 200, cors);
    }

    // 4. POST /badges/tiers & PATCH /badges/tiers/:id -> Manage configurable badge tiers
    if (req.method === 'POST' && fnPath === 'badges/tiers') {
      const body = await req.json().catch(() => ({}));
      const slug = sanitizeSlug(String(body.slug || body.name || ''));
      const name = String(body.name || '').trim();
      const colorHex = String(body.color_hex || '#3B82F6').trim();
      const labelText = String(body.label_text || '').trim() || null;
      const tooltipText = String(body.tooltip_text || '').trim() || `${name} account`;
      const isAdminOnly = Boolean(body.is_admin_only);
      const sortPriority = Number.isFinite(Number(body.sort_priority))
        ? Number(body.sort_priority)
        : 50;

      if (!slug || !name) {
        return jsonResponse({ error: 'Badge name and slug are required.' }, 400, cors);
      }
      if (!/^#[0-9a-fA-F]{6}$/.test(colorHex)) {
        return jsonResponse({ error: 'color_hex must be a 6-digit hex color (e.g. #10B981).' }, 400, cors);
      }

      const { data: tier, error: insErr } = await adminClient
        .from('badge_tiers')
        .insert({
          slug,
          name,
          color_hex: colorHex,
          label_text: labelText,
          tooltip_text: tooltipText,
          is_admin_only: isAdminOnly,
          is_active: true,
          sort_priority: sortPriority,
        })
        .select('*')
        .single();

      if (insErr) {
        return jsonResponse({ error: insErr.message }, 400, cors);
      }

      await writeAuditLog(
        adminClient,
        adminId,
        'create_badge_tier',
        null,
        { slug, name, color_hex: colorHex },
        ipAddress
      );

      return jsonResponse({ ok: true, tier }, 201, cors);
    }

    if (req.method === 'PATCH' && fnPath.startsWith('badges/tiers/')) {
      const tierId = fnPath.slice('badges/tiers/'.length).trim();
      const body = await req.json().catch(() => ({}));
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.name !== undefined) updates.name = String(body.name).trim();
      if (body.color_hex !== undefined) updates.color_hex = String(body.color_hex).trim();
      if (body.label_text !== undefined) {
        updates.label_text = String(body.label_text || '').trim() || null;
      }
      if (body.tooltip_text !== undefined) updates.tooltip_text = String(body.tooltip_text).trim();
      if (body.is_admin_only !== undefined) updates.is_admin_only = Boolean(body.is_admin_only);
      if (body.is_active !== undefined) updates.is_active = Boolean(body.is_active);
      if (body.sort_priority !== undefined) updates.sort_priority = Number(body.sort_priority);

      const { data: tier, error: updErr } = await adminClient
        .from('badge_tiers')
        .update(updates)
        .eq('id', tierId)
        .select('*')
        .single();

      if (updErr) {
        return jsonResponse({ error: updErr.message }, 400, cors);
      }

      await writeAuditLog(
        adminClient,
        adminId,
        'update_badge_tier',
        null,
        { tier_id: tierId, updates },
        ipAddress
      );

      return jsonResponse({ ok: true, tier }, 200, cors);
    }

    // 5. POST /unlock-oauth -> Explicitly unlock OAuth hijack protection to transfer ownership
    if (req.method === 'POST' && fnPath === 'unlock-oauth') {
      const body = await req.json().catch(() => ({}));
      const targetUserId = String(body.target_user_id || '').trim();
      if (!targetUserId) {
        return jsonResponse({ error: 'target_user_id is required.' }, 400, cors);
      }
      const { error: updErr } = await adminClient
        .from('creator_profiles')
        .update({ oauth_hijack_locked: false })
        .eq('id', targetUserId);
      if (updErr) {
        return jsonResponse({ error: updErr.message }, 400, cors);
      }
      await writeAuditLog(
        adminClient,
        adminId,
        'unlock_official_oauth',
        targetUserId,
        {},
        ipAddress
      );
      return jsonResponse({ ok: true }, 200, cors);
    }

    // 6. GET /audit-logs -> Recent admin actions
    if (req.method === 'GET' && fnPath === 'audit-logs') {
      const { data: logs, error: logErr } = await adminClient
        .from('admin_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(60);
      if (logErr) {
        return jsonResponse({ error: logErr.message }, 400, cors);
      }
      return jsonResponse({ ok: true, logs: logs || [] }, 200, cors);
    }

    return jsonResponse({ error: 'Unknown admin endpoint.' }, 404, cors);
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Unexpected admin error.' }, 500, cors);
  }
});
