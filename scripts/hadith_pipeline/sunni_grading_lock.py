#!/usr/bin/env python3
"""
Lawaih Tadabbur Phase 5 — Strict Classical Sunni Grading Lock & Arabic Verbatim Guard.

Hard rules enforced before any narration enters Cloudflare D1:
1. Grader Denylist Stripper: strips any grader matching modern/non-classical denylist
   terms (albani, al-albani, zubair ali zai, darussalam, shuaib, arnaut, salafi, wahhabi).
2. Classical Sunni Grading Policy:
   - Sahih al-Bukhari & Sahih Muslim: always ('Sahih', 'Sahihayn Consensus').
   - Wave 2 Sunan: retain ONLY verified classical Sunni Muhaddith gradings
     (Imam al-Tirmidhi, Imam al-Nawawi, Hafiz Ibn Hajar al-Asqalani,
      Allama Badr-ud-Din al-Ayni, Imam al-Suyuti, Imam al-Hakim).
   - Never fall back to a denylisted modern grader; return (None, None) when absent.
3. Arabic Verbatim Lock: Unicode NFC normalization + SHA-256 fingerprint.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

SAHIHAYN_SLUGS = frozenset({"sahih-bukhari", "sahih-muslim"})

# Case-insensitive substrings & normalized patterns strictly forbidden anywhere in grader metadata
DENYLISTED_GRADER_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"albani|alb[aā]n[iī]", re.IGNORECASE),
    re.compile(r"al[\s\-_]*albani", re.IGNORECASE),
    re.compile(r"zubair(?:\s+ali\s+zai)?|ali\s+zai", re.IGNORECASE),
    re.compile(r"dar[\s\-_]*us[\s\-_]*salam|darussalam", re.IGNORECASE),
    re.compile(r"shuaib|shu['’`]?ayb", re.IGNORECASE),
    re.compile(r"arnaut|arna['’`]?[uo]+t", re.IGNORECASE),
    re.compile(r"salafi", re.IGNORECASE),
    re.compile(r"wahhabi|wahabi", re.IGNORECASE),
)

# SQL WHERE clause used for automated post-ingestion D1 audit verification
DENYLIST_SQL_AUDIT_QUERY = """
SELECT id, book_slug, classical_grade, classical_grader
FROM hadith_entries
WHERE lower(coalesce(classical_grader, '')) LIKE '%albani%'
   OR lower(coalesce(classical_grader, '')) LIKE '%zubair%'
   OR lower(coalesce(classical_grader, '')) LIKE '%darussalam%'
   OR lower(coalesce(classical_grader, '')) LIKE '%shuaib%'
   OR lower(coalesce(classical_grader, '')) LIKE '%arnaut%'
   OR lower(coalesce(classical_grader, '')) LIKE '%salafi%'
   OR lower(coalesce(classical_grader, '')) LIKE '%wahhabi%'
   OR lower(coalesce(classical_grade, '')) LIKE '%albani%'
   OR lower(coalesce(classical_grade, '')) LIKE '%zubair%'
   OR lower(coalesce(classical_grade, '')) LIKE '%darussalam%'
   OR lower(coalesce(classical_grade, '')) LIKE '%arnaut%'
LIMIT 25;
""".strip()

# Allowlisted classical Sunni Muhaddithun mapped to canonical display names
CLASSICAL_GRADER_ALLOWLIST: Tuple[Tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\btirmidh[iī]\b", re.IGNORECASE), "Imam al-Tirmidhi"),
    (re.compile(r"\bnawaw[iī]\b", re.IGNORECASE), "Imam al-Nawawi"),
    (re.compile(r"\bibn\s+hajar\b|\basqalan[iī]\b", re.IGNORECASE), "Hafiz Ibn Hajar al-Asqalani"),
    (re.compile(r"\bayn[iī]\b|\bbadr[\s\-]+ud[\s\-]+din\b", re.IGNORECASE), "Allama Badr-ud-Din al-Ayni"),
    (re.compile(r"\bsuyut[iī]\b", re.IGNORECASE), "Imam al-Suyuti"),
    (re.compile(r"\bhakim\b|\bhaakim\b", re.IGNORECASE), "Imam al-Hakim"),
    (re.compile(r"\bsahihayn\s+consensus\b", re.IGNORECASE), "Sahihayn Consensus"),
)


def is_denylisted_grader(text: Optional[str]) -> bool:
    """Returns True if a grader name or grade string contains any denylisted modern grader."""
    if not text:
        return False
    normalized = unicodedata.normalize("NFKD", str(text))
    ascii_folded = "".join(ch for ch in normalized if not unicodedata.combining(ch))
    for pattern in DENYLISTED_GRADER_PATTERNS:
        if pattern.search(text) or pattern.search(ascii_folded):
            return True
    return False


def match_classical_sunni_grader(raw_name: Optional[str]) -> Optional[str]:
    """Returns the canonical classical Sunni Muhaddith name, or None if not allowlisted."""
    if not raw_name or is_denylisted_grader(raw_name):
        return None
    normalized = unicodedata.normalize("NFKD", str(raw_name))
    ascii_folded = "".join(ch for ch in normalized if not unicodedata.combining(ch))
    for pattern, canonical in CLASSICAL_GRADER_ALLOWLIST:
        if pattern.search(raw_name) or pattern.search(ascii_folded):
            return canonical
    return None


def normalize_classical_grade(raw_grade: Optional[str]) -> Optional[str]:
    """Normalizes a classical grade label strictly into D1 CHECK ('Sahih' | 'Hasan' | 'Daif')."""
    if not raw_grade or is_denylisted_grader(raw_grade):
        return None
    s = unicodedata.normalize("NFKD", str(raw_grade)).lower()
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    # Order matters: Sahih before Hasan so "Hasan Sahih" maps to Sahih
    if "sahih" in s or "mutawatir" in s or "agreed upon" in s or "muttafaq" in s:
        return "Sahih"
    if "hasan" in s or "jayyid" in s or "salih" in s:
        return "Hasan"
    if "daif" in s or "da'if" in s or "dhaif" in s or "weak" in s:
        return "Daif"
    return None


def sanitize_hadith_grading(
    book_slug: str,
    raw_grades: Optional[Sequence[Dict[str, Any]]] = None,
) -> Tuple[Optional[str], Optional[str]]:
    """
    Applies the strict Classical Sunni Grading Policy:
    - sahih-bukhari / sahih-muslim -> ('Sahih', 'Sahihayn Consensus')
    - Wave 2 Sunan -> retain ONLY allowlisted classical Sunni Muhaddithun, stripping all
      denylisted modern graders; returns (None, None) when no classical grading exists.
    """
    slug = (book_slug or "").strip().lower()
    if slug in SAHIHAYN_SLUGS:
        return ("Sahih", "Sahihayn Consensus")

    if not raw_grades:
        return (None, None)

    for entry in raw_grades:
        if not isinstance(entry, dict):
            continue
        raw_name = str(entry.get("name") or entry.get("grader") or "").strip()
        raw_grade = str(entry.get("grade") or entry.get("grading") or "").strip()

        if is_denylisted_grader(raw_name) or is_denylisted_grader(raw_grade):
            continue

        canonical_grader = match_classical_sunni_grader(raw_name)
        if not canonical_grader:
            continue

        canonical_grade = normalize_classical_grade(raw_grade)
        if canonical_grade:
            return (canonical_grade, canonical_grader)

    return (None, None)


def lock_arabic_verbatim(text_arabic: str) -> Tuple[str, str]:
    """
    Normalizes verbatim Arabic Hadith text strictly to Unicode NFC without altering
    diacritics or words, and computes its immutable SHA-256 hex digest.
    """
    normalized = unicodedata.normalize("NFC", (text_arabic or "").strip())
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
    return (normalized, digest)


def assert_zero_denylisted_entries(entries: Iterable[Dict[str, Any]]) -> None:
    """Hard gate: raises ValueError if any entry still carries a denylisted grader string."""
    violations: List[str] = []
    for row in entries:
        grader = row.get("classical_grader")
        grade = row.get("classical_grade")
        if is_denylisted_grader(grader) or is_denylisted_grader(grade):
            violations.append(f"{row.get('id')}: grade={grade!r}, grader={grader!r}")
    if violations:
        sample = "; ".join(violations[:5])
        raise ValueError(
            f"Classical Sunni Grading Lock violation ({len(violations)} entries): {sample}"
        )
