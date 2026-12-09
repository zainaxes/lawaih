# Phase 2 — Tadabbur Reader UI, Personal Study & Offline Operation Report

- **Engineering Status:** `PASS` (local sandbox verification — 7/7 Phase 2 exit tests PASS)
- **Content Status:** `CONTENT_HOLD` (synthetic fixtures only; zero real religious corpora shipped)
- **Platform Coverage:**
  - Web / Node local: `PASS` (automated store, offline pack, isolation, and 286-ayah stress checks)
  - Android (Capacitor) / macOS & Windows (Tauri) physical devices / TalkBack: `UNTESTED` (no physical device or native runner in this Linux sandbox)
- **Deployment Status:** `NOT AUTHORIZED` (public routes `/tadabbur/*` and `/masail/*` gated OFF by default via `isTadabburEnabled()`)

## Deliverables Completed

1. **Exact `EXPERIENCE.md` Visual System (`src/modules/tadabbur/theme.ts`, `src/modules/tadabbur/types.ts`)**
   - Dark tokens (`#0A0B0C` / `#141416` / `#E5E5E7` / `#AAB4B4` / `#72D1CC` / `#163C3B`) and Paper/Sepia tokens (`#F7F2E7` / `#FFFCF5` / `#1E1B18` / `#575149` / `#155C59` / `#D6EAE4`).
   - Single-column quiet Mushaf (`760px` max width, 4px rhythm, 44px minimum touch targets, Arabic 24–56px default 32px lh 2.1 zero letter-spacing, Urdu 16–36px default 20px lh 2.5 zero letter-spacing), plus full Waqf stop-mark legend.
2. **Personal Study Store, Guest Merge, Offline Pack Manager & Playback Focus Lease (`src/modules/tadabbur/studyStore.ts`)**
   - Notes, folders, and bookmarks stored strictly decoupled from content pack revisions with version conflict (`VERSION_CONFLICT`) and deletion tombstone (`NOTE_DELETED_CONFLICT`) guards.
   - Explicit Guest-to-Account merge preview and collision choices (`keep_cloud`, `keep_local`, `keep_both`) plus shared-device account switching and cleanup.
   - Staged, resumable signed pack install with 1.25x free-space headroom check, Ed25519 signature + wire/decoded SHA-256 verification, interrupted-update preservation, per-layer removal, stale-offline tagging, and urgent withdrawal quarantine.
   - Sole playback focus owner via `bridge.media` (`pauseExternalAudio`, `acquireFocus`, `playExternalTrack`, `onInterruption`, full teardown release).
   - Safe share payload generator (strictly excludes personal notes) and revision-pinned Mistake Report submission.
3. **Reader UI & Host-Independent App Shell (`src/modules/tadabbur/TadabburReader.tsx`, `src/modules/tadabbur/TadabburApp.tsx`)**
   - Beginner & Deep views, reviewed Surah brief, Uthmani/IndoPak script selector, Arabic & Urdu font size controls, Dark/Paper switch, dismissible `1:1` selection hint, word selection by canonical `WordToken.id` (disambiguating repeated words), Study Sheet (Word Meaning, Translation, Tafseer, Shan-e-Nuzul distinguishing `confirmed_absent` vs `incomplete_review`, Personal Note), Saved overlay, Offline Pack & Edition Manager, Mistake Report modal, and desktop keyboard shortcuts (`Space`, `ArrowUp`/`ArrowDown`, `T`, `G`/`Ctrl+K`, `Escape`) ignored inside editing controls.
   - Guide trigger stays disabled until Phase 3 is enabled.
4. **Lazy Host Wiring (`src/adapters/LawaihTadabburRoute.tsx`, `src/hooks/useWebRouter.ts`, `src/components/AppShell.tsx`)**
   - `AppShell.tsx` lazily imports `LawaihTadabburRoute` via `React.lazy` and renders `NotFoundScreen` when `isTadabburEnabled()` is `false` (default).
   - Static import scan confirms ZERO imports of Home, Clips, Creator Studio, or `LawaihContext` inside `src/modules/tadabbur/`.

## Measured Stress Benchmark (Synthetic 286-Ayah Surah 2)

- Cold serialization: `3.26 ms`
- Warm parse + `2:255` lookup: `1.11 ms`
- Payload size: `168,366 bytes`

## Verification Command & Result

- `node scripts/tadabbur/test-phase2.mjs`: **7/7 PASS**

## Rollback Steps

- Default kill switch `isTadabburEnabled()` is `false`; reverting the two small route blocks in `src/hooks/useWebRouter.ts` and `src/components/AppShell.tsx` removes all host hooks with zero impact on Home, Clips, or playback.

## Next Dependency

- Engineering: advance immediately to Phase 3 (Closed-book Lawaih Guide engine, `/api/guide/ask`, `/api/guide/priority-request`, `GuideDrawer.tsx`, and 120-case multilingual evaluation matrix).
- QA / Hardware: physical Android TalkBack, Capacitor offline storage, and Tauri macOS/Windows smoke tests remain `UNTESTED` until run on target hardware.
