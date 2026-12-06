/**
 * Lawaih Phase 0 + Phase 2 Addendum — Automated Unit Verification Suite
 *
 * Tests:
 *  1. authMiddleware.js: CORS allowlist (no wildcard '*'), Bearer JWT extraction, v1 envelope
 *  2. streamProxy.js: SSRF allowlist, HTTP 206 Byte-Range parser, 3-tier waterfall source selector
 *  3. creatorUpload.js: IAS3 identifier, safe filename sanitization, SHA-256 hex, derive metadata parser
 *  4. libraryRoutes.js: preference patch privilege-escalation blocking, playback state validation, cursor paging
 *  5. SQL migration: idempotency guards, strict RLS on all 7 tables, cascade delete RPC, sha256 unique index
 *  6. Worker routing & Lamhat primary nav / prewarm / audio handoff wiring
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  extractBearerToken,
  handleV1Preflight,
  resolveAuthCorsOrigin,
  v1Json,
} from '../worker/authMiddleware.js';
import {
  isAllowedStreamUrl,
  parseSingleByteRange,
  selectStreamSource,
} from '../worker/streamProxy.js';
import {
  ALLOWED_UPLOAD_MIMES,
  buildIaIdentifier,
  extractArchiveDeriveInfo,
  parseArchiveDurationSec,
  sanitizeArchiveFilename,
  sha256HexFromBuffer,
} from '../worker/creatorUpload.js';
import {
  decodeCursor,
  parsePageLimit,
  validatePlaybackStatePayload,
  validatePreferencesPatch,
} from '../worker/libraryRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log('Running Lawaih Phase 0 Foundation & Lamhat Handoff Tests...');

// 1. Auth Middleware & Strict CORS
await test('Auth CORS allowlist permits Lawaih origins and rejects arbitrary attacker origins without wildcard', () => {
  const okReq = new Request('https://lawaih.zainaxes.com/api/v1/me/profile', {
    headers: { Origin: 'https://lawaih.zainaxes.com' },
  });
  assert.equal(resolveAuthCorsOrigin(okReq), 'https://lawaih.zainaxes.com');

  const evilReq = new Request('https://lawaih.zainaxes.com/api/v1/me/profile', {
    headers: { Origin: 'https://evil-phishing.example' },
  });
  const resolved = resolveAuthCorsOrigin(evilReq);
  assert.notEqual(resolved, '*');
  assert.notEqual(resolved, 'https://evil-phishing.example');
  assert.equal(resolved, 'https://lawaih.zainaxes.com');

  const preflight = handleV1Preflight(okReq);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://lawaih.zainaxes.com');
});

await test('Bearer JWT extractor accepts valid 3-part JWT and rejects malformed headers', () => {
  const validReq = new Request('https://lawaih.zainaxes.com/api/v1/me/profile', {
    headers: { Authorization: 'Bearer aaa111.bbb222.ccc333' },
  });
  assert.equal(extractBearerToken(validReq), 'aaa111.bbb222.ccc333');

  const badReq = new Request('https://lawaih.zainaxes.com/api/v1/me/profile', {
    headers: { Authorization: 'Bearer not-a-jwt' },
  });
  assert.equal(extractBearerToken(badReq), null);
});

await test('v1Json returns consistent { ok, data, next_cursor, error } envelope', async () => {
  const req = new Request('https://lawaih.zainaxes.com/api/v1/me/saved');
  const res = v1Json(req, { ok: true, data: [{ id: '1' }], next_cursor: '2026-12-06T00:00:00Z' }, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(), ['data', 'error', 'next_cursor', 'ok']);
  assert.equal(body.ok, true);
  assert.equal(body.next_cursor, '2026-12-06T00:00:00Z');
  assert.equal(body.error, null);
});

// 2. 3-Tier Stream Proxy, SSRF Allowlist & HTTP 206 Byte-Range Parser
await test('SSRF allowlist allows archive.org / trusted Islamic hosts and blocks private IPs & metadata', () => {
  assert.equal(isAllowedStreamUrl('https://archive.org/download/lawaih-test/file.mp3'), true);
  assert.equal(isAllowedStreamUrl('https://ia800102.us.archive.org/12/items/test/file.mp3'), true);
  assert.equal(isAllowedStreamUrl('https://download.quranicaudio.com/quran/mishaari/001.mp3'), true);
  assert.equal(isAllowedStreamUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedStreamUrl('https://127.0.0.1/secret.mp3'), false);
  assert.equal(isAllowedStreamUrl('https://localhost:3000/internal'), false);
  assert.equal(isAllowedStreamUrl('https://10.0.0.5/internal.mp3'), false);
  assert.equal(isAllowedStreamUrl('https://evil.example.com/payload.mp3'), false);
});

await test('HTTP 206 Byte-Range parser handles explicit, open-ended, suffix, and unsatisfiable ranges', () => {
  const r1 = parseSingleByteRange('bytes=0-65535', 100000);
  assert.ok(r1);
  assert.equal(r1.start, 0);
  assert.equal(r1.end, 65535);
  assert.equal(r1.length, 65536);

  const r2 = parseSingleByteRange('bytes=-1024', 10000);
  assert.ok(r2);
  assert.equal(r2.start, 8976);
  assert.equal(r2.end, 9999);

  const r3 = parseSingleByteRange('bytes=500000-600000', 10000);
  assert.equal(r3, null);
});

await test('3-tier waterfall source selector prefers Hot R2 -> IA 64k low -> IA master', () => {
  const futureIso = new Date(Date.now() + 86_400_000).toISOString();
  const track = {
    id: '11111111-1111-4111-8111-111111111111',
    r2_hot_key: 'hot/1111.mp3',
    r2_hot_expires_at: futureIso,
    ia_identifier: 'lawaih-surah-rahman-abcdef123456',
    ia_file_master: 'rahman-master.mp3',
    ia_file_low: 'rahman-master_64kb.mp3',
  };

  const t1 = selectStreamSource(track, 'auto');
  assert.equal(t1.mode, 'r2_hot');
  assert.equal(t1.r2Key, 'hot/1111.mp3');

  const noHot = { ...track, r2_hot_key: null };
  const tLow = selectStreamSource(noHot, 'low');
  assert.equal(tLow.mode, 'internet_archive');
  assert.equal(tLow.iaFile, 'rahman-master_64kb.mp3');

  const tHigh = selectStreamSource(noHot, 'high');
  assert.equal(tHigh.mode, 'internet_archive');
  assert.equal(tHigh.iaFile, 'rahman-master.mp3');
});

// 3. Creator IAS3 Upload & Derive Extractor
await test('IAS3 identifier, filename sanitization, MIME allowlist, and SHA-256 digest work cleanly', async () => {
  const hash = await sha256HexFromBuffer(new TextEncoder().encode('lawaih-sunni-audio'));
  assert.match(hash, /^[0-9a-f]{64}$/);

  const iaId = buildIaIdentifier('Surah Al-Kahf — Shaykh Mishary (2026)!', hash);
  assert.match(iaId, /^lawaih-surah-al-kahf-shaykh-mishary-2026-[0-9a-f]{12}$/);

  const safe = sanitizeArchiveFilename('../../etc/passwd/My Track!!.exe', 'audio/mpeg');
  assert.equal(safe, 'my-track.mp3');
  assert.equal(ALLOWED_UPLOAD_MIMES.has('audio/mpeg'), true);
  assert.equal(ALLOWED_UPLOAD_MIMES.has('application/pdf'), true);
  assert.equal(ALLOWED_UPLOAD_MIMES.has('text/html'), false);
});

await test('Archive.org derive metadata extractor finds 64kbps MP3 and parses HH:MM:SS duration', () => {
  assert.equal(parseArchiveDurationSec('14:32'), 872);
  assert.equal(parseArchiveDurationSec('1:02:05'), 3725);
  assert.equal(parseArchiveDurationSec('184.7'), 185);

  const derive = extractArchiveDeriveInfo({
    files: [
      { name: 'bayan-master.mp3', source: 'original', format: 'VBR MP3', length: '32:10' },
      { name: 'bayan-master_64kb.mp3', source: 'derivative', format: '64Kbps MP3', length: '32:10' },
    ],
  });
  assert.equal(derive.ia_file_master, 'bayan-master.mp3');
  assert.equal(derive.ia_file_low, 'bayan-master_64kb.mp3');
  assert.equal(derive.duration_sec, 1930);
  assert.equal(derive.derived_ready, true);
});

// 4. Library Routes Validation & Privilege Escalation Defense
await test('Preferences patch strips role/verified_scholar_id escalation attempts', () => {
  const attack = validatePreferencesPatch({
    role: 'admin',
    verified_scholar_id: '11111111-1111-4111-8111-111111111111',
  });
  assert.equal(attack.ok, false);

  const mixed = validatePreferencesPatch({
    display_name: 'Zain',
    audio_quality_pref: 'high',
    role: 'admin',
  });
  assert.equal(mixed.ok, true);
  assert.equal(mixed.patch.display_name, 'Zain');
  assert.equal(mixed.patch.audio_quality_pref, 'high');
  assert.equal('role' in mixed.patch, false);
  assert.equal('verified_scholar_id' in mixed.patch, false);
});

await test('Playback state validator validates UUIDs, ayah_key, exact ms, and cursor pagination', () => {
  const valid = validatePlaybackStatePayload({
    track_id: '11111111-1111-4111-8111-111111111111',
    position_ms: 145230,
    ayah_key: '18:10',
    queue_ids: ['11111111-1111-4111-8111-111111111111', 'not-a-uuid'],
    is_playing: true,
    playback_rate: 1.25,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.record.position_ms, 145230);
  assert.equal(valid.record.ayah_key, '18:10');
  assert.deepEqual(valid.record.queue_ids, ['11111111-1111-4111-8111-111111111111']);

  const badAyah = validatePlaybackStatePayload({ ayah_key: 'invalid' });
  assert.equal(badAyah.ok, false);

  assert.equal(parsePageLimit('500', 25, 100), 100);
  assert.equal(decodeCursor('2026-12-06T07:00:00Z'), '2026-12-06T07:00:00Z');
  assert.equal(decodeCursor('DROP TABLE tracks;'), null);
});

// 5. SQL Migration & Wiring Verification
await test('Phase 0 SQL migration is idempotent and enables strict RLS + cascade delete RPC', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261206_00_phase0_foundation.sql'),
    'utf8'
  );
  for (const tbl of [
    'user_profiles',
    'user_saved_tracks',
    'user_followed_scholars',
    'user_playlists',
    'playlist_tracks',
    'user_playback_state',
    'content_reports',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS public.${tbl}`), `Missing table ${tbl}`);
    assert.ok(
      sql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`),
      `Missing RLS on ${tbl}`
    );
  }
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.delete_user_account_cascade'));
  assert.ok(sql.includes('idx_tracks_audio_sha256_unique'));
});

await test('Worker index.js and Lamhat primary nav / prewarm / handoff wiring are in place', () => {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker/index.js'), 'utf8');
  assert.ok(workerSrc.includes('handleStreamV1'));
  assert.ok(workerSrc.includes('handleCreatorUpload'));
  assert.ok(workerSrc.includes('handleCreatorSyncDerive'));
  assert.ok(workerSrc.includes('handleLibraryV1Route'));
  assert.ok(workerSrc.includes('handleV1Preflight'));

  const sidebarSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/encore/LeftLibrarySidebar.tsx'),
    'utf8'
  );
  assert.ok(sidebarSrc.includes("onNavigate('/lamhat')"));

  const shellSrc = fs.readFileSync(path.join(ROOT, 'src/components/AppShell.tsx'), 'utf8');
  assert.ok(shellSrc.includes('prewarmLamhatFirstClip'));
  assert.ok(shellSrc.includes('hideMobileMini={router.route.name === \'lamhat\'}'));
  assert.ok(shellSrc.includes('lamhatSavedMainRef'));
});

console.log(`\nALL ${passed} PHASE 0 & LAMHAT HANDOFF CHECKS PASSED.`);
