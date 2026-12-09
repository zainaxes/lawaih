# Phase 0 — Foundation Report (Lawaih Tadabbur & Lawaih Guide)

- **Engineering Status:** `PASS` (local sandbox verification — 14/14 Phase 0 exit tests + 18/18 supplied coverage checker unit tests)
- **Content Status:** `CONTENT_HOLD` (0 real owner-signed religious editions verified; all local verification uses visibly synthetic, non-religious fixtures)
- **Deployment Status:** `NOT AUTHORIZED` (local sandbox only; zero production push/deploy/publish)

## Deliverables Completed

1. **Architecture & Boundary Specification**
   - `/docs/tadabbur/architecture.md` — full runtime inventory, host integration boundaries, zero-coupling policy (`src/modules/tadabbur/` isolated from Home/Clips/Creator Studio/`LawaihContext`), and threat/constraint matrix.
2. **Edition Register & License Governance**
   - `/docs/tadabbur/SOURCES_LICENSE.md` — Ahl-us-Sunnah wal-Jama'ah / Sunni Hanafi / Maslak-e-Ala Hazrat positive edition register and rights matrix.
   - `/docs/tadabbur/sources-registry.json` — machine-readable registry of 14 candidate works, all explicitly `CONTENT_HOLD` with all usage scopes defaulted to `denied` until signed owner license/approval dossiers are provided.
3. **Database Foundation (Additive-Only, Reversible)**
   - `/supabase/migrations/20261209_tadabbur_phase0_foundation.sql` — 33 `tadabbur_*` tables, strict RLS enabled on all tables, composite `(owner_id, folder_id)` ownership FK, append-only `tadabbur_verification_logs` trigger, immutable `payload_digest` and state-transition guard triggers, canonical ayah bounds trigger (`tadabbur_enforce_ayah_bounds`), non-self-approval + Mufti grant enforcement (`tadabbur_record_review`), and transactional CAS release activation (`tadabbur_activate_release`).
   - `/supabase/migrations/20261209_tadabbur_phase0_rollback.sql` — clean additive rollback dropping only `tadabbur_*` objects.
4. **Host-Independent Bridge (`tadabbur-bridge/v1`)**
   - `/src/modules/tadabbur/bridge.ts` — typed bridge contract, strict origin/route validators, `isTadabburEnabled()` defaulting `false`.
   - `/src/modules/tadabbur/TadabburBridgeProvider.tsx` — React context provider.
   - `/src/modules/tadabbur/fakeHostAdapter.ts` — standalone/test host adapter.
   - `/src/adapters/lawaihTadabburBridge.ts` — Lawaih host adapter (outside `src/modules/tadabbur/`).
5. **Verification Tooling & Source Adapters**
   - `/scripts/tadabbur/checker/{check_coverage.py,test_coverage.py,quran_counts.json}` — copied verbatim with verified SHA-256 `5cbe99138b0f8607993cfaffd4c5b08ac80fda51e1fe57059c406f8a01b1ce0b`.
   - `/scripts/verify-surah.mjs` — strict UTF-8 & duplicate-JSON-key checker, pinned `quran_counts.json` canonical validation, fixture-vs-release trust-root separation, source/verse digests, Surah 1/2/9 header rules, split-token mapping coverage, audio ms bounds, and rights expiry/scope validation.
   - `/scripts/tadabbur/adapters.mjs` — safe HTTPS-allowlisted adapters for Tanzil pipe, QUL word JSON, Translation, Hadith Arabic-only JSON (stripping unapproved grades/translations), and Reviewer Masail JSON; rejects HTML login walls, path traversal, and oversized payloads.

## Verification Evidence

- `python3 -B scripts/tadabbur/checker/test_coverage.py`: **18/18 tests PASS**
- `node scripts/tadabbur/test-phase0.mjs`: **14/14 tests PASS**
  - Synthetic fixture passes `fixture` mode and **always fails** `release` mode.
  - Mutation (`VERSE_TEXT_MISMATCH`), reordering (`OUT_OF_CANONICAL_ORDER`), duplicate keys (`DUPLICATE_ANCHOR_KEY`), Surah 1/9 extra header (`FORBIDDEN_EXTRA_HEADER`), Surah 2 missing header, recording substitution (`RECORDING_SUBSTITUTED`), expired rights (`RIGHTS_EXPIRED`), tampered manifest (`MANIFEST_TAMPERED`), split-token mapping, strict duplicate-key JSON rejection, adapter host/HTML/parsing safety, SQL migration/rollback structure, and `CONTENT_HOLD` registry all verified.

## Untested / Blocked In Sandbox

- **Live PostgreSQL execution (`psql`)**: `psql` and a live Supabase instance are not available in this sandbox container. Migration SQL, RLS policies, and triggers were audited statically and verified via structural + state-machine checks; live `psql` execution against staging Postgres remains `BLOCKED` pending owner-provisioned database access.
