#!/usr/bin/env python3
"""
Scrape Rehmani.net (speeches, naats, manqabats, salams, hamds),
TheSunniWay (speeches, naats, books/PDFs), and NaatAudio.com (naats)
and save locally to:
  data/remaining_audio_catalog.json
  data/thesunniway_books_catalog.json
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
AUDIO_OUT = ROOT / "data" / "remaining_audio_catalog.json"
BOOKS_OUT = ROOT / "data" / "thesunniway_books_catalog.json"


def fetch_text(url: str, extra_headers: Dict[str, str] = None, retries: int = 3) -> str:
    headers = {"User-Agent": "Mozilla/5.0 (compatible; LawaihLocalSync/1.0)"}
    if extra_headers:
        headers.update(extra_headers)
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


def scrape_rehmani_net(seen_urls: Set[str]) -> List[Dict[str, Any]]:
    tracks: List[Dict[str, Any]] = []
    categories = [
        ("speeches", "bayan-lectures"),
        ("naats", "naat-sharif"),
        ("manqabat", "manqabat"),
        ("salam", "salam"),
        ("hamd", "hamd"),
    ]
    for cat_slug, target_slug in categories:
        page = 1
        cat_added = 0
        while True:
            url = f"https://rehmani.net/media/categories/{cat_slug}/" if page == 1 else f"https://rehmani.net/media/categories/{cat_slug}/page/{page}/"
            try:
                html = fetch_text(url)
            except Exception:
                break
            mp3s = re.findall(r'https?://[^\s"\'<>]+\.mp3', html, re.I)
            new_on_page = 0
            for mp3 in mp3s:
                if mp3 in seen_urls:
                    continue
                seen_urls.add(mp3)
                title = urllib.parse.unquote(mp3.rsplit("/", 1)[-1].replace(".mp3", "").replace("_", " ").replace("-", " "))
                tracks.append({
                    "title": title.strip(),
                    "speaker": "Rehmani.net",
                    "category_slug": target_slug,
                    "audio_url": mp3,
                    "source": url,
                })
                cat_added += 1
                new_on_page += 1
            if new_on_page == 0 or f"/page/{page + 1}/" not in html:
                break
            page += 1
            time.sleep(0.3)
        print(f"[Rehmani.net] {cat_slug} -> +{cat_added} tracks ({page} pages)")
    return tracks


def scrape_thesunniway(seen_urls: Set[str]) -> tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    tracks: List[Dict[str, Any]] = []
    books: List[Dict[str, Any]] = []

    for path, target_slug in [("/speeches", "bayan-lectures"), ("/naats", "naat-sharif")]:
        try:
            html = fetch_text(f"https://www.thesunniway.com{path}")
            mp3s = re.findall(r'https?://[^\s"\'<>]+\.mp3', html, re.I)
            added = 0
            for mp3 in mp3s:
                if mp3 in seen_urls:
                    continue
                seen_urls.add(mp3)
                title = urllib.parse.unquote(mp3.rsplit("/", 1)[-1].replace(".mp3", "").replace("_", " ").replace("-", " "))
                tracks.append({
                    "title": title.strip(),
                    "speaker": "TheSunniWay",
                    "category_slug": target_slug,
                    "audio_url": mp3,
                    "source": f"https://www.thesunniway.com{path}",
                })
                added += 1
            print(f"[TheSunniWay] {path} -> +{added} tracks")
        except Exception as e:
            print(f"[TheSunniWay] {path} error: {e}")

    try:
        html = fetch_text("https://www.thesunniway.com/books")
        pdfs = re.findall(r'https?://[^\s"\'<>]+\.pdf', html, re.I)
        seen_pdfs: Set[str] = set()
        for pdf in pdfs:
            if pdf in seen_pdfs:
                continue
            seen_pdfs.add(pdf)
            title = urllib.parse.unquote(pdf.rsplit("/", 1)[-1].replace(".pdf", "").replace("_", " ").replace("-", " "))
            books.append({
                "title": title.strip(),
                "pdf_url": pdf,
                "source": "https://www.thesunniway.com/books",
            })
        print(f"[TheSunniWay] /books -> +{len(books)} PDFs")
    except Exception as e:
        print(f"[TheSunniWay] /books error: {e}")

    return tracks, books


def scrape_naataudio_naats(seen_urls: Set[str], max_pages: int = 30) -> List[Dict[str, Any]]:
    tracks: List[Dict[str, Any]] = []
    page_links: List[str] = []
    seen_pages: Set[str] = set()
    offset = 0

    for _ in range(max_pages):
        qs = urllib.parse.urlencode({
            "i": offset,
            "kind": "audio",
            "search": "",
            "sorting": "latest",
            "audioType": "naat",
        })
        try:
            chunk = fetch_text(
                f"https://www.naataudio.com/ajax/bring-more.php?{qs}",
                extra_headers={"X-Requested-With": "na-bring-more"},
            )
        except Exception:
            break
        if not chunk or not chunk.strip():
            break
        found = re.findall(r'href=["\'](/mp3/[^"\']+)["\']', chunk)
        new_count = 0
        for rel in found:
            full = "https://www.naataudio.com" + rel
            if full not in seen_pages:
                seen_pages.add(full)
                page_links.append(full)
                new_count += 1
        if new_count == 0:
            break
        offset += 24
        time.sleep(0.25)

    print(f"[NaatAudio Naats] Found {len(page_links)} track pages, extracting MP3s...")
    for idx, link in enumerate(page_links, 1):
        try:
            html = fetch_text(link)
            mp3s = re.findall(r'https?://[^\s"\'<>]+\.mp3', html, re.I)
            if not mp3s:
                continue
            mp3 = mp3s[0]
            if mp3 in seen_urls:
                continue
            seen_urls.add(mp3)
            title_m = re.search(r'<h1[^>]*>(.*?)</h1>', html, re.S | re.I)
            title = html_lib.unescape(re.sub(r'<[^>]+>', '', title_m.group(1))).strip() if title_m else link.rsplit("/", 1)[-1]
            tracks.append({
                "title": title,
                "speaker": "NaatAudio",
                "category_slug": "naat-sharif",
                "audio_url": mp3,
                "source": link,
            })
        except Exception:
            continue
        if idx % 50 == 0:
            print(f"  [NaatAudio Naats] {idx}/{len(page_links)} processed ({len(tracks)} added)")
        time.sleep(0.12)
    return tracks


def main():
    AUDIO_OUT.parent.mkdir(parents=True, exist_ok=True)
    seen_urls: Set[str] = set()
    all_tracks: List[Dict[str, Any]] = []

    all_tracks.extend(scrape_rehmani_net(seen_urls))
    tsw_tracks, tsw_books = scrape_thesunniway(seen_urls)
    all_tracks.extend(tsw_tracks)
    all_tracks.extend(scrape_naataudio_naats(seen_urls, max_pages=30))

    AUDIO_OUT.write_text(
        json.dumps({"total_tracks": len(all_tracks), "tracks": all_tracks}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    BOOKS_OUT.write_text(
        json.dumps({"total_books": len(tsw_books), "books": tsw_books}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"\nSaved {len(all_tracks)} audio tracks to {AUDIO_OUT} and {len(tsw_books)} PDFs to {BOOKS_OUT}")


if __name__ == "__main__":
    main()
