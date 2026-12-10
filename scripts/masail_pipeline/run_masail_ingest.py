#!/usr/bin/env python3
"""
Lawaih Tadabbur Phase 4 — Resumable R2-Manifest -> D1 + Vectorize Masail Pipeline.

Reads already-synced Hanafi books directly from Cloudflare R2
(`ltadabbur-storage/tadabbur/books/r2_books_manifest.json`), parses rulings across
page boundaries with exact `pdf_page_index` + normalized `[0..1]` HOCR bounding boxes,
enforces strict 30x5 D1 taxonomy FK integrity and Urdu OCR quality gating, embeds via
Cloudflare Workers AI (`@cf/baai/bge-m3`), bulk-upserts into D1 (`lawaih-tadabbur-db`)
and Vectorize (`tadabbur-masail-vec`), and bumps `corpus_version`.

CLI:
  python3 scripts/masail_pipeline/run_masail_ingest.py --book bahar-e-shariat-en [--dry-run] [--skip-embed]
  python3 scripts/masail_pipeline/run_masail_ingest.py --book all
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sys
import time
from dataclasses import asdict, dataclass
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

try:
    from rapidfuzz import fuzz as rf_fuzz  # type: ignore
except ImportError:
    rf_fuzz = None

try:
    from bs4 import BeautifulSoup  # type: ignore
except ImportError:
    BeautifulSoup = None

try:
    import boto3  # type: ignore
except ImportError:
    boto3 = None

try:
    import requests  # type: ignore
except ImportError:
    requests = None

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_SQL_PATH = REPO_ROOT / "migrations" / "0002_tadabbur_seeds.sql"
CHAPTER_MAP_PATH = Path(__file__).resolve().parent / "book_chapter_map.json"
DEFAULT_WORK_DIR = Path("/tmp/masail_parse")
DEFAULT_R2_BUCKET = os.environ.get("R2_BUCKET", "ltadabbur-storage")
DEFAULT_MANIFEST_KEY = "tadabbur/books/r2_books_manifest.json"
DEFAULT_VECTORIZE_INDEX = "tadabbur-masail-vec"
DEFAULT_BGE_MODEL = "@cf/baai/bge-m3"

# Ordered Fiqh boundary patterns (English + Urdu)
ORDERED_FIQH_RE = re.compile(
    r"(?im)(?:^|\n)\s*(?:"
    r"(?:mas['’`]?a?la[h]?|issue|ruling)\s*(?:no\.?|#)?\s*(\d{1,4})\s*[:.\-–)]"
    r"|مسئلہ\s*(?:نمبر)?\s*([\d۰-۹]{1,4})\s*[:.\-–)]?"
    r")"
)

# Fatwa Q&A boundary patterns (Urdu + Roman Urdu / English)
FATWA_QA_RE = re.compile(
    r"(?im)(?:^|\n)\s*(?:"
    r"(?:سوال\s*(?:نمبر)?\s*[\d۰-۹]*\s*[:.\-–]?)"
    r"|(?:sawal|question)\s*(?:no\.?|#)?\s*\d*\s*[:.\-–]"
    r")"
)

JAWAB_RE = re.compile(r"(?im)(?:^|\n)\s*(?:جواب|al-?jawab|jawab|answer)\s*[:.\-–]?")
BBOX_TITLE_RE = re.compile(r"bbox\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)")
X_WCONF_RE = re.compile(r"x_wconf\s+(\d+)")

URDU_CHAR_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]")
URDU_CORRUPT_RE = re.compile(r"[\uFFFD□■▪◊]|(?:[^\s\u0600-\u06FF\w.,:;()\[\]؟،۔\-/'\"!?]{3,})")

ROMAN_URDU_SYNONYMS: Dict[str, List[str]] = {
    "wudu": ["wuzu", "wazu", "وضو"],
    "ablution": ["wuzu", "wudu", "وضو"],
    "blood": ["khoon", "khun", "خون"],
    "bleeding": ["khoon nikalna", "khoon behna", "خون بہنا"],
    "salah": ["namaz", "namaaz", "نماز"],
    "prayer": ["namaz", "salah", "نماز"],
    "fast": ["roza", "roza rakhna", "روزہ"],
    "fasting": ["roza", "sawm", "روزہ"],
    "zakah": ["zakat", "zakaat", "زکوٰۃ"],
    "gold": ["sona", "zewar", "سونا"],
    "marriage": ["nikah", "shadi", "نکاح"],
    "divorce": ["talaq", "talaaq", "طلاق"],
    "interest": ["sood", "riba", "سود"],
    "bath": ["ghusl", "ghusal", "غسل"],
    "menstruation": ["haiz", "hayd", "حیض"],
    "sajdah": ["sajda sahw", "sajdah sahu", "سجدۂ سہو"],
}

CONDITION_CUES_RE = re.compile(
    r"(?i)\b(?:provided that|unless|except|condition|however|if and only if|only if|not if|شرط یہ ہے|مگر|الا یہ کہ|بشرطیکہ)\b"
)


@dataclass
class PageTextSpan:
    pdf_page_index: int
    printed_page: int
    text: str


@dataclass
class HocrLineBox:
    text: str
    bbox: Tuple[int, int, int, int]
    wconf: Optional[float]


@dataclass
class HocrPage:
    pdf_page_index: int
    width: int
    height: int
    lines: List[HocrLineBox]


@dataclass
class ParsedMasla:
    id: str
    book_slug: str
    language: str
    category_slug: str
    subcategory_slug: str
    title_en: str
    title_ur: Optional[str]
    ruling_tag: str
    short_answer_en: str
    short_answer_ur: Optional[str]
    verbatim_text: str
    conditions_json: str
    user_questions_text: str
    is_essential: int
    pdf_ref_json: str
    ocr_confidence: float
    verification_status: str
    content_sha256: str


def safe_resolve_under(base_dir: Path, *parts: str) -> Path:
    """Path-traversal safe resolution confined strictly under base_dir."""
    base_real = base_dir.resolve()
    candidate = (base_real.joinpath(*parts)).resolve()
    if candidate != base_real and base_real not in candidate.parents:
        raise ValueError(f"Unsafe path escape blocked: {candidate}")
    return candidate


def partial_match_score(needle: str, haystack: str) -> float:
    """Uses rapidfuzz.fuzz.partial_ratio when available, with deterministic stdlib fallback."""
    a = re.sub(r"\s+", " ", needle).strip().lower()
    b = re.sub(r"\s+", " ", haystack).strip().lower()
    if not a or not b:
        return 0.0
    if rf_fuzz is not None:
        return float(rf_fuzz.partial_ratio(a, b))
    if a in b or b in a:
        return 100.0
    shorter, longer = (a, b) if len(a) <= len(b) else (b, a)
    m = SequenceMatcher(None, shorter, longer)
    best = 0.0
    for block in m.get_matching_blocks():
        start = max(0, block.b - block.a)
        window = longer[start : start + len(shorter)]
        ratio = SequenceMatcher(None, shorter, window).ratio() * 100.0
        if ratio > best:
            best = ratio
    return best


def load_seeded_taxonomy(seed_sql_path: Path = SEED_SQL_PATH) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Dict[str, Any]]]:
    """
    Parses the exact 30 parent + 150 sub-category taxonomy directly from
    migrations/0002_tadabbur_seeds.sql so FK integrity can never drift.
    """
    sql = seed_sql_path.read_text(encoding="utf-8")
    parents: Dict[str, Dict[str, Any]] = {}
    subs: Dict[str, Dict[str, Any]] = {}

    row_re = re.compile(
        r"\('([a-z0-9-]+)',\s*(NULL|'[a-z0-9-]+'),\s*'((?:[^']|'')+)',\s*'((?:[^']|'')+)',\s*'(#[0-9A-Fa-f]{6})',\s*(\d+),\s*([01])\)"
    )
    for m in row_re.finditer(sql):
        slug, parent_raw, label_en, label_ur, accent, order_s, essential_s = m.groups()
        label_en = label_en.replace("''", "'")
        label_ur = label_ur.replace("''", "'")
        if parent_raw == "NULL":
            parents[slug] = {
                "slug": slug,
                "label_en": label_en,
                "label_ur": label_ur,
                "accent_color": accent,
                "display_order": int(order_s),
                "is_essential_topic": int(essential_s),
            }
        else:
            parent_slug = parent_raw.strip("'")
            subs[slug] = {
                "slug": slug,
                "parent_slug": parent_slug,
                "label_en": label_en,
                "label_ur": label_ur,
                "accent_color": accent,
                "display_order": int(order_s),
            }

    if len(parents) != 30 or len(subs) != 150:
        raise RuntimeError(
            f"Expected 30 parents & 150 subcategories from {seed_sql_path}, got {len(parents)} & {len(subs)}"
        )
    return parents, subs


def build_printed_to_pdf_page_map(page_numbers_json: Dict[str, Any]) -> Tuple[Dict[int, int], Dict[int, int]]:
    """
    Builds exact `printed_page -> pdf_page_index` (1-based PDF index) and inverse
    `pdf_page_index -> printed_page` lookup from Internet Archive `*_page_numbers.json`.
    """
    printed_to_pdf: Dict[int, int] = {}
    pdf_to_printed: Dict[int, int] = {}

    pages = page_numbers_json.get("pages")
    if isinstance(pages, list):
        for idx, item in enumerate(pages):
            if not isinstance(item, dict):
                continue
            leaf_num = item.get("leafNum")
            pdf_idx = int(leaf_num) + 1 if isinstance(leaf_num, int) else idx + 1
            raw_pn = str(item.get("pageNumber") or "").strip()
            if raw_pn.isdigit():
                printed = int(raw_pn)
                printed_to_pdf.setdefault(printed, pdf_idx)
                pdf_to_printed[pdf_idx] = printed
    elif isinstance(page_numbers_json, dict):
        for k, v in page_numbers_json.items():
            if str(k).isdigit() and str(v).isdigit():
                printed = int(k)
                pdf_idx = int(v)
                printed_to_pdf[printed] = pdf_idx
                pdf_to_printed[pdf_idx] = printed

    return printed_to_pdf, pdf_to_printed


def parse_hocr_bytes(raw_bytes: bytes, is_gzipped: bool = True) -> Dict[int, HocrPage]:
    """
    Parses an hOCR HTML (gzipped or plain) document into `pdf_page_index -> HocrPage`
    carrying page dimensions and `ocr_line` / `ocr_par` bounding boxes + `x_wconf`.
    """
    html_text = gzip.decompress(raw_bytes).decode("utf-8", errors="replace") if is_gzipped else raw_bytes.decode("utf-8", errors="replace")
    pages: Dict[int, HocrPage] = {}

    if BeautifulSoup is not None:
        soup = BeautifulSoup(html_text, "lxml") if "lxml" in sys.modules else BeautifulSoup(html_text, "html.parser")
        page_nodes = soup.find_all(class_="ocr_page")
        for idx, pnode in enumerate(page_nodes, start=1):
            title_attr = pnode.get("title", "")
            m_page = BBOX_TITLE_RE.search(title_attr)
            width = int(m_page.group(3)) if m_page else 1000
            height = int(m_page.group(4)) if m_page else 1400
            lines: List[HocrLineBox] = []
            line_nodes = pnode.find_all(class_=re.compile(r"\b(?:ocr_line|ocr_par)\b"))
            for lnode in line_nodes:
                lt = lnode.get("title", "")
                mb = BBOX_TITLE_RE.search(lt)
                if not mb:
                    continue
                bbox = (int(mb.group(1)), int(mb.group(2)), int(mb.group(3)), int(mb.group(4)))
                text = re.sub(r"\s+", " ", lnode.get_text(" ", strip=True)).strip()
                if not text:
                    continue
                word_confs = [int(wc.group(1)) for wc in X_WCONF_RE.finditer(str(lnode))]
                avg_conf = (sum(word_confs) / len(word_confs) / 100.0) if word_confs else None
                lines.append(HocrLineBox(text=text, bbox=bbox, wconf=avg_conf))
            pages[idx] = HocrPage(pdf_page_index=idx, width=max(1, width), height=max(1, height), lines=lines)
        return pages

    # Lightweight regex fallback if bs4 is absent in minimal test environments
    page_blocks = re.split(r"(?i)<div[^>]+class=[\"'][^\"']*ocr_page[^\"']*[\"']", html_text)
    for idx, block in enumerate(page_blocks[1:], start=1):
        head_end = block.find(">")
        head = block[:head_end] if head_end != -1 else ""
        m_page = BBOX_TITLE_RE.search(head)
        width = int(m_page.group(3)) if m_page else 1000
        height = int(m_page.group(4)) if m_page else 1400
        lines = []
        for lm in re.finditer(
            r"<(?:span|p|div)[^>]+class=[\"'][^\"']*(?:ocr_line|ocr_par)[^\"']*[\"'][^>]*title=[\"']([^\"']+)[\"'][^>]*>(.*?)</(?:span|p|div)>",
            block,
            re.IGNORECASE | re.DOTALL,
        ):
            lt, inner = lm.groups()
            mb = BBOX_TITLE_RE.search(lt)
            if not mb:
                continue
            bbox = (int(mb.group(1)), int(mb.group(2)), int(mb.group(3)), int(mb.group(4)))
            text = re.sub(r"<[^>]+>", " ", inner)
            text = re.sub(r"\s+", " ", text).strip()
            if not text:
                continue
            word_confs = [int(wc.group(1)) for wc in X_WCONF_RE.finditer(inner + " " + lt)]
            avg_conf = (sum(word_confs) / len(word_confs) / 100.0) if word_confs else None
            lines.append(HocrLineBox(text=text, bbox=bbox, wconf=avg_conf))
        pages[idx] = HocrPage(pdf_page_index=idx, width=max(1, width), height=max(1, height), lines=lines)

    return pages


def extract_anchor_text(chunk: str, max_words: int = 11) -> str:
    words = re.findall(r"\S+", chunk.strip())
    return " ".join(words[:max_words])


def match_hocr_bbox_norm(
    hocr_page: Optional[HocrPage],
    anchor_text: str,
    full_text: str,
    threshold: float = 80.0,
) -> Tuple[Optional[List[float]], Optional[float]]:
    """
    Matches anchor_text (8-12 words) against ocr_line/ocr_par nodes via
    partial_ratio >= 80, computes union [x0, y0, x1, y1], and normalizes to [0..1].
    """
    if hocr_page is None or not hocr_page.lines:
        return None, None

    matched_boxes: List[Tuple[int, int, int, int]] = []
    matched_confs: List[float] = []
    anchor = anchor_text.strip()
    snippet_tail = " ".join(re.findall(r"\S+", full_text)[:45])

    start_idx: Optional[int] = None
    best_score = 0.0
    for i, line in enumerate(hocr_page.lines):
        score = partial_match_score(anchor, line.text)
        if score >= threshold and score > best_score:
            best_score = score
            start_idx = i

    if start_idx is None:
        # Try combining adjacent lines in case anchor wraps across two lines
        for i in range(len(hocr_page.lines) - 1):
            pair = f"{hocr_page.lines[i].text} {hocr_page.lines[i + 1].text}"
            score = partial_match_score(anchor, pair)
            if score >= threshold and score > best_score:
                best_score = score
                start_idx = i

    if start_idx is None:
        return None, None

    # Gather contiguous matched lines belonging to this ruling on the page
    for j in range(start_idx, min(len(hocr_page.lines), start_idx + 12)):
        line = hocr_page.lines[j]
        if j == start_idx or partial_match_score(line.text, snippet_tail) >= threshold:
            matched_boxes.append(line.bbox)
            if line.wconf is not None:
                matched_confs.append(line.wconf)
        elif j > start_idx + 1:
            break

    if not matched_boxes:
        return None, None

    x0 = min(b[0] for b in matched_boxes)
    y0 = min(b[1] for b in matched_boxes)
    x1 = max(b[2] for b in matched_boxes)
    y1 = max(b[3] for b in matched_boxes)

    norm = [
        round(max(0.0, min(1.0, x0 / hocr_page.width)), 4),
        round(max(0.0, min(1.0, y0 / hocr_page.height)), 4),
        round(max(0.0, min(1.0, x1 / hocr_page.width)), 4),
        round(max(0.0, min(1.0, y1 / hocr_page.height)), 4),
    ]
    if norm[2] <= norm[0] or norm[3] <= norm[1]:
        return None, None

    avg_conf = round(sum(matched_confs) / len(matched_confs), 3) if matched_confs else None
    return norm, avg_conf


def split_continuous_pages_into_rulings(
    pages: Sequence[PageTextSpan],
    book_type: str,
) -> List[Dict[str, Any]]:
    """
    Concatenates page texts with exact character offset maps so multi-page rulings
    are NEVER truncated at a page break, returning exact start/end pdf & printed pages.
    """
    parts: List[str] = []
    spans: List[Tuple[int, int, PageTextSpan]] = []
    cursor = 0
    for p in pages:
        chunk = p.text.strip()
        if not chunk:
            continue
        start = cursor
        parts.append(chunk)
        cursor += len(chunk)
        spans.append((start, cursor, p))
        parts.append("\n\n")
        cursor += 2

    if not spans:
        return []

    full_text = "".join(parts)
    pattern = FATWA_QA_RE if book_type == "fatwa_qa" else ORDERED_FIQH_RE
    matches = list(pattern.finditer(full_text))

    def locate_page(offset: int) -> PageTextSpan:
        for s, e, p in spans:
            if s <= offset <= e + 2:
                return p
        return spans[-1][2]

    segments: List[Tuple[int, int]] = []
    if matches:
        for i, m in enumerate(matches):
            seg_start = m.start()
            seg_end = matches[i + 1].start() if i + 1 < len(matches) else len(full_text)
            segments.append((seg_start, seg_end))
    else:
        # Fallback: split on double-newline paragraphs >= 80 chars
        offset = 0
        for block in full_text.split("\n\n"):
            b = block.strip()
            if len(b) >= 80:
                segments.append((offset, offset + len(block)))
            offset += len(block) + 2

    rulings: List[Dict[str, Any]] = []
    for seg_start, seg_end in segments:
        verbatim = full_text[seg_start:seg_end].strip()
        if len(verbatim) < 35:
            continue
        start_page = locate_page(seg_start)
        end_page = locate_page(max(seg_start, seg_end - 1))

        # Slice continuation text on end_page for overflow bbox matching
        overflow_text = ""
        if end_page.pdf_page_index != start_page.pdf_page_index:
            for s, e, p in spans:
                if p.pdf_page_index == end_page.pdf_page_index:
                    ov_start = max(seg_start, s)
                    ov_end = min(seg_end, e)
                    overflow_text = full_text[ov_start:ov_end].strip()
                    break

        rulings.append(
            {
                "verbatim_text": verbatim,
                "start_pdf_page": start_page.pdf_page_index,
                "start_printed_page": start_page.printed_page,
                "end_pdf_page": end_page.pdf_page_index,
                "end_printed_page": end_page.printed_page,
                "overflow_text": overflow_text,
            }
        )

    return rulings


def score_urdu_ocr_quality(text: str, hocr_wconf: Optional[float]) -> Tuple[float, bool]:
    """
    Returns (confidence_0_to_1, passes_publish_gate).
    Noisy scanned Urdu pages with corruption or low x_wconf are held in 'draft'.
    """
    urdu_chars = len(URDU_CHAR_RE.findall(text))
    is_urdu = urdu_chars >= max(12, int(len(text) * 0.25))
    corrupt_hits = len(URDU_CORRUPT_RE.findall(text))

    if not is_urdu:
        conf = hocr_wconf if hocr_wconf is not None else 0.92
        return round(conf, 3), conf >= 0.70

    # Strict Urdu OCR quality gate
    corruption_ratio = corrupt_hits / max(1, len(text.split()))
    base_conf = hocr_wconf if hocr_wconf is not None else 0.85
    adjusted = max(0.0, min(1.0, base_conf - corruption_ratio * 0.6))
    passes = adjusted >= 0.78 and corrupt_hits <= 1
    return round(adjusted, 3), passes


def classify_taxonomy_two_stage(
    book_slug: str,
    volume: int,
    printed_page: int,
    verbatim_text: str,
    chapter_map: Dict[str, Any],
    parents: Dict[str, Dict[str, Any]],
    subs: Dict[str, Dict[str, Any]],
) -> Tuple[str, str, float, str]:
    """
    Two-stage 30x5 taxonomy mapper with strict FK guarantee:
      Stage 1 (Ordered Fiqh Books): deterministic page-range map from book_chapter_map.json.
      Stage 2 (Mixed Fatwa Q&A Volumes): constrained classifier strictly over the 150 seeded pairs.
    Returns (category_slug, subcategory_slug, confidence, stage_label).
    """
    book_cfg = chapter_map.get("books", {}).get(book_slug, {})
    for rng in book_cfg.get("ranges", []):
        if int(rng.get("volume", 1)) == int(volume) and int(rng["start_page"]) <= printed_page <= int(rng["end_page"]):
            cat = rng["category_slug"]
            sub = rng["subcategory_slug"]
            if cat in parents and sub in subs and subs[sub]["parent_slug"] == cat:
                return cat, sub, 0.98, "stage1_deterministic"

    # Stage 2: Constrained lexical + bilingual overlap classifier over the exact 150 valid pairs
    lower = verbatim_text.lower()
    tokens = set(re.findall(r"[a-z]{3,}|[\u0600-\u06FF]{2,}", lower))

    best_sub: Optional[str] = None
    best_cat: Optional[str] = None
    best_score = 0.0
    second_score = 0.0

    for sub_slug, sub_meta in subs.items():
        parent_slug = sub_meta["parent_slug"]
        parent_meta = parents[parent_slug]
        key_text = f"{sub_slug.replace('-', ' ')} {sub_meta['label_en']} {sub_meta['label_ur']} {parent_meta['label_en']} {parent_meta['label_ur']}".lower()
        key_tokens = set(re.findall(r"[a-z]{3,}|[\u0600-\u06FF]{2,}", key_text))
        if not key_tokens:
            continue
        overlap = len(tokens.intersection(key_tokens))
        if overlap == 0:
            continue
        # Bonus for direct sub-category slug stem hits
        sub_stems = set(sub_slug.split("-"))
        stem_hits = len(tokens.intersection(sub_stems))
        score = (overlap / max(2, len(key_tokens) * 0.55)) + (stem_hits * 0.25)
        if score > best_score:
            second_score = best_score
            best_score = score
            best_sub = sub_slug
            best_cat = parent_slug
        elif score > second_score:
            second_score = score

    if best_cat and best_sub:
        margin = max(0.0, best_score - second_score)
        confidence = min(0.95, round(0.45 + best_score * 0.35 + margin * 0.25, 3))
        return best_cat, best_sub, confidence, "stage2_constrained"

    # Safe fallback to valid FK pair held in draft (< 0.75 confidence)
    return "wudu-and-ablution", "wudu-faraid-and-sunan", 0.35, "stage2_fallback_draft"


def infer_ruling_tag(text: str) -> str:
    lower = text.lower()
    if any(k in lower for k in ["breaks wudu", "nullifies wudu", "وضو ٹوٹ"]):
        return "Nullifies Wudu"
    if any(k in lower for k in ["breaks the fast", "breaks fast", "روزہ ٹوٹ", "qada and kaffarah"]):
        return "Breaks Fast"
    if any(k in lower for k in ["breaks salah", "invalidates salah", "نماز فاسد", "نماز ٹوٹ"]):
        return "Breaks Salah"
    if any(k in lower for k in ["haram", "impermissible", "forbidden", "حرام", "ناجائز"]):
        return "Impermissible"
    if any(k in lower for k in ["makruh", "disliked", "مکروہ"]):
        return "Makruh"
    if any(k in lower for k in ["wajib", "obligatory", "fard", "واجب", "فرض"]):
        return "Wajib"
    if any(k in lower for k in ["sunnah", "recommended", "مستحب", "سنت"]):
        return "Sunnah"
    if any(k in lower for k in ["conditional", "provided that", "بشرطیکہ"]):
        return "Conditional"
    return "Permissible"


def extract_conditions(verbatim_text: str) -> List[str]:
    sentences = re.split(r"(?<=[.!?۔])\s+|\n+", verbatim_text)
    conditions: List[str] = []
    for s in sentences:
        clean = s.strip()
        if 15 <= len(clean) <= 220 and CONDITION_CUES_RE.search(clean):
            conditions.append(clean)
        if len(conditions) >= 4:
            break
    return conditions


def synthesize_grounded_summary_and_questions(
    verbatim_text: str,
    language: str,
    cat_meta: Dict[str, Any],
    sub_meta: Dict[str, Any],
) -> Tuple[str, Optional[str], str, Optional[str], str]:
    """
    Produces concise title, grounded short_answer (derived strictly from verbatim_text
    without mutating verbatim_text), and 3-5 conversational English + Urdu + Roman Urdu
    user_questions_text variants for high-recall FTS5 + BGE-M3 retrieval.
    """
    lines = [ln.strip() for ln in verbatim_text.splitlines() if ln.strip()]
    first_sentence = re.split(r"(?<=[.!?۔])\s+", verbatim_text.strip())[0].strip()

    # For Q&A fatwas, extract Jawab line for short answer
    jawab_match = JAWAB_RE.search(verbatim_text)
    answer_source = verbatim_text[jawab_match.end() :].strip() if jawab_match else verbatim_text.strip()
    answer_first = re.split(r"(?<=[.!?۔])\s+", answer_source)[0].strip()

    if language == "ur":
        title_ur = lines[0][:140] if lines else sub_meta["label_ur"]
        title_en = f"{sub_meta['label_en']} — {cat_meta['label_en']}"
        short_ur = answer_first[:260]
        short_en = f"Verified Hanafi ruling under {sub_meta['label_en']} (see Urdu verbatim book text)."
    else:
        title_en = re.sub(r"^(?:mas['’`]?a?la[h]?\s*(?:no\.?|#)?\s*\d+\s*[:.\-–)]\s*)", "", first_sentence, flags=re.I)[:140]
        if len(title_en) < 12:
            title_en = sub_meta["label_en"]
        title_ur = sub_meta["label_ur"]
        short_en = answer_first[:280]
        short_ur = None

    # Build 3-5 conversational multilingual query variants
    variants: List[str] = [
        f"Hanafi ruling on {sub_meta['label_en'].lower()}",
        f"{cat_meta['label_en']} {sub_meta['label_en']} masla",
        f"{sub_meta['label_ur']} {cat_meta['label_ur']}",
    ]
    lower = verbatim_text.lower()
    roman_hits: List[str] = []
    for eng, syns in ROMAN_URDU_SYNONYMS.items():
        if eng in lower:
            roman_hits.extend(syns)
    if roman_hits:
        variants.append(" ".join(dict.fromkeys(roman_hits[:6])) + " ka hukm")
    else:
        variants.append(f"{sub_meta['label_en'].lower()} sharai hukm")

    return title_en, title_ur, short_en, short_ur, " | ".join(variants[:5])


def build_r2_client() -> Any:
    if boto3 is None:
        raise RuntimeError("boto3 is required for R2 access (pip install -r scripts/masail_pipeline/requirements.txt)")
    endpoint = os.environ.get("R2_ENDPOINT") or (
        f"https://{os.environ['CF_ACCOUNT_ID']}.r2.cloudflarestorage.com"
        if os.environ.get("CF_ACCOUNT_ID")
        else None
    )
    if not endpoint:
        raise RuntimeError("Set R2_ENDPOINT or CF_ACCOUNT_ID in environment.")
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )


def cf_embed_bge_m3_batch(texts: List[str], account_id: str, api_token: str) -> List[List[float]]:
    if requests is None:
        raise RuntimeError("requests package is required for Cloudflare API calls.")
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{DEFAULT_BGE_MODEL}"
    resp = requests.post(
        url,
        headers={"Authorization": f"Bearer {api_token}", "Content-Type": "application/json"},
        json={"text": texts},
        timeout=60,
    )
    resp.raise_for_status()
    payload = resp.json()
    data = payload.get("result", {}).get("data", [])
    if len(data) != len(texts):
        raise RuntimeError(f"Workers AI returned {len(data)} embeddings for {len(texts)} inputs")
    return data


def cf_d1_execute(account_id: str, api_token: str, database_id: str, sql: str, params: Sequence[Any]) -> Dict[str, Any]:
    if requests is None:
        raise RuntimeError("requests package is required for Cloudflare D1 REST API.")
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/d1/database/{database_id}/query"
    resp = requests.post(
        url,
        headers={"Authorization": f"Bearer {api_token}", "Content-Type": "application/json"},
        json={"sql": sql, "params": list(params)},
        timeout=60,
    )
    resp.raise_for_status()
    data = resp.json()
    if not data.get("success", False):
        raise RuntimeError(f"D1 query error: {data.get('errors')}")
    return data


def cf_vectorize_upsert_ndjson(
    account_id: str,
    api_token: str,
    index_name: str,
    records: List[Dict[str, Any]],
) -> None:
    if requests is None:
        raise RuntimeError("requests package is required for Cloudflare Vectorize API.")
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/vectorize/v2/indexes/{index_name}/upsert"
    ndjson = "\n".join(json.dumps(r, ensure_ascii=False) for r in records) + "\n"
    resp = requests.post(
        url,
        headers={"Authorization": f"Bearer {api_token}", "Content-Type": "application/x-ndjson"},
        data=ndjson.encode("utf-8"),
        timeout=90,
    )
    resp.raise_for_status()
    data = resp.json()
    if not data.get("success", False):
        raise RuntimeError(f"Vectorize upsert error: {data.get('errors')}")


def trigger_corpus_bump(api_base_url: str, admin_token: str) -> Dict[str, Any]:
    if requests is None:
        raise RuntimeError("requests package is required.")
    url = f"{api_base_url.rstrip('/')}/api/tadabbur/admin/corpus-bump"
    resp = requests.post(
        url,
        headers={"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"},
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()


def parse_volume_entries(
    *,
    book_slug: str,
    book_meta: Dict[str, Any],
    volume_num: int,
    pdf_r2_key: str,
    page_numbers_json: Dict[str, Any],
    djvu_pages: Sequence[str],
    hocr_pages: Dict[int, HocrPage],
    chapter_map: Dict[str, Any],
    parents: Dict[str, Dict[str, Any]],
    subs: Dict[str, Dict[str, Any]],
) -> List[ParsedMasla]:
    """Pure, unit-testable volume parser producing canonical ParsedMasla entries."""
    _, pdf_to_printed = build_printed_to_pdf_page_map(page_numbers_json)
    language = str(book_meta.get("language") or ("ur" if book_slug.endswith("-ur") else "en"))
    book_cfg = chapter_map.get("books", {}).get(book_slug, {})
    book_type = str(book_cfg.get("book_type") or book_meta.get("book_type") or ("fatwa_qa" if "fatawa" in book_slug or "ahkam" in book_slug else "ordered_fiqh"))

    spans: List[PageTextSpan] = []
    for idx, page_text in enumerate(djvu_pages, start=1):
        printed = pdf_to_printed.get(idx, idx)
        spans.append(PageTextSpan(pdf_page_index=idx, printed_page=printed, text=page_text))

    raw_rulings = split_continuous_pages_into_rulings(spans, book_type=book_type)
    seq_per_page: Dict[int, int] = {}
    entries: List[ParsedMasla] = []

    for r in raw_rulings:
        verbatim = r["verbatim_text"]
        printed_page = int(r["start_printed_page"])
        pdf_page_index = int(r["start_pdf_page"])
        pdf_end_page_index = int(r["end_pdf_page"])
        seq = seq_per_page.get(printed_page, 0) + 1
        seq_per_page[printed_page] = seq

        canonical_id = f"{book_slug}-v{volume_num}-p{printed_page}-m{seq}"
        anchor = extract_anchor_text(verbatim, max_words=11)

        bbox_norm, hocr_wconf = match_hocr_bbox_norm(
            hocr_pages.get(pdf_page_index), anchor_text=anchor, full_text=verbatim
        )
        overflow_bbox_norm = None
        if pdf_end_page_index != pdf_page_index and r["overflow_text"]:
            overflow_anchor = extract_anchor_text(r["overflow_text"], max_words=10)
            overflow_bbox_norm, _ = match_hocr_bbox_norm(
                hocr_pages.get(pdf_end_page_index),
                anchor_text=overflow_anchor,
                full_text=r["overflow_text"],
            )

        cat_slug, sub_slug, tax_conf, tax_stage = classify_taxonomy_two_stage(
            book_slug=book_slug,
            volume=volume_num,
            printed_page=printed_page,
            verbatim_text=verbatim,
            chapter_map=chapter_map,
            parents=parents,
            subs=subs,
        )

        ocr_conf, urdu_ok = score_urdu_ocr_quality(verbatim, hocr_wconf)
        # Strict quality gate: low taxonomy confidence (< 0.75) OR noisy Urdu OCR -> held in 'draft'
        verification_status = "published" if (tax_conf >= 0.75 and urdu_ok) else "draft"

        cat_meta = parents[cat_slug]
        sub_meta = subs[sub_slug]
        title_en, title_ur, short_en, short_ur, user_questions = synthesize_grounded_summary_and_questions(
            verbatim_text=verbatim,
            language=language,
            cat_meta=cat_meta,
            sub_meta=sub_meta,
        )
        ruling_tag = infer_ruling_tag(verbatim)
        conditions = extract_conditions(verbatim)
        is_essential = 1 if int(cat_meta.get("is_essential_topic", 0)) == 1 else 0

        pdf_ref: Dict[str, Any] = {
            "pdf_id": f"{book_slug}-v{volume_num}",
            "r2_key": pdf_r2_key,
            "volume": volume_num,
            "printed_page": printed_page,
            "pdf_page_index": pdf_page_index,
            "highlight_bbox_norm": bbox_norm,
            "taxonomy_stage": tax_stage,
            "taxonomy_confidence": tax_conf,
        }
        if pdf_end_page_index != pdf_page_index:
            pdf_ref["pdf_end_page_index"] = pdf_end_page_index
            pdf_ref["overflow_bbox_norm"] = overflow_bbox_norm

        sha = hashlib.sha256(verbatim.encode("utf-8")).hexdigest()

        entries.append(
            ParsedMasla(
                id=canonical_id,
                book_slug=book_slug,
                language=language,
                category_slug=cat_slug,
                subcategory_slug=sub_slug,
                title_en=title_en,
                title_ur=title_ur,
                ruling_tag=ruling_tag,
                short_answer_en=short_en,
                short_answer_ur=short_ur,
                verbatim_text=verbatim,
                conditions_json=json.dumps(conditions, ensure_ascii=False),
                user_questions_text=user_questions,
                is_essential=is_essential,
                pdf_ref_json=json.dumps(pdf_ref, ensure_ascii=False),
                ocr_confidence=ocr_conf,
                verification_status=verification_status,
                content_sha256=sha,
            )
        )

    return entries


def upsert_entries_to_d1(
    account_id: str,
    api_token: str,
    database_id: str,
    book_row: Dict[str, Any],
    entries: Sequence[ParsedMasla],
) -> None:
    """Upserts masail_books and masail_entries in batches of 100 using parameterized D1 REST calls."""
    cf_d1_execute(
        account_id,
        api_token,
        database_id,
        """
        INSERT INTO masail_books (
          slug, title_en, title_ur, author_en, author_ur, language, madhab,
          book_priority, archive_identifier, total_volumes, volumes_manifest_json, is_verified
        ) VALUES (?, ?, ?, ?, ?, ?, 'hanafi', ?, ?, ?, ?, 1)
        ON CONFLICT(slug) DO UPDATE SET
          title_en = excluded.title_en,
          title_ur = excluded.title_ur,
          author_en = excluded.author_en,
          author_ur = excluded.author_ur,
          book_priority = excluded.book_priority,
          archive_identifier = excluded.archive_identifier,
          total_volumes = excluded.total_volumes,
          volumes_manifest_json = excluded.volumes_manifest_json,
          is_verified = 1
        """,
        [
            book_row["slug"],
            book_row["title_en"],
            book_row.get("title_ur"),
            book_row.get("author_en"),
            book_row.get("author_ur"),
            book_row["language"],
            int(book_row.get("book_priority", 10)),
            book_row.get("archive_identifier"),
            int(book_row.get("total_volumes", 1)),
            json.dumps(book_row.get("volumes_manifest", []), ensure_ascii=False),
        ],
    )

    # Batch upserts in groups of 100 entries (executed per parameterized row inside chunks)
    batch_size = 100
    upsert_sql = """
        INSERT INTO masail_entries (
          id, book_slug, language, category_slug, subcategory_slug,
          title_en, title_ur, ruling_tag, short_answer_en, short_answer_ur,
          verbatim_text, conditions_json, user_questions_text, is_essential,
          pdf_ref_json, ocr_confidence, verification_status, content_sha256, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
        ON CONFLICT(id) DO UPDATE SET
          category_slug = excluded.category_slug,
          subcategory_slug = excluded.subcategory_slug,
          title_en = excluded.title_en,
          title_ur = excluded.title_ur,
          ruling_tag = excluded.ruling_tag,
          short_answer_en = excluded.short_answer_en,
          short_answer_ur = excluded.short_answer_ur,
          verbatim_text = excluded.verbatim_text,
          conditions_json = excluded.conditions_json,
          user_questions_text = excluded.user_questions_text,
          is_essential = excluded.is_essential,
          pdf_ref_json = excluded.pdf_ref_json,
          ocr_confidence = excluded.ocr_confidence,
          verification_status = excluded.verification_status,
          content_sha256 = excluded.content_sha256,
          updated_at = unixepoch()
    """
    for start in range(0, len(entries), batch_size):
        chunk = entries[start : start + batch_size]
        for entry in chunk:
            cf_d1_execute(
                account_id,
                api_token,
                database_id,
                upsert_sql,
                [
                    entry.id,
                    entry.book_slug,
                    entry.language,
                    entry.category_slug,
                    entry.subcategory_slug,
                    entry.title_en,
                    entry.title_ur,
                    entry.ruling_tag,
                    entry.short_answer_en,
                    entry.short_answer_ur,
                    entry.verbatim_text,
                    entry.conditions_json,
                    entry.user_questions_text,
                    entry.is_essential,
                    entry.pdf_ref_json,
                    entry.ocr_confidence,
                    entry.verification_status,
                    entry.content_sha256,
                ],
            )
        print(f"  [D1] Upserted {min(start + batch_size, len(entries))}/{len(entries)} Masail rows")


def embed_and_upsert_vectorize(
    account_id: str,
    api_token: str,
    entries: Sequence[ParsedMasla],
    index_name: str = DEFAULT_VECTORIZE_INDEX,
) -> None:
    """Embeds in batches of 50 (@cf/baai/bge-m3) and upserts Vectorize NDJSON in batches of 500."""
    published = [e for e in entries if e.verification_status == "published"]
    if not published:
        print("  [Vectorize] No published entries to embed.")
        return

    vectors_buffer: List[Dict[str, Any]] = []
    for i in range(0, len(published), 50):
        batch = published[i : i + 50]
        inputs = [
            f"{e.title_en}\n{e.short_answer_en}\n{e.user_questions_text}"[:1500]
            for e in batch
        ]
        embeddings = cf_embed_bge_m3_batch(inputs, account_id=account_id, api_token=api_token)
        for entry, vec in zip(batch, embeddings):
            vectors_buffer.append(
                {
                    "id": entry.id,
                    "values": vec,
                    "metadata": {
                        "category_slug": entry.category_slug,
                        "subcategory_slug": entry.subcategory_slug,
                    },
                }
            )
        if len(vectors_buffer) >= 500:
            cf_vectorize_upsert_ndjson(account_id, api_token, index_name, vectors_buffer[:500])
            print(f"  [Vectorize] Upserted 500 vectors (progress {min(i + 50, len(published))}/{len(published)})")
            vectors_buffer = vectors_buffer[500:]

    if vectors_buffer:
        cf_vectorize_upsert_ndjson(account_id, api_token, index_name, vectors_buffer)
        print(f"  [Vectorize] Upserted final {len(vectors_buffer)} vectors.")


def run_pipeline(args: argparse.Namespace) -> int:
    work_dir = Path(args.work_dir).resolve()
    work_dir.mkdir(parents=True, exist_ok=True)
    parents, subs = load_seeded_taxonomy()
    chapter_map = json.loads(CHAPTER_MAP_PATH.read_text(encoding="utf-8"))

    r2 = None
    if args.manifest_file:
        manifest = json.loads(Path(args.manifest_file).read_text(encoding="utf-8"))
    else:
        r2 = build_r2_client()
        obj = r2.get_object(Bucket=args.r2_bucket, Key=DEFAULT_MANIFEST_KEY)
        manifest = json.loads(obj["Body"].read().decode("utf-8"))

    books_list = manifest.get("books", [])
    selected_books = (
        books_list
        if args.book == "all"
        else [b for b in books_list if b.get("slug") == args.book or b.get("book_slug") == args.book]
    )
    if not selected_books:
        print(f"No matching books found in R2 manifest for --book={args.book}", file=sys.stderr)
        return 1

    any_ingested = False

    for book in selected_books:
        book_slug = str(book.get("slug") or book.get("book_slug"))
        print(f"\n=== Processing Masail Book: {book_slug} ===")
        book_dir = safe_resolve_under(work_dir, book_slug)
        book_dir.mkdir(parents=True, exist_ok=True)

        volumes = book.get("volumes", [])
        all_book_entries: List[ParsedMasla] = []
        volumes_manifest: List[Dict[str, Any]] = []

        for vol in volumes:
            vol_num = int(vol.get("volume", 1))
            checkpoint_path = safe_resolve_under(book_dir, f"checkpoint_v{vol_num}.json")
            pdf_r2_key = str(vol.get("pdf_key") or vol.get("r2_key") or "")
            volumes_manifest.append(
                {
                    "volume": vol_num,
                    "pdf_id": f"{book_slug}-v{vol_num}",
                    "r2_key": pdf_r2_key,
                    "total_pages": vol.get("total_pages"),
                }
            )

            if checkpoint_path.exists() and not args.force_reparse:
                cached_rows = json.loads(checkpoint_path.read_text(encoding="utf-8"))
                parsed = [ParsedMasla(**row) for row in cached_rows]
                print(f"  [Checkpoint] Loaded {len(parsed)} Masail for v{vol_num} from {checkpoint_path}")
                all_book_entries.extend(parsed)
                continue

            meta_keys = vol.get("meta_keys", {})
            page_numbers_json: Dict[str, Any] = {}
            djvu_pages: List[str] = []
            hocr_pages: Dict[int, HocrPage] = {}

            def fetch_key_bytes(key: Optional[str]) -> Optional[bytes]:
                if not key:
                    return None
                local_path = safe_resolve_under(book_dir, Path(key).name)
                if local_path.exists():
                    return local_path.read_bytes()
                if r2 is None:
                    alt = Path(key)
                    return alt.read_bytes() if alt.exists() else None
                data = r2.get_object(Bucket=args.r2_bucket, Key=key)["Body"].read()
                local_path.write_bytes(data)
                return data

            pn_bytes = fetch_key_bytes(meta_keys.get("page_numbers"))
            if pn_bytes:
                page_numbers_json = json.loads(pn_bytes.decode("utf-8", errors="replace"))

            djvu_bytes = fetch_key_bytes(meta_keys.get("djvu_txt"))
            if djvu_bytes:
                djvu_text = djvu_bytes.decode("utf-8", errors="replace")
                djvu_pages = djvu_text.split("\f") if "\f" in djvu_text else [djvu_text]

            hocr_key = meta_keys.get("hocr_html_gz") or meta_keys.get("hocr_html.gz") or meta_keys.get("chocr_gz")
            hocr_bytes = fetch_key_bytes(hocr_key)
            if hocr_bytes:
                is_gz = str(hocr_key or "").endswith(".gz") or hocr_bytes[:2] == b"\x1f\x8b"
                hocr_pages = parse_hocr_bytes(hocr_bytes, is_gzipped=is_gz)
                if not djvu_pages and hocr_pages:
                    djvu_pages = [
                        "\n".join(line.text for line in hocr_pages[p].lines)
                        for p in sorted(hocr_pages.keys())
                    ]

            parsed = parse_volume_entries(
                book_slug=book_slug,
                book_meta=book,
                volume_num=vol_num,
                pdf_r2_key=pdf_r2_key,
                page_numbers_json=page_numbers_json,
                djvu_pages=djvu_pages,
                hocr_pages=hocr_pages,
                chapter_map=chapter_map,
                parents=parents,
                subs=subs,
            )
            checkpoint_path.write_text(
                json.dumps([asdict(p) for p in parsed], ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            pub_count = sum(1 for p in parsed if p.verification_status == "published")
            draft_count = len(parsed) - pub_count
            print(f"  [Parsed] v{vol_num}: {len(parsed)} rulings ({pub_count} published, {draft_count} draft)")
            all_book_entries.extend(parsed)

        parsed_out = safe_resolve_under(book_dir, "parsed_masail.json")
        parsed_out.write_text(
            json.dumps([asdict(p) for p in all_book_entries], ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(f"  [Artifact] Wrote {len(all_book_entries)} canonical entries to {parsed_out}")

        if args.dry_run:
            print("  [Dry-Run] Skipping D1, Vectorize, and corpus-bump writes.")
            continue

        account_id = os.environ["CF_ACCOUNT_ID"]
        api_token = os.environ["CF_API_TOKEN"]
        database_id = os.environ.get("D1_DATABASE_ID", "b52360a4-69c0-46ec-9d91-483a31d3f7d6")

        cfg_meta = chapter_map.get("books", {}).get(book_slug, {})
        book_row = {
            "slug": book_slug,
            "title_en": book.get("title_en") or cfg_meta.get("title_en") or book_slug,
            "title_ur": book.get("title_ur") or cfg_meta.get("title_ur"),
            "author_en": book.get("author_en") or cfg_meta.get("author_en"),
            "author_ur": book.get("author_ur") or cfg_meta.get("author_ur"),
            "language": book.get("language") or cfg_meta.get("language") or "en",
            "book_priority": book.get("book_priority") or cfg_meta.get("book_priority") or 10,
            "archive_identifier": book.get("archive_identifier"),
            "total_volumes": max(1, len(volumes)),
            "volumes_manifest": volumes_manifest,
        }

        upsert_entries_to_d1(account_id, api_token, database_id, book_row, all_book_entries)
        if not args.skip_embed:
            embed_and_upsert_vectorize(account_id, api_token, all_book_entries)
        any_ingested = True

    if any_ingested and not args.dry_run:
        admin_token = os.environ.get("TADABBUR_ADMIN_TOKEN", "").strip()
        api_base = os.environ.get("TADABBUR_API_BASE_URL", "https://lawaih.zainaxes.com").strip()
        if admin_token:
            bump = trigger_corpus_bump(api_base, admin_token)
            print(f"\n[Cache] Corpus version bumped cleanly: {bump}")
        else:
            print("\n[Cache] TADABBUR_ADMIN_TOKEN not set; skipping automatic /api/tadabbur/admin/corpus-bump.")

    return 0


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Lawaih Tadabbur Phase 4 R2-to-D1/Vectorize Masail Ingestion Pipeline")
    p.add_argument("--book", required=True, help="Target book slug from r2_books_manifest.json or 'all'")
    p.add_argument("--dry-run", action="store_true", help="Parse and checkpoint locally without writing to D1/Vectorize")
    p.add_argument("--skip-embed", action="store_true", help="Upsert D1 rows without calling Workers AI / Vectorize")
    p.add_argument("--force-reparse", action="store_true", help="Ignore existing per-volume checkpoints")
    p.add_argument("--r2-bucket", default=DEFAULT_R2_BUCKET, help="Cloudflare R2 bucket name (default: ltadabbur-storage)")
    p.add_argument("--work-dir", default=str(DEFAULT_WORK_DIR), help="Local temp directory for checkpoints & metadata")
    p.add_argument("--manifest-file", default=None, help="Optional local r2_books_manifest.json for offline dry-runs")
    return p


if __name__ == "__main__":
    sys.exit(run_pipeline(build_arg_parser().parse_args()))
