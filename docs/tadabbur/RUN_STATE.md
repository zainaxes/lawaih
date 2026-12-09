# Tadabbur V4 local review

Base 9ab752ddfe37b6047361372e9d4520350e4183fe. Clean worktree on review/tadabbur-v4.
Packet SHA-256 a31d321ab0f56854cc4485268a554a9cf130a68b7236689da535dda338d3c87a.
The V4 packet verified 25 pins and passed 18 synthetic tests. All 71 source entries are discovery-only.

Phase 0 is partial. Run python3 -B scripts/tadabbur/test_coverage.py for the supplied independent structure checker. It does not certify provenance, rights or review.
Phase 1 lacks an independently approved pilot revision, matching licensed artifacts and signed pack. Public activation is blocked.
Phase 2 has an isolated lookup for content supplied by a trusted pack verifier. Run node --test scripts/tadabbur/reader.test.mjs. It has no public entry point or network dependency.
The host parser at baseline returns Explore home for /explore and notfound for /tadabbur/1/5. V4 acceptance A01 is blocked.
Phases 3–5 and platform acceptance are unverified. Reconcile private edition and usage evidence, then build and verify the pack, host integration and guest journey before activation.
