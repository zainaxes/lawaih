#!/usr/bin/env python3
"""
Lawaih Tadabbur Phase 5 — Classical Sunni English Translation Auditor.

Detects polemical, anthropomorphic, or sectarian bracketed interpolations inserted
by modern translators into English Hadith renderings (while leaving benign clarificatory
brackets like "[i.e., the Prophet]" untouched). Any flagged narration is held in
`verification_status = 'draft'` until manually reviewed and cleaned.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import List, Tuple

BRACKET_SEGMENT_RE = re.compile(r"\[([^\[\]]{3,320})\]")

# Patterns specifically targeting polemical/anthropomorphic/sectarian translator interpolations
POLEMICAL_BRACKET_PATTERNS: Tuple[Tuple[str, re.Pattern[str]], ...] = (
    (
        "anthropomorphic_gloss",
        re.compile(
            r"\b(?:literally\s+(?:on|above|descends|hand|face|shin|foot)|"
            r"in\s+a\s+manner\s+that\s+suits\s+his\s+majesty|"
            r"rose\s+over\s+the\s+throne\s+in\s+person|"
            r"above\s+the\s+throne\s+with\s+his\s+essence)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "denylisted_translator_note",
        re.compile(
            r"\b(?:albani|al-albani|zubair\s+ali\s+zai|darussalam|salafi|wahhabi|"
            r"ibn\s+baz|uthaymeen|fawzan)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "sectarian_polemic_gloss",
        re.compile(
            r"\b(?:grave\s+worshippers?|sufi\s+innovators?|ash['’`]?ari\s+error|"
            r"maturidi\s+error|tawassul\s+is\s+shirk|tabarruk\s+is\s+shirk|"
            r"mawlid\s+is\s+bid['’`]?ah|celebrating\s+milad\s+is\s+haram)\b",
            re.IGNORECASE,
        ),
    ),
)


@dataclass(frozen=True)
class TranslationAuditResult:
    is_clean: bool
    flags: Tuple[str, ...]
    verification_status: str  # 'published' when clean, 'draft' when flagged


def audit_english_translation(text_english: str | None) -> TranslationAuditResult:
    """
    Audits bracketed segments inside `text_english`.
    Returns `is_clean=True, verification_status='published'` if no polemical bracketed
    interpolations are present; otherwise returns `is_clean=False, verification_status='draft'`.
    """
    if not text_english:
        return TranslationAuditResult(is_clean=True, flags=(), verification_status="published")

    found_flags: List[str] = []
    for match in BRACKET_SEGMENT_RE.finditer(text_english):
        inner = match.group(1)
        for flag_name, pattern in POLEMICAL_BRACKET_PATTERNS:
            if pattern.search(inner):
                found_flags.append(f"{flag_name}:{inner[:80]}")

    if found_flags:
        return TranslationAuditResult(
            is_clean=False,
            flags=tuple(found_flags),
            verification_status="draft",
        )

    return TranslationAuditResult(is_clean=True, flags=(), verification_status="published")
