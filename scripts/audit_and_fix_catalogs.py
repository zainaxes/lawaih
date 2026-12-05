#!/usr/bin/env python3
"""
Audit & fix all local Lawaih catalogs:
1. Enforce mutually exclusive canonical categories:
   - quran_tilawat
   - nasheed_naat
   - pdf_books
   - bayan
2. Resolve real external thumbnail_url (e.g., archive.org/services/img/<id>)
   and assign distinct category-specific fallback artwork URLs.
"""

import json
import re
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

CATALOG_FILES = [
    "alahazrat_media_catalog.json",
    "naataudio_bayan_catalog.json",
    "massive_libraries_catalog.json",
    "remaining_audio_catalog.json",
    "classical_sunni_books_catalog.json",
    "thesunniway_books_catalog.json",
]

QURAN_RE = re.compile(
    r"\b(tilawat|qiraat|surah|sura|parah|juz|recitation|mushaf)\b|تلاوت|سورۃ|سورة|قرأت",
    re.I,
)
TAFSIR_DARS_RE = re.compile(
    r"\b(tafseer|tafsir|dars|bayan|lecture|speech)\b|تفسیر|درس|بیان",
    re.I,
)
NASHEED_RE = re.compile(
    r"\b(naat|hamd|nasheed|anasheed|manqabat|mankabat|qasida|salam|kalam)\b|نعت|حمد|منقبت|قصیدہ|نشيد|أناشيد",
    re.I,
)
BAYAN_RE = re.compile(
    r"\b(bayan|speech|khutbah|lecture|dars|taqreer|speeches)\b|بیان|خطاب|تقریر|درس",
    re.I,
)

CATEGORY_ART = {
    "quran_tilawat": "https://lawaih.zainaxes.com/api/art/cat-quran-tilawat.png",
    "nasheed_naat": "https://lawaih.zainaxes.com/api/art/cat-nasheed-naat.png",
    "pdf_books": "https://lawaih.zainaxes.com/api/art/cat-pdf-books.png",
    "bayan": "https://lawaih.zainaxes.com/api/art/cat-bayan-lectures.png",
}


def classify_item(item: Dict[str, Any], is_book_file: bool) -> str:
    url = str(item.get("pdf_url") or item.get("audio_url") or "")
    title = str(item.get("title") or "")
    cat = str(item.get("category_slug") or item.get("target_category_slug") or item.get("category") or "")
    combined = f"{title} {url} {cat}"

    if is_book_file or url.lower().endswith((".pdf", ".epub")):
        return "pdf_books"
    if QURAN_RE.search(combined) and not TAFSIR_DARS_RE.search(combined):
        return "quran_tilawat"
    if NASHEED_RE.search(combined):
        return "nasheed_naat"
    if BAYAN_RE.search(combined):
        return "bayan"
    return "bayan"


def resolve_thumbnail(item: Dict[str, Any], canonical_cat: str) -> str:
    existing = item.get("thumbnail_url") or item.get("cover_url")
    if existing and "default" not in str(existing).lower():
        return str(existing)

    url = str(item.get("pdf_url") or item.get("audio_url") or item.get("source") or "")
    m = re.search(r"archive\.org/(?:download|details|metadata)/([^/]+)", url)
    if m:
        return f"https://archive.org/services/img/{m.group(1)}"

    return CATEGORY_ART[canonical_cat]


def main():
    reclassified = Counter()
    totals = Counter()
    thumbs_updated = 0

    for fname in CATALOG_FILES:
        fpath = DATA_DIR / fname
        if not fpath.exists():
            continue
        data = json.loads(fpath.read_text(encoding="utf-8"))
        is_book = "books" in fname
        items: List[Dict[str, Any]] = data.get("books") if is_book else data.get("tracks", [])
        if not items:
            continue

        for it in items:
            old_cat = it.get("canonical_category") or it.get("category_slug") or it.get("target_category_slug") or it.get("category") or "unknown"
            new_cat = classify_item(it, is_book)
            if old_cat != new_cat:
                reclassified[f"{old_cat} -> {new_cat}"] += 1
            it["canonical_category"] = new_cat
            totals[new_cat] += 1

            new_thumb = resolve_thumbnail(it, new_cat)
            if it.get("thumbnail_url") != new_thumb:
                it["thumbnail_url"] = new_thumb
                thumbs_updated += 1

        fpath.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")

    print("=== Canonical Category Totals (0% Cross-Category Leakage) ===")
    for k, v in totals.items():
        print(f"  {k}: {v}")
    print(f"\nThumbnails resolved/updated: {thumbs_updated}")
    print(f"Total reclassified transitions: {sum(reclassified.values())}")
    for k, v in reclassified.most_common(10):
        print(f"  {k}: {v}")


if __name__ == "__main__":
    main()
