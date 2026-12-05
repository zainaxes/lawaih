#!/usr/bin/env python3
"""
Scrape ALL articles and their full category hierarchy (main, sub, uncategorized, sisters)
from https://alahazrat.net/articles/ via WordPress REST API and save locally to:
  data/alahazrat_articles_catalog.json
"""

import html as html_lib
import json
import re
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "alahazrat_articles_catalog.json"
BASE_API = "https://alahazrat.net/wp-json/wp/v2"


def fetch_json_with_headers(url: str, retries: int = 3):
    headers = {"User-Agent": "Mozilla/5.0 (compatible; LawaihLocalSync/1.0)"}
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                total_pages = int(resp.headers.get("X-WP-TotalPages", "1"))
                total_items = int(resp.headers.get("X-WP-Total", str(len(data))))
                return data, total_pages, total_items
        except urllib.error.HTTPError as e:
            if e.code == 400:
                return [], 0, 0
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))
    return [], 0, 0


def strip_html(raw: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw or "")
    return re.sub(r"\s+", " ", html_lib.unescape(text)).strip()


def fetch_all_categories() -> Dict[int, Dict[str, Any]]:
    cats: Dict[int, Dict[str, Any]] = {}
    page = 1
    while True:
        data, total_pages, _ = fetch_json_with_headers(f"{BASE_API}/categories?per_page=100&page={page}")
        if not data:
            break
        for c in data:
            cats[c["id"]] = {
                "id": c["id"],
                "name": html_lib.unescape(c["name"]).strip(),
                "slug": c["slug"],
                "parent_id": c["parent"],
                "count": c["count"],
            }
        if page >= total_pages:
            break
        page += 1
        time.sleep(0.3)
    return cats


def fetch_all_posts(cats: Dict[int, Dict[str, Any]]) -> List[Dict[str, Any]]:
    articles: List[Dict[str, Any]] = []
    seen_ids = set()
    page = 1
    total_expected = None

    while True:
        data, total_pages, total_items = fetch_json_with_headers(
            f"{BASE_API}/posts?per_page=100&page={page}&_fields=id,date,slug,link,title,excerpt,content,categories"
        )
        if total_expected is None:
            total_expected = total_items
            print(f"[Articles] Total posts reported by API: {total_expected} across {total_pages} pages")

        if not data:
            break

        for p in data:
            pid = p["id"]
            if pid in seen_ids:
                continue
            seen_ids.add(pid)

            cat_ids = p.get("categories") or []
            cat_objs = [cats[cid] for cid in cat_ids if cid in cats]
            cat_slugs = [c["slug"] for c in cat_objs] if cat_objs else ["uncategorized"]
            cat_names = [c["name"] for c in cat_objs] if cat_objs else ["Uncategorized"]

            articles.append({
                "id": pid,
                "title": strip_html(p.get("title", {}).get("rendered", "")),
                "slug": p.get("slug", ""),
                "url": p.get("link", ""),
                "published_at": p.get("date", ""),
                "category_ids": cat_ids,
                "category_slugs": cat_slugs,
                "category_names": cat_names,
                "excerpt": strip_html(p.get("excerpt", {}).get("rendered", "")),
                "content_html": p.get("content", {}).get("rendered", ""),
            })

        print(f"  Fetched page {page}/{total_pages} ({len(articles)} articles so far)")
        if page >= total_pages:
            break
        page += 1
        time.sleep(0.3)

    return articles


def main():
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    cats = fetch_all_categories()
    print(f"[Categories] Loaded {len(cats)} article categories (main, sub, uncategorized)")

    articles = fetch_all_posts(cats)

    payload = {
        "source": "https://alahazrat.net/articles/",
        "total_categories": len(cats),
        "total_articles": len(articles),
        "categories": list(cats.values()),
        "articles": articles,
    }
    OUT_FILE.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nDone! Saved {len(articles)} articles and {len(cats)} categories to {OUT_FILE}")


if __name__ == "__main__":
    main()
