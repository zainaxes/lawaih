-- ============================================================================
-- LAWAIH P10: OFFICIAL ADMIN PROFILES, MULTI-TIER BADGE REGISTRY & UNIFIED AUTH
-- ============================================================================

-- 1. Configurable Multi-Tier Verification Badge Registry
CREATE TABLE IF NOT EXISTS public.badge_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  color_hex TEXT NOT NULL DEFAULT '#3B82F6',
  label_text TEXT,
  tooltip_text TEXT NOT NULL DEFAULT 'Verified account',
  is_admin_only BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_priority INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.badge_tiers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read active badge tiers" ON public.badge_tiers;
CREATE POLICY "Public can read active badge tiers"
  ON public.badge_tiers
  FOR SELECT
  USING (is_active = true);

-- Seed default badge tiers (idempotent)
INSERT INTO public.badge_tiers (slug, name, color_hex, label_text, tooltip_text, is_admin_only, sort_priority)
VALUES
  ('official', 'Official', '#10B981', 'Official', 'Official platform-managed account', true, 1),
  ('verified', 'Verified', '#3B82F6', NULL, 'Verified creator or scholar account', false, 2),
  ('partner', 'Partner Organization', '#F59E0B', 'Partner', 'Verified Islamic organization or library partner', true, 3),
  ('featured', 'Featured Contributor', '#8B5CF6', NULL, 'Featured contributor on Lawaih', true, 4)
ON CONFLICT (slug) DO NOTHING;

-- 2. Extend unified creator_profiles table (no separate admin-profile table)
ALTER TABLE public.creator_profiles
  DROP CONSTRAINT IF EXISTS creator_profiles_role_check;

ALTER TABLE public.creator_profiles
  ADD CONSTRAINT creator_profiles_role_check
  CHECK (role IN ('creator', 'admin', 'super_admin'));

ALTER TABLE public.creator_profiles
  ADD COLUMN IF NOT EXISTS account_origin TEXT NOT NULL DEFAULT 'self_signup',
  ADD COLUMN IF NOT EXISTS created_by_admin_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_official BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS badge_tier_id UUID REFERENCES public.badge_tiers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS has_password BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS oauth_hijack_locked BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'creator_profiles_account_origin_check'
  ) THEN
    ALTER TABLE public.creator_profiles
      ADD CONSTRAINT creator_profiles_account_origin_check
      CHECK (account_origin IN ('self_signup', 'admin_created'));
  END IF;
END $$;

-- Extend reciters so public catalog carries badge_tier_id and is_official
ALTER TABLE public.reciters
  ADD COLUMN IF NOT EXISTS badge_tier_id UUID REFERENCES public.badge_tiers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_official BOOLEAN NOT NULL DEFAULT false;

-- Update admin helper to support both admin and super_admin
CREATE OR REPLACE FUNCTION public.is_lawaih_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.creator_profiles
    WHERE id = auth.uid()
      AND role IN ('admin', 'super_admin')
      AND is_banned = false
  );
$$;

DROP POLICY IF EXISTS "Admins can manage badge tiers" ON public.badge_tiers;
CREATE POLICY "Admins can manage badge tiers"
  ON public.badge_tiers
  FOR ALL
  USING (public.is_lawaih_admin())
  WITH CHECK (public.is_lawaih_admin());

-- 3. One-time backfill: map existing verified profiles & reciters -> 'verified' Blue Tick
DO $$
DECLARE
  v_verified_id UUID;
BEGIN
  SELECT id INTO v_verified_id FROM public.badge_tiers WHERE slug = 'verified' LIMIT 1;
  IF v_verified_id IS NOT NULL THEN
    UPDATE public.creator_profiles
    SET badge_tier_id = v_verified_id
    WHERE is_verified = true
      AND badge_tier_id IS NULL;

    UPDATE public.reciters
    SET badge_tier_id = v_verified_id
    WHERE verified_badge = true
      AND badge_tier_id IS NULL;
  END IF;
END $$;

-- 4. Admin Audit Logs table
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  target_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs (created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins can read audit logs"
  ON public.admin_audit_logs
  FOR SELECT
  USING (public.is_lawaih_admin());

DROP POLICY IF EXISTS "Admins can insert audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins can insert audit logs"
  ON public.admin_audit_logs
  FOR INSERT
  WITH CHECK (public.is_lawaih_admin() AND admin_id = auth.uid());

-- 5. Server-only Auth Secrets, Reset Tokens, and Rate Limits (never exposed to client)
CREATE TABLE IF NOT EXISTS public.creator_auth_secrets (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  password_hash TEXT,
  password_updated_at TIMESTAMPTZ,
  google_sub TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.creator_auth_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.creator_auth_secrets FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user
  ON public.password_reset_tokens (user_id, created_at DESC);

ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.password_reset_tokens FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_rate_limits FROM anon, authenticated;

-- 6. Shared workspace provisioning helper (used by both normal signups & admin-created profiles)
CREATE OR REPLACE FUNCTION public.provision_creator_workspace(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof public.creator_profiles%ROWTYPE;
  v_reciter_id UUID;
  v_author_id UUID;
BEGIN
  SELECT * INTO v_prof FROM public.creator_profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_prof.onboarding_completed = true AND v_prof.slug IS NOT NULL AND trim(v_prof.display_name) <> '' THEN
    IF v_prof.linked_reciter_id IS NULL THEN
      INSERT INTO public.reciters (
        name, slug, bio, avatar_url, banner_url, verified_badge, is_verified_sunni,
        is_creator, is_official, badge_tier_id, monthly_listeners_display
      )
      VALUES (
        v_prof.display_name,
        v_prof.slug,
        v_prof.bio,
        v_prof.avatar_url,
        v_prof.banner_url,
        (v_prof.badge_tier_id IS NOT NULL OR v_prof.is_verified),
        NOT v_prof.is_banned,
        true,
        v_prof.is_official,
        v_prof.badge_tier_id,
        v_prof.creator_type
      )
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        bio = EXCLUDED.bio,
        avatar_url = EXCLUDED.avatar_url,
        banner_url = EXCLUDED.banner_url,
        verified_badge = EXCLUDED.verified_badge,
        is_verified_sunni = EXCLUDED.is_verified_sunni,
        is_creator = true,
        is_official = EXCLUDED.is_official,
        badge_tier_id = EXCLUDED.badge_tier_id,
        monthly_listeners_display = EXCLUDED.monthly_listeners_display
      RETURNING id INTO v_reciter_id;

      PERFORM set_config('lawaih.internal_sync', 'on', true);
      UPDATE public.creator_profiles
        SET linked_reciter_id = v_reciter_id
      WHERE id = v_prof.id AND linked_reciter_id IS NULL;
      PERFORM set_config('lawaih.internal_sync', '', true);
    END IF;

    IF v_prof.linked_author_id IS NULL THEN
      INSERT INTO public.authors (name, slug, era, bio, avatar_url, is_verified_sunni)
      VALUES (v_prof.display_name, v_prof.slug, 'Modern', v_prof.bio, v_prof.avatar_url, NOT v_prof.is_banned)
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        bio = EXCLUDED.bio,
        avatar_url = EXCLUDED.avatar_url,
        is_verified_sunni = EXCLUDED.is_verified_sunni
      RETURNING id INTO v_author_id;

      PERFORM set_config('lawaih.internal_sync', 'on', true);
      UPDATE public.creator_profiles
        SET linked_author_id = v_author_id
      WHERE id = v_prof.id AND linked_author_id IS NULL;
      PERFORM set_config('lawaih.internal_sync', '', true);
    END IF;
  END IF;
END;
$$;

-- 7. Update privilege guard to protect badge_tier_id, account_origin, is_official, email_verified, has_password
CREATE OR REPLACE FUNCTION public.guard_creator_profile_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slug_check JSONB;
  v_is_service_role BOOLEAN := current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin');
  v_is_admin BOOLEAN := public.is_lawaih_admin();
  v_internal_sync BOOLEAN := (current_setting('lawaih.internal_sync', true) = 'on' AND pg_trigger_depth() > 1);
BEGIN
  NEW.updated_at := NOW();

  -- Keep derived is_verified boolean synchronized with badge_tier_id when badge_tier_id is set/cleared
  IF TG_OP = 'INSERT' THEN
    IF NEW.badge_tier_id IS NOT NULL THEN
      NEW.is_verified := true;
    END IF;
  ELSIF NEW.badge_tier_id IS DISTINCT FROM OLD.badge_tier_id THEN
    NEW.is_verified := (NEW.badge_tier_id IS NOT NULL);
  END IF;

  -- Normalize slug when provided
  IF NEW.slug IS NOT NULL AND trim(NEW.slug) <> '' THEN
    NEW.slug := lower(trim(NEW.slug));
    IF TG_OP = 'INSERT' OR NEW.slug IS DISTINCT FROM OLD.slug THEN
      v_slug_check := public.is_creator_slug_available(NEW.slug, NEW.id);
      IF NOT coalesce((v_slug_check ->> 'available')::boolean, false) THEN
        RAISE EXCEPTION '%', coalesce(v_slug_check ->> 'reason', 'Slug is unavailable.');
      END IF;
    END IF;
  END IF;

  -- Block non-admin/non-service edits to privileged columns
  IF TG_OP = 'UPDATE' AND NOT v_is_service_role AND NOT v_is_admin THEN
    IF NEW.is_verified IS DISTINCT FROM OLD.is_verified
      OR NEW.badge_tier_id IS DISTINCT FROM OLD.badge_tier_id
      OR NEW.is_banned IS DISTINCT FROM OLD.is_banned
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.daily_upload_limit IS DISTINCT FROM OLD.daily_upload_limit
      OR NEW.account_origin IS DISTINCT FROM OLD.account_origin
      OR NEW.created_by_admin_id IS DISTINCT FROM OLD.created_by_admin_id
      OR NEW.is_official IS DISTINCT FROM OLD.is_official
      OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
      OR NEW.has_password IS DISTINCT FROM OLD.has_password
      OR NEW.password_updated_at IS DISTINCT FROM OLD.password_updated_at
      OR NEW.oauth_hijack_locked IS DISTINCT FROM OLD.oauth_hijack_locked
      OR (
        NOT v_internal_sync AND (
          NEW.linked_reciter_id IS DISTINCT FROM OLD.linked_reciter_id
          OR NEW.linked_author_id IS DISTINCT FROM OLD.linked_author_id
        )
      )
    THEN
      RAISE EXCEPTION 'Only Lawaih administrators can modify verification, ban status, role, or upload limits.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 8. Update sync trigger so reciters inherits badge_tier_id and is_official
CREATE OR REPLACE FUNCTION public.sync_creator_to_public_entities()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reciter_id UUID;
  v_author_id UUID;
BEGIN
  IF NEW.onboarding_completed = true AND NEW.slug IS NOT NULL AND trim(NEW.display_name) <> '' THEN
    IF NEW.linked_reciter_id IS NULL THEN
      INSERT INTO public.reciters (
        name, slug, bio, avatar_url, banner_url, verified_badge, is_verified_sunni,
        is_creator, is_official, badge_tier_id, monthly_listeners_display
      )
      VALUES (
        NEW.display_name,
        NEW.slug,
        NEW.bio,
        NEW.avatar_url,
        NEW.banner_url,
        (NEW.badge_tier_id IS NOT NULL OR NEW.is_verified),
        NOT NEW.is_banned,
        true,
        NEW.is_official,
        NEW.badge_tier_id,
        NEW.creator_type
      )
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        bio = EXCLUDED.bio,
        avatar_url = EXCLUDED.avatar_url,
        banner_url = EXCLUDED.banner_url,
        verified_badge = EXCLUDED.verified_badge,
        is_verified_sunni = EXCLUDED.is_verified_sunni,
        is_creator = true,
        is_official = EXCLUDED.is_official,
        badge_tier_id = EXCLUDED.badge_tier_id,
        monthly_listeners_display = EXCLUDED.monthly_listeners_display
      RETURNING id INTO v_reciter_id;

      PERFORM set_config('lawaih.internal_sync', 'on', true);
      UPDATE public.creator_profiles
        SET linked_reciter_id = v_reciter_id
      WHERE id = NEW.id AND linked_reciter_id IS NULL;
      PERFORM set_config('lawaih.internal_sync', '', true);
    ELSE
      UPDATE public.reciters
      SET
        name = NEW.display_name,
        slug = NEW.slug,
        bio = NEW.bio,
        avatar_url = NEW.avatar_url,
        banner_url = NEW.banner_url,
        verified_badge = (NEW.badge_tier_id IS NOT NULL OR NEW.is_verified),
        is_verified_sunni = NOT NEW.is_banned,
        is_creator = true,
        is_official = NEW.is_official,
        badge_tier_id = NEW.badge_tier_id,
        monthly_listeners_display = NEW.creator_type
      WHERE id = NEW.linked_reciter_id;
    END IF;

    IF NEW.linked_author_id IS NULL THEN
      INSERT INTO public.authors (name, slug, era, bio, avatar_url, is_verified_sunni)
      VALUES (NEW.display_name, NEW.slug, 'Modern', NEW.bio, NEW.avatar_url, NOT NEW.is_banned)
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        bio = EXCLUDED.bio,
        avatar_url = EXCLUDED.avatar_url,
        is_verified_sunni = EXCLUDED.is_verified_sunni
      RETURNING id INTO v_author_id;

      PERFORM set_config('lawaih.internal_sync', 'on', true);
      UPDATE public.creator_profiles
        SET linked_author_id = v_author_id
      WHERE id = NEW.id AND linked_author_id IS NULL;
      PERFORM set_config('lawaih.internal_sync', '', true);
    ELSE
      UPDATE public.authors
      SET
        name = NEW.display_name,
        slug = NEW.slug,
        bio = NEW.bio,
        avatar_url = NEW.avatar_url,
        is_verified_sunni = NOT NEW.is_banned
      WHERE id = NEW.linked_author_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_creator_to_public_entities ON public.creator_profiles;
CREATE TRIGGER trg_sync_creator_to_public_entities
  AFTER INSERT OR UPDATE OF display_name, slug, bio, avatar_url, banner_url, is_verified, badge_tier_id, is_official, is_banned, onboarding_completed, creator_type
  ON public.creator_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_creator_to_public_entities();

-- 9. Recreate public_verified_reciters view with badge_tier metadata
DROP VIEW IF EXISTS public.public_verified_reciters CASCADE;
CREATE VIEW public.public_verified_reciters AS
SELECT
  r.*,
  bt.slug AS badge_tier_slug,
  bt.name AS badge_tier_name,
  bt.color_hex AS badge_tier_color_hex,
  bt.label_text AS badge_tier_label_text,
  bt.tooltip_text AS badge_tier_tooltip_text
FROM public.reciters r
LEFT JOIN public.badge_tiers bt ON bt.id = r.badge_tier_id AND bt.is_active = true
WHERE r.is_verified_sunni = true
  AND NOT EXISTS (
    SELECT 1
    FROM public.creator_profiles cp
    WHERE cp.linked_reciter_id = r.id
      AND cp.is_banned = true
  );

GRANT SELECT ON public.public_verified_reciters TO anon, authenticated;
GRANT SELECT ON public.badge_tiers TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.badge_tiers TO authenticated;
GRANT SELECT, INSERT ON public.admin_audit_logs TO authenticated;
GRANT ALL ON public.badge_tiers, public.admin_audit_logs, public.creator_auth_secrets, public.password_reset_tokens, public.auth_rate_limits TO service_role;
