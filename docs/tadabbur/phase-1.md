# Phase 1 — Al-Fatihah Pilot, Review Console & Signed Offline Packs Report

- **Engineering Status:** `PASS` (local sandbox verification — 12/12 Phase 1 exit tests PASS)
- **Content Status:** `HOLD` / `CONTENT_HOLD` (synthetic 7-anchor fixture verified only; all 10 Surah 1 real layers remain `CONTENT_HOLD` pending owner-signed source manifests, rights dossiers, and qualified scholarly review)
- **Deployment Status:** `NOT AUTHORIZED` (local sandbox only; backup workflow cron disabled)

## Deliverables Completed

1. **Idempotent Quarantine & Draft Ingestion (`scripts/tadabbur/ingest-surah-draft.mjs`)**
   - Pins immutable source files with SHA-256 digests, UTF-8 strict decode, path-traversal and executable-markup rejection, parser version, and source offsets.
   - Reimporting identical source produces `action: 'unchanged'` with 0 duplicate rows.
   - Changed source produces a new revision with line-by-line diff and invalidates prior sign-off.
   - Audio timing ingestion automatically sets `word_playback_enabled = false` when `listening_verified !== true` or `timing_uncertain === true`.
   - Builds the 7-row Surah 1 checklist (`1:1`–`1:7`, counted Bismillah appearing once at `1:1`), tracking all 10 layers independently and distinguishing `confirmed_absent` from `incomplete_review` for Shan-e-Nuzul.
2. **Content-Addressed Ed25519 Signed Pack Builder (`scripts/tadabbur/build-surah-pack.mjs`) & Runtime Verifier (`src/modules/tadabbur/packVerifier.ts`)**
   - Immutable gzip objects stored at `tadabbur/packs/objects/{sha256}` with staging read-back verification and atomic CAS release pointer swap.
   - Splits small core pack + optional script/language/commentary/recording packs and reports `wire_bytes`, `decoded_bytes`, and `installed_bytes` separately.
   - Measured synthetic Surah 1 fixture sizes:
     - Core: `268` wire bytes / `1,049` decoded bytes / `1,175` installed bytes (well under 1 MB target)
     - Total (Core + 1 optional language pack): `505` wire bytes / `2,022` decoded bytes / `2,265` installed bytes
   - Runtime verifier enforces Ed25519 signature against pinned key IDs, key revocation, `fixture` rejection in `release` mode, minimum reader semver, monotonic `release_sequence` replay protection, dependency completeness, wire/decoded SHA-256 checks, and local withdrawal quarantine.
3. **Forward-Sequence Rollback & Urgent Withdrawal (`scripts/tadabbur/rollback-surah-pack.mjs`)**
   - Issues a newer signed release (`seq + 1`) pointing back to still-approved immutable objects so clients never trip replay rejection, while appending urgent `withdrawn_revision_ids` for local quarantine on next sync.
4. **Private Backup & Clean Restore Verification (`scripts/tadabbur/backup-verified-corpus.mjs`, `.github/workflows/backup-tadabbur-corpus.yml`)**
   - Exports rights records, review history, signed manifests, and permitted objects; actively blocks personal user data and signing private keys.
   - Clean disposable restore verifies bundle checksum, Ed25519 signature, object SHA-256s, rights count, and withdrawal set.
   - GitHub Actions workflow created with least privilege (`contents: read`) and scheduled cron commented/disabled until authorized.
5. **Private Admin Verification Console & Protected Edge API (`src/modules/tadabbur/AdminVerifyConsole.tsx`, `functions/api/tadabbur/admin/review.js`)**
   - Server-side JWT verification and `tadabbur_role_grants` check on every GET and POST, CSRF/origin check, 32 KiB body limit, `Cache-Control: no-store`, non-self-approval, mandatory reason codes for rejection/withdrawal, and 409 stale-tab concurrency check.
   - Keyboard-accessible UI showing side-by-side reference vs candidate, visible diffs, locator, reviewer identity, verifier summary, and 7-row checklist.

## Seven-Row Surah 1 Checklist Summary

| Layer | Pipeline Status (Fixture) | Real Content Decision | Reason |
|---|---|---|---|
| `uthmani` | PASS | CONTENT_HOLD | Synthetic fixture verified only; real signed edition required |
| `indopak` | PASS | CONTENT_HOLD | Real signed edition & font rights required |
| `kanzul_iman_ur` | PASS | CONTENT_HOLD | Real signed edition & reviewer sign-off required |
| `kanzul_iman_en` | PASS | CONTENT_HOLD | Real signed edition & translator attribution required |
| `word_meanings` | PASS | CONTENT_HOLD | Real verified word-by-word meanings required |
| `khazain_ul_irfan` | PASS | CONTENT_HOLD | Real signed commentary & reviewer sign-off required |
| `classical_tafsir` | PASS | CONTENT_HOLD | Real signed classical tafsir required |
| `shan_e_nuzul` | PASS | CONTENT_HOLD | Per-ayah confirmed_absent vs verified_present review required |
| `recitation_audio` | PASS | CONTENT_HOLD | Exact recording rights & listening review required |
| `word_timings` | PASS | CONTENT_HOLD | Qualified word-boundary listening review required |

## Verification Command & Result

- `node scripts/tadabbur/test-phase1.mjs`: **12/12 PASS**

## Rollback Steps

1. Run `rollbackToEarlierRelease({ outRoot, targetReleaseSequence, keyPair, additionalWithdrawnRevisionIds })` to publish a forward-sequence signed manifest pointing to the prior approved payload.
2. No production data or public routes are affected while default feature flag remains `OFF`.

## Next Dependency

- Engineering: advance immediately to Phase 2 (Tadabbur Reader UI, Study Sheet, Saved/Guest Merge, Offline Pack Manager, lazy host routing).
- Content: owner must supply signed source manifests, license dossiers, and qualified scholarly reviewer accounts before any real Surah 1 layer can leave `CONTENT_HOLD`.
