# Lawaih — Local AI Agent Deployment & Migration Handoff

## 1. Ordered Idempotent Supabase Migrations
Apply all files below in exact order against the linked Supabase project (`supabase db push` or `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f <file>`):

1. `supabase/migrations/20261206_00_phase0_foundation.sql` — Phase 1 Foundation Lock: hybrid IA + R2 columns, user library/playlists/reports tables, strict RLS, `delete_user_account_cascade(uuid)` RPC.
2. `supabase/migrations/rec_engine_v1.sql` — Phase 2 V1 taste profiles, embeddings, events.
3. `supabase/migrations/lawaih_rec_engine_v2.sql` — Phase 2 V2 multi-algorithm retrieval & quality metrics.
4. `supabase/migrations/lawaih_phase2_lamhat_import.sql` — Phase 3 Lamhat clips & playlist importer tables.
5. `supabase/migrations/lawaih_phase3_social_studio.sql` — Phase 4 Halqah rooms, Blend mixes, Recap & Creator Studio tables.
6. `supabase/migrations/lawaih_phase4_connect_offline.sql` — Phase 5 Lawaih Connect playback cursor & offline sync tables.
7. `supabase/migrations/20261206_06_phase6_mlops_monetization.sql` — Phase 5 Android push tokens (`user_push_tokens`) + Phase 6 MLOps (`rec_model_configs`), A/B kill-switch (`experiments`, `experiment_metrics_daily`, `system_alerts`), ethical billing (`user_subscriptions`, `scholar_payout_ledger`, `scholar_patronage_txns`), strict RLS, and `compute_monthly_scholar_payouts` RPC.

## 2. Required Cloudflare Worker Bindings, Crons & Secrets
Bindings & Crons already declared in `wrangler.toml`:
- `ASSETS` (`./dist`), `LAWAIH_R2` (`lawaih-updates`), `AI` (Workers AI), `HALQAH_ROOMS` (`HalqahRoomDO`), `USER_CONNECT_DO` (`UserConnectDO`)
- Cron triggers: `0 * * * *` (hourly A/B regression auto-killswitch) and `0 3 * * *` (nightly clipped SNIPS + 95% CRM LCB ranking weight tuner)

Required Worker secrets (set via `npx wrangler secret put <NAME>`; never commit values):
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `IA_ACCESS_KEY`
- `IA_SECRET_KEY`
- `STREAM_SIGNING_SECRET` *(optional until clients pass `?st=` token; enables strict HMAC-SHA256 stream guard)*
- `BILLING_WEBHOOK_SECRET` *(required before enabling live billing webhooks)*
- `STRIPE_SECRET_KEY` *(required before enabling live Lawaih Plus / Patronage web checkout)*

Android Launch Note:
- Replace `REPLACE_WITH_PLAY_APP_SIGNING_SHA256_FINGERPRINT` inside `public/.well-known/assetlinks.json` with your Google Play App Signing SHA-256 certificate fingerprint before Play Store release.

## 3. Build, Deploy & GitHub Push Commands
```bash
npx expo export --platform web
npx wrangler deploy
git add -A && git commit -m "Complete Lawaih 6-Phase Playbook (Phase 0-6, MLOps, Cost Shield, Billing & Android prep)" && git push origin main
```

## 4. Post-Migration & Automated Verification Checks
1. **SQL RLS & RPC verification**:
   ```sql
   SELECT tablename, rowsecurity
   FROM pg_tables
   WHERE schemaname = 'public'
     AND tablename IN (
       'user_profiles', 'user_saved_tracks', 'user_followed_scholars',
       'user_playlists', 'playlist_tracks', 'user_playback_state', 'content_reports',
       'user_push_tokens', 'rec_model_configs', 'experiments',
       'experiment_metrics_daily', 'system_alerts',
       'user_subscriptions', 'scholar_payout_ledger', 'scholar_patronage_txns'
     )
   ORDER BY tablename;
   -- Expect rowsecurity = true on all 15 tables.

   SELECT proname FROM pg_proc
   WHERE proname IN ('delete_user_account_cascade', 'compute_monthly_scholar_payouts');
   -- Expect 2 rows.
   ```
2. **All 6 automated local unit test suites**:
   ```bash
   node scripts/test_phase0_foundation.mjs
   node scripts/test_rec_engine.mjs
   node scripts/test_phase2_lamhat_import.mjs
   node scripts/test_phase3_social_studio.mjs
   node scripts/test_phase4_connect_offline.mjs
   node scripts/test_phase6_mlops_billing.mjs
   ```
3. **4-point live `curl` verification against deployed Worker**:
   ```bash
   BASE_URL="https://lawaih.zainaxes.com" \
   CREATOR_JWT="<creator_jwt>" \
   USER_A_JWT="<user_a_jwt>" \
   USER_B_JWT="<user_b_jwt>" \
   DELETE_USER_JWT="<disposable_user_jwt>" \
   SAMPLE_TRACK_ID="<verified_track_uuid>" \
   bash scripts/verify_phase0_curl.sh
   ```
