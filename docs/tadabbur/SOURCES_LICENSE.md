# Lawaih Tadabbur & Guide — Sources, Provenance & Rights Register

- **Policy:** Ahl-us-Sunnah wal-Jama'ah, Sunni Hanafi, Maslak-e-Ala Hazrat positive edition register.
- **Default rule:** Unknown rights or missing qualified review = **DENIED / CONTENT_HOLD**. No unapproved edition may silently substitute for an unavailable edition.
- **Machine-readable companion:** `docs/tadabbur/sources-registry.json` (validated by `scripts/verify-surah.mjs`).

## Candidate Ledger (Current Local Sandbox State)

All real religious editions remain in **`CONTENT_HOLD`** inside this local sandbox because owner-signed source files, rights grants, and independent reviewer records are kept outside the repository. Only visibly synthetic, non-religious fixtures are executed in local automated tests (and are rejected in `release` mode).

| ID | Work / Candidate | Category | Rights Evidence Status | Permitted Uses (Default Denied Until Verified) | Decision |
|---|---|---|---|---|---|
| `quran-uthmani-tanzil-v1.1` | Tanzil Quran Text (Uthmani v1.1) | `script` | Conditional verbatim license (`tanzil.net/docs/Text_License`); export options & print comparison pending owner dossier | All `denied` until exact export bytes & attribution verified | `CONTENT_HOLD` |
| `quran-indopak-qul-words` | QUL IndoPak Word-by-Word | `script` | Public license unconfirmed; requires matching owner permission record | All `denied` pending written rights confirmation | `CONTENT_HOLD` |
| `quran-indopak-layout` | QUL IndoPak Layout & Font | `layout` | Layout & font rights require independent confirmation | All `denied` pending font/layout license pin | `CONTENT_HOLD` |
| `trans-ur-kanzul-iman` | Kanz-ul-Iman (Urdu, Imam Ahmad Raza Khan) | `translation` | Tanzil noncommercial notice / Dawat-e-Islami imprint verification required | All `denied` pending edition & permission pin | `CONTENT_HOLD` |
| `trans-en-kanzul-iman` | Kanz-ul-Iman (English) | `translation` | Translator, publisher (e.g. Dawat-e-Islami 2022 2nd ed. requires prior written permission), and exact edition unconfirmed | All `denied` pending translator & written permission | `CONTENT_HOLD` |
| `tafsir-ur-khazain-ul-irfan` | Khazain-ul-Irfan (Sadr-ul-Afazil) | `commentary` | Publisher edition, scan pagination & transcription rights pending | All `denied` pending verified publisher file | `CONTENT_HOLD` |
| `tafsir-ur-sirat-ul-jinan` | Sirat-ul-Jinan (10 vols.) | `commentary` | Complete 10-volume imprint & written permission pending | All `denied` pending publisher confirmation | `CONTENT_HOLD` |
| `tafsir-ar-nasafi` | Tafsir al-Nasafi (Madarik al-Tanzil, QUL 514) | `commentary` | Edition, multi-ayah span verification & terms pending | All `denied` pending verification | `CONTENT_HOLD` |
| `tafsir-ar-baydawi` | Tafsir al-Baydawi (QUL 518) | `commentary` | Edition & terms pending | All `denied` pending verification | `CONTENT_HOLD` |
| `tafsir-en-jalalayn` | English Tafsir al-Jalalayn | `commentary` | Docs URL unresolved; translator & resource unconfirmed | All `denied` | `CONTENT_HOLD` |
| `tafsir-ar-razi` | Tafsir al-Razi (QUL 488) | `commentary` | Future review | All `denied` | `CONTENT_HOLD` |
| `tafsir-ar-ibn-juzayy` | Tafsir Ibn Juzayy (QUL 491) | `commentary` | Future review | All `denied` | `CONTENT_HOLD` |
| `tafsir-ar-qurtubi` | Tafsir al-Qurtubi | `commentary` | Community API edition & passage mapping unverified | All `denied` | `CONTENT_HOLD` |
| `context-asbab-wahidi` | Asbab al-Nuzul (al-Wahidi) | `context` | Exact edition & attribution unverified; never fabricate Shan-e-Nuzul | All `denied` | `CONTENT_HOLD` |
| `context-asbab-suyuti` | Lubab al-Nuqul (al-Suyuti) | `context` | Attribution, completeness & source digest unverified | All `denied` | `CONTENT_HOLD` |
| `glossary-word-meanings` | Word-by-Word Meanings & Roots | `glossary` | Exact Sunni Hanafi reviewed dataset not yet supplied | All `denied` | `CONTENT_HOLD` |
| `recitation-primary` | Cleared Full-Quran Recitation (EveryAyah / Archive) | `recitation` | Specific Qari recording, streaming, offline redistribution & timing permissions pending | All `denied` | `CONTENT_HOLD` |
| `timings-primary` | Word/Ayah Recitation Timings (`quran-align` lead) | `timing` | Independent timing rights & qualified listening review required | All `denied` | `CONTENT_HOLD` |
| `hadith-six-books` | Six Hadith Collections (Bukhari, Muslim, Abu Dawud, Tirmidhi, Nasai, Ibn Majah) | `hadith` | Independent approved edition inventories, Arabic-only comparison, Sunni grading provenance & rights required; no bulk import | All `denied` | `CONTENT_HOLD` |
| `fiqh-bahar-e-shariat` | Bahar-e-Shariat (Vols. 1–3 / Parts 1–20) | `ruling` | Exact volume, part, printed page, scan offset & permission required | All `denied` | `CONTENT_HOLD` |
| `fiqh-fatawa-razawiyya` | Fatawa Razawiyya (30 vols.) | `ruling` | Exact volume, page, imprint & permission required | All `denied` | `CONTENT_HOLD` |
| `fiqh-darulifta-ahlesunnat` | Dar-ul-Ifta Ahlesunnat Written Fatawa | `ruling` | Exact fatwa number, date, wording & publisher permission required | All `denied` | `CONTENT_HOLD` |
| `font-noto-nastaliq-urdu` | Noto Nastaliq Urdu | `font` | Pin exact font file bytes, OFL license & shaping tests | `display` pending pinned file SHA-256 | `CONTENT_HOLD` |

## Private Exclusion Register Policy
- Excluded corpora (Deobandi, Salafi/Wahhabi/Ahl-e-Hadith, Jamaat-e-Islami, modernist, Ahmadi, Shia) are tracked strictly by edition/translator/grader identifier in a private exclusion table (`tadabbur_source_exclusions`), never inferred from personal names or applied to users.
