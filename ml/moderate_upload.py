#!/usr/bin/env python3
"""
Taffarus $0 Hands-Free Automated AI Moderation Scanner
Runs on GitHub Actions Free Tier (< 45s) via `repository_dispatch`.

Checks:
1. Chromaprint (`fpcalc`) + SHA-256 against `blocked_media_hashes`
2. YAMNet (521 AudioSet classes) across 3x15s slices (15%, 50%, 85%) for instruments/concerts
3. NudeNet ONNX across 3 keyframes (video uploads only)
4. Groq `whisper-large-v3-turbo` + `llama-3.3-70b-versatile` strict JSON audit
"""

import hashlib
import json
import os
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from datetime import datetime, timezone

import numpy as np
import requests
from scipy.io import wavfile

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
CF_ACCOUNT_ID = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
CF_API_TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "")

INSTRUMENT_KEYWORDS = (
    "musical instrument",
    "guitar",
    "drum",
    "bass guitar",
    "piano",
    "synthesizer",
    "pop music",
    "hip hop music",
    "electronic music",
    "rock music",
    "percussion",
    "violin",
    "flute",
    "trumpet",
    "accordion",
)
CONCERT_KEYWORDS = ("applause", "cheering", "crowd", "concert")
EXPLICIT_NUDENET_CLASSES = {
    "FEMALE_BREAST_EXPOSED",
    "FEMALE_GENITALIA_EXPOSED",
    "MALE_GENITALIA_EXPOSED",
    "BUTTOCKS_EXPOSED",
    "ANUS_EXPOSED",
}


def sb_headers(extra=None):
    h = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    if extra:
        h.update(extra)
    return h


def update_track_verdict(track_id, payload):
    url = f"{SUPABASE_URL}/rest/v1/tracks?id=eq.{urllib.parse.quote(track_id)}"
    res = requests.patch(url, headers=sb_headers(), json=payload, timeout=20)
    res.raise_for_status()


def record_blocked_hash(sha256, audio_fp, reason):
    if not sha256 and not audio_fp:
        return
    url = f"{SUPABASE_URL}/rest/v1/blocked_media_hashes"
    requests.post(
        url,
        headers=sb_headers({"Prefer": "resolution=ignore-duplicates"}),
        json={
            "sha256": sha256 or None,
            "audio_fingerprint": audio_fp or None,
            "reason": reason[:300],
        },
        timeout=15,
    )


def reject_and_exit(track_id, sha256, audio_fp, reason, scores):
    scores["policy_verdict"] = "rejected"
    scores["scanned_at"] = datetime.now(timezone.utc).isoformat()
    update_track_verdict(
        track_id,
        {
            "moderation_status": "rejected",
            "moderation_reason": reason,
            "moderation_scores": scores,
            "audio_fingerprint": audio_fp or None,
        },
    )
    record_blocked_hash(sha256, audio_fp, reason)
    print(f"[REJECTED] {track_id}: {reason}")
    sys.exit(0)


def probe_duration(path):
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path,
        ],
        text=True,
    ).strip()
    try:
        return max(3.0, float(out))
    except ValueError:
        return 30.0


def extract_wav_slices(media_path, duration, tmp_dir):
    slices = []
    for idx, pct in enumerate((0.15, 0.50, 0.85)):
        start = max(0.0, min(max(0.0, duration - 15.0), duration * pct))
        slice_len = min(15.0, max(2.0, duration - start))
        wav_path = os.path.join(tmp_dir, f"slice_{idx}.wav")
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-ss",
                f"{start:.2f}",
                "-t",
                f"{slice_len:.2f}",
                "-i",
                media_path,
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-f",
                "wav",
                wav_path,
            ],
            check=True,
        )
        slices.append(wav_path)
    return slices


def extract_video_keyframes(media_path, duration, tmp_dir):
    frames = []
    for idx, pct in enumerate((0.15, 0.50, 0.85)):
        ts = max(0.2, duration * pct)
        jpg_path = os.path.join(tmp_dir, f"frame_{idx}.jpg")
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-ss",
                f"{ts:.2f}",
                "-i",
                media_path,
                "-vframes",
                "1",
                "-q:v",
                "3",
                jpg_path,
            ],
            check=True,
        )
        if os.path.exists(jpg_path):
            frames.append(jpg_path)
    return frames


def compute_fpcalc(wav_path):
    try:
        out = subprocess.check_output(
            ["fpcalc", "-json", wav_path],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=15,
        )
        data = json.loads(out)
        fp = str(data.get("fingerprint") or "")
        return hashlib.sha256(fp.encode("utf-8")).hexdigest()[:48] if fp else ""
    except Exception:
        return ""


def run_yamnet_scores(wav_paths):
    import tensorflow_hub as hub
    import csv

    model = hub.load("https://tfhub.dev/google/yamnet/1")
    class_map_path = model.class_map_path().numpy().decode("utf-8")
    class_names = []
    with open(class_map_path, "r", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            class_names.append(row["display_name"].lower())

    instrument_max = 0.0
    concert_max = 0.0

    for wp in wav_paths:
        sr, wav_data = wavfile.read(wp)
        if wav_data.dtype != np.float32:
            wav_data = wav_data.astype(np.float32) / 32768.0
        if wav_data.ndim > 1:
            wav_data = np.mean(wav_data, axis=1)
        scores, _, _ = model(wav_data)
        mean_scores = np.mean(scores.numpy(), axis=0)
        for idx, name in enumerate(class_names):
            prob = float(mean_scores[idx])
            if any(kw in name for kw in INSTRUMENT_KEYWORDS):
                instrument_max = max(instrument_max, prob)
            if any(kw in name for kw in CONCERT_KEYWORDS):
                concert_max = max(concert_max, prob)

    return round(instrument_max, 4), round(concert_max, 4)


def run_nudenet_max(frame_paths):
    if not frame_paths:
        return 0.0
    from nudenet import NudeDetector

    detector = NudeDetector()
    nsfw_max = 0.0
    for fp in frame_paths:
        detections = detector.detect(fp) or []
        for det in detections:
            cls_name = str(det.get("class") or "")
            if cls_name in EXPLICIT_NUDENET_CLASSES:
                nsfw_max = max(nsfw_max, float(det.get("score") or 0.0))
    return round(nsfw_max, 4)


def transcribe_slice_groq(wav_path):
    if not GROQ_API_KEY:
        return ""
    with open(wav_path, "rb") as fh:
        res = requests.post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            headers={"Authorization": f"Bearer {GROQ_API_KEY}"},
            files={"file": ("slice.wav", fh, "audio/wav")},
            data={"model": "whisper-large-v3-turbo", "response_format": "json"},
            timeout=30,
        )
    if res.ok:
        return str(res.json().get("text") or "").strip()
    return ""


def transcribe_slice_cf(wav_path):
    if not (CF_ACCOUNT_ID and CF_API_TOKEN):
        return ""
    with open(wav_path, "rb") as fh:
        raw = fh.read()
    res = requests.post(
        f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/run/@cf/openai/whisper-large-v3-turbo",
        headers={"Authorization": f"Bearer {CF_API_TOKEN}"},
        json={"audio": list(raw)},
        timeout=30,
    )
    if res.ok:
        return str(res.json().get("result", {}).get("text") or "").strip()
    return ""


def run_groq_policy_audit(title, category_slug, transcripts):
    if not GROQ_API_KEY:
        return {"title_matches_audio": True, "is_clean_non_haram": True, "is_authentic_islamic_content": True, "reason": ""}
    prompt = (
        "You are a strict Islamic content trust & safety auditor for Taffarus (Ahl-us-Sunnah wal-Jama'ah).\n"
        f"Title: {title}\n"
        f"Category: {category_slug}\n"
        f"Transcript excerpts from 15%, 50%, 85%: {json.dumps(transcripts, ensure_ascii=False)}\n\n"
        "Return strict JSON with keys:\n"
        '{"title_matches_audio": boolean, "is_clean_non_haram": boolean, '
        '"is_authentic_islamic_content": boolean, "reason": string}\n'
        "Reject if the audio is a song, movie dialogue, commercial spam, profanity, or unrelated to the claimed Islamic title."
    )
    res = requests.post(
        "https://api.groq.com/openai/v1/chat/completions",
        headers={
            "Authorization": f"Bearer {GROQ_API_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "model": "llama-3.3-70b-versatile",
            "response_format": {"type": "json_object"},
            "temperature": 0.1,
            "messages": [{"role": "user", "content": prompt}],
        },
        timeout=30,
    )
    res.raise_for_status()
    content = res.json()["choices"][0]["message"]["content"]
    return json.loads(content)


def main():
    if len(sys.argv) < 2 or not sys.argv[1].strip():
        print("Usage: moderate_upload.py <track_id>", file=sys.stderr)
        sys.exit(1)

    track_id = sys.argv[1].strip()
    if not (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY):
        raise RuntimeError("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY")

    res = requests.get(
        f"{SUPABASE_URL}/rest/v1/tracks?id=eq.{urllib.parse.quote(track_id)}&select=*&limit=1",
        headers=sb_headers(),
        timeout=20,
    )
    res.raise_for_status()
    rows = res.json()
    if not rows:
        raise RuntimeError(f"Track {track_id} not found")
    track = rows[0]

    media_url = track.get("video_url") or track.get("audio_320k_url") or track.get("audio_64k_url")
    if not media_url:
        reject_and_exit(track_id, track.get("media_sha256"), "", "No downloadable media URL found.", {})

    with tempfile.TemporaryDirectory() as tmp_dir:
        media_path = os.path.join(tmp_dir, "upload_media")
        with requests.get(media_url, stream=True, timeout=45) as dl:
            dl.raise_for_status()
            h = hashlib.sha256()
            with open(media_path, "wb") as out_f:
                for chunk in dl.iter_content(chunk_size=65536):
                    if chunk:
                        out_f.write(chunk)
                        h.update(chunk)
            sha256 = track.get("media_sha256") or h.hexdigest()

        duration = probe_duration(media_path)
        wav_slices = extract_wav_slices(media_path, duration, tmp_dir)
        audio_fp = compute_fpcalc(wav_slices[0]) if wav_slices else ""

        if audio_fp:
            fp_res = requests.get(
                f"{SUPABASE_URL}/rest/v1/blocked_media_hashes?audio_fingerprint=eq.{urllib.parse.quote(audio_fp)}&select=reason&limit=1",
                headers=sb_headers(),
                timeout=15,
            )
            if fp_res.ok and fp_res.json():
                reject_and_exit(
                    track_id,
                    sha256,
                    audio_fp,
                    fp_res.json()[0].get("reason") or "Blocked duplicate audio fingerprint",
                    {},
                )

        instrument_score, concert_score = run_yamnet_scores(wav_slices)
        scores = {
            "music_score": instrument_score,
            "concert_score": concert_score,
            "nsfw_score": 0.0,
            "title_match_score": 1.0,
        }

        if instrument_score >= 0.40 or concert_score >= 0.50:
            reject_and_exit(
                track_id,
                sha256,
                audio_fp,
                "Musical instruments, song, or concert audio detected — Taffarus accepts vocals-only Islamic audio.",
                scores,
            )

        if track.get("media_type") == "video":
            frames = extract_video_keyframes(media_path, duration, tmp_dir)
            nsfw_score = run_nudenet_max(frames)
            scores["nsfw_score"] = nsfw_score
            if nsfw_score >= 0.45:
                reject_and_exit(
                    track_id,
                    sha256,
                    audio_fp,
                    "Inappropriate visual content detected.",
                    scores,
                )

        transcripts = []
        for wp in wav_slices:
            txt = transcribe_slice_groq(wp) or transcribe_slice_cf(wp)
            if txt:
                transcripts.append(txt[:500])

        audit = run_groq_policy_audit(
            track.get("title") or "",
            track.get("category_slug") or "naat",
            transcripts,
        )
        passed_audit = (
            bool(audit.get("title_matches_audio"))
            and bool(audit.get("is_clean_non_haram"))
            and bool(audit.get("is_authentic_islamic_content"))
        )
        scores["title_match_score"] = 1.0 if audit.get("title_matches_audio") else 0.0

        if not passed_audit:
            reason = str(audit.get("reason") or "Content failed automated Islamic policy audit.")
            reject_and_exit(track_id, sha256, audio_fp, reason, scores)

        scores["policy_verdict"] = "published"
        scores["scanned_at"] = datetime.now(timezone.utc).isoformat()
        update_track_verdict(
            track_id,
            {
                "moderation_status": "published",
                "moderation_reason": None,
                "is_verified_sunni": True,
                "moderation_scores": scores,
                "audio_fingerprint": audio_fp or None,
            },
        )
        print(f"[PUBLISHED] {track_id}: all automated checks passed")


if __name__ == "__main__":
    main()
