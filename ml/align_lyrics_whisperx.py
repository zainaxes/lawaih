#!/usr/bin/env python3
"""Taffarus Offline Phoneme-Level Forced Alignment Pipeline (WhisperX).

Aligns long-form Naats, Bayans, Lectures, or creator-submitted Urdu/Arabic/English text
at millisecond phoneme precision, normalizes into Taffarus Lyrics Schema v2, and optionally
uploads to Cloudflare R2 (`lyrics/<trackId>/original.json`) and commits status to Supabase.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional
import urllib.error
import urllib.parse
import urllib.request

URDU_SPECIFIC_RE = re.compile(r"[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]")
PERSO_ARABIC_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]")
DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
BENGALI_RE = re.compile(r"[\u0980-\u09FF]")
PUNCT_END_RE = re.compile(r"[.!?؟۔،\u06D4]$")


def load_env_files() -> None:
    """Populate environment variables from .env.local or .env if unset."""
    for fname in (".env.local", ".env"):
        p = Path(fname)
        if not p.exists():
            continue
        for raw in p.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


def detect_script_and_lang(sample_text: str, explicit_lang: Optional[str] = None) -> Dict[str, Any]:
    lang = (explicit_lang or "").strip().lower()
    if URDU_SPECIFIC_RE.search(sample_text) or (PERSO_ARABIC_RE.search(sample_text) and lang == "ur"):
        return {"language": "ur", "script": "urdu_nastaliq", "is_rtl": True}
    if PERSO_ARABIC_RE.search(sample_text):
        if lang == "fa":
            return {"language": "fa", "script": "persian_nastaliq", "is_rtl": True}
        if lang in ("ps", "sd", "ku"):
            return {"language": lang, "script": "arabic_naskh", "is_rtl": True}
        return {"language": "ar", "script": "arabic_naskh", "is_rtl": True}
    if DEVANAGARI_RE.search(sample_text):
        return {"language": lang or "hi", "script": "devanagari", "is_rtl": False}
    if BENGALI_RE.search(sample_text):
        return {"language": lang or "bn", "script": "bengali", "is_rtl": False}
    return {"language": lang or "en", "script": "latin", "is_rtl": False}


def supabase_request(
    method: str,
    path: str,
    body: Optional[Any] = None,
) -> Any:
    sb_url = (os.environ.get("SUPABASE_URL") or os.environ.get("EXPO_PUBLIC_SUPABASE_URL") or "").rstrip("/")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not sb_url or not service_key:
        raise RuntimeError("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY")

    data_bytes = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        f"{sb_url}/rest/v1/{path}",
        data=data_bytes,
        method=method,
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else None


def fetch_track_audio_and_submission(
    track_id: str,
    audio_url: Optional[str],
    use_creator_submission: bool,
) -> Dict[str, Any]:
    rows = supabase_request(
        "GET",
        f"tracks?id=eq.{urllib.parse.quote(track_id)}&select=id,title,audio_64k_url,audio_320k_url,duration_sec,surah_number,category_id&limit=1",
    )
    if not rows:
        raise RuntimeError(f"Track {track_id} not found in public.tracks")
    track = rows[0]

    resolved_audio = audio_url or track.get("audio_320k_url") or track.get("audio_64k_url")
    if not resolved_audio:
        raise RuntimeError(f"No audio URL found for track {track_id}")

    submission = None
    if use_creator_submission:
        subs = supabase_request(
            "GET",
            f"creator_submitted_lyrics?track_id=eq.{urllib.parse.quote(track_id)}&review_status=in.(approved,pending)&order=created_at.desc&limit=1",
        )
        if subs:
            submission = subs[0]

    return {"track": track, "audio_url": resolved_audio, "submission": submission}


def download_audio_to_temp(url: str, tmp_dir: Path) -> Path:
    dest = tmp_dir / "input_audio.mp3"
    req = urllib.request.Request(url, headers={"User-Agent": "LawaihWhisperX/2.0"})
    with urllib.request.urlopen(req, timeout=120) as resp, dest.open("wb") as out:
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            out.write(chunk)
    return dest


def group_words_into_poetic_lines(
    segments: List[Dict[str, Any]],
    script: str,
    forced_lines: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    raw_words: List[Dict[str, Any]] = []
    last_end_ms = 0

    for seg in segments:
        seg_words = seg.get("words") or []
        if seg_words:
            for w in seg_words:
                tok = str(w.get("word") or "").strip()
                if not tok:
                    continue
                s = w.get("start")
                e = w.get("end")
                ws = int(round(float(s) * 1000)) if s is not None else last_end_ms
                we = int(round(float(e) * 1000)) if e is not None else ws + 250
                ws = max(last_end_ms if ws < last_end_ms - 40 else ws, 0)
                if ws < last_end_ms and (last_end_ms - ws) <= 40:
                    ws = last_end_ms
                we = max(ws + 50, we)
                last_end_ms = we
                raw_words.append({"w": tok, "s": ws, "e": we})
        else:
            txt = str(seg.get("text") or "").strip()
            if not txt:
                continue
            ss = max(last_end_ms, int(round(float(seg.get("start", 0)) * 1000)))
            se = max(ss + 300, int(round(float(seg.get("end", ss / 1000 + 2)) * 1000)))
            tokens = [t for t in txt.split() if t]
            step = max(80, (se - ss) // max(1, len(tokens)))
            for idx, tok in enumerate(tokens):
                ws = ss + idx * step
                we = se if idx == len(tokens) - 1 else min(se, ws + step)
                we = max(ws + 50, we)
                last_end_ms = we
                raw_words.append({"w": tok, "s": ws, "e": we})

    if not raw_words:
        return []

    # Preserve creator-submitted line boundaries cleanly when provided
    if forced_lines:
        lines: List[Dict[str, Any]] = []
        word_cursor = 0
        for line_txt in forced_lines:
            expected_tokens = [t for t in line_txt.split() if t]
            if not expected_tokens:
                continue
            count = len(expected_tokens)
            slice_words = raw_words[word_cursor : word_cursor + count]
            if not slice_words:
                break
            word_cursor += len(slice_words)
            lines.append(
                {
                    "id": len(lines),
                    "s": slice_words[0]["s"],
                    "e": max(slice_words[0]["s"] + 200, slice_words[-1]["e"]),
                    "t": " ".join(w["w"] for w in slice_words),
                    "tr": None,
                    "words": slice_words,
                }
            )
        if lines:
            return lines

    max_words = 7 if script == "urdu_nastaliq" else 8
    grouped: List[Dict[str, Any]] = []
    buf: List[Dict[str, Any]] = []

    def flush() -> None:
        if not buf:
            return
        grouped.append(
            {
                "id": len(grouped),
                "s": buf[0]["s"],
                "e": max(buf[0]["s"] + 200, buf[-1]["e"]),
                "t": " ".join(w["w"] for w in buf),
                "tr": None,
                "words": list(buf),
            }
        )
        buf.clear()

    for w in raw_words:
        if buf:
            prev = buf[-1]
            gap_ms = w["s"] - prev["e"]
            if (
                len(buf) >= max_words
                or gap_ms >= 450
                or (PUNCT_END_RE.search(prev["w"]) and len(buf) >= 3)
            ):
                flush()
        buf.append(w)
    flush()
    return grouped


def run_whisperx_alignment(
    audio_path: Path,
    language: Optional[str],
    device: str,
    model_size: str,
    reference_text: Optional[str],
) -> Dict[str, Any]:
    import torch
    import whisperx

    resolved_device = device
    if resolved_device == "auto":
        resolved_device = "cuda" if torch.cuda.is_available() else "cpu"
    compute_type = "float16" if resolved_device == "cuda" else "int8"

    audio = whisperx.load_audio(str(audio_path))
    duration_ms = int(round((len(audio) / 16000.0) * 1000))

    if reference_text and reference_text.strip():
        forced_lines = [ln.strip() for ln in reference_text.splitlines() if ln.strip()]
        # Create coarse segments proportional to word count, then let WhisperX wav2vec2 align exact phonemes
        total_words = sum(max(1, len(ln.split())) for ln in forced_lines)
        cursor_sec = 0.0
        total_sec = max(1.0, len(audio) / 16000.0)
        coarse_segments = []
        for ln in forced_lines:
            wc = max(1, len(ln.split()))
            span = total_sec * (wc / total_words)
            coarse_segments.append({"text": ln, "start": cursor_sec, "end": cursor_sec + span})
            cursor_sec += span
        detected_lang = language or "ur"
        raw_segments = coarse_segments
    else:
        forced_lines = None
        asr_model = whisperx.load_model(model_size, resolved_device, compute_type=compute_type, language=language)
        result = asr_model.transcribe(audio, batch_size=8 if resolved_device == "cuda" else 2)
        detected_lang = result.get("language") or language or "en"
        raw_segments = result.get("segments") or []

    align_model, metadata = whisperx.load_align_model(language_code=detected_lang, device=resolved_device)
    aligned = whisperx.align(
        raw_segments,
        align_model,
        metadata,
        audio,
        resolved_device,
        return_char_alignments=False,
    )
    aligned_segments = aligned.get("segments") or raw_segments
    sample_text = " ".join(str(s.get("text") or "") for s in aligned_segments[:5])
    lang_meta = detect_script_and_lang(sample_text, detected_lang)
    lines = group_words_into_poetic_lines(aligned_segments, lang_meta["script"], forced_lines=forced_lines)
    return {
        "lang_meta": lang_meta,
        "duration_ms": duration_ms if duration_ms > 0 else (lines[-1]["e"] if lines else 0),
        "lines": lines,
    }


def upload_payload_to_r2(track_id: str, payload: Dict[str, Any], bucket: str = "lawaih-updates") -> str:
    r2_key = f"lyrics/{track_id}/original.json"
    body_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    # Prefer S3-compatible R2 endpoint if keys are configured, else fallback to wrangler r2 object put
    endpoint = os.environ.get("R2_S3_ENDPOINT")
    ak = os.environ.get("R2_ACCESS_KEY_ID")
    sk = os.environ.get("R2_SECRET_ACCESS_KEY")
    if endpoint and ak and sk:
        import boto3

        s3 = boto3.client(
            "s3",
            endpoint_url=endpoint,
            aws_access_key_id=ak,
            aws_secret_access_key=sk,
        )
        s3.put_object(
            Bucket=os.environ.get("R2_BUCKET", bucket),
            Key=r2_key,
            Body=body_bytes,
            ContentType="application/json; charset=utf-8",
        )
        return r2_key

    with tempfile.NamedTemporaryFile("wb", suffix=".json", delete=False) as tf:
        tf.write(body_bytes)
        tmp_path = tf.name
    try:
        subprocess.run(
            [
                "npx",
                "wrangler",
                "r2",
                "object",
                "put",
                f"{bucket}/{r2_key}",
                "--file",
                tmp_path,
                "--content-type",
                "application/json; charset=utf-8",
                "--remote",
            ],
            check=True,
        )
    finally:
        Path(tmp_path).unlink(missing_ok=True)
    return r2_key


def commit_to_supabase(
    track_id: str,
    r2_key: str,
    payload: Dict[str, Any],
    submission_id: Optional[str] = None,
) -> None:
    word_count = sum(len(l.get("words") or []) for l in payload["lines"])
    plain_text = "\n".join(l["t"] for l in payload["lines"])[:8000]

    # Acquire + release lock cleanly so v2 metadata & status are authoritative
    supabase_request(
        "POST",
        "rpc/acquire_lyrics_lock",
        {"p_track_id": track_id, "p_stale_after_seconds": 1},
    )
    supabase_request(
        "POST",
        "rpc/release_lyrics_lock",
        {
            "p_track_id": track_id,
            "p_status": "ready",
            "p_r2_original_key": r2_key,
            "p_language": payload["language"],
            "p_script": payload["script"],
            "p_source": "whisperx",
            "p_sync_type": "word",
            "p_is_rtl": payload["is_rtl"],
            "p_plain_text": plain_text,
            "p_duration_ms": payload["duration_ms"],
            "p_line_count": len(payload["lines"]),
            "p_word_count": word_count,
            "p_error_message": None,
        },
    )
    if submission_id:
        supabase_request(
            "PATCH",
            f"creator_submitted_lyrics?id=eq.{urllib.parse.quote(submission_id)}",
            {"review_status": "aligned", "r2_original_key": r2_key},
        )


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Taffarus Offline WhisperX Word-Level Alignment Pipeline"
    )
    parser.add_argument("--track-id", required=True, help="Track UUID in public.tracks")
    parser.add_argument("--audio-url", help="Override audio URL (otherwise loaded from Supabase)")
    parser.add_argument("--language", help="Hint ISO language code (e.g. ur, ar, en, fa)")
    parser.add_argument("--text-file", help="Path to UTF-8 reference lyrics text file for forced alignment")
    parser.add_argument(
        "--use-creator-submission",
        action="store_true",
        help="Load reference text from public.creator_submitted_lyrics",
    )
    parser.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda"], help="Torch device")
    parser.add_argument("--model-size", default="large-v3", help="WhisperX model name (default: large-v3)")
    parser.add_argument("--output-json", help="Write normalized v2 JSON output to disk")
    parser.add_argument(
        "--upload-r2",
        action="store_true",
        help="Upload lyrics/<trackId>/original.json to R2 and update Supabase track_lyrics",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    load_env_files()
    args = parse_args(argv)

    reference_text: Optional[str] = None
    if args.text_file:
        reference_text = Path(args.text_file).read_text(encoding="utf-8")

    audio_url = args.audio_url
    submission_id: Optional[str] = None
    if not audio_url or args.use_creator_submission or args.upload_r2:
        info = fetch_track_audio_and_submission(
            args.track_id,
            audio_url,
            args.use_creator_submission,
        )
        audio_url = info["audio_url"]
        if info["submission"] and not reference_text:
            reference_text = info["submission"].get("raw_text")
            submission_id = info["submission"].get("id")
            if not args.language:
                args.language = info["submission"].get("language")

    if not audio_url:
        print("Error: --audio-url or Supabase audio URL is required", file=sys.stderr)
        return 1

    with tempfile.TemporaryDirectory(prefix="lawaih_wx_") as tmp:
        audio_path = download_audio_to_temp(audio_url, Path(tmp))
        aligned = run_whisperx_alignment(
            audio_path=audio_path,
            language=args.language,
            device=args.device,
            model_size=args.model_size,
            reference_text=reference_text,
        )

    lines = aligned["lines"]
    if not lines:
        print("Error: alignment produced 0 lines", file=sys.stderr)
        return 2

    payload = {
        "version": 2,
        "status": "ready",
        "track_id": args.track_id,
        "source": "whisperx",
        "language": aligned["lang_meta"]["language"],
        "script": aligned["lang_meta"]["script"],
        "is_rtl": aligned["lang_meta"]["is_rtl"],
        "sync_type": "word",
        "duration_ms": aligned["duration_ms"],
        "translation_lang": None,
        "translation_script": None,
        "translation_is_rtl": False,
        "lines": lines,
    }

    if args.output_json:
        out_path = Path(args.output_json)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Wrote v2 lyrics JSON -> {out_path} ({len(lines)} lines)")

    if args.upload_r2:
        r2_key = upload_payload_to_r2(args.track_id, payload)
        commit_to_supabase(args.track_id, r2_key, payload, submission_id=submission_id)
        print(f"Uploaded {r2_key} to R2 & committed Supabase status='ready'")

    if not args.output_json and not args.upload_r2:
        print(json.dumps(payload, ensure_ascii=False, indent=2))

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
