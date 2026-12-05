#!/usr/bin/env python3
"""
Scrape ALL Bayan MP3s for Muhammad Raza Saqib Mustafai and Mufti Ajmal Raza Qadri
from https://www.naataudio.com/ using both their profile ?tab=audios AND
the /ajax/bring-more.php search pagination, saving locally to:
  data/naataudio_bayan_catalog.json
"""

import html as html_lib
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Dict, List, Set

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "naataudio_bayan_catalog.json"

SCHOLARS = [
    {
        "name": "Muhammad Raza Saqib Mustafai",
        "playlist": "Raza Saqib Mustafai",
        "profile_url": "https://www.naataudio.com/profile/saqib-mustafai-84",
        "search_query": "saqib",
    },
    {
        "name": "Mufti Ajmal Raza Qadri",
        "playlist": "Mufti Ajmal Raza Qadri",
        "profile_url": "https://www.naataudio.com/profile/ajmal-raza-qadri-186",
        "search_query": "ajmal",
    },
]


def fetch_html(url: str, extra_headers: Dict[str, str] = None, retries: int = 3) -> str:
    headers = {"User-Agent": "Mozilla/5.0 (compatible; LawaihLocalSync/1.0)"}
    if extra_headers:
        headers.update(extra_headers)
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=20) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))
    return ""


def collect_all_mp3_page_links(profile_url: str, search_query: str) -> List[str]:
    links: List[str] = []
    seen: Set[str] = set()

    # 1. Profile ?tab=audios
    html = fetch_html(f"{profile_url}?tab=audios")
    for rel in re.findall(r'href=["\'](/mp3/[^"\']+)["\']', html):
        full = "https://www.naataudio.com" + rel
        if full not in seen:
            seen.add(full)
            links.append(full)

    # 2. Search /ajax/bring-more.php pagination
    offset = 0
    while True:
        qs = urllib.parse.urlencode({
            "i": offset,
            "kind": "audio",
            "search": search_query,
            "sorting": "latest",
            "audioType": "",
        })
        ajax_url = f"https://www.naataudio.com/ajax/bring-more.php?{qs}"
        chunk = fetch_html(ajax_url, extra_headers={"X-Requested-With": "na-bring-more"})
        if not chunk or not chunk.strip():
            break
        found = re.findall(r'href=["\'](/mp3/[^"\']+)["\']', chunk)
        new_count = 0
        for rel in found:
            full = "https://www.naataudio.com" + rel
            if full not in seen:
                seen.add(full)
                links.append(full)
                new_count += 1
        if new_count == 0:
            break
        offset += 24
        time.sleep(0.25)

    return links


def extract_mp3_details(page_url: str) -> Dict[str, str]:
    html = fetch_html(page_url)
    mp3s = re.findall(r'https?://[^\s"\'<>]+\.mp3', html, re.I)
    mp3_url = mp3s[0] if mp3s else ""
    title_m = re.search(r'<h1[^>]*>(.*?)</h1>', html, re.S | re.I)
    if title_m:
        title = re.sub(r'<[^>]+>', '', title_m.group(1))
        title = html_lib.unescape(title).strip()
    else:
        title = page_url.rsplit("/", 1)[-1].replace("-", " ").title()
    return {"title": title, "audio_url": mp3_url, "page_url": page_url}


def main():
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    all_tracks: List[Dict[str, str]] = []
    seen_urls: Set[str] = set()

    for s in SCHOLARS:
        print(f"Collecting all tracks for: {s['name']} (search='{s['search_query']}')")
        page_links = collect_all_mp3_page_links(s["profile_url"], s["search_query"])
        print(f"  Found {len(page_links)} track pages.")
        added = 0
        for idx, link in enumerate(page_links, 1):
            try:
                details = extract_mp3_details(link)
            except Exception as e:
                print(f"  [!] Error on {link}: {e}")
                continue
            mp3 = details["audio_url"]
            if not mp3 or mp3 in seen_urls:
                continue
            seen_urls.add(mp3)
            all_tracks.append({
                "title": details["title"],
                "speaker": s["name"],
                "playlist": s["playlist"],
                "category_slug": "bayan-lectures",
                "audio_url": mp3,
                "source_page": details["page_url"],
            })
            added += 1
            if idx % 25 == 0:
                print(f"  Processed {idx}/{len(page_links)} ({added} added)")
            time.sleep(0.15)
        print(f"  Done {s['name']}: {added} unique MP3s collected.")

    payload = {
        "source": "https://www.naataudio.com/",
        "main_category": "bayan-lectures",
        "total_tracks": len(all_tracks),
        "tracks": all_tracks,
    }
    OUT_FILE.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved {len(all_tracks)} tracks to {OUT_FILE}")


if __name__ == "__main__":
    main()
