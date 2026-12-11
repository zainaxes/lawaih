#!/usr/bin/env python3
"""
Lawaih Tadabbur — Phase 0 & Phase 1 Hadith Gatekeeper + R2 Ingestion Pipeline
=============================================================================
Enforces the Mandatory 5-Gate Per-Resource Double-Check Protocol
(Pass 1 Pre-Stage + Pass 2 Pre-Live) before promoting ANY Hadith pack into
Cloudflare R2 (`ltadabbur-storage/hadith/v1/live/`).

Zero external Python dependencies (Python 3.9+ stdlib only).

Usage:
  # 1. Verify denylist self-test + build & double-check Phase 1 starter subset locally:
  python3 scripts/hadith/hadith_gatekeeper.py --test-denylist --only ar_nawawi40,en_nawawi40,tr_nawawi40,en_malik,en_shamail

  # 2. Build & double-check ALL 24 Phase 1 books (17 Arabic + 6 English + 1 Turkish):
  python3 scripts/hadith/hadith_gatekeeper.py --phase 1 --test-denylist

  # 3. Upload verified `live/` packs, manifests, and audit receipts to YOUR R2 bucket:
  python3 scripts/hadith/hadith_gatekeeper.py --test-denylist --upload-r2 --bucket ltadabbur-storage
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
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Sequence, Tuple

USER_AGENT = (
    "Mozilla/5.0 (compatible; Lawaih-Hadith-Gatekeeper/1.0; "
    "+https://lawaih.zainaxes.com)"
)

ARABIC_DIACRITICS_RE = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]")

AQEEDAH_SENTINEL_IDS: Dict[str, str] = {
    "bukhari:1145": "Hadith of Nuzul (Bukhari #1145)",
    "bukhari:7494": "Hadith of Nuzul (Bukhari #7494)",
    "muslim:537": "Hadith of the Slave Girl (Muslim #537)",
    "tirmidhi:3578": "Hadith of Tawassul (Tirmidhi #3578)",
}

SENTINEL_FORBIDDEN_INTERPOLATIONS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"\[[^\]]*(?:literally|in person|physical(?:ly)?|bodily|above the throne in person)[^\]]*\]", re.IGNORECASE),
    re.compile(r"\([^\)]*(?:literally descends|above his throne in essence|bid['’]?ah|shirk to seek tawassul)[^\)]*\)", re.IGNORECASE),
    re.compile(r"\b(?:muhsin khan|al-albani|zubair ali zai|salim al-hilali|darussalam footnote)\b", re.IGNORECASE),
)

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


def _normalize_match_forms(text: str) -> Tuple[str, str]:
    spaced = re.sub(r"[\s_\-.]+", " ", (text or "").lower()).strip()
    compact = re.sub(r"[^a-z0-9]+", "", spaced)
    return spaced, compact


def matches_banned_substring(haystack: str, banned: str) -> bool:
    h_spaced, h_compact = _normalize_match_forms(haystack)
    b_spaced, b_compact = _normalize_match_forms(banned)
    return (bool(b_spaced) and b_spaced in h_spaced) or (bool(b_compact) and b_compact in h_compact)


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
        if matches_banned_substring(combined_meta, bad):
            return False, f"GATE1_REJECT: Banned attribution substring '{bad}'"

    translator = str(entry.get("translator", "")).strip()
    publisher = str(entry.get("publisher", "")).strip()
    if not translator or translator.lower() in ("unknown", "unattributed", "n/a"):
        return False, "GATE1_REJECT: Unattributed translator is strictly forbidden"
    if not publisher or publisher.lower() in ("unknown", "unattributed", "n/a"):
        return False, "GATE1_REJECT: Unattributed publisher is strictly forbidden"

    return True, "PASS_1_OK"


def fetch_json(url: str) -> Dict[str, Any]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=45) as resp:
        if resp.status != 200:
            raise RuntimeError(f"HTTP {resp.status} for {url}")
        return json.loads(resp.read().decode("utf-8"))


def run_aqeedah_sentinel_check(hadiths: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    checked: List[Dict[str, Any]] = []
    violations: List[Dict[str, Any]] = []
    for h in hadiths:
        cid = str(h.get("canonical_id", ""))
        if cid not in AQEEDAH_SENTINEL_IDS:
            continue
        text = str(h.get("text_display", ""))
        matched = [p.pattern for p in SENTINEL_FORBIDDEN_INTERPOLATIONS if p.search(text)]
        report = {
            "canonical_id": cid,
            "label": AQEEDAH_SENTINEL_IDS[cid],
            "status": "FAILED" if matched else "CLEAN",
            "matched_patterns": matched,
        }
        checked.append(report)
        if matched:
            violations.append(report)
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
    seen_ids: set[str] = set()
    banned_graders_found = 0
    empty_skipped = 0

    def _clean_grades(raw_grades: Any) -> List[Dict[str, str]]:
        nonlocal banned_graders_found
        out: List[Dict[str, str]] = []
        for g in raw_grades or []:
            if not isinstance(g, dict):
                continue
            gname = str(g.get("name", "")).strip()
            gval = str(g.get("grade", "")).strip()
            if not gname:
                continue
            low = gname.lower()
            if low in banned_graders or any(bg in low for bg in banned_graders):
                banned_graders_found += 1
                continue
            out.append({"name": gname, "grade": gval})
        if not out and book_slug == "bukhari":
            out = [{"name": "Imam al-Bukhari", "grade": "Sahih"}]
        elif not out and book_slug == "muslim":
            out = [{"name": "Imam Muslim", "grade": "Sahih"}]
        return out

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
            cid = f"{book_slug}:{hnum}"
            if cid in seen_ids:
                continue
            seen_ids.add(cid)
            ref = h.get("reference", {}) or {}
            chapter_id = ref.get("book")
            chapter_title = str(sections.get(str(chapter_id), "")).strip() if chapter_id is not None else ""
            normalized_hadiths.append({
                "canonical_id": cid,
                "hadith_number": hnum,
                "chapter_id": chapter_id,
                "chapter_title": chapter_title,
                "narrator": "",
                "text_display": text_raw,
                "text_search": strip_diacritics(text_raw, lang),
                "grades": _clean_grades(h.get("grades", [])),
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
            cid = f"{book_slug}:{hnum}"
            if cid in seen_ids:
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
            seen_ids.add(cid)
            normalized_hadiths.append({
                "canonical_id": cid,
                "hadith_number": hnum,
                "chapter_id": chapter_id,
                "chapter_title": chapter_title,
                "narrator": narrator,
                "text_display": text_raw,
                "text_search": strip_diacritics(text_raw, lang),
                "grades": _clean_grades([]),
            })
    else:
        raise ValueError(f"Unsupported provider: {provider}")

    sentinel = run_aqeedah_sentinel_check(normalized_hadiths)
    if sentinel["status"] != "PASSED":
        raise ValueError(f"GATE2_SENTINEL_REJECT for {entry['edition_id']}: {sentinel['violations']}")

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
        "hadiths": normalized_hadiths,
    }
    stats = {
        "banned_graders_found": banned_graders_found,
        "banned_graders_wiped": banned_graders_found,
        "total_records": pack["total_records"],
        "non_empty_records": pack["non_empty_records"],
        "empty_skipped": empty_skipped,
        "sentinel_check": sentinel,
    }
    return pack, stats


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

    hadiths = data.get("hadiths", [])
    seen: set[str] = set()
    for h in hadiths:
        cid = str(h.get("canonical_id", "")).strip()
        txt = str(h.get("text_display", "")).strip()
        if not cid or not txt or cid in seen:
            return False, digest, f"PASS_2_REJECT: Invalid or duplicate canonical_id '{cid}'", {}
        seen.add(cid)
        for g in h.get("grades", []):
            low = str(g.get("name", "")).strip().lower()
            if low in banned_graders or any(bg in low for bg in banned_graders):
                return False, digest, f"PASS_2_REJECT: Banned grader leaked: {g.get('name')}", {}

    sentinel = run_aqeedah_sentinel_check(hadiths)
    if sentinel["status"] != "PASSED":
        return False, digest, "PASS_2_REJECT: Aqeedah sentinel violation", sentinel

    return True, digest, "PASS_2_VERIFIED_CLEAN", sentinel


def merge_and_write_registry(
    manifests_dir: Path, bucket: str, new_entries: Sequence[Dict[str, Any]], now_iso: str
) -> Path:
    registry_file = manifests_dir / "hadith_registry.json"
    existing: Dict[str, Dict[str, Any]] = {}
    if registry_file.exists():
        try:
            prev = json.loads(registry_file.read_text(encoding="utf-8"))
            for item in prev.get("editions", []):
                if isinstance(item, dict) and item.get("edition_id"):
                    existing[item["edition_id"]] = item
        except Exception:
            pass
    for item in new_entries:
        existing[item["edition_id"]] = item

    ordered = sorted(existing.values(), key=lambda x: (x.get("lang", ""), x.get("book_slug", ""), x.get("edition_id", "")))
    registry = {
        "schema_version": "1.0.0",
        "bucket": bucket,
        "generated_at": now_iso,
        "total_editions": len(ordered),
        "editions": ordered,
    }
    registry_file.write_text(json.dumps(registry, ensure_ascii=False, indent=2), encoding="utf-8")
    return registry_file


def upload_to_r2(local_path: Path, bucket: str, r2_key: str, content_type: str = "application/json; charset=utf-8") -> None:
    if os.environ.get("R2_ENDPOINT") and os.environ.get("R2_ACCESS_KEY_ID") and os.environ.get("R2_SECRET_ACCESS_KEY"):
        try:
            import boto3  # type: ignore
            client = boto3.client(
                "s3",
                endpoint_url=os.environ["R2_ENDPOINT"],
                aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
                aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
                region_name="auto",
            )
            client.upload_file(str(local_path), bucket, r2_key, ExtraArgs={"ContentType": content_type})
            return
        except ImportError:
            pass

    cmd = [
        "npx", "--yes", "wrangler@latest", "r2", "object", "put",
        f"{bucket}/{r2_key}",
        "--file", str(local_path),
        "--content-type", content_type,
        "--remote",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"wrangler R2 upload failed for {r2_key}:\n{res.stderr}")


def run_denylist_self_test(denylist: Dict[str, Any]) -> None:
    probes = [
        {"edition_id": "test_hadeethenc", "book_slug": "bukhari", "lang": "ur", "provider": "external", "source_code": "hadeethenc", "url": "https://hadeethenc.com/api/v1/hadeeths/list/", "translator": "Rabwah", "publisher": "Rabwah"},
        {"edition_id": "test_ben_tawheed", "book_slug": "bukhari", "lang": "bn", "provider": "fawazahmed0", "source_code": "ben-bukhari", "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ben-bukhari.min.json", "translator": "Tawheed Publication", "publisher": "Tawheed"},
        {"edition_id": "test_eng_muhsin", "book_slug": "bukhari", "lang": "en", "provider": "fawazahmed0", "source_code": "eng-bukhari", "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-bukhari.min.json", "translator": "Muhsin Khan", "publisher": "Darussalam"},
        {"edition_id": "test_ind_lidwa", "book_slug": "bukhari", "lang": "id", "provider": "external", "source_code": "bukhari", "url": "https://raw.githubusercontent.com/gadingnst/hadith-api/master/books/bukhari.json", "translator": "Lidwa Pusaka", "publisher": "LIPIA"},
        {"edition_id": "test_tur_nasai", "book_slug": "nasai", "lang": "tr", "provider": "fawazahmed0", "source_code": "tur-nasai", "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-nasai.min.json", "translator": "Turkish", "publisher": "Verified"},
    ]
    print("=== RUNNING DENYLIST SELF-TEST ===")
    for p in probes:
        ok, msg = gate1_pre_stage_check(p, denylist)
        if ok:
            raise AssertionError(f"CRITICAL: Banned probe was NOT rejected: {p['edition_id']}")
        print(f"  [BLOCKED AS EXPECTED] {p['edition_id']} -> {msg}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Lawaih Hadith 5-Gate Double-Check & R2 Pack Builder")
    parser.add_argument("--phase", type=int, choices=[0, 1], default=1)
    parser.add_argument("--denylist", default="", help="Path to rejected_sources_log.json")
    parser.add_argument("--work-dir", default="./r2_build", help="Local R2 mirror directory")
    parser.add_argument("--only", default="", help="Comma-separated edition_ids subset")
    parser.add_argument("--strict-graders", action="store_true")
    parser.add_argument("--test-denylist", action="store_true")
    parser.add_argument("--upload-r2", action="store_true")
    parser.add_argument("--bucket", default=os.environ.get("R2_BUCKET", "ltadabbur-storage"))
    args = parser.parse_args()

    denylist_path = Path(args.denylist) if args.denylist else Path(__file__).resolve().parent / "rejected_sources_log.json"
    denylist = load_denylist(denylist_path)

    if args.test_denylist:
        run_denylist_self_test(denylist)

    root = Path(args.work_dir)
    staging_dir = root / "hadith/v1/staging"
    live_packs_dir = root / "hadith/v1/live/packs"
    audits_dir = root / "hadith/v1/audits"
    manifests_dir = root / "hadith/v1/manifests"
    for d in (staging_dir, live_packs_dir, audits_dir, manifests_dir):
        d.mkdir(parents=True, exist_ok=True)

    manifest_denylist = manifests_dir / "rejected_sources_log.json"
    manifest_denylist.write_bytes(denylist_path.read_bytes())

    if args.phase == 0:
        if args.upload_r2:
            upload_to_r2(manifest_denylist, args.bucket, "hadith/v1/manifests/rejected_sources_log.json")
        print(f"Phase 0 initialized at {root.resolve()}")
        return

    selected_ids = {x.strip() for x in args.only.split(",") if x.strip()}
    targets = [e for e in PHASE_1_CATALOG if not selected_ids or e["edition_id"] in selected_ids]
    if not targets:
        print("No matching editions found in PHASE_1_CATALOG.", file=sys.stderr)
        sys.exit(1)

    registry_entries: List[Dict[str, Any]] = []
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    print(f"\n=== PROCESSING {len(targets)} PHASE 1 EDITIONS (DOUBLE-CHECK 2/2) ===")
    print(f"{'edition_id':20s} | {'non_empty':>9s} | {'graders_wiped':>13s} | {'audit':>5s} | sha256")
    print("-" * 86)

    for entry in targets:
        eid = entry["edition_id"]
        lang = entry["lang"]
        book = entry["book_slug"]

        ok1, msg1 = gate1_pre_stage_check(entry, denylist)
        if not ok1:
            print(f"  [ABORTED PASS 1] {eid}: {msg1}", file=sys.stderr)
            sys.exit(2)

        raw = fetch_json(entry["url"])
        pack, stats = sanitize_and_normalize(entry, raw, denylist, strict_graders=args.strict_graders)

        staged_file = staging_dir / lang / f"{book}.json"
        staged_file.parent.mkdir(parents=True, exist_ok=True)
        staged_file.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

        ok2, digest, msg2, sentinel = gate5_second_pass_verify(
            staged_file, denylist, strict_graders=args.strict_graders
        )
        if not ok2:
            print(f"  [ABORTED PASS 2] {eid}: {msg2}", file=sys.stderr)
            sys.exit(3)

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
            "sentinel_check": sentinel,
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

        print(f"{eid:20s} | {stats['non_empty_records']:9d} | {stats['banned_graders_wiped']:13d} | {'2/2':>5s} | {digest}")

        if args.upload_r2:
            upload_to_r2(live_file, args.bucket, r2_pack_key)
            upload_to_r2(audit_file, args.bucket, r2_audit_key)

    registry_file = merge_and_write_registry(manifests_dir, args.bucket, registry_entries, now_iso)
    if args.upload_r2:
        upload_to_r2(registry_file, args.bucket, "hadith/v1/manifests/hadith_registry.json")
        upload_to_r2(manifest_denylist, args.bucket, "hadith/v1/manifests/rejected_sources_log.json")
        print(f"\nUploaded all verified packs, audit receipts, and manifests to R2 bucket: {args.bucket}")
    else:
        print(f"\nLocal R2 mirror ready at: {root.resolve()} (pass --upload-r2 to push to {args.bucket})")


if __name__ == "__main__":
    main()
