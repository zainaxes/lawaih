#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Phase 1 Idempotent Draft Ingestion & 7-Row Checklist Builder
 *
 * - Pins immutable source manifests & files in private quarantine
 * - Rejects path traversal, executable markup, invalid UTF-8, oversized payloads
 * - Reimporting identical source bytes creates zero duplicate rows
 * - Changed source bytes creates a new reviewable revision & invalidates prior sign-off
 * - Builds the 7-row Surah 1 checklist with independent per-layer statuses
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { TextDecoder } from 'node:util';
import { fileURLToPath } from 'node:url';

export const PARSER_VERSION = 'tadabbur-ingest/1.0.0';
export const MAX_SOURCE_BYTES = 10 * 1024 * 1024; // 10 MiB hard ceiling
export const REQUIRED_PILOT_LAYERS = [
  'uthmani',
  'indopak',
  'kanzul_iman_ur',
  'kanzul_iman_en',
  'word_meanings',
  'khazain_ul_irfan',
  'classical_tafsir',
  'shan_e_nuzul',
  'recitation_audio',
  'word_timings',
];

const EXECUTABLE_MARKUP_RE = /<\s*(script|iframe|object|embed|svg|math|form|meta|link)\b|javascript:|vbscript:|on[a-z]+\s*=/i;
const utf8Strict = new TextDecoder('utf-8', { fatal: true });

export function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

export function assertSafeRelativePath(relPath) {
  if (typeof relPath !== 'string' || relPath.length === 0) {
    throw new Error('INVALID_PATH: empty path');
  }
  if (relPath.includes('\0') || relPath.startsWith('/') || relPath.startsWith('\\')) {
    throw new Error(`PATH_TRAVERSAL: absolute or NUL path rejected (${relPath})`);
  }
  const normalized = path.posix.normalize(relPath.replace(/\\/g, '/'));
  if (normalized.startsWith('..') || normalized.includes('/../')) {
    throw new Error(`PATH_TRAVERSAL: parent traversal rejected (${relPath})`);
  }
  return normalized;
}

export function assertSafeSourceBuffer(buf, label = 'source') {
  if (!Buffer.isBuffer(buf)) {
    throw new Error(`INVALID_BUFFER: ${label} must be a Buffer`);
  }
  if (buf.byteLength === 0) {
    throw new Error(`EMPTY_SOURCE: ${label} is empty`);
  }
  if (buf.byteLength > MAX_SOURCE_BYTES) {
    throw new Error(`OVERSIZE_SOURCE: ${label} exceeds ${MAX_SOURCE_BYTES} bytes`);
  }
  let text;
  try {
    text = utf8Strict.decode(buf);
  } catch {
    throw new Error(`INVALID_UTF8: ${label} is not valid UTF-8`);
  }
  if (EXECUTABLE_MARKUP_RE.test(text)) {
    throw new Error(`EXECUTABLE_MARKUP_REJECTED: ${label} contains disallowed markup`);
  }
  return text;
}

export function computeTextDiff(prevText, nextText) {
  const a = String(prevText ?? '').split('\n');
  const b = String(nextText ?? '').split('\n');
  const changes = [];
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (a[i] !== b[i]) {
      changes.push({
        line: i + 1,
        before: a[i] ?? null,
        after: b[i] ?? null,
      });
    }
  }
  return {
    changed: changes.length > 0,
    changed_lines: changes.length,
    changes,
  };
}

/**
 * Create an in-memory or disk-backed quarantine store for Phase 1 ingestion and review.
 */
export function createQuarantineStore(rootDir = null) {
  const state = {
    quarantined_sources: new Map(), // key: `${editionId}:${sourceSha256}` -> metadata
    revisions: new Map(), // key: revision_id -> revision record
    latest_by_key: new Map(), // key: `${surah}:${layer}:${editionId}` -> revision_id
    review_logs: [], // append-only audit log
    roles: new Map(), // user_id -> Set(roles)
    active_release: null,
  };

  function persistSnapshot() {
    if (!rootDir) return;
    fs.mkdirSync(rootDir, { recursive: true });
    const serializable = {
      quarantined_sources: Array.from(state.quarantined_sources.entries()),
      revisions: Array.from(state.revisions.entries()),
      latest_by_key: Array.from(state.latest_by_key.entries()),
      review_logs: state.review_logs,
      active_release: state.active_release,
    };
    const tmp = path.join(rootDir, `state.${process.pid}.tmp.json`);
    const target = path.join(rootDir, 'quarantine-state.json');
    fs.writeFileSync(tmp, JSON.stringify(serializable, null, 2), 'utf8');
    fs.renameSync(tmp, target);
  }

  return {
    state,

    grantRole(userId, role) {
      if (!state.roles.has(userId)) state.roles.set(userId, new Set());
      state.roles.get(userId).add(role);
    },

    revokeRole(userId, role) {
      const set = state.roles.get(userId);
      if (set) set.delete(role);
    },

    hasRole(userId, role) {
      return Boolean(state.roles.get(userId)?.has(role));
    },

    /**
     * Idempotently ingest a single layer source payload into private quarantine.
     * Never overwrites an existing revision; creates a new revision with diff if payload changed.
     */
    ingestDraft({
      surahNumber,
      layer,
      editionId,
      translator = null,
      editionLabel = null,
      trustRoot = 'fixture',
      rightsStatus = 'approved',
      sourceRelPath,
      rawBuffer,
      anchors,
      wordTimings = null,
      submittedBy = 'ingestor-1',
    }) {
      if (surahNumber < 1 || surahNumber > 114) {
        throw new Error(`INVALID_SURAH: ${surahNumber}`);
      }
      if (!REQUIRED_PILOT_LAYERS.includes(layer)) {
        throw new Error(`UNKNOWN_LAYER: ${layer}`);
      }
      if (trustRoot !== 'fixture' && trustRoot !== 'release') {
        throw new Error(`INVALID_TRUST_ROOT: ${trustRoot}`);
      }
      const safePath = assertSafeRelativePath(sourceRelPath);
      const rawText = assertSafeSourceBuffer(rawBuffer, safePath);
      const sourceSha = sha256Hex(rawBuffer);
      const payloadCanonical = JSON.stringify({
        surahNumber,
        layer,
        editionId,
        translator,
        editionLabel,
        trustRoot,
        anchors,
        wordTimings,
      });
      const payloadDigest = sha256Hex(payloadCanonical);

      // Validate audio word timings: disable unsafe/uncertain segments without fabricating audio
      let sanitizedTimings = null;
      if (Array.isArray(wordTimings)) {
        sanitizedTimings = wordTimings.map((seg) => {
          const validBounds =
            typeof seg.start_ms === 'number' &&
            typeof seg.end_ms === 'number' &&
            seg.start_ms >= 0 &&
            seg.end_ms > seg.start_ms &&
            seg.listening_verified === true &&
            seg.timing_uncertain !== true;
          return {
            ...seg,
            word_playback_enabled: validBounds,
            disabled_reason: validBounds ? null : 'TIMING_UNCERTAIN_OR_UNVERIFIED',
          };
        });
      }

      const sourceKey = `${editionId}:${sourceSha}`;
      if (!state.quarantined_sources.has(sourceKey)) {
        state.quarantined_sources.set(sourceKey, {
          edition_id: editionId,
          source_rel_path: safePath,
          source_sha256: sourceSha,
          byte_length: rawBuffer.byteLength,
          encoding: 'utf-8',
          parser_version: PARSER_VERSION,
          ingested_at: new Date().toISOString(),
          private_quarantine_only: true,
        });
        if (rootDir) {
          const qDir = path.join(rootDir, 'private-quarantine');
          fs.mkdirSync(qDir, { recursive: true });
          fs.writeFileSync(path.join(qDir, `${sourceSha}.bin`), rawBuffer);
        }
      }

      const slotKey = `${surahNumber}:${layer}:${editionId}`;
      const existingRevId = state.latest_by_key.get(slotKey);
      if (existingRevId) {
        const existingRev = state.revisions.get(existingRevId);
        if (existingRev && existingRev.source_sha256 === sourceSha && existingRev.payload_digest === payloadDigest) {
          // Idempotent reimport: zero duplicate rows created
          return {
            action: 'unchanged',
            revision: existingRev,
            diff: { changed: false, changed_lines: 0, changes: [] },
            prior_signoff_invalidated: false,
          };
        }

        // Source changed -> create new reviewable revision, invalidate prior signoff
        const diff = computeTextDiff(existingRev?.raw_text ?? '', rawText);
        const revNumber = (existingRev?.revision_number ?? 0) + 1;
        const revisionId = `rev_${surahNumber}_${layer}_${editionId}_v${revNumber}_${payloadDigest.slice(0, 8)}`;
        const priorWasApproved = existingRev?.status === 'approved' || existingRev?.status === 'published';

        const nextRev = {
          revision_id: revisionId,
          parent_revision_id: existingRevId,
          revision_number: revNumber,
          surah_number: surahNumber,
          layer,
          edition_id: editionId,
          translator,
          edition_label: editionLabel,
          trust_root: trustRoot,
          rights_status: rightsStatus,
          source_sha256: sourceSha,
          payload_digest: payloadDigest,
          parser_version: PARSER_VERSION,
          raw_text: rawText,
          anchors,
          word_timings: sanitizedTimings,
          status: 'draft',
          submitted_by: submittedBy,
          reviewed_by: null,
          published_by: null,
          rejection_reason: null,
          version_token: 1,
          diff_from_parent: diff,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        state.revisions.set(revisionId, nextRev);
        state.latest_by_key.set(slotKey, revisionId);
        state.review_logs.push({
          seq: state.review_logs.length + 1,
          at: new Date().toISOString(),
          event: 'REVISION_CREATED_FROM_SOURCE_CHANGE',
          revision_id: revisionId,
          parent_revision_id: existingRevId,
          actor: submittedBy,
          prior_signoff_invalidated: priorWasApproved,
          changed_lines: diff.changed_lines,
        });
        persistSnapshot();
        return {
          action: 'new_revision',
          revision: nextRev,
          diff,
          prior_signoff_invalidated: priorWasApproved,
        };
      }

      const revisionId = `rev_${surahNumber}_${layer}_${editionId}_v1_${payloadDigest.slice(0, 8)}`;
      const rev = {
        revision_id: revisionId,
        parent_revision_id: null,
        revision_number: 1,
        surah_number: surahNumber,
        layer,
        edition_id: editionId,
        translator,
        edition_label: editionLabel,
        trust_root: trustRoot,
        rights_status: rightsStatus,
        source_sha256: sourceSha,
        payload_digest: payloadDigest,
        parser_version: PARSER_VERSION,
        raw_text: rawText,
        anchors,
        word_timings: sanitizedTimings,
        status: 'draft',
        submitted_by: submittedBy,
        reviewed_by: null,
        published_by: null,
        rejection_reason: null,
        version_token: 1,
        diff_from_parent: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      state.revisions.set(revisionId, rev);
      state.latest_by_key.set(slotKey, revisionId);
      state.review_logs.push({
        seq: state.review_logs.length + 1,
        at: new Date().toISOString(),
        event: 'DRAFT_INGESTED',
        revision_id: revisionId,
        actor: submittedBy,
        source_sha256: sourceSha,
      });
      persistSnapshot();
      return {
        action: 'created',
        revision: rev,
        diff: null,
        prior_signoff_invalidated: false,
      };
    },

    /**
     * Transition a revision with server-side RBAC, non-self-approval, optimistic concurrency (stale tab 409),
     * and rights/reason enforcement.
     */
    transitionRevision({
      revisionId,
      actorId,
      action, // 'submit_review' | 'approve' | 'reject' | 'publish' | 'withdraw'
      expectedVersionToken,
      reasonCode = null,
      notes = '',
    }) {
      const rev = state.revisions.get(revisionId);
      if (!rev) {
        return { ok: false, status: 404, code: 'REVISION_NOT_FOUND' };
      }
      if (typeof expectedVersionToken === 'number' && rev.version_token !== expectedVersionToken) {
        return {
          ok: false,
          status: 409,
          code: 'STALE_REVIEWER_TAB',
          current_version_token: rev.version_token,
        };
      }

      if (action === 'submit_review') {
        if (!this.hasRole(actorId, 'ingestor') && !this.hasRole(actorId, 'admin')) {
          return { ok: false, status: 403, code: 'ROLE_REQUIRED_INGESTOR' };
        }
        if (rev.status !== 'draft' && rev.status !== 'rejected') {
          return { ok: false, status: 409, code: 'INVALID_STATE_TRANSITION' };
        }
        rev.status = 'in_review';
        rev.version_token += 1;
        rev.updated_at = new Date().toISOString();
      } else if (action === 'approve' || action === 'reject') {
        if (!this.hasRole(actorId, 'reviewer')) {
          return { ok: false, status: 403, code: 'ROLE_REQUIRED_REVIEWER' };
        }
        if (rev.submitted_by === actorId) {
          return { ok: false, status: 403, code: 'SELF_APPROVAL_FORBIDDEN' };
        }
        if (rev.status !== 'in_review') {
          return { ok: false, status: 409, code: 'REVISION_NOT_IN_REVIEW' };
        }
        if (action === 'approve' && rev.rights_status !== 'approved') {
          return { ok: false, status: 422, code: 'RIGHTS_NOT_APPROVED' };
        }
        if (action === 'reject' && (!reasonCode || String(reasonCode).trim().length === 0)) {
          return { ok: false, status: 400, code: 'REJECTION_REASON_REQUIRED' };
        }
        rev.status = action === 'approve' ? 'approved' : 'rejected';
        rev.reviewed_by = actorId;
        rev.rejection_reason = action === 'reject' ? `${reasonCode}: ${notes}`.trim() : null;
        rev.version_token += 1;
        rev.updated_at = new Date().toISOString();
      } else if (action === 'publish') {
        if (!this.hasRole(actorId, 'publisher')) {
          return { ok: false, status: 403, code: 'ROLE_REQUIRED_PUBLISHER' };
        }
        if (rev.status !== 'approved') {
          return { ok: false, status: 409, code: 'ONLY_APPROVED_MAY_PUBLISH' };
        }
        if (rev.rights_status !== 'approved') {
          return { ok: false, status: 422, code: 'RIGHTS_NOT_APPROVED' };
        }
        rev.status = 'published';
        rev.published_by = actorId;
        rev.version_token += 1;
        rev.updated_at = new Date().toISOString();
      } else if (action === 'withdraw') {
        if (!this.hasRole(actorId, 'publisher') && !this.hasRole(actorId, 'admin')) {
          return { ok: false, status: 403, code: 'ROLE_REQUIRED_PUBLISHER_OR_ADMIN' };
        }
        if (!reasonCode) {
          return { ok: false, status: 400, code: 'WITHDRAWAL_REASON_REQUIRED' };
        }
        rev.status = 'withdrawn';
        rev.rejection_reason = `${reasonCode}: ${notes}`.trim();
        rev.version_token += 1;
        rev.updated_at = new Date().toISOString();
      } else {
        return { ok: false, status: 400, code: 'UNKNOWN_ACTION' };
      }

      state.review_logs.push({
        seq: state.review_logs.length + 1,
        at: new Date().toISOString(),
        event: `ACTION_${action.toUpperCase()}`,
        revision_id: revisionId,
        actor: actorId,
        status_after: rev.status,
        reason_code: reasonCode,
        version_token: rev.version_token,
      });
      persistSnapshot();
      return { ok: true, status: 200, revision: { ...rev } };
    },

    /**
     * Public reader query: NEVER returns draft, in_review, rejected, or withdrawn bytes.
     */
    getPublicPublishedRevisions(surahNumber) {
      const out = [];
      for (const rev of state.revisions.values()) {
        if (rev.surah_number === surahNumber && rev.status === 'published') {
          out.push({
            revision_id: rev.revision_id,
            surah_number: rev.surah_number,
            layer: rev.layer,
            edition_id: rev.edition_id,
            translator: rev.translator,
            edition_label: rev.edition_label,
            trust_root: rev.trust_root,
            payload_digest: rev.payload_digest,
            anchors: rev.anchors,
            word_timings: rev.word_timings,
          });
        }
      }
      return out;
    },

    /**
     * Build the Surah 1 seven-row checklist (1:1 through 1:7) with independent per-layer statuses
     * and release decision per layer.
     */
    buildSurah1Checklist({ shanENuzulDisposition = {} } = {}) {
      const rows = [];
      const layerDecisions = {};

      for (const layer of REQUIRED_PILOT_LAYERS) {
        const matching = Array.from(state.revisions.values()).filter(
          (r) => r.surah_number === 1 && r.layer === layer
        );
        const latest = matching.sort((a, b) => b.revision_number - a.revision_number)[0] || null;
        const isRealApproved =
          latest && latest.trust_root === 'release' && latest.status === 'published' && latest.rights_status === 'approved';
        const isFixtureApproved =
          latest && latest.trust_root === 'fixture' && latest.status === 'published';

        layerDecisions[layer] = {
          latest_revision_id: latest?.revision_id ?? null,
          trust_root: latest?.trust_root ?? 'none',
          translator: latest?.translator ?? null,
          edition_label: latest?.edition_label ?? null,
          pipeline_status: isFixtureApproved || isRealApproved ? 'PASS' : 'HOLD',
          real_content_release_decision: isRealApproved ? 'RELEASE_READY' : 'CONTENT_HOLD',
          reason: isRealApproved
            ? 'Verified real edition'
            : isFixtureApproved
              ? 'Synthetic fixture verified only; real edition remains CONTENT_HOLD'
              : 'Unresolved source, rights, or scholarly review',
        };
      }

      for (let ayah = 1; ayah <= 7; ayah += 1) {
        const key = `1:${ayah}`;
        const layers = {};
        for (const layer of REQUIRED_PILOT_LAYERS) {
          if (layer === 'shan_e_nuzul') {
            // Explicitly distinguish confirmed absence vs incomplete review
            const disp = shanENuzulDisposition[key] || 'incomplete_review';
            layers[layer] = disp; // 'verified_present' | 'confirmed_absent' | 'incomplete_review'
          } else {
            const matching = Array.from(state.revisions.values())
              .filter((r) => r.surah_number === 1 && r.layer === layer)
              .sort((a, b) => b.revision_number - a.revision_number)[0];
            const hasAnchor = Boolean(matching?.anchors?.some((a) => a.ayah === ayah || a.key === key));
            layers[layer] = !matching
              ? 'missing'
              : !hasAnchor
                ? 'anchor_missing'
                : `${matching.status}:${matching.trust_root}`;
          }
        }
        rows.push({
          anchor: key,
          counted_bismillah: ayah === 1,
          layers,
        });
      }

      const allRealReady = Object.values(layerDecisions).every(
        (d) => d.real_content_release_decision === 'RELEASE_READY'
      );

      return {
        surah: 1,
        anchor_count: rows.length,
        overall_real_pilot_decision: allRealReady ? 'RELEASE_READY' : 'HOLD',
        layer_decisions: layerDecisions,
        rows,
      };
    },
  };
}

// CLI entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(
    JSON.stringify(
      {
        tool: 'ingest-surah-draft',
        parser_version: PARSER_VERSION,
        status: 'READY',
        note: 'Use programmatically via createQuarantineStore() or run scripts/tadabbur/test-phase1.mjs',
      },
      null,
      2
    )
  );
}
