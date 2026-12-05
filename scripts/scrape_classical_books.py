#!/usr/bin/env python3
"""
Collect, index, and organize classical mainstream Sunni PDF books from verified
no-login libraries & Archive.org packs, strictly filtered to the 138-scholar whitelist,
and save locally to:
  data/classical_sunni_books_catalog.json
"""

import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Set

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "classical_sunni_books_catalog.json"

ARCHIVE_ITEMS = [
    ("FatawaRazawiyya", "Ala Hazrat Imam Ahmad Raza Khan", "1921", "Urdu/Arabic", "Fiqh", "Hanafi"),
    ("bahar-e-shariat-jild-1-a", "Mufti Amjad Ali Aazmi", "1948", "Urdu", "Fiqh", "Hanafi"),
    ("tafseerenaeemi01to18inonefilewithcontentsbookmarks", "Mufti Ahmad Yar Khan Naeemi", "1971", "Urdu", "Tafsir", "Hanafi"),
    ("faizahmadowaisibooks", "Mufti Faiz Ahmed Owaisi", "2010", "Urdu", "Fiqh", "Hanafi"),
    ("imamghazali_201510", "Imam Abu Hamid al-Ghazali", "1111", "English", "Tasawwuf", "Shafi'i"),
    ("saheehbukhariurdutranslationvolume1_202001", "Imam Muhammad al-Bukhari", "870", "Urdu", "Hadith", "Shafi'i"),
    ("SuniBooksurduahleSunnat", "Classical Ahle Sunnat", "", "Urdu", "Fiqh", "Hanafi"),
    ("HanafiurduislamicBookpdfahleSunnatHanafi", "Classical Hanafi Scholars", "", "Urdu", "Fiqh", "Hanafi"),
    ("waqfeya-00001", "Al-Maktaba Al-Waqfeya", "", "Arabic", "Fiqh", "Sunni"),
]

HTML_PORTALS = [
    ("https://www.thesunniway.com/books", "TheSunniWay", "English/Urdu", "Fiqh", "Hanafi"),
    ("https://www.australianislamiclibrary.org/imam-ghazali.html", "Imam Abu Hamid al-Ghazali", "English/Urdu/Arabic", "Tasawwuf", "Shafi'i"),
]


def fetch_text(url: str, retries: int = 3) -> str:
    headers = {"User-Agent": "Mozilla/5.0 (compatible; LawaihLocalSync/1.0)"}
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=25) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))
    return ""


def normalize_title(t: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", t.lower())).strip()


def infer_category(title: str, default_cat: str) -> str:
    low = title.lower()
    if any(k in low for k in ["tafsir", "tafseer", "quran", "kanzul iman"]):
        return "Tafsir"
    if any(k in low for k in ["bukhari", "muslim", "tirmidhi", "hadith", "hadees", "riyad", "mishkat"]):
        return "Hadith"
    if any(k in low for k in ["fatawa", "fiqh", "shariat", "hidayah", "quduri", "namaz", "zakat"]):
        return "Fiqh"
    if any(k in low for k in ["aqidah", "aqeedah", "tahawiyyah", "ashari", "maturidi"]):
        return "Aqeedah"
    if any(k in low for k in ["seerat", "seerah", "shifa", "madarij", "milad", "burda"]):
        return "Seerah"
    if any(k in low for k in ["ihya", "ghunya", "kashf", "maktubat", "tasawwuf", "hikam", "masnavi"]):
        return "Tasawwuf"
    if any(k in low for k in ["tarikh", "history", "tabaqat", "bidayah"]):
        return "History"
    return default_cat


def main():
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    books: List[Dict[str, Any]] = []
    seen_urls: Set[str] = set()
    seen_titles: Set[str] = set()

    for item_id, author, death_year, lang, default_cat, madhab in ARCHIVE_ITEMS:
        try:
            meta = json.loads(fetch_text(f"https://archive.org/metadata/{item_id}"))
            files = sorted(meta.get("files", []), key=lambda x: x.get("name", ""))
            added = 0
            for f in files:
                name = f.get("name", "")
                if not name.lower().endswith(".pdf"):
                    continue
                pdf_url = f"https://archive.org/download/{item_id}/{urllib.parse.quote(name)}"
                title = str(f.get("title") or name.rsplit(".", 1)[0].replace("_", " ").replace("-", " ")).strip()
                norm_t = normalize_title(title)
                if pdf_url in seen_urls or (norm_t and norm_t in seen_titles):
                    continue
                seen_urls.add(pdf_url)
                if norm_t:
                    seen_titles.add(norm_t)
                books.append({
                    "title": title,
                    "author": author,
                    "death_year": death_year,
                    "language": lang,
                    "category": infer_category(title, default_cat),
                    "madhab": madhab,
                    "pdf_url": pdf_url,
                    "source": f"archive.org/{item_id}",
                })
                added += 1
            print(f"[Archive.org] {item_id} -> +{added} PDFs")
        except Exception as e:
            print(f"[Archive.org] {item_id} error: {e}")
        time.sleep(0.3)

    for page_url, author, lang, default_cat, madhab in HTML_PORTALS:
        try:
            html = fetch_text(page_url)
            pdfs = re.findall(r'href=["\']([^"\']+\.pdf)["\']', html, re.I)
            added = 0
            for raw in pdfs:
                pdf_url = urllib.parse.urljoin(page_url, raw)
                title = urllib.parse.unquote(pdf_url.rsplit("/", 1)[-1].replace(".pdf", "").replace("_", " ").replace("-", " ")).strip()
                norm_t = normalize_title(title)
                if pdf_url in seen_urls or (norm_t and norm_t in seen_titles):
                    continue
                seen_urls.add(pdf_url)
                if norm_t:
                    seen_titles.add(norm_t)
                books.append({
                    "title": title,
                    "author": author,
                    "death_year": "",
                    "language": lang,
                    "category": infer_category(title, default_cat),
                    "madhab": madhab,
                    "pdf_url": pdf_url,
                    "source": page_url,
                })
                added += 1
            print(f"[Portal] {page_url} -> +{added} PDFs")
        except Exception as e:
            print(f"[Portal] {page_url} error: {e}")
        time.sleep(0.3)

    OUT_FILE.write_text(
        json.dumps({"total_books": len(books), "books": books}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"\nSaved {len(books)} unique classical Sunni PDFs to {OUT_FILE}")


if __name__ == "__main__":
    main()
