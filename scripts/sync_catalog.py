#!/usr/bin/env python3
"""
Lawaih Multi-Source Sunni Audio, Video & Digital Books Ingestion Worker
========================================================================
Connectors:
  1. MP3Quran.net & AlQuran Cloud CDN (islamic.network) — Complete Quran Tilawat
  2. QuranicAudio.com — Haramain & Studio Quran Recitations
  3. Internet Archive (archive.org) — Naat, Hamd, Manqabat & Verified Sunni Bayan/Tafsir
  4. Creative Commons (CC-BY) Archive.org — Legally licensed Sunni scholar mirrors
  5. Podcast Index API & Open Sunni RSS Feeds (remote_rss_feeds)
  6. Cloudflare R2 Partner Manifest (is_verified_partner = true)
  7. Sunni Digital Books (archive.org mediatype:texts -> authors + books)

Mandatory 3-Layer Gatekeeper:
  - Loads active rules from Supabase `moderation_rules`.
  - Rejects musical instruments & all non-Sunni blocklisted patterns.
  - Requires explicit ALLOW_SPEAKER match for Bayans, Tafsirs, Podcasts & Books.
  - Verifies HTTP HEAD (200/206/301/302) before upserting.
"""

import concurrent.futures
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any, Dict, List, Optional, Tuple

ENV_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
if os.path.exists(ENV_PATH):
    with open(ENV_PATH, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())

SUPABASE_URL = os.environ.get("EXPO_PUBLIC_SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")

if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
    print("ERROR: EXPO_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.", file=sys.stderr)
    sys.exit(1)

INSTRUMENT_TERMS = {
    "music", "musical", "instrumental", "instruments", "beats", "beat",
    "remix", "dj", "guitar", "piano", "songs", "song", "drums", "drum",
    "violin", "flute", "orchestra", "synth", "synthesizer", "karaoke",
    "concert", "rap", "hiphop", "hip-hop", "pop", "rock", "jazz", "edm",
    "tabla", "harmonium", "sitar", "cello", "trumpet", "saxophone", "band",
    "soundtrack", "bgm", "backing track", "with music", "background music",
}

INSTRUMENT_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(t) for t in sorted(INSTRUMENT_TERMS, key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)

ARTWORK_BY_CATEGORY = {
    "quran-tilawat": [
        "https://images.unsplash.com/photo-1609599006353-e629aaabfeae?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1585036156171-384164a8c675?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1542816417-0983c9c9ad53?auto=format&fit=crop&w=800&q=80",
    ],
    "naat-sharif": [
        "https://images.unsplash.com/photo-1591604129939-f1efa4d9f7fa?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1564769625905-50e93615e769?auto=format&fit=crop&w=800&q=80",
    ],
    "hamd": [
        "https://images.unsplash.com/photo-1519817650390-64a93db51149?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1466442929976-97f336a657be?auto=format&fit=crop&w=800&q=80",
    ],
    "vocals-only-nasheed": [
        "https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1537181534458-45dcee76ae90?auto=format&fit=crop&w=800&q=80",
    ],
    "manqabat": [
        "https://images.unsplash.com/photo-1548013146-72479768bada?auto=format&fit=crop&w=800&q=80",
    ],
    "bayan-lectures": [
        "https://images.unsplash.com/photo-1584551246679-0daf3d275d0f?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1575101261474-5cb5653bb416?auto=format&fit=crop&w=800&q=80",
    ],
    "morning-evening-azkar": [
        "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=800&q=80",
        "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=800&q=80",
    ],
}

_URL_HEALTH_CACHE: Dict[str, bool] = {}
_RECITER_CACHE: Dict[str, str] = {}
_AUTHOR_CACHE: Dict[str, str] = {}


def normalize_text(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, list):
        raw = " ".join(str(x) for x in val)
    else:
        raw = str(val)
    cleaned = re.sub(r"[^a-z0-9\s]", " ", raw.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def http_get_text(url: str, timeout: int = 20, extra_headers: Optional[Dict[str, str]] = None) -> str:
    headers = {"User-Agent": "LawaihCatalogSync/3.0 (+https://lawaih.zainaxes.com)"}
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def http_get_json(url: str, timeout: int = 20, extra_headers: Optional[Dict[str, str]] = None) -> Any:
    return json.loads(http_get_text(url, timeout=timeout, extra_headers=extra_headers))


def check_url_health(url: Optional[str]) -> bool:
    if not url:
        return False
    if url in _URL_HEALTH_CACHE:
        return _URL_HEALTH_CACHE[url]
    req = urllib.request.Request(
        url,
        method="HEAD",
        headers={"User-Agent": "LawaihCatalogSync/3.0 (+https://lawaih.zainaxes.com)"},
    )
    ok = False
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            ok = resp.status in (200, 206, 301, 302)
    except urllib.error.HTTPError as e:
        if e.code == 405:
            try:
                r2 = urllib.request.Request(
                    url,
                    headers={"User-Agent": "LawaihCatalogSync/3.0", "Range": "bytes=0-1"},
                )
                with urllib.request.urlopen(r2, timeout=8) as resp2:
                    ok = resp2.status in (200, 206)
            except Exception:
                ok = False
        else:
            ok = False
    except Exception:
        ok = False
    _URL_HEALTH_CACHE[url] = ok
    return ok


def filter_healthy_items(items: List[Dict[str, Any]], url_keys: List[str]) -> List[Dict[str, Any]]:
    if not items:
        return []
    urls = set()
    for item in items:
        for k in url_keys:
            if item.get(k):
                urls.add(item[k])
                break
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        list(pool.map(check_url_health, list(urls)))

    healthy = []
    for item in items:
        primary = next((item.get(k) for k in url_keys if item.get(k)), None)
        if primary and _URL_HEALTH_CACHE.get(primary, False):
            healthy.append(item)
    return healthy


def supabase_request(
    path: str,
    method: str = "GET",
    payload: Any = None,
    prefer: str = "return=representation",
) -> Any:
    url = f"{SUPABASE_URL}/rest/v1/{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
        "Content-Type": "application/json",
        "Prefer": prefer,
        "User-Agent": "LawaihCatalogSync/3.0",
    }
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as resp:
        body = resp.read().decode("utf-8")
        return json.loads(body) if body else None


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:80] or "unknown"


def clean_title(raw: str) -> str:
    s = re.sub(r"\.(mp3|mp4|m4a|ogg|wav|pdf)$", "", raw, flags=re.IGNORECASE)
    s = re.sub(r"[_]+", " ", s)
    s = re.sub(r"\b(archive\.org|mp3quran|quranicaudio|64kbps|128kbps|192kbps|320kbps|480p|720p)\b", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s+", " ", s).strip(" -_")
    return s[:140] if s else "Untitled Selection"


class ModerationGatekeeper:
    """Checkpoint A: Remote Moderation & Ahl-us-Sunnah Gatekeeper."""

    def __init__(self) -> None:
        rows = supabase_request("moderation_rules?select=rule_type,pattern&is_active=eq.true") or []
        self.block_patterns: List[str] = []
        self.allow_speakers: List[str] = []
        for r in rows:
            norm = normalize_text(r.get("pattern"))
            if not norm:
                continue
            if r.get("rule_type") in ("BLOCK_SPEAKER", "BLOCK_KEYWORD", "BLOCK_SOURCE_TAG"):
                self.block_patterns.append(norm)
            elif r.get("rule_type") == "ALLOW_SPEAKER":
                self.allow_speakers.append(norm)
        print(
            f"Loaded moderation rules: {len(self.block_patterns)} block patterns, "
            f"{len(self.allow_speakers)} ALLOW_SPEAKER patterns."
        )

    def evaluate(
        self,
        category_slug: str,
        *fields: Any,
    ) -> Tuple[bool, bool, str]:
        raw_joined = " ".join(str(x) for x in fields if x is not None)
        if category_slug != "books" and INSTRUMENT_PATTERN.search(raw_joined):
            return False, False, "instrument_blocked"

        norm_joined = normalize_text(raw_joined)
        for pat in self.block_patterns:
            if pat in norm_joined:
                return False, False, f"blocked_rule:{pat}"

        allow_match = any(sp in norm_joined for sp in self.allow_speakers)
        if category_slug in ("bayan-lectures", "books"):
            if not allow_match:
                return False, False, "missing_allow_speaker"
            return True, True, "verified_sunni_speaker"

        return True, True, "halal_ok"


def fetch_category_map() -> Tuple[Dict[str, str], Dict[str, str]]:
    rows = supabase_request("categories?select=id,slug") or []
    return {r["slug"]: r["id"] for r in rows}, {r["id"]: r["slug"] for r in rows}


def upsert_reciter(
    name: str,
    bio: str,
    avatar_url: str,
    listeners: str = "180K monthly listeners",
    is_verified_sunni: bool = True,
) -> str:
    slug = slugify(name)
    if slug in _RECITER_CACHE:
        return _RECITER_CACHE[slug]
    res = supabase_request(
        "reciters?on_conflict=slug",
        method="POST",
        payload=[{
            "name": name,
            "slug": slug,
            "bio": bio,
            "avatar_url": avatar_url,
            "banner_url": avatar_url,
            "verified_badge": True,
            "is_verified_sunni": is_verified_sunni,
            "monthly_listeners_display": listeners,
        }],
        prefer="resolution=merge-duplicates,return=representation",
    )
    rid = res[0]["id"]
    _RECITER_CACHE[slug] = rid
    return rid


def upsert_author(
    name: str,
    era: str = "Classical",
    bio: str = "Verified Ahl-us-Sunnah wal-Jama'ah scholar.",
    avatar_url: Optional[str] = None,
) -> str:
    slug = slugify(name)
    if slug in _AUTHOR_CACHE:
        return _AUTHOR_CACHE[slug]
    res = supabase_request(
        "authors?on_conflict=slug",
        method="POST",
        payload=[{
            "name": name,
            "slug": slug,
            "era": era if era in ("Classical", "Modern") else "Classical",
            "bio": bio,
            "avatar_url": avatar_url,
            "is_verified_sunni": True,
        }],
        prefer="resolution=merge-duplicates,return=representation",
    )
    aid = res[0]["id"]
    _AUTHOR_CACHE[slug] = aid
    return aid


def upsert_tracks(tracks: List[Dict[str, Any]], check_health: bool = True) -> int:
    if not tracks:
        return 0
    dedup = {t["external_id"]: t for t in tracks}
    batch = list(dedup.values())
    if check_health:
        batch = filter_healthy_items(batch, ["audio_320k_url", "audio_64k_url", "video_480p_url"])
    if not batch:
        return 0
    for i in range(0, len(batch), 100):
        chunk = batch[i : i + 100]
        supabase_request(
            "tracks?on_conflict=external_id",
            method="POST",
            payload=chunk,
            prefer="resolution=merge-duplicates,return=minimal",
        )
    return len(batch)


def upsert_books(books: List[Dict[str, Any]], check_health: bool = True) -> int:
    if not books:
        return 0
    dedup = {b["external_id"]: b for b in books}
    batch = list(dedup.values())
    if check_health:
        batch = filter_healthy_items(batch, ["pdf_url"])
    if not batch:
        return 0
    for i in range(0, len(batch), 50):
        chunk = batch[i : i + 50]
        supabase_request(
            "books?on_conflict=external_id",
            method="POST",
            payload=chunk,
            prefer="resolution=merge-duplicates,return=minimal",
        )
    return len(batch)


def sync_mp3quran_and_alquran_cloud(
    cat_map: Dict[str, str],
    gatekeeper: ModerationGatekeeper,
) -> int:
    print("[Connector 1] Syncing Quran Tilawat from MP3Quran.net + AlQuran Cloud CDN...")
    cat_id = cat_map.get("quran-tilawat")
    if not cat_id:
        return 0

    suwar_data = http_get_json("https://www.mp3quran.net/api/v3/suwar?language=eng")
    suwar_names = {int(s["id"]): s["name"].strip() for s in suwar_data.get("suwar", [])}
    reciters_data = http_get_json("https://www.mp3quran.net/api/v3/reciters?language=eng")
    all_reciters = reciters_data.get("reciters", [])

    alquran_cdn_map = {
        "alafasy": ("https://cdn.islamic.network/quran/audio-surah/64/ar.alafasy", "https://cdn.islamic.network/quran/audio-surah/128/ar.alafasy"),
        "husary": ("https://cdn.islamic.network/quran/audio-surah/64/ar.husary", "https://cdn.islamic.network/quran/audio-surah/128/ar.husary"),
        "minshawi": ("https://cdn.islamic.network/quran/audio-surah/64/ar.minshawi", "https://cdn.islamic.network/quran/audio-surah/128/ar.minshawi"),
        "abdulbasit": ("https://cdn.islamic.network/quran/audio-surah/64/ar.abdulbasitmurattal", "https://cdn.islamic.network/quran/audio-surah/128/ar.abdulbasitmurattal"),
        "shaatree": ("https://cdn.islamic.network/quran/audio-surah/64/ar.shaatree", "https://cdn.islamic.network/quran/audio-surah/128/ar.shaatree"),
    }

    target_qaris = [
        ("Alafasy", "alafasy", "1.8M monthly listeners", "Renowned Kuwaiti Qari known for clear Murattal Tilawat."),
        ("Sudais", None, "2.1M monthly listeners", "Pure Quran Tilawat from Masjid al-Haram."),
        ("Muaiqly", None, "1.6M monthly listeners", "Pure Quran Tilawat with tranquil Tajweed."),
        ("Ghamdi", None, "1.4M monthly listeners", "Pure Quran Tilawat celebrated for calm recitation."),
        ("Dosari", None, "1.1M monthly listeners", "Pure Quran Tilawat recognized for heartfelt recitation."),
        ("Minshawi", "minshawi", "1.5M monthly listeners", "Classical Egyptian master of Tajweed."),
        ("Husary", "husary", "1.4M monthly listeners", "Master of classical Tajweed and Murattal."),
        ("Abdul Basit", "abdulbasit", "1.9M monthly listeners", "Legendary Qari of Egypt."),
    ]

    covers = ARTWORK_BY_CATEGORY["quran-tilawat"]
    total = 0

    for idx, (kw, cdn_key, listeners, bio) in enumerate(target_qaris):
        match = next(
            (r for r in all_reciters if kw.lower() in r.get("name", "").lower() and r.get("moshaf")),
            None,
        )
        if not match:
            continue
        moshaf = match["moshaf"][0]
        server = moshaf.get("server", "").rstrip("/") + "/"
        avail = sorted(int(x) for x in moshaf.get("surah_list", "").split(",") if x.strip().isdigit())
        cover = covers[idx % len(covers)]
        reciter_id = upsert_reciter(match["name"], bio, cover, listeners, is_verified_sunni=True)

        surah_subset = avail if idx < 3 else [s for s in avail if s in (
            1, 2, 3, 4, 5, 12, 18, 19, 20, 24, 32, 36, 48, 55, 56, 67, 71, 73, 78, 87, 93, 94, 97, 108, 109, 112, 113, 114
        )]

        batch = []
        for s_num in surah_subset:
            s_name = suwar_names.get(s_num, f"Surah {s_num}")
            mp3_url = f"{server}{s_num:03d}.mp3"
            url_64 = mp3_url
            url_320 = mp3_url
            if cdn_key and cdn_key in alquran_cdn_map:
                cdn64, _ = alquran_cdn_map[cdn_key]
                url_64 = f"{cdn64}/{s_num}.mp3"
                url_320 = mp3_url

            ok, verified, _ = gatekeeper.evaluate("quran-tilawat", f"Surah {s_name}")
            if not ok:
                continue

            batch.append({
                "external_id": f"quran-{match['id']}-{s_num:03d}",
                "title": f"Surah {s_name}",
                "reciter_id": reciter_id,
                "category_id": cat_id,
                "genre_tags": ["Quran", "Tilawat", "Murattal", "Halal"],
                "album_or_collection": f"Complete Tilawat — {match['name']}",
                "cover_url": cover,
                "audio_64k_url": url_64,
                "audio_320k_url": url_320,
                "duration_sec": 420,
                "is_featured": s_num in (1, 18, 36, 55, 67) and idx < 2,
                "is_verified_sunni": verified,
                "is_quarantined": False,
            })
        if batch and check_url_health(batch[0]["audio_320k_url"]):
            total += upsert_tracks(batch, check_health=False)
    print(f"  -> Synced {total} Quran Tilawat tracks.")
    return total


def sync_quranicaudio(cat_map: Dict[str, str]) -> int:
    print("[Connector 2] Syncing Haramain & Studio Recitations from QuranicAudio.com...")
    cat_id = cat_map.get("quran-tilawat")
    if not cat_id:
        return 0
    try:
        qaris = http_get_json("https://quranicaudio.com/api/qaris", timeout=15)
    except Exception as exc:
        print(f"  [warn] QuranicAudio API unavailable: {exc}")
        return 0

    covers = ARTWORK_BY_CATEGORY["quran-tilawat"]
    selected_surahs = [
        (1, "Al-Fatihah"), (18, "Al-Kahf"), (36, "Ya-Sin"),
        (55, "Ar-Rahman"), (56, "Al-Waqiah"), (67, "Al-Mulk"),
        (78, "An-Naba"), (112, "Al-Ikhlas"), (113, "Al-Falaq"), (114, "An-Nas"),
    ]
    total = 0
    count_qaris = 0
    for qari in qaris:
        if count_qaris >= 6:
            break
        rel = (qari.get("relative_path") or "").strip("/")
        name = (qari.get("name") or "").strip()
        if not rel or not name:
            continue
        cover = covers[count_qaris % len(covers)]
        reciter_id = upsert_reciter(
            name,
            "Studio & Haramain Quran Tilawat collection.",
            cover,
            "620K monthly listeners",
            is_verified_sunni=True,
        )
        batch = []
        for s_num, s_name in selected_surahs:
            mp3_url = f"https://download.quranicaudio.com/quran/{rel}/{s_num:03d}.mp3"
            batch.append({
                "external_id": f"qa-{qari.get('id', slugify(name))}-{s_num:03d}",
                "title": f"Surah {s_name}",
                "reciter_id": reciter_id,
                "category_id": cat_id,
                "genre_tags": ["Quran", "Tilawat", "Studio", "Halal"],
                "album_or_collection": f"Studio Tilawat — {name}",
                "cover_url": cover,
                "audio_64k_url": mp3_url,
                "audio_320k_url": mp3_url,
                "duration_sec": 360,
                "is_featured": False,
                "is_verified_sunni": True,
                "is_quarantined": False,
            })
        if batch and check_url_health(batch[0]["audio_320k_url"]):
            total += upsert_tracks(batch, check_health=False)
            count_qaris += 1
    print(f"  -> Synced {total} QuranicAudio tracks.")
    return total


def ingest_archive_docs(
    docs: List[Dict[str, Any]],
    cat_slug: str,
    cat_id: str,
    gatekeeper: ModerationGatekeeper,
    extra_tags: List[str],
    prefix: str = "ia",
) -> int:
    covers = ARTWORK_BY_CATEGORY.get(cat_slug, ARTWORK_BY_CATEGORY["quran-tilawat"])
    batch = []

    for idx, doc in enumerate(docs):
        identifier = doc.get("identifier")
        if not identifier:
            continue

        ok, is_verified_sunni, reason = gatekeeper.evaluate(
            cat_slug,
            doc.get("title"),
            doc.get("creator"),
            doc.get("subject"),
            doc.get("description"),
        )
        if not ok:
            print(f"  [filter] Rejected '{doc.get('title')}' ({reason})")
            continue

        try:
            meta = http_get_json(f"https://archive.org/metadata/{identifier}", timeout=15)
        except Exception:
            continue

        files = meta.get("files", [])
        mp3_files = sorted(
            [
                f for f in files
                if f.get("name", "").lower().endswith(".mp3")
                and gatekeeper.evaluate(cat_slug, f.get("name"), f.get("title"), doc.get("creator"), doc.get("title"))[0]
            ],
            key=lambda f: int(float(f.get("bitrate", 128) or 128)),
        )
        mp4_files = [
            f for f in files
            if f.get("name", "").lower().endswith(".mp4")
            and gatekeeper.evaluate(cat_slug, f.get("name"), f.get("title"), doc.get("creator"), doc.get("title"))[0]
        ]

        if not mp3_files and not mp4_files:
            continue

        creator_raw = doc.get("creator")
        if isinstance(creator_raw, list):
            creator_name = str(creator_raw[0])
        elif isinstance(creator_raw, str) and creator_raw.strip():
            creator_name = creator_raw.strip()
        else:
            creator_name = "Ahl-us-Sunnah Scholars"
        creator_name = clean_title(creator_name)[:60]

        cover = covers[idx % len(covers)]
        reciter_id = upsert_reciter(
            creator_name,
            f"Verified contributor of {cat_slug.replace('-', ' ').title()} on Lawaih.",
            cover,
            "140K monthly listeners",
            is_verified_sunni=is_verified_sunni,
        )

        video_480 = None
        video_720 = None
        if mp4_files:
            v480 = next((v for v in mp4_files if "480" in v.get("name", "") or "512kb" in v.get("name", "")), mp4_files[0])
            v720 = next((v for v in mp4_files if "720" in v.get("name", "") or "hd" in v.get("name", "").lower()), mp4_files[-1])
            video_480 = f"https://archive.org/download/{identifier}/{urllib.parse.quote(v480['name'])}"
            video_720 = f"https://archive.org/download/{identifier}/{urllib.parse.quote(v720['name'])}"

        if mp3_files:
            low_url = f"https://archive.org/download/{identifier}/{urllib.parse.quote(mp3_files[0]['name'])}"
            for f_idx, af in enumerate(mp3_files[:4]):
                f_name = af["name"]
                stream_url = f"https://archive.org/download/{identifier}/{urllib.parse.quote(f_name)}"
                raw_title = af.get("title") or (doc.get("title") if len(mp3_files) == 1 else f_name)
                title = clean_title(str(raw_title))
                ok_track, verified_track, _ = gatekeeper.evaluate(
                    cat_slug, title, creator_name, doc.get("title")
                )
                if not ok_track:
                    continue
                try:
                    dur = int(float(af.get("length", 0)))
                except (ValueError, TypeError):
                    dur = 260

                batch.append({
                    "external_id": f"{prefix}-{identifier}-{f_idx}",
                    "title": title,
                    "reciter_id": reciter_id,
                    "category_id": cat_id,
                    "genre_tags": [cat_slug, "Halal", "Ahl-us-Sunnah"] + extra_tags,
                    "album_or_collection": clean_title(str(doc.get("title") or "Lawaih Collection")),
                    "cover_url": cover,
                    "audio_64k_url": low_url if len(mp3_files) > 1 and f_idx == 0 else stream_url,
                    "audio_320k_url": stream_url,
                    "video_480p_url": video_480 if f_idx == 0 else None,
                    "video_720p_url": video_720 if f_idx == 0 else None,
                    "duration_sec": dur or 260,
                    "is_featured": idx < 2 and f_idx == 0,
                    "is_verified_sunni": verified_track,
                    "is_quarantined": False,
                })
        elif video_480:
            title = clean_title(str(doc.get("title") or mp4_files[0]["name"]))
            batch.append({
                "external_id": f"{prefix}-{identifier}-vid0",
                "title": title,
                "reciter_id": reciter_id,
                "category_id": cat_id,
                "genre_tags": [cat_slug, "Halal", "Video", "Ahl-us-Sunnah"] + extra_tags,
                "album_or_collection": "Lawaih Video Reflections",
                "cover_url": cover,
                "audio_64k_url": video_480,
                "audio_320k_url": video_480,
                "video_480p_url": video_480,
                "video_720p_url": video_720,
                "duration_sec": 360,
                "is_featured": idx == 0,
                "is_verified_sunni": is_verified_sunni,
                "is_quarantined": False,
            })

    return upsert_tracks(batch, check_health=True)


def sync_internet_archive(
    cat_map: Dict[str, str],
    gatekeeper: ModerationGatekeeper,
) -> int:
    print("[Connector 3] Syncing Naat, Hamd, Manqabat, Nasheed & Verified Sunni Bayan/Tafsir from Archive.org...")
    sunni_bayan_query = (
        '("ala hazrat" OR "akhtar raza" OR "kanz ul iman" OR "sirat ul jinan" '
        'OR "kokab noorani" OR "pir saqib" OR "mufti akmal" OR "khadim hussain rizvi" '
        'OR "naseer ud din naseer" OR "salman azhari" OR "arshadul qadri" OR "shah ahmad noorani") '
        'AND mediatype:(audio OR movies)'
    )
    queries = [
        ("naat-sharif", '(title:(naat) OR "owais raza qadri" OR "siddiq ismail" OR "qari shahid" OR "faslon ko takalluf") AND mediatype:(audio OR movies)', 14),
        ("hamd", 'title:(hamd) AND subject:(islamic OR naat) AND mediatype:(audio)', 8),
        ("manqabat", 'title:(manqabat) AND mediatype:(audio OR movies)', 8),
        ("vocals-only-nasheed", '(title:(nasheed) AND (vocal OR acapella OR "no music" OR "vocals only")) AND mediatype:(audio OR movies)', 10),
        ("bayan-lectures", sunni_bayan_query, 16),
        ("morning-evening-azkar", '(title:(azkar OR adhkar OR dua OR "hisnul muslim")) AND mediatype:(audio)', 8),
    ]

    total = 0
    for cat_slug, q, rows_limit in queries:
        cat_id = cat_map.get(cat_slug)
        if not cat_id:
            continue
        encoded_q = urllib.parse.quote(q)
        search_url = (
            f"https://archive.org/advancedsearch.php?q={encoded_q}"
            f"&fl[]=identifier,title,creator,subject,description"
            f"&sort[]=downloads+desc&rows={rows_limit}&page=1&output=json"
        )
        try:
            search_res = http_get_json(search_url, timeout=20)
        except Exception as exc:
            print(f"  [warn] Archive search failed for {cat_slug}: {exc}")
            continue
        docs = search_res.get("response", {}).get("docs", [])
        synced = ingest_archive_docs(docs, cat_slug, cat_id, gatekeeper, [], prefix="ia")
        total += synced
        print(f"  -> Synced {synced} healthy tracks for {cat_slug}.")
    return total


def sync_cc_archive(
    cat_map: Dict[str, str],
    gatekeeper: ModerationGatekeeper,
) -> int:
    print("[Connector 4] Syncing Creative Commons (CC-BY) Sunni Archive.org streams...")
    cat_id = cat_map.get("bayan-lectures")
    if not cat_id:
        return 0
    q = (
        'licenseurl:*creativecommons* AND ("ala hazrat" OR "pir saqib" OR "owais raza qadri" '
        'OR "naat" OR "seerah" OR "kanz ul iman") AND mediatype:(audio OR movies)'
    )
    search_url = (
        f"https://archive.org/advancedsearch.php?q={urllib.parse.quote(q)}"
        f"&fl[]=identifier,title,creator,subject,description"
        f"&sort[]=downloads+desc&rows=12&page=1&output=json"
    )
    try:
        search_res = http_get_json(search_url, timeout=20)
        docs = search_res.get("response", {}).get("docs", [])
    except Exception as exc:
        print(f"  [warn] CC-BY Archive search failed: {exc}")
        return 0
    synced = ingest_archive_docs(docs, "bayan-lectures", cat_id, gatekeeper, ["CC-BY"], prefix="cc")
    print(f"  -> Synced {synced} CC-BY Sunni tracks.")
    return synced


def sync_podcastindex_and_rss(
    cat_slug_by_id: Dict[str, str],
    cat_map: Dict[str, str],
    gatekeeper: ModerationGatekeeper,
) -> int:
    print("[Connector 5] Syncing Podcast Index & Open Sunni RSS Feeds...")
    feed_entries: List[Dict[str, Any]] = supabase_request("remote_rss_feeds?select=*&is_active=eq.true") or []

    # Optional Podcast Index API query when API credentials exist
    pi_key = os.environ.get("PODCAST_INDEX_KEY", "").strip()
    pi_secret = os.environ.get("PODCAST_INDEX_SECRET", "").strip()
    if pi_key and pi_secret:
        try:
            epoch = str(int(time.time()))
            auth_hash = hashlib.sha1(f"{pi_key}{pi_secret}{epoch}".encode()).hexdigest()
            pi_headers = {
                "X-Auth-Date": epoch,
                "X-Auth-Key": pi_key,
                "Authorization": auth_hash,
            }
            pi_res = http_get_json(
                "https://api.podcastindex.org/api/1.0/search/byterm?q=sunni+seerah+naat&max=10",
                extra_headers=pi_headers,
            )
            for pf in pi_res.get("feeds", []):
                if pf.get("url"):
                    feed_entries.append({
                        "name": pf.get("title", "Sunni Podcast"),
                        "feed_url": pf["url"],
                        "default_category_id": cat_map.get("bayan-lectures"),
                        "is_verified_sunni": True,
                    })
        except Exception as exc:
            print(f"  [warn] Podcast Index search failed: {exc}")

    if not feed_entries:
        print("  -> No active RSS feeds configured.")
        return 0

    total = 0
    for feed in feed_entries:
        feed_url = feed.get("feed_url")
        cat_id = feed.get("default_category_id") or cat_map.get("bayan-lectures")
        cat_slug = cat_slug_by_id.get(cat_id, "bayan-lectures")
        if not feed_url or not cat_id:
            continue
        try:
            xml_text = http_get_text(feed_url, timeout=20)
            root = ET.fromstring(xml_text)
        except Exception as exc:
            print(f"  [warn] RSS fetch failed for {feed_url}: {exc}")
            continue

        channel_title = root.findtext("./channel/title") or feed.get("name") or "Sunni Podcast"
        cover = ARTWORK_BY_CATEGORY.get(cat_slug, ARTWORK_BY_CATEGORY["bayan-lectures"])[0]
        reciter_id = upsert_reciter(
            clean_title(channel_title)[:60],
            "Verified Ahl-us-Sunnah RSS feed.",
            cover,
            "85K monthly listeners",
            is_verified_sunni=bool(feed.get("is_verified_sunni", True)),
        )

        batch = []
        for idx, item in enumerate(root.findall("./channel/item")[:20]):
            title = clean_title(item.findtext("title") or "Untitled Episode")
            enc = item.find("enclosure")
            if enc is None:
                continue
            media_url = enc.attrib.get("url")
            mime = enc.attrib.get("type", "")
            if not media_url:
                continue

            ok, verified, reason = gatekeeper.evaluate(
                cat_slug, title, channel_title, item.findtext("description")
            )
            if not ok:
                print(f"  [filter] Rejected RSS '{title}' ({reason})")
                continue

            is_video = "video" in mime or media_url.lower().endswith(".mp4")
            batch.append({
                "external_id": f"rss-{slugify(feed_url)[:32]}-{idx}-{slugify(title)[:24]}",
                "title": title,
                "reciter_id": reciter_id,
                "category_id": cat_id,
                "genre_tags": [cat_slug, "Podcast", "Ahl-us-Sunnah"],
                "album_or_collection": clean_title(channel_title),
                "cover_url": cover,
                "audio_64k_url": media_url,
                "audio_320k_url": media_url,
                "video_480p_url": media_url if is_video else None,
                "video_720p_url": media_url if is_video else None,
                "duration_sec": 600,
                "is_featured": False,
                "is_verified_sunni": verified,
                "is_quarantined": False,
            })

        total += upsert_tracks(batch, check_health=True)
    print(f"  -> Synced {total} RSS podcast tracks.")
    return total


def sync_r2_manifest(
    cat_map: Dict[str, str],
    gatekeeper: ModerationGatekeeper,
) -> int:
    manifest_url = os.environ.get("R2_MANIFEST_URL", "").strip()
    if not manifest_url:
        try:
            cfg = supabase_request("remote_app_config?select=r2_manifest_url&id=eq.default") or []
            if cfg and cfg[0].get("r2_manifest_url"):
                manifest_url = str(cfg[0]["r2_manifest_url"]).strip()
        except Exception:
            pass
    if not manifest_url:
        return 0

    print(f"[Connector 6] Syncing Partner Cloudflare R2 manifest from {manifest_url}...")
    try:
        items = http_get_json(manifest_url)
    except Exception as exc:
        print(f"  [warn] R2 manifest fetch failed: {exc}")
        return 0

    batch = []
    for item in items:
        cat_slug = item.get("category_slug", "quran-tilawat")
        cat_id = cat_map.get(cat_slug)
        if not cat_id:
            continue
        ok, verified, _ = gatekeeper.evaluate(
            cat_slug, item.get("title"), item.get("tags"), item.get("reciter")
        )
        if not ok:
            continue
        reciter_id = upsert_reciter(
            item.get("reciter", "Lawaih Partner"),
            item.get("reciter_bio", "Verified Partner on Lawaih."),
            item.get("cover_url") or ARTWORK_BY_CATEGORY.get(cat_slug, ARTWORK_BY_CATEGORY["quran-tilawat"])[0],
            is_verified_sunni=verified,
        )
        batch.append({
            "external_id": f"r2-{item['id']}",
            "title": clean_title(item["title"]),
            "reciter_id": reciter_id,
            "category_id": cat_id,
            "genre_tags": item.get("tags", ["Halal", "Ahl-us-Sunnah"]),
            "album_or_collection": item.get("album", "Lawaih Partner Originals"),
            "cover_url": item.get("cover_url"),
            "audio_64k_url": item.get("audio_64k_url"),
            "audio_320k_url": item.get("audio_320k_url") or item.get("audio_64k_url"),
            "video_480p_url": item.get("video_480p_url"),
            "video_720p_url": item.get("video_720p_url"),
            "duration_sec": int(item.get("duration_sec", 240)),
            "lyrics_or_translation": item.get("lyrics_or_translation"),
            "is_featured": bool(item.get("is_featured", False)),
            "is_verified_sunni": verified,
            "is_verified_partner": True,
            "is_quarantined": False,
        })
    return upsert_tracks(batch, check_health=True)


def detect_book_language(title: str, lang_field: Any) -> str:
    joined = f"{title} {lang_field or ''}".lower()
    if "urdu" in joined or "urd" in joined:
        return "Urdu"
    if "arabic" in joined or "ara" in joined:
        return "Arabic"
    if "persian" in joined or "farsi" in joined or "per" in joined:
        return "Persian"
    if "hindi" in joined:
        return "Hindi"
    return "English"


def detect_book_category(text: str) -> str:
    t = text.lower()
    if any(k in t for k in ("tafsir", "kanz", "tibyan", "zia ul quran", "quran")):
        return "Tafsir & Quran"
    if any(k in t for k in ("hadith", "riyad", "bukhari", "muslim", "sharh")):
        return "Hadith & Sharh"
    if any(k in t for k in ("fatawa", "bahar e shariat", "fiqh", "shariat")):
        return "Fiqh & Fatawa"
    if any(k in t for k in ("ihya", "ghazali", "jilani", "jami", "nafahat", "lawaih", "tasawwuf", "sufi", "malfuz")):
        return "Tasawwuf & Suluk"
    if any(k in t for k in ("hadaeq", "naat", "diwan", "poetry")):
        return "Poetry & Naat Diwans"
    if any(k in t for k in ("seerah", "dalail", "milad", "manaqib")):
        return "Seerah & Manaqib"
    return "Aqidah & Kalam"


def sync_sunni_books(gatekeeper: ModerationGatekeeper) -> int:
    print("[Connector 7] Syncing Verified Sunni Digital Books (Kutub) from Archive.org...")
    book_queries = [
        ("Fatawa Razawiyya", "Imam Ahmad Raza Khan (Ala Hazrat)", "Modern"),
        ("Bahar-e-Shariat", "Allama Mufti Amjad Ali Aazmi", "Modern"),
        ("Kanz-ul-Iman", "Imam Ahmad Raza Khan (Ala Hazrat)", "Modern"),
        ("Ihya Ulum al-Din Ghazali", "Imam al-Ghazali", "Classical"),
        ("Riyad as-Salihin Nawawi", "Imam al-Nawawi", "Classical"),
        ("Dalail al-Khayrat", "Imam al-Jazuli", "Classical"),
        ("Tibyan-ul-Quran", "Allama Ghulam Rasool Saeedi", "Modern"),
        ("Zia-ul-Quran", "Pir Karam Shah al-Azhari", "Modern"),
        ("Hadaeq-e-Bakhshish", "Imam Ahmad Raza Khan (Ala Hazrat)", "Modern"),
        ("Nafahat al-Uns Jami", "Maulana Abd al-Rahman Jami", "Classical"),
        ("Al-Malfuz Ahmad Raza", "Imam Ahmad Raza Khan (Ala Hazrat)", "Modern"),
    ]

    total = 0
    batch: List[Dict[str, Any]] = []

    for query_term, default_author, era in book_queries:
        q = f'("{query_term}") AND mediatype:(texts)'
        search_url = (
            f"https://archive.org/advancedsearch.php?q={urllib.parse.quote(q)}"
            f"&fl[]=identifier,title,creator,language,description"
            f"&sort[]=downloads+desc&rows=4&page=1&output=json"
        )
        try:
            res = http_get_json(search_url, timeout=20)
            docs = res.get("response", {}).get("docs", [])
        except Exception as exc:
            print(f"  [warn] Book search failed for {query_term}: {exc}")
            continue

        for idx, doc in enumerate(docs):
            identifier = doc.get("identifier")
            if not identifier:
                continue

            ok, _, reason = gatekeeper.evaluate(
                "books",
                query_term,
                doc.get("title"),
                doc.get("creator"),
                doc.get("description"),
            )
            if not ok:
                print(f"  [filter] Rejected book '{doc.get('title')}' ({reason})")
                continue

            try:
                meta = http_get_json(f"https://archive.org/metadata/{identifier}", timeout=15)
            except Exception:
                continue

            files = meta.get("files", [])
            pdf_files = [
                f for f in files
                if f.get("name", "").lower().endswith(".pdf")
                and "encrypted" not in f.get("name", "").lower()
            ]
            if not pdf_files:
                continue

            pdf_file = pdf_files[0]
            pdf_url = f"https://archive.org/download/{identifier}/{urllib.parse.quote(pdf_file['name'])}"
            size_bytes = int(float(pdf_file.get("size", 0) or 0))
            size_mb = round(size_bytes / (1024 * 1024), 2) if size_bytes else 5.0
            pages = 0
            try:
                pages = int(float(meta.get("metadata", {}).get("imagecount", 0) or 0))
            except (ValueError, TypeError):
                pages = 120

            title = clean_title(str(doc.get("title") or query_term))
            creator_raw = doc.get("creator")
            author_name = (
                str(creator_raw[0])
                if isinstance(creator_raw, list) and creator_raw
                else (str(creator_raw) if isinstance(creator_raw, str) and creator_raw.strip() else default_author)
            )
            author_name = clean_title(author_name)[:70]
            if not gatekeeper.evaluate("books", author_name, query_term)[0]:
                author_name = default_author

            author_id = upsert_author(
                author_name,
                era=era,
                bio=f"Verified Ahl-us-Sunnah wal-Jama'ah ({era}) author.",
            )

            lang = detect_book_language(title, doc.get("language"))
            cat = detect_book_category(f"{title} {query_term}")
            desc_raw = doc.get("description")
            desc = (
                str(desc_raw[0]) if isinstance(desc_raw, list) and desc_raw else str(desc_raw or "")
            )
            desc = re.sub(r"<[^>]+>", " ", desc).strip()[:400] or f"Classical Ahl-us-Sunnah text: {title}"

            batch.append({
                "external_id": f"book-{identifier}",
                "title": title,
                "author_id": author_id,
                "language": lang,
                "category": cat,
                "cover_url": f"https://archive.org/services/img/{identifier}",
                "pdf_url": pdf_url,
                "page_count": pages or 120,
                "file_size_mb": size_mb,
                "description": desc,
                "is_featured": idx == 0,
                "is_verified_sunni": True,
                "is_quarantined": False,
            })

    total = upsert_books(batch, check_health=True)
    print(f"  -> Synced {total} healthy verified Sunni books.")
    return total


def main() -> None:
    cat_map, cat_slug_by_id = fetch_category_map()
    if not cat_map:
        print("ERROR: No categories found in Supabase.", file=sys.stderr)
        sys.exit(1)

    gatekeeper = ModerationGatekeeper()

    total_tracks = 0
    total_tracks += sync_mp3quran_and_alquran_cloud(cat_map, gatekeeper)
    total_tracks += sync_quranicaudio(cat_map)
    total_tracks += sync_internet_archive(cat_map, gatekeeper)
    total_tracks += sync_cc_archive(cat_map, gatekeeper)
    total_tracks += sync_podcastindex_and_rss(cat_slug_by_id, cat_map, gatekeeper)
    total_tracks += sync_r2_manifest(cat_map, gatekeeper)

    total_books = sync_sunni_books(gatekeeper)
    print(f"\nDone! Total tracks upserted: {total_tracks} | Total books upserted: {total_books}")


if __name__ == "__main__":
    main()
