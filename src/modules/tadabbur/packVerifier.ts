/**
 * Taffarus Tadabbur — Client & Runtime Pack Manifest Verifier
 *
 * Enforces:
 * - Ed25519 signature verification against a pinned public key (no signing private keys in client)
 * - Trust-root isolation: 'fixture' packs are ALWAYS rejected when mode === 'release'
 * - Replay protection: release_sequence must strictly advance (> lastAcceptedSequence) unless same verified sequence
 * - Key revocation check (key_id not in revoked_key_ids or local revoked set)
 * - Minimum reader version semver compatibility
 * - Dependency graph validation across core & optional packs
 * - Wire and decoded SHA-256 verification
 * - Urgent withdrawal quarantine calculation
 */

export interface PackObjectDescriptor {
  pack_id: string;
  kind: 'core' | 'script' | 'language' | 'commentary' | 'recording';
  object_path: string;
  wire_sha256: string;
  decoded_sha256: string;
  wire_bytes: number;
  decoded_bytes: number;
  installed_bytes: number;
  dependencies: string[];
}

export interface SignedPackManifest {
  schema_version: string;
  min_reader_version: string;
  surah_number: number;
  trust_root: 'fixture' | 'release';
  release_sequence: number;
  key_id: string;
  revoked_key_ids: string[];
  withdrawn_revision_ids: string[];
  issued_at: string;
  attribution: Array<{ edition_id: string; label: string; translator?: string | null; license?: string }>;
  digest_scope: string;
  sizes: {
    core: { wire_bytes: number; decoded_bytes: number; installed_bytes: number };
    total: { wire_bytes: number; decoded_bytes: number; installed_bytes: number };
  };
  objects: PackObjectDescriptor[];
  signature_alg: 'Ed25519';
  signature_scope: string;
  signature: string;
  rollback_from_sequence?: number;
  rollback_target_sequence?: number;
  rollback_reason?: string;
}

export interface ManifestCheckOptions {
  mode: 'fixture' | 'release';
  readerVersion: string;
  lastAcceptedSequence: number;
  pinnedKeyIds: string[];
  localRevokedKeyIds?: string[];
  verifySignature: (canonicalPayload: string, signatureBase64: string, keyId: string) => Promise<boolean> | boolean;
}

export interface ManifestCheckResult {
  ok: boolean;
  code: string;
  message: string;
  quarantine_revision_ids: string[];
}

export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalizeJson(v)).join(',') + ']';
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return '{' + keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(record[k])}`).join(',') + '}';
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function validatePackDependencies(objects: PackObjectDescriptor[]): { ok: boolean; missing: string[] } {
  const available = new Set(objects.map((o) => o.pack_id));
  const missing: string[] = [];
  for (const obj of objects) {
    for (const dep of obj.dependencies || []) {
      if (!available.has(dep)) {
        missing.push(`${obj.pack_id}->${dep}`);
      }
    }
  }
  return { ok: missing.length === 0, missing };
}

export async function verifySignedPackManifest(
  manifest: SignedPackManifest,
  options: ManifestCheckOptions
): Promise<ManifestCheckResult> {
  if (!manifest || manifest.schema_version !== 'tadabbur-pack/v1') {
    return { ok: false, code: 'UNSUPPORTED_SCHEMA', message: 'Unsupported pack schema version', quarantine_revision_ids: [] };
  }

  if (options.mode === 'release' && manifest.trust_root !== 'release') {
    return {
      ok: false,
      code: 'FIXTURE_REJECTED_IN_RELEASE',
      message: 'Synthetic fixture packs cannot be installed in release mode',
      quarantine_revision_ids: [],
    };
  }

  if (compareSemver(options.readerVersion, manifest.min_reader_version) < 0) {
    return {
      ok: false,
      code: 'READER_VERSION_TOO_OLD',
      message: `Reader ${options.readerVersion} is below minimum ${manifest.min_reader_version}`,
      quarantine_revision_ids: [],
    };
  }

  if (!options.pinnedKeyIds.includes(manifest.key_id)) {
    return {
      ok: false,
      code: 'UNPINNED_KEY_ID',
      message: `Signing key ${manifest.key_id} is not pinned`,
      quarantine_revision_ids: [],
    };
  }

  const revoked = new Set([...(manifest.revoked_key_ids || []), ...(options.localRevokedKeyIds || [])]);
  if (revoked.has(manifest.key_id)) {
    return {
      ok: false,
      code: 'SIGNING_KEY_REVOKED',
      message: `Signing key ${manifest.key_id} has been revoked`,
      quarantine_revision_ids: [],
    };
  }

  if (manifest.release_sequence < options.lastAcceptedSequence) {
    return {
      ok: false,
      code: 'REPLAY_OR_DOWNGRADE_REJECTED',
      message: `Release sequence ${manifest.release_sequence} is older than accepted sequence ${options.lastAcceptedSequence}`,
      quarantine_revision_ids: [],
    };
  }

  const depCheck = validatePackDependencies(manifest.objects || []);
  if (!depCheck.ok) {
    return {
      ok: false,
      code: 'MISSING_PACK_DEPENDENCY',
      message: `Missing required pack dependencies: ${depCheck.missing.join(', ')}`,
      quarantine_revision_ids: [],
    };
  }

  const { signature, signature_alg, signature_scope, ...unsigned } = manifest;
  if (signature_alg !== 'Ed25519' || !signature) {
    return {
      ok: false,
      code: 'INVALID_SIGNATURE_ALGORITHM',
      message: 'Manifest must be signed with Ed25519',
      quarantine_revision_ids: [],
    };
  }
  void signature_scope;

  const canonical = canonicalizeJson(unsigned);
  const sigOk = await options.verifySignature(canonical, signature, manifest.key_id);
  if (!sigOk) {
    return {
      ok: false,
      code: 'BAD_SIGNATURE',
      message: 'Ed25519 manifest signature verification failed',
      quarantine_revision_ids: [],
    };
  }

  return {
    ok: true,
    code: 'MANIFEST_VERIFIED',
    message: `Release ${manifest.release_sequence} verified`,
    quarantine_revision_ids: [...(manifest.withdrawn_revision_ids || [])],
  };
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyDownloadedObjectBytes(
  descriptor: PackObjectDescriptor,
  wireBytes: Uint8Array,
  decodedBytes: Uint8Array
): Promise<{ ok: boolean; code: string }> {
  if (wireBytes.byteLength !== descriptor.wire_bytes) {
    return { ok: false, code: 'WIRE_LENGTH_MISMATCH' };
  }
  const actualWireSha = await sha256HexBytes(wireBytes);
  if (actualWireSha !== descriptor.wire_sha256) {
    return { ok: false, code: 'WIRE_DIGEST_MISMATCH' };
  }
  if (decodedBytes.byteLength !== descriptor.decoded_bytes) {
    return { ok: false, code: 'DECODED_LENGTH_MISMATCH' };
  }
  const actualDecodedSha = await sha256HexBytes(decodedBytes);
  if (actualDecodedSha !== descriptor.decoded_sha256) {
    return { ok: false, code: 'DECODED_DIGEST_MISMATCH' };
  }
  return { ok: true, code: 'OBJECT_VERIFIED' };
}

/**
 * Quarantine any locally installed revision IDs present in manifest.withdrawn_revision_ids.
 */
export function applyWithdrawalQuarantine<T extends { revision_id: string; quarantined?: boolean; quarantine_reason?: string }>(
  installedItems: T[],
  withdrawnRevisionIds: string[]
): { items: T[]; quarantinedCount: number } {
  const withdrawnSet = new Set(withdrawnRevisionIds);
  let quarantinedCount = 0;
  const items = installedItems.map((item) => {
    if (withdrawnSet.has(item.revision_id)) {
      quarantinedCount += 1;
      return {
        ...item,
        quarantined: true,
        quarantine_reason: 'WITHDRAWN_BY_SIGNED_RELEASE',
      };
    }
    return item;
  });
  return { items, quarantinedCount };
}
