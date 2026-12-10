#!/usr/bin/env python3
"""
Lawaih Tadabbur Phase 5 — Resumable Classical Sunni Hadith Ingestion Pipeline
(D1 `lawaih-tadabbur-db` + Vectorize `tadabbur-hadith-vec`).

Features:
- Resumable per-book JSON checkpoints under `/tmp/hadith_parse/`
- Strict Classical Sunni Grading Lock (`sunni_grading_lock.py`)
- Translation polemical bracket auditor -> `verification_status = 'draft'` (`audit_translations.py`)
- Unicode NFC Arabic verbatim lock + SHA-256 fingerprint
- Deterministic Portion 1 & Portion 2 curation maps (`apply_curated_tags.py`)
- Parameterized batch-100 D1 REST upserts (`hadith_chapters`, `hadith_entries`, auto-syncing `hadith_fts`)
- Batch-50 `@cf/baai/bge-m3` embeddings + batch-500 Vectorize NDJSON upserts
- Automated D1 SQL denylist audit gate before flipping `hadith_books.is_published = 1`
- Automatic `POST /api/tadabbur/admin/corpus-bump` cache invalidation

CLI:
  python3 scripts/hadith_pipeline/run_hadith_ingest.py --book wave1 [--dry-run] [--skip-embed]
  python3 scripts/hadith_pipeline/run_hadith_ingest.py --book sahih-bukhari --limit 50 --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

try:
    import boto3  # type: ignore
except ImportError:
    boto3 = None

try:
    import requests  # type: ignore
except ImportError:
    requests = None

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from apply_curated_tags import CuratedHadithTagger
from audit_translations import audit_english_translation
from sunni_grading_lock import (
    DENYLIST_SQL_AUDIT_QUERY,
    assert_zero_denylisted_entries,
    lock_arabic_verbatim,
    sanitize_hadith_grading,
)

DEFAULT_WORK_DIR = Path("/tmp/hadith_parse")
DEFAULT_VECTORIZE_INDEX = "tadabbur-hadith-vec"
DEFAULT_BGE_MODEL = "@cf/baai/bge-m3"
DEFAULT_R2_BUCKET = os.environ.get("R2_BUCKET", "ltadabbur-storage")
DEFAULT_CDN_BASE = "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions"

WAVE1_BOOKS = ["sahih-bukhari", "sahih-muslim"]
WAVE2_BOOKS = ["sunan-abi-dawud", "jami-tirmidhi", "sunan-nasai", "sunan-ibn-majah"]
ALL_BOOKS = WAVE1_BOOKS + WAVE2_BOOKS

BOOK_EDITION_PREFIXES: Dict[str, Dict[str, str]] = {
    "sahih-bukhari": {"ar": "ara-bukhari", "en": "eng-bukhari", "ur": "urd-bukhari"},
    "sahih-muslim": {"ar": "ara-muslim", "en": "eng-muslim", "ur": "urd-muslim"},
    "sunan-abi-dawud": {"ar": "ara-abudawud", "en": "eng-abudawud", "ur": "urd-abudawud"},
    "jami-tirmidhi": {"ar": "ara-tirmidhi", "en": "eng-tirmidhi", "ur": "urd-tirmidhi"},
    "sunan-nasai": {"ar": "ara-nasai", "en": "eng-nasai", "ur": "urd-nasai"},
    "sunan-ibn-majah": {"ar": "ara-ibnmajah", "en": "eng-ibnmajah", "ur": "urd-ibnmajah"},
}

NARRATOR_EN_RE = re.compile(
    r"^\s*(Narrated\s+[^:\n]{2,110}?|It\s+(?:is|was)\s+narrated\s+(?:from|on\s+the\s+authority\s+of)\s+[^:\n]{2,140}?|Abu\s+[^:\n]{2,90}?\s+reported)\s*[:\-–]\s*",
    re.IGNORECASE,
)


@dataclass
class ChapterRecord:
    id: str
    book_slug: str
    chapter_number: int
    title_en: str
    title_ur: Optional[str]
    title_ar: Optional[str]
    hadith_count: int


@dataclass
class HadithEntryRecord:
    id: str
    book_slug: str
    chapter_id: Optional[str]
    hadith_number: str
    hadith_number_int: int
    narrator_en: Optional[str]
    narrator_ur: Optional[str]
    text_arabic: str
    text_urdu: Optional[str]
    text_english: Optional[str]
    classical_grade: Optional[str]
    classical_grader: Optional[str]
    portion_tag: Optional[str]
    topic_slug: Optional[str]
    is_featured: int
    user_queries_text: str
    arabic_sha256: str
    verification_status: str
    updated_at: int


def parse_hadith_number_int(raw_number: Any) -> Tuple[str, int]:
    """Converts a raw hadith number (e.g. '1', '12a', 2564) into `(str, int)`."""
    raw = str(raw_number or "").strip()
    m = re.search(r"\d+", raw)
    num_int = int(m.group(0)) if m else 0
    clean_str = raw if raw else str(num_int)
    return (clean_str, num_int)


def split_narrator_en(text_english: Optional[str]) -> Tuple[Optional[str], Optional[str]]:
    """Extracts leading narrator line from English Hadith text if present."""
    if not text_english:
        return (None, None)
    clean = text_english.strip()
    m = NARRATOR_EN_RE.match(clean)
    if not m:
        return (None, clean)
    narrator = m.group(1).strip().rstrip(":")
    body = clean[m.end() :].strip()
    return (narrator, body if body else clean)


def expand_book_selection(selector: str) -> List[str]:
    s = (selector or "wave1").strip().lower()
    if s == "wave1":
        return list(WAVE1_BOOKS)
    if s == "wave2":
        return list(WAVE2_BOOKS)
    if s == "all":
        return list(ALL_BOOKS)
    if s in BOOK_EDITION_PREFIXES:
        return [s]
    raise ValueError(f"Unsupported --book value '{selector}'. Choose from {ALL_BOOKS + ['wave1', 'wave2', 'all']}.")


def _http_get_json(url: str, timeout: int = 45) -> Dict[str, Any]:
    if requests is None:
        raise RuntimeError("requests package is required for network downloads.")
    resp = requests.get(url, timeout=timeout)
    resp.raise_for_status()
    return resp.json()


def _try_fetch_r2_json(book_slug: str) -> Optional[Dict[str, Any]]:
    endpoint = os.environ.get("R2_ENDPOINT")
    access_key = os.environ.get("R2_ACCESS_KEY_ID")
    secret_key = os.environ.get("R2_SECRET_ACCESS_KEY")
    if not (boto3 and endpoint and access_key and secret_key):
        return None
    try:
        client = boto3.client(
            "s3",
            endpoint_url=endpoint,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            region_name="auto",
        )
        key = f"tadabbur/hadith/raw/{book_slug}.json"
        obj = client.get_object(Bucket=DEFAULT_R2_BUCKET, Key=key)
        return json.loads(obj["Body"].read().decode("utf-8"))
    except Exception:
        return None


def load_raw_book_editions(
    book_slug: str,
    source_dir: Optional[Path] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any], Dict[str, Any]]:
    """
    Loads Arabic, English, and Urdu editions for `book_slug`:
      1. Local `--source-dir/{book_slug}.json` (combined) or `{edition}.json`
      2. Private Cloudflare R2 `tadabbur/hadith/raw/{book_slug}.json`
      3. Open-licensed CDN JSON (`ara-*`, `eng-*`, `urd-*`)
    """
    prefixes = BOOK_EDITION_PREFIXES[book_slug]

    if source_dir is not None:
        combined_path = source_dir / f"{book_slug}.json"
        if combined_path.exists():
            data = json.loads(combined_path.read_text(encoding="utf-8"))
            return (
                data.get("ar") or {"hadiths": [], "metadata": {}},
                data.get("en") or {"hadiths": [], "metadata": {}},
                data.get("ur") or {"hadiths": [], "metadata": {}},
            )
        ar_p = source_dir / f"{prefixes['ar']}.json"
        en_p = source_dir / f"{prefixes['en']}.json"
        ur_p = source_dir / f"{prefixes['ur']}.json"
        if ar_p.exists():
            return (
                json.loads(ar_p.read_text(encoding="utf-8")),
                json.loads(en_p.read_text(encoding="utf-8")) if en_p.exists() else {"hadiths": [], "metadata": {}},
                json.loads(ur_p.read_text(encoding="utf-8")) if ur_p.exists() else {"hadiths": [], "metadata": {}},
            )

    r2_combined = _try_fetch_r2_json(book_slug)
    if r2_combined:
        return (
            r2_combined.get("ar") or {"hadiths": [], "metadata": {}},
            r2_combined.get("en") or {"hadiths": [], "metadata": {}},
            r2_combined.get("ur") or {"hadiths": [], "metadata": {}},
        )

    ar_data = _http_get_json(f"{DEFAULT_CDN_BASE}/{prefixes['ar']}.min.json")
    en_data = _http_get_json(f"{DEFAULT_CDN_BASE}/{prefixes['en']}.min.json")
    try:
        ur_data = _http_get_json(f"{DEFAULT_CDN_BASE}/{prefixes['ur']}.min.json")
    except Exception:
        ur_data = {"hadiths": [], "metadata": {}}
    return (ar_data, en_data, ur_data)


def transform_book_editions(
    book_slug: str,
    ar_data: Dict[str, Any],
    en_data: Dict[str, Any],
    ur_data: Dict[str, Any],
    tagger: CuratedHadithTagger,
    limit: Optional[int] = None,
) -> Tuple[List[ChapterRecord], List[HadithEntryRecord], Dict[str, int]]:
    """
    Pure, deterministic transformation from raw AR/EN/UR JSON editions into
    sanitized D1 `ChapterRecord` and `HadithEntryRecord` lists.
    """
    ar_meta_sections = (ar_data.get("metadata") or {}).get("sections") or {}
    en_meta_sections = (en_data.get("metadata") or {}).get("sections") or {}
    ur_meta_sections = (ur_data.get("metadata") or {}).get("sections") or {}

    en_by_num: Dict[str, Dict[str, Any]] = {}
    for h in en_data.get("hadiths") or []:
        num_str, _ = parse_hadith_number_int(h.get("hadithnumber") or h.get("arabicnumber"))
        if num_str:
            en_by_num[num_str] = h

    ur_by_num: Dict[str, Dict[str, Any]] = {}
    for h in ur_data.get("hadiths") or []:
        num_str, _ = parse_hadith_number_int(h.get("hadithnumber") or h.get("arabicnumber"))
        if num_str:
            ur_by_num[num_str] = h

    chapters_map: Dict[int, ChapterRecord] = {}
    entries: List[HadithEntryRecord] = []
    seen_ids: set[str] = set()
    now_ts = int(time.time())
    stats = {"total": 0, "published": 0, "draft_flagged": 0, "portion1": 0, "portion2": 0}

    raw_ar_hadiths = ar_data.get("hadiths") or []
    if limit is not None and limit > 0:
        raw_ar_hadiths = raw_ar_hadiths[:limit]

    for raw in raw_ar_hadiths:
        num_str, num_int = parse_hadith_number_int(raw.get("hadithnumber") or raw.get("arabicnumber"))
        if not num_str or num_int <= 0:
            continue

        canonical_id = f"{book_slug}:{num_str}"
        if canonical_id in seen_ids:
            continue
        seen_ids.add(canonical_id)

        raw_arabic = str(raw.get("text") or "").strip()
        if not raw_arabic:
            continue
        locked_arabic, arabic_sha = lock_arabic_verbatim(raw_arabic)

        en_item = en_by_num.get(num_str) or {}
        ur_item = ur_by_num.get(num_str) or {}

        raw_en_text = str(en_item.get("text") or "").strip() or None
        raw_ur_text = str(ur_item.get("text") or "").strip() or None
        narrator_en, clean_en_text = split_narrator_en(raw_en_text)

        # Chapter extraction
        ref = raw.get("reference") or en_item.get("reference") or {}
        book_num_raw = ref.get("book")
        try:
            chapter_num = int(book_num_raw) if book_num_raw is not None else 1
        except (TypeError, ValueError):
            chapter_num = 1
        if chapter_num < 1:
            chapter_num = 1

        chapter_id = f"{book_slug}-ch-{chapter_num}"
        ch_title_en = str(en_meta_sections.get(str(chapter_num)) or f"Book {chapter_num}").strip()
        ch_title_ar = str(ar_meta_sections.get(str(chapter_num)) or "").strip() or None
        ch_title_ur = str(ur_meta_sections.get(str(chapter_num)) or "").strip() or None

        if chapter_num not in chapters_map:
            chapters_map[chapter_num] = ChapterRecord(
                id=chapter_id,
                book_slug=book_slug,
                chapter_number=chapter_num,
                title_en=ch_title_en,
                title_ur=ch_title_ur,
                title_ar=ch_title_ar,
                hadith_count=0,
            )
        chapters_map[chapter_num].hadith_count += 1

        # Strict Classical Sunni Grading Lock
        raw_grades = list(en_item.get("grades") or []) + list(raw.get("grades") or [])
        classical_grade, classical_grader = sanitize_hadith_grading(book_slug, raw_grades)

        # English translation polemical bracket audit
        audit_res = audit_english_translation(raw_en_text)

        # Deterministic Portion 1 / Portion 2 curation tagging
        portion_tag, topic_slug, is_featured, user_queries_text = tagger.tag_entry(
            canonical_id=canonical_id,
            chapter_title_en=ch_title_en,
        )

        record = HadithEntryRecord(
            id=canonical_id,
            book_slug=book_slug,
            chapter_id=chapter_id,
            hadith_number=num_str,
            hadith_number_int=num_int,
            narrator_en=narrator_en,
            narrator_ur=None,
            text_arabic=locked_arabic,
            text_urdu=raw_ur_text,
            text_english=clean_en_text,
            classical_grade=classical_grade,
            classical_grader=classical_grader,
            portion_tag=portion_tag,
            topic_slug=topic_slug,
            is_featured=is_featured,
            user_queries_text=user_queries_text,
            arabic_sha256=arabic_sha,
            verification_status=audit_res.verification_status,
            updated_at=now_ts,
        )
        entries.append(record)

        stats["total"] += 1
        if audit_res.verification_status == "published":
            stats["published"] += 1
        else:
            stats["draft_flagged"] += 1
        if portion_tag == "aqeedah_foundations":
            stats["portion1"] += 1
        elif portion_tag == "everyday_sunnah":
            stats["portion2"] += 1

    # Hard assertion gate: zero denylisted graders allowed anywhere
    assert_zero_denylisted_entries(asdict(e) for e in entries)

    ordered_chapters = sorted(chapters_map.values(), key=lambda c: c.chapter_number)
    return (ordered_chapters, entries, stats)


def _batches(items: Sequence[Any], size: int) -> Iterable[Sequence[Any]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


class CloudflareEdgeClient:
    """Parameterized Cloudflare D1 REST + Workers AI BGE-M3 + Vectorize NDJSON uploader."""

    def __init__(self) -> None:
        if requests is None:
            raise RuntimeError("requests is required for Cloudflare API calls.")
        self.account_id = os.environ["CLOUDFLARE_ACCOUNT_ID"].strip()
        self.api_token = os.environ["CLOUDFLARE_API_TOKEN"].strip()
        self.d1_database_id = os.environ["CLOUDFLARE_D1_DATABASE_ID"].strip()
        self.vectorize_index = os.environ.get("HADITH_VECTORIZE_INDEX", DEFAULT_VECTORIZE_INDEX).strip()
        self.admin_api_url = os.environ.get("TADABBUR_ADMIN_API_URL", "").strip()
        self.admin_token = os.environ.get("TADABBUR_ADMIN_TOKEN", "").strip()
        self.session = requests.Session()
        self.session.headers.update({"Authorization": f"Bearer {self.api_token}"})

    def d1_query(self, sql: str, params: Optional[Sequence[Any]] = None) -> List[Dict[str, Any]]:
        url = (
            f"https://api.cloudflare.com/client/v4/accounts/{self.account_id}"
            f"/d1/database/{self.d1_database_id}/query"
        )
        payload: Dict[str, Any] = {"sql": sql}
        if params is not None:
            payload["params"] = list(params)
        resp = self.session.post(url, json=payload, timeout=60)
        resp.raise_for_status()
        body = resp.json()
        if not body.get("success"):
            raise RuntimeError(f"D1 query failed: {body.get('errors')}")
        results = body.get("result") or []
        if results and isinstance(results[0], dict):
            return results[0].get("results") or []
        return []

    def upsert_chapters(self, chapters: Sequence[ChapterRecord]) -> None:
        for chunk in _batches(chapters, 100):
            placeholders = ", ".join(["(?, ?, ?, ?, ?, ?, ?)"] * len(chunk))
            params: List[Any] = []
            for ch in chunk:
                params.extend([
                    ch.id,
                    ch.book_slug,
                    ch.chapter_number,
                    ch.title_en,
                    ch.title_ur,
                    ch.title_ar,
                    ch.hadith_count,
                ])
            sql = f"""
            INSERT INTO hadith_chapters (
              id, book_slug, chapter_number, title_en, title_ur, title_ar, hadith_count
            ) VALUES {placeholders}
            ON CONFLICT(id) DO UPDATE SET
              title_en = excluded.title_en,
              title_ur = excluded.title_ur,
              title_ar = excluded.title_ar,
              hadith_count = excluded.hadith_count;
            """
            self.d1_query(sql, params)

    def upsert_entries(self, entries: Sequence[HadithEntryRecord]) -> None:
        # 19 bound columns per row -> batch of 50 stays safely under SQLite's 999 bind parameter limit
        for chunk in _batches(entries, 50):
            placeholders = ", ".join(
                ["(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"] * len(chunk)
            )
            params: List[Any] = []
            for e in chunk:
                params.extend([
                    e.id,
                    e.book_slug,
                    e.chapter_id,
                    e.hadith_number,
                    e.hadith_number_int,
                    e.narrator_en,
                    e.narrator_ur,
                    e.text_arabic,
                    e.text_urdu,
                    e.text_english,
                    e.classical_grade,
                    e.classical_grader,
                    e.portion_tag,
                    e.topic_slug,
                    e.is_featured,
                    e.user_queries_text,
                    e.arabic_sha256,
                    e.verification_status,
                    e.updated_at,
                ])
            sql = f"""
            INSERT INTO hadith_entries (
              id, book_slug, chapter_id, hadith_number, hadith_number_int,
              narrator_en, narrator_ur, text_arabic, text_urdu, text_english,
              classical_grade, classical_grader, portion_tag, topic_slug,
              is_featured, user_queries_text, arabic_sha256, verification_status, updated_at
            ) VALUES {placeholders}
            ON CONFLICT(id) DO UPDATE SET
              chapter_id = excluded.chapter_id,
              hadith_number = excluded.hadith_number,
              hadith_number_int = excluded.hadith_number_int,
              narrator_en = excluded.narrator_en,
              narrator_ur = excluded.narrator_ur,
              text_arabic = excluded.text_arabic,
              text_urdu = excluded.text_urdu,
              text_english = excluded.text_english,
              classical_grade = excluded.classical_grade,
              classical_grader = excluded.classical_grader,
              portion_tag = excluded.portion_tag,
              topic_slug = excluded.topic_slug,
              is_featured = excluded.is_featured,
              user_queries_text = excluded.user_queries_text,
              arabic_sha256 = excluded.arabic_sha256,
              verification_status = excluded.verification_status,
              updated_at = excluded.updated_at;
            """
            self.d1_query(sql, params)

    def embed_bge_m3(self, texts: Sequence[str]) -> List[List[float]]:
        url = (
            f"https://api.cloudflare.com/client/v4/accounts/{self.account_id}"
            f"/ai/run/{DEFAULT_BGE_MODEL}"
        )
        vectors: List[List[float]] = []
        for chunk in _batches(list(texts), 50):
            resp = self.session.post(url, json={"text": list(chunk)}, timeout=90)
            resp.raise_for_status()
            body = resp.json()
            data = (body.get("result") or {}).get("data") or []
            if len(data) != len(chunk):
                raise RuntimeError(f"BGE-M3 batch mismatch: expected {len(chunk)}, got {len(data)}")
            vectors.extend(data)
        return vectors

    def upsert_vectorize(self, entries: Sequence[HadithEntryRecord]) -> None:
        published = [e for e in entries if e.verification_status == "published"]
        if not published:
            return
        texts = [
            " ".join(
                part
                for part in [
                    e.narrator_en or "",
                    e.text_english or "",
                    e.text_urdu or "",
                    e.user_queries_text or "",
                ]
                if part
            )[:2400]
            for e in published
        ]
        vectors = self.embed_bge_m3(texts)

        url = (
            f"https://api.cloudflare.com/client/v4/accounts/{self.account_id}"
            f"/vectorize/v2/indexes/{self.vectorize_index}/upsert"
        )
        records = []
        for e, vec in zip(published, vectors):
            meta: Dict[str, Any] = {"book_slug": e.book_slug}
            if e.portion_tag:
                meta["portion_tag"] = e.portion_tag
            if e.topic_slug:
                meta["topic_slug"] = e.topic_slug
            records.append({"id": e.id, "values": vec, "metadata": meta})

        for chunk in _batches(records, 500):
            ndjson = "\n".join(json.dumps(item, ensure_ascii=False) for item in chunk)
            resp = self.session.post(
                url,
                data=ndjson.encode("utf-8"),
                headers={"Content-Type": "application/x-ndjson"},
                timeout=90,
            )
            resp.raise_for_status()

    def run_sql_denylist_audit(self) -> None:
        violations = self.d1_query(DENYLIST_SQL_AUDIT_QUERY)
        if violations:
            raise RuntimeError(
                f"D1 SQL Denylist Audit FAILED ({len(violations)} violations): {violations[:3]}"
            )

    def publish_book(self, book_slug: str, total_published: int) -> None:
        self.d1_query(
            """
            UPDATE hadith_books
            SET total_hadiths = ?, is_published = 1
            WHERE slug = ?;
            """,
            [total_published, book_slug],
        )

    def bump_corpus_version(self) -> None:
        if self.admin_api_url and self.admin_token:
            resp = self.session.post(
                f"{self.admin_api_url.rstrip('/')}/api/tadabbur/admin/corpus-bump",
                headers={"X-Admin-Token": self.admin_token},
                timeout=30,
            )
            resp.raise_for_status()
            return
        self.d1_query(
            """
            UPDATE corpus_meta
            SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = unixepoch()
            WHERE key = 'corpus_version';
            """
        )


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Lawaih Tadabbur Phase 5 Hadith D1/Vectorize Pipeline")
    parser.add_argument(
        "--book",
        default="wave1",
        help="Target collection slug (sahih-bukhari, sahih-muslim, sunan-abi-dawud, jami-tirmidhi, sunan-nasai, sunan-ibn-majah, wave1, wave2, all)",
    )
    parser.add_argument("--source-dir", type=Path, default=None, help="Optional local directory with raw Hadith JSON files")
    parser.add_argument("--work-dir", type=Path, default=DEFAULT_WORK_DIR, help="Checkpoint output directory")
    parser.add_argument("--dry-run", action="store_true", help="Parse, sanitize, audit, and write checkpoints without uploading to D1/Vectorize")
    parser.add_argument("--skip-embed", action="store_true", help="Skip Workers AI BGE-M3 embeddings and Vectorize upsert")
    parser.add_argument("--force-reparse", action="store_true", help="Ignore cached per-book checkpoints")
    parser.add_argument("--limit", type=int, default=None, help="Optional max hadiths per book (useful for smoke tests)")
    args = parser.parse_args(argv)

    books = expand_book_selection(args.book)
    args.work_dir.mkdir(parents=True, exist_ok=True)
    tagger = CuratedHadithTagger()
    cf_client = None if args.dry_run else CloudflareEdgeClient()

    for slug in books:
        checkpoint_path = args.work_dir / f"{slug}.sanitized.json"
        if checkpoint_path.exists() and not args.force_reparse and args.limit is None:
            print(f"[checkpoint] Reusing {checkpoint_path}")
            cached = json.loads(checkpoint_path.read_text(encoding="utf-8"))
            chapters = [ChapterRecord(**c) for c in cached["chapters"]]
            entries = [HadithEntryRecord(**e) for e in cached["entries"]]
            stats = cached["stats"]
            assert_zero_denylisted_entries(asdict(e) for e in entries)
        else:
            print(f"[fetch] Loading editions for {slug}...")
            ar_data, en_data, ur_data = load_raw_book_editions(slug, source_dir=args.source_dir)
            chapters, entries, stats = transform_book_editions(
                slug, ar_data, en_data, ur_data, tagger, limit=args.limit
            )
            checkpoint_path.write_text(
                json.dumps(
                    {
                        "book_slug": slug,
                        "stats": stats,
                        "chapters": [asdict(c) for c in chapters],
                        "entries": [asdict(e) for e in entries],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )

        print(
            f"[sanitized] {slug}: chapters={len(chapters)} total={stats['total']} "
            f"published={stats['published']} draft_flagged={stats['draft_flagged']} "
            f"portion1={stats['portion1']} portion2={stats['portion2']}"
        )

        if cf_client is not None:
            cf_client.upsert_chapters(chapters)
            cf_client.upsert_entries(entries)
            if not args.skip_embed:
                cf_client.upsert_vectorize(entries)
            cf_client.run_sql_denylist_audit()
            cf_client.publish_book(slug, stats["published"])
            print(f"[published] {slug}: D1 & SQL denylist audit passed, is_published=1")

    if cf_client is not None:
        cf_client.bump_corpus_version()
        print("[done] Bumped corpus_version to auto-invalidate KV search cache.")
    else:
        print("[dry-run] Complete. Zero denylisted graders verified across all checkpoints.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
