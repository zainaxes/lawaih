#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Phase 1 Verified Corpus Backup & Clean Restore Verifier
 *
 * - Exports rights records, review history, signed manifests, and restorable permitted content
 * - Strictly excludes personal user data (notes, bookmarks, folders, emails) and signing private keys
 * - Restores into a clean disposable directory and verifies digests, rights, and withdrawals
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256Hex, verifyManifestSignature } from './build-surah-pack.mjs';

const FORBIDDEN_SECRET_PATTERNS = [
  /BEGIN [A-Z ]*PRIVATE KEY/,
  /private_key_pem/i,
  /SUPABASE_SERVICE_ROLE_KEY/,
  /GROQ_API_KEY/,
];

const FORBIDDEN_PERSONAL_KEYS = new Set([
  'notes',
  'user_notes',
  'bookmarks',
  'folders',
  'private_study_data',
  'user_email',
  'email',
]);

function assertNoPrivateOrSecretLeak(obj, trail = 'root') {
  if (typeof obj === 'string') {
    for (const re of FORBIDDEN_SECRET_PATTERNS) {
      if (re.test(obj)) {
        throw new Error(`BACKUP_SECRET_LEAK_BLOCKED at ${trail}`);
      }
    }
    return;
  }
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => assertNoPrivateOrSecretLeak(v, `${trail}[${i}]`));
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_PERSONAL_KEYS.has(k)) {
      throw new Error(`BACKUP_PERSONAL_DATA_BLOCKED at ${trail}.${k}`);
    }
    assertNoPrivateOrSecretLeak(v, `${trail}.${k}`);
  }
}

export function exportVerifiedCorpusBackup({
  packsOutRoot,
  backupOutDir,
  rightsRecords,
  reviewHistory,
  permitContentExport = true,
}) {
  const packsRoot = path.join(packsOutRoot, 'tadabbur', 'packs');
  const activePtrPath = path.join(packsRoot, 'active-release.json');
  if (!fs.existsSync(activePtrPath)) {
    throw new Error('NO_ACTIVE_RELEASE_TO_BACKUP');
  }
  const activePtr = JSON.parse(fs.readFileSync(activePtrPath, 'utf8'));
  const activeManifestPath = path.join(packsOutRoot, activePtr.manifest_path);
  const activeManifest = JSON.parse(fs.readFileSync(activeManifestPath, 'utf8'));

  // Sanitize rights & review history and ensure zero secrets or personal data
  assertNoPrivateOrSecretLeak(rightsRecords, 'rightsRecords');
  assertNoPrivateOrSecretLeak(reviewHistory, 'reviewHistory');
  assertNoPrivateOrSecretLeak(activeManifest, 'activeManifest');

  fs.mkdirSync(backupOutDir, { recursive: true });
  const objectsBackupDir = path.join(backupOutDir, 'objects');
  fs.mkdirSync(objectsBackupDir, { recursive: true });

  const exportedObjects = [];
  if (permitContentExport) {
    for (const obj of activeManifest.objects) {
      const src = path.join(packsOutRoot, obj.object_path);
      const buf = fs.readFileSync(src);
      const digest = sha256Hex(buf);
      if (digest !== obj.wire_sha256) {
        throw new Error(`BACKUP_SOURCE_CORRUPT: ${obj.pack_id}`);
      }
      fs.writeFileSync(path.join(objectsBackupDir, digest), buf);
      exportedObjects.push({
        pack_id: obj.pack_id,
        wire_sha256: digest,
        decoded_sha256: obj.decoded_sha256,
        wire_bytes: buf.byteLength,
      });
    }
  }

  const bundle = {
    backup_schema: 'tadabbur-corpus-backup/v1',
    created_at: new Date().toISOString(),
    contains_personal_data: false,
    contains_signing_secrets: false,
    active_release_sequence: activeManifest.release_sequence,
    withdrawn_revision_ids: activeManifest.withdrawn_revision_ids || [],
    rights_records: rightsRecords,
    review_history: reviewHistory,
    active_manifest: activeManifest,
    exported_objects: exportedObjects,
  };

  const bundleText = JSON.stringify(bundle, null, 2);
  assertNoPrivateOrSecretLeak(bundleText, 'bundleText');
  const bundlePath = path.join(backupOutDir, 'corpus-backup.json');
  fs.writeFileSync(bundlePath, bundleText, 'utf8');

  const checksums = {
    bundle_sha256: sha256Hex(Buffer.from(bundleText, 'utf8')),
    object_count: exportedObjects.length,
  };
  fs.writeFileSync(path.join(backupOutDir, 'backup-checksums.json'), JSON.stringify(checksums, null, 2), 'utf8');

  return {
    bundle_path: bundlePath,
    checksums,
    bundle,
  };
}

export function restoreAndVerifyBackup({
  backupDir,
  restoreTargetRoot,
  pinnedPublicKeyPem,
  expectedRightsCount,
  expectedWithdrawals = [],
}) {
  const bundlePath = path.join(backupDir, 'corpus-backup.json');
  const checksumPath = path.join(backupDir, 'backup-checksums.json');
  const bundleRaw = fs.readFileSync(bundlePath);
  const checksums = JSON.parse(fs.readFileSync(checksumPath, 'utf8'));

  if (sha256Hex(bundleRaw) !== checksums.bundle_sha256) {
    throw new Error('RESTORE_BUNDLE_CHECKSUM_MISMATCH');
  }

  const bundle = JSON.parse(bundleRaw.toString('utf8'));
  assertNoPrivateOrSecretLeak(bundle, 'restoredBundle');

  // Verify manifest signature against pinned public key
  const sigRes = verifyManifestSignature(bundle.active_manifest, pinnedPublicKeyPem);
  if (!sigRes.ok) {
    throw new Error(`RESTORE_SIGNATURE_INVALID: ${sigRes.code}`);
  }

  // Restore into clean disposable target root
  const restoredPacksRoot = path.join(restoreTargetRoot, 'tadabbur', 'packs');
  const restoredObjectsDir = path.join(restoredPacksRoot, 'objects');
  const restoredReleasesDir = path.join(restoredPacksRoot, 'releases');
  fs.mkdirSync(restoredObjectsDir, { recursive: true });
  fs.mkdirSync(restoredReleasesDir, { recursive: true });

  for (const obj of bundle.exported_objects) {
    const src = path.join(backupDir, 'objects', obj.wire_sha256);
    const buf = fs.readFileSync(src);
    if (sha256Hex(buf) !== obj.wire_sha256) {
      throw new Error(`RESTORE_OBJECT_DIGEST_MISMATCH: ${obj.pack_id}`);
    }
    fs.writeFileSync(path.join(restoredObjectsDir, obj.wire_sha256), buf);
  }

  const relSeq = bundle.active_manifest.release_sequence;
  const manifestRelPath = `tadabbur/packs/releases/release-${relSeq}.manifest.json`;
  const manifestAbsPath = path.join(restoreTargetRoot, manifestRelPath);
  fs.writeFileSync(manifestAbsPath, JSON.stringify(bundle.active_manifest, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(restoredPacksRoot, 'active-release.json'),
    JSON.stringify(
      {
        release_sequence: relSeq,
        manifest_path: manifestRelPath,
        manifest_sha256: sha256Hex(fs.readFileSync(manifestAbsPath)),
        restored_at: new Date().toISOString(),
      },
      null,
      2
    ),
    'utf8'
  );

  // Compare rights and withdrawals
  if (typeof expectedRightsCount === 'number' && bundle.rights_records.length !== expectedRightsCount) {
    throw new Error(`RESTORE_RIGHTS_COUNT_MISMATCH: ${bundle.rights_records.length} != ${expectedRightsCount}`);
  }
  const actualWithdrawals = [...(bundle.withdrawn_revision_ids || [])].sort();
  const wantWithdrawals = [...expectedWithdrawals].sort();
  if (JSON.stringify(actualWithdrawals) !== JSON.stringify(wantWithdrawals)) {
    throw new Error('RESTORE_WITHDRAWAL_SET_MISMATCH');
  }

  return {
    ok: true,
    restored_release_sequence: relSeq,
    restored_object_count: bundle.exported_objects.length,
    rights_count: bundle.rights_records.length,
    withdrawn_revision_ids: actualWithdrawals,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify({ tool: 'backup-verified-corpus', status: 'READY' }, null, 2));
}
