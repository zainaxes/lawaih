#!/usr/bin/env python3
"""
Lawaih — Step 3: Word-by-Word Forced Alignment Engine (NON-QURAN ONLY)

Aligns an audio track strictly against HUMAN-PROVIDED verified lyrics text using
WhisperX wav2vec2 forced alignment (or deterministic line-level fallback when
audio alignment dependencies are unavailable), generating `lines_json`:

  [
    {
      "start_ms": 12450,
      "end_ms": 16800,
      "text": "مصطفیٰ جانِ رحمت پہ لاکھوں سلام",
      "translations": { "en": "...", "ar": "...", "hi": "..." },
      "words": [
        { "w": "مصطفیٰ", "s": 12450, "e": 13100 },
        ...
      ]
    }
  ]

HARD SAFETY GUARDRAILS:
  1. ZERO AI FOR QURAN: Checks Supabase `tracks.category_slug` & `tracks.surah_number`
     before processing. Immediately aborts with exit code 2 if `category_slug == 'quran'`
     or `surah_number is not None`.
  2. HUMAN APPROVAL GATE: Always writes `is_verified = False` so newly aligned lyrics
     stay hidden from public listeners until an Admin reviews and approves them inside
     Lawaih for Creators Admin Panel (`CreatorAdminScreen`).

Usage:
  SUPABASE_SERVICE_ROLE_KEY=... python3 scripts/align_lyrics.py \\
    --track-id <UUID> \\
    --lyrics-file kalam.txt \\
    --lang ur \\
    --poet "Imam Ahmad Raza Khan" \\
    [--translations-json translations.json] \\
    [--push]
"""

import argparse
import json
import os
import sys
import tempfile
import urllib.request
from pathlib import Path

SUPABASE_URL = os.environ.get(
    "SUPABASE_URL",
    os.environ.get("EXPO_PUBLIC_SUPABASE_URL", "https://nnfziizfwyicqfddckyk.supabase.co"),
)
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")


def supabase_request(method: str, path_and_query: str, payload=None, extra_headers=None):
    if not SERVICE_KEY:
        raise RuntimeError("SUPABASE_SERVICE_ROLE_KEY environment variable is required.")
    url = f"{SUPABASE_URL}/rest/v1/{path_and_query}"
    headers = {
        "apikey": SERVICE_KEY,
        "Authorization": f"Bearer {SERVICE_KEY}",
        "Content-Type": "application/json",
    }
    if extra_headers:
        headers.update(extra_headers)
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else None


def verify_non_quran_track(track_id: str) -> dict:
    rows = supabase_request(
        "GET",
        f"tracks?id=eq.{track_id}&select=id,title,category_slug,surah_number,audio_320k_url,audio_64k_url,duration_sec",
    )
    if not rows:
        raise RuntimeError(f"Track {track_id} not found in Supabase.")
    track = rows[0]
    cat_slug = (track.get("category_slug") or "").strip().lower()
    if cat_slug == "quran" or track.get("surah_number") is not None:
        print(
            f"[ZERO_AI_QURAN_POLICY] REFUSED: Track {track_id} is a Quran track "
            f"(category_slug={cat_slug}, surah_number={track.get('surah_number')}). "
            "AI alignment/transcription is strictly forbidden for the Holy Quran.",
            file=sys.stderr,
        )
        sys.exit(2)
    return track


def align_with_whisperx(audio_path: str, text_lines: list[str], lang: str, duration_sec: int) -> tuple[str, list[dict]]:
    """
    Runs WhisperX forced alignment strictly against the provided human lyrics text
    (never free-form transcription hallucination). Falls back cleanly if WhisperX
    is not installed in the current environment.
    """
    try:
        import whisperx  # type: ignore

        device = "cuda" if os.environ.get("USE_CUDA") == "1" else "cpu"
        audio = whisperx.load_audio(audio_path)
        total_sec = float(len(audio)) / 16000.0 if len(audio) > 0 else float(max(duration_sec, 60))

        # Build coarse seed segments from the verified human text lines
        total_chars = max(1, sum(len(l) for l in text_lines))
        cursor = 0.0
        seed_segments = []
        for line in text_lines:
            span = max(1.2, total_sec * (len(line) / total_chars))
            seed_segments.append({"text": line, "start": cursor, "end": min(total_sec, cursor + span)})
            cursor += span

        model_a, metadata = whisperx.load_align_model(language_code=lang, device=device)
        aligned = whisperx.align(seed_segments, model_a, metadata, audio, device, return_char_alignments=False)

        output = []
        for idx, seg in enumerate(aligned.get("segments", [])):
            line_text = text_lines[idx] if idx < len(text_lines) else seg.get("text", "").strip()
            start_ms = max(0, int(round(float(seg.get("start", 0)) * 1000)))
            end_ms = max(start_ms + 250, int(round(float(seg.get("end", 0)) * 1000)))
            words = []
            for w in seg.get("words", []):
                w_text = str(w.get("word", "")).strip()
                if not w_text:
                    continue
                ws = int(round(float(w.get("start", start_ms / 1000.0)) * 1000))
                we = max(ws + 50, int(round(float(w.get("end", (ws + 200) / 1000.0)) * 1000)))
                words.append({"w": w_text, "s": ws, "e": we})
            output.append(
                {
                    "start_ms": start_ms,
                    "end_ms": end_ms,
                    "text": line_text,
                    "translations": {},
                    "words": words,
                }
            )
        return "word", output
    except ImportError:
        print(
            "[align_lyrics] WhisperX not installed — generating static draft JSON "
            "(install `pip install whisperx` for millisecond forced word alignment).",
            file=sys.stderr,
        )
        total_ms = max(30000, int(duration_sec or 180) * 1000)
        total_chars = max(1, sum(len(l) for l in text_lines))
        cursor_ms = 0
        output = []
        for line in text_lines:
            span_ms = max(1500, int(round(total_ms * (len(line) / total_chars))))
            output.append(
                {
                    "start_ms": cursor_ms,
                    "end_ms": cursor_ms + span_ms,
                    "text": line,
                    "translations": {},
                    "words": [],
                }
            )
            cursor_ms += span_ms
        return "static", output


def main():
    parser = argparse.ArgumentParser(description="Lawaih Non-Quran Forced Lyrics Alignment")
    parser.add_argument("--track-id", required=True, help="Supabase tracks.id UUID (non-Quran only)")
    parser.add_argument("--lyrics-file", required=True, help="Path to UTF-8 human-verified lyrics file (one line per couplet)")
    parser.add_argument("--lang", default="ur", choices=["ur", "ar", "en", "hi", "fa"])
    parser.add_argument("--poet", default=None, help="Optional poet name (e.g., Imam Ahmad Raza Khan)")
    parser.add_argument("--translations-json", default=None, help="Optional JSON array matching lines with {en, ar, hi}")
    parser.add_argument("--out", default=None, help="Optional output JSON file path")
    parser.add_argument("--push", action="store_true", help="Upsert draft to Supabase track_lyrics with is_verified=false")
    args = parser.parse_args()

    text_lines = [
        l.strip()
        for l in Path(args.lyrics_file).read_text(encoding="utf-8").splitlines()
        if l.strip()
    ]
    if not text_lines:
        raise RuntimeError("Lyrics file is empty.")

    translations_list = []
    if args.translations_json:
        translations_list = json.loads(Path(args.translations_json).read_text(encoding="utf-8"))

    track = verify_non_quran_track(args.track_id)
    audio_url = track.get("audio_320k_url") or track.get("audio_64k_url")
    if not audio_url:
        raise RuntimeError(f"Track {args.track_id} has no audio URL.")

    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=True) as tmp:
        print(f"[align_lyrics] Downloading audio for '{track.get('title')}'...")
        urllib.request.urlretrieve(audio_url, tmp.name)
        sync_type, lines_json = align_with_whisperx(
            tmp.name, text_lines, args.lang, int(track.get("duration_sec") or 0)
        )

    for idx, row in enumerate(lines_json):
        if idx < len(translations_list) and isinstance(translations_list[idx], dict):
            row["translations"] = {
                k: str(v).strip()
                for k, v in translations_list[idx].items()
                if k in ("en", "ar", "hi", "ur") and str(v).strip()
            }

    payload = {
        "track_id": args.track_id,
        "poet_name": args.poet,
        "language": args.lang,
        "primary_lang": args.lang,
        "is_rtl": args.lang in ("ur", "ar", "fa"),
        "is_verified": False,  # ALWAYS False until human Admin approves!
        "sync_type": sync_type,
        "plain_text": "\n".join(text_lines),
        "lines_json": lines_json,
    }

    if args.out:
        Path(args.out).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"[align_lyrics] Wrote draft JSON to {args.out}")

    if args.push:
        supabase_request(
            "POST",
            "track_lyrics?on_conflict=track_id",
            payload,
            extra_headers={"Prefer": "resolution=merge-duplicates,return=representation"},
        )
        print(
            f"[align_lyrics] ✅ Saved draft lyrics for track {args.track_id} "
            f"(sync_type={sync_type}, is_verified=False — awaiting Admin approval)."
        )
    else:
        print(json.dumps(payload, ensure_ascii=False, indent=2)[:1200])


if __name__ == "__main__":
    main()
