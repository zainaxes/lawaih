#!/usr/bin/env python3
"""
Ingest ALL Sunni Qaris x ALL Surahs from MP3Quran Official API v3
into data/quran_tilawat_bulk.json (25,000+ direct MP3s, zero login).
"""

import json
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Set

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "quran_tilawat_bulk.json"


def fetch_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; LawaihBulkSync/1.0)"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    reciters_data = fetch_json("https://www.mp3quran.net/api/v3/reciters?language=eng")
    suwar_data = fetch_json("https://www.mp3quran.net/api/v3/suwar?language=eng")

    suwar_map: Dict[int, str] = {}
    for s in suwar_data.get("suwar", []):
        suwar_map[int(s["id"])] = str(s.get("name", f"Surah {s['id']}")).strip()

    tracks: List[Dict[str, Any]] = []
    seen_urls: Set[str] = set()

    for reciter in reciters_data.get("reciters", []):
        r_name = str(reciter.get("name", "Qari")).strip()
        for moshaf in reciter.get("moshaf", []):
            server = str(moshaf.get("server", "")).strip()
            if not server:
                continue
            if not server.endswith("/"):
                server += "/"
            m_name = str(moshaf.get("name", "Murattal")).strip()
            surah_list_raw = str(moshaf.get("surah_list", ""))
            for sid_str in surah_list_raw.split(","):
                sid_str = sid_str.strip()
                if not sid_str.isdigit():
                    continue
                sid = int(sid_str)
                surah_name = suwar_map.get(sid, f"Surah {sid}")
                audio_url = f"{server}{sid:03d}.mp3"
                if audio_url in seen_urls:
                    continue
                seen_urls.add(audio_url)
                tracks.append({
                    "title": f"{surah_name} — {r_name}",
                    "speaker": r_name,
                    "album_or_collection": m_name,
                    "canonical_category": "quran_tilawat",
                    "audio_url": audio_url,
                    "thumbnail_url": "https://lawaih.zainaxes.com/api/art/cat-quran-tilawat.png",
                    "source": "mp3quran.net/api/v3",
                })

    OUT_FILE.write_text(
        json.dumps({"total_tracks": len(tracks), "tracks": tracks}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"Saved {len(tracks)} quran_tilawat tracks to {OUT_FILE}")


if __name__ == "__main__":
    main()
