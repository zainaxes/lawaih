# Lawaih — Local AI Agent Deployment & Migration Handoff

## 1. Ordered Idempotent Supabase Migrations
Apply all files below in exact order against the linked Supabase project (`supabase db push` or `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f <file>`):

1. `supabase/migrations/20261206_00_phase0_foundation.sql` — Phase 0 storage-agnostic columns (`tracks`/`books`), user library/playlists/reports tables, strict per-user & creator RLS, and `delete_user_account_cascade(uuid)` RPC.
2. `supabase/migrations/rec_engine_v1.sql` — Phase 1 V1 taste profiles, embeddings, events.
3. `supabase/migrations/lawaih_rec_engine_v2.sql` — Phase 1 V2 multi-algorithm retrieval & quality metrics.
4. `supabase/migrations/lawaih_phase2_lamhat_import.sql` — Phase 2 Lamhat clips & playlist importer tables.
5. `supabase/migrations/lawaih_phase3_social_studio.sql` — Phase 3 Halqah rooms, Blend mixes, Recap & Creator Studio tables.
6. `supabase/migrations/lawaih_phase4_connect_offline.sql` — Phase 4 Lawaih Connect playback cursor & offline sync tables.

## 2. Required Cloudflare Worker Bindings & Secrets
Bindings already declared in `wrangler.toml`:
- `ASSETS` (`./dist`)
- `LAWAIH_R2` (`lawaih-updates`)
- `AI` (Workers AI)
- `HALQAH_ROOMS` (`HalqahRoomDO`)
- `USER_CONNECT_DO` (`UserConnectDO`)

Required Worker secrets (set via `npx wrangler secret put <NAME>`; never commit values):
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `IA_ACCESS_KEY`
- `IA_SECRET_KEY`

## 3. Build & Deploy Commands
```bash
npx expo export --platform web
npx wrangler deploy
```

## 4. Post-Migration & Endpoint Verification Checks
1. **SQL schema & RLS verification**:
   ```sql
   SELECT tablename, rowsecurity
   FROM pg_tables
   WHERE schemaname = 'public'
     AND tablename IN (
       'user_profiles', 'user_saved_tracks', 'user_followed_scholars',
       'user_playlists', 'playlist_tracks', 'user_playback_state', 'content_reports'
     )
   ORDER BY tablename;
   -- Expect rowsecurity = true on all 7 tables.

   SELECT proname FROM pg_proc WHERE proname = 'delete_user_account_cascade';
   -- Expect 1 row.
   ```
2. **Automated local unit test suites**:
   ```bash
   node scripts/test_phase0_foundation.mjs
   node scripts/test_rec_engine.mjs
   node scripts/test_phase2_lamhat_import.mjs
   node scripts/test_phase3_social_studio.mjs
   node scripts/test_phase4_connect_offline.mjs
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
