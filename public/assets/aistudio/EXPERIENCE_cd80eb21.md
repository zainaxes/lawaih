# Reader, Guide and editorial experience

## Visual contract

Match the existing Lawaih shell after inspecting its design tokens. Reading is the primary surface. Keep the page quiet, with a single text column, thin separators and a restrained selected state. No marketing hero, fake badges, glass panels, ambient animation or decorative dashboard cards. Use existing icons with visible text for unfamiliar actions.

| Token | Dark | Paper |
|---|---|---|
| Canvas | #0A0B0C | #F7F2E7 |
| Surface | #141416 | #FFFCF5 |
| Main text | #E5E5E7 | #1E1B18 |
| Secondary text | #AAB4B4 | #575149 |
| Text accent and focus | #72D1CC | #155C59 |
| Primary fill / label | #72D1CC / #0A0B0C | #155C59 / #FFFFFF |
| Selection fill / text | #163C3B / #E5E5E7 | #D6EAE4 / #1E1B18 |

Reserve #348888 for suitable brand decoration. Recheck actual composited colors including opacity. Target normal text contrast at least 4.5:1, 3:1 for essential graphics and large text. Use a two-pixel visible focus outline with offset. Pair color changes with labels, icons or underlines. Maintain 44 CSS px standalone actions and accessible alternatives for tightly set words.

Use a 4 px base rhythm. Gutters 16 px below 600 px, 24 px to 1023 px and 32 px above. Reader max width 760 px. UI defaults 14/20 metadata, 16/24 body and 20/28 title in rem equivalents. Arabic defaults to 32 px with adjustable 24–56 px and line height 2.1. Urdu defaults to 20 px with 16–36 px and line height 2.5. Never clip combining marks or add letter spacing. Use only permitted script-compatible fonts. Validate the exact Uthmani and IndoPak face independently. Apply language, direction and bidi isolation to each text run and reference.

## Screen contracts and states

| Screen | Normal behavior | Required edge behavior |
|---|---|---|
| Explore and resume | One entry, last valid chapter and ayah, jump by surah, juz or reference, actual coverage by layer | First use opens the index. Invalid or withdrawn anchors explain the issue and keep notes. Show pending only for an actual queue item |
| Reader | Compact top bar with chapter selector, script, Beginner/Deep, text settings and offline status. Optional reviewed 30-second brief above the first verse, waqf legend and reviewed sajdah markers | Missing script, missing fonts, long ayah, offline first visit, interrupted load and stale deep link have distinct actions. Never fill with approximate Arabic |
| Study sheet | Default to selected translation, show source name, passage range, relevant word meanings and approved explanations. Deep exposes roots, commentary and available context | Missing material hides its action. Separate a reviewed absence from an unverified gap. Never invent a takeaway |
| Guide | Selected-reference chip with clear action, current coverage, three available starters, input, optional microphone, privacy menu and source cards | Direct offline lookup, clarification, referral, timeout, provider exhaustion, withdrawn source, no approved result, denied microphone and retry must remain distinct |
| Saved | Folders, notes, studied state, bookmarks and last-read position. Local guest storage first | Explicit merge preview, conflict copies, remove from folder without deleting note, recovery after withdrawal, empty state and storage warning |
| Offline | Per-surah, Juz and optional Masail packs with layer selection, actual sizes, progress, pause, cancel, retry, last update and delete audio only | Insufficient space, missing dependency, invalid signature, eviction, unsupported Wi-Fi detection, interrupted update and revoked pack |
| Report | Exact reference, edition, revision, reason and optional details with disclosure of what is sent | No automatic private transcript. Queue locally only on explicit opt-in. Confirm receipt only after server acceptance. Prevent duplicate retries |
| Settings | Script, language, font controls, paper/dark, motion, wake lock, incognito, local reminder and storage controls | Permission refusal preserves basic use. Preview font changes before committing and provide reset |

## Selection and navigation

1. On first opening, show one dismissible hint. Tap a word, drag through a range or use a non-drag range selector. Resolve by stable IDs rather than matching text. Stop marks stay anchored. Tapping the ayah marker selects the whole ayah. Handle pointer cancellation, scrolling, repeated words and selections crossing mounted rows. Keep a native copy route outside custom selection.
2. Word actions are Meaning, Recite and Ask Guide. Whole-ayah actions are Translation, Recite, Tafseer, available Shan-e-Nuzul and Ask Guide. Move Studied, Share, permitted Clips and Note to overflow when needed. Copy from immutable records with the actual edition and locator. Share URLs contain no user text.
3. Below 1024 px, start Study near 50% and Guide near 65% of usable height. Allow explicit height controls and dragging up to 85%. Returning to a citation can reduce Guide to 40%. Keep the selected line visible. For a long ayah preserve an independently scrollable reader and offer full-screen study. Use the visual viewport and safe areas when the keyboard opens. Separate vertical scroll from resizing.
4. At 1024 px and above, offer one docked panel at a time, 400 px Study or 380 px Guide. Fall back to overlay if the reader would fall below 520 px at zoom. Do not stack two competing drawers. Preserve context when switching. A closed panel restores its invoking focus and anchor.
5. Back or Escape closes the topmost transient surface first, then returns to prior reader state, then index, then host. Never hijack system Back on unrelated routes. Space toggles approved playback, arrows navigate by labelled previous/next actions, T opens Study, G or Ctrl+K opens Guide in the reader only. Respect editable controls, IME composition, browser shortcuts and screen readers. Provide visible equivalents.
6. Selection feedback may use 120 ms and sheet transitions 180 ms. Reduced motion removes animation. Avoid auto-scrolling during active touch. Screen readers should hear a continuous ayah with an optional word-navigation mode, not dozens of unlabeled tab stops.

## Listening, Juz downloads and return paths

Use a single host playback lease. Keep the approved original intact. Offer 0.75× and 1×, loop and study gaps of 0, 3 or 5 seconds only when the approved playback scope permits them. A missing or uncertain word boundary disables that action. Never apply a universal trim or fade to sacred text. Preserve the anchor after phone interruptions, headset changes, navigation and competing track playback. Provide an opt-in local daily reminder with private lock-screen wording.

A Juz download resolves the approved verse interval, including partial chapters. For whole-chapter dependencies, show the actual extra bytes before download. Deduplicate shared objects by digest. Deleting one bundle removes only unreferenced data. Include Download Juz 30 as a test. Linked scholar audio uses a reviewed start point or an explicitly labelled whole talk. Search, player and share links return to the correct anchor.

## Admin surfaces

- Review queue shows assigned scope, pending count, evidence status, conflicts and last change. Compare source and candidate side by side at desktop, switch between linked panes on mobile. Anchor both to the same verse, show every difference including invisible marks and printed page. Arabic canonical text is read-only. Edition corrections create fresh revisions.
- The seven-row pilot lists all layers, exact source, rights, code-point verification, word mapping, timing review, reviewer and decision. Reviewers may reject with reasons or verify a frozen revision. Show a separate staging activation control only to a permitted publisher. Revalidate on every write. An outdated tab receives a conflict and must reload the diff.
- Masail workbench shows the anonymized demand queue alongside the structured editor. Include question variants, required facts, scope, exclusions, answer, exact locator, supporting and limiting references, proof links, language reviews, preview and withdrawal impact. Preview actual user cards. Require independent review for changed conditions.
- A mistake triage queue groups duplicate reports by revision. Provide severity, owner, status, evidence, reason, dependent content and recovery history. Urgent credible text mismatches can be quarantined immediately by authorized staff. Do not wait for weekly triage or auto-replace the text.
