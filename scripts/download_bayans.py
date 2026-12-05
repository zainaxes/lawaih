#!/usr/bin/env python3
"""
Download Sunni/Barelvi scholar bayans (10-20 min) from YouTube as compressed medium-high quality audio.
Saves files into separate folders per scholar under ./bayans_audio/<Scholar_Name>/
"""

import os
import re
import time
import random
import subprocess
import json
from pathlib import Path

SCHOLARS = [
    "Saqib Raza Mustafai",
    "Suleman Misbahi",
    "Asif Jalali",
    "Peer Ajmal Raza Qadri",
    "Allama Khadim Hussain Rizvi",
    "Muhammad Ilyas Attar Qadri",
    "Haji Muhammad Imran Attari",
    "Ubaid Raza Attari",
    "Mufti Muhammad Hassan Attari",
    "Mufti Muhammad Qasim Attari",
    "Mufti Ali Asghar Attari",
    "Abdul Habib Attari",
]

# Per-scholar target: 70 bayans per scholar
PER_SCHOLAR_TARGET = 70
# Total target bayans across all scholars
TOTAL_TARGET = PER_SCHOLAR_TARGET * len(SCHOLARS)

# Duration bounds in seconds (10 to 20 minutes)
MIN_DURATION = 10 * 60
MAX_DURATION = 20 * 60

# Exclude any non-Sunni/Barelvi sects, unrelated speakers, or compilation/reaction spam
EXCLUDED_KEYWORDS = [
    "tablighi", "tabligh", "deobandi", "deoband", "wahabi", "wahhabi",
    "ahle hadith", "ahl-e-hadith", "salafi", "shia", "rafidi", "ahmadi",
    "qadiani", "mirza", "engineer muhammad ali", "tariq jameel", "tariq masood",
    "zakir naik", "taqi usmani", "makki al hijazi", "tauseef ur rehman",
    "jawad naqvi", "munazra", "debate", "exposed", "reply to", "reaction",
    "status", "whatsapp", "short", "shorts", "clip"
]

OUTPUT_BASE = Path("bayans_audio")
ARCHIVE_FILE = OUTPUT_BASE / "downloaded_ids.txt"
YT_DLP_BIN = os.path.expanduser("~/.local/bin/yt-dlp")
if not os.path.exists(YT_DLP_BIN):
    YT_DLP_BIN = "yt-dlp"


def sanitize_filename(name: str) -> str:
    return re.sub(r'[\\/*?:"<>|]', "", name).strip()


def is_valid_title(title: str) -> bool:
    lower = title.lower()
    return not any(kw in lower for kw in EXCLUDED_KEYWORDS)


def search_scholar_videos(scholar: str, max_results: int = 80) -> list[dict]:
    """Search YouTube via yt-dlp flat-playlist without downloading."""
    query = f"ytsearch{max_results}:{scholar} bayan"
    cmd = [
        YT_DLP_BIN,
        "--dump-json",
        "--flat-playlist",
        "--no-warnings",
        "--ignore-errors",
        query,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    videos = []
    for line in result.stdout.splitlines():
        if not line.strip():
            continue
        try:
            data = json.loads(line)
        except json.JSONDecodeError:
            continue

        duration = data.get("duration")
        title = data.get("title", "")
        vid_id = data.get("id")
        url = data.get("url") or (f"https://www.youtube.com/watch?v={vid_id}" if vid_id else None)

        if not url or not duration:
            continue
        if not (MIN_DURATION <= duration <= MAX_DURATION):
            continue
        if not is_valid_title(title):
            continue

        videos.append({
            "id": vid_id,
            "title": title,
            "duration": duration,
            "url": url,
        })
    return videos


def download_audio(url: str, out_dir: Path) -> bool:
    """Download audio as 96kbps MP3 (compressed, clear speech quality) with rate-limit delays."""
    out_dir.mkdir(parents=True, exist_ok=True)
    output_template = str(out_dir / "%(title)s.%(ext)s")

    cmd = [
        YT_DLP_BIN,
        "-x",
        "--audio-format", "mp3",
        "--audio-quality", "96K",
        "--no-playlist",
        "--download-archive", str(ARCHIVE_FILE),
        "--sleep-interval", "4",
        "--max-sleep-interval", "9",
        "--retries", "3",
        "--no-warnings",
        "-o", output_template,
        url,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    return res.returncode == 0


def main():
    OUTPUT_BASE.mkdir(parents=True, exist_ok=True)
    total_downloaded = 0

    for idx, scholar in enumerate(SCHOLARS, 1):
        if total_downloaded >= TOTAL_TARGET:
            break

        scholar_dir = OUTPUT_BASE / sanitize_filename(scholar)
        scholar_dir.mkdir(parents=True, exist_ok=True)
        existing_count = len(list(scholar_dir.glob("*.mp3")))

        print(f"\n[{idx}/{len(SCHOLARS)}] Searching bayans for: {scholar} (already have {existing_count})")
        if existing_count >= PER_SCHOLAR_TARGET:
            total_downloaded += existing_count
            continue

        videos = search_scholar_videos(scholar, max_results=300)
        print(f"  Found {len(videos)} matching 10-20 min bayans.")

        needed = min(PER_SCHOLAR_TARGET - existing_count, TOTAL_TARGET - total_downloaded)
        downloaded_for_scholar = 0

        for vid in videos:
            if downloaded_for_scholar >= needed or total_downloaded >= TOTAL_TARGET:
                break

            mins = int(vid["duration"] // 60)
            secs = int(vid["duration"] % 60)
            print(f"  -> Downloading ({mins}m{secs:02d}s): {vid['title'][:70]}")

            if download_audio(vid["url"], scholar_dir):
                downloaded_for_scholar += 1
                total_downloaded += 1
            else:
                print(f"  [!] Failed or skipped: {vid['url']}")

            # Polite delay between downloads
            delay = random.uniform(3.0, 6.0)
            time.sleep(delay)

        # Delay between scholars
        time.sleep(random.uniform(4.0, 8.0))

    print(f"\nDone! Total bayans collected: {total_downloaded} in '{OUTPUT_BASE.resolve()}'")


if __name__ == "__main__":
    main()
