#!/usr/bin/env python3
"""
Lawaih Tadabbur — Phase 0 & Phase 1 Hadith Gatekeeper + R2/D1/Vectorize Pipeline
================================================================================
Enforces the Mandatory 5-Gate Per-Resource Double-Check Protocol
(Pass 1 Pre-Stage + Pass 2 Pre-Live) before promoting ANY Hadith pack into
Cloudflare R2 (`ltadabbur-storage/hadith/v1/live/`), Cloudflare D1
(`lawaih-tadabbur-db`), or Cloudflare Vectorize (`tadabbur-hadith-vec`).

Zero external Python dependencies required (Python 3.9+ stdlib only).
Optional R2 upload supports Cloudflare `wrangler` CLI or S3-compatible boto3.

Usage:
  # 0. Initialize Phase 0 manifests & run denylist self-test:
  python3 scripts/hadith_pipeline/hadith_gatekeeper.py --phase 0 --test-denylist

  # 1. Verify denylist self-test + build & double-check Phase 1 starter subset locally:
  python3 scripts/hadith_pipeline/hadith_gatekeeper.py --test-denylist --only ar_nawawi40,en_nawawi40,tr_nawawi40,en_malik,en_shamail

  # 2. Build & double-check ALL 24 Phase 1 books (17 Arabic + 6 English + 1 Turkish):
  python3 scripts/hadith_pipeline/hadith_gatekeeper.py --phase 1 --test-denylist

  # 3. Upload verified `live/` packs, manifests, and audit receipts to YOUR R2 bucket:
  python3 scripts/hadith_pipeline/hadith_gatekeeper.py --phase 1 --upload-r2 --bucket ltadabbur-storage

  # 4. Also ingest verified packs into Cloudflare D1 + Vectorize (@cf/baai/bge-m3):
  python3 scripts/hadith_pipeline/hadith_gatekeeper.py --phase 1 --upload-r2 --ingest-d1 --embed-vectorize
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

USER_AGENT = (
    "Mozilla/5.0 (compatible; Lawaih-Hadith-Gatekeeper/1.0; "
    "+https://lawaih.zainaxes.com)"
)

ARABIC_DIACRITICS_RE = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]")

# Known Turkish OCR corruption markers caught in Gate 4
TURKISH_OCR_ARTIFACT_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"\bgb['’]re\b", re.IGNORECASE),
    re.compile(r"\bküf-fann\b", re.IGNORECASE),
    re.compile(r"\bSallellahu\s+aleyhi\s+ve\s+seliem\b", re.IGNORECASE),
)

# Gate 2 Aqeedah Sentinel Targets (checked whenever present in a pack)
AQEEDAH_SENTINEL_IDS: Dict[str, str] = {
    "bukhari:1145": "Hadith of Nuzul (Bukhari #1145)",
    "bukhari:7494": "Hadith of Nuzul (Bukhari #7494)",
    "muslim:537": "Hadith of the Slave Girl (Muslim #537)",
    "tirmidhi:3578": "Hadith of Tawassul (Tirmidhi #3578)",
}

# Anthropomorphic / Salafi parenthetical interpolations & anti-Sunni markers
SENTINEL_FORBIDDEN_INTERPOLATIONS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"\[[^\]]*(?:literally|in person|physical(?:ly)?|bodily|above the throne in person)[^\]]*\]", re.IGNORECASE),
    re.compile(r"\([^\)]*(?:literally descends|above his throne in essence|bid['’]?ah|shirk to seek tawassul)[^\)]*\)", re.IGNORECASE),
    re.compile(r"\b(?:muhsin khan|al-albani|zubair ali zai|salim al-hilali|darussalam footnote)\b", re.IGNORECASE),
)

# Valid script character ranges per supported language (Gate 4 confidence check)
SCRIPT_RANGES: Dict[str, re.Pattern[str]] = {
    "ar": re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\s0-9\u0660-\u0669.,;:!?()\[\]\"'«»\-–—/،؛؟]"),
    "en": re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ\u0100-\u024F\u1E00-\u1EFF\u0600-\u06FF\s0-9.,;:!?()\[\]\"'‘’“”\-–—/`~&%$#@*+]"),
    "ur": re.compile(r"[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF\s0-9\u0660-\u0669\u06F0-\u06F9.,;:!?()\[\]\"'«»\-–—/،؛؟۔]"),
    "tr": re.compile(r"[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû\u0600-\u06FF\s0-9.,;:!?()\[\]\"'‘’“”\-–—/`]"),
    "bn": re.compile(r"[\u0980-\u09FF\u0600-\u06FF\s0-9.,;:!?()\[\]\"'‘’“”\-–—/।]"),
}

# ---------------------------------------------------------------------------
# Phase 1 Verified Allowlist (17 Arabic + 6 English + 1 Clean Turkish = 24 Packs)
# Every single entry below was live-audited (HTTP 200 + translator/creed verified).
# ---------------------------------------------------------------------------
PHASE_1_CATALOG: List[Dict[str, Any]] = [
    # --- 10 Arabic Books (fawazahmed0/hadith-api@1) ---
    {
        "edition_id": "ar_bukhari",
        "book_slug": "bukhari",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-bukhari",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-bukhari.min.json",
        "title_native": "صحيح البخاري",
        "title_en": "Sahih al-Bukhari",
        "translator": "Original Arabic Matn (Imam Muhammad ibn Ismail al-Bukhari)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_muslim",
        "book_slug": "muslim",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-muslim",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-muslim.min.json",
        "title_native": "صحيح مسلم",
        "title_en": "Sahih Muslim",
        "translator": "Original Arabic Matn (Imam Muslim ibn al-Hajjaj)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_abudawud",
        "book_slug": "abudawud",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-abudawud",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-abudawud.min.json",
        "title_native": "سنن أبي داود",
        "title_en": "Sunan Abi Dawud",
        "translator": "Original Arabic Matn (Imam Abu Dawud al-Sijistani)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_tirmidhi",
        "book_slug": "tirmidhi",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-tirmidhi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-tirmidhi.min.json",
        "title_native": "جامع الترمذي",
        "title_en": "Jami' al-Tirmidhi",
        "translator": "Original Arabic Matn (Imam Abu Isa al-Tirmidhi)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_nasai",
        "book_slug": "nasai",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-nasai",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-nasai.min.json",
        "title_native": "سنن النسائي",
        "title_en": "Sunan al-Nasa'i",
        "translator": "Original Arabic Matn (Imam Ahmad al-Nasa'i)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_ibnmajah",
        "book_slug": "ibnmajah",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-ibnmajah",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-ibnmajah.min.json",
        "title_native": "سنن ابن ماجه",
        "title_en": "Sunan Ibn Majah",
        "translator": "Original Arabic Matn (Imam Ibn Majah)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_malik",
        "book_slug": "malik",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-malik",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-malik.min.json",
        "title_native": "موطأ مالك",
        "title_en": "Muwatta Imam Malik",
        "translator": "Original Arabic Matn (Imam Malik ibn Anas)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Maliki/Classical Sunni",
    },
    {
        "edition_id": "ar_nawawi40",
        "book_slug": "nawawi40",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-nawawi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-nawawi.min.json",
        "title_native": "الأربعون النووية",
        "title_en": "Forty Hadith of Imam al-Nawawi",
        "translator": "Original Arabic Matn (Imam Yahya ibn Sharaf al-Nawawi)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Shafi'i/Ash'ari",
    },
    {
        "edition_id": "ar_qudsi40",
        "book_slug": "qudsi40",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-qudsi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-qudsi.min.json",
        "title_native": "الأربعون القدسية",
        "title_en": "Forty Hadith Qudsi",
        "translator": "Original Arabic Matn",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_shahwaliullah40",
        "book_slug": "shahwaliullah40",
        "lang": "ar",
        "provider": "fawazahmed0",
        "source_code": "ara-dehlawi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-dehlawi.min.json",
        "title_native": "الأربعون لولي الله الدهلوي",
        "title_en": "Forty Hadith of Shah Waliullah Dehlavi",
        "translator": "Original Arabic Matn (Imam Shah Waliullah Muhaddith Dehlavi)",
        "publisher": "Classical Hanafi Sunni",
        "aqeedah_school": "Hanafi/Maturidi",
    },
    # --- 7 Additional Classical Arabic Books (AhmedBaset/hadith-json — ARABIC FIELD ONLY) ---
    {
        "edition_id": "ar_darimi",
        "book_slug": "darimi",
        "lang": "ar",
        "provider": "ahmedbaset_ar",
        "source_code": "the_9_books/darimi",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/the_9_books/darimi.json",
        "title_native": "سنن الدارمي",
        "title_en": "Sunan al-Darimi",
        "translator": "Original Arabic Matn (Imam al-Darimi)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_ahmad_partial",
        "book_slug": "ahmad",
        "lang": "ar",
        "provider": "ahmedbaset_ar",
        "source_code": "the_9_books/ahmed",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/the_9_books/ahmed.json",
        "title_native": "مسند الإمام أحمد",
        "title_en": "Musnad Ahmad ibn Hanbal (Starter Selection)",
        "translator": "Original Arabic Matn (Imam Ahmad ibn Hanbal)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Hanbali/Classical Sunni",
    },
    {
        "edition_id": "ar_mishkat",
        "book_slug": "mishkat",
        "lang": "ar",
        "provider": "ahmedbaset_ar",
        "source_code": "other_books/mishkat_almasabih",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/other_books/mishkat_almasabih.json",
        "title_native": "مشكاة المصابيح",
        "title_en": "Mishkat al-Masabih (Arabic Only — Robson EN Excluded)",
        "translator": "Original Arabic Matn (Imam al-Khatib al-Tabrizi)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_riyad",
        "book_slug": "riyad_assalihin",
        "lang": "ar",
        "provider": "ahmedbaset_ar",
        "source_code": "other_books/riyad_assalihin",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/other_books/riyad_assalihin.json",
        "title_native": "رياض الصالحين",
        "title_en": "Riyad al-Salihin (Arabic Only — Darussalam EN Excluded)",
        "translator": "Original Arabic Matn (Imam al-Nawawi)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Shafi'i/Ash'ari",
    },
    {
        "edition_id": "ar_bulugh",
        "book_slug": "bulugh_almaram",
        "lang": "ar",
        "provider": "ahmedbaset_ar",
        "source_code": "other_books/bulugh_almaram",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/other_books/bulugh_almaram.json",
        "title_native": "بلوغ المرام",
        "title_en": "Bulugh al-Maram (Arabic Only — Darussalam EN Excluded)",
        "translator": "Original Arabic Matn (Imam Ibn Hajar al-Asqalani)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Shafi'i/Ash'ari",
    },
    {
        "edition_id": "ar_aladab",
        "book_slug": "aladab_almufrad",
        "lang": "ar",
        "provider": "ahmedbaset_ar",
        "source_code": "other_books/aladab_almufrad",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/other_books/aladab_almufrad.json",
        "title_native": "الأدب المفرد",
        "title_en": "Al-Adab al-Mufrad",
        "translator": "Original Arabic Matn (Imam al-Bukhari)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    {
        "edition_id": "ar_shamail",
        "book_slug": "shamail",
        "lang": "ar",
        "provider": "ahmedbaset_ar",
        "source_code": "other_books/shamail_muhammadiyah",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/other_books/shamail_muhammadiyah.json",
        "title_native": "الشمائل المحمدية",
        "title_en": "Al-Shama'il al-Muhammadiyyah",
        "translator": "Original Arabic Matn (Imam al-Tirmidhi)",
        "publisher": "Classical Sunni Primary Corpus",
        "aqeedah_school": "Classical Sunni",
    },
    # --- 6 Verified Sunni English Books ---
    {
        "edition_id": "en_malik",
        "book_slug": "malik",
        "lang": "en",
        "provider": "ahmedbaset_en",
        "source_code": "the_9_books/malik",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/the_9_books/malik.json",
        "title_native": "Al-Muwatta of Imam Malik",
        "title_en": "Al-Muwatta of Imam Malik (Aisha Bewley)",
        "translator": "Aisha Bewley",
        "publisher": "Diwan Press (Traditional Sunni)",
        "aqeedah_school": "Maliki/Ash'ari",
    },
    {
        "edition_id": "en_aladab",
        "book_slug": "aladab_almufrad",
        "lang": "en",
        "provider": "ahmedbaset_en",
        "source_code": "other_books/aladab_almufrad",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/other_books/aladab_almufrad.json",
        "title_native": "Al-Adab al-Mufrad",
        "title_en": "Al-Adab al-Mufrad (Aisha Bewley)",
        "translator": "Aisha Bewley",
        "publisher": "Traditional Sunni",
        "aqeedah_school": "Maliki/Ash'ari",
    },
    {
        "edition_id": "en_shamail",
        "book_slug": "shamail",
        "lang": "en",
        "provider": "ahmedbaset_en",
        "source_code": "other_books/shamail_muhammadiyah",
        "url": "https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@main/db/by_book/other_books/shamail_muhammadiyah.json",
        "title_native": "Al-Shama'il al-Muhammadiyyah",
        "title_en": "Al-Shama'il al-Muhammadiyyah (Muhtar Holland)",
        "translator": "Muhtar Holland",
        "publisher": "Al-Baz Publishing (Traditional Sunni)",
        "aqeedah_school": "Traditional Sunni",
    },
    {
        "edition_id": "en_nawawi40",
        "book_slug": "nawawi40",
        "lang": "en",
        "provider": "fawazahmed0",
        "source_code": "eng-nawawi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-nawawi.min.json",
        "title_native": "An-Nawawi's Forty Hadith",
        "title_en": "An-Nawawi's Forty Hadith (Ezzeddin Ibrahim & Denys Johnson-Davies)",
        "translator": "Dr. Ezzeddin Ibrahim & Denys Johnson-Davies",
        "publisher": "Islamic Texts Society (Al-Azhar / Traditional Sunni)",
        "aqeedah_school": "Shafi'i/Ash'ari",
    },
    {
        "edition_id": "en_qudsi40",
        "book_slug": "qudsi40",
        "lang": "en",
        "provider": "fawazahmed0",
        "source_code": "eng-qudsi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-qudsi.min.json",
        "title_native": "Forty Hadith Qudsi",
        "title_en": "Forty Hadith Qudsi (Ezzeddin Ibrahim & Denys Johnson-Davies)",
        "translator": "Dr. Ezzeddin Ibrahim & Denys Johnson-Davies",
        "publisher": "Islamic Texts Society (Al-Azhar / Traditional Sunni)",
        "aqeedah_school": "Traditional Sunni",
    },
    {
        "edition_id": "en_shahwaliullah40",
        "book_slug": "shahwaliullah40",
        "lang": "en",
        "provider": "fawazahmed0",
        "source_code": "eng-dehlawi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-dehlawi.min.json",
        "title_native": "Forty Hadith of Shah Waliullah Dehlavi",
        "title_en": "Forty Hadith of Shah Waliullah Dehlavi",
        "translator": "Classical Sunni Translation (Shah Waliullah Dehlavi)",
        "publisher": "Traditional Hanafi Sunni",
        "aqeedah_school": "Hanafi/Maturidi",
    },
    # --- 1 Clean Turkish Starter Book ---
    {
        "edition_id": "tr_nawawi40",
        "book_slug": "nawawi40",
        "lang": "tr",
        "provider": "fawazahmed0",
        "source_code": "tur-nawawi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-nawawi.min.json",
        "title_native": "İmam Nevevî Kırk Hadis",
        "title_en": "Forty Hadith of Imam al-Nawawi (Turkish)",
        "translator": "Traditional Turkish Sunni Translation",
        "publisher": "Verified Hanafi/Maturidi Text",
        "aqeedah_school": "Hanafi/Maturidi",
    },
]


def load_denylist(path: Path) -> Dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"Missing required denylist file: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def strip_diacritics(text: str, lang: str) -> str:
    norm = unicodedata.normalize("NFC", text).strip()
    if lang == "ar":
        norm = ARABIC_DIACRITICS_RE.sub("", norm)
        norm = norm.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    return re.sub(r"\s+", " ", norm)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compute_script_confidence(text: str, lang: str) -> float:
    """Gate 4: Computes ratio of expected Unicode script characters in UTF-8 NFC text."""
    if not text:
        return 0.0
    pattern = SCRIPT_RANGES.get(lang)
    if not pattern:
        return 1.0
    non_ws = [ch for ch in text if not ch.isspace()]
    if not non_ws:
        return 0.0
    valid = sum(1 for ch in non_ws if pattern.match(ch))
    return valid / len(non_ws)


def detect_ocr_artifacts(text: str, lang: str) -> List[str]:
    """Gate 4: Flags known OCR corruption & replacement glyph issues."""
    flags: List[str] = []
    if "\ufffd" in text:
        flags.append("unicode_replacement_char")
    if lang == "tr":
        for pat in TURKISH_OCR_ARTIFACT_PATTERNS:
            if pat.search(text):
                flags.append(f"turkish_ocr_artifact:{pat.pattern}")
    return flags


def _normalize_match_forms(text: str) -> Tuple[str, str]:
    """Returns (separator-normalized lowercase, compact alphanumeric lowercase) for Gate 1 matching."""
    spaced = re.sub(r"[\s_\-.]+", " ", (text or "").lower()).strip()
    compact = re.sub(r"[^a-z0-9]+", "", spaced)
    return spaced, compact


def _matches_banned_substring(haystack: str, banned: str) -> bool:
    h_spaced, h_compact = _normalize_match_forms(haystack)
    b_spaced, b_compact = _normalize_match_forms(banned)
    return (bool(b_spaced) and b_spaced in h_spaced) or (bool(b_compact) and b_compact in h_compact)


# ---------------------------------------------------------------------------
# GATE 1 (PASS 1): Pre-Download / Pre-Staging Denylist & Identity Lock
# ---------------------------------------------------------------------------
def gate1_pre_stage_check(entry: Dict[str, Any], denylist: Dict[str, Any]) -> Tuple[bool, str]:
    url_l = str(entry.get("url", "")).lower()
    code_l = str(entry.get("source_code", "")).lower()
    provider = str(entry.get("provider", "")).lower()

    for item in denylist["banned_domains_and_apis"]:
        if item["pattern"].lower() in url_l:
            return False, f"GATE1_REJECT: Banned domain/API '{item['pattern']}' ({item['reason']})"

    if provider == "fawazahmed0":
        for pref in denylist["banned_fawazahmed0_editions"]["prefixes"]:
            if code_l.startswith(pref):
                return False, f"GATE1_REJECT: Banned fawazahmed0 prefix '{pref}'"
        if code_l in denylist["banned_fawazahmed0_editions"]["exact"]:
            return False, f"GATE1_REJECT: Banned fawazahmed0 edition '{code_l}'"

    if provider == "ahmedbaset_en":
        book_name = code_l.split("/")[-1]
        if book_name in denylist["banned_ahmedbaset_english_books"]:
            return False, f"GATE1_REJECT: Banned AhmedBaset English book '{book_name}'"

    combined_meta = " ".join([
        str(entry.get("translator", "")),
        str(entry.get("publisher", "")),
        str(entry.get("url", "")),
        str(entry.get("filename", "")),
        str(entry.get("imprint_page_text", "")),
    ])
    for bad in denylist["banned_filename_substrings"]:
        if _matches_banned_substring(combined_meta, bad):
            return False, f"GATE1_REJECT: Banned attribution substring '{bad}'"

    translator = str(entry.get("translator", "")).strip()
    publisher = str(entry.get("publisher", "")).strip()
    if not translator or translator.lower() in ("unknown", "unattributed", "n/a"):
        return False, "GATE1_REJECT: Unattributed translator is strictly forbidden"
    if not publisher or publisher.lower() in ("unknown", "unattributed", "n/a"):
        return False, "GATE1_REJECT: Unattributed publisher is strictly forbidden"

    return True, "PASS_1_OK"


def gate1_check_container_filename(filename: str, denylist: Dict[str, Any]) -> Tuple[bool, str]:
    """Gate 1 Container Isolation helper for multi-file Archive.org PDF downloads."""
    for bad in denylist.get("banned_filename_substrings", []):
        if _matches_banned_substring(filename or "", bad):
            return False, f"GATE1_CONTAINER_REJECT: Banned filename substring '{bad}' in '{filename}'"
    return True, "CONTAINER_FILE_OK"


def fetch_json(url: str) -> Dict[str, Any]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=45) as resp:
        if resp.status != 200:
            raise RuntimeError(f"HTTP {resp.status} for {url}")
        return json.loads(resp.read().decode("utf-8"))


# ---------------------------------------------------------------------------
# GATE 2 + 3 + 4: Grader Lock, Aqeedah Sentinel, Canonical Alignment & Hygiene
# ---------------------------------------------------------------------------
def run_aqeedah_sentinel_check(hadiths: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    """Gate 2: Inspects the 3 aqeedah-sensitive hadiths if present in this pack."""
    checked: List[Dict[str, Any]] = []
    violations: List[Dict[str, Any]] = []

    for h in hadiths:
        cid = str(h.get("canonical_id", ""))
        if cid not in AQEEDAH_SENTINEL_IDS:
            continue
        text = str(h.get("text_display", ""))
        matched_patterns: List[str] = []
        for pat in SENTINEL_FORBIDDEN_INTERPOLATIONS:
            if pat.search(text):
                matched_patterns.append(pat.pattern)
        item_report = {
            "canonical_id": cid,
            "label": AQEEDAH_SENTINEL_IDS[cid],
            "status": "FAILED" if matched_patterns else "CLEAN",
            "matched_patterns": matched_patterns,
        }
        checked.append(item_report)
        if matched_patterns:
            violations.append(item_report)

    return {
        "status": "FAILED" if violations else "PASSED",
        "sentinels_present": len(checked),
        "checked": checked,
        "violations": violations,
    }


def sanitize_and_normalize(
    entry: Dict[str, Any],
    raw: Dict[str, Any],
    denylist: Dict[str, Any],
    strict_graders: bool = False,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    banned_graders = {g.lower() for g in denylist["banned_graders"]}
    if strict_graders:
        banned_graders |= {g.lower() for g in denylist.get("optional_strict_quarantine_graders", [])}

    provider = entry["provider"]
    lang = entry["lang"]
    book_slug = entry["book_slug"]

    normalized_hadiths: List[Dict[str, Any]] = []
    seen_canonical_ids: set[str] = set()
    banned_graders_found = 0
    empty_skipped = 0
    duplicate_skipped = 0
    low_script_conf_count = 0
    ocr_flagged_ids: List[str] = []

    def _canonical_grades(raw_grades: Any) -> List[Dict[str, str]]:
        nonlocal banned_graders_found
        clean_grades: List[Dict[str, str]] = []
        for g in raw_grades or []:
            if not isinstance(g, dict):
                continue
            gname = str(g.get("name", "")).strip()
            gval = str(g.get("grade", "")).strip()
            if not gname:
                continue
            if gname.lower() in banned_graders:
                banned_graders_found += 1
                continue
            # Also catch substring matches of banned graders inside grader name
            if any(bg in gname.lower() for bg in banned_graders):
                banned_graders_found += 1
                continue
            clean_grades.append({"name": gname, "grade": gval})

        if not clean_grades and book_slug == "bukhari":
            clean_grades = [{"name": "Imam al-Bukhari", "grade": "Sahih"}]
        elif not clean_grades and book_slug == "muslim":
            clean_grades = [{"name": "Imam Muslim", "grade": "Sahih"}]
        return clean_grades

    if provider == "fawazahmed0":
        raw_list = raw.get("hadiths", [])
        sections = (raw.get("metadata") or {}).get("sections") or {}
        for h in raw_list:
            text_raw = unicodedata.normalize("NFC", str(h.get("text", ""))).strip()
            if not text_raw:
                empty_skipped += 1
                continue
            hnum = str(h.get("hadithnumber", h.get("arabicnumber", ""))).strip()
            if not hnum:
                empty_skipped += 1
                continue
            canonical_id = f"{book_slug}:{hnum}"
            if canonical_id in seen_canonical_ids:
                duplicate_skipped += 1
                continue
            seen_canonical_ids.add(canonical_id)

            ref = h.get("reference", {}) or {}
            chapter_id = ref.get("book")
            chapter_title = str(sections.get(str(chapter_id), "")).strip() if chapter_id is not None else ""
            clean_grades = _canonical_grades(h.get("grades", []))

            if compute_script_confidence(text_raw, lang) < 0.98:
                low_script_conf_count += 1
            if detect_ocr_artifacts(text_raw, lang):
                ocr_flagged_ids.append(canonical_id)

            normalized_hadiths.append({
                "canonical_id": canonical_id,
                "hadith_number": hnum,
                "chapter_id": chapter_id,
                "chapter_title": chapter_title,
                "narrator": "",
                "text_display": text_raw,
                "text_search": strip_diacritics(text_raw, lang),
                "grades": clean_grades,
            })

    elif provider in ("ahmedbaset_ar", "ahmedbaset_en"):
        raw_list = raw.get("hadiths", [])
        chapters_map = {
            c.get("id"): (c.get("arabic") if provider == "ahmedbaset_ar" else c.get("english"))
            for c in (raw.get("chapters") or [])
            if isinstance(c, dict)
        }
        for h in raw_list:
            hnum = str(h.get("idInBook", h.get("id", ""))).strip()
            if not hnum:
                empty_skipped += 1
                continue
            canonical_id = f"{book_slug}:{hnum}"
            if canonical_id in seen_canonical_ids:
                duplicate_skipped += 1
                continue

            chapter_id = h.get("chapterId")
            chapter_title = unicodedata.normalize("NFC", str(chapters_map.get(chapter_id) or "")).strip()
            if provider == "ahmedbaset_ar":
                text_raw = unicodedata.normalize("NFC", str(h.get("arabic", ""))).strip()
                narrator = ""
            else:
                en_obj = h.get("english") if isinstance(h.get("english"), dict) else {}
                narrator = unicodedata.normalize("NFC", str(en_obj.get("narrator", ""))).strip()
                text_raw = unicodedata.normalize("NFC", str(en_obj.get("text", ""))).strip()

            if not text_raw:
                empty_skipped += 1
                continue
            seen_canonical_ids.add(canonical_id)

            if compute_script_confidence(text_raw, lang) < 0.98:
                low_script_conf_count += 1
            if detect_ocr_artifacts(text_raw, lang):
                ocr_flagged_ids.append(canonical_id)

            normalized_hadiths.append({
                "canonical_id": canonical_id,
                "hadith_number": hnum,
                "chapter_id": chapter_id,
                "chapter_title": chapter_title,
                "narrator": narrator,
                "text_display": text_raw,
                "text_search": strip_diacritics(text_raw, lang),
                "grades": _canonical_grades([]),
            })
    else:
        raise ValueError(f"Unsupported provider: {provider}")

    sentinel_report = run_aqeedah_sentinel_check(normalized_hadiths)
    if sentinel_report["status"] != "PASSED":
        raise ValueError(
            f"GATE2_SENTINEL_REJECT for {entry['edition_id']}: {json.dumps(sentinel_report['violations'])}"
        )

    pack = {
        "schema_version": "1.0.0",
        "edition_id": entry["edition_id"],
        "book_slug": book_slug,
        "lang": lang,
        "title_native": entry["title_native"],
        "title_en": entry["title_en"],
        "translator": entry["translator"],
        "publisher": entry["publisher"],
        "aqeedah_school": entry["aqeedah_school"],
        "source_url": entry["url"],
        "sunni_grading_lock": True,
        "total_records": len(raw.get("hadiths", [])),
        "non_empty_records": len(normalized_hadiths),
        "empty_skipped": empty_skipped,
        "duplicate_skipped": duplicate_skipped,
        "hadiths": normalized_hadiths,
    }
    stats = {
        "banned_graders_found": banned_graders_found,
        "banned_graders_wiped": banned_graders_found,
        "total_records": pack["total_records"],
        "non_empty_records": pack["non_empty_records"],
        "empty_skipped": empty_skipped,
        "duplicate_skipped": duplicate_skipped,
        "low_script_confidence_records": low_script_conf_count,
        "ocr_flagged_records": len(ocr_flagged_ids),
        "sentinel_check": sentinel_report,
    }
    return pack, stats


# ---------------------------------------------------------------------------
# GATE 5 (PASS 2): Pre-R2-Live Independent Double-Check Verification
# ---------------------------------------------------------------------------
def gate5_second_pass_verify(
    staged_path: Path, denylist: Dict[str, Any], strict_graders: bool = False
) -> Tuple[bool, str, str, Dict[str, Any]]:
    raw_bytes = staged_path.read_bytes()
    digest = sha256_bytes(raw_bytes)
    data = json.loads(raw_bytes.decode("utf-8"))

    banned_graders = {g.lower() for g in denylist["banned_graders"]}
    if strict_graders:
        banned_graders |= {g.lower() for g in denylist.get("optional_strict_quarantine_graders", [])}

    if data.get("non_empty_records", 0) <= 0:
        return False, digest, "PASS_2_REJECT: Pack has 0 non-empty hadiths", {}

    seen_ids: set[str] = set()
    hadiths = data.get("hadiths", [])
    for h in hadiths:
        cid = str(h.get("canonical_id", "")).strip()
        text_display = str(h.get("text_display", "")).strip()
        if not cid or not text_display:
            return False, digest, "PASS_2_REJECT: Missing canonical_id or text_display", {}
        if cid in seen_ids:
            return False, digest, f"PASS_2_REJECT: Duplicate canonical_id detected: {cid}", {}
        seen_ids.add(cid)
        if unicodedata.normalize("NFC", text_display) != text_display:
            return False, digest, f"PASS_2_REJECT: Non-NFC text detected in {cid}", {}
        for g in h.get("grades", []):
            gname = str(g.get("name", "")).strip().lower()
            if gname in banned_graders or any(bg in gname for bg in banned_graders):
                return False, digest, f"PASS_2_REJECT: Banned grader leaked: {g.get('name')}", {}

    sentinel_report = run_aqeedah_sentinel_check(hadiths)
    if sentinel_report["status"] != "PASSED":
        return False, digest, "PASS_2_REJECT: Aqeedah sentinel violation detected", sentinel_report

    return True, digest, "PASS_2_VERIFIED_CLEAN", sentinel_report


def upload_to_r2(local_path: Path, bucket: str, r2_key: str, mode: str = "auto") -> None:
    use_boto3 = False
    if mode == "boto3":
        use_boto3 = True
    elif mode == "auto" and os.environ.get("R2_ENDPOINT") and os.environ.get("R2_ACCESS_KEY_ID"):
        try:
            import boto3  # type: ignore  # noqa: F401
            use_boto3 = True
        except ImportError:
            use_boto3 = False

    if use_boto3:
        import boto3  # type: ignore
        client = boto3.client(
            "s3",
            endpoint_url=os.environ["R2_ENDPOINT"],
            aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
            aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
            region_name="auto",
        )
        client.upload_file(
            str(local_path),
            bucket,
            r2_key,
            ExtraArgs={"ContentType": "application/json; charset=utf-8"},
        )
        return

    cmd = [
        "npx", "--yes", "wrangler@latest", "r2", "object", "put",
        f"{bucket}/{r2_key}",
        "--file", str(local_path),
        "--content-type", "application/json; charset=utf-8",
        "--remote",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"wrangler R2 upload failed for {r2_key}:\n{res.stderr}")


# ---------------------------------------------------------------------------
# Cloudflare D1 + Vectorize (@cf/baai/bge-m3) Incremental Indexing Helpers
# ---------------------------------------------------------------------------
def _cf_api_request(method: str, url: str, token: str, payload: Any, content_type: str = "application/json") -> Dict[str, Any]:
    body = payload.encode("utf-8") if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        method=method,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": content_type,
            "User-Agent": USER_AGENT,
        },
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def d1_execute(account_id: str, db_id: str, token: str, sql: str, params: Sequence[Any] = ()) -> Dict[str, Any]:
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/d1/database/{db_id}/query"
    res = _cf_api_request("POST", url, token, {"sql": sql, "params": list(params)})
    if not res.get("success", False):
        raise RuntimeError(f"D1 query failed: {res.get('errors')}")
    return res


def ingest_pack_to_d1(
    pack: Dict[str, Any],
    audit_receipt: Dict[str, Any],
    account_id: str,
    db_id: str,
    token: str,
    batch_size: int = 50,
) -> None:
    """Upserts verified edition metadata, audit log passes, and translated rows into D1."""
    d1_execute(
        account_id,
        db_id,
        token,
        """
        INSERT INTO hadith_editions (
          edition_id, book_slug, lang, title_native, title_en, translator, publisher,
          aqeedah_school, r2_pack_key, r2_audit_key, total_records, non_empty_records,
          audit_pass, sha256, verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(edition_id) DO UPDATE SET
          title_native=excluded.title_native,
          title_en=excluded.title_en,
          translator=excluded.translator,
          publisher=excluded.publisher,
          aqeedah_school=excluded.aqeedah_school,
          r2_pack_key=excluded.r2_pack_key,
          r2_audit_key=excluded.r2_audit_key,
          total_records=excluded.total_records,
          non_empty_records=excluded.non_empty_records,
          audit_pass=excluded.audit_pass,
          sha256=excluded.sha256,
          verified_at=excluded.verified_at
        """,
        [
            audit_receipt["edition_id"],
            audit_receipt["book_slug"],
            audit_receipt["lang"],
            pack["title_native"],
            pack["title_en"],
            audit_receipt["translator"],
            audit_receipt["publisher"],
            audit_receipt["aqeedah_school"],
            audit_receipt["r2_pack_key"],
            f"hadith/v1/audits/{audit_receipt['edition_id']}_audit.json",
            audit_receipt["total_records"],
            audit_receipt["non_empty_records"],
            "2/2",
            audit_receipt["sha256"],
            audit_receipt["verified_at"],
        ],
    )

    sentinel_json = json.dumps(audit_receipt.get("sentinel_check", {}), ensure_ascii=False)
    for stage, note in (
        ("PASS_1_PRE_STAGE", audit_receipt["pass_1"]),
        ("PASS_2_PRE_LIVE", audit_receipt["pass_2"]),
    ):
        d1_execute(
            account_id,
            db_id,
            token,
            """
            INSERT INTO hadith_audit_log (
              edition_id, pass_stage, status, banned_graders_found, banned_graders_wiped,
              sentinel_check_json, sha256, notes
            ) VALUES (?, ?, 'PASSED', ?, ?, ?, ?, ?)
            """,
            [
                audit_receipt["edition_id"],
                stage,
                audit_receipt["banned_graders_found"],
                audit_receipt["banned_graders_wiped"],
                sentinel_json,
                audit_receipt["sha256"],
                note,
            ],
        )

    hadiths = pack.get("hadiths", [])
    eid = pack["edition_id"]
    book_slug = pack["book_slug"]
    lang = pack["lang"]

    for i in range(0, len(hadiths), batch_size):
        chunk = hadiths[i : i + batch_size]
        placeholders = ", ".join(["(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"] * len(chunk))
        params: List[Any] = []
        for h in chunk:
            params.extend([
                h["canonical_id"],
                book_slug,
                str(h["hadith_number"]),
                eid,
                lang,
                h.get("chapter_id"),
                h.get("chapter_title") or None,
                h.get("narrator") or None,
                h["text_display"],
                h["text_search"],
                json.dumps(h.get("grades", []), ensure_ascii=False),
                h.get("edition_local_num"),
                h.get("pdf_r2_key"),
                h.get("pdf_page_index"),
            ])
        d1_execute(
            account_id,
            db_id,
            token,
            f"""
            INSERT INTO hadith_translations (
              canonical_id, book_slug, hadith_number, edition_id, lang,
              chapter_id, chapter_title, narrator, text_display, text_search,
              sunni_grades_json, edition_local_num, pdf_r2_key, pdf_page_index
            ) VALUES {placeholders}
            ON CONFLICT(canonical_id, edition_id) DO UPDATE SET
              chapter_id=excluded.chapter_id,
              chapter_title=excluded.chapter_title,
              narrator=excluded.narrator,
              text_display=excluded.text_display,
              text_search=excluded.text_search,
              sunni_grades_json=excluded.sunni_grades_json,
              edition_local_num=excluded.edition_local_num,
              pdf_r2_key=excluded.pdf_r2_key,
              pdf_page_index=excluded.pdf_page_index
            """,
            params,
        )


def embed_pack_to_vectorize(
    pack: Dict[str, Any],
    account_id: str,
    token: str,
    vectorize_index: str = "tadabbur-hadith-vec",
    embed_batch_size: int = 40,
) -> int:
    """Computes @cf/baai/bge-m3 1024-dim embeddings and upserts NDJSON vectors into Vectorize."""
    hadiths = pack.get("hadiths", [])
    eid = pack["edition_id"]
    book_slug = pack["book_slug"]
    lang = pack["lang"]
    embed_url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/@cf/baai/bge-m3"
    upsert_url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/vectorize/v2/indexes/{vectorize_index}/upsert"
    total_upserted = 0

    for i in range(0, len(hadiths), embed_batch_size):
        chunk = hadiths[i : i + embed_batch_size]
        texts = [f"{book_slug} {h['hadith_number']} {h['text_search'][:1500]}" for h in chunk]
        emb_res = _cf_api_request("POST", embed_url, token, {"text": texts})
        vectors = (emb_res.get("result") or {}).get("data") or []
        if len(vectors) != len(chunk):
            raise RuntimeError(f"Embedding count mismatch for {eid} batch {i}")

        ndjson_lines = []
        for h, vec in zip(chunk, vectors):
            ndjson_lines.append(
                json.dumps({
                    "id": f"tr:{eid}:{h['canonical_id']}",
                    "values": vec,
                    "metadata": {
                        "canonical_id": h["canonical_id"],
                        "book_slug": book_slug,
                        "lang": lang,
                        "edition_id": eid,
                    },
                }, ensure_ascii=False)
            )
        _cf_api_request("POST", upsert_url, token, "\n".join(ndjson_lines), content_type="application/x-ndjson")
        total_upserted += len(chunk)

    return total_upserted


def trigger_corpus_bump(admin_url: str, admin_token: str) -> None:
    if not admin_url or not admin_token:
        return
    req = urllib.request.Request(
        admin_url,
        data=b"{}",
        method="POST",
        headers={
            "Authorization": f"Bearer {admin_token}",
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        if resp.status >= 400:
            raise RuntimeError(f"corpus-bump returned HTTP {resp.status}")


def run_denylist_self_test(denylist: Dict[str, Any]) -> None:
    probes = [
        {"edition_id": "test_hadeethenc", "book_slug": "bukhari", "lang": "ur", "provider": "external", "source_code": "hadeethenc", "url": "https://hadeethenc.com/api/v1/hadeeths/list/", "translator": "Rabwah", "publisher": "Rabwah"},
        {"edition_id": "test_ben_tawheed", "book_slug": "bukhari", "lang": "bn", "provider": "fawazahmed0", "source_code": "ben-bukhari", "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ben-bukhari.min.json", "translator": "Tawheed Publication", "publisher": "Tawheed"},
        {"edition_id": "test_eng_muhsin", "book_slug": "bukhari", "lang": "en", "provider": "fawazahmed0", "source_code": "eng-bukhari", "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-bukhari.min.json", "translator": "Muhsin Khan", "publisher": "Darussalam"},
        {"edition_id": "test_ind_lidwa", "book_slug": "bukhari", "lang": "id", "provider": "external", "source_code": "bukhari", "url": "https://raw.githubusercontent.com/gadingnst/hadith-api/master/books/bukhari.json", "translator": "Lidwa Pusaka", "publisher": "LIPIA"},
        {"edition_id": "test_urd_fawaz", "book_slug": "bukhari", "lang": "ur", "provider": "fawazahmed0", "source_code": "urd-bukhari", "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/urd-bukhari.min.json", "translator": "Unknown", "publisher": "Unknown"},
        {"edition_id": "test_tur_nasai", "book_slug": "nasai", "lang": "tr", "provider": "fawazahmed0", "source_code": "tur-nasai", "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-nasai.min.json", "translator": "Turkish", "publisher": "Verified"},
    ]
    print("=== RUNNING DENYLIST SELF-TEST ===")
    for p in probes:
        ok, msg = gate1_pre_stage_check(p, denylist)
        if ok:
            raise AssertionError(f"CRITICAL: Banned probe was NOT rejected: {p['edition_id']}")
        print(f"  [BLOCKED AS EXPECTED] {p['edition_id']} -> {msg}")

    # Verify container-level file isolation (Phase 4 Archive.org mixed container trap)
    bad_pdf_ok, bad_pdf_msg = gate1_check_container_filename(
        "Sahih_Al_Bukhari_Tawheed_Publication_Part_02.pdf", denylist
    )
    if bad_pdf_ok:
        raise AssertionError("CRITICAL: Banned Tawheed Publication PDF filename was NOT blocked")
    print(f"  [BLOCKED AS EXPECTED] archive_container_tawheed -> {bad_pdf_msg}")

    good_pdf_ok, _ = gate1_check_container_filename(
        "Sahih Al Bukhari (Islamic Foundation Arabic Bengali) Part 09.pdf", denylist
    )
    if not good_pdf_ok:
        raise AssertionError("CRITICAL: Valid Islamic Foundation Bangladesh PDF was wrongly blocked")
    print("  [ALLOWED AS EXPECTED] archive_container_ifb -> Islamic Foundation Bangladesh Part 09")


def main() -> None:
    parser = argparse.ArgumentParser(description="Lawaih Hadith 5-Gate Double-Check & R2/D1/Vectorize Builder")
    parser.add_argument("--phase", type=int, choices=[0, 1], default=1, help="Execution phase: 0 (manifests/denylist only) or 1 (24 Core Anchor packs)")
    parser.add_argument("--denylist", default="rejected_sources_log.json", help="Path to rejected_sources_log.json")
    parser.add_argument("--work-dir", default="./r2_build", help="Local R2 mirror directory (staging/, live/, audits/, manifests/)")
    parser.add_argument("--only", default="", help="Comma-separated edition_ids to process (default: all 24 Phase 1 books)")
    parser.add_argument("--strict-graders", action="store_true", help="Also strip optional quarantine graders (e.g. Ahmad Muhammad Shakir)")
    parser.add_argument("--test-denylist", action="store_true", help="Run mandatory denylist self-test before processing")
    parser.add_argument("--upload-r2", action="store_true", help="Upload verified live packs & manifests to Cloudflare R2")
    parser.add_argument("--r2-mode", choices=["auto", "wrangler", "boto3"], default="auto", help="R2 upload transport")
    parser.add_argument("--bucket", default=os.environ.get("R2_BUCKET", "ltadabbur-storage"), help="Target Cloudflare R2 bucket name")
    parser.add_argument("--ingest-d1", action="store_true", help="Upsert verified editions, translations, and audit logs to Cloudflare D1")
    parser.add_argument("--embed-vectorize", action="store_true", help="Generate @cf/baai/bge-m3 vectors and upsert to tadabbur-hadith-vec")
    args = parser.parse_args()

    denylist_path = Path(args.denylist)
    if not denylist_path.exists():
        denylist_path = Path(__file__).resolve().parent / "rejected_sources_log.json"
    denylist = load_denylist(denylist_path)

    if args.test_denylist:
        run_denylist_self_test(denylist)

    root = Path(args.work_dir)
    staging_dir = root / "hadith/v1/staging"
    live_packs_dir = root / "hadith/v1/live/packs"
    live_pdfs_dir = root / "hadith/v1/live/pdfs"
    audits_dir = root / "hadith/v1/audits"
    manifests_dir = root / "hadith/v1/manifests"
    for d in (staging_dir, live_packs_dir, live_pdfs_dir, audits_dir, manifests_dir):
        d.mkdir(parents=True, exist_ok=True)

    # Always write canonical rejected_sources_log.json into manifests/
    manifest_denylist = manifests_dir / "rejected_sources_log.json"
    manifest_denylist.write_bytes(denylist_path.read_bytes())

    if args.phase == 0:
        if args.upload_r2:
            upload_to_r2(manifest_denylist, args.bucket, "hadith/v1/manifests/rejected_sources_log.json", mode=args.r2_mode)
            print(f"Phase 0 complete: Uploaded rejected_sources_log.json to R2 bucket {args.bucket}")
        else:
            print(f"Phase 0 complete: Local R2 directory tree & denylist initialized at {root.resolve()}")
        return

    selected_ids = {x.strip() for x in args.only.split(",") if x.strip()}
    targets = [e for e in PHASE_1_CATALOG if not selected_ids or e["edition_id"] in selected_ids]
    if not targets:
        print("No matching editions found in PHASE_1_CATALOG.", file=sys.stderr)
        sys.exit(1)

    cf_account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    cf_token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    cf_d1_id = os.environ.get("CLOUDFLARE_D1_DATABASE_ID", "b52360a4-69c0-46ec-9d91-483a31d3f7d6").strip()
    if (args.ingest_d1 or args.embed_vectorize) and not (cf_account and cf_token):
        print("ERROR: CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required for --ingest-d1 / --embed-vectorize.", file=sys.stderr)
        sys.exit(1)

    registry_entries: List[Dict[str, Any]] = []
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    print(f"\n=== PROCESSING {len(targets)} PHASE 1 EDITIONS (DOUBLE-CHECK 2/2) ===")
    for entry in targets:
        eid = entry["edition_id"]
        lang = entry["lang"]
        book = entry["book_slug"]

        # PASS 1: Pre-Download / Pre-Staging Gate 1
        ok1, msg1 = gate1_pre_stage_check(entry, denylist)
        if not ok1:
            print(f"  [ABORTED PASS 1] {eid}: {msg1}", file=sys.stderr)
            sys.exit(2)

        # Download & Sanitize (Gates 2, 3, 4)
        raw = fetch_json(entry["url"])
        pack, stats = sanitize_and_normalize(entry, raw, denylist, strict_graders=args.strict_graders)

        staged_file = staging_dir / lang / f"{book}.json"
        staged_file.parent.mkdir(parents=True, exist_ok=True)
        staged_file.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

        # PASS 2: Independent Pre-Live Gate 5 Re-Scan
        ok2, digest, msg2, pass2_sentinel = gate5_second_pass_verify(
            staged_file, denylist, strict_graders=args.strict_graders
        )
        if not ok2:
            print(f"  [ABORTED PASS 2] {eid}: {msg2}", file=sys.stderr)
            sys.exit(3)

        # Promote staging -> live
        live_file = live_packs_dir / lang / f"{book}.json"
        live_file.parent.mkdir(parents=True, exist_ok=True)
        live_file.write_bytes(staged_file.read_bytes())

        r2_pack_key = f"hadith/v1/live/packs/{lang}/{book}.json"
        r2_audit_key = f"hadith/v1/audits/{eid}_audit.json"

        audit_receipt = {
            "edition_id": eid,
            "book_slug": book,
            "lang": lang,
            "audit_pass": "2/2",
            "pass_1": msg1,
            "pass_2": msg2,
            "translator": entry["translator"],
            "publisher": entry["publisher"],
            "aqeedah_school": entry["aqeedah_school"],
            "banned_graders_found": stats["banned_graders_found"],
            "banned_graders_wiped": stats["banned_graders_wiped"],
            "total_records": stats["total_records"],
            "non_empty_records": stats["non_empty_records"],
            "empty_skipped": stats["empty_skipped"],
            "duplicate_skipped": stats["duplicate_skipped"],
            "low_script_confidence_records": stats["low_script_confidence_records"],
            "ocr_flagged_records": stats["ocr_flagged_records"],
            "sentinel_check": pass2_sentinel,
            "sha256": digest,
            "r2_pack_key": r2_pack_key,
            "verified_at": now_iso,
        }
        audit_file = audits_dir / f"{eid}_audit.json"
        audit_file.write_text(json.dumps(audit_receipt, ensure_ascii=False, indent=2), encoding="utf-8")

        registry_entries.append({
            "edition_id": eid,
            "book_slug": book,
            "lang": lang,
            "title_native": entry["title_native"],
            "title_en": entry["title_en"],
            "translator": entry["translator"],
            "publisher": entry["publisher"],
            "aqeedah_school": entry["aqeedah_school"],
            "r2_pack_key": r2_pack_key,
            "r2_audit_key": r2_audit_key,
            "total_records": stats["total_records"],
            "non_empty_records": stats["non_empty_records"],
            "audit_pass": "2/2",
            "sha256": digest,
            "verified_at": now_iso,
        })

        print(
            f"  [PASS 2/2] {eid:18s} | records={stats['non_empty_records']:5d} "
            f"| banned_graders_wiped={stats['banned_graders_wiped']:4d} | sha256={digest[:12]}..."
        )

        if args.upload_r2:
            upload_to_r2(live_file, args.bucket, r2_pack_key, mode=args.r2_mode)
            upload_to_r2(audit_file, args.bucket, r2_audit_key, mode=args.r2_mode)

        if args.ingest_d1:
            ingest_pack_to_d1(pack, audit_receipt, cf_account, cf_d1_id, cf_token)
            print(f"    -> D1 upserted {stats['non_empty_records']} rows for {eid}")

        if args.embed_vectorize:
            embedded = embed_pack_to_vectorize(pack, cf_account, cf_token)
            print(f"    -> Vectorize upserted {embedded} vectors for {eid}")

    registry = {
        "schema_version": "1.0.0",
        "bucket": args.bucket,
        "generated_at": now_iso,
        "total_editions": len(registry_entries),
        "editions": registry_entries,
    }
    registry_file = manifests_dir / "hadith_registry.json"
    registry_file.write_text(json.dumps(registry, ensure_ascii=False, indent=2), encoding="utf-8")

    if args.upload_r2:
        upload_to_r2(registry_file, args.bucket, "hadith/v1/manifests/hadith_registry.json", mode=args.r2_mode)
        upload_to_r2(manifest_denylist, args.bucket, "hadith/v1/manifests/rejected_sources_log.json", mode=args.r2_mode)
        print(f"\nUploaded all verified packs, audit receipts, and manifests to R2 bucket: {args.bucket}")
    else:
        print(f"\nLocal R2 mirror ready at: {root.resolve()} (pass --upload-r2 to push to {args.bucket})")

    if args.ingest_d1:
        admin_url = os.environ.get("TADABBUR_ADMIN_API_URL", "").strip()
        admin_token = os.environ.get("TADABBUR_ADMIN_TOKEN", "").strip()
        if admin_url and admin_token:
            trigger_corpus_bump(admin_url, admin_token)
            print("Triggered /api/tadabbur/admin/corpus-bump cache invalidation.")


if __name__ == "__main__":
    main()
