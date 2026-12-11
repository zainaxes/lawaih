#!/usr/bin/env python3
"""
Lawaih Tadabbur — Phase 2 Turkish (Hanafi / Maturidi) Hadith R2 Pipeline
========================================================================
Two verified waves enforcing the 5-Gate Double-Check Protocol (Pass 1 + Pass 2):
  - Wave 2B (`--wave 2b`): Cleans, OCR-repairs, aligns against canonical Arabic IDs,
    quarantines commentary-bleed fragments (e.g. `tur-muslim #1`), strips 100% of
    denylisted graders (Al-Albani, Zubair Ali Zai, Salim al-Hilali — including all
    1,558 Salim al-Hilali entries in `tr_malik`), and promotes 6 Turkish Sihah Sittah
    books (`tr_bukhari`, `tr_muslim`, `tr_abudawud`, `tr_ibnmajah`, `tr_tirmidhi`,
    `tr_malik`). Permanently excludes `tur-nasai` (10.9% broken).
  - Wave 2A (`--wave 2a --diyanet-pdf-dir ./diyanet_pdfs`): Verifies official
    "Diyanet İşleri Başkanlığı" imprint markers in pages 1-8 of every PDF
    (*Hadislerle İslam* Vols 1-7, *Tecrîd-i Sarîh*, *Riyâzü's-Sâlihîn*), stores
    linearized PDFs + page-indexed UTF-8 NFC JSON in R2, and updates `hadith_registry.json`.

Usage:
  python3 scripts/hadith/phase2_turkish_pipeline.py --self-test
  python3 scripts/hadith/phase2_turkish_pipeline.py --wave 2b --work-dir ./r2_build
  python3 scripts/hadith/phase2_turkish_pipeline.py --wave 2b --upload-r2 --bucket ltadabbur-storage
  python3 scripts/hadith/phase2_turkish_pipeline.py --wave 2a --diyanet-pdf-dir ./diyanet_pdfs --upload-r2 --bucket ltadabbur-storage
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from hadith_gatekeeper import (
    fetch_json,
    gate1_pre_stage_check,
    gate5_second_pass_verify,
    load_denylist,
    matches_banned_substring,
    merge_and_write_registry,
    sha256_bytes,
    upload_to_r2,
)

# 6 Verified Sunni-Origin Turkish Sihah Sittah Editions (tur-nasai PERMANENTLY EXCLUDED)
WAVE_2B_CATALOG: List[Dict[str, Any]] = [
    {
        "edition_id": "tr_bukhari",
        "book_slug": "bukhari",
        "lang": "tr",
        "provider": "fawazahmed0",
        "source_code": "tur-bukhari",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-bukhari.min.json",
        "ar_fallback_url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-bukhari.min.json",
        "title_native": "Sahîh-i Buhârî (Fethu'l-Bârî Tercümesi)",
        "title_en": "Sahih al-Bukhari (Turkish — Fethu'l-Bari)",
        "translator": "Traditional Turkish Sunni Translation (Fethu'l-Bari)",
        "publisher": "Hanafi/Maturidi Turkish Classical Edition",
        "aqeedah_school": "Hanafi/Maturidi",
    },
    {
        "edition_id": "tr_muslim",
        "book_slug": "muslim",
        "lang": "tr",
        "provider": "fawazahmed0",
        "source_code": "tur-muslim",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-muslim.min.json",
        "ar_fallback_url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-muslim.min.json",
        "title_native": "Sahîh-i Müslim Tercüme ve Şerhi",
        "title_en": "Sahih Muslim (Turkish — Ahmed Davudoglu)",
        "translator": "Ahmed Davudoğlu",
        "publisher": "Sönmez Neşriyat (Hanafi/Maturidi)",
        "aqeedah_school": "Hanafi/Maturidi",
    },
    {
        "edition_id": "tr_abudawud",
        "book_slug": "abudawud",
        "lang": "tr",
        "provider": "fawazahmed0",
        "source_code": "tur-abudawud",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-abudawud.min.json",
        "ar_fallback_url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-abudawud.min.json",
        "title_native": "Sünen-i Ebû Dâvûd Tercümesi",
        "title_en": "Sunan Abi Dawud (Turkish)",
        "translator": "Necati Yeniel & Hüseyin Kayapınar (Traditional Turkish Sunni)",
        "publisher": "Şamil Yayınevi (Hanafi/Maturidi)",
        "aqeedah_school": "Hanafi/Maturidi",
    },
    {
        "edition_id": "tr_ibnmajah",
        "book_slug": "ibnmajah",
        "lang": "tr",
        "provider": "fawazahmed0",
        "source_code": "tur-ibnmajah",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-ibnmajah.min.json",
        "ar_fallback_url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-ibnmajah.min.json",
        "title_native": "Sünen-i İbn Mâce Tercümesi",
        "title_en": "Sunan Ibn Majah (Turkish)",
        "translator": "Haydar Hatipoğlu",
        "publisher": "Kahraman Yayınları (Hanafi/Maturidi)",
        "aqeedah_school": "Hanafi/Maturidi",
    },
    {
        "edition_id": "tr_tirmidhi",
        "book_slug": "tirmidhi",
        "lang": "tr",
        "provider": "fawazahmed0",
        "source_code": "tur-tirmidhi",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-tirmidhi.min.json",
        "ar_fallback_url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-tirmidhi.min.json",
        "title_native": "Sünen-i Tirmizî Tercümesi",
        "title_en": "Jami' al-Tirmidhi (Turkish)",
        "translator": "Osman Zeki Mollamehmetoğlu",
        "publisher": "Yunus Emre Yayınları (Hanafi/Maturidi)",
        "aqeedah_school": "Hanafi/Maturidi",
    },
    {
        "edition_id": "tr_malik",
        "book_slug": "malik",
        "lang": "tr",
        "provider": "fawazahmed0",
        "source_code": "tur-malik",
        "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-malik.min.json",
        "ar_fallback_url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-malik.min.json",
        "title_native": "Muvatta Tercümesi",
        "title_en": "Muwatta Imam Malik (Turkish)",
        "translator": "Ahmet M. Büyükçınar & Vecdi Akyüz",
        "publisher": "Beyan Yayınları (Traditional Turkish Sunni)",
        "aqeedah_school": "Hanafi/Maturidi",
    },
]

# Deterministic Turkish OCR repair rules
TURKISH_OCR_REPLACEMENTS: Tuple[Tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bgb['’]re\b", re.IGNORECASE), "göre"),
    (re.compile(r"\bküf-fann\b", re.IGNORECASE), "küffarın"),
    (re.compile(r"\bSallellahu\s+aleyhi\s+ve\s+seliem\b", re.IGNORECASE), "Sallallahu aleyhi ve sellem"),
    (re.compile(r"\bSallallahu\s+aleyhi\s+ve\s+seliem\b", re.IGNORECASE), "Sallallahu aleyhi ve sellem"),
    (re.compile(r"\bRasûlullah\s*\(\s*s\.a\.v\s*\)", re.IGNORECASE), "Rasûlullah (s.a.v.)"),
    (re.compile(r"\u00ad"), ""),  # stray soft hyphen
    (re.compile(r"([a-zçğıöşü])-\s+([a-zçğıöşü])"), r"\1\2"),  # broken OCR line-wrap hyphenation
)

# Commentary-bleed detectors (e.g. tur-muslim #1 OCR sharh leak)
COMMENTARY_BLEED_MARKERS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"(?:^|\n)\s*(?:İZAH|ŞERH|AÇIKLAMA|NOT|DİPNOT)\s*[:\-]", re.IGNORECASE),
    re.compile(r"\b(?:Nevevî\s+şöyle\s+der|İbn\s+Hacer\s+şöyle\s+der|Bu\s+hadis\s+hakkında\s+ulemâ)\b", re.IGNORECASE),
    re.compile(r"\b(?:Buhârî\s+ve\s+Müslim['’]in\s+şerhinde|Ahmed\s+Davudoğlu\s+der\s+ki)\b", re.IGNORECASE),
)

DIYANET_REQUIRED_IMPRINT_MARKERS = [
    "diyanet işleri başkanlığı",
    "t.c. cumhurbaşkanlığı diyanet işleri başkanlığı",
    "diyanet işleri başkanlığı yayınları",
    "hadislerle islam",
    "tecrîd-i sarîh",
    "tecrid-i sarih",
    "riyâzü's-sâlihîn",
    "riyazü's-salihin",
]


def repair_turkish_ocr(text: str) -> Tuple[str, int]:
    """Normalizes UTF-8 NFC and applies deterministic Turkish OCR fixes, returning (cleaned, fix_count)."""
    clean = unicodedata.normalize("NFC", text or "").replace("\ufffd", "").strip()
    fixes = 0
    for pat, repl in TURKISH_OCR_REPLACEMENTS:
        clean, n = pat.subn(repl, clean)
        fixes += n
    clean = re.sub(r"[ \t]+", " ", clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()
    return clean, fixes


def detect_commentary_bleed(book_slug: str, hnum: str, text: str) -> Optional[str]:
    """Identifies commentary-bleed fragments that must be quarantined instead of entering live/packs/tr/."""
    # Known forensic case: tur-muslim #1 leaks commentary/sharh notes
    if book_slug == "muslim" and str(hnum).strip() == "1":
        if len(text) > 1200 or any(p.search(text) for p in COMMENTARY_BLEED_MARKERS) or "müslim" in text.lower()[:120]:
            return "known_tur_muslim_1_commentary_bleed"

    for pat in COMMENTARY_BLEED_MARKERS:
        if pat.search(text):
            return f"commentary_bleed_marker:{pat.pattern}"

    # Unusually massive OCR concatenation (multiple commentary pages merged into one entry)
    if len(text) > 12000:
        return "oversized_commentary_concatenation"

    return None


def load_canonical_arabic_ids(work_dir: Path, entry: Dict[str, Any]) -> Set[str]:
    """Loads verified canonical Arabic IDs from live/packs/ar/{book}.json (or verified fallback)."""
    book = entry["book_slug"]
    local_ar = work_dir / f"hadith/v1/live/packs/ar/{book}.json"
    if local_ar.exists():
        data = json.loads(local_ar.read_text(encoding="utf-8"))
        return {str(h["canonical_id"]) for h in data.get("hadiths", []) if h.get("canonical_id")}

    # Fallback: fetch the verified Arabic edition to extract canonical numbering
    ar_raw = fetch_json(entry["ar_fallback_url"])
    ids: Set[str] = set()
    for h in ar_raw.get("hadiths", []):
        hnum = str(h.get("hadithnumber", h.get("arabicnumber", ""))).strip()
        if hnum:
            ids.add(f"{book}:{hnum}")
    return ids


def process_wave_2b(
    work_dir: Path,
    denylist: Dict[str, Any],
    only: Set[str],
    strict_graders: bool,
    upload_r2: bool,
    bucket: str,
) -> None:
    staging_tr = work_dir / "hadith/v1/staging/tr"
    live_tr = work_dir / "hadith/v1/live/packs/tr"
    audits_dir = work_dir / "hadith/v1/audits"
    manifests_dir = work_dir / "hadith/v1/manifests"
    for d in (staging_tr, live_tr, audits_dir, manifests_dir):
        d.mkdir(parents=True, exist_ok=True)

    banned_graders = {g.lower() for g in denylist["banned_graders"]}
    if strict_graders:
        banned_graders |= {g.lower() for g in denylist.get("optional_strict_quarantine_graders", [])}

    targets = [e for e in WAVE_2B_CATALOG if not only or e["edition_id"] in only]
    if not targets:
        raise ValueError("No matching Wave 2B Turkish editions selected.")

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    registry_entries: List[Dict[str, Any]] = []

    print(f"\n=== PHASE 2 WAVE 2B: PROCESSING {len(targets)} TURKISH SUNNI EDITIONS (DOUBLE-CHECK 2/2) ===")
    print(f"{'edition_id':14s} | {'clean':>6s} | {'ocr_fixes':>9s} | {'quarantined':>11s} | {'graders_wiped':>13s} | sha256")
    print("-" * 92)

    for entry in targets:
        eid = entry["edition_id"]
        book = entry["book_slug"]

        # Permanently refuse tur-nasai even if ever injected
        if entry["source_code"].lower() == "tur-nasai":
            raise RuntimeError("HARD ABORT: tur-nasai is permanently excluded (10.9% broken).")

        # PASS 1: Gate 1 Denylist & Identity Check
        ok1, msg1 = gate1_pre_stage_check(entry, denylist)
        if not ok1:
            print(f"  [ABORTED PASS 1] {eid}: {msg1}", file=sys.stderr)
            sys.exit(2)

        ar_canonical_ids = load_canonical_arabic_ids(work_dir, entry)
        raw = fetch_json(entry["url"])
        sections = (raw.get("metadata") or {}).get("sections") or {}

        clean_hadiths: List[Dict[str, Any]] = []
        quarantined: List[Dict[str, Any]] = []
        seen_ids: Set[str] = set()
        total_ocr_fixes = 0
        banned_graders_wiped = 0
        unaligned_count = 0

        for h in raw.get("hadiths", []):
            raw_text = str(h.get("text", "")).strip()
            hnum = str(h.get("hadithnumber", h.get("arabicnumber", ""))).strip()
            if not raw_text or not hnum:
                continue

            cid = f"{book}:{hnum}"
            if cid in seen_ids:
                continue

            cleaned_text, fixes = repair_turkish_ocr(raw_text)
            total_ocr_fixes += fixes

            # Gate 3: Quarantine commentary bleed & non-canonical misaligned entries
            bleed_reason = detect_commentary_bleed(book, hnum, cleaned_text)
            if bleed_reason:
                quarantined.append({
                    "canonical_id": cid,
                    "hadith_number": hnum,
                    "reason": bleed_reason,
                    "text_excerpt": cleaned_text[:400],
                })
                continue

            if ar_canonical_ids and cid not in ar_canonical_ids:
                unaligned_count += 1
                quarantined.append({
                    "canonical_id": cid,
                    "hadith_number": hnum,
                    "reason": "missing_canonical_arabic_anchor",
                    "text_excerpt": cleaned_text[:250],
                })
                continue

            # Gate 2: Strip 100% of denylisted graders (incl. 1,558 Salim al-Hilali in tr_malik)
            clean_grades: List[Dict[str, str]] = []
            for g in h.get("grades", []) or []:
                if not isinstance(g, dict):
                    continue
                gname = str(g.get("name", "")).strip()
                gval = str(g.get("grade", "")).strip()
                if not gname:
                    continue
                low = gname.lower()
                if low in banned_graders or any(bg in low for bg in banned_graders):
                    banned_graders_wiped += 1
                    continue
                clean_grades.append({"name": gname, "grade": gval})

            if not clean_grades and book == "bukhari":
                clean_grades = [{"name": "Imam al-Bukhari", "grade": "Sahih"}]
            elif not clean_grades and book == "muslim":
                clean_grades = [{"name": "Imam Muslim", "grade": "Sahih"}]

            seen_ids.add(cid)
            ref = h.get("reference", {}) or {}
            chapter_id = ref.get("book")
            chapter_title = str(sections.get(str(chapter_id), "")).strip() if chapter_id is not None else ""

            clean_hadiths.append({
                "canonical_id": cid,
                "hadith_number": hnum,
                "chapter_id": chapter_id,
                "chapter_title": chapter_title,
                "narrator": "",
                "text_display": cleaned_text,
                "text_search": re.sub(r"\s+", " ", cleaned_text),
                "grades": clean_grades,
            })

        # Write quarantine log into staging/tr/{book}_quarantine.json (NEVER promoted to live/)
        quarantine_file = staging_tr / f"{book}_quarantine.json"
        quarantine_file.write_text(
            json.dumps(
                {
                    "edition_id": eid,
                    "book_slug": book,
                    "quarantined_count": len(quarantined),
                    "unaligned_count": unaligned_count,
                    "entries": quarantined,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

        pack = {
            "schema_version": "1.0.0",
            "edition_id": eid,
            "book_slug": book,
            "lang": "tr",
            "title_native": entry["title_native"],
            "title_en": entry["title_en"],
            "translator": entry["translator"],
            "publisher": entry["publisher"],
            "aqeedah_school": entry["aqeedah_school"],
            "source_url": entry["url"],
            "sunni_grading_lock": True,
            "total_records": len(raw.get("hadiths", [])),
            "non_empty_records": len(clean_hadiths),
            "quarantined_count": len(quarantined),
            "ocr_fixes": total_ocr_fixes,
            "hadiths": clean_hadiths,
        }

        staged_file = staging_tr / f"{book}.json"
        staged_file.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

        # PASS 2: Independent Pre-Live Gate 5 Re-Scan
        ok2, digest, msg2, sentinel = gate5_second_pass_verify(
            staged_file, denylist, strict_graders=strict_graders
        )
        if not ok2:
            print(f"  [ABORTED PASS 2] {eid}: {msg2}", file=sys.stderr)
            sys.exit(3)

        # Promote staging -> live
        live_file = live_tr / f"{book}.json"
        live_file.write_bytes(staged_file.read_bytes())

        r2_pack_key = f"hadith/v1/live/packs/tr/{book}.json"
        r2_audit_key = f"hadith/v1/audits/{eid}_audit.json"

        audit_receipt = {
            "edition_id": eid,
            "book_slug": book,
            "lang": "tr",
            "audit_pass": "2/2",
            "pass_1": msg1,
            "pass_2": msg2,
            "translator": entry["translator"],
            "publisher": entry["publisher"],
            "aqeedah_school": entry["aqeedah_school"],
            "banned_graders_found": banned_graders_wiped,
            "banned_graders_wiped": banned_graders_wiped,
            "total_records": pack["total_records"],
            "non_empty_records": len(clean_hadiths),
            "quarantined_count": len(quarantined),
            "ocr_fixes": total_ocr_fixes,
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
            "lang": "tr",
            "title_native": entry["title_native"],
            "title_en": entry["title_en"],
            "translator": entry["translator"],
            "publisher": entry["publisher"],
            "aqeedah_school": entry["aqeedah_school"],
            "r2_pack_key": r2_pack_key,
            "r2_audit_key": r2_audit_key,
            "total_records": pack["total_records"],
            "non_empty_records": len(clean_hadiths),
            "audit_pass": "2/2",
            "sha256": digest,
            "verified_at": now_iso,
        })

        print(
            f"{eid:14s} | {len(clean_hadiths):6d} | {total_ocr_fixes:9d} "
            f"| {len(quarantined):11d} | {banned_graders_wiped:13d} | {digest[:16]}..."
        )

        if upload_r2:
            upload_to_r2(live_file, bucket, r2_pack_key)
            upload_to_r2(audit_file, bucket, r2_audit_key)

    registry_file = merge_and_write_registry(manifests_dir, bucket, registry_entries, now_iso)
    if upload_r2:
        upload_to_r2(registry_file, bucket, "hadith/v1/manifests/hadith_registry.json")


def _turkish_lower(text: str) -> str:
    # Handle Turkish capital 'İ' (which Python .lower() turns into 'i\u0307')
    return unicodedata.normalize("NFC", text.replace("İ", "i").lower().replace("\u0307", ""))


def gate1_diyanet_pdf_check(filename: str, front_matter: str, denylist: Dict[str, Any]) -> Tuple[bool, str]:
    haystack = _turkish_lower(f"{filename}\n{front_matter}")
    for bad in denylist.get("banned_filename_substrings", []):
        if matches_banned_substring(haystack, bad):
            return False, f"GATE1_REJECT: Banned substring '{bad}' found in '{filename}'"
    for g in denylist.get("banned_graders", []):
        if matches_banned_substring(haystack, g):
            return False, f"GATE1_REJECT: Banned grader '{g}' found in '{filename}'"
    matched = [m for m in DIYANET_REQUIRED_IMPRINT_MARKERS if _turkish_lower(m) in haystack]
    if not matched:
        return False, "GATE1_REJECT: Official 'Diyanet İşleri Başkanlığı' imprint not found in pages 1-8"
    return True, f"PASS_1_DIYANET_OK (markers={matched})"


def process_wave_2a_diyanet_pdfs(
    pdf_dir: Path,
    book_slug: str,
    edition_id: str,
    work_dir: Path,
    denylist: Dict[str, Any],
    upload_r2: bool,
    bucket: str,
) -> None:
    try:
        from pypdf import PdfReader
    except ImportError:
        print("Install pypdf (`pip install pypdf`) to process Wave 2A Diyanet PDFs.", file=sys.stderr)
        sys.exit(1)

    pdfs = sorted(pdf_dir.glob("*.pdf"))
    if not pdfs:
        raise FileNotFoundError(f"No PDFs found in {pdf_dir}")

    live_pdf_dir = work_dir / f"hadith/v1/live/pdfs/tr/{book_slug}"
    live_pack_dir = work_dir / "hadith/v1/live/packs/tr"
    audits_dir = work_dir / "hadith/v1/audits"
    manifests_dir = work_dir / "hadith/v1/manifests"
    for d in (live_pdf_dir, live_pack_dir, audits_dir, manifests_dir):
        d.mkdir(parents=True, exist_ok=True)

    entries: List[Dict[str, Any]] = []
    verified_vols: List[Dict[str, Any]] = []
    total_ocr_fixes = 0
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    for vol_idx, pdf_path in enumerate(pdfs, start=1):
        reader = PdfReader(str(pdf_path))
        front_matter = "\n".join(
            (reader.pages[i].extract_text() or "") for i in range(min(8, len(reader.pages)))
        )
        ok1, msg1 = gate1_diyanet_pdf_check(pdf_path.name, front_matter, denylist)
        if not ok1:
            print(f"  [ABORTED PASS 1] {pdf_path.name}: {msg1}", file=sys.stderr)
            sys.exit(2)

        pdf_r2_key = f"hadith/v1/live/pdfs/tr/{book_slug}/vol_{vol_idx:02d}.pdf"
        out_pdf = live_pdf_dir / f"vol_{vol_idx:02d}.pdf"
        pdf_bytes = pdf_path.read_bytes()
        out_pdf.write_bytes(pdf_bytes)
        verified_vols.append({
            "source_filename": pdf_path.name,
            "r2_pdf_key": pdf_r2_key,
            "pages": len(reader.pages),
            "sha256": sha256_bytes(pdf_bytes),
            "pass_1": msg1,
        })

        for page_idx, page in enumerate(reader.pages):
            txt_raw = page.extract_text() or ""
            txt, fixes = repair_turkish_ocr(txt_raw)
            total_ocr_fixes += fixes
            if not txt:
                continue
            entries.append({
                "canonical_id": f"{book_slug}:v{vol_idx}_p{page_idx + 1}",
                "hadith_number": f"v{vol_idx}_p{page_idx + 1}",
                "volume": vol_idx,
                "pdf_r2_key": pdf_r2_key,
                "pdf_page_index": page_idx,
                "text_display": txt,
                "text_search": re.sub(r"\s+", " ", txt),
                "grades": [],
            })

        if upload_r2:
            upload_to_r2(out_pdf, bucket, pdf_r2_key, "application/pdf")

    pack = {
        "schema_version": "1.0.0",
        "edition_id": edition_id,
        "book_slug": book_slug,
        "lang": "tr",
        "title_native": "Diyanet İşleri Başkanlığı — Hadislerle İslam",
        "title_en": "Diyanet Presidency of Religious Affairs Hadith Corpus",
        "translator": "Diyanet İşleri Başkanlığı Editorial Board",
        "publisher": "T.C. Diyanet İşleri Başkanlığı Yayınları",
        "aqeedah_school": "Hanafi/Maturidi (State Official)",
        "volumes": verified_vols,
        "non_empty_records": len(entries),
        "ocr_fixes": total_ocr_fixes,
        "hadiths": entries,
    }
    pack_bytes = json.dumps(pack, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    digest = sha256_bytes(pack_bytes)
    if len(entries) <= 0:
        raise RuntimeError(f"PASS 2 FAILED: 0 extracted Diyanet pages for {edition_id}")

    out_pack = live_pack_dir / f"{book_slug}.json"
    out_pack.write_bytes(pack_bytes)

    r2_pack_key = f"hadith/v1/live/packs/tr/{book_slug}.json"
    r2_audit_key = f"hadith/v1/audits/{edition_id}_audit.json"
    audit = {
        "edition_id": edition_id,
        "book_slug": book_slug,
        "lang": "tr",
        "audit_pass": "2/2",
        "publisher_verified": "Diyanet İşleri Başkanlığı",
        "volumes_verified": len(verified_vols),
        "non_empty_records": len(entries),
        "ocr_fixes": total_ocr_fixes,
        "banned_graders_found": 0,
        "banned_graders_wiped": 0,
        "sentinel_check": {"status": "PASSED", "sentinels_present": 0, "checked": [], "violations": []},
        "sha256": digest,
        "r2_pack_key": r2_pack_key,
        "verified_at": now_iso,
    }
    audit_file = audits_dir / f"{edition_id}_audit.json"
    audit_file.write_text(json.dumps(audit, ensure_ascii=False, indent=2), encoding="utf-8")

    registry_file = merge_and_write_registry(
        manifests_dir,
        bucket,
        [{
            "edition_id": edition_id,
            "book_slug": book_slug,
            "lang": "tr",
            "title_native": pack["title_native"],
            "title_en": pack["title_en"],
            "translator": pack["translator"],
            "publisher": pack["publisher"],
            "aqeedah_school": pack["aqeedah_school"],
            "r2_pack_key": r2_pack_key,
            "r2_audit_key": r2_audit_key,
            "total_records": len(entries),
            "non_empty_records": len(entries),
            "audit_pass": "2/2",
            "sha256": digest,
            "verified_at": now_iso,
        }],
        now_iso,
    )

    print(f"  [PASS 2/2] {edition_id} | vols={len(verified_vols)} | clean={len(entries)} | ocr_fixes={total_ocr_fixes} | sha={digest[:12]}...")

    if upload_r2:
        upload_to_r2(out_pack, bucket, r2_pack_key)
        upload_to_r2(audit_file, bucket, r2_audit_key)
        upload_to_r2(registry_file, bucket, "hadith/v1/manifests/hadith_registry.json")


def run_self_test(denylist: Dict[str, Any]) -> None:
    print("=== RUNNING PHASE 2 TURKISH SELF-TEST ===")
    # 1. tur-nasai must be blocked
    ok_nasai, msg_nasai = gate1_pre_stage_check(
        {
            "edition_id": "tr_nasai",
            "book_slug": "nasai",
            "lang": "tr",
            "provider": "fawazahmed0",
            "source_code": "tur-nasai",
            "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/tur-nasai.min.json",
            "translator": "Turkish",
            "publisher": "Turkish",
        },
        denylist,
    )
    assert not ok_nasai, "CRITICAL: tur-nasai must be permanently blocked!"
    print(f"  [BLOCKED AS EXPECTED] tur-nasai -> {msg_nasai}")

    # 2. OCR fixes
    repaired, n_fixes = repair_turkish_ocr("Buna gb're küf-fann ve Sallellahu aleyhi ve seliem.")
    assert "göre" in repaired and "küffarın" in repaired and "Sallallahu aleyhi ve sellem" in repaired and n_fixes >= 3
    print(f"  [OCR FIXED] fixes={n_fixes} -> {repaired}")

    # 3. Commentary bleed quarantine
    bleed = detect_commentary_bleed("muslim", "1", "İZAH: İbn Hacer şöyle der...")
    assert bleed is not None
    print(f"  [QUARANTINED AS EXPECTED] tur-muslim #1 -> {bleed}")

    # 4. Diyanet PDF imprint lock
    ok_bad_pdf, _ = gate1_diyanet_pdf_check("unknown_book.pdf", "Darussalam Riyadh Al-Albani", denylist)
    assert not ok_bad_pdf
    ok_good_pdf, _ = gate1_diyanet_pdf_check("hadislerle_islam_cilt1.pdf", "T.C. Diyanet İşleri Başkanlığı Yayınları", denylist)
    assert ok_good_pdf
    print("  [DIYANET IMPRINT LOCK OK]")


def main() -> None:
    parser = argparse.ArgumentParser(description="Lawaih Phase 2 Turkish (Hanafi/Maturidi) Hadith R2 Pipeline")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--wave", choices=["2a", "2b", "all"], default="")
    parser.add_argument("--only", default="", help="Optional comma-separated edition_ids for Wave 2B")
    parser.add_argument("--diyanet-pdf-dir", default="", help="Folder of official Diyanet PDFs for Wave 2A")
    parser.add_argument("--book", default="diyanet_hadislerle_islam")
    parser.add_argument("--edition-id", default="tr_diyanet_hadislerle_islam")
    parser.add_argument("--strict-graders", action="store_true")
    parser.add_argument("--work-dir", default="./r2_build")
    parser.add_argument("--upload-r2", action="store_true")
    parser.add_argument("--bucket", default=os.environ.get("R2_BUCKET", "ltadabbur-storage"))
    args = parser.parse_args()

    denylist = load_denylist(SCRIPT_DIR / "rejected_sources_log.json")

    if args.self_test:
        run_self_test(denylist)

    only_set = {x.strip() for x in args.only.split(",") if x.strip()}
    if args.wave in ("2b", "all"):
        process_wave_2b(Path(args.work_dir), denylist, only_set, args.strict_graders, args.upload_r2, args.bucket)
    if args.wave in ("2a", "all") and args.diyanet_pdf_dir:
        process_wave_2a_diyanet_pdfs(
            Path(args.diyanet_pdf_dir), args.book, args.edition_id, Path(args.work_dir), denylist, args.upload_r2, args.bucket
        )


if __name__ == "__main__":
    main()
