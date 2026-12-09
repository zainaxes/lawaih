# Tadabbur V4 local review

Base 9ab752ddfe37b6047361372e9d4520350e4183fe. Clean worktree on review/tadabbur-v4.
Packet SHA-256 a31d321ab0f56854cc4485268a554a9cf130a68b7236689da535dda338d3c87a.
The V4 packet verified 25 pins and passed 18 synthetic tests. All 71 source entries are discovery-only.

Phase 0 is partial. Run python3 -B scripts/tadabbur/test_coverage.py for the supplied independent structure checker. It does not certify provenance, rights or review.
Phase 1 lacks an independently approved pilot revision, matching licensed artifacts and signed pack. Public activation is blocked.
Phase 2 has an isolated lookup for content supplied by a trusted pack verifier. Run node --test scripts/tadabbur/reader.test.mjs. It has no public entry point or network dependency.
The host parser at baseline returns Explore home for /explore and notfound for /tadabbur/1/5. V4 acceptance A01 is blocked.
Phases 3–5 and platform acceptance are unverified. Reconcile private edition and usage evidence, then build and verify the pack, host integration and guest journey before activation.

## Guest pilot continuation

The web development preview now mounts the reader under Explore. It requires a development build and EXPO_PUBLIC_TADABBUR_PREVIEW=1. A release build with that variable set still hides the entry and resolves the pilot deep link to the host 404. The host has no approved pack configured. No production release is requested for this partial slice.

Chromium checks against the Expo exports used a clean guest context, mocked HTTP, inert WebSockets and blocked service workers. Preview passed onboarding Skip → Explore → first anchor → 1:5 → reload → previous ayah → browser Back. The host showed the unavailable state. Release passed hidden Explore entry and direct-link 404. These are host navigation results, not evidence of a signed production pack.

A separate test-only bundle mounted the same reader with an ephemeral signing key and seven nonreligious strings. IndexedDB retained the last valid signed payload across a truncated update and a fresh document while offline. Invalid signatures, replay and a withdrawn release were rejected or suppressed. Read error → Retry → passage → withdrawal → unavailable passed. The fixture issued zero HTTP requests. The host HTML references analytics; the isolated test does not prove whole-host privacy. No private study inputs are exposed by this pilot.

Reproduce from the checkout with locked dependencies. Set CHROMIUM_PATH to a compatible headless Chromium if Playwright's bundled browser is unavailable.

    EXPO_PUBLIC_TADABBUR_PREVIEW=1 npx expo export --platform web --dev --output-dir /tmp/lawaih-guest-preview
    python scripts/tadabbur/guest_browser.py /tmp/lawaih-guest-preview
    EXPO_PUBLIC_TADABBUR_PREVIEW=1 npx expo export --platform web --output-dir /tmp/lawaih-guest-release
    python scripts/tadabbur/guest_browser.py /tmp/lawaih-guest-release --release
    esbuild scripts/tadabbur/pilot_fixture.tsx --bundle --outfile=/tmp/lawaih-pilot-fixture.js
    python scripts/tadabbur/offline_browser.py /tmp/lawaih-pilot-fixture.js

Type checking, three lookup tests, 18 structural checks and both Expo web exports passed. The checker and browser fixtures live outside the application import graph.

## First content decision

Start with Tanzil Quran Text v1.1, Uthmani (full), for the seven Surah 1 anchors. Record the exact export format and settings for pause marks, sajdah and rub-el-hizb signs, tatweel and tanween; retain the original bytes, retrieval date, SHA-256 and terms snapshot privately. The publisher states conditions for verbatim use, attribution, the Tanzil link and preserving its notice. Verify the exact proposed storage, display, offline packaging and attribution against those terms before activation. The official text licence covers a particular text and does not establish permissions for fonts, commentary, translations or audio.

Publisher evidence: https://tanzil.net/download/ · https://tanzil.net/docs/Quran_Text_Types · https://tanzil.net/docs/Text_License

Independent qualified review must bind the exact seven-ayah revision to its numbering, counted Bismillah, marks, rendering and reference. Record reviewer, scope and decision; an authorized publisher must approve the same digest and uses. Maintain per-anchor decisions for IndoPak, Urdu and English Kanzul Iman, glosses, Khazain-ul-Irfan, classical tafsir, applicable revelation context, recording and timings. Unknowns remain held. No edition bytes, reviewer attestation, signing authority or production-ready manifest were supplied here.

The next engineering integration requires the independently reviewed reference, cleared artifacts and authorized public verification key. The isolated signed envelope is a rehearsal format. Remaining release gates include the real signed manifest and publication service, edition and use controls, actual shell cold launch offline, note/account isolation, platform and accessibility verification, withdrawal propagation, privacy review of the host, and a rehearsed production rollback. Guide, study sync and native platforms were not exercised. Status remains HOLD.
