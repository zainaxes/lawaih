-- ============================================================================
-- LAWAIH PHASE 6 (PLUS PHASE 5 ANDROID PUSH PREP):
-- SELF-TUNING MLOPS, A/B KILL-SWITCH, ETHICAL BILLING & USER-CENTRIC PAYOUTS
-- 100% Idempotent Migration (safe to re-run at any time)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ANDROID / iOS / WEB PUSH TOKENS (Phase 5 Launch Prep)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('android_fcm', 'ios_apns', 'web_push')),
  token text NOT NULL,
  device_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, token)
);

CREATE INDEX IF NOT EXISTS idx_user_push_tokens_user
  ON public.user_push_tokens (user_id);

ALTER TABLE public.user_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_push_tokens_owner_all" ON public.user_push_tokens;
CREATE POLICY "user_push_tokens_owner_all"
  ON public.user_push_tokens
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 2. SELF-TUNING MLOPS CONFIGS (`rec_model_configs`)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.rec_model_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version text NOT NULL UNIQUE,
  weights jsonb NOT NULL,
  snips_score real,
  crm_lcb_95 real,
  sample_size integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT false,
  notes text,
  created_by text NOT NULL DEFAULT 'ml_tuner_cron',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rec_model_configs_active
  ON public.rec_model_configs (is_active, created_at DESC);

ALTER TABLE public.rec_model_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rec_model_configs_admin_all" ON public.rec_model_configs;
CREATE POLICY "rec_model_configs_admin_all"
  ON public.rec_model_configs
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  );

INSERT INTO public.rec_model_configs (version, weights, snips_score, crm_lcb_95, sample_size, is_active, notes, created_by)
VALUES (
  'v1.0.0-baseline',
  '{
    "completion_weight": 1.0,
    "save_weight": 5.0,
    "playlist_add_weight": 4.0,
    "share_weight": 4.0,
    "rewind_weight": 6.0,
    "early_skip_penalty": 3.2,
    "log_q_gamma": 0.42,
    "nostalgia_boost": 1.35,
    "session_blend": 0.65,
    "rocchio_beta": 0.35
  }'::jsonb,
  0.0,
  0.0,
  0,
  true,
  'Initial Lawaih V2 production baseline weights',
  'system_seed'
)
ON CONFLICT (version) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. LIVE A/B EXPERIMENTATION & AUTO-KILLSWITCH
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.experiments (
  key text PRIMARY KEY,
  name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'running', 'paused', 'auto_killed', 'completed')),
  traffic_pct integer NOT NULL DEFAULT 10
    CHECK (traffic_pct >= 0 AND traffic_pct <= 100),
  variants jsonb NOT NULL DEFAULT '[{"name":"control","weight":50},{"name":"treatment","weight":50}]'::jsonb,
  killswitch_reason text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.experiment_metrics_daily (
  experiment_key text NOT NULL REFERENCES public.experiments(key) ON DELETE CASCADE,
  variant text NOT NULL,
  metric_date date NOT NULL DEFAULT CURRENT_DATE,
  sample_size integer NOT NULL DEFAULT 0,
  early_skip_rate real NOT NULL DEFAULT 0,
  median_session_sec real NOT NULL DEFAULT 0,
  save_rate real NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (experiment_key, variant, metric_date)
);

CREATE TABLE IF NOT EXISTS public.system_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  severity text NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'critical')),
  category text NOT NULL,
  title text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_system_alerts_unresolved
  ON public.system_alerts (resolved, created_at DESC);

ALTER TABLE public.experiments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experiment_metrics_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "experiments_admin_all" ON public.experiments;
CREATE POLICY "experiments_admin_all"
  ON public.experiments
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "experiment_metrics_admin_all" ON public.experiment_metrics_daily;
CREATE POLICY "experiment_metrics_admin_all"
  ON public.experiment_metrics_daily
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "system_alerts_admin_all" ON public.system_alerts;
CREATE POLICY "system_alerts_admin_all"
  ON public.system_alerts
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  );

-- ----------------------------------------------------------------------------
-- 4. ETHICAL MONETIZATION: "LAWAIH PLUS" & USER-CENTRIC SCHOLAR PAYOUTS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tier text NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'plus', 'patron')),
  provider text CHECK (provider IN ('web_stripe', 'web_paddle', 'google_play', 'apple_iap', 'manual')),
  provider_customer_id text,
  provider_subscription_id text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'past_due', 'canceled', 'expired')),
  monthly_amount_cents integer NOT NULL DEFAULT 0 CHECK (monthly_amount_cents >= 0),
  currency text NOT NULL DEFAULT 'USD',
  current_period_end timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.scholar_payout_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month date NOT NULL,
  scholar_id uuid NOT NULL,
  scholar_name text,
  verified_organic_sec bigint NOT NULL DEFAULT 0,
  unique_plus_listeners integer NOT NULL DEFAULT 0,
  subscription_share_cents integer NOT NULL DEFAULT 0,
  patronage_cents integer NOT NULL DEFAULT 0,
  total_payout_cents integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  payout_status text NOT NULL DEFAULT 'pending' CHECK (payout_status IN ('pending', 'approved', 'paid')),
  computed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period_month, scholar_id)
);

CREATE INDEX IF NOT EXISTS idx_scholar_payout_ledger_scholar
  ON public.scholar_payout_ledger (scholar_id, period_month DESC);

CREATE TABLE IF NOT EXISTS public.scholar_patronage_txns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  scholar_id uuid NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents >= 100),
  currency text NOT NULL DEFAULT 'USD',
  provider text NOT NULL DEFAULT 'web_stripe',
  provider_payment_id text UNIQUE,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'refunded')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scholar_patronage_scholar
  ON public.scholar_patronage_txns (scholar_id, created_at DESC);

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholar_payout_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholar_patronage_txns ENABLE ROW LEVEL SECURITY;

-- Users read only their own subscription; writes occur via verified server webhooks
DROP POLICY IF EXISTS "user_subscriptions_owner_read" ON public.user_subscriptions;
CREATE POLICY "user_subscriptions_owner_read"
  ON public.user_subscriptions
  FOR SELECT
  USING (auth.uid() = user_id);

-- Scholars read their own payout ledger; admins read all
DROP POLICY IF EXISTS "scholar_payout_ledger_scholar_or_admin_read" ON public.scholar_payout_ledger;
CREATE POLICY "scholar_payout_ledger_scholar_or_admin_read"
  ON public.scholar_payout_ledger
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid()
        AND (up.role = 'admin' OR up.verified_scholar_id = scholar_payout_ledger.scholar_id)
    )
  );

-- Donors read their own patronage transactions; scholars read transactions directed to them
DROP POLICY IF EXISTS "scholar_patronage_donor_or_scholar_read" ON public.scholar_patronage_txns;
CREATE POLICY "scholar_patronage_donor_or_scholar_read"
  ON public.scholar_patronage_txns
  FOR SELECT
  USING (
    auth.uid() = donor_user_id
    OR EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid()
        AND (up.role = 'admin' OR up.verified_scholar_id = scholar_patronage_txns.scholar_id)
    )
  );

-- ----------------------------------------------------------------------------
-- 5. USER-CENTRIC MONTHLY SCHOLAR PAYOUT LEDGER RPC
-- Splits 70% of each active Plus/Patron subscriber's monthly fee STRICTLY among
-- the verified scholars THAT SPECIFIC USER organically listened to (filtered by
-- anti-gaming >=30s valid listens), plus direct Scholar Patronage / Sadaqah.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.compute_monthly_scholar_payouts(
  p_period_month date DEFAULT date_trunc('month', now())::date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_month_start timestamptz := date_trunc('month', p_period_month)::timestamptz;
  v_month_end   timestamptz := (date_trunc('month', p_period_month) + interval '1 month')::timestamptz;
  v_period_date date        := date_trunc('month', p_period_month)::date;
  v_rows_upserted integer   := 0;
  v_is_admin boolean        := false;
BEGIN
  -- Restrict to service_role or authenticated admin
  IF auth.role() <> 'service_role' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid() AND up.role = 'admin'
    ) INTO v_is_admin;
    IF NOT v_is_admin THEN
      RAISE EXCEPTION 'Forbidden: admin or service_role required';
    END IF;
  END IF;

  WITH active_subs AS (
    SELECT
      us.user_id,
      ROUND(us.monthly_amount_cents * 0.70)::integer AS creator_pool_cents
    FROM public.user_subscriptions us
    WHERE us.tier IN ('plus', 'patron')
      AND us.status = 'active'
      AND us.monthly_amount_cents > 0
  ),
  organic_listens AS (
    -- Filter organic listens (>=30s, excluding rapid skips & muted farming if metadata exists)
    SELECT
      ue.user_id::uuid AS subscriber_id,
      t.reciter_id AS scholar_id,
      SUM(GREATEST(0, COALESCE(ue.watch_sec, 0)))::bigint AS listen_sec
    FROM public.user_events ue
    JOIN public.tracks t ON t.id = ue.track_id
    JOIN active_subs s ON s.user_id = ue.user_id::uuid
    WHERE ue.created_at >= v_month_start
      AND ue.created_at < v_month_end
      AND t.reciter_id IS NOT NULL
      AND COALESCE(ue.watch_sec, 0) >= 30
      AND ue.event_type IN ('play_complete', 'play_30s', 'rewind', 'save')
      AND ue.user_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    GROUP BY ue.user_id::uuid, t.reciter_id
  ),
  subscriber_totals AS (
    SELECT subscriber_id, SUM(listen_sec)::numeric AS total_sec
    FROM organic_listens
    GROUP BY subscriber_id
    HAVING SUM(listen_sec) > 0
  ),
  sub_shares AS (
    SELECT
      ol.scholar_id,
      SUM(ol.listen_sec)::bigint AS verified_organic_sec,
      COUNT(DISTINCT ol.subscriber_id)::integer AS unique_plus_listeners,
      SUM(ROUND(s.creator_pool_cents * (ol.listen_sec::numeric / st.total_sec)))::integer AS subscription_share_cents
    FROM organic_listens ol
    JOIN subscriber_totals st ON st.subscriber_id = ol.subscriber_id
    JOIN active_subs s ON s.user_id = ol.subscriber_id
    GROUP BY ol.scholar_id
  ),
  patronage_totals AS (
    SELECT
      scholar_id,
      SUM(amount_cents)::integer AS patronage_cents
    FROM public.scholar_patronage_txns
    WHERE status = 'completed'
      AND created_at >= v_month_start
      AND created_at < v_month_end
    GROUP BY scholar_id
  ),
  combined AS (
    SELECT
      COALESCE(ss.scholar_id, pt.scholar_id) AS scholar_id,
      COALESCE(ss.verified_organic_sec, 0)::bigint AS verified_organic_sec,
      COALESCE(ss.unique_plus_listeners, 0)::integer AS unique_plus_listeners,
      COALESCE(ss.subscription_share_cents, 0)::integer AS subscription_share_cents,
      COALESCE(pt.patronage_cents, 0)::integer AS patronage_cents
    FROM sub_shares ss
    FULL OUTER JOIN patronage_totals pt ON pt.scholar_id = ss.scholar_id
  )
  INSERT INTO public.scholar_payout_ledger (
    period_month,
    scholar_id,
    verified_organic_sec,
    unique_plus_listeners,
    subscription_share_cents,
    patronage_cents,
    total_payout_cents,
    computed_at
  )
  SELECT
    v_period_date,
    c.scholar_id,
    c.verified_organic_sec,
    c.unique_plus_listeners,
    c.subscription_share_cents,
    c.patronage_cents,
    (c.subscription_share_cents + c.patronage_cents),
    now()
  FROM combined c
  ON CONFLICT (period_month, scholar_id) DO UPDATE SET
    verified_organic_sec     = EXCLUDED.verified_organic_sec,
    unique_plus_listeners    = EXCLUDED.unique_plus_listeners,
    subscription_share_cents = EXCLUDED.subscription_share_cents,
    patronage_cents          = EXCLUDED.patronage_cents,
    total_payout_cents       = EXCLUDED.total_payout_cents,
    computed_at              = now();

  GET DIAGNOSTICS v_rows_upserted = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'period_month', v_period_date,
    'scholars_computed', v_rows_upserted
  );
END;
$$;
