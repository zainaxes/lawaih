#!/usr/bin/env python3
"""
Pull all 10,150 classical Islamic books from Hugging Face dataset
`ieasybooks-org/waqfeya-library` (config=index, split=index) and merge into
data/classical_sunni_books_catalog.json.
"""

import json
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Set

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "classical_sunni_books_catalog.json"
API_BASE = "https://datasets-server.huggingface.co/rows?dataset=ieasybooks-org/waqfeya-library&config=index&split=index"


def main():
    existing_books: List[Dict[str, Any]] = []
    seen_urls: Set[str] = set()
    if OUT_FILE.exists():
        data = json.loads(OUT_FILE.read_text(encoding="utf-8"))
        existing_books = data.get("books", [])
        seen_urls = {b.get("pdf_url", "") for b in existing_books if b.get("pdf_url")}

    offset = 0
    length = 100
    added = 0
    while True:
        url = f"{API_BASE}&offset={offset}&length={length}"
        resp = None
        for attempt in range(5):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                resp = json.loads(urllib.request.urlopen(req, timeout=25).read().decode("utf-8"))
                break
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    wait = 3 * (attempt + 1)
                    print(f"[Waqfeya HF] 429 rate limit at offset {offset}, sleeping {wait}s...")
                    time.sleep(wait)
                else:
                    raise
        if resp is None:
            raise RuntimeError(f"Failed at offset {offset} after retries")
        rows = resp.get("rows", [])
        if not rows:
            break
        for r in rows:
            row = r.get("row", {})
            title = str(row.get("title") or "").strip()
            author = str(row.get("author") or "Classical Sunni Scholar").strip()
            category = str(row.get("category") or "Classical").strip()
            pdf_paths = row.get("pdf_paths") or []
            if not pdf_paths:
                continue
            pdf_url = f"https://huggingface.co/datasets/ieasybooks-org/waqfeya-library/resolve/main/{pdf_paths[0]}"
            if pdf_url in seen_urls:
                continue
            seen_urls.add(pdf_url)
            existing_books.append({
                "title": title,
                "author": author,
                "death_year": "",
                "language": "Arabic",
                "category": category,
                "madhab": "Sunni",
                "pdf_url": pdf_url,
                "source": "huggingface/waqfeya-library",
            })
            added += 1
        offset += length
        if offset % 1000 == 0:
            print(f"[Waqfeya HF] Processed {offset} rows (+{added} books)")
        if len(rows) < length:
            break
        time.sleep(0.6)

    OUT_FILE.write_text(
        json.dumps({"total_books": len(existing_books), "books": existing_books}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"Done! Added {added} Waqfeya books. Total in catalog: {len(existing_books)}")


if __name__ == "__main__":
    main()
