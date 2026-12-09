# Lawaih Tadabbur & Lawaih Guide — Release Plan, Capacity Model & Launch Matrix

- **Human Launch Decision:** `PENDING (NOT AUTHORIZED)`
- **Public Feature Flag Default:** `OFF` (`isTadabburEnabled() === false`)
- **Real Religious Content Status:** `CONTENT_HOLD` across all 14 candidate works, 114 Surahs, 6 Hadith books, and 2,000 Masail until owner-signed source dossiers and qualified Sunni Hanafi scholarly review are completed.

## 1. Monthly Capacity, Quota & Cost Model (Estimates; Zero-Cost Never Promised)

Assumptions: 10,000 monthly active Tadabbur readers (30% offline pack sync, 50,000 Guide lookups/month), existing Lawaih audio/Clips traffic deducted from shared account quotas.

| Resource | Normal Load | Peak Load (Ramadan 5x) | Outage / Quota Exhaustion Fallback | Est. Monthly Cost (USD) |
|---|---|---|---|---|
| **Cloudflare R2** (Signed packs + 12 weekly + 12 monthly backups, ~1.5 GB text + ~15 GB optional audio) | ~16.5 GB stored, ~500k Class B reads | ~2.5M Class B reads | Immutable CDN cache + offline IndexedDB packs continue locally | `$0.25 – $3.50` |
| **Cloudflare Pages Functions** (`/api/guide/ask`, `/api/tadabbur/admin/review`) | ~60k requests | ~300k requests | Local-only closed-book lookup on downloaded packs; zero paid AI fallback | `$0.00 – $5.00` (Workers Paid if >100k/day) |
| **Supabase Postgres** (33 `tadabbur_*` tables + personal notes + index growth ~150 MB/yr) | ~200 MB DB | ~350 MB DB | Offline read/note queue with version conflict sync on reconnect | Shared Pro plan (`$25/mo` host baseline) |
| **AI / Embedding Compute** (Optional BGE-M3 offline batch indexing + optional strict-ID reranker) | Closed-book lexical default (`$0`); batch embeddings on corpus updates only | Rate-limited + circuit breaker | Automatic degrade to `offline_direct_lookup` / lexical search (NO automatic paid fallback) | `$0.00 – $5.00` (only if owner enables optional selector) |
| **Human Scholarly Review Throughput** | ~5–15 Masail/day & 1–2 Surahs/week per Mufti/reviewer | Controlled queue; never auto-publishes | Unreviewed editions remain `CONTENT_HOLD` | Owner-managed editorial budget |

**First quota likely exhausted at peak:** Cloudflare Free Workers/Pages daily invocation cap (`100,000/day`) or Supabase connection pool under burst sync. **Mitigation:** Immutable signed packs served via R2/CDN edge cache (`Cache-Control: public, immutable`), strict per-session rate limit on `/api/guide/ask`, and graceful degrade to downloaded offline packs.

## 2. Launch Readiness Matrix (Per Platform & Edition)

| Surface / Edition | Engineering Status | Content Status | Platform Status | Kill Switch | Rollback Path | Launch Gate |
|---|---|---|---|---|---|---|
| **Web (React / Metro SPA)** | `PASS` (local sandbox) | `CONTENT_HOLD` | Local Node/Web verified | `EXPO_PUBLIC_TADABBUR_ENABLED=0` | Revert pointer via `rollback-surah-pack.mjs` | **BLOCKED (content + live staging)** |
| **Android (Capacitor)** | `PASS` (shared JS/TS) | `CONTENT_HOLD` | `UNTESTED` (no physical device/TalkBack runner) | `isTadabburEnabled()` default `false` | Forward-sequence signed rollback | **BLOCKED (device QA + content)** |
| **Desktop (Tauri macOS/Windows)** | `PASS` (shared JS/TS) | `CONTENT_HOLD` | `UNTESTED` (no macOS/Windows runner) | `isTadabburEnabled()` default `false` | Forward-sequence signed rollback | **BLOCKED (desktop QA + content)** |
| **Surah 1 Pilot (10 layers)** | `PASS` (synthetic fixture) | `CONTENT_HOLD` | Local verified | Layer-level hold | `release_sequence + 1` rollback + withdrawal | **BLOCKED (rights + review)** |
| **Surahs 2–114 (6,229 anchors)** | `PASS` (queue & chunk simulation) | `CONTENT_HOLD` | Local verified | Stage-gated batches (<=5 Juz Amma) | `release_sequence + 1` rollback | **BLOCKED (rights + review)** |
| **Hadith 6 Books (Tier 2)** | `PASS` (allowlist & collision tests) | `CONTENT_HOLD` (0/6 books) | Local verified | `hadith_enabled = false` | Withdraw revision IDs | **BLOCKED (rights + review)** |
| **Masail Library (2,000 target)** | `PASS` (Workbench + Public view) | `CONTENT_HOLD` (0/2,000) | Local verified | `fiqh_enabled = false` | Cascading withdrawal invalidation | **BLOCKED (Mufti dossiers)** |

## 3. Hard Release Blockers (Never Overridden)

Release MUST be blocked immediately if any of the following exist:
1. Any unverified or mismatched canonical Quran character/diacritic/stop mark.
2. Any unsupported religious ruling or missing Mufti sign-off.
3. Any unapproved source edition or expired rights dossier.
4. Any private-data leakage (personal notes in shares/logs/backups or cross-account leakage).
5. Any failed backup restore verification or broken rollback pointer.
