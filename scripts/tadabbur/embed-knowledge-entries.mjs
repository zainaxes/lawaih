#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Phase 4 Versioned Embedding Index Pipeline
 *
 * - Strictly pins embedding_model, embedding_index_version, and dimensions (e.g. bge-m3 = 1024)
 * - Excludes any rows whose index version or vector dimensions do not match the active index
 * - Filters strictly to status === 'published' records (never embeds drafts/withdrawn/disputed)
 * - Provides deterministic local hash-projection vectors for sandbox testing ($0 external cost)
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACTIVE_EMBEDDING_CONFIG = {
  model: 'BAAI/bge-m3',
  index_version: 'bge-m3-v1',
  dimensions: 1024,
};

/**
 * Deterministic normalized vector for local sandbox testing (never used as live BGE-M3 quality claim).
 */
export function computeDeterministicLocalVector(text, dimensions = ACTIVE_EMBEDDING_CONFIG.dimensions) {
  const vec = new Float32Array(dimensions);
  const tokens = String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06FF]+/u)
    .filter((t) => t.length >= 2);
  for (const tok of tokens) {
    const h = crypto.createHash('sha256').update(tok).digest();
    const idx = h.readUInt16BE(0) % dimensions;
    const sign = (h[2] & 1) === 0 ? 1 : -1;
    vec[idx] += sign;
  }
  let norm = 0;
  for (let i = 0; i < dimensions; i += 1) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < dimensions; i += 1) vec[i] /= norm;
  return Array.from(vec);
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return -1;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

export function createVersionedEmbeddingIndex(config = ACTIVE_EMBEDDING_CONFIG) {
  const rows = new Map();

  return {
    config,

    upsertPublishedEntry(entry, vector) {
      if (entry.status !== 'published') {
        return { ok: false, code: 'ONLY_PUBLISHED_RECORDS_INDEXED' };
      }
      if (!Array.isArray(vector) || vector.length !== config.dimensions) {
        return { ok: false, code: 'DIMENSION_MISMATCH' };
      }
      rows.set(entry.id, {
        id: entry.id,
        revision_id: entry.revision_id,
        status: entry.status,
        index_version: entry.index_version || config.index_version,
        dimensions: vector.length,
        vector,
      });
      return { ok: true, code: 'INDEXED' };
    },

    withdrawRevision(revisionId) {
      let removed = 0;
      for (const [id, row] of rows.entries()) {
        if (row.revision_id === revisionId) {
          rows.delete(id);
          removed += 1;
        }
      }
      return removed;
    },

    /**
     * Scoped read-only query with result cap; automatically excludes any row with mismatched
     * index_version, mismatched dimensions, or non-published status.
     */
    queryTopK(queryVector, { limit = 5, activeRevisionSet = null } = {}) {
      if (!Array.isArray(queryVector) || queryVector.length !== config.dimensions) {
        throw new Error('QUERY_DIMENSION_MISMATCH');
      }
      const cap = Math.max(1, Math.min(20, limit));
      const scored = [];
      for (const row of rows.values()) {
        if (row.status !== 'published') continue;
        if (row.index_version !== config.index_version) continue;
        if (row.dimensions !== config.dimensions) continue;
        if (activeRevisionSet && !activeRevisionSet.has(row.revision_id)) continue;
        scored.push({
          id: row.id,
          revision_id: row.revision_id,
          score: cosineSimilarity(queryVector, row.vector),
        });
      }
      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, cap);
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify({ tool: 'embed-knowledge-entries', config: ACTIVE_EMBEDDING_CONFIG, status: 'READY' }, null, 2));
}
