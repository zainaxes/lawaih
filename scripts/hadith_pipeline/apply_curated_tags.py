#!/usr/bin/env python3
"""
Lawaih Tadabbur Phase 5 — Deterministic Portion 1 & Portion 2 Curation Tagger.

Enforces strict determinism:
- Never lets an LLM invent or guess Hadith numbers for Aqeedah.
- Reads version-controlled JSON maps (`curated_portion1_aqeedah.json` and
  `curated_portion2_sunnah.json`) keyed by immutable canonical ID `"{book_slug}:{hadith_number}"`.
- Validates every single `topic_slug` directly against `migrations/0002_tadabbur_seeds.sql`
  so foreign keys into `hadith_topics(slug)` never fail.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, Optional, Set, Tuple

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parents[1]
SEED_SQL_PATH = REPO_ROOT / "migrations" / "0002_tadabbur_seeds.sql"
PORTION1_MAP_PATH = PIPELINE_DIR / "curated_portion1_aqeedah.json"
PORTION2_MAP_PATH = PIPELINE_DIR / "curated_portion2_sunnah.json"

TOPIC_SEED_RE = re.compile(
    r"\(\s*'([a-z0-9-]+)'\s*,\s*'(aqeedah_foundations|everyday_sunnah)'\s*,"
)


def load_seeded_hadith_topics(seed_sql_path: Path = SEED_SQL_PATH) -> Dict[str, str]:
    """Parses `migrations/0002_tadabbur_seeds.sql` and returns `{topic_slug: portion}`."""
    sql = seed_sql_path.read_text(encoding="utf-8")
    topics: Dict[str, str] = {}
    for match in TOPIC_SEED_RE.finditer(sql):
        slug, portion = match.group(1), match.group(2)
        topics[slug] = portion
    return topics


class CuratedHadithTagger:
    """Deterministic Portion 1 & Portion 2 tagger with FK validation."""

    def __init__(
        self,
        portion1_path: Path = PORTION1_MAP_PATH,
        portion2_path: Path = PORTION2_MAP_PATH,
        seed_sql_path: Path = SEED_SQL_PATH,
    ) -> None:
        self.valid_topics: Dict[str, str] = load_seeded_hadith_topics(seed_sql_path)
        self.portion1_entries: Dict[str, Dict[str, Any]] = {}
        self.portion2_entries: Dict[str, Dict[str, Any]] = {}
        self.portion2_chapter_rules: list[Tuple[re.Pattern[str], str, str]] = []

        self._load_maps(portion1_path, portion2_path)

    def _validate_slug(self, topic_slug: str, expected_portion: str, source: str) -> None:
        actual = self.valid_topics.get(topic_slug)
        if actual != expected_portion:
            raise ValueError(
                f"Invalid topic_slug '{topic_slug}' in {source}: "
                f"expected portion '{expected_portion}', found {actual!r} in migrations/0002_tadabbur_seeds.sql"
            )

    def _load_maps(self, p1_path: Path, p2_path: Path) -> None:
        p1_data = json.loads(p1_path.read_text(encoding="utf-8"))
        for canonical_id, cfg in p1_data.get("entries", {}).items():
            topic_slug = str(cfg["topic_slug"]).strip()
            self._validate_slug(topic_slug, "aqeedah_foundations", p1_path.name)
            self.portion1_entries[canonical_id] = {
                "portion_tag": "aqeedah_foundations",
                "topic_slug": topic_slug,
                "is_featured": 1 if cfg.get("is_featured") else 0,
                "user_queries_text": str(cfg.get("user_queries_text") or "").strip(),
            }

        p2_data = json.loads(p2_path.read_text(encoding="utf-8"))
        for canonical_id, cfg in p2_data.get("entries", {}).items():
            topic_slug = str(cfg["topic_slug"]).strip()
            self._validate_slug(topic_slug, "everyday_sunnah", p2_path.name)
            self.portion2_entries[canonical_id] = {
                "portion_tag": "everyday_sunnah",
                "topic_slug": topic_slug,
                "is_featured": 1 if cfg.get("is_featured") else 0,
                "user_queries_text": str(cfg.get("user_queries_text") or "").strip(),
            }

        for rule in p2_data.get("chapter_rules", []):
            topic_slug = str(rule["topic_slug"]).strip()
            self._validate_slug(topic_slug, "everyday_sunnah", f"{p2_path.name}:chapter_rules")
            keywords = [re.escape(str(k).strip()) for k in rule.get("keywords", []) if str(k).strip()]
            if not keywords:
                continue
            pattern = re.compile(r"\b(?:" + "|".join(keywords) + r")\b", re.IGNORECASE)
            queries_hint = str(rule.get("user_queries_text") or "").strip()
            self.portion2_chapter_rules.append((pattern, topic_slug, queries_hint))

    def tag_entry(
        self,
        canonical_id: str,
        chapter_title_en: Optional[str] = None,
    ) -> Tuple[Optional[str], Optional[str], int, str]:
        """
        Returns `(portion_tag, topic_slug, is_featured, user_queries_text)`.
        Priority:
          1. Exact canonical ID match in `curated_portion1_aqeedah.json`
          2. Exact canonical ID match in `curated_portion2_sunnah.json`
          3. Deterministic chapter-title rule in `curated_portion2_sunnah.json`
          4. Untagged `(None, None, 0, '')` (still browsable & searchable in Portion 3)
        """
        if canonical_id in self.portion1_entries:
            cfg = self.portion1_entries[canonical_id]
            return (
                cfg["portion_tag"],
                cfg["topic_slug"],
                cfg["is_featured"],
                cfg["user_queries_text"],
            )

        if canonical_id in self.portion2_entries:
            cfg = self.portion2_entries[canonical_id]
            return (
                cfg["portion_tag"],
                cfg["topic_slug"],
                cfg["is_featured"],
                cfg["user_queries_text"],
            )

        if chapter_title_en:
            for pattern, topic_slug, hint in self.portion2_chapter_rules:
                if pattern.search(chapter_title_en):
                    return ("everyday_sunnah", topic_slug, 0, hint)

        return (None, None, 0, "")

    def covered_portion1_slugs(self) -> Set[str]:
        return {cfg["topic_slug"] for cfg in self.portion1_entries.values()}

    def covered_portion2_slugs(self) -> Set[str]:
        slugs = {cfg["topic_slug"] for cfg in self.portion2_entries.values()}
        slugs.update(topic_slug for _, topic_slug, _ in self.portion2_chapter_rules)
        return slugs
