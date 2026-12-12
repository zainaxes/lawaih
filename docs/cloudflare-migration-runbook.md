# Tafarrus — Brand-New Cloudflare Account Migration Runbook

**Target Canonical Domain:** `https://tafarrus.com`  
**Creator Portal:** `https://creator.tafarrus.com`  
**Media CDN:** `https://media.tafarrus.com` (and `https://storage.tafarrus.com` for Tadabbur books/packs)  
**Typo-Catcher Redirect:** `https://taffarus.com/*` & `https://www.taffarus.com/*` → `301 https://tafarrus.com/*`

> **Feature Scope Guardrails**
> - **DROPPED (Do NOT migrate):** Guide AI (Phase 6) — `GEMINI_API_KEY`, `functions/api/guide/{chat,ask,priority-request}.js`.
> - **KEPT (Must work 100% on day 1):** **Shazam for Quran** (`POST /api/identify/audio`), **Voice Search** (`POST /api/search/voice`), **Automated Moderation** (`auto-moderate-upload.yml` + Worker AI/Groq), **Masail & Hadith Hybrid Search** (D1 + Vectorize + KV + Workers AI), **Halqah / Connect Durable Objects**, and **R2 Media/Books/Updates**.

---

## (A) Exhaustive Inventory of All Cloudflare Resources & Dependencies

### 1. Cloudflare Configs & Workers
| File | Current Value | New Account Target | Action |
|---|---|---|---|
| `wrangler.toml` | `name = "lawaih"`, `main = "worker/index.js"`, `[assets] directory = "./dist"`, NO `account_id` | Keep no hardcoded `account_id` (supplied via `CLOUDFLARE_ACCOUNT_ID`). Optionally rename `name = "tafarrus"` or keep `"lawaih"`. | **KEEP & update IDs** |
| `public/_headers` | Immutable cache rules for `/_expo/static/*`, `/fonts/*`, `/assets/*`, `/pdfjs/*`, `/.well-known/*`, `no-cache` for `/`, `/index.html`, `/sw.js` | Identical — no account-specific values | **KEEP as-is** |
| `[triggers]` crons | `0 * * * *`, `0 */6 * * *`, `0 3 * * *` | Same 3 schedules (A/B killswitch, trend cron, SNIPS ML weight tuner) | **KEEP** |

### 2. D1 Database & Ordered Migrations
- **Old D1:** `lawaih-tadabbur-db` (`database_id = "b52360a4-69c0-46ec-9d91-483a31d3f7d6"`, binding `TADABBUR_DB`)
- **New D1:** `tafarrus-tadabbur-db` (binding `TADABBUR_DB`) — **KEEP**
- **Exact Ordered SQL Migrations (`migrations/`):**
  1. `migrations/0001_tadabbur_d1.sql` — Core Masail & Hadith tables + FTS5 virtual tables & triggers + `corpus_version`
  2. `migrations/0002_tadabbur_seeds.sql` — 30 parent Masail categories, 150 subcategories, verified Masail books & Hadith collections
  3. `migrations/d1_hadith_i18n_migration.sql` — Multilingual Hadith translations & `hadith_translations_fts`
  4. `migrations/tadabbur_names_v1.sql` — 47,805 Verified Muslim Baby Names tables & FTS5
- **Sync / Ingest Scripts & Workflows:**
  - `.github/workflows/deploy-tadabbur-worker.yml` (runs `wrangler d1 migrations apply`)
  - `.github/workflows/sync-all-tadabbur-data.yml` (Names 47k, 30 Hadith books, 114-Surah Quran packs, Ibadah & Halal packs)
  - `.github/workflows/ingest-hadith-d1.yml` & `sync-hadith-r2-corpus.yml` (`scripts/hadith/sync_r2_to_d1_vectorize.ts`)
  - `.github/workflows/ingest-masail-d1.yml` (`scripts/masail_pipeline/run_masail_ingest.py`)

### 3. R2 Buckets & Custom Media Domains
| Binding | Old Bucket | Old Public Domain | New Bucket | New Public Domain | Status |
|---|---|---|---|---|---|
| `LAWAIH_R2` | `lawaih-updates` | Internal / Worker proxy + `lawaihassets.zainaxes.com` | `tafarrus-updates` | Internal / Worker proxy | **KEEP** |
| `BOOKS_R2` | `tadabbur-storage` | `pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev` & `tadabbur-storage.lawaih.zainaxes.com` | `tafarrus-storage` | `https://storage.tafarrus.com` | **KEEP** |
| `LAWAIH_MEDIA` (Pages) | `lawaih-media` | `https://lawaihmedia.zainaxes.com` | `tafarrus-media` | `https://media.tafarrus.com` | **KEEP** |
| *(Legacy CLI only)* | `lawaih` | `https://lawaihassets.zainaxes.com` (`release-multiplatform.yml:345`) | *(Consolidate into `tafarrus-updates`)* | `https://tafarrus.com/releases/latest.json` | **CONSOLIDATE** |

### 4. KV Namespaces, Durable Objects, Vectorize & Workers AI
| Type | Binding | Old Resource Name / ID | New Resource Name | Used By | Keep / Drop |
|---|---|---|---|---|---|
| KV | `SEARCH_KV` | `e6c872ba2d3b427ea6caa25ef6857b71` | `SEARCH_KV` (new ID) | Masail/Hadith search cache + **Shazam for Quran** per-IP rate limiting (`worker/src/identify/route.ts`) | **KEEP** |
| KV | `LAWAIH_KV` | *(Unbound / optional)* | Optional `LAWAIH_KV` | Optional recommender cache (`worker/src/recommender/routes.ts`) | **OPTIONAL** |
| DO (SQLite) | `HALQAH_ROOMS` | `HalqahRoomDO` (`v1`) | `HalqahRoomDO` (`v1`) | Live Halqah rooms WebSockets (`worker/socialRoutes.js`) | **KEEP** |
| DO (SQLite) | `USER_CONNECT_DO` | `UserConnectDO` (`v2`) | `UserConnectDO` (`v2`) | Cross-device remote control (`worker/userConnectDO.js`) | **KEEP** |
| Vectorize | `MASAIL_VEC` | `tadabbur-masail-vec` (1024-dim cosine; metadata: `category_slug`, `subcategory_slug`) | `tadabbur-masail-vec` | Core Masail hybrid search (`src/worker/tadabbur/masailRoutes.ts`) — **NOT Guide AI** | **KEEP** |
| Vectorize | `HADITH_VEC` | `tadabbur-hadith-vec` (1024-dim cosine; metadata: `book_slug`, `portion_tag`, `topic_slug`) | `tadabbur-hadith-vec` | Core Hadith hybrid search (`src/worker/tadabbur/hadithRoutes.ts`, `hadithPackRoutes.ts`) — **NOT Guide AI** | **KEEP** |
| Workers AI | `AI` | `[ai]` | `[ai]` | **Shazam for Quran**, **Voice Search**, Lyrics, Moderation, BGE-M3 embeddings | **KEEP** |

### 5. Secrets & Environment Variables (KEEP vs DROP)
- **Cloudflare Worker / Pages Secrets — KEEP:**
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY` *(Shazam for Quran, Lyrics, Moderation)*, `STREAM_SIGNING_SECRET`, `TADABBUR_ADMIN_TOKEN`, `REC_ADMIN_SECRET`, `ADMIN_API_KEY`, `TURNSTILE_SECRET_KEY` *(regenerate in new account)*, `IA_ACCESS_KEY`, `IA_SECRET_KEY`, `BILLING_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `GITHUB_TOKEN`, `GITHUB_DISPATCH_TOKEN`, `GITHUB_REPO`, plus optional `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`.
- **Cloudflare Worker / Pages Secrets — DROP:**
  `GEMINI_API_KEY` *(only used by `functions/api/guide/chat.js` — Guide AI Phase 6 stripped)*.
- **Cloudflare Non-Secret Vars (`wrangler.toml` `[vars]` / Pages env vars):**
  `SITE_ORIGIN=https://tafarrus.com`, `CREATOR_ORIGIN=https://creator.tafarrus.com`, `MEDIA_ORIGIN=https://media.tafarrus.com`, `ASSETS_ORIGIN=https://media.tafarrus.com`, `WORKER_ORIGIN=https://tafarrus.<new-subdomain>.workers.dev`, `R2_PUBLIC_BASE_URL=https://storage.tafarrus.com`, `TADABBUR_ALLOWED_ORIGINS`, `ENABLE_TYPO_DOMAIN_REDIRECT=1` *(enable after cutover)*.
- **Build-Time Client Env Vars (`EXPO_PUBLIC_*` / `VITE_*`):**
  `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_TURNSTILE_SITE_KEY` *(new account)*, `EXPO_PUBLIC_TADABBUR_ENABLED`, `EXPO_PUBLIC_TADABBUR_PACK_BASE_URL`, `EXPO_PUBLIC_TILAWA_ASSET_BASE_URL`, `VITE_R2_PUBLIC_BASE_URL=https://storage.tafarrus.com`, `VITE_QURAN_R2_BASE_URL=https://storage.tafarrus.com`, `VITE_TADABBUR_R2_BASE_URL=https://storage.tafarrus.com`, `VITE_TILAWA_ASSET_BASE_URL`.
- **GitHub Actions Secrets & Variables (across all 12 workflows):**
  - **Update for new CF account:** `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_DATABASE_ID`, `R2_ENDPOINT` (`https://<NEW_ACCOUNT_ID>.r2.cloudflarestorage.com`), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (`tafarrus-storage`), `R2_PUBLIC_BASE_URL` (`https://storage.tafarrus.com`), `TADABBUR_ADMIN_API_URL` (`https://tafarrus.com`).
  - **GitHub Repository Variables (`vars.*`):** `CLOUDFLARE_D1_DATABASE_NAME` (`tafarrus-tadabbur-db`), `TADABBUR_API_BASE_URL` (`https://tafarrus.com`).
  - **Keep unchanged:** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `EXPO_PUBLIC_SUPABASE_URL`, `GROQ_API_KEY`, `TADABBUR_ADMIN_TOKEN`, `ANDROID_KEYSTORE_*`, `TAURI_SIGNING_PRIVATE_KEY*`.
  - *(Note: `ingest-masail-d1.yml` and `sync-masail-r2.yml` now automatically fall back to `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_D1_DATABASE_ID` / `R2_BUCKET`, so you no longer need duplicate `CF_*` or `R2_ACCOUNT_ID` secrets.)*

---

## (B) Provision Resources in the New Cloudflare Account

1. Create a scoped Cloudflare API Token in the **new** account with permissions:
   - `Workers Scripts: Edit`, `Workers KV Storage: Edit`, `D1: Edit`, `Workers R2 Storage: Edit`, `Vectorize: Edit`, `Cloudflare Pages: Edit`, `Account Settings: Read`.
2. Preview everything first (zero mutations):
   ```bash
   bash scripts/cf-new-account-bootstrap.sh --dry-run
   ```
3. Run provisioning against the **new** account:
   ```bash
   export CLOUDFLARE_ACCOUNT_ID="<NEW_32_CHAR_ACCOUNT_ID>"
   export CLOUDFLARE_API_TOKEN="<NEW_SCOPED_API_TOKEN>"
   bash scripts/cf-new-account-bootstrap.sh --apply
   ```
4. Record the two generated UUIDs printed by Wrangler:
   - New D1 `database_id` for `tafarrus-tadabbur-db`
   - New KV `id` for `SEARCH_KV`

---

## (C) Paste New IDs into `wrangler.toml` & Centralized Domain Env Vars

Update `wrangler.toml` with the IDs from Step (B) and new bucket/domain names:
```toml
name = "tafarrus"

[[r2_buckets]]
binding = "LAWAIH_R2"
bucket_name = "tafarrus-updates"

[[r2_buckets]]
binding = "BOOKS_R2"
bucket_name = "tafarrus-storage"

[[d1_databases]]
binding = "TADABBUR_DB"
database_name = "tafarrus-tadabbur-db"
database_id = "<NEW_D1_DATABASE_ID>"
migrations_dir = "migrations"

[[kv_namespaces]]
binding = "SEARCH_KV"
id = "<NEW_SEARCH_KV_ID>"

[vars]
SITE_ORIGIN = "https://tafarrus.com"
CREATOR_ORIGIN = "https://creator.tafarrus.com"
MEDIA_ORIGIN = "https://media.tafarrus.com"
ASSETS_ORIGIN = "https://media.tafarrus.com"
WORKER_ORIGIN = "https://tafarrus.<NEW_WORKERS_SUBDOMAIN>.workers.dev"
R2_PUBLIC_BASE_URL = "https://storage.tafarrus.com"
ENABLE_TYPO_DOMAIN_REDIRECT = "1"
TADABBUR_ALLOWED_ORIGINS = "https://tafarrus.com,https://www.tafarrus.com,https://creator.tafarrus.com,https://taffarus.com,https://www.taffarus.com,https://creator.taffarus.com,http://localhost:3000,http://localhost:8081,capacitor://localhost,ionic://localhost,tauri://localhost"
```

If deploying Cloudflare Pages Functions separately (`functions/`), also bind R2 `LAWAIH_MEDIA` → `tafarrus-media`, `LAWAIH_R2` → `tafarrus-updates`, and set `SITE_ORIGIN`, `CREATOR_ORIGIN`, `MEDIA_ORIGIN`, `ASSETS_ORIGIN`, `WORKER_ORIGIN`, and `R2_PUBLIC_BASE_URL` in **Pages → Settings → Environment variables**.

---

## (D) Migrate D1 Data, Copy R2 Buckets (S3-to-S3) & Re-Index Vectorize

### 1. D1 Schema & Data Migration
```bash
# Export from OLD account
CLOUDFLARE_ACCOUNT_ID="<OLD_ACCOUNT_ID>" CLOUDFLARE_API_TOKEN="<OLD_API_TOKEN>" \
  npx --yes wrangler@latest d1 export lawaih-tadabbur-db --remote --output="./tafarrus-d1-backup.sql"

# Apply base migrations & import into NEW account
export CLOUDFLARE_ACCOUNT_ID="<NEW_ACCOUNT_ID>"
export CLOUDFLARE_API_TOKEN="<NEW_API_TOKEN>"
npx --yes wrangler@latest d1 execute tafarrus-tadabbur-db --remote --file="./tafarrus-d1-backup.sql"
```
> **Free-Tier D1 Row Write Limit Tip:** If `tafarrus-d1-backup.sql` exceeds Cloudflare D1's 100,000 row writes/day free-tier limit, apply the 4 schema files (`bash scripts/cf-new-account-bootstrap.sh --apply --apply-migrations`), then trigger `.github/workflows/sync-all-tadabbur-data.yml` with `max_d1_rows=15000` across daily runs (or enable Workers Paid $5/mo for unlimited D1 writes).

### 2. R2 Server-Side S3-to-S3 Copy (`rclone` — Zero Local Storage)
Create R2 S3 API keys in both the old and new accounts, add `[cf_old_r2]` and `[cf_new_r2]` remotes in `~/.config/rclone/rclone.conf`, and run:
```bash
rclone copy cf_old_r2:lawaih-updates   cf_new_r2:tafarrus-updates --fast-list --transfers=16 --checkers=32 --progress
rclone copy cf_old_r2:tadabbur-storage cf_new_r2:tafarrus-storage --fast-list --transfers=16 --checkers=32 --progress
rclone copy cf_old_r2:lawaih-media     cf_new_r2:tafarrus-media   --fast-list --transfers=16 --checkers=32 --progress
```
Verify parity with `rclone size` on each bucket pair.

### 3. Re-Index Vectorize (`tadabbur-masail-vec` & `tadabbur-hadith-vec`)
Vectorize indexes cannot be exported directly across accounts. After GitHub secrets are updated in Step (E), run:
1. GitHub Actions → **Ingest Masail R2 to D1 and Vectorize** (`book=all`, `skip_embed=false`)
2. GitHub Actions → **Sync Hadith R2 Corpus** (`embed_vectorize=true`, `sync_d1=false` if D1 already imported)

---

## (E) Configure Secrets in New Cloudflare Account & GitHub Actions

1. Run the `wrangler secret put` checklist printed in Section 8 of `scripts/cf-new-account-bootstrap.sh` against the **new** account.
   - Verify `GROQ_API_KEY` IS set (Shazam for Quran, Lyrics, Moderation).
   - Verify `GEMINI_API_KEY` is **NOT** set (Guide AI dropped).
2. Update GitHub repository **Settings → Secrets and variables → Actions**:
   - **Secrets:** `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_DATABASE_ID`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (`tafarrus-storage`), `R2_PUBLIC_BASE_URL` (`https://storage.tafarrus.com`), `TADABBUR_ADMIN_API_URL` (`https://tafarrus.com`).
   - **Variables:** `CLOUDFLARE_D1_DATABASE_NAME` = `tafarrus-tadabbur-db`, `TADABBUR_API_BASE_URL` = `https://tafarrus.com`.
3. Trigger **Deploy Web App to Cloudflare** (`deploy-web-app.yml`) via `workflow_dispatch` and confirm green build & deploy (`bun install --frozen-lockfile` → `npm run build` → `wrangler deploy`).

---

## (F) Attach Custom Domains, R2 CDN & Typo-Catcher 301 Redirect

1. **Cloudflare Zones in New Account:** Add both `tafarrus.com` (canonical) and `taffarus.com` (typo-catcher) to the new Cloudflare account and update registrar nameservers.
2. **Worker / Pages Custom Domains (under `tafarrus.com`):**
   - `tafarrus.com`
   - `www.tafarrus.com` (Redirect Rule: `301 https://tafarrus.com${http.request.uri.path}`)
   - `creator.tafarrus.com`
3. **R2 Custom Domains (Public Access — replaces rate-limited `pub-*.r2.dev`):**
   - Attach `media.tafarrus.com` → `tafarrus-media` bucket
   - Attach `storage.tafarrus.com` → `tafarrus-storage` bucket
4. **Typo-Catcher 301 (`taffarus.com` → `tafarrus.com`):**
   - In Cloudflare Dashboard for zone **`taffarus.com`**:
     - Create proxied DNS AAAA record `@` → `100::` (and `www` → `100::`, `creator` → `100::`).
     - Add **Rules → Redirect Rules**:
       - Rule 1: `http.host eq "creator.taffarus.com"` → `301` Dynamic: `concat("https://creator.tafarrus.com", http.request.uri.path)` (Preserve query string: ON).
       - Rule 2: `http.host in {"taffarus.com" "www.taffarus.com"}` → `301` Dynamic: `concat("https://tafarrus.com", http.request.uri.path)` (Preserve query string: ON).
5. **Cloudflare Turnstile (New Account):**
   - Create a new Turnstile widget allowing hostnames `tafarrus.com`, `www.tafarrus.com`, `creator.tafarrus.com`.
   - Set `EXPO_PUBLIC_TURNSTILE_SITE_KEY` (build env) and `TURNSTILE_SECRET_KEY` (Worker/Pages secret).

---

## (G) Update External Webhooks, OAuth, Mobile & Desktop Endpoints

| External Service | Exact Update Required at Cutover |
|---|---|
| **Supabase Auth** (`nnfziizfwyicqfddckyk`) | Dashboard → Auth → URL Configuration: set Site URL to `https://tafarrus.com`; add Redirect URLs `https://tafarrus.com/**`, `https://creator.tafarrus.com/**`, `https://taffarus.com/**`, `com.zainaxes.lawaih://auth/callback`, `tafarrus://**`, `taffarus://**`. |
| **Google Cloud OAuth** | Keep Supabase callback `https://nnfziizfwyicqfddckyk.supabase.co/auth/v1/callback`; add `https://tafarrus.com` & `https://creator.tafarrus.com` to Authorized JavaScript Origins and update OAuth consent screen homepage/privacy/terms links. |
| **Stripe / Billing Webhook** | Update webhook destination URL to `https://tafarrus.com/api/v1/billing/webhook`; verify `BILLING_WEBHOOK_SECRET` & `STRIPE_SECRET_KEY` match new Worker secrets. |
| **Telegram Admin Webhook** *(if used)* | Call Telegram `setWebhook` with `url=https://tafarrus.com/api/webhooks/telegram` and `secret_token=<TELEGRAM_WEBHOOK_SECRET>`. |
| **Tauri Desktop Updater** | Update `src-tauri/tauri.conf.json` updater endpoint to `https://tafarrus.com/releases/latest.json` before next desktop release (`taffarus.com` 301 keeps older installed binaries updating safely!). |
| **Android App Links & Capacitor** | Add `tafarrus.com` & `creator.tafarrus.com` to `android/app/src/main/AndroidManifest.xml` & `capacitor.config.ts`; verify `https://tafarrus.com/.well-known/assetlinks.json` serves `200 application/json`. |
| **Google Search Console** | Verify `tafarrus.com` domain property, submit `https://tafarrus.com/sitemap.xml`, and submit Change of Address once 301s from old domains are live. |

---

## (H) Smoke-Test Verification & Instant Rollback Plan

### Post-Cutover Smoke Tests
```bash
# 1. Canonical homepage & SSR HTML
curl -sI https://tafarrus.com/ | grep -iE 'HTTP/|cache-control|content-type'

# 2. Typo-catcher 301 redirect (must preserve path & query)
curl -sI "https://taffarus.com/scholar/mishary-rashid-alafasy?ref=test" | grep -iE 'HTTP/|location:'
# Expected: HTTP/2 301  +  Location: https://tafarrus.com/scholar/mishary-rashid-alafasy?ref=test

# 3. Worker Health & CORS
curl -s https://tafarrus.com/api/health

# 4. Masail Hybrid Search (D1 + Vectorize + KV + Workers AI)
curl -s -X POST https://tafarrus.com/api/tadabbur/masail/search \
  -H "Content-Type: application/json" -H "Origin: https://tafarrus.com" \
  -d '{"query":"wudu","limit":3}' | head -c 400

# 5. Hadith Canonical Lookup (D1 + R2)
curl -s https://tafarrus.com/api/tadabbur/hadith/canonical/nawawi40:1 | head -c 300

# 6. Audio Streaming Range / 206 Partial Content
curl -sI -H "Range: bytes=0-1023" https://media.tafarrus.com/clips-bg/manifest.json | grep -iE 'HTTP/|content-type|accept-ranges'

# 7. Shazam for Quran & Voice Search (route reachability — expects 400 missing audio, NOT 404/500)
curl -s -o /dev/null -w "identify:%{http_code}\n" -X POST https://tafarrus.com/api/identify/audio
curl -s -o /dev/null -w "voice:%{http_code}\n"    -X POST https://tafarrus.com/api/search/voice

# 8. Releases Manifest & Well-Known Deep Links
curl -s https://tafarrus.com/releases/latest.json | head -c 250
curl -sI https://tafarrus.com/.well-known/assetlinks.json | grep -iE 'HTTP/|content-type'

# 9. Confirm Guide AI is NOT configured on new account
curl -s -X POST https://tafarrus.com/api/guide/chat -H "Content-Type: application/json" -d '{"message":"hi"}' | head -c 200
```

### Instant Rollback Plan (Zero Downtime)
1. **Keep the old Cloudflare account completely untouched for 14 days** after cutover (do NOT delete D1, R2 buckets, or Worker in the old account until all smoke tests & Search Console checks are green).
2. If any critical regression appears post-cutover:
   - Point DNS / nameservers back to the old Cloudflare zone (or disable the `taffarus.com` → `tafarrus.com` 301 rule).
   - Revert `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in GitHub Secrets to the old account credentials if hotfixing the old deployment.
   - Because Supabase Auth/DB and Internet Archive media are external to Cloudflare, zero user accounts or playlists are lost during rollback.
