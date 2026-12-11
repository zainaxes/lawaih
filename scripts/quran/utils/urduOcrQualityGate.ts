/**
 * Lawaih Tadabbur — Quran Pillar Phase 3
 * Deterministic Urdu Script & OCR Integrity Scorer + Ayah-Bounds Validator
 * (`scripts/quran/utils/urduOcrQualityGate.ts`)
 *
 * Non-Negotiable Invariant:
 *  - ZERO garbled, mojibake, or corrupted Urdu OCR commentary may ever be published
 *    as `renderMode: 'verbatim_text'`.
 *  - Any passage with `score < 0.90`, `\uFFFD` replacement characters, `< 10` visible
 *    characters, Urdu/Arabic Unicode ratio `< 0.75`, or `>= 3` consecutive Latin/garbage
 *    OCR noise tokens MUST fail cleanly and route to `renderMode: 'pdf_page_fallback'`.
 */

import {
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
} from '../constants/hanafiSajdahSet';
import { sanitizeTafsirHtml } from './sanitizeTafsirHtml';

export const URDU_OCR_MIN_PASS_SCORE = 0.9;
export const URDU_MIN_VISIBLE_LENGTH = 10;
export const URDU_MIN_SCRIPT_RATIO = 0.75;
export const URDU_MAX_CONSECUTIVE_NOISE_TOKENS = 2;

export interface UrduOcrQualityResult {
  score: number;
  passed: boolean;
  reasons: string[];
  urduScriptRatio: number;
  nonWhitespaceLength: number;
  maxConsecutiveNoiseTokens: number;
}

export interface ParsedVerseKey {
  verseKey: string;
  surah: number;
  ayah: number;
}

const URDU_DIGIT_MAP: Readonly<Record<string, string>> = Object.freeze({
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
});

const INDIC_DIGIT_RE = /[۰-۹٠-٩]/g;

/**
 * Strips invisible bidi/control garbage while strictly preserving `\u200C` (ZWNJ)
 * which is orthographically meaningful in Urdu Nastaleeq compound words.
 */
const INVISIBLE_CONTROL_GARBAGE_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/**
 * Common UTF-8 Arabic/Urdu bytes erroneously decoded as Windows-1252 / Latin-1 (mojibake).
 */
const MOJIBAKE_RE =
  /(?:[\u00C2\u00C3\u00D8\u00D9\u00DB][\u0080-\u00BF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018-\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178])/;

const URDU_ARABIC_CHAR_RE =
  /^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFE\u200C]$/;

const BENIGN_NEUTRAL_CHAR_RE =
  /^[0-9.,:;!?()[\]\-—–'"/«»\u2018\u2019\u201C\u201D]$/;

const CONTAINS_URDU_ARABIC_RE =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFE]/;

const NOISE_TOKEN_SIGNAL_RE = /[A-Za-z\uFFFD~^|@#$%*_\\{}<>+=]/;

/**
 * Normalizes Urdu (`۰۱۲۳۴۵۶۷۸۹`) and Eastern-Arabic (`٠١٢٣٤٥٦٧٨٩`) digits to ASCII `0-9`.
 * Intended strictly for ayah/footnote marker parsing so Urdu display prose stays authentic.
 */
export function normalizeIndicDigitsToAscii(input: string): string {
  return String(input ?? '').replace(INDIC_DIGIT_RE, (ch) => URDU_DIGIT_MAP[ch] ?? ch);
}

/**
 * Parses and strictly validates a `"surah:ayah"` verse key (accepting ASCII, Urdu,
 * or Eastern-Arabic numerals) against the canonical 114-Surah, 6,236-Ayah bounds.
 * Rejects impossible keys such as `1:8`, `1:9`, `114:7`, `114:8`, `0:1`, `115:1`.
 */
export function parseAndValidateVerseKey(rawKey: string): ParsedVerseKey | null {
  const normalized = normalizeIndicDigitsToAscii(String(rawKey ?? '')).trim();
  const match = normalized.match(/^(\d{1,3})\s*:\s*(\d{1,3})$/);
  if (!match) return null;

  const surah = Number.parseInt(match[1], 10);
  const ayah = Number.parseInt(match[2], 10);
  if (!Number.isInteger(surah) || !Number.isInteger(ayah)) return null;
  if (surah < 1 || surah > EXPECTED_SURAH_COUNT) return null;

  const maxAyahs = EXPECTED_SURAH_AYAH_COUNTS[surah];
  if (!maxAyahs || ayah < 1 || ayah > maxAyahs) return null;

  return {
    verseKey: `${surah}:${ayah}`,
    surah,
    ayah,
  };
}

/**
 * Extracts authentic *Khazain-ul-Irfan* / *Noor-ul-Irfan* footnote indices (e.g., `ف1`, `ف2`,
 * `ف۱۲`, `(ف٣)`) in order of appearance, normalizing digits to canonical `"ف1"` format.
 */
export function extractUrduFootnoteNumbers(text: string): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const raw = String(text ?? '');
  const re = /(?:^|[\s([﴿«،۔:])ف\s*[.\-:]?\s*([0-9۰-۹٠-٩]{1,4})\b/gu;

  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const asciiNum = normalizeIndicDigitsToAscii(match[1]).replace(/^0+/, '') || '0';
    if (asciiNum === '0') continue;
    const marker = `ف${asciiNum}`;
    if (!seen.has(marker)) {
      seen.add(marker);
      ordered.push(marker);
    }
  }

  return ordered;
}

/**
 * Cleans invisible bidi/control garbage, collapses redundant spaces, preserves authentic
 * Urdu Nastaleeq punctuation (`۔`, `،`, `؟`, `﴿`, `﴾`), and strips any unsafe HTML.
 */
export function normalizeUrduDisplayText(text: string): string {
  const raw = String(text ?? '');
  if (!raw.trim()) return '';

  const strippedControl = raw
    .replace(INVISIBLE_CONTROL_GARBAGE_RE, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([۔،؟؛])/g, '$1')
    .replace(/([﴿«(])\s+/g, '$1')
    .replace(/\s+([﴾»)])/g, '$1')
    .trim();

  return sanitizeTafsirHtml(strippedControl);
}

/**
 * Deterministic Urdu script & OCR integrity scorer.
 * Hard-fails (`passed: false`) if:
 *  - text contains `\uFFFD` replacement characters or Latin-1/UTF-8 mojibake
 *  - text has `< 10` non-whitespace characters
 *  - Urdu/Arabic Unicode script ratio `< 0.75`
 *  - text contains `>= 3` consecutive Latin/garbage OCR noise tokens
 * Passes (`passed: true`) strictly when zero hard-fail reasons exist and `score >= 0.90`.
 */
export function scoreUrduTafsirText(text: string): UrduOcrQualityResult {
  const reasons: string[] = [];
  const raw = String(text ?? '');

  // Strip allowed/raw HTML tags and entities to inspect visible text strictly
  const visible = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(INVISIBLE_CONTROL_GARBAGE_RE, '')
    .trim();

  if (raw.includes('\uFFFD') || visible.includes('\uFFFD')) {
    reasons.push('contains_replacement_char');
  }

  if (MOJIBAKE_RE.test(visible)) {
    reasons.push('contains_mojibake');
  }

  let nonWhitespaceLength = 0;
  let urduArabicCount = 0;
  let benignNeutralCount = 0;
  let nonUrduNoiseCount = 0;

  for (const ch of visible) {
    if (/\s/.test(ch)) continue;
    nonWhitespaceLength += 1;
    if (URDU_ARABIC_CHAR_RE.test(ch)) {
      urduArabicCount += 1;
    } else if (BENIGN_NEUTRAL_CHAR_RE.test(ch)) {
      benignNeutralCount += 1;
    } else {
      nonUrduNoiseCount += 1;
    }
  }

  if (nonWhitespaceLength < URDU_MIN_VISIBLE_LENGTH) {
    reasons.push('text_too_short');
  }

  const signalTotal = urduArabicCount + nonUrduNoiseCount;
  const allowableNeutral = Math.min(
    benignNeutralCount,
    Math.floor(urduArabicCount * 0.25)
  );
  const effectiveDenom = Math.max(1, nonWhitespaceLength - allowableNeutral);

  const urduScriptRatio =
    urduArabicCount === 0 || signalTotal === 0
      ? 0
      : Math.min(urduArabicCount / signalTotal, urduArabicCount / effectiveDenom);

  if (urduScriptRatio < URDU_MIN_SCRIPT_RATIO) {
    reasons.push('low_urdu_script_ratio');
  }

  const tokens = visible ? visible.split(/\s+/).filter(Boolean) : [];
  let currentNoiseRun = 0;
  let maxConsecutiveNoiseTokens = 0;
  let totalNoiseTokens = 0;

  for (const token of tokens) {
    const hasUrdu = CONTAINS_URDU_ARABIC_RE.test(token);
    const hasNoiseSignal = NOISE_TOKEN_SIGNAL_RE.test(token);
    const isNoiseToken = !hasUrdu && hasNoiseSignal;

    if (isNoiseToken) {
      totalNoiseTokens += 1;
      currentNoiseRun += 1;
      if (currentNoiseRun > maxConsecutiveNoiseTokens) {
        maxConsecutiveNoiseTokens = currentNoiseRun;
      }
    } else {
      currentNoiseRun = 0;
    }
  }

  if (maxConsecutiveNoiseTokens > URDU_MAX_CONSECUTIVE_NOISE_TOKENS) {
    reasons.push('consecutive_latin_or_ocr_noise');
  }

  const noiseTokenRatio =
    tokens.length > 0 ? totalNoiseTokens / tokens.length : 1;

  let score = urduScriptRatio - noiseTokenRatio * 0.4;

  if (reasons.includes('contains_replacement_char')) {
    score = Math.min(score, 0.2);
  }
  if (reasons.includes('contains_mojibake')) {
    score = Math.min(score, 0.25);
  }
  if (reasons.includes('text_too_short')) {
    score = Math.min(score, 0.35);
  }
  if (reasons.includes('consecutive_latin_or_ocr_noise')) {
    score = Math.min(score, 0.45);
  }
  if (reasons.includes('low_urdu_script_ratio')) {
    score = Math.min(score, 0.65);
  }

  const clampedScore = Number(Math.max(0, Math.min(1, score)).toFixed(4));
  const roundedRatio = Number(Math.max(0, Math.min(1, urduScriptRatio)).toFixed(4));
  const passed = reasons.length === 0 && clampedScore >= URDU_OCR_MIN_PASS_SCORE;

  return {
    score: clampedScore,
    passed,
    reasons,
    urduScriptRatio: roundedRatio,
    nonWhitespaceLength,
    maxConsecutiveNoiseTokens,
  };
}
