#!/usr/bin/env bash
# Lawaih Tadabbur Phase 3 — Cloudflare Edge Provisioning & Migration Script
# Run locally with an authenticated Wrangler session (`npx wrangler login`).
set -euo pipefail

echo "==> 1/5 Creating D1 database: lawaih-tadabbur-db"
npx wrangler d1 create lawaih-tadabbur-db || true

echo "==> 2/5 Creating KV namespace: TADABBUR_SEARCH_KV"
npx wrangler kv namespace create TADABBUR_SEARCH_KV || true

echo "==> 3/5 Creating Vectorize indexes (1024-dim cosine for @cf/baai/bge-m3)"
npx wrangler vectorize create tadabbur-masail-vec --dimensions=1024 --metric=cosine || true
npx wrangler vectorize create tadabbur-hadith-vec --dimensions=1024 --metric=cosine || true

echo "==> 4/5 Creating mandatory Vectorize metadata filter indexes (MUST exist before vector upserts)"
npx wrangler vectorize create-metadata-index tadabbur-masail-vec --property-name=category_slug --type=string || true
npx wrangler vectorize create-metadata-index tadabbur-masail-vec --property-name=subcategory_slug --type=string || true
npx wrangler vectorize create-metadata-index tadabbur-hadith-vec --property-name=book_slug --type=string || true
npx wrangler vectorize create-metadata-index tadabbur-hadith-vec --property-name=portion_tag --type=string || true
npx wrangler vectorize create-metadata-index tadabbur-hadith-vec --property-name=topic_slug --type=string || true

echo "==> 5/5 Next manual steps:"
echo "  1. Paste the returned database_id and KV namespace id into wrangler.toml."
echo "  2. Set the admin bearer token secret:"
echo "       npx wrangler secret put TADABBUR_ADMIN_TOKEN"
echo "  3. Apply migrations to remote D1:"
echo "       npx wrangler d1 migrations apply lawaih-tadabbur-db --remote"
echo "  4. Verify row counts:"
echo "       npx wrangler d1 execute lawaih-tadabbur-db --remote --command \"SELECT (SELECT COUNT(*) FROM masail_categories WHERE parent_slug IS NULL) AS masail_parents, (SELECT COUNT(*) FROM masail_categories WHERE parent_slug IS NOT NULL) AS masail_subs, (SELECT COUNT(*) FROM hadith_topics) AS hadith_topics, (SELECT COUNT(*) FROM hadith_books) AS hadith_books;\""
