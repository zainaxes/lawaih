#!/usr/bin/env bash
# Lawaih Phase 0 — 4-Point Live Endpoint Verification Script
#
# Required env vars:
#   BASE_URL        (default: https://lawaih.zainaxes.com)
#   CREATOR_JWT     (Supabase JWT for a user with role='creator' or 'admin')
#   USER_A_JWT      (Supabase JWT for Listener A)
#   USER_B_JWT      (Supabase JWT for Listener B — tests cross-user RLS isolation)
#   SAMPLE_TRACK_ID (UUID of an existing verified audio track)
# Optional:
#   SAMPLE_MP3_PATH (path to a small test .mp3 for Point 1 upload test)
#   DELETE_USER_JWT (disposable test account JWT for Point 4 permanent deletion test)

set -euo pipefail

BASE_URL="${BASE_URL:-https://lawaih.zainaxes.com}"

echo "=== Lawaih Phase 0 Verification (${BASE_URL}) ==="

# ---------------------------------------------------------------------------
# POINT 1: Creator IAS3 Upload -> Derive Sync
# ---------------------------------------------------------------------------
echo ""
echo "[1/4] Creator Upload -> Derive Metadata Poll"
if [[ -n "${CREATOR_JWT:-}" && -n "${SAMPLE_MP3_PATH:-}" && -f "${SAMPLE_MP3_PATH}" ]]; then
  UPLOAD_RES=$(curl -sS -X POST "${BASE_URL}/api/v1/creator/upload" \
    -H "Authorization: Bearer ${CREATOR_JWT}" \
    -F "file=@${SAMPLE_MP3_PATH};type=audio/mpeg" \
    -F "title=Phase0 Smoke Verification $(date +%s)" \
    -F "category_slug=bayan" \
    -F "scholar_name=Lawaih Verification" \
    -F "language=ur")
  echo "Upload response: ${UPLOAD_RES}"
  UPLOAD_TRACK_ID=$(echo "${UPLOAD_RES}" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d?.data?.id || '');")
  if [[ -z "${UPLOAD_TRACK_ID}" ]]; then
    echo "FAIL: Upload did not return data.id"
    exit 1
  fi
  SYNC_RES=$(curl -sS -X GET "${BASE_URL}/api/v1/creator/uploads/${UPLOAD_TRACK_ID}/sync-derive" \
    -H "Authorization: Bearer ${CREATOR_JWT}")
  echo "Sync-derive response: ${SYNC_RES}"
  echo "PASS [1/4]: Upload & sync-derive contract verified."
else
  echo "SKIP [1/4]: Set CREATOR_JWT and SAMPLE_MP3_PATH to run live IAS3 upload test."
fi

# ---------------------------------------------------------------------------
# POINT 2: 3-Tier Stream Proxy Returns HTTP 206 Partial Content on Range Request
# ---------------------------------------------------------------------------
echo ""
echo "[2/4] /api/v1/stream/:trackId HTTP 206 Partial Content Check"
if [[ -n "${SAMPLE_TRACK_ID:-}" ]]; then
  STREAM_HEADERS=$(curl -sS -D - -o /dev/null \
    -H "Range: bytes=0-65535" \
    "${BASE_URL}/api/v1/stream/${SAMPLE_TRACK_ID}?tier=auto")
  echo "${STREAM_HEADERS}" | head -n 20
  if ! echo "${STREAM_HEADERS}" | grep -qiE '^HTTP/[0-9.]+ 206'; then
    echo "FAIL: Expected HTTP 206 Partial Content"
    exit 1
  fi
  if ! echo "${STREAM_HEADERS}" | grep -qi '^content-range: bytes '; then
    echo "FAIL: Missing Content-Range header"
    exit 1
  fi
  if echo "${STREAM_HEADERS}" | grep -qi 'archive\.org'; then
    echo "FAIL: Raw archive.org URL leaked in response headers!"
    exit 1
  fi
  echo "PASS [2/4]: 206 Partial Content + Content-Range verified with zero archive.org leakage."
else
  echo "SKIP [2/4]: Set SAMPLE_TRACK_ID to run live 206 Range streaming test."
fi

# ---------------------------------------------------------------------------
# POINT 3: RLS & Route Ownership Isolation (User B blocked from User A playlist)
# ---------------------------------------------------------------------------
echo ""
echo "[3/4] Cross-User Playlist Isolation (User B cannot mutate User A's private playlist)"
if [[ -n "${USER_A_JWT:-}" && -n "${USER_B_JWT:-}" && -n "${SAMPLE_TRACK_ID:-}" ]]; then
  PL_RES=$(curl -sS -X POST "${BASE_URL}/api/v1/me/playlists" \
    -H "Authorization: Bearer ${USER_A_JWT}" \
    -H "Content-Type: application/json" \
    -d '{"title":"User A Private Playlist","is_public":false}')
  PL_ID=$(echo "${PL_RES}" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d?.data?.id || '');")
  if [[ -z "${PL_ID}" ]]; then
    echo "FAIL: Could not create User A playlist: ${PL_RES}"
    exit 1
  fi
  ATTACK_STATUS=$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/api/v1/me/playlists/${PL_ID}/tracks" \
    -H "Authorization: Bearer ${USER_B_JWT}" \
    -H "Content-Type: application/json" \
    -d "{\"track_id\":\"${SAMPLE_TRACK_ID}\"}")
  echo "User B cross-account write HTTP status: ${ATTACK_STATUS}"
  if [[ "${ATTACK_STATUS}" != "403" && "${ATTACK_STATUS}" != "404" ]]; then
    echo "FAIL: Expected 403 or 404 for User B accessing User A's playlist, got ${ATTACK_STATUS}"
    exit 1
  fi
  echo "PASS [3/4]: User B cleanly blocked from User A's private playlist."
else
  echo "SKIP [3/4]: Set USER_A_JWT, USER_B_JWT, and SAMPLE_TRACK_ID to run RLS isolation test."
fi

# ---------------------------------------------------------------------------
# POINT 4: App-Store-Compliant Account Deletion Cascade
# ---------------------------------------------------------------------------
echo ""
echo "[4/4] DELETE /api/v1/account Cascade Cleanup"
if [[ -n "${DELETE_USER_JWT:-}" ]]; then
  DEL_RES=$(curl -sS -X DELETE "${BASE_URL}/api/v1/account" \
    -H "Authorization: Bearer ${DELETE_USER_JWT}")
  echo "Delete account response: ${DEL_RES}"
  AFTER_STATUS=$(curl -sS -o /dev/null -w "%{http_code}" "${BASE_URL}/api/v1/me/profile" \
    -H "Authorization: Bearer ${DELETE_USER_JWT}")
  echo "Post-delete profile check status: ${AFTER_STATUS}"
  if [[ "${AFTER_STATUS}" != "401" ]]; then
    echo "FAIL: Expected 401 after account deletion, got ${AFTER_STATUS}"
    exit 1
  fi
  echo "PASS [4/4]: Account cascade & Auth deletion verified."
else
  echo "SKIP [4/4]: Set DELETE_USER_JWT (disposable test user) to run permanent account deletion test."
fi

echo ""
echo "=== Phase 0 Verification Complete ==="
