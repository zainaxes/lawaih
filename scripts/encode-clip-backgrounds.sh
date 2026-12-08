#!/usr/bin/env bash
set -euo pipefail

# Lawaih Clips 2.0 — 9:16 Stock Backdrop FFmpeg Batch Encoder
# Converts raw vertical/landscape stock videos into 720x1280 H.264 muted loops
# (15-20s) + 720x1280 WebP first-frame posters + clips-bg/manifest.json.
#
# Usage:
#   ./scripts/encode-clip-backgrounds.sh <input_dir> [output_dir] [base_url]
#
# Expected <input_dir> layout:
#   <input_dir>/{madinah,makkah,mosque,nature,rain,night}/*.{mp4,mov,webm,mkv}

if [ $# -lt 1 ]; then
  echo "Usage: $0 <input_dir> [output_dir] [base_url]" >&2
  exit 1
fi

INPUT_DIR="${1%/}"
OUTPUT_DIR="${2:-./clips-bg-out}"
OUTPUT_DIR="${OUTPUT_DIR%/}"
BASE_URL="${3:-https://lawaihmedia.zainaxes.com/clips-bg}"
BASE_URL="${BASE_URL%/}"
CLIP_DURATION_SEC="${CLIP_DURATION_SEC:-18}"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "Error: ffmpeg is required but not installed." >&2
  exit 1
fi
if ! command -v ffprobe >/dev/null 2>&1; then
  echo "Error: ffprobe is required but not installed." >&2
  exit 1
fi

SCENES=(madinah makkah mosque nature rain night)
MANIFEST_PATH="${OUTPUT_DIR}/manifest.json"
mkdir -p "$OUTPUT_DIR"

TMP_ENTRIES_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_ENTRIES_DIR"' EXIT

for scene in "${SCENES[@]}"; do
  mkdir -p "${OUTPUT_DIR}/${scene}"
  : > "${TMP_ENTRIES_DIR}/${scene}.jsonl"

  scene_in="${INPUT_DIR}/${scene}"
  if [ ! -d "$scene_in" ]; then
    continue
  fi

  shopt -s nullglob nocaseglob
  files=("${scene_in}"/*.mp4 "${scene_in}"/*.mov "${scene_in}"/*.webm "${scene_in}"/*.mkv)
  shopt -u nullglob nocaseglob

  idx=0
  for src in "${files[@]}"; do
    idx=$((idx + 1))
    base_name="$(basename "${src%.*}" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+|-+$//g')"
    if [ -z "$base_name" ]; then
      base_name="${scene}-${idx}"
    fi
    clip_id="${scene}-${base_name}"
    out_mp4="${OUTPUT_DIR}/${scene}/${base_name}.mp4"
    out_webp="${OUTPUT_DIR}/${scene}/${base_name}.webp"

    raw_dur="$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$src" 2>/dev/null || echo "18")"
    trim_dur="$(awk -v d="${raw_dur:-18}" -v cap="$CLIP_DURATION_SEC" 'BEGIN {
      if (d <= 0) d = cap;
      if (d > cap) d = cap;
      if (d < 15 && d > 1) d = d;
      printf "%.2f", d
    }')"

    echo "[encode] ${scene}/${base_name} (${trim_dur}s) -> ${out_mp4}"
    ffmpeg -y -loglevel error \
      -i "$src" \
      -t "$trim_dur" \
      -vf "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1" \
      -c:v libx264 -profile:v high -level 4.0 -pix_fmt yuv420p \
      -crf 24 -preset slow -r 30 -movflags +faststart -an \
      "$out_mp4"

    echo "[poster] ${scene}/${base_name}.webp"
    ffmpeg -y -loglevel error \
      -i "$out_mp4" \
      -vframes 1 \
      -vf "scale=720:1280" \
      -c:v libwebp -quality 76 \
      "$out_webp"

    dur_rounded="$(awk -v d="$trim_dur" 'BEGIN { printf "%d", int(d + 0.5) }')"
    mp4_url="${BASE_URL}/${scene}/${base_name}.mp4"
    poster_url="${BASE_URL}/${scene}/${base_name}.webp"

    printf '{"id":"%s","url":"%s","posterUrl":"%s","durationSec":%s,"width":720,"height":1280}\n' \
      "$clip_id" "$mp4_url" "$poster_url" "$dur_rounded" >> "${TMP_ENTRIES_DIR}/${scene}.jsonl"
  done
done

python3 - "$OUTPUT_DIR" "$TMP_ENTRIES_DIR" "$MANIFEST_PATH" <<'PYEOF'
import json, os, sys
from datetime import datetime, timezone

output_dir, entries_dir, manifest_path = sys.argv[1], sys.argv[2], sys.argv[3]
scenes = ["madinah", "makkah", "mosque", "nature", "rain", "night"]
catalog = {
    "version": 1,
    "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
}

for scene in scenes:
    p = os.path.join(entries_dir, f"{scene}.jsonl")
    items = []
    if os.path.exists(p):
        with open(p, "r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    items.append(json.loads(line))
    catalog[scene] = items

catalog["minimal"] = []

with open(manifest_path, "w", encoding="utf-8") as out:
    json.dump(catalog, out, indent=2)
    out.write("\n")

print(f"Wrote {manifest_path}")
PYEOF

echo ""
echo "Done! Upload ${OUTPUT_DIR}/* to R2 bucket under clips-bg/ with immutable headers:"
echo "  wrangler r2 object put lawaih-updates/clips-bg/manifest.json --file ${MANIFEST_PATH} --content-type application/json"
echo "  (Repeat for each .mp4 with --content-type video/mp4 and .webp with --content-type image/webp, or sync via rclone/wrangler)"
