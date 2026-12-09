# Lawaih | Phase 2 · Reader, personal study and offline operation

**Required outcome.** Expose actual downloaded and approved coverage per layer. Test long-surah navigation and missing translations.

Follow START_HERE.md and 00_READ_FIRST.md. Complete this phase as part of the continuous run. Read docs/tadabbur/phase-1.md and follow its links back to the foundation. Check the actual code, migrations and unresolved holds. If evidence is absent, document the gap and limit work to isolated tests until the dependency is proved. Read repository instructions, inspect the working tree and preserve existing changes. Use the installed stack and package manager. Use a local sandbox with production access disabled. Do not push, deploy, publish, rotate credentials, spend money or alter unrelated features.

Use only individually approved Sunni Hanafi sources within the owner's Maslak-e-Ala Hazrat policy. Never infer approval from a platform, filename, model or successful test. Unknown rights or missing qualified review keep the affected material unavailable. Use visibly synthetic, nonreligious fixtures in isolated tests. Never ship them. Keep all new public entry points off by default.

## Entry and boundaries

Use the phase 1 pack format, fixture signing key in test builds only and the actual host adapter. Mount lazily under Explore at /tadabbur/* with relative routes for the reader, saved items and offline manager. Use EXPERIENCE.md for exact tokens, menus, keyboard actions, screen states and breakpoints. Support direct refresh at /tadabbur/1/5 and standalone root mounting. Keep admin code and private data outside public rendering. Never expose an unpublished verse through SSR, metadata, previews or search.

## Reader behavior

- Open to a clean Mushaf. Offer Beginner and Deep views, reviewed surah brief, script selector, Arabic and Urdu size controls, dark and sepia themes, waqf legend and reviewed sajdah markers. Hide unavailable editions with a clear explanation in the edition manager. Verify the correct script font before displaying a passage. Avoid clipping marks at large sizes.
- On first use give a dismissible selection hint at 1:1. A tap or deliberate drag selects words. Releasing opens Meaning, Recite and Ask Guide. A complete ayah exposes Translation, Recite, Tafseer, verified Shan-e-Nuzul when available and Ask Guide. Disable Guide until phase 3 is enabled. Resolve repeated words by ID. Clear selection on cancel. Distinguish vertical scrolling from dragging. Provide equivalent keyboard, switch and screen-reader actions. Avoid global copy suppression.
- Start the mobile study sheet near half height, keep the selected ayah visible and support resizing, safe areas, rotation and system Back. Close overlays before leaving the reader. Use correct Arabic and Urdu language tags, bidi isolation and logical reading order. Test 320 CSS px, 200% text zoom, visible focus, reduced motion, contrast and touch targets against WCAG 2.2 AA. Manually check TalkBack and desktop keyboard access.
- Desktop supports Space for playback, arrows for navigation, T for the study sheet and G or Ctrl+K for Guide while the reader owns focus. Ignore shortcuts in editing controls. Restore focus after closing. Measure long-surah rendering with synthetic stress data. Virtualize only if focus, selection, reflow and reading order survive.

## Offline, playback and personal data

Implement staged, resumable pack installation with size checks, signature and digest validation, bounded decompression, dependency validation and atomic pointer swap. Use IndexedDB on web and the host's tested transactional adapter on native shells. Include offline shell and permitted fonts. Show space, progress, cancellation, retry, Wi-Fi preference where detectable, refresh date and per-layer removal. Do not delete notes when packs change. Show stale state offline. Quarantine known withdrawals.

Use the host as sole playback owner. Respect approved playback capabilities, pause other Lawaih media, handle calls, headset removal, interruptions and backgrounding. Provide repeat with study pauses only for cleared material. Never alter or trim the canonical asset. Disable unsafe segment boundaries. Release listeners, timers, object URLs, wake locks and audio focus on teardown.

Support guests locally. Offer an explicit merge on sign-in with preview and collision handling. Keep notes, folders, bookmarks and progress separate from content versions. Use version checks and deletion markers so offline edits cannot silently overwrite newer notes. Separate accounts on shared devices. Add optional local revision reminders, a mistake report tied to exact revision, permission-aware sharing, Clips handoff and Study in Tadabbur links from search and the Quran player. No private notes in shared URLs or logs.

## Exit tests

Prove first download → airplane-mode cold start → 1:5 selection → note → interrupted update → successful correction with note intact. Test low storage, account switch, rejected notification permission, missing font, offline deep link, browser eviction and repeated mount/unmount. Record actual cold/warm timings, dropped frames, memory and initial bundle delta on web, Android and Tauri. Target smooth 60 Hz scrolling where supported. Document devices and any untested OS. Confirm normal Lawaih playback and Home still work.

## Evidence and handoff

Run the corresponding row of [QUALITY.md](QUALITY.md) and update the working copy of acceptance.csv. Save a report even if a prerequisite is blocked.

Run the relevant tests, type checks and build. Compare with baseline failures. Write docs/tadabbur/phase-2.md with the inspected revision, changed paths, actual commands and results, test evidence, unresolved risks, rollback steps and exact next dependency. Record engineering PASS, FAIL, BLOCKED or UNTESTED separately from content status for each edition and platform. Never call a skipped check a pass. Redact secrets and personal data. Update docs/tadabbur/RUN_STATE.md and automatically continue to [04_PHASE_3_LAWAIH_GUIDE_AI.md](04_PHASE_3_LAWAIH_GUIDE_AI.md). Carry unresolved constraints forward and continue independent work without waiting for another prompt.
