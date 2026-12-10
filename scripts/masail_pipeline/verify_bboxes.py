#!/usr/bin/env python3
"""
Lawaih Tadabbur Phase 4 — Visual BBox Verification Script.

Renders up to 10 random parsed Masail per book onto their actual R2 PDF pages
using `pypdfium2` + `Pillow` with a crisp red rectangle at `highlight_bbox_norm`
(and continuation `overflow_bbox_norm` when present) so you can verify exact page
and bounding-box alignment before publishing.

Usage:
  python3 scripts/masail_pipeline/verify_bboxes.py --book bahar-e-shariat-en [--samples 10]
"""

from __future__ import annotations

import argparse
import json
import os
import random
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

try:
    import boto3  # type: ignore
except ImportError:
    boto3 = None

try:
    import pypdfium2 as pdfium  # type: ignore
    from PIL import ImageDraw  # type: ignore
except ImportError:
    pdfium = None
    ImageDraw = None

DEFAULT_WORK_DIR = Path("/tmp/masail_parse")
DEFAULT_OUT_DIR = Path("/tmp/masail_verify")
DEFAULT_R2_BUCKET = os.environ.get("R2_BUCKET", "ltadabbur-storage")


def draw_normalized_bbox(pil_img: Any, bbox_norm: List[float], color: str = "#EF4444", width: int = 4) -> None:
    if ImageDraw is None or len(bbox_norm) != 4:
        return
    w, h = pil_img.size
    x0 = max(0, min(w - 1, int(bbox_norm[0] * w)))
    y0 = max(0, min(h - 1, int(bbox_norm[1] * h)))
    x1 = max(x0 + 2, min(w - 1, int(bbox_norm[2] * w)))
    y1 = max(y0 + 2, min(h - 1, int(bbox_norm[3] * h)))
    draw = ImageDraw.Draw(pil_img)
    draw.rectangle([x0, y0, x1, y1], outline=color, width=width)


def ensure_local_pdf(r2_key: str, cache_dir: Path, bucket: str) -> Path:
    cache_dir.mkdir(parents=True, exist_ok=True)
    safe_name = Path(r2_key).name
    local_pdf = (cache_dir / safe_name).resolve()
    if cache_dir.resolve() not in local_pdf.parents:
        raise ValueError(f"Unsafe PDF cache path: {local_pdf}")
    if local_pdf.exists():
        return local_pdf

    if boto3 is None:
        raise RuntimeError("boto3 is required to download R2 PDFs for visual verification.")
    endpoint = os.environ.get("R2_ENDPOINT") or f"https://{os.environ['CF_ACCOUNT_ID']}.r2.cloudflarestorage.com"
    r2 = boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )
    print(f"  [R2] Downloading {r2_key} -> {local_pdf}")
    r2.download_file(bucket, r2_key, str(local_pdf))
    return local_pdf


def verify_book_bboxes(
    book_slug: str,
    work_dir: Path,
    out_dir: Path,
    samples: int = 10,
    seed: int = 42,
    bucket: str = DEFAULT_R2_BUCKET,
) -> List[Path]:
    if pdfium is None or ImageDraw is None:
        raise RuntimeError("Install pypdfium2 and Pillow: pip install -r scripts/masail_pipeline/requirements.txt")

    parsed_path = (work_dir / book_slug / "parsed_masail.json").resolve()
    if not parsed_path.exists():
        raise FileNotFoundError(f"Parsed artifact not found: {parsed_path}. Run run_masail_ingest.py first.")

    entries: List[Dict[str, Any]] = json.loads(parsed_path.read_text(encoding="utf-8"))
    with_bbox = []
    for e in entries:
        pdf_ref = json.loads(e.get("pdf_ref_json") or "{}")
        if pdf_ref.get("highlight_bbox_norm") and pdf_ref.get("r2_key"):
            with_bbox.append((e, pdf_ref))

    if not with_bbox:
        print(f"No parsed entries with highlight_bbox_norm found for {book_slug}.")
        return []

    rng = random.Random(seed)
    chosen = rng.sample(with_bbox, k=min(samples, len(with_bbox)))
    book_out_dir = out_dir / book_slug
    book_out_dir.mkdir(parents=True, exist_ok=True)
    pdf_cache_dir = work_dir / "_pdf_cache"

    rendered: List[Path] = []
    opened_docs: Dict[str, Any] = {}

    try:
        for idx, (entry, pdf_ref) in enumerate(chosen, start=1):
            r2_key = str(pdf_ref["r2_key"])
            if r2_key not in opened_docs:
                local_pdf = ensure_local_pdf(r2_key, pdf_cache_dir, bucket)
                opened_docs[r2_key] = pdfium.PdfDocument(str(local_pdf))
            doc = opened_docs[r2_key]

            page_zero_idx = max(0, int(pdf_ref["pdf_page_index"]) - 1)
            if page_zero_idx >= len(doc):
                print(f"  [WARN] {entry['id']} pdf_page_index={page_zero_idx + 1} exceeds {len(doc)} pages")
                continue

            page = doc[page_zero_idx]
            bitmap = page.render(scale=2.0)
            pil_img = bitmap.to_pil()
            draw_normalized_bbox(pil_img, pdf_ref["highlight_bbox_norm"], color="#EF4444", width=5)

            out_file = book_out_dir / f"{idx:02d}_{entry['id']}_p{page_zero_idx + 1}.png"
            pil_img.save(out_file)
            rendered.append(out_file)
            print(f"  [OK] {entry['id']} -> {out_file} (printed p.{pdf_ref.get('printed_page')}, pdf p.{page_zero_idx + 1})")

            # Also render overflow continuation page if multi-page ruling
            if pdf_ref.get("pdf_end_page_index") and pdf_ref.get("overflow_bbox_norm"):
                end_zero = max(0, int(pdf_ref["pdf_end_page_index"]) - 1)
                if end_zero < len(doc):
                    ov_img = doc[end_zero].render(scale=2.0).to_pil()
                    draw_normalized_bbox(ov_img, pdf_ref["overflow_bbox_norm"], color="#F59E0B", width=5)
                    ov_file = book_out_dir / f"{idx:02d}_{entry['id']}_overflow_p{end_zero + 1}.png"
                    ov_img.save(ov_file)
                    rendered.append(ov_file)
    finally:
        for doc in opened_docs.values():
            try:
                doc.close()
            except Exception:
                pass

    return rendered


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify Masail HOCR highlight_bbox_norm alignment on actual R2 PDF pages")
    parser.add_argument("--book", required=True, help="Book slug (e.g. bahar-e-shariat-en)")
    parser.add_argument("--samples", type=int, default=10, help="Number of random Masail to render (default: 10)")
    parser.add_argument("--seed", type=int, default=42, help="Random seed for reproducible sampling")
    parser.add_argument("--work-dir", default=str(DEFAULT_WORK_DIR))
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR))
    parser.add_argument("--r2-bucket", default=DEFAULT_R2_BUCKET)
    args = parser.parse_args()

    files = verify_book_bboxes(
        book_slug=args.book,
        work_dir=Path(args.work_dir),
        out_dir=Path(args.out_dir),
        samples=args.samples,
        seed=args.seed,
        bucket=args.r2_bucket,
    )
    print(f"\nRendered {len(files)} visual BBox verification PNGs in {Path(args.out_dir) / args.book}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
