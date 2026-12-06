-- Migration: Moderation Alerts, Banned Profile Reason, User Notifications & Public Banned Lookup

-- 1. Track explicit ban reason and timestamp on creator_profiles
ALTER TABLE public.creator_profiles
  ADD COLUMN IF NOT EXISTS ban_reason TEXT,
  ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ;

-- 2. Persistent user notifications table for profile bans, reinstatements & content removals
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('profile_banned', 'profile_unbanned', 'content_removed', 'info')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  related_item_id TEXT,
  related_item_title TEXT,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_unread
  ON public.user_notifications (user_id, is_read, created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own moderation alerts" ON public.user_notifications;
CREATE POLICY "Users read own moderation alerts"
  ON public.user_notifications FOR SELECT
  USING (auth.uid() = user_id OR public.is_lawaih_admin());

DROP POLICY IF EXISTS "Users mark own alerts read" ON public.user_notifications;
CREATE POLICY "Users mark own alerts read"
  ON public.user_notifications FOR UPDATE
  USING (auth.uid() = user_id OR public.is_lawaih_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_lawaih_admin());

DROP POLICY IF EXISTS "Admins manage moderation alerts" ON public.user_notifications;
CREATE POLICY "Admins manage moderation alerts"
  ON public.user_notifications FOR INSERT
  WITH CHECK (public.is_lawaih_admin());

DROP POLICY IF EXISTS "Admins delete moderation alerts" ON public.user_notifications;
CREATE POLICY "Admins delete moderation alerts"
  ON public.user_notifications FOR DELETE
  USING (public.is_lawaih_admin());

GRANT SELECT, UPDATE ON public.user_notifications TO authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.user_notifications;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- 3. Automatic trigger on creator_profiles ban / unban state changes
CREATE OR REPLACE FUNCTION public.trg_notify_creator_ban_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_privileged BOOLEAN;
  v_reason TEXT;
BEGIN
  v_is_privileged := (
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR (auth.uid() IS NOT NULL AND public.is_lawaih_admin())
  );

  IF NOT v_is_privileged THEN
    IF NEW.ban_reason IS DISTINCT FROM OLD.ban_reason
       OR NEW.banned_at IS DISTINCT FROM OLD.banned_at
    THEN
      RAISE EXCEPTION 'Insufficient privileges to modify moderation metadata';
    END IF;
  END IF;

  IF NEW.is_banned IS DISTINCT FROM OLD.is_banned THEN
    IF NEW.is_banned = true THEN
      NEW.banned_at := now();
      v_reason := nullif(trim(coalesce(NEW.ban_reason, '')), '');
      INSERT INTO public.user_notifications (user_id, kind, title, message)
      VALUES (
        NEW.id,
        'profile_banned',
        'Profile Banned',
        CASE
          WHEN v_reason IS NOT NULL THEN
            'Your profile has been banned due to policy violations: ' || v_reason
          ELSE
            'Your profile has been banned due to policy violations.'
        END
      );
    ELSE
      NEW.banned_at := NULL;
      NEW.ban_reason := NULL;
      INSERT INTO public.user_notifications (user_id, kind, title, message)
      VALUES (
        NEW.id,
        'profile_unbanned',
        'Profile Reinstated',
        'Your profile restrictions have been lifted and your account is active again.'
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_creator_ban_status ON public.creator_profiles;
CREATE TRIGGER trg_notify_creator_ban_status
  BEFORE UPDATE OF is_banned, ban_reason ON public.creator_profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_notify_creator_ban_status();

-- 4. Safe public lookup when visiting a banned /scholar/<slug> URL (never exposes email or user PII)
CREATE OR REPLACE FUNCTION public.get_public_banned_profile_notice(p_slug TEXT)
RETURNS TABLE (
  display_name TEXT,
  slug TEXT,
  creator_type TEXT,
  ban_reason TEXT,
  banned_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    cp.display_name,
    cp.slug,
    cp.creator_type,
    cp.ban_reason,
    cp.banned_at
  FROM public.creator_profiles cp
  WHERE lower(cp.slug) = lower(trim(coalesce(p_slug, '')))
    AND cp.is_banned = true
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_banned_profile_notice(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_banned_profile_notice(TEXT) TO anon, authenticated;
