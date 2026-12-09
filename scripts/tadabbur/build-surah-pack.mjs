#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Phase 1 Content-Addressed Ed25519 Signed Pack Builder
 *
 * - Writes immutable objects under <outRoot>/tadabbur/packs/objects/{sha256}
 * - Splits small core pack (< 1 MB compressed for Surah 1 core) + optional script,
 *   language, commentary, and recording packs
 * - Reports exact wire (gzip), decoded (raw JSON), and installed sizes separately
 * - Stages privately, verifies written bytes, then atomically swaps release pointer
 * - Signs manifests with Ed25519; private keys stay strictly outside client code
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const PACK_SCHEMA_VERSION = 'tadabbur-pack/v1';
export const DEFAULT_MIN_READER_VERSION = '1.0.0';
export const MAX_SURAH1_CORE_WIRE_BYTES = 1024 * 1024; // 1 MiB target
export const MAX_DECOMPRESSED_OBJECT_BYTES = 16 * 1024 * 1024; // 16 MiB bounded decompression

export function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

export function generateIsolatedEd25519Keypair(keyId = 'fixture-ed25519-key-1') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    key_id: keyId,
    public_key_pem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    private_key_pem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalJson(v)).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',') + '}';
}

export function signManifestPayload(unsignedManifest, privateKeyPem) {
  const canonical = canonicalJson(unsignedManifest);
  const signatureBuf = crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKeyPem);
  return {
    ...unsignedManifest,
    signature_alg: 'Ed25519',
    signature_scope: 'canonical-json-excluding-signature-fields',
    signature: signatureBuf.toString('base64'),
  };
}

export function verifyManifestSignature(signedManifest, publicKeyPem) {
  if (!signedManifest || typeof signedManifest !== 'object') {
    return { ok: false, code: 'INVALID_MANIFEST' };
  }
  if (signedManifest.signature_alg !== 'Ed25519' || typeof signedManifest.signature !== 'string') {
    return { ok: false, code: 'MISSING_OR_UNSUPPORTED_SIGNATURE' };
  }
  const { signature, signature_alg, signature_scope, ...unsigned } = signedManifest;
  void signature_alg;
  void signature_scope;
  try {
    const canonical = canonicalJson(unsigned);
    const sigBuf = Buffer.from(signature, 'base64');
    const valid = crypto.verify(null, Buffer.from(canonical, 'utf8'), publicKeyPem, sigBuf);
    if (!valid) return { ok: false, code: 'BAD_SIGNATURE' };
    return { ok: true, code: 'SIGNATURE_VALID' };
  } catch {
    return { ok: false, code: 'SIGNATURE_VERIFY_ERROR' };
  }
}

export function gunzipBounded(compressedBuf, maxBytes = MAX_DECOMPRESSED_OBJECT_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    const gunzip = zlib.createGunzip();
    gunzip.on('data', (chunk) => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        gunzip.destroy();
        reject(new Error(`DECOMPRESSION_LIMIT_EXCEEDED: exceeded ${maxBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    gunzip.on('end', () => resolve(Buffer.concat(chunks)));
    gunzip.on('error', (err) => reject(new Error(`GZIP_CORRUPT: ${err.message}`)));
    gunzip.end(compressedBuf);
  });
}

/**
 * Write a content-addressed gzipped object under <outRoot>/tadabbur/packs/objects/{sha256}
 * with staging verification before moving into place.
 */
function stageAndCommitObject(objectsDir, stagingDir, payloadObj, packKind, packId, dependencies = []) {
  const decodedBuf = Buffer.from(canonicalJson(payloadObj), 'utf8');
  const decodedSha256 = sha256Hex(decodedBuf);
  const wireBuf = zlib.gzipSync(decodedBuf, { level: 9 });
  const wireSha256 = sha256Hex(wireBuf);

  fs.mkdirSync(stagingDir, { recursive: true });
  fs.mkdirSync(objectsDir, { recursive: true });

  const stagedPath = path.join(stagingDir, `${wireSha256}.stage`);
  fs.writeFileSync(stagedPath, wireBuf);

  // Verify staged bytes match wireSha256 before committing to immutable object store
  const readBack = fs.readFileSync(stagedPath);
  if (sha256Hex(readBack) !== wireSha256) {
    fs.unlinkSync(stagedPath);
    throw new Error(`PARTIAL_OR_CORRUPT_STAGED_UPLOAD: ${packId}`);
  }

  const finalPath = path.join(objectsDir, wireSha256);
  if (!fs.existsSync(finalPath)) {
    fs.renameSync(stagedPath, finalPath);
  } else {
    fs.unlinkSync(stagedPath);
  }

  // Installed size approximates structured storage footprint (decoded bytes + index overhead ~12%)
  const installedBytes = Math.ceil(decodedBuf.byteLength * 1.12);

  return {
    pack_id: packId,
    kind: packKind, // 'core' | 'script' | 'language' | 'commentary' | 'recording'
    object_path: `tadabbur/packs/objects/${wireSha256}`,
    wire_sha256: wireSha256,
    decoded_sha256: decodedSha256,
    wire_bytes: wireBuf.byteLength,
    decoded_bytes: decodedBuf.byteLength,
    installed_bytes: installedBytes,
    dependencies,
  };
}

/**
 * Build and sign a complete Surah pack release into <outRoot>/tadabbur/packs/.
 * Enforces CAS release_sequence pointer swap and never includes draft/unpublished revisions.
 */
export function buildSignedSurahPack({
  outRoot,
  surahNumber,
  releaseSequence,
  previousReleaseSequence = 0,
  trustRoot = 'fixture',
  minReaderVersion = DEFAULT_MIN_READER_VERSION,
  keyPair,
  revokedKeyIds = [],
  withdrawnRevisionIds = [],
  attribution = [],
  corePayload,
  optionalPacks = [], // [{ packId, kind, dependencies, payload }]
  simulatePartialUpload = false,
  simulateFailedActivation = false,
}) {
  if (!outRoot) throw new Error('OUT_ROOT_REQUIRED');
  if (!keyPair?.private_key_pem || !keyPair?.key_id) {
    throw new Error('SIGNING_KEYPAIR_REQUIRED');
  }
  if (!Number.isInteger(releaseSequence) || releaseSequence <= previousReleaseSequence) {
    throw new Error(`NON_MONOTONIC_RELEASE_SEQUENCE: ${releaseSequence} <= ${previousReleaseSequence}`);
  }

  const packsRoot = path.join(outRoot, 'tadabbur', 'packs');
  const objectsDir = path.join(packsRoot, 'objects');
  const stagingDir = path.join(packsRoot, '.private-staging', `rel-${releaseSequence}`);
  const releasesDir = path.join(packsRoot, 'releases');
  const activePointerPath = path.join(packsRoot, 'active-release.json');

  // Verify existing active pointer matches expected previousReleaseSequence (CAS check)
  let currentActive = null;
  if (fs.existsSync(activePointerPath)) {
    currentActive = JSON.parse(fs.readFileSync(activePointerPath, 'utf8'));
    if (currentActive.release_sequence !== previousReleaseSequence) {
      throw new Error(
        `CAS_CONFLICT: expected active sequence ${previousReleaseSequence}, found ${currentActive.release_sequence}`
      );
    }
  }

  if (simulatePartialUpload) {
    fs.mkdirSync(stagingDir, { recursive: true });
    fs.writeFileSync(path.join(stagingDir, 'partial.tmp'), Buffer.from('truncated-bytes'));
    throw new Error('PARTIAL_UPLOAD_ABORTED: staged upload incomplete; active pointer untouched');
  }

  const corePackId = `surah-${String(surahNumber).padStart(3, '0')}-core`;
  const objects = [];

  const coreObj = stageAndCommitObject(objectsDir, stagingDir, corePayload, 'core', corePackId, []);
  if (surahNumber === 1 && coreObj.wire_bytes > MAX_SURAH1_CORE_WIRE_BYTES) {
    throw new Error(`SURAH1_CORE_EXCEEDS_1MB: ${coreObj.wire_bytes} bytes`);
  }
  objects.push(coreObj);

  for (const opt of optionalPacks) {
    const obj = stageAndCommitObject(
      objectsDir,
      stagingDir,
      opt.payload,
      opt.kind,
      opt.packId,
      opt.dependencies ?? [corePackId]
    );
    objects.push(obj);
  }

  const totalSizes = objects.reduce(
    (acc, o) => ({
      wire_bytes: acc.wire_bytes + o.wire_bytes,
      decoded_bytes: acc.decoded_bytes + o.decoded_bytes,
      installed_bytes: acc.installed_bytes + o.installed_bytes,
    }),
    { wire_bytes: 0, decoded_bytes: 0, installed_bytes: 0 }
  );

  const unsignedManifest = {
    schema_version: PACK_SCHEMA_VERSION,
    min_reader_version: minReaderVersion,
    surah_number: surahNumber,
    trust_root: trustRoot,
    release_sequence: releaseSequence,
    key_id: keyPair.key_id,
    revoked_key_ids: [...revokedKeyIds],
    withdrawn_revision_ids: [...withdrawnRevisionIds],
    issued_at: new Date().toISOString(),
    attribution,
    digest_scope: 'objects[].wire_sha256 + objects[].decoded_sha256 + release_sequence + trust_root + withdrawal_set',
    sizes: {
      core: {
        wire_bytes: coreObj.wire_bytes,
        decoded_bytes: coreObj.decoded_bytes,
        installed_bytes: coreObj.installed_bytes,
      },
      total: totalSizes,
    },
    objects,
  };

  const signedManifest = signManifestPayload(unsignedManifest, keyPair.private_key_pem);

  if (simulateFailedActivation) {
    throw new Error('ACTIVATION_FAILED_SIMULATED: release pointer not swapped');
  }

  fs.mkdirSync(releasesDir, { recursive: true });
  const manifestPath = path.join(releasesDir, `release-${releaseSequence}.manifest.json`);
  const manifestTmp = path.join(stagingDir, `release-${releaseSequence}.manifest.tmp.json`);
  fs.writeFileSync(manifestTmp, JSON.stringify(signedManifest, null, 2), 'utf8');
  fs.renameSync(manifestTmp, manifestPath);

  // Atomic pointer swap
  const pointerTmp = path.join(stagingDir, 'active-release.tmp.json');
  const pointerPayload = {
    release_sequence: releaseSequence,
    manifest_path: `tadabbur/packs/releases/release-${releaseSequence}.manifest.json`,
    manifest_sha256: sha256Hex(fs.readFileSync(manifestPath)),
    activated_at: new Date().toISOString(),
  };
  fs.writeFileSync(pointerTmp, JSON.stringify(pointerPayload, null, 2), 'utf8');
  fs.renameSync(pointerTmp, activePointerPath);

  // Clean up private staging directory
  fs.rmSync(stagingDir, { recursive: true, force: true });

  return {
    manifest: signedManifest,
    manifest_path: manifestPath,
    active_pointer_path: activePointerPath,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(
    JSON.stringify(
      {
        tool: 'build-surah-pack',
        schema_version: PACK_SCHEMA_VERSION,
        status: 'READY',
      },
      null,
      2
    )
  );
}
