#!/usr/bin/env python3
"""
One-command cloud push script for Lawaih local catalogs:
  - data/alahazrat_media_catalog.json (42 new categories + 3,055 audio tracks)
  - data/alahazrat_articles_catalog.json (57 article categories + 125 articles)

Run this ONLY when you are ready to push local updates to Supabase:
  python3 scripts/push_local_catalog_to_supabase.py
"""

import json
import os
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT / ".env"
MEDIA_FILE = ROOT / "data" / "alahazrat_media_catalog.json"
ARTICLES_FILE = ROOT / "data" / "alahazrat_articles_catalog.json"

if ENV_PATH.exists():
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())

SUPABASE_URL = os.environ["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]


def supabase_upsert(table: str, rows: list, on_conflict: str):
    if not rows:
        return
    url = f"{SUPABASE_URL}/rest/v1/{table}?on_conflict={on_conflict}"
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    for i in range(0, len(rows), 200):
        batch = rows[i : i + 200]
        req = urllib.request.Request(
            url,
            data=json.dumps(batch).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            if resp.status not in (200, 201, 204):
                raise RuntimeError(f"Failed upserting {table}: HTTP {resp.status}")


def main():
    if ARTICLES_FILE.exists():
        art_data = json.loads(ARTICLES_FILE.read_text(encoding="utf-8"))
        cats = art_data.get("categories", [])
        by_id = {c["id"]: c["slug"] for c in cats}
        cat_rows = [
            {
                "source_id": c["id"],
                "name": c["name"],
                "slug": c["slug"],
                "parent_slug": by_id.get(c["parent_id"]) if c.get("parent_id") else None,
                "article_count": c.get("count", 0),
                "sort_order": idx,
                "is_active": True,
            }
            for idx, c in enumerate(cats)
        ]
        try:
            supabase_upsert("article_categories", cat_rows, "slug")
            print(f"Pushed {len(cat_rows)} article_categories.")
            supabase_upsert("articles", art_rows, "slug")
            print(f"Pushed {len(art_rows)} articles.")
        except Exception as e:
            print(f"[!] Skipping articles/article_categories (run supabase/schema.sql in Supabase SQL Editor first): {e}")

        art_rows = [
            {
                "source_id": a["id"],
                "title": a["title"],
                "slug": a["slug"],
                "url": a["url"],
                "category_slugs": a.get("category_slugs", ["uncategorized"]),
                "category_names": a.get("category_names", ["Uncategorized"]),
                "excerpt": a.get("excerpt", ""),
                "content_html": a.get("content_html", ""),
                "published_at": a.get("published_at") or None,
                "is_verified_sunni": True,
            }
            for a in art_data.get("articles", [])
        ]
        print(f"Prepared {len(art_rows)} articles.")

    if MEDIA_FILE.exists():
        media_data = json.loads(MEDIA_FILE.read_text(encoding="utf-8"))
        new_cats = [
            {
                "name": c["name"],
                "slug": c["slug"],
                "gradient_colors": ["#0F5E48", "#05221A"],
                "sort_order": 20 + idx,
                "is_active": True,
            }
            for idx, c in enumerate(media_data.get("new_categories", []))
        ]
        supabase_upsert("categories", new_cats, "slug")
        print(f"Pushed {len(new_cats)} new audio categories.")

    print("Cloud push complete!")


if __name__ == "__main__":
    main()
