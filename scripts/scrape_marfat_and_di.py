#!/usr/bin/env python3
"""
Scrape Marfat Digital Library (http://marfat.com/) and Dawat-e-Islami Books Library
(https://www.dawateislami.net/bookslibrary/ur) and merge into:
  data/classical_sunni_books_catalog.json
"""

import html as html_lib
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Set

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "classical_sunni_books_catalog.json"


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


def scrape_marfat(seen_urls: Set[str]) -> List[Dict[str, Any]]:
    books: List[Dict[str, Any]] = []
    home = fetch_text("http://marfat.com/")
    cat_ids = sorted(set(re.findall(r"BrowsePage\.aspx\?categoryId=([a-zA-Z0-9-]+)", home)))
    print(f"[Marfat] Found {len(cat_ids)} categories on home page.")

    for cid in cat_ids:
        url = f"http://marfat.com/BrowsePage.aspx?categoryId={cid}"
        try:
            html = fetch_text(url)
        except Exception as e:
            print(f"[Marfat] {cid} error: {e}")
            continue
        book_ids = sorted(set(re.findall(r"BookDetailPage\.aspx\?bookId=([a-zA-Z0-9-]+)", html)))
        added = 0
        for bid in book_ids:
            detail_url = f"http://marfat.com/BookDetailPage.aspx?bookId={bid}"
            if detail_url in seen_urls:
                continue
            seen_urls.add(detail_url)
            books.append({
                "title": f"Marfat Book {bid[:8]}",
                "author": "Marfat Digital Library",
                "death_year": "",
                "language": "Urdu/Arabic/Persian",
                "category": "Classical",
                "canonical_category": "pdf_books",
                "madhab": "Sunni",
                "pdf_url": detail_url,
                "thumbnail_url": "https://lawaih.zainaxes.com/api/art/cat-pdf-books.png",
                "source": "marfat.com",
            })
            added += 1
        print(f"[Marfat] category {cid[:8]} -> +{added} books")
        time.sleep(0.3)
    return books


def scrape_dawateislami_books(seen_urls: Set[str]) -> List[Dict[str, Any]]:
    books: List[Dict[str, Any]] = []
    try:
        html = fetch_text("https://www.dawateislami.net/bookslibrary/ur")
        links = sorted(set(re.findall(r'href=["\'](https?://www\.dawateislami\.net/bookslibrary/ur/[^"\']+)["\']', html)))
        for link in links:
            if link in seen_urls:
                continue
            seen_urls.add(link)
            title = urllib.parse.unquote(link.rsplit("/", 1)[-1].replace("-", " ")).strip()
            books.append({
                "title": title or "Dawat-e-Islami Book",
                "author": "Maktaba-tul-Madina",
                "death_year": "",
                "language": "Urdu",
                "category": "Classical",
                "canonical_category": "pdf_books",
                "madhab": "Hanafi",
                "pdf_url": link,
                "thumbnail_url": "https://lawaih.zainaxes.com/api/art/cat-pdf-books.png",
                "source": "dawateislami.net/bookslibrary",
            })
        print(f"[Dawat-e-Islami Books] -> +{len(books)} books")
    except Exception as e:
        print(f"[Dawat-e-Islami Books] error: {e}")
    return books


def main():
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    existing = json.loads(OUT_FILE.read_text(encoding="utf-8")).get("books", []) if OUT_FILE.exists() else []
    seen_urls: Set[str] = {b.get("pdf_url", "") for b in existing if b.get("pdf_url")}

    new_books = []
    new_books.extend(scrape_marfat(seen_urls))
    new_books.extend(scrape_dawateislami_books(seen_urls))
    existing.extend(new_books)

    OUT_FILE.write_text(
        json.dumps({"total_books": len(existing), "books": existing}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"\nAdded {len(new_books)} books. Total in catalog: {len(existing)}")


if __name__ == "__main__":
    main()
