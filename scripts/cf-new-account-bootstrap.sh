#!/usr/bin/env bash
# =============================================================================
# Tafarrus — Brand-New Cloudflare Account Bootstrap & Data Migration Kit
# =============================================================================
# Provisions ONLY the KEPT Cloudflare resources for `tafarrus.com` in a fresh
# Cloudflare account, applies D1 migrations, and prints exact zero-download
# D1 / R2 S3-to-S3 / Vectorize migration & `wrangler secret put` commands.
#
# CRITICAL FEATURE SCOPE:
#   - DROPPED: Guide AI (Phase 6) — NO `GEMINI_API_KEY`, NO Guide AI routes/secrets.
#   - KEPT:    Shazam for Quran (`POST /api/identify/audio`), Voice Search
#              (`POST /api/search/voice`), Automated Moderation, Masail & Hadith
#              hybrid search (`D1` + `SEARCH_KV` + `Vectorize` + `Workers AI`),
#              Halqah & Connect Durable Objects, and R2 media/storage buckets.
#
# SAFE BY DEFAULT:
#   Runs in `--dry-run` mode unless `--apply` is explicitly passed.
#   NEVER hardcodes or prints real secrets, API tokens, or account IDs.
#
# Usage:
#   bash scripts/cf-new-account-bootstrap.sh --dry-run
#   CLOUDFLARE_ACCOUNT_ID="<NEW_ACCT_ID>" \
#   CLOUDFLARE_API_TOKEN="<NEW_API_TOKEN>" \
#     bash scripts/cf-new-account-bootstrap.sh --apply
# =============================================================================

set -euo pipefail

MODE="dry-run"
WITH_RECOMMENDER_KV="0"
APPLY_MIGRATIONS="0"

# Configurable resource names for the new dedicated Cloudflare account
NEW_WORKER_NAME="${NEW_WORKER_NAME:-tafarrus}"
NEW_D1_DB_NAME="${NEW_D1_DB_NAME:-tafarrus-tadabbur-db}"
OLD_D1_DB_NAME="${OLD_D1_DB_NAME:-lawaih-tadabbur-db}"

NEW_R2_UPDATES_BUCKET="${NEW_R2_UPDATES_BUCKET:-tafarrus-updates}"
NEW_R2_STORAGE_BUCKET="${NEW_R2_STORAGE_BUCKET:-tafarrus-storage}"
NEW_R2_MEDIA_BUCKET="${NEW_R2_MEDIA_BUCKET:-tafarrus-media}"

OLD_R2_UPDATES_BUCKET="${OLD_R2_UPDATES_BUCKET:-lawaih-updates}"
OLD_R2_STORAGE_BUCKET="${OLD_R2_STORAGE_BUCKET:-tadabbur-storage}"
OLD_R2_MEDIA_BUCKET="${OLD_R2_MEDIA_BUCKET:-lawaih-media}"

NEW_KV_SEARCH_TITLE="${NEW_KV_SEARCH_TITLE:-SEARCH_KV}"
NEW_KV_RECOMMENDER_TITLE="${NEW_KV_RECOMMENDER_TITLE:-LAWAIH_KV}"

MASAIL_VEC_INDEX="${MASAIL_VEC_INDEX:-tadabbur-masail-vec}"
HADITH_VEC_INDEX="${HADITH_VEC_INDEX:-tadabbur-hadith-vec}"

usage() {
  cat <<'EOF'
Usage: scripts/cf-new-account-bootstrap.sh [OPTIONS]

Options:
  --dry-run              Print every provisioning & migration command without executing (default).
  --apply                Execute provisioning commands against CLOUDFLARE_ACCOUNT_ID.
  --apply-migrations     Also apply ordered SQL migrations in migrations/ to the new D1 DB.
  --with-recommender-kv  Also provision optional LAWAIH_KV namespace for recommender caching.
  -h, --help             Show this help message.

Required Environment Variables (for --apply):
  CLOUDFLARE_ACCOUNT_ID  Target NEW Cloudflare Account ID (32-char hex).
  CLOUDFLARE_API_TOKEN   Scoped API token for the NEW Cloudflare account.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      MODE="dry-run"
      shift
      ;;
    --apply)
      MODE="apply"
      shift
      ;;
    --apply-migrations)
      APPLY_MIGRATIONS="1"
      shift
      ;;
    --with-recommender-kv)
      WITH_RECOMMENDER_KV="1"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

run_cmd() {
  if [[ "$MODE" == "dry-run" ]]; then
    printf '[DRY-RUN] %s\n' "$*"
  else
    printf '[EXEC]    %s\n' "$*"
    eval "$@"
  fi
}

section() {
  printf '\n================================================================================\n'
  printf ' %s\n' "$1"
  printf '================================================================================\n'
}

section "0. Pre-Flight & Account Guard (MODE=${MODE})"

if [[ "$MODE" == "apply" ]]; then
  if [[ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]]; then
    echo "ERROR: CLOUDFLARE_ACCOUNT_ID is required in --apply mode." >&2
    exit 1
  fi
  if ! command -v npx >/dev/null 2>&1; then
    echo "ERROR: npx (Node.js) is required to run wrangler." >&2
    exit 1
  fi
  echo "Verifying Wrangler authentication and target account..."
  WHOAMI_OUTPUT="$(npx --yes wrangler@latest whoami 2>&1 || true)"
  echo "$WHOAMI_OUTPUT"
  if ! printf '%s' "$WHOAMI_OUTPUT" | grep -qi "${CLOUDFLARE_ACCOUNT_ID}"; then
    echo "ERROR: Target CLOUDFLARE_ACCOUNT_ID (${CLOUDFLARE_ACCOUNT_ID}) was not found in 'wrangler whoami'." >&2
    echo "Aborting to prevent accidental provisioning in the wrong Cloudflare account." >&2
    exit 1
  fi
else
  echo "Dry-run mode active: NO live Cloudflare API calls will be executed."
  echo "Target Account ID (env CLOUDFLARE_ACCOUNT_ID): ${CLOUDFLARE_ACCOUNT_ID:-<SET_NEW_ACCOUNT_ID>}"
  run_cmd "npx --yes wrangler@latest whoami"
fi

section "1. Create D1 Database (KEPT — Tadabbur Masail, Hadith & 47k Baby Names)"
echo "Old D1: ${OLD_D1_DB_NAME} (b52360a4-69c0-46ec-9d91-483a31d3f7d6)"
echo "New D1: ${NEW_D1_DB_NAME} (binding: TADABBUR_DB)"
run_cmd "npx --yes wrangler@latest d1 create \"${NEW_D1_DB_NAME}\""
echo "-> Copy the returned 'database_id' into wrangler.toml [[d1_databases]] AND GitHub Secret CLOUDFLARE_D1_DATABASE_ID."

section "2. Create R2 Buckets (KEPT — 3 Buckets; Zero Guide-AI-Only Buckets)"
echo "  1) ${NEW_R2_UPDATES_BUCKET}  (binding: LAWAIH_R2 — updates, creator uploads, lyrics, stream cache)"
echo "  2) ${NEW_R2_STORAGE_BUCKET}  (binding: BOOKS_R2  — Masail PDFs, Quran packs, 30 Hadith books, Names, Ibadah, Halal)"
echo "  3) ${NEW_R2_MEDIA_BUCKET}    (binding: LAWAIH_MEDIA — clip backgrounds & hot audio via media.tafarrus.com)"
run_cmd "npx --yes wrangler@latest r2 bucket create \"${NEW_R2_UPDATES_BUCKET}\""
run_cmd "npx --yes wrangler@latest r2 bucket create \"${NEW_R2_STORAGE_BUCKET}\""
run_cmd "npx --yes wrangler@latest r2 bucket create \"${NEW_R2_MEDIA_BUCKET}\""

section "3. Create KV Namespaces (KEPT — Search Cache + Shazam for Quran Rate Limiter)"
echo "  Required: ${NEW_KV_SEARCH_TITLE} (binding: SEARCH_KV — replaces e6c872ba2d3b427ea6caa25ef6857b71)"
run_cmd "npx --yes wrangler@latest kv namespace create \"${NEW_KV_SEARCH_TITLE}\""
if [[ "$WITH_RECOMMENDER_KV" == "1" ]]; then
  echo "  Optional: ${NEW_KV_RECOMMENDER_TITLE} (binding: LAWAIH_KV — recommender cache)"
  run_cmd "npx --yes wrangler@latest kv namespace create \"${NEW_KV_RECOMMENDER_TITLE}\""
fi
echo "-> Copy the returned KV 'id' into wrangler.toml [[kv_namespaces]]."

section "4. Create Vectorize Indexes & Metadata Indexes (KEPT — Masail & Hadith Hybrid Search)"
echo "NOTE: Both indexes power core Masail & Hadith search (@cf/baai/bge-m3, 1024-dim cosine)."
echo "      They are NOT Guide-AI-only and MUST be kept."
run_cmd "npx --yes wrangler@latest vectorize create \"${MASAIL_VEC_INDEX}\" --dimensions=1024 --metric=cosine"
run_cmd "npx --yes wrangler@latest vectorize create \"${HADITH_VEC_INDEX}\" --dimensions=1024 --metric=cosine"

echo "Creating required Vectorize metadata filter indexes..."
run_cmd "npx --yes wrangler@latest vectorize create-metadata-index \"${MASAIL_VEC_INDEX}\" --property-name=category_slug --type=string"
run_cmd "npx --yes wrangler@latest vectorize create-metadata-index \"${MASAIL_VEC_INDEX}\" --property-name=subcategory_slug --type=string"
run_cmd "npx --yes wrangler@latest vectorize create-metadata-index \"${HADITH_VEC_INDEX}\" --property-name=book_slug --type=string"
run_cmd "npx --yes wrangler@latest vectorize create-metadata-index \"${HADITH_VEC_INDEX}\" --property-name=portion_tag --type=string"
run_cmd "npx --yes wrangler@latest vectorize create-metadata-index \"${HADITH_VEC_INDEX}\" --property-name=topic_slug --type=string"

section "5. Ordered D1 Schema Migrations (4 Files in migrations/)"
MIGRATION_FILES=(
  "migrations/0001_tadabbur_d1.sql"
  "migrations/0002_tadabbur_seeds.sql"
  "migrations/d1_hadith_i18n_migration.sql"
  "migrations/tadabbur_names_v1.sql"
)
if [[ "$APPLY_MIGRATIONS" == "1" ]]; then
  for sql_file in "${MIGRATION_FILES[@]}"; do
    if [[ ! -f "$sql_file" ]]; then
      echo "ERROR: Missing expected migration file: ${sql_file}" >&2
      exit 1
    fi
    run_cmd "npx --yes wrangler@latest d1 execute \"${NEW_D1_DB_NAME}\" --remote --file=\"${sql_file}\""
  done
else
  echo "Schema migration commands (re-run with --apply --apply-migrations after pasting new database_id into wrangler.toml):"
  for sql_file in "${MIGRATION_FILES[@]}"; do
    printf '  npx --yes wrangler@latest d1 execute "%s" --remote --file="%s"\n' "${NEW_D1_DB_NAME}" "${sql_file}"
  done
fi

section "6. D1 Data Export (Old Account) -> Import (New Account)"
cat <<EOF
# Step 6a — Export full D1 snapshot from the OLD Cloudflare account:
CLOUDFLARE_ACCOUNT_ID="<OLD_ACCOUNT_ID>" CLOUDFLARE_API_TOKEN="<OLD_API_TOKEN>" \\
  npx --yes wrangler@latest d1 export "${OLD_D1_DB_NAME}" --remote --output="./tafarrus-d1-backup.sql"

# Step 6b — Import snapshot into the NEW Cloudflare account:
# (Ensure wrangler.toml has the NEW database_id first; if >100k rows on Free Tier,
#  split or re-seed via GitHub Actions 'sync-all-tadabbur-data.yml' with max_d1_rows=15000.)
CLOUDFLARE_ACCOUNT_ID="<NEW_ACCOUNT_ID>" CLOUDFLARE_API_TOKEN="<NEW_API_TOKEN>" \\
  npx --yes wrangler@latest d1 execute "${NEW_D1_DB_NAME}" --remote --file="./tafarrus-d1-backup.sql"
EOF

section "7. R2 Server-Side S3-to-S3 Migration Commands (rclone — Zero Local Download)"
cat <<EOF
# Step 7a — Configure two S3 remotes in ~/.config/rclone/rclone.conf (using R2 S3 API tokens):
#   [cf_old_r2]
#   type = s3
#   provider = Cloudflare
#   access_key_id = <OLD_R2_ACCESS_KEY_ID>
#   secret_access_key = <OLD_R2_SECRET_ACCESS_KEY>
#   endpoint = https://<OLD_ACCOUNT_ID>.r2.cloudflarestorage.com
#   acl = private
#
#   [cf_new_r2]
#   type = s3
#   provider = Cloudflare
#   access_key_id = <NEW_R2_ACCESS_KEY_ID>
#   secret_access_key = <NEW_R2_SECRET_ACCESS_KEY>
#   endpoint = https://<NEW_ACCOUNT_ID>.r2.cloudflarestorage.com
#   acl = private

# Step 7b — Copy all 3 KEPT R2 buckets cleanly (verify first with --dry-run):
rclone copy cf_old_r2:${OLD_R2_UPDATES_BUCKET} cf_new_r2:${NEW_R2_UPDATES_BUCKET} --fast-list --transfers=16 --checkers=32 --progress
rclone copy cf_old_r2:${OLD_R2_STORAGE_BUCKET} cf_new_r2:${NEW_R2_STORAGE_BUCKET} --fast-list --transfers=16 --checkers=32 --progress
rclone copy cf_old_r2:${OLD_R2_MEDIA_BUCKET}   cf_new_r2:${NEW_R2_MEDIA_BUCKET}   --fast-list --transfers=16 --checkers=32 --progress

# Step 7c — Verify object counts & byte totals match:
rclone size cf_old_r2:${OLD_R2_STORAGE_BUCKET} && rclone size cf_new_r2:${NEW_R2_STORAGE_BUCKET}
rclone size cf_old_r2:${OLD_R2_UPDATES_BUCKET} && rclone size cf_new_r2:${NEW_R2_UPDATES_BUCKET}
rclone size cf_old_r2:${OLD_R2_MEDIA_BUCKET}   && rclone size cf_new_r2:${NEW_R2_MEDIA_BUCKET}
EOF

section "8. Required Worker & Pages Secrets Checklist (KEEP vs DROP)"
cat <<'EOF'
# Run each command below with CLOUDFLARE_ACCOUNT_ID=<NEW_ACCOUNT_ID> set.
# DO NOT provision GEMINI_API_KEY (Guide AI Phase 6 is stripped out).

# --- REQUIRED CORE & KEPT AI SECRETS (Shazam for Quran, Voice Search, Moderation) ---
npx --yes wrangler@latest secret put SUPABASE_URL
npx --yes wrangler@latest secret put SUPABASE_ANON_KEY
npx --yes wrangler@latest secret put SUPABASE_SERVICE_ROLE_KEY
npx --yes wrangler@latest secret put GROQ_API_KEY             # Shazam for Quran, Lyrics, Moderation
npx --yes wrangler@latest secret put STREAM_SIGNING_SECRET
npx --yes wrangler@latest secret put TADABBUR_ADMIN_TOKEN
npx --yes wrangler@latest secret put REC_ADMIN_SECRET
npx --yes wrangler@latest secret put ADMIN_API_KEY
npx --yes wrangler@latest secret put TURNSTILE_SECRET_KEY     # From NEW Cloudflare account Turnstile widget

# --- EXTERNAL INTEGRATIONS (Keep if active) ---
npx --yes wrangler@latest secret put IA_ACCESS_KEY
npx --yes wrangler@latest secret put IA_SECRET_KEY
npx --yes wrangler@latest secret put BILLING_WEBHOOK_SECRET
npx --yes wrangler@latest secret put STRIPE_SECRET_KEY
npx --yes wrangler@latest secret put GITHUB_TOKEN             # For /releases/latest.json GitHub API rate limit
npx --yes wrangler@latest secret put GITHUB_DISPATCH_TOKEN    # Triggers auto-moderate-upload.yml
npx --yes wrangler@latest secret put GITHUB_REPO              # e.g. zainaxes/lawaih

# --- OPTIONAL OPS WEBHOOKS ---
# npx --yes wrangler@latest secret put TELEGRAM_BOT_TOKEN
# npx --yes wrangler@latest secret put TELEGRAM_ADMIN_CHAT_ID
# npx --yes wrangler@latest secret put TELEGRAM_WEBHOOK_SECRET

# --- EXPLICITLY DROPPED (DO NOT SET ON NEW ACCOUNT) ---
# - GEMINI_API_KEY  (Guide AI Phase 6 — stripped)
EOF

section "9. Durable Objects, Workers AI & Cron Triggers (Auto-Provisioned on Deploy)"
echo "The following bindings in wrangler.toml provision automatically on first 'npx wrangler deploy':"
echo "  - Workers AI:       [ai] binding = AI (Shazam for Quran, Voice Search, Lyrics, BGE-M3 embeddings)"
echo "  - Durable Objects:  HALQAH_ROOMS (HalqahRoomDO, migration v1) & USER_CONNECT_DO (UserConnectDO, migration v2)"
echo "  - Cron Triggers:    '0 * * * *', '0 */6 * * *', '0 3 * * *'"
echo "  - Static Assets:    [assets] directory = ./dist (binding = ASSETS)"
echo ""
echo "Bootstrap (${MODE}) complete. Follow docs/cloudflare-migration-runbook.md Steps (C)-(H) for cutover."
