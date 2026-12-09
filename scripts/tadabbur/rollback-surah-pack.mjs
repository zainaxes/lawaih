#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Phase 1 Forward-Sequence Rollback & Urgent Withdrawal CLI
 *
 * - Rollback NEVER downgrades release_sequence (which clients would reject as replay).
 *   Instead, it issues a NEW signed release (release_sequence + 1) referencing the
 *   still-approved older immutable objects.
 * - Urgent withdrawal adds affected revision_ids to withdrawn_revision_ids in a new
 *   signed release so online surfaces invalidate immediately and offline clients
 *   quarantine affected local revisions on their next successful check.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signManifestPayload, sha256Hex } from './build-surah-pack.mjs';

export function rollbackToEarlierRelease({
  outRoot,
  targetReleaseSequence,
  keyPair,
  additionalWithdrawnRevisionIds = [],
  reason = 'rollback_to_prior_approved_payload',
}) {
  const packsRoot = path.join(outRoot, 'tadabbur', 'packs');
  const releasesDir = path.join(packsRoot, 'releases');
  const activePointerPath = path.join(packsRoot, 'active-release.json');

  if (!fs.existsSync(activePointerPath)) {
    throw new Error('NO_ACTIVE_RELEASE_POINTER');
  }
  const activePtr = JSON.parse(fs.readFileSync(activePointerPath, 'utf8'));
  const currentSeq = activePtr.release_sequence;

  const targetPath = path.join(releasesDir, `release-${targetReleaseSequence}.manifest.json`);
  if (!fs.existsSync(targetPath)) {
    throw new Error(`TARGET_RELEASE_NOT_FOUND: release-${targetReleaseSequence}`);
  }
  const targetManifest = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
  const currentManifest = JSON.parse(
    fs.readFileSync(path.join(releasesDir, `release-${currentSeq}.manifest.json`), 'utf8')
  );

  // Verify all referenced immutable objects still exist and match their wire_sha256
  for (const obj of targetManifest.objects) {
    const absObj = path.join(outRoot, obj.object_path);
    if (!fs.existsSync(absObj)) {
      throw new Error(`ROLLBACK_OBJECT_MISSING: ${obj.object_path}`);
    }
    const actualSha = sha256Hex(fs.readFileSync(absObj));
    if (actualSha !== obj.wire_sha256) {
      throw new Error(`ROLLBACK_OBJECT_TAMPERED: ${obj.object_path}`);
    }
  }

  const nextSeq = currentSeq + 1;
  const mergedWithdrawn = Array.from(
    new Set([
      ...(currentManifest.withdrawn_revision_ids || []),
      ...(targetManifest.withdrawn_revision_ids || []),
      ...additionalWithdrawnRevisionIds,
    ])
  ).sort();

  const { signature, signature_alg, signature_scope, ...baseTarget } = targetManifest;
  void signature;
  void signature_alg;
  void signature_scope;

  const unsignedRollbackManifest = {
    ...baseTarget,
    release_sequence: nextSeq,
    rollback_from_sequence: currentSeq,
    rollback_target_sequence: targetReleaseSequence,
    rollback_reason: reason,
    key_id: keyPair.key_id,
    withdrawn_revision_ids: mergedWithdrawn,
    issued_at: new Date().toISOString(),
  };

  const signedRollback = signManifestPayload(unsignedRollbackManifest, keyPair.private_key_pem);
  const nextManifestPath = path.join(releasesDir, `release-${nextSeq}.manifest.json`);
  fs.writeFileSync(nextManifestPath, JSON.stringify(signedRollback, null, 2), 'utf8');

  const tmpPtr = path.join(packsRoot, `active-release.rollback.${process.pid}.tmp.json`);
  fs.writeFileSync(
    tmpPtr,
    JSON.stringify(
      {
        release_sequence: nextSeq,
        manifest_path: `tadabbur/packs/releases/release-${nextSeq}.manifest.json`,
        manifest_sha256: sha256Hex(fs.readFileSync(nextManifestPath)),
        activated_at: new Date().toISOString(),
        rollback_target_sequence: targetReleaseSequence,
      },
      null,
      2
    ),
    'utf8'
  );
  fs.renameSync(tmpPtr, activePointerPath);

  return {
    release_sequence: nextSeq,
    manifest: signedRollback,
    manifest_path: nextManifestPath,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify({ tool: 'rollback-surah-pack', status: 'READY' }, null, 2));
}
