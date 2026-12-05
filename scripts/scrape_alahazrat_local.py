#!/usr/bin/env python3
"""
Supervised local scraper for https://alahazrat.net/media/
Scrapes all categories, deduplicates against existing Supabase tracks and within-scrape,
maps to existing Lawaih categories or defines new ones, and saves locally to:
  data/alahazrat_media_catalog.json
Does NOT write to Supabase.
"""

import html as html_lib
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT / ".env"
OUT_FILE = ROOT / "data" / "alahazrat_media_catalog.json"

if ENV_PATH.exists():
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())

SUPABASE_URL = os.environ.get("EXPO_PUBLIC_SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")

# Map alahazrat.net wpfc_category -> existing Lawaih category slug
EXISTING_CATEGORY_MAP = {
    "naat": "naat-sharif",
    "mankabat": "manqabat",
    "seerat-un-nabi": "seerah-durood",
    "durood-sharif": "seerah-durood",
    "hamd": "hamd",
    "speeches": "bayan-lectures",
    "al-quran": "quran-tilawat",
    "dars-e-quran": "tafsir-dars",
    "kids-corner": "kids-tarbiyah",
}


def fetch_html(url: str, retries: int = 3) -> str:
    headers = {"User-Agent": "Mozilla/5.0 (compatible; LawaihLocalSync/1.0)"}
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=25) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except Exception as e:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))
    return ""


def normalize_text(val: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\s]", " ", val.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_mp3_url(url: str) -> str:
    url = url.strip()
    if url.startswith("http://"):
        url = "https://" + url[7:]
    return url


def fetch_existing_supabase_tracks() -> Tuple[Set[str], Set[str]]:
    """Read-only fetch of existing track URLs and normalized titles from Supabase."""
    seen_urls: Set[str] = set()
    seen_titles: Set[str] = set()
    if not SUPABASE_URL or not SUPABASE_KEY:
        print("[!] Supabase env vars not set; skipping remote dedup check.")
        return seen_urls, seen_titles

    offset = 0
    limit = 1000
    while True:
        api_url = f"{SUPABASE_URL}/rest/v1/tracks?select=title,audio_64k_url,audio_320k_url&limit={limit}&offset={offset}"
        req = urllib.request.Request(
            api_url,
            headers={
                "apikey": SUPABASE_KEY,
                "Authorization": f"Bearer {SUPABASE_KEY}",
            },
        )
        with urllib.request.urlopen(req, timeout=25) as resp:
            rows = json.loads(resp.read().decode("utf-8"))
        if not rows:
            break
        for r in rows:
            for u in (r.get("audio_64k_url"), r.get("audio_320k_url")):
                if u:
                    seen_urls.add(normalize_mp3_url(u))
            if r.get("title"):
                seen_titles.add(normalize_text(r["title"]))
        if len(rows) < limit:
            break
        offset += limit

    print(f"[Supabase] Loaded {len(seen_urls)} existing audio URLs and {len(seen_titles)} titles for dedup.")
    return seen_urls, seen_titles


def get_all_categories() -> List[Dict[str, Any]]:
    html = fetch_html("https://alahazrat.net/media/")
    m = re.search(r'name=["\']wpfc_category["\'].*?</select>', html, re.S)
    if not m:
        raise RuntimeError("Could not find wpfc_category <select> on https://alahazrat.net/media/")
    opts = re.findall(r'<option[^>]*value=["\']([^"\']*)["\'][^>]*>([^<]+)</option>', m.group(0))
    categories = []
    for slug, raw_label in opts:
        if not slug:
            continue
        label = html_lib.unescape(raw_label).strip()
        count_m = re.search(r"\((\d+)\)\s*$", label)
        expected_count = int(count_m.group(1)) if count_m else 0
        clean_name = re.sub(r"\s*\(\d+\)\s*$", "", label).strip()
        categories.append({
            "source_slug": slug,
            "name": clean_name,
            "expected_count": expected_count,
            "target_slug": EXISTING_CATEGORY_MAP.get(slug, slug),
            "is_existing_category": slug in EXISTING_CATEGORY_MAP,
        })
    return categories


def parse_media_items(page_html: str) -> List[Dict[str, str]]:
    """Extract media cards from a wpfc_media listing page."""
    items = []
    # Split by article or wpfc_media post blocks
    blocks = re.split(r'<article\b[^>]*>', page_html)
    if len(blocks) <= 1:
        # Fallback: find all mp3 links directly
        for mp3 in re.findall(r'https?://[^\s"\'<>]+\.mp3', page_html):
            norm = normalize_mp3_url(mp3)
            title = urllib.parse.unquote(norm.rsplit("/", 1)[-1].replace(".mp3", "").replace("_", " ").replace("-", " "))
            items.append({"title": title, "mp3_url": norm, "speaker": "Alahazrat Network"})
        return items

    for blk in blocks[1:]:
        mp3_matches = re.findall(r'https?://[^\s"\'<>]+\.mp3', blk)
        if not mp3_matches:
            continue
        mp3_url = normalize_mp3_url(mp3_matches[0])

        # Title from <h2> or <h3> or <a>
        title_m = re.search(r'<h[1-4][^>]*>\s*(?:<a[^>]*>)?([^<]+)(?:</a>)?\s*</h[1-4]>', blk, re.S)
        if title_m:
            title = html_lib.unescape(title_m.group(1)).strip()
        else:
            title = urllib.parse.unquote(mp3_url.rsplit("/", 1)[-1].replace(".mp3", "").replace("_", " ").replace("-", " "))

        # Speaker / Vocalist if present
        speaker_m = re.search(r'(?:Speaker|Vocalist|Reciter)\s*:\s*(?:<[^>]+>)*([^<\n]+)', blk, re.I)
        speaker = html_lib.unescape(speaker_m.group(1)).strip() if speaker_m else "Alahazrat Network"

        items.append({
            "title": title,
            "mp3_url": mp3_url,
            "speaker": speaker,
        })
    return items


def scrape_category(cat: Dict[str, Any], seen_urls: Set[str], seen_titles: Set[str]) -> Tuple[List[Dict[str, Any]], int, List[str]]:
    slug = cat["source_slug"]
    collected = []
    skipped_dups = 0
    errors = []
    page = 1

    while True:
        url = (
            f"https://alahazrat.net/media/?s=&post_type=wpfc_media"
            f"&wpfc_category={urllib.parse.quote(slug)}"
            f"&wpfc_vocalist=&wpfc_speaker=&wpfc_language=&wpfc_media_series="
            f"&paged={page}"
        )
        try:
            page_html = fetch_html(url)
        except Exception as e:
            errors.append(f"page {page}: {e}")
            break

        items = parse_media_items(page_html)
        if not items:
            break

        new_on_page = 0
        for it in items:
            mp3 = it["mp3_url"]
            norm_t = normalize_text(it["title"])
            if mp3 in seen_urls or (norm_t and norm_t in seen_titles):
                skipped_dups += 1
                continue
            seen_urls.add(mp3)
            if norm_t:
                seen_titles.add(norm_t)
            collected.append({
                "title": it["title"],
                "speaker": it["speaker"],
                "audio_url": mp3,
                "source_category": slug,
                "target_category_slug": cat["target_slug"],
            })
            new_on_page += 1

        # Check if there is a next page link
        has_next = bool(re.search(rf'(?:paged=|/page/){page + 1}\b', page_html))
        if not has_next:
            break
        page += 1
        time.sleep(0.4)

    return collected, skipped_dups, errors


def main():
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    seen_urls, seen_titles = fetch_existing_supabase_tracks()
    categories = get_all_categories()
    print(f"Found {len(categories)} categories on alahazrat.net/media/\n")

    all_tracks: List[Dict[str, Any]] = []
    new_categories: List[Dict[str, Any]] = []
    report = []

    for idx, cat in enumerate(categories, 1):
        tracks, dups, errs = scrape_category(cat, seen_urls, seen_titles)
        all_tracks.extend(tracks)
        if not cat["is_existing_category"]:
            new_categories.append({
                "slug": cat["target_slug"],
                "name": cat["name"],
                "source_slug": cat["source_slug"],
                "item_count": len(tracks),
            })
        status = f"[{idx}/{len(categories)}] {cat['source_slug']} -> {cat['target_slug']} ({'existing' if cat['is_existing_category'] else 'NEW'}): +{len(tracks)} new, {dups} dups skipped (expected ~{cat['expected_count']})"
        if errs:
            status += f" | ERRORS: {errs}"
        print(status)
        report.append({
            "source_slug": cat["source_slug"],
            "target_slug": cat["target_slug"],
            "is_existing": cat["is_existing_category"],
            "expected": cat["expected_count"],
            "added": len(tracks),
            "duplicates_skipped": dups,
            "errors": errs,
        })
        time.sleep(0.3)

    payload = {
        "source": "https://alahazrat.net/media/",
        "total_new_tracks": len(all_tracks),
        "new_categories": new_categories,
        "category_report": report,
        "tracks": all_tracks,
    }
    OUT_FILE.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved {len(all_tracks)} unique tracks and {len(new_categories)} new categories to {OUT_FILE}")


if __name__ == "__main__":
    main()
