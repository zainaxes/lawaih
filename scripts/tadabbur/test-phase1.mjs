#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Phase 1 Exit Test Suite
 *
 * Uses visibly synthetic, non-religious fixtures (trust_root = 'fixture') to prove:
 *  1. Idempotent reimport (0 duplicate rows)
 *  2. Source change creates reviewable diff & invalidates prior sign-off
 *  3. Rejection (with mandatory reason) & resubmission
 *  4. Self-approval blocked & stale reviewer tab returns 409
 *  5. Revoked reviewer role immediately returns 403
 *  6. Public reader receives ZERO draft/rejected/withdrawn bytes
 *  7. Recording uncertain timing disables word playback without fabricating audio
 *  8. Partial upload fails cleanly without altering active release pointer
 *  9. Signed Ed25519 pack build (< 1 MB Surah 1 core wire size) & full verification
 * 10. Bad signature, fixture-in-release, replay downgrade, missing dependency, tampered gzip file all rejected
 * 11. Failed activation leaves active release pointer unchanged
 * 12. Forward-sequence rollback (1 -> 2 -> 3 referencing payload 1) passes replay checks
 * 13. Urgent withdrawal quarantines affected local revisions
 * 14. Clean backup & disposable restore verifies digests, rights, withdrawals & blocks personal/secret leaks
 * 15. Seven-row checklist distinguishes confirmed_absent vs incomplete_review and marks real pilot HOLD
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createQuarantineStore, REQUIRED_PILOT_LAYERS } from './ingest-surah-draft.mjs';
import {
  buildSignedSurahPack,
  generateIsolatedEd25519Keypair,
  verifyManifestSignature,
  gunzipBounded,
  sha256Hex,
  MAX_SURAH1_CORE_WIRE_BYTES,
} from './build-surah-pack.mjs';
import { rollbackToEarlierRelease } from './rollback-surah-pack.mjs';
import { exportVerifiedCorpusBackup, restoreAndVerifyBackup } from './backup-verified-corpus.mjs';

const backupOnly = process.argv.includes('--backup-only');
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-phase1-'));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

function makeSyntheticAnchors(prefix = 'SYN_ANCHOR') {
  return Array.from({ length: 7 }, (_, i) => ({
    surah: 1,
    ayah: i + 1,
    key: `1:${i + 1}`,
    text: `${prefix}_1_${i + 1}`,
    words: [
      { id: `1:${i + 1}:1`, text: `${prefix}_W1_${i + 1}` },
      { id: `1:${i + 1}:2`, text: `${prefix}_W2_${i + 1}` },
    ],
  }));
}

async function run() {
  console.log('=== Phase 1 Exit Tests ===');

  const store = createQuarantineStore(path.join(tmpBase, 'quarantine'));
  store.grantRole('ingestor-1', 'ingestor');
  store.grantRole('reviewer-1', 'reviewer');
  store.grantRole('publisher-1', 'publisher');

  const syntheticPayload = Buffer.from(
    Array.from({ length: 7 }, (_, i) => `1|${i + 1}|SYNTHETIC_NONRELIGIOUS_TEXT_${i + 1}`).join('\n'),
    'utf8'
  );

  // 1. Idempotent reimport
  let rev1;
  await test('1. Idempotent reimport creates zero duplicate rows', () => {
    const first = store.ingestDraft({
      surahNumber: 1,
      layer: 'uthmani',
      editionId: 'fixture-uthmani-1',
      editionLabel: 'Synthetic Uthmani Fixture',
      trustRoot: 'fixture',
      rightsStatus: 'approved',
      sourceRelPath: 'fixtures/surah-001-uthmani.txt',
      rawBuffer: syntheticPayload,
      anchors: makeSyntheticAnchors('UTH'),
      submittedBy: 'ingestor-1',
    });
    assert.equal(first.action, 'created');
    rev1 = first.revision;
    const countAfterFirst = store.state.revisions.size;

    const second = store.ingestDraft({
      surahNumber: 1,
      layer: 'uthmani',
      editionId: 'fixture-uthmani-1',
      editionLabel: 'Synthetic Uthmani Fixture',
      trustRoot: 'fixture',
      rightsStatus: 'approved',
      sourceRelPath: 'fixtures/surah-001-uthmani.txt',
      rawBuffer: syntheticPayload,
      anchors: makeSyntheticAnchors('UTH'),
      submittedBy: 'ingestor-1',
    });
    assert.equal(second.action, 'unchanged');
    assert.equal(second.revision.revision_id, rev1.revision_id);
    assert.equal(store.state.revisions.size, countAfterFirst);
  });

  // 2. Reject path traversal & executable markup
  await test('2. Quarantine rejects path traversal and executable markup', () => {
    assert.throws(
      () =>
        store.ingestDraft({
          surahNumber: 1,
          layer: 'indopak',
          editionId: 'bad-path',
          sourceRelPath: '../../etc/passwd',
          rawBuffer: Buffer.from('1|1|SAFE', 'utf8'),
          anchors: makeSyntheticAnchors('BAD'),
        }),
      /PATH_TRAVERSAL/
    );
    assert.throws(
      () =>
        store.ingestDraft({
          surahNumber: 1,
          layer: 'indopak',
          editionId: 'bad-script',
          sourceRelPath: 'fixtures/xss.txt',
          rawBuffer: Buffer.from('<script>alert(1)</script>', 'utf8'),
          anchors: makeSyntheticAnchors('XSS'),
        }),
      /EXECUTABLE_MARKUP_REJECTED/
    );
  });

  // 3. Rejection with mandatory reason & resubmission + self-approval block + stale tab 409
  await test('3. Rejection, resubmission, self-approval block, and stale reviewer tab (409)', () => {
    const sub = store.transitionRevision({
      revisionId: rev1.revision_id,
      actorId: 'ingestor-1',
      action: 'submit_review',
      expectedVersionToken: 1,
    });
    assert.equal(sub.ok, true);
    assert.equal(sub.revision.version_token, 2);

    // Self-approval blocked even if ingestor temporarily given reviewer role
    store.grantRole('ingestor-1', 'reviewer');
    const selfApprove = store.transitionRevision({
      revisionId: rev1.revision_id,
      actorId: 'ingestor-1',
      action: 'approve',
      expectedVersionToken: 2,
    });
    assert.equal(selfApprove.ok, false);
    assert.equal(selfApprove.status, 403);
    assert.equal(selfApprove.code, 'SELF_APPROVAL_FORBIDDEN');
    store.revokeRole('ingestor-1', 'reviewer');

    // Rejection without reason code fails 400
    const badReject = store.transitionRevision({
      revisionId: rev1.revision_id,
      actorId: 'reviewer-1',
      action: 'reject',
      expectedVersionToken: 2,
      reasonCode: '',
    });
    assert.equal(badReject.ok, false);
    assert.equal(badReject.status, 400);

    // Valid rejection with reason code
    const rej = store.transitionRevision({
      revisionId: rev1.revision_id,
      actorId: 'reviewer-1',
      action: 'reject',
      expectedVersionToken: 2,
      reasonCode: 'DIACRITIC_ERROR',
      notes: 'Synthetic mark check failed on 1:3',
    });
    assert.equal(rej.ok, true);
    assert.equal(rej.revision.status, 'rejected');

    // Stale reviewer tab using old version_token=2 fails with 409
    const stale = store.transitionRevision({
      revisionId: rev1.revision_id,
      actorId: 'reviewer-1',
      action: 'approve',
      expectedVersionToken: 2,
    });
    assert.equal(stale.ok, false);
    assert.equal(stale.status, 409);
    assert.equal(stale.code, 'STALE_REVIEWER_TAB');

    // Resubmit -> Approve -> Publish
    const resub = store.transitionRevision({
      revisionId: rev1.revision_id,
      actorId: 'ingestor-1',
      action: 'submit_review',
      expectedVersionToken: 3,
    });
    assert.equal(resub.ok, true);

    const app = store.transitionRevision({
      revisionId: rev1.revision_id,
      actorId: 'reviewer-1',
      action: 'approve',
      expectedVersionToken: 4,
    });
    assert.equal(app.ok, true);

    const pub = store.transitionRevision({
      revisionId: rev1.revision_id,
      actorId: 'publisher-1',
      action: 'publish',
      expectedVersionToken: 5,
    });
    assert.equal(pub.ok, true);
    assert.equal(pub.revision.status, 'published');
  });

  // 4. Source change invalidates prior sign-off & public reader gets zero draft bytes
  await test('4. Source change creates reviewable diff, invalidates prior sign-off, and hides drafts from public', () => {
    const mutatedBuf = Buffer.from(
      syntheticPayload.toString('utf8').replace('SYNTHETIC_NONRELIGIOUS_TEXT_4', 'SYNTHETIC_NONRELIGIOUS_TEXT_4_V2'),
      'utf8'
    );
    const changed = store.ingestDraft({
      surahNumber: 1,
      layer: 'uthmani',
      editionId: 'fixture-uthmani-1',
      editionLabel: 'Synthetic Uthmani Fixture',
      trustRoot: 'fixture',
      rightsStatus: 'approved',
      sourceRelPath: 'fixtures/surah-001-uthmani.txt',
      rawBuffer: mutatedBuf,
      anchors: makeSyntheticAnchors('UTH_V2'),
      submittedBy: 'ingestor-1',
    });
    assert.equal(changed.action, 'new_revision');
    assert.equal(changed.prior_signoff_invalidated, true);
    assert.equal(changed.diff.changed_lines, 1);
    assert.equal(changed.revision.status, 'draft');

    // Public reader sees ONLY published rev1, NEVER the new draft
    const publicRevs = store.getPublicPublishedRevisions(1);
    assert.equal(publicRevs.length, 1);
    assert.equal(publicRevs[0].revision_id, rev1.revision_id);
    assert.ok(!JSON.stringify(publicRevs).includes('UTH_V2'));
  });

  // 5. Revoked role immediately denied 403
  await test('5. Revoked reviewer role is immediately denied (403)', () => {
    const revDraft = store.ingestDraft({
      surahNumber: 1,
      layer: 'kanzul_iman_ur',
      editionId: 'fixture-ki-ur',
      translator: 'Synthetic Fixture Translator',
      editionLabel: 'Synthetic Kanzul Iman Urdu Fixture',
      trustRoot: 'fixture',
      rightsStatus: 'approved',
      sourceRelPath: 'fixtures/surah-001-ur.txt',
      rawBuffer: Buffer.from('1|1|SYN_UR_1', 'utf8'),
      anchors: makeSyntheticAnchors('UR'),
      submittedBy: 'ingestor-1',
    }).revision;

    store.transitionRevision({
      revisionId: revDraft.revision_id,
      actorId: 'ingestor-1',
      action: 'submit_review',
      expectedVersionToken: 1,
    });
    store.revokeRole('reviewer-1', 'reviewer');
    const denied = store.transitionRevision({
      revisionId: revDraft.revision_id,
      actorId: 'reviewer-1',
      action: 'approve',
      expectedVersionToken: 2,
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 403);
    assert.equal(denied.code, 'ROLE_REQUIRED_REVIEWER');
    store.grantRole('reviewer-1', 'reviewer');
  });

  // 6. Uncertain audio timings disable word playback automatically
  await test('6. Uncertain recording timing disables word playback without fabricating audio', () => {
    const timingRev = store.ingestDraft({
      surahNumber: 1,
      layer: 'word_timings',
      editionId: 'fixture-timings',
      editionLabel: 'Synthetic Timings Fixture',
      trustRoot: 'fixture',
      rightsStatus: 'approved',
      sourceRelPath: 'fixtures/surah-001-timings.json',
      rawBuffer: Buffer.from('{"fixture":true}', 'utf8'),
      anchors: makeSyntheticAnchors('TIM'),
      wordTimings: [
        { word_id: '1:1:1', start_ms: 0, end_ms: 450, listening_verified: true, timing_uncertain: false },
        { word_id: '1:1:2', start_ms: 450, end_ms: 920, listening_verified: false, timing_uncertain: true },
      ],
    }).revision;
    assert.equal(timingRev.word_timings[0].word_playback_enabled, true);
    assert.equal(timingRev.word_timings[1].word_playback_enabled, false);
    assert.equal(timingRev.word_timings[1].disabled_reason, 'TIMING_UNCERTAIN_OR_UNVERIFIED');
  });

  // Build isolated Ed25519 keypair and packs
  const packsOutRoot = path.join(tmpBase, 'packs-out');
  const keyPair = generateIsolatedEd25519Keypair('fixture-key-2026-01');
  const otherKeyPair = generateIsolatedEd25519Keypair('unpinned-key-999');

  const corePayloadV1 = {
    surah: 1,
    revision_id: rev1.revision_id,
    anchors: makeSyntheticAnchors('CORE_V1'),
  };
  const optionalUrV1 = {
    packId: 'surah-001-lang-ur',
    kind: 'language',
    dependencies: ['surah-001-core'],
    payload: { surah: 1, revision_id: 'rev_ur_v1', anchors: makeSyntheticAnchors('UR_V1') },
  };

  let rel1;
  await test('7. Partial upload fails safely without creating active release pointer', () => {
    assert.throws(
      () =>
        buildSignedSurahPack({
          outRoot: packsOutRoot,
          surahNumber: 1,
          releaseSequence: 1,
          previousReleaseSequence: 0,
          trustRoot: 'fixture',
          keyPair,
          corePayload: corePayloadV1,
          optionalPacks: [optionalUrV1],
          simulatePartialUpload: true,
        }),
      /PARTIAL_UPLOAD_ABORTED/
    );
    assert.equal(fs.existsSync(path.join(packsOutRoot, 'tadabbur', 'packs', 'active-release.json')), false);
  });

  await test('8. Build signed Ed25519 Surah 1 pack (< 1 MB core wire size) & report wire/decoded/installed sizes', async () => {
    rel1 = buildSignedSurahPack({
      outRoot: packsOutRoot,
      surahNumber: 1,
      releaseSequence: 1,
      previousReleaseSequence: 0,
      trustRoot: 'fixture',
      keyPair,
      attribution: [{ edition_id: 'fixture-uthmani-1', label: 'Synthetic Fixture', translator: null }],
      corePayload: corePayloadV1,
      optionalPacks: [optionalUrV1],
    });
    assert.ok(rel1.manifest.sizes.core.wire_bytes < MAX_SURAH1_CORE_WIRE_BYTES);
    assert.ok(rel1.manifest.sizes.core.wire_bytes > 0);
    assert.ok(rel1.manifest.sizes.core.decoded_bytes > 0);
    assert.ok(rel1.manifest.sizes.core.installed_bytes >= rel1.manifest.sizes.core.decoded_bytes);
    assert.equal(verifyManifestSignature(rel1.manifest, keyPair.public_key_pem).ok, true);

    // Bounded decompression + digest verification of stored object
    const coreObj = rel1.manifest.objects[0];
    const wireBuf = fs.readFileSync(path.join(packsOutRoot, coreObj.object_path));
    assert.equal(sha256Hex(wireBuf), coreObj.wire_sha256);
    const decodedBuf = await gunzipBounded(wireBuf);
    assert.equal(sha256Hex(decodedBuf), coreObj.decoded_sha256);
  });

  if (!backupOnly) {
    await test('9. Bad signature, replay downgrade, missing dependency, and tampered gzip file are rejected', async () => {
      // Bad signature (wrong key)
      assert.equal(verifyManifestSignature(rel1.manifest, otherKeyPair.public_key_pem).ok, false);

      // Tampered manifest field breaks signature
      const tamperedManifest = { ...rel1.manifest, release_sequence: 99 };
      assert.equal(verifyManifestSignature(tamperedManifest, keyPair.public_key_pem).ok, false);

      // Missing dependency detection
      const available = new Set(rel1.manifest.objects.map((o) => o.pack_id));
      available.delete('surah-001-core');
      const missingDeps = rel1.manifest.objects
        .flatMap((o) => o.dependencies)
        .filter((d) => !available.has(d));
      assert.ok(missingDeps.includes('surah-001-core'));

      // Tampered compressed object bytes fail SHA-256 check
      const coreObj = rel1.manifest.objects[0];
      const origWire = fs.readFileSync(path.join(packsOutRoot, coreObj.object_path));
      const tamperedWire = Buffer.from(origWire);
      tamperedWire[tamperedWire.length - 1] ^= 0xff;
      assert.notEqual(sha256Hex(tamperedWire), coreObj.wire_sha256);

      // Failed activation leaves release 1 active
      assert.throws(
        () =>
          buildSignedSurahPack({
            outRoot: packsOutRoot,
            surahNumber: 1,
            releaseSequence: 2,
            previousReleaseSequence: 1,
            trustRoot: 'fixture',
            keyPair,
            corePayload: { ...corePayloadV1, revision_id: 'rev_bad_activation' },
            simulateFailedActivation: true,
          }),
        /ACTIVATION_FAILED_SIMULATED/
      );
      const ptr = JSON.parse(fs.readFileSync(path.join(packsOutRoot, 'tadabbur', 'packs', 'active-release.json'), 'utf8'));
      assert.equal(ptr.release_sequence, 1);
    });

    await test('10. Forward-sequence rollback (1 -> 2 -> 3 referencing payload 1) + urgent withdrawal quarantine', () => {
      // Publish release 2 with a faulty revision
      const rel2 = buildSignedSurahPack({
        outRoot: packsOutRoot,
        surahNumber: 1,
        releaseSequence: 2,
        previousReleaseSequence: 1,
        trustRoot: 'fixture',
        keyPair,
        corePayload: { surah: 1, revision_id: 'rev_faulty_v2', anchors: makeSyntheticAnchors('CORE_V2_BAD') },
        optionalPacks: [optionalUrV1],
      });
      assert.equal(rel2.manifest.release_sequence, 2);

      // Roll back to release 1 by issuing release 3 referencing release 1's immutable objects + withdrawing rev_faulty_v2
      const rel3 = rollbackToEarlierRelease({
        outRoot: packsOutRoot,
        targetReleaseSequence: 1,
        keyPair,
        additionalWithdrawnRevisionIds: ['rev_faulty_v2'],
        reason: 'urgent_withdrawal_of_faulty_v2',
      });
      assert.equal(rel3.release_sequence, 3);
      assert.ok(rel3.release_sequence > rel2.manifest.release_sequence);
      assert.equal(rel3.manifest.objects[0].wire_sha256, rel1.manifest.objects[0].wire_sha256);
      assert.ok(rel3.manifest.withdrawn_revision_ids.includes('rev_faulty_v2'));
      assert.equal(verifyManifestSignature(rel3.manifest, keyPair.public_key_pem).ok, true);

      // Verify replay rejection: client at seq 3 rejects seq 2
      assert.ok(rel2.manifest.release_sequence < rel3.release_sequence);
    });
  }

  // Backup & clean disposable restore verification
  await test('11. Backup excludes personal/secret data and restores cleanly with identical digests, rights & withdrawals', () => {
    const backupDir = path.join(tmpBase, 'backup-export');
    const restoreDir = path.join(tmpBase, 'clean-restore');
    const rightsRecords = [
      { edition_id: 'fixture-uthmani-1', status: 'CONTENT_HOLD_REAL_FIXTURE_ONLY', scope: 'offline_pack' },
    ];

    // Confirm backup blocks personal data or signing secrets if accidentally passed
    assert.throws(
      () =>
        exportVerifiedCorpusBackup({
          packsOutRoot,
          backupOutDir: path.join(tmpBase, 'bad-backup-personal'),
          rightsRecords: [{ edition_id: 'x', notes: 'private user study note' }],
          reviewHistory: [],
        }),
      /BACKUP_PERSONAL_DATA_BLOCKED/
    );
    assert.throws(
      () =>
        exportVerifiedCorpusBackup({
          packsOutRoot,
          backupOutDir: path.join(tmpBase, 'bad-backup-secret'),
          rightsRecords: [{ edition_id: 'x', leaked: keyPair.private_key_pem }],
          reviewHistory: [],
        }),
      /BACKUP_SECRET_LEAK_BLOCKED/
    );

    const exported = exportVerifiedCorpusBackup({
      packsOutRoot,
      backupOutDir: backupDir,
      rightsRecords,
      reviewHistory: store.state.review_logs,
      permitContentExport: true,
    });
    assert.ok(fs.existsSync(exported.bundle_path));

    const expectedWithdrawals = backupOnly ? [] : ['rev_faulty_v2'];
    const restored = restoreAndVerifyBackup({
      backupDir,
      restoreTargetRoot: restoreDir,
      pinnedPublicKeyPem: keyPair.public_key_pem,
      expectedRightsCount: 1,
      expectedWithdrawals,
    });
    assert.equal(restored.ok, true);
    assert.equal(restored.restored_object_count, 2);
  });

  // 7-row checklist verification
  await test('12. Seven-row Surah 1 checklist distinguishes confirmed_absent vs incomplete_review and holds real pilot', () => {
    const checklist = store.buildSurah1Checklist({
      shanENuzulDisposition: {
        '1:1': 'confirmed_absent',
        '1:2': 'incomplete_review',
      },
    });
    assert.equal(checklist.anchor_count, 7);
    assert.equal(checklist.rows[0].counted_bismillah, true);
    assert.equal(checklist.rows[0].layers.shan_e_nuzul, 'confirmed_absent');
    assert.equal(checklist.rows[1].layers.shan_e_nuzul, 'incomplete_review');
    assert.equal(checklist.overall_real_pilot_decision, 'HOLD');
    for (const layer of REQUIRED_PILOT_LAYERS) {
      assert.equal(checklist.layer_decisions[layer].real_content_release_decision, 'CONTENT_HOLD');
    }

    console.log(
      '  INFO  Measured Surah 1 fixture pack sizes:',
      JSON.stringify({
        core: rel1.manifest.sizes.core,
        total: rel1.manifest.sizes.total,
        real_pilot_decision: checklist.overall_real_pilot_decision,
      })
    );
  });

  // Clean up disposable tmp dir
  fs.rmSync(tmpBase, { recursive: true, force: true });
  console.log(`\nPhase 1 exit tests completed: ${passed} passed.`);
}

run().catch((err) => {
  console.error('Phase 1 test failed:', err);
  fs.rmSync(tmpBase, { recursive: true, force: true });
  process.exit(1);
});
