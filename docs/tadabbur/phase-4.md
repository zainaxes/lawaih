# Phase 4 — Reviewed Masail, Hadith 6-Book Tiers & Evidence Links Report

- **Engineering Status:** `PASS` (5/5 Phase 4 regression & exit tests PASS)
- **Content Status:** `CONTENT_HOLD` / `CONTENT INCOMPLETE`
  - **Masail target:** `0 / 2,000` real approved Masail (deficit = `2,000`; requires qualified Sunni Hanafi Mufti review against exact Bahar-e-Shariat, Fatawa Razawiyya, or verified Dar-ul-Ifta Ahlesunnat editions).
  - **Hadith 6-book queues:** `0` real approved records across all 6 books (`sahih_bukhari`, `sahih_muslim`, `sunan_abi_dawud`, `jami_tirmidhi`, `sunan_nasai`, `sunan_ibn_majah`; all `CONTENT_HOLD`, with the four Sunan gated behind separate book approvals).
- **Deployment Status:** `NOT AUTHORIZED` (local sandbox only)

## Deliverables Completed

1. **Hadith 6-Book Ingestion & Positive Allowlist Gate (`scripts/tadabbur/ingest-hadith-tier2.mjs`)**
   - Enforces positive allowlists for collections, editions, translators, and grading authorities.
   - Separates Sahih Bukhari & Sahih Muslim from the four Sunan (`SUNAN_SEPARATE_APPROVAL_REQUIRED`).
   - Preserves canonical keys `${collection_id}::${edition_id}::${numbering_scheme}::${local_number}` so identical local numbers across editions never collide.
   - Marks contradictory texts at the same canonical locator as `disputed` (held unpublished).
   - Rejects stripped grades, global collection authenticity assertions, mixed editions, unattributed material, and unapproved Ijma claims.
2. **Versioned Embedding Pipeline (`scripts/tadabbur/embed-knowledge-entries.mjs`)**
   - Pins `model: 'BAAI/bge-m3'`, `index_version: 'bge-m3-v1'`, and `dimensions: 1024`.
   - Excludes draft/withdrawn records and any row whose index version or vector dimensions do not match active config; removes withdrawn revisions immediately via `withdrawRevision()`.
3. **Private Masail Scholarly Workbench (`src/modules/tadabbur/MasailWorkbench.tsx`)**
   - Requires active, non-expired Mufti grant and non-self-approval to approve rulings.
   - Captures bibliographic locator (work title, publisher, volume, part, printed page, scan offset, fatwa number, date, permitted uses), sanitized question, question variants, required facts, disqualifying facts, applicability, exceptions, safe follow-up prompts, per-language answers, explicit evidence link relation (`supports | limits | contextualizes | contradicts`), and explicit `ijma_approved_by_mufti`.
   - Supports holding disputed records unpublished and urgent ruling withdrawal.
4. **Public `/masail/:slug` View (`src/modules/tadabbur/MasailPublicView.tsx`)**
   - Renders ONLY when `status === 'published'` AND zero linked evidence items are withdrawn.
   - Displays attached conditions & exceptions without flattening, bibliographic locator, and bidirectional proof links back to source passages.

## Verification Command & Result

- `node scripts/tadabbur/test-phase4.mjs`: **5/5 PASS**
  - Reviewer-authored synthetic injection/fasting lifecycle verified end-to-end: no ruling -> `clarification_needed` -> scoped `reviewed_answer` (with unrelated scholar audio suppressed) -> disqualifying fact suppresses previous ruling -> withdrawn evidence cascades to suppress Guide, public slug, and embeddings.
  - Hadith edition collision preservation, contradiction dispute hold, Sunan separate approval, unapproved grading/Ijma rejection, and versioned embedding isolation all verified.
  - Deficit across 6 books + 2,000 Masail recorded truthfully without inflating counts.

## Next Dependency

- Engineering: advance immediately to Phase 5 (114-surah / 6,236-anchor queue processor, 25-ayah chunk reassembly, 14 Hanafi sajdahs, 8 locales, standalone host mount rehearsal, capacity/quota model, and `RELEASE_PLAN.md`).
- Content: owner & qualified Mufti review board must supply verified Masail & Hadith dossiers before any real Tier 2/3 records can publish.
