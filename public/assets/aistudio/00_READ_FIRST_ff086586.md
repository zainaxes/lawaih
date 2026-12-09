# Lawaih Tadabbur & Guide | V4 execution plan

9 December 2026 · Planning handoff · Web, Android and Tauri desktop

**Read START_HERE.md first.** Execute 01 through 06 automatically, then 07 for integrated acceptance. Lawaih is free and ad-free for everyone. The owner reports that verification is complete. Reconcile the supplied records against each artifact and reuse matching approvals. The findings below describe the earlier public-source check and do not override later documented permissions. Each phase must write its evidence into the repository. If you switch agents, transfer the checkout and its phase reports. The original files remain design history. This revision supersedes conflicting implementation assumptions. No live repository, account quota, downloaded corpus, religious approval or deployment was verified in preparing these instructions.

## Owner requirements

Lawaih Tadabbur is a dedicated study area inside Explore. Lawaih Guide is the same closed-book assistant whether opened from a selected ayah or a general question. Guest use, offline study after download, no advertising, no payment, verified Sunni Hanafi sources and a future standalone option are core requirements. Prioritize web and Android. Maintain Tauri compatibility and report each OS separately. iOS is outside this release.

Use the owner’s Ahl-us-Sunnah wal-Jama’ah, Sunni Hanafi, Maslak-e-Ala Hazrat editorial policy. The owner excludes Deobandi, Salafi/Wahhabi/Ahl-e-Hadith, Jamaat-e-Islami, modernist, Ahmadi and Shia source corpora, translations and grading authorities from this curated module. Use a positive edition register vetted by the designated reviewers. Do not infer affiliation from a person's name, auto-classify users or treat a website as universally approved. Keep unrelated legacy app data untouched. A rejected source cannot silently substitute for an unavailable edition. Preserve provenance in the private exclusion register.

The targets are 114 surahs, 6,236 anchors for the chosen convention, two scripts, approved study layers, one complete cleared recitation, six independently inventoried Hadith collections and at least 2,000 distinct reviewed Masail. The 2,000 floor is a planning choice interpreting “thousands.” Record technical, editorial, platform and deployment results independently. Missing material keeps the relevant target open.

## Release decisions

| File | What the agent can prove | What remains unavailable until approved |
|---|---|---|
| 01 | Local migrations, access boundaries, bridge, verifier and synthetic fixtures | Public content, remote writes |
| 02 | Al-Fatihah review workflow, pack signing, correction and restore | Any unapproved edition, full pilot sign-off until required layers pass |
| 03 | Reader, study tools, offline use and host integration in local staging | Public reader until reviewed pilot and platform checks pass |
| 04 | Closed-book lookup and optional intent routing | Independent rulings, unreviewed generated explanations |
| 05 | Reviewed Hanafi answers, separate Hadith evidence and cross-links | Unreviewed cross-source conclusions or claims of consensus |
| 06 | Repeatable expansion, language support, standalone rehearsal | Bulk publication or an automatic launch |

A technical PASS permits the next engineering phase on fixtures. A content HOLD follows the affected edition through every phase. A failed prerequisite permits isolated work only. No phase authorizes production deployment. Keep Lawaih’s existing public behavior unchanged by default. The study module belongs in Explore. Keep it removable through a host bridge. Aim for offline reading after download, with optional online help. Do not train a model on the corpus by default.

## Findings that change the original plan

1. **Preserve the source before computing derivatives.** [Tanzil v1.1](https://tanzil.net/download/) permits verbatim use under [its conditions](https://tanzil.net/docs/Text_License). Preserve attribution, link and notice. Pin export options, exact bytes and an independently reviewed reference digest. Never normalize the display text in place. A checksum generated from a bad import will still match that bad import.
2. **IndoPak evidence check.** [QUL's specific word dataset](https://qul.tarteel.ai/resources/quran-script/indopak-word-by-word) lists JSON and SQLite but its licence is unconfirmed. Use the owner’s matching permissions for the intended uses. Hold distribution only if that evidence is absent or insufficient. Keep the script switch capability and test a synthetic second script. Do not silently substitute a different edition.
3. **Translations have their own terms.** [Tanzil's translation page](https://tanzil.net/trans/) restricts use to noncommercial purposes without further permission. A repository licence does not settle upstream rights. Confirm the English translator, original Urdu work, editor and exact edition separately. No attribution based only on a slug.
4. **Keep evidence and conclusions separate.** A topical Quran match cannot decide the user's example about an injection while fasting. If no reviewed answer covers the facts, show that limitation. A relevant verse can be offered separately as related reading when appropriate. Never infer scholarly consensus from a missing match. The preferred Quran → Hadith → Fiqh order is for presenting relevant evidence. A qualified Sunni Hanafi reviewer must approve the actual relationship and scope.
5. **Remove the obsolete provider lock.** [Groq's shutdown table](https://console.groq.com/docs/deprecations) lists 16 August 2026 for both llama-3.1-8b-instant and llama-3.3-70b-versatile. Inventory existing references without changing unrelated Lawaih features. The suggested replacement for the 8B model is openai/gpt-oss-20b. Treat it as a candidate for evaluation only. Guide must work without it.
6. **Budget by observed demand.** [Groq free limits](https://console.groq.com/docs/rate-limits) list 30 requests/minute, 1,000/day, 8,000 tokens/minute and 200,000/day for that candidate. At 2,000 counted tokens per question and one call, that is at most 100 questions/day and 4/minute before other traffic. This is an illustration, not measured capacity. [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) has 10,000 free neurons/day. [R2](https://developers.cloudflare.com/r2/pricing/) includes 10 GB-month of Standard storage with separate operation limits. Check existing use, backups, database, bandwidth, transcription and CI separately. Default paid overages off in the application. Verify actual provider billing controls.
7. **Corrections need a trusted authority.** [Workers KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/) is eventually consistent. Check active revisions against the authoritative database before returning online evidence. Disconnected devices cannot receive immediate recalls. Show when updates were last checked.
8. **Protect personal questions.** No shared answer cache, raw query analytics or automatic cloud transcription. [Supabase service keys can bypass row security](https://supabase.com/docs/guides/database/postgres/row-level-security). Test access with real restricted roles. A browser origin allowlist is insufficient authorization.

## Candidate register

The linked pages identify leads. They do not establish complete contents, permitted reuse or scholarly approval. For each candidate record the exact edition, rights evidence, reviewer and decision in the repository before use. Scope follows the owner's Sunni Hanafi, Maslak-e-Ala Hazrat requirements. Reject mixed bulk imports. Never endorse an entire platform.

| Candidate | Decision or evidence still needed |
|---|---|
| [Tanzil Uthmani](https://tanzil.net/download/) | Conditional verbatim use. Confirm selected options and print comparison. |
| [QUL IndoPak words](https://qul.tarteel.ai/resources/quran-script/indopak-word-by-word) | Public listing unconfirmed. Match owner permissions before distribution. |
| [IndoPak layout guide](https://qul.tarteel.ai/docs/indopak) | Check layout and font rights separately. |
| [Kristories translation mirror](https://github.com/Kristories/quran) | Trace both files to their original publishers and dates. |
| [Khazain-ul-Irfan scan](https://archive.org/details/KhazainUlIrfan) | Comparison lead only. Verify imprint and pagination. |
| [Dawat-e-Islami combined edition](https://www.dawateislami.net/bookslibrary/ur/al-quran-ul-kareem-kanzul-iman-ma-khazain-ul-irfan) | Publisher page found. Verify scan, edition and transcription rights. |
| [Nasafi](https://qul.tarteel.ai/resources/tafsir/514/docs) | Arabic resource 514. Preserve multi-ayah spans. |
| [Baydawi](https://qul.tarteel.ai/resources/tafsir/518) | Arabic resource 518. Review edition and terms. |
| [English Jalalayn](https://qul.tarteel.ai/resources/tafsir/english-tafsir-al-jalalayn/docs) | Supplied documentation URL did not resolve in this check. Hold until translator and resource are confirmed. |
| [Razi](https://qul.tarteel.ai/resources/tafsir/488) | Resource 488. Future review. |
| [Ibn Juzayy](https://qul.tarteel.ai/resources/tafsir/491) | Resource 491. Future review. |
| [Community tafsir API](https://github.com/spa5k/tafsir_api) | Check Qurtubi and Wahidi individually against editions, language and passage mapping. |
| [Yousuf dataset](https://huggingface.co/datasets/Ahm20/yousuf-tafsir) | Suyuti attribution, completeness and source digest unverified. |
| [Islamic data assets](https://github.com/abdalrhmanreda/islamic-data-assets) | Wahidi file and exact edition unverified. |
| [quran-align](https://github.com/cpfair/quran-align) | Alignment tool. Check rights to timing data independently. |
| [EveryAyah](https://everyayah.com/recitations_ayat.html) | Confirm specific recording, permitted streaming, processing and offline redistribution separately. |
| [Hadith JSON](https://github.com/AhmedBaset/hadith-json) | Check numbering system, provenance, embedded editorial material and rights. |
| [Itqan](https://github.com/R3GENESI5/Itqan) | Concordance lead. Never accept automatic links as religious evidence. |
| [Bahar-e-Shariat vol. 1](https://www.dawateislami.net/bookslibrary/ur/bahar-e-shariat-jild-1) | Publisher page found. Require exact volume, part and page. |
| [BGE-M3](https://developers.cloudflare.com/workers-ai/models/bge-m3/) | Check live output dimension, language performance and charges before enabling. |
| [Noto Nastaliq Urdu](https://fonts.google.com/noto/specimen/Noto+Nastaliq+Urdu) | Pin actual font files, licence and shaping tests. |

Sirat-ul-Jinan, Fatawa Razawiyya, Dar-ul-Ifta Ahlesunnat decisions, word glosses, roots, surah introductions and translations of commentary still need exact source records. No fallback to unapproved translations. Distinguish unavailable, pending review, rejected, and no applicable report.

## Acceptance example

A guest reads 1:5 offline, selects a word, opens its approved meaning and saves a note. A correction refreshes the pack while preserving the note. An unrelated personal question receives no fabricated answer. When online, only currently published material appears. After a withdrawal, online search, deep links, Guide and recommendations all suppress the affected revision. Test this entire journey again in file 06 and at final acceptance.
