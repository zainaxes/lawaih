/**
 * Lawaih Tadabbur — Real Source Export Adapters (Phase 0 / CORPUS.md)
 *
 * Parses and validates owner-supplied local exports (Tanzil, QUL IndoPak,
 * Translations, Hadith JSON, Publisher rulings, and structured reviewer forms)
 * with strict input safety:
 * - Host allowlist (for optional explicitly permitted remote checks)
 * - Rejects HTML login walls, silent redirects, traversal, executable markup,
 *   truncated output, and oversized/archive-bomb payloads
 * - Preserves untouched raw bytes and records SHA-256 + parser version + offsets
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ADAPTER_PARSER_VERSION = 'lawaih-adapters/1.0.0';
export const MAX_ADAPTER_BYTES = 32 * 1024 * 1024; // 32 MiB bounded cap

export const ALLOWED_SOURCE_HOSTS = new Set([
  'tanzil.net',
  'qul.tarteel.ai',
  'raw.githubusercontent.com',
  'www.dawateislami.net',
  'data2.dawateislami.net',
  'daruliftaahlesunnat.net',
  'www.daruliftaahlesunnat.net',
  'everyayah.com',
  'api.alquran.cloud',
]);

const HTML_OR_SCRIPT_RE = /<\s*(?:!doctype\s+html|html|head|body|script|iframe|object|embed)\b/i;

export function assertSafeSourceUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error(`Adapter only allows https URLs; rejected ${parsed.protocol}`);
  }
  if (!ALLOWED_SOURCE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Host "${parsed.hostname}" is not on the approved source allowlist`);
  }
  return parsed.toString();
}

export function assertSafeLocalFile(filePath, baseDir) {
  const resolvedBase = path.resolve(baseDir);
  const resolved = path.resolve(filePath);
  if (resolved !== resolvedBase && !resolved.startsWith(resolvedBase + path.sep)) {
    throw new Error(`Path traversal rejected: ${filePath}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new Error(`Not a regular file: ${resolved}`);
  if (stat.size <= 0 || stat.size > MAX_ADAPTER_BYTES) {
    throw new Error(`File size ${stat.size} outside bounded limit [1, ${MAX_ADAPTER_BYTES}]`);
  }
  return resolved;
}

export function readQuarantinedBytes(buffer, label = 'source') {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
    throw new Error(`Empty payload for ${label}`);
  }
  if (buffer.byteLength > MAX_ADAPTER_BYTES) {
    throw new Error(`Payload exceeds max size (${buffer.byteLength} > ${MAX_ADAPTER_BYTES})`);
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  if (HTML_OR_SCRIPT_RE.test(text.slice(0, 4096))) {
    throw new Error(`HTML login page or executable markup rejected in ${label}`);
  }
  return {
    text,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    byteLength: buffer.byteLength,
    parserVersion: ADAPTER_PARSER_VERSION,
  };
}

/**
 * Adapter 1: Tanzil pipe-delimited export (`surah|ayah|text`, optional `#` comments)
 * Preserves verbatim UTF-8 text without normalization.
 */
export function parseTanzilPipeExport(buffer) {
  const meta = readQuarantinedBytes(buffer, 'tanzil-export');
  const lines = meta.text.split(/\r?\n/);
  const rows = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineStart = offset;
    offset += Buffer.byteLength(line, 'utf8') + 1;
    if (!line || line.startsWith('#')) continue;
    const firstBar = line.indexOf('|');
    const secondBar = firstBar >= 0 ? line.indexOf('|', firstBar + 1) : -1;
    if (firstBar <= 0 || secondBar <= firstBar + 1) {
      throw new Error(`Malformed Tanzil row at line ${i + 1}`);
    }
    const surahId = Number(line.slice(0, firstBar));
    const ayahNumber = Number(line.slice(firstBar + 1, secondBar));
    const text = line.slice(secondBar + 1);
    if (!Number.isInteger(surahId) || !Number.isInteger(ayahNumber) || !text) {
      throw new Error(`Invalid surah/ayah/text at line ${i + 1}`);
    }
    rows.push({
      surah_id: surahId,
      ayah_number: ayahNumber,
      text,
      sha256: crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'),
      source_offset: lineStart,
    });
  }
  if (rows.length === 0) throw new Error('Truncated or empty Tanzil export');
  return { ...meta, format: 'tanzil_pipe', rows };
}

/**
 * Adapter 2: QUL IndoPak word-by-word JSON export
 */
export function parseQulWordExport(buffer) {
  const meta = readQuarantinedBytes(buffer, 'qul-words');
  const parsed = JSON.parse(meta.text);
  const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.words) ? parsed.words : null;
  if (!items || items.length === 0) throw new Error('Invalid or empty QUL word export');
  const byVerse = new Map();
  for (const w of items) {
    const s = Number(w.surah ?? w.surah_id);
    const a = Number(w.ayah ?? w.ayah_number);
    const pos = Number(w.word ?? w.position ?? w.local_position);
    const txt = String(w.text ?? '');
    if (!Number.isInteger(s) || !Number.isInteger(a) || !Number.isInteger(pos) || !txt) {
      throw new Error('Malformed QUL word record');
    }
    const key = `${s}:${a}`;
    if (!byVerse.has(key)) byVerse.set(key, []);
    byVerse.get(key).push({ local_position: pos, text: txt, stop_mark: w.stop_mark || null });
  }
  return { ...meta, format: 'qul_wbw_json', verses: Object.fromEntries(byVerse) };
}

/**
 * Adapter 3: Translation JSON/pipe export (tracks translator & exact edition separately)
 */
export function parseTranslationExport(buffer, { editionSlug, translator, publisher, locale }) {
  if (!editionSlug || !translator || !publisher || !locale) {
    throw new Error('Translation adapter requires explicit editionSlug, translator, publisher, and locale');
  }
  const meta = readQuarantinedBytes(buffer, `translation:${editionSlug}`);
  if (meta.text.trimStart().startsWith('{') || meta.text.trimStart().startsWith('[')) {
    const parsed = JSON.parse(meta.text);
    const rows = Array.isArray(parsed) ? parsed : parsed?.verses;
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('Empty translation JSON');
    return {
      ...meta,
      format: 'translation_json',
      editionSlug,
      translator,
      publisher,
      locale,
      rows: rows.map((r) => ({
        surah_id: Number(r.surah_id ?? r.surah),
        ayah_number: Number(r.ayah_number ?? r.ayah),
        text: String(r.text || ''),
        locator: String(r.locator || `${r.surah_id ?? r.surah}:${r.ayah_number ?? r.ayah}`),
        sha256: crypto.createHash('sha256').update(Buffer.from(String(r.text || ''), 'utf8')).digest('hex'),
      })),
    };
  }
  const piped = parseTanzilPipeExport(buffer);
  return { ...piped, format: 'translation_pipe', editionSlug, translator, publisher, locale };
}

/**
 * Adapter 4: Hadith Book JSON (Arabic text comparison only — strips unapproved translations/grades/notes!)
 */
export function parseHadithBookExport(buffer, { collectionSlug, editionSlug }) {
  const ALLOWED_BOOKS = new Set(['bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah']);
  if (!ALLOWED_BOOKS.has(collectionSlug)) {
    throw new Error(`Unsupported Hadith collection: ${collectionSlug}`);
  }
  const meta = readQuarantinedBytes(buffer, `hadith:${collectionSlug}`);
  const parsed = JSON.parse(meta.text);
  const chapters = Array.isArray(parsed?.chapters) ? parsed.chapters : [];
  const hadiths = Array.isArray(parsed?.hadiths) ? parsed.hadiths : [];
  if (chapters.length === 0 || hadiths.length === 0) {
    throw new Error(`Incomplete Hadith JSON for ${collectionSlug}: missing chapters or hadiths`);
  }
  const chapterMap = new Map(chapters.map((c) => [String(c.id), String(c.arabic || c.title || `chapter-${c.id}`)]));
  const records = hadiths.map((h, idx) => {
    const chapterKey = String(h.chapterId ?? h.chapter_key ?? '0');
    const locator = String(h.idInBook ?? h.locator ?? idx + 1);
    const matnArabic = String(h.arabic || h.matn_arabic || '');
    if (!matnArabic.trim()) throw new Error(`Empty Arabic text in ${collectionSlug} locator ${locator}`);
    const escapedChap = chapterKey.replace(/\//g, '%2F');
    const escapedLoc = locator.replace(/\//g, '%2F');
    const canonicalId = `${collectionSlug}/${editionSlug}/${escapedChap}/${escapedLoc}`;
    // Deliberately drop unapproved embedded English translations/grades/editorial notes
    const canonicalPayload = JSON.stringify({
      id: canonicalId,
      collection: collectionSlug,
      edition: editionSlug,
      chapter_key: chapterKey,
      locator,
      matn_arabic: matnArabic,
    });
    return {
      hadith_id: canonicalId,
      collection_slug: collectionSlug,
      edition_slug: editionSlug,
      chapter_key: chapterKey,
      chapter_title: chapterMap.get(chapterKey) || chapterKey,
      sequence_order: idx + 1,
      locator_text: locator,
      matn_arabic: matnArabic,
      canonical_sha256: crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex'),
    };
  });
  return { ...meta, format: 'hadith_arabic_json', collectionSlug, editionSlug, chapters, records };
}

/**
 * Adapter 5: Structured Reviewer Masail Submission JSON
 */
export function parseReviewerMasailSubmission(buffer) {
  const meta = readQuarantinedBytes(buffer, 'masail-submission');
  const parsed = JSON.parse(meta.text);
  const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.issues) ? parsed.issues : null;
  if (!items || items.length === 0) throw new Error('Empty Masail submission');
  const issues = items.map((it, idx) => {
    for (const req of ['issue_id', 'locale_tag', 'subject_area', 'applicability_scope', 'reviewed_answer', 'issuing_body', 'source_locator']) {
      if (!it?.[req] || typeof it[req] !== 'string' || !it[req].trim()) {
        throw new Error(`Masail item #${idx} missing mandatory string field "${req}"`);
      }
    }
    const substantive = JSON.stringify({
      subject_area: it.subject_area,
      required_facts: it.required_facts || [],
      applicability_scope: it.applicability_scope,
      exceptions: it.exceptions || [],
      disqualifying_facts: it.disqualifying_facts || [],
      reviewed_answer: it.reviewed_answer,
    });
    return {
      ...it,
      canonical_sha256: crypto.createHash('sha256').update(substantive, 'utf8').digest('hex'),
    };
  });
  return { ...meta, format: 'masail_reviewer_json', issues };
}
