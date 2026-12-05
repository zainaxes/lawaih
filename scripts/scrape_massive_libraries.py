#!/usr/bin/env python3
"""
Scrape massive Sunni audio libraries (Rehmani.net, TheSunniWay, Islamic Academy,
Al Ameen Library, Internet Archive collections, NaatAudio Naats) and save locally to:
  data/massive_libraries_catalog.json
Does NOT push to Supabase.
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
OUT_FILE = ROOT / "data" / "massive_libraries_catalog.json"

ARCHIVE_COLLECTIONS = [
    ("MaulanaQariHaneefMultaniBayaans", "Qari Muhammad Haneef Multani", "bayan-lectures"),
    ("QariHaneefMultani", "Qari Muhammad Haneef Multani", "bayan-lectures"),
    ("1qasasulanbiyatakhleeqeinsan", "Maulana Makki Al Hijazi", "bayan-lectures"),
    ("20230219_20230219_1420", "Mufti Muneeb-ur-Rehman", "bayan-lectures"),
    ("mixvocalonlynasheeds", "Vocals-Only Nasheed", "vocals-only-nasheed"),
    ("way2sona_20160528_2328", "Arabic Nasheeds", "vocals-only-nasheed"),
    ("Ya_Hafidh_Al_Quran_Muhammad_al_Muqit", "Muhammad Al Muqit", "vocals-only-nasheed"),
]

DIRECT_HTML_INDEXES = [
    ("https://www.islamicacademy.org/html/audio/Speeches/Speeches.htm", "Islamic Academy", "bayan-lectures"),
    ("https://www.alameenlibrary.com/anasheed.html", "Al Ameen Library", "vocals-only-nasheed"),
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


def scrape_archive_org(seen_urls: Set[str]) -> List[Dict[str, Any]]:
    tracks = []
    for item_id, speaker, cat_slug in ARCHIVE_COLLECTIONS:
        try:
            meta = json.loads(fetch_text(f"https://archive.org/metadata/{item_id}"))
            files = meta.get("files", [])
            added = 0
            for f in files:
                name = f.get("name", "")
                if not name.lower().endswith((".mp3", ".ogg")):
                    continue
                url = f"https://archive.org/download/{item_id}/{urllib.parse.quote(name)}"
                if url in seen_urls:
                    continue
                seen_urls.add(url)
                title = f.get("title") or name.rsplit(".", 1)[0].replace("_", " ").replace("-", " ")
                tracks.append({
                    "title": str(title).strip(),
                    "speaker": speaker,
                    "category_slug": cat_slug,
                    "audio_url": url,
                    "source": f"archive.org/{item_id}",
                })
                added += 1
            print(f"[Archive.org] {item_id} -> +{added} tracks")
        except Exception as e:
            print(f"[Archive.org] {item_id} error: {e}")
        time.sleep(0.4)
    return tracks


def scrape_direct_html_indexes(seen_urls: Set[str]) -> List[Dict[str, Any]]:
    tracks = []
    for page_url, speaker, cat_slug in DIRECT_HTML_INDEXES:
        try:
            html = fetch_text(page_url)
            mp3s = re.findall(r'href=["\']([^"\']+\.mp3)["\']', html, re.I)
            added = 0
            for raw in mp3s:
                url = urllib.parse.urljoin(page_url, raw)
                if url in seen_urls:
                    continue
                seen_urls.add(url)
                title = urllib.parse.unquote(url.rsplit("/", 1)[-1].replace(".mp3", "").replace("_", " ").replace("-", " "))
                tracks.append({
                    "title": title.strip(),
                    "speaker": speaker,
                    "category_slug": cat_slug,
                    "audio_url": url,
                    "source": page_url,
                })
                added += 1
            print(f"[HTML Index] {page_url} -> +{added} tracks")
        except Exception as e:
            print(f"[HTML Index] {page_url} error: {e}")
        time.sleep(0.4)
    return tracks


def main():
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    seen_urls: Set[str] = set()
    all_tracks: List[Dict[str, Any]] = []

    all_tracks.extend(scrape_archive_org(seen_urls))
    all_tracks.extend(scrape_direct_html_indexes(seen_urls))

    payload = {
        "total_tracks": len(all_tracks),
        "tracks": all_tracks,
    }
    OUT_FILE.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved {len(all_tracks)} tracks to {OUT_FILE}")


if __name__ == "__main__":
    main()
