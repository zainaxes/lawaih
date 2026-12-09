# Lawaih Tadabbur & Lawaih Guide — Final Integrated Acceptance Report

- **Engineering Readiness (Tested Local Sandbox Scope):** `ENGINEERING PASS`
- **Content & Public Release Readiness:** `CONTENT INCOMPLETE` (all real religious editions remain `CONTENT_HOLD`)
- **Production Deployment Status:** `NOT AUTHORIZED` (local sandbox only; all new public routes default `OFF` via `isTadabburEnabled() === false`; existing Lawaih Home, Clips, Playback, and Creator Studio unchanged)

## 1. Phase Report Links

- [Phase 0 — Foundation, SQL Migration, Bridge & Verifier](phase-0.md)
- [Phase 1 — Al-Fatihah Pilot, Ed25519 Packs, Review Console, Rollback & Backup](phase-1.md)
- [Phase 2 — Tadabbur Reader UI, Personal Study & Offline Operation](phase-2.md)
- [Phase 3 — Closed-Book Lawaih Guide, Edge API & 120-Case Evaluation](phase-3.md)
- [Phase 4 — Reviewed Masail, Hadith 6-Book Tiers & Versioned Embeddings](phase-4.md)
- [Phase 5 — Controlled 114-Surah Expansion, 8 Locales & Standalone Rehearsal](phase-5.md)
- [Release Plan, Capacity/Quota Model & Launch Matrix](RELEASE_PLAN.md)
- [Machine-Readable Acceptance Report](acceptance-report.json) & [Working Ledger](acceptance.csv)

## 2. Automated Verification Summary

| Suite / Scan | Command | Result |
|---|---|---|
| Supplied Coverage Checker | `python3 -B scripts/tadabbur/checker/test_coverage.py` | **18/18 PASS** |
| Phase 0 Exit Tests | `node scripts/tadabbur/test-phase0.mjs` | **14/14 PASS** |
| Phase 1 Exit Tests | `node scripts/tadabbur/test-phase1.mjs` | **12/12 PASS** |
| Phase 2 Exit Tests | `node scripts/tadabbur/test-phase2.mjs` | **7/7 PASS** |
| Phase 3 120-Case Eval + Edge/Safety | `node scripts/tadabbur/test-phase3.mjs` | **120/120 + 7/7 PASS** |
| Phase 4 Hadith & Masail Regressions | `node scripts/tadabbur/test-phase4.mjs` | **5/5 PASS** |
| Phase 5 114-Surah & Locale Tests | `node scripts/tadabbur/test-phase5.mjs` | **6/6 PASS** |
| Integrated Acceptance + Static Security Scan (34 files) | `node scripts/tadabbur/run-acceptance.mjs` | **49 PASS / 5 CONTENT_HOLD / 2 BLOCKED / 4 UNTESTED / 0 FAIL** |

## 3. Integrated Journeys (A01–A15 & B1–B9)

All 24 integrated journeys (`B1–B9` and `A01–A15`) passed local automated verification on visibly synthetic, non-religious fixtures (`trust_root = 'fixture'`), with zero unauthorized quotations, zero draft leakage, zero host import leaks, zero retired Groq models, zero hardcoded secrets, zero `dangerouslySetInnerHTML`, and zero payment/ad/paywall SDKs. See `docs/tadabbur/acceptance.csv` and `docs/tadabbur/acceptance-report.json` for per-ID evidence.

## 4. Unresolved Denominators & Honest Platform Gaps

- **Real Quran Editions:** `0 / 114` Surahs (`0 / 6,236` anchors) approved (`CONTENT_HOLD`)
- **Real Hadith Books:** `0 / 6` books approved (`CONTENT_HOLD`; four Sunan gated behind separate book approvals)
- **Real Reviewed Masail:** `0 / 2,000` Mufti-approved rulings (`CONTENT_HOLD`; deficit = `2,000`)
- **Live Postgres (`psql` / Staging Supabase):** `BLOCKED` (no local `psql` binary or live DB credentials in sandbox)
- **Physical Android (Capacitor / TalkBack / Call & Headset Interrupts) & Desktop (Tauri macOS/Windows):** `UNTESTED` (Linux headless sandbox only)
- **Live BGE-M3 Vector Recall Evaluation:** `BLOCKED` (requires authorized staging embedding endpoint + real corpus)

## 5. Local Verification Commands (Safe, Read-Only Sandbox)

```bash
node scripts/tadabbur/run-acceptance.mjs
```

To preview the isolated Tadabbur route locally in a dev browser (without enabling for other users):
```js
localStorage.setItem('lawaih_tadabbur_staging_enabled', '1');
// Navigate to /tadabbur/1/5, then remove key to return to default OFF:
localStorage.removeItem('lawaih_tadabbur_staging_enabled');
```

## 6. Consolidated Owner Action List

1. **Apply & Verify Staging SQL Migration:** Run `supabase/migrations/20261209_tadabbur_phase0_foundation.sql` (and test `20261209_tadabbur_phase0_rollback.sql`) against a disposable staging Supabase Postgres instance and execute multi-role RLS session tests.
2. **Supply Signed Religious Source Dossiers & Scholarly Review:** Provide signed provenance/license dossiers for approved Sunni Hanafi (Maslak-e-Ala Hazrat) editions in `docs/tadabbur/sources-registry.json`, appoint qualified reviewers and Muftis in `tadabbur_role_grants`, and complete Surah 1 -> Juz Amma -> full 114-Surah, 6-book Hadith, and 2,000-Masail scholarly reviews before publishing any real pack.
3. **Provision Production Signing Key & Private Backup Bucket:** Generate an offline/KMS Ed25519 signing keypair (pin public key in `TadabburConfig.publicSigningKeys`, keep private key strictly off clients) and configure private R2 bucket credentials before enabling the weekly cron in `.github/workflows/backup-tadabbur-corpus.yml`.
4. **Run Physical Device & Staging QA:** Test Android (TalkBack, 320px/200% zoom, headset/call playback interrupts, offline cold start) and Tauri desktop (macOS/Windows) on real hardware, plus staging Cloudflare Pages Functions and live BGE-M3 evaluation if vector search is desired.
5. **Explicit Launch Decision:** Keep `EXPO_PUBLIC_TADABBUR_ENABLED=0` until items 1–4 pass all hard release gates in `docs/tadabbur/RELEASE_PLAN.md`.
