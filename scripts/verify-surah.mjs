#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Immutable Surah & Edition Verifier (scripts/verify-surah.mjs)
 *
 * Usage:
 *   node scripts/verify-surah.mjs \
 *     --manifest <candidate-manifest.json> \
 *     --reference <trusted-reference.json> \
 *     --mode <fixture|release> \
 *     [--now <ISO-8601>]
 *
 * Guarantees:
 * - Strict UTF-8 decoding and duplicate-key rejection on JSON inputs.
 * - Separate fixture vs release trust roots: synthetic/fixture roots ALWAYS FAIL in `release` mode.
 * - Never generates expected hashes from the candidate in the same run.
 * - Never normalizes or rewrites religious text; reports Unicode/byte differences explicitly.
 * - Deterministic JSON issue output with { rule, edition, revision, locator, severity, message }.
 * - Exits nonzero on any error, unknown mandatory check, or absent release evidence.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const QURAN_COUNTS_PATH = path.resolve(__dirname, 'tadabbur', 'checker', 'quran_counts.json');
const QURAN_COUNTS_PIN = '5cbe99138b0f8607993cfaffd4c5b08ac80fda51e1fe57059c406f8a01b1ce0b';
const SHA256_RE = /^[0-9a-f]{64}$/;
const BANNED_SYNTHETIC_MARKERS = new Set(['fixture', 'synthetic', 'demo', 'placeholder', 'test', 'unknown', 'pending']);

export function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

export function strictDecodeUtf8(buffer) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  return decoder.decode(buffer);
}

/**
 * Reject duplicate JSON object keys deterministically.
 */
export function parseStrictJson(rawText, label = 'json') {
  // Fast structural duplicate-key check via recursive descent tokenizer on object keys
  const stack = [];
  let i = 0;
  const len = rawText.length;
  const readString = () => {
    let out = '';
    i += 1; // skip opening "
    while (i < len) {
      const ch = rawText[i];
      if (ch === '\\') {
        out += rawText.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === '"') {
        i += 1;
        return JSON.parse(`"${out}"`);
      }
      out += ch;
      i += 1;
    }
    throw new Error(`Unterminated string in ${label}`);
  };
  const skipWs = () => {
    while (i < len && /\s/.test(rawText[i])) i += 1;
  };
  while (i < len) {
    skipWs();
    if (i >= len) break;
    const ch = rawText[i];
    if (ch === '{') {
      stack.push({ type: 'object', keys: new Set(), expectKey: true });
      i += 1;
    } else if (ch === '[') {
      stack.push({ type: 'array' });
      i += 1;
    } else if (ch === '}' || ch === ']') {
      stack.pop();
      i += 1;
    } else if (ch === ',') {
      const top = stack[stack.length - 1];
      if (top && top.type === 'object') top.expectKey = true;
      i += 1;
    } else if (ch === ':') {
      const top = stack[stack.length - 1];
      if (top && top.type === 'object') top.expectKey = false;
      i += 1;
    } else if (ch === '"') {
      const str = readString();
      skipWs();
      const top = stack[stack.length - 1];
      if (top && top.type === 'object' && top.expectKey && rawText[i] === ':') {
        if (top.keys.has(str)) {
          throw new Error(`Duplicate JSON key "${str}" in ${label}`);
        }
        top.keys.add(str);
      }
    } else {
      i += 1;
    }
  }
  return JSON.parse(rawText);
}

export function loadPinnedQuranCounts() {
  const bytes = fs.readFileSync(QURAN_COUNTS_PATH);
  const digest = sha256Hex(bytes);
  if (digest !== QURAN_COUNTS_PIN) {
    throw new Error(`Untrusted quran_counts.json digest: ${digest}`);
  }
  return parseStrictJson(strictDecodeUtf8(bytes), 'quran_counts.json');
}

export function verifySurahCandidate({ manifest, reference, mode = 'fixture', nowIso = new Date().toISOString() }) {
  const issues = [];
  const pushIssue = (rule, locator, severity, message, extra = {}) => {
    issues.push({
      rule,
      edition: extra.edition || manifest?.edition_slug || 'unknown',
      revision: extra.revision || manifest?.revision_id || 'unknown',
      locator: String(locator ?? 'manifest'),
      severity,
      message,
    });
  };

  if (mode !== 'fixture' && mode !== 'release') {
    pushIssue('INVALID_MODE', 'cli', 'error', `Unknown verification mode "${mode}" (expected fixture|release)`);
    return finalize(issues, mode, manifest);
  }

  let quranCounts;
  try {
    quranCounts = loadPinnedQuranCounts();
  } catch (err) {
    pushIssue('UNTRUSTED_COUNTS_PIN', 'quran_counts.json', 'error', String(err.message));
    return finalize(issues, mode, manifest);
  }

  // 1. Trust root separation: fixture roots MUST ALWAYS fail in release mode
  const refTrustRoot = String(reference?.trust_root || '').toLowerCase();
  const candTrustRoot = String(manifest?.trust_root || '').toLowerCase();
  if (mode === 'release') {
    if (!refTrustRoot || refTrustRoot === 'fixture' || BANNED_SYNTHETIC_MARKERS.has(refTrustRoot)) {
      pushIssue('FIXTURE_FORBIDDEN_IN_RELEASE', 'trust_root', 'error', 'Fixture or synthetic trust root cannot satisfy release mode');
    }
    if (candTrustRoot === 'fixture' || manifest?.is_synthetic === true) {
      pushIssue('SYNTHETIC_CANDIDATE_IN_RELEASE', 'manifest', 'error', 'Synthetic candidate cannot pass release verification');
    }
    if (!reference?.independent_approval_id || BANNED_SYNTHETIC_MARKERS.has(String(reference.independent_approval_id).toLowerCase())) {
      pushIssue('MISSING_RELEASE_APPROVAL', 'approval', 'error', 'Release mode requires verified independent approval ID');
    }
  } else if (refTrustRoot !== 'fixture') {
    pushIssue('TRUST_ROOT_MISMATCH', 'trust_root', 'error', 'Fixture mode requires explicit fixture trust_root');
  }

  // 2. Mandatory manifest fields & manifest self-tamper check
  const requiredFields = ['edition_slug', 'revision_id', 'surah_id', 'numbering_scheme', 'source_artifact', 'rights', 'verses'];
  for (const f of requiredFields) {
    if (manifest?.[f] === undefined || manifest?.[f] === null) {
      pushIssue('MISSING_MANDATORY_FIELD', f, 'error', `Missing mandatory manifest field "${f}"`);
    }
  }

  if (manifest?.manifest_payload_sha256) {
    const clone = { ...manifest };
    delete clone.manifest_payload_sha256;
    const computedManifestHash = sha256Hex(JSON.stringify(clone));
    if (computedManifestHash !== manifest.manifest_payload_sha256) {
      pushIssue('MANIFEST_TAMPERED', 'manifest_payload_sha256', 'error', 'Manifest payload digest mismatch (manifest tampered)');
    }
  }

  // 3. Rights scope & expiry validation
  const nowMs = Date.parse(nowIso);
  const rights = manifest?.rights || {};
  if (!rights.evidence_id || (mode === 'release' && BANNED_SYNTHETIC_MARKERS.has(String(rights.evidence_id).toLowerCase()))) {
    pushIssue('MISSING_RIGHTS_EVIDENCE', 'rights.evidence_id', 'error', 'Missing valid rights evidence_id');
  }
  if (rights.withdrawn_at) {
    pushIssue('RIGHTS_WITHDRAWN', 'rights.withdrawn_at', 'error', `Rights withdrawn at ${rights.withdrawn_at}`);
  }
  if (rights.expires_at) {
    const expMs = Date.parse(rights.expires_at);
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      pushIssue('RIGHTS_EXPIRED', 'rights.expires_at', 'error', `Permission expired at ${rights.expires_at}`);
    }
  }
  for (const requiredUse of manifest?.required_uses || ['storage', 'display']) {
    if (rights.permitted_uses?.[requiredUse] !== 'allowed') {
      pushIssue('RIGHTS_SCOPE_DENIED', `rights.permitted_uses.${requiredUse}`, 'error', `Required operation "${requiredUse}" is not permitted`);
    }
  }

  // 4. Source artifact hash & export marker checks
  const srcArt = manifest?.source_artifact || {};
  const refSrc = reference?.source_artifact || {};
  if (!SHA256_RE.test(String(srcArt.sha256 || ''))) {
    pushIssue('INVALID_SOURCE_SHA256', 'source_artifact.sha256', 'error', 'Invalid or missing source artifact SHA-256');
  } else if (refSrc.sha256 && srcArt.sha256 !== refSrc.sha256) {
    pushIssue('SOURCE_ARTIFACT_MISMATCH', 'source_artifact.sha256', 'error', `Source artifact digest ${srcArt.sha256} does not match trusted reference ${refSrc.sha256}`);
  }
  if (refSrc.export_options && srcArt.export_options !== refSrc.export_options) {
    pushIssue('EXPORT_MARKER_MISMATCH', 'source_artifact.export_options', 'error', `Export options mismatch: got "${srcArt.export_options}", expected "${refSrc.export_options}"`);
  }

  // 5. Surah bounds & header rules (Surahs 1 and 9 have NO separate opening header; Surahs 2..8, 10..114 DO)
  const surahId = Number(manifest?.surah_id);
  if (!Number.isInteger(surahId) || surahId < 1 || surahId > 114) {
    pushIssue('INVALID_SURAH_ID', 'surah_id', 'error', `Invalid surah_id: ${manifest?.surah_id}`);
    return finalize(issues, mode, manifest);
  }
  const expectedCount = quranCounts[surahId - 1];
  const requiresSeparateHeader = surahId !== 1 && surahId !== 9;
  const hasSeparateHeader = Boolean(manifest?.opening_header && String(manifest.opening_header).trim().length > 0);
  if (requiresSeparateHeader && !hasSeparateHeader) {
    pushIssue('MISSING_OPENING_HEADER', `${surahId}:0`, 'error', `Surah ${surahId} requires a separate opening header outside counted verses`);
  }
  if (!requiresSeparateHeader && hasSeparateHeader) {
    pushIssue('FORBIDDEN_EXTRA_HEADER', `${surahId}:0`, 'error', `Surah ${surahId} must NOT have an extra separate opening header`);
  }

  // 6. Verse keys, canonical order, Unicode/hash fidelity (without auto-rewriting), and range coverage
  const verses = Array.isArray(manifest?.verses) ? manifest.verses : [];
  const refVerses = reference?.verses || {};
  const seenKeys = new Set();

  for (let idx = 0; idx < verses.length; idx += 1) {
    const row = verses[idx];
    const expectedAyah = idx + 1;
    const key = `${row?.surah_id}:${row?.ayah_number}`;
    if (seenKeys.has(key)) {
      pushIssue('DUPLICATE_ANCHOR_KEY', key, 'error', `Duplicate verse key ${key}`);
      continue;
    }
    seenKeys.add(key);

    if (Number(row?.surah_id) !== surahId || Number(row?.ayah_number) !== expectedAyah) {
      pushIssue('OUT_OF_CANONICAL_ORDER', key, 'error', `Expected canonical anchor ${surahId}:${expectedAyah} at index ${idx}, found ${key}`);
    }

    const rawText = typeof row?.text === 'string' ? row.text : '';
    if (!rawText) {
      pushIssue('EMPTY_VERSE_TEXT', key, 'error', `Empty verse text at ${key}`);
      continue;
    }

    const actualVerseHash = sha256Hex(Buffer.from(rawText, 'utf8'));
    if (row.sha256 && row.sha256 !== actualVerseHash) {
      pushIssue('STORED_HASH_MISMATCH', key, 'error', `Row sha256 does not match raw UTF-8 bytes of text at ${key}`);
    }

    const expectedRef = refVerses[key];
    if (!expectedRef) {
      pushIssue('UNEXPECTED_ANCHOR_KEY', key, 'error', `Anchor ${key} is not present in trusted reference`);
    } else if (expectedRef.sha256 !== actualVerseHash) {
      const nfcMatch = expectedRef.text && rawText.normalize('NFC') === expectedRef.text.normalize('NFC');
      pushIssue(
        nfcMatch ? 'UNICODE_NORMALIZATION_DIFF' : 'VERSE_TEXT_MISMATCH',
        key,
        'error',
        nfcMatch
          ? `Unicode representation difference at ${key} (never auto-rewritten)`
          : `Verbatim byte/diacritic mismatch at ${key}`
      );
    }

    // 7. Token-to-anchor mapping validation (supports split & joined tokens cleanly)
    if (Array.isArray(row.token_map)) {
      const maxAnchor = Number(row.expected_anchor_words || 0);
      const coveredAnchors = new Set();
      let prevPos = 0;
      let prevEndOffset = -1;
      for (const tok of row.token_map) {
        if (!Number.isInteger(tok.local_position) || tok.local_position !== prevPos + 1) {
          pushIssue('INVALID_TOKEN_ORDER', `${key}#t${tok?.local_position}`, 'error', 'Token local_position must be contiguous starting at 1');
        }
        prevPos = Number(tok.local_position) || prevPos;
        if (
          !Number.isInteger(tok.char_start) ||
          !Number.isInteger(tok.char_end) ||
          tok.char_start < 0 ||
          tok.char_end <= tok.char_start ||
          tok.char_end > rawText.length ||
          tok.char_start < prevEndOffset
        ) {
          pushIssue('INVALID_TOKEN_SPAN', `${key}#t${tok?.local_position}`, 'error', 'Token character offsets out of bounds or overlapping');
        }
        prevEndOffset = tok.char_end;
        if (
          !Number.isInteger(tok.anchor_word_start) ||
          !Number.isInteger(tok.anchor_word_end) ||
          tok.anchor_word_start < 1 ||
          tok.anchor_word_end < tok.anchor_word_start ||
          (maxAnchor > 0 && tok.anchor_word_end > maxAnchor)
        ) {
          pushIssue('INVALID_ANCHOR_SPAN', `${key}#t${tok?.local_position}`, 'error', 'Token anchor span invalid or exceeds verse word count');
        } else {
          for (let a = tok.anchor_word_start; a <= tok.anchor_word_end; a += 1) {
            coveredAnchors.add(a);
          }
        }
      }
      if (maxAnchor > 0 && coveredAnchors.size !== maxAnchor) {
        pushIssue('INCOMPLETE_ANCHOR_COVERAGE', key, 'error', `Token map covers ${coveredAnchors.size}/${maxAnchor} stable word anchors`);
      }
    }
  }

  // Complete expected range check
  const refCount = Object.keys(refVerses).length;
  const targetCount = mode === 'release' ? expectedCount : Math.min(expectedCount, refCount || expectedCount);
  for (let a = 1; a <= targetCount; a += 1) {
    const key = `${surahId}:${a}`;
    if (!seenKeys.has(key)) {
      pushIssue('MISSING_ANCHOR_KEY', key, 'error', `Missing required anchor ${key}`);
    }
  }

  // 8. Shan-e-Nuzul / Context fabrication check
  if (Array.isArray(manifest?.context_reports)) {
    for (const ctx of manifest.context_reports) {
      if (ctx.status === 'applicable' && (!ctx.source_locator || !ctx.text || String(ctx.text).trim().length === 0)) {
        pushIssue('FABRICATED_OR_EMPTY_CONTEXT', ctx.anchor || 'context', 'error', 'Context report marked applicable without source_locator and text');
      }
    }
  }

  // 9. Recitation recording digest & finite integer millisecond timing bounds
  if (manifest?.audio_timings) {
    const rec = manifest.audio_timings;
    const refRec = reference?.audio_timings || {};
    if (!SHA256_RE.test(String(rec.recording_sha256 || ''))) {
      pushIssue('INVALID_RECORDING_SHA256', 'audio_timings', 'error', 'Missing/invalid recording_sha256');
    } else if (refRec.recording_sha256 && rec.recording_sha256 !== refRec.recording_sha256) {
      pushIssue('RECORDING_SUBSTITUTED', 'audio_timings', 'error', 'Recording SHA-256 does not match trusted approved recording');
    }
    const durMs = rec.duration_ms;
    if (!Number.isInteger(durMs) || durMs <= 0) {
      pushIssue('INVALID_RECORDING_DURATION', 'audio_timings', 'error', 'duration_ms must be a positive integer');
    } else {
      const allowOverlap = Boolean(rec.allow_overlap);
      let prevEnd = 0;
      for (const seg of rec.segments || []) {
        const loc = `${seg.anchor || 'seg'}#${seg.word_position ?? 'ayah'}`;
        if (!Number.isInteger(seg.start_ms) || !Number.isInteger(seg.end_ms)) {
          pushIssue('NON_INTEGER_TIMING_MS', loc, 'error', 'Timing start_ms/end_ms must be finite integers');
          continue;
        }
        if (seg.start_ms < 0 || seg.end_ms <= seg.start_ms || seg.end_ms > durMs) {
          pushIssue('TIMING_OUT_OF_BOUNDS', loc, 'error', `Segment [${seg.start_ms}, ${seg.end_ms}] outside recording [0, ${durMs}]`);
        }
        if (!allowOverlap && seg.start_ms < prevEnd) {
          pushIssue('TIMING_OVERLAP', loc, 'error', `Segment start_ms ${seg.start_ms} overlaps previous end_ms ${prevEnd}`);
        }
        prevEnd = seg.end_ms;
      }
    }
  }

  return finalize(issues, mode, manifest);
}

function finalize(issues, mode, manifest) {
  const errorCount = issues.filter((x) => x.severity === 'error').length;
  return {
    ok: errorCount === 0,
    mode,
    edition: manifest?.edition_slug || 'unknown',
    revision: manifest?.revision_id || 'unknown',
    error_count: errorCount,
    warning_count: issues.filter((x) => x.severity === 'warning').length,
    issues,
  };
}

// CLI entry point
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const idx = args.indexOf(flag);
    return idx >= 0 ? args[idx + 1] : undefined;
  };
  const manifestPath = getArg('--manifest');
  const referencePath = getArg('--reference');
  const mode = getArg('--mode') || 'release';
  const nowIso = getArg('--now') || new Date().toISOString();

  if (!manifestPath || !referencePath) {
    console.error(JSON.stringify({ ok: false, error: 'Usage: verify-surah.mjs --manifest <file> --reference <file> --mode <fixture|release>' }));
    process.exit(2);
  }

  try {
    const manifest = parseStrictJson(strictDecodeUtf8(fs.readFileSync(manifestPath)), 'manifest');
    const reference = parseStrictJson(strictDecodeUtf8(fs.readFileSync(referencePath)), 'reference');
    const report = verifySurahCandidate({ manifest, reference, mode, nowIso });
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  } catch (err) {
    console.log(JSON.stringify({ ok: false, mode, error: String(err.message), issues: [{ rule: 'DECODE_OR_PARSE_ERROR', edition: 'unknown', revision: 'unknown', locator: 'input', severity: 'error', message: String(err.message) }] }, null, 2));
    process.exit(2);
  }
}
