/**
 * Lawaih Internationalization & Script Isolation Engine — Phase 5 (Final)
 * Automated Pre-Release Static & Contract Audit CLI
 * (`scripts/language/auditI18nAndNastaleeq.ts`)
 *
 * Run locally or in GitHub Actions:
 *   npx tsx scripts/language/auditI18nAndNastaleeq.ts
 *
 * Exits with code 0 when all release invariants pass, or code 1 on any violation.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enDictionary } from '../../src/modules/language/i18n/dictionaries/en';
import { urDictionary } from '../../src/modules/language/i18n/dictionaries/ur';
import { TYPOGRAPHY_TOKEN_MATRIX } from '../../src/modules/language/registry/typographyTokens';
import type {
  ScriptProfile,
  TypographyRole,
  TypographyStyleToken,
} from '../../src/modules/language/types/language.types';

export interface AuditFailure {
  check: 'dictionary_parity' | 'nastaleeq_safety' | 'script_and_ltr_lock';
  code: string;
  message: string;
}

export interface AuditCheckSummary {
  id: 'dictionary_parity' | 'nastaleeq_safety' | 'script_and_ltr_lock';
  label: string;
  passed: boolean;
  failureCount: number;
}

export interface I18nNastaleeqAuditReport {
  passed: boolean;
  checks: AuditCheckSummary[];
  failures: AuditFailure[];
  stats: {
    enKeyCount: number;
    urKeyCount: number;
    nastaleeqRolesChecked: number;
    ltrSurfacesChecked: number;
  };
}

export interface AuditOverrides {
  enDict?: Record<string, unknown>;
  urDict?: Record<string, unknown>;
  typographyMatrix?: Record<
    ScriptProfile,
    Record<TypographyRole, TypographyStyleToken>
  >;
  safetyCss?: string;
  fontsCss?: string;
  untranslatedAllowlist?: readonly string[];
}

const DEFAULT_UNTRANSLATED_ALLOWLIST = new Set<string>(['Lawaih']);

const REQUIRED_LTR_SURFACES = [
  'audio-player',
  'video-scrubber',
  'clips-stage',
  'mushaf-page',
  'barcode-scanner',
] as const;

const TYPOGRAPHY_ROLES: readonly TypographyRole[] = [
  'control',
  'badge',
  'heading',
  'body',
];

function resolveLanguageModuleDir(): string {
  try {
    const currentFile = fileURLToPath(import.meta.url);
    return path.resolve(path.dirname(currentFile), '../../src/modules/language');
  } catch {
    return path.resolve(process.cwd(), 'src/modules/language');
  }
}

function readDefaultCssFile(filename: string): string {
  const fullPath = path.join(resolveLanguageModuleDir(), 'styles', filename);
  return fs.readFileSync(fullPath, 'utf8');
}

function flattenDictionary(
  obj: Record<string, unknown>,
  prefix = ''
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenDictionary(value as Record<string, unknown>, fullKey));
    } else if (typeof value === 'string') {
      result[fullKey] = value;
    } else {
      result[fullKey] = '';
    }
  }
  return result;
}

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g) ?? [];
  return matches
    .map((token) => token.replace(/\s+/g, ''))
    .sort();
}

function isAccidentalUntranslatedEnglish(
  urValue: string,
  allowlist: ReadonlySet<string>
): boolean {
  const trimmed = urValue.trim();
  if (!trimmed || allowlist.has(trimmed)) {
    return false;
  }

  // Strip interpolation tokens like `{{count}}`, `{{lang}}`
  const withoutPlaceholders = trimmed.replace(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g, '').trim();
  if (!withoutPlaceholders) {
    return false;
  }

  const hasArabicOrUrduScript = /[\u0600-\u06FF]/.test(withoutPlaceholders);
  const hasLatinWord = /[A-Za-z]{2,}/.test(withoutPlaceholders);
  return !hasArabicOrUrduScript && hasLatinWord;
}

/**
 * Programmatic CI audit runner verifying:
 *  - Check 1: 100% Dictionary Key Parity, Placeholder Match & Untranslated String Audit
 *  - Check 2: Nastaleeq Anti-Clipping, Zero-Tracking & Font-Face Isolation Audit
 *  - Check 3: 3-Script Quran Mushaf Lock & Permanent LTR Media/Geometry Lock Audit
 */
export function auditI18nAndNastaleeq(
  overrides: AuditOverrides = {}
): I18nNastaleeqAuditReport {
  const failures: AuditFailure[] = [];

  const enSource = (overrides.enDict ?? enDictionary) as Record<string, unknown>;
  const urSource = (overrides.urDict ?? urDictionary) as Record<string, unknown>;
  const typographyMatrix = (overrides.typographyMatrix ??
    TYPOGRAPHY_TOKEN_MATRIX) as Record<
    ScriptProfile,
    Record<TypographyRole, TypographyStyleToken>
  >;
  const safetyCss = overrides.safetyCss ?? readDefaultCssFile('lawaih-i18n-safety.css');
  const fontsCss = overrides.fontsCss ?? readDefaultCssFile('lawaih-fonts.css');
  const allowlist = overrides.untranslatedAllowlist
    ? new Set(overrides.untranslatedAllowlist)
    : DEFAULT_UNTRANSLATED_ALLOWLIST;

  // =========================================================================
  // CHECK 1: 100% Dictionary Key Parity, Placeholder Match & Urdu Coverage
  // =========================================================================
  const enFlat = flattenDictionary(enSource);
  const urFlat = flattenDictionary(urSource);
  const enKeys = Object.keys(enFlat);
  const urKeys = Object.keys(urFlat);

  for (const key of enKeys) {
    const enVal = enFlat[key];
    const urVal = urFlat[key];

    if (!enVal || enVal.trim().length === 0) {
      failures.push({
        check: 'dictionary_parity',
        code: 'EMPTY_EN_KEY',
        message: `English dictionary key "${key}" is empty.`,
      });
    }

    if (typeof urVal !== 'string' || urVal.trim().length === 0) {
      failures.push({
        check: 'dictionary_parity',
        code: 'MISSING_UR_KEY',
        message: `Urdu dictionary is missing or has empty value for key "${key}".`,
      });
      continue;
    }

    const enParams = extractPlaceholders(enVal);
    const urParams = extractPlaceholders(urVal);
    if (enParams.join(',') !== urParams.join(',')) {
      failures.push({
        check: 'dictionary_parity',
        code: 'PLACEHOLDER_MISMATCH',
        message: `Placeholder mismatch on key "${key}": en=[${enParams.join(', ')}] vs ur=[${urParams.join(', ')}].`,
      });
    }

    if (isAccidentalUntranslatedEnglish(urVal, allowlist)) {
      failures.push({
        check: 'dictionary_parity',
        code: 'UNTRANSLATED_ENGLISH_IN_UR',
        message: `Urdu key "${key}" appears to contain untranslated English text: "${urVal}".`,
      });
    }
  }

  for (const key of urKeys) {
    if (!(key in enFlat)) {
      failures.push({
        check: 'dictionary_parity',
        code: 'EXTRA_UR_KEY',
        message: `Urdu dictionary contains extra key "${key}" not present in en.ts.`,
      });
    }
  }

  // =========================================================================
  // CHECK 2: Nastaleeq Anti-Clipping, Zero-Tracking & Font-Face Isolation
  // =========================================================================
  const urduTokens = typographyMatrix.urdu_nastaleeq;
  for (const role of TYPOGRAPHY_ROLES) {
    const token = urduTokens?.[role];
    if (!token) {
      failures.push({
        check: 'nastaleeq_safety',
        code: 'MISSING_URDU_TOKEN',
        message: `Missing urdu_nastaleeq typography token for role "${role}".`,
      });
      continue;
    }

    if (token.letterSpacing !== 0) {
      failures.push({
        check: 'nastaleeq_safety',
        code: 'URDU_NONZERO_LETTER_SPACING',
        message: `urdu_nastaleeq.${role} has non-zero letterSpacing (${token.letterSpacing}); must strictly equal 0.`,
      });
    }

    if (token.overflow !== 'visible') {
      failures.push({
        check: 'nastaleeq_safety',
        code: 'URDU_OVERFLOW_NOT_VISIBLE',
        message: `urdu_nastaleeq.${role} overflow is "${String(token.overflow)}"; must strictly equal "visible".`,
      });
    }

    if (token.lineHeight < 2.0) {
      failures.push({
        check: 'nastaleeq_safety',
        code: 'URDU_LINE_HEIGHT_TOO_TIGHT',
        message: `urdu_nastaleeq.${role} lineHeight (${token.lineHeight}) is below minimum 2.0.`,
      });
    }

    if (role === 'body' && token.lineHeight < 2.5) {
      failures.push({
        check: 'nastaleeq_safety',
        code: 'URDU_BODY_LINE_HEIGHT_TOO_TIGHT',
        message: `urdu_nastaleeq.body lineHeight (${token.lineHeight}) must be >= 2.5.`,
      });
    }
  }

  // Verify global safety CSS enforces Nastaleeq rules
  if (!/\[data-app-lang="ur"\]\s*\{[\s\S]*?--lawaih-body-lh:\s*2\.5\s*;/.test(safetyCss)) {
    failures.push({
      check: 'nastaleeq_safety',
      code: 'CSS_MISSING_URDU_BODY_LH',
      message: 'lawaih-i18n-safety.css must set --lawaih-body-lh: 2.5 under [data-app-lang="ur"].',
    });
  }
  if (!/\.lawaih-script-urdu\s*\{[\s\S]*?letter-spacing:\s*0\s*!important\s*;/.test(safetyCss)) {
    failures.push({
      check: 'nastaleeq_safety',
      code: 'CSS_MISSING_URDU_ZERO_TRACKING',
      message: '.lawaih-script-urdu must enforce letter-spacing: 0 !important.',
    });
  }
  if (!/\.lawaih-script-urdu\s*\{[\s\S]*?overflow:\s*visible\s*;/.test(safetyCss)) {
    failures.push({
      check: 'nastaleeq_safety',
      code: 'CSS_MISSING_URDU_OVERFLOW_VISIBLE',
      message: '.lawaih-script-urdu must enforce overflow: visible.',
    });
  }

  // Verify lawaih-fonts.css enforces font-display: swap + Arabic/Urdu unicode-range isolation
  const fontFaceBlocks = fontsCss.match(/@font-face\s*\{[\s\S]*?\}/g) ?? [];
  const nastaleeqBlocks = fontFaceBlocks.filter((block) =>
    /font-family:\s*['"]?Noto Nastaliq Urdu['"]?/i.test(block)
  );
  if (nastaleeqBlocks.length === 0) {
    failures.push({
      check: 'nastaleeq_safety',
      code: 'MISSING_NASTALEEQ_FONT_FACE',
      message: 'lawaih-fonts.css is missing @font-face declarations for Noto Nastaliq Urdu.',
    });
  } else {
    for (let i = 0; i < nastaleeqBlocks.length; i += 1) {
      const block = nastaleeqBlocks[i];
      if (!/font-display:\s*swap\s*;/i.test(block)) {
        failures.push({
          check: 'nastaleeq_safety',
          code: 'FONT_FACE_MISSING_SWAP',
          message: `Noto Nastaliq Urdu @font-face #${i + 1} must declare font-display: swap.`,
        });
      }
      if (!/unicode-range:[\s\S]*?U\+0600-06FF/i.test(block)) {
        failures.push({
          check: 'nastaleeq_safety',
          code: 'FONT_FACE_MISSING_UNICODE_RANGE',
          message: `Noto Nastaliq Urdu @font-face #${i + 1} must isolate Arabic/Urdu via unicode-range containing U+0600-06FF.`,
        });
      }
    }
  }

  // =========================================================================
  // CHECK 3: 3-Script Quran Lock & Permanent LTR Media/Geometry Lock Audit
  // =========================================================================
  const quranTokens = typographyMatrix.quran_arabic;
  for (const role of TYPOGRAPHY_ROLES) {
    const token = quranTokens?.[role];
    if (!token || !token.fontFamily.includes('--lawaih-mushaf-font')) {
      failures.push({
        check: 'script_and_ltr_lock',
        code: 'QURAN_TOKEN_MISSING_MUSHAF_FONT',
        message: `quran_arabic.${role} must bind to --lawaih-mushaf-font.`,
      });
    }
    if (token && /Noto Nastaliq Urdu/i.test(token.fontFamily)) {
      failures.push({
        check: 'script_and_ltr_lock',
        code: 'QURAN_TOKEN_NASTALEEQ_BLEED',
        message: `quran_arabic.${role} must NEVER reference Noto Nastaliq Urdu.`,
      });
    }
  }

  const quranCssMatch = safetyCss.match(/\.lawaih-script-quran\s*\{([\s\S]*?)\}/);
  if (
    !quranCssMatch ||
    !quranCssMatch[1].includes('--lawaih-mushaf-font') ||
    /Noto Nastaliq Urdu/i.test(quranCssMatch[1])
  ) {
    failures.push({
      check: 'script_and_ltr_lock',
      code: 'CSS_QURAN_MUSHAF_LOCK_BROKEN',
      message: '.lawaih-script-quran must bind to --lawaih-mushaf-font with zero Nastaleeq bleed.',
    });
  }

  // Find the LTR lock block containing `direction: ltr !important;`
  const ltrLockRuleMatch = safetyCss.match(
    /([^{}]+)\{\s*[^}]*direction:\s*ltr\s*!important\s*;[^}]*\}/
  );
  const ltrSelectorText = ltrLockRuleMatch ? ltrLockRuleMatch[1] : '';
  for (const surface of REQUIRED_LTR_SURFACES) {
    if (!ltrSelectorText.includes(`[data-lawaih-surface="${surface}"]`)) {
      failures.push({
        check: 'script_and_ltr_lock',
        code: 'MISSING_LTR_SURFACE_LOCK',
        message: `Protected surface "${surface}" is missing from direction: ltr !important lock in lawaih-i18n-safety.css.`,
      });
    }
  }

  const buildCheckSummary = (
    id: AuditCheckSummary['id'],
    label: string
  ): AuditCheckSummary => {
    const count = failures.filter((f) => f.check === id).length;
    return { id, label, passed: count === 0, failureCount: count };
  };

  const checks: AuditCheckSummary[] = [
    buildCheckSummary('dictionary_parity', 'Dictionary Key Parity, Placeholders & Urdu Coverage'),
    buildCheckSummary('nastaleeq_safety', 'Nastaleeq Anti-Clipping, Zero-Tracking & Font-Face Isolation'),
    buildCheckSummary('script_and_ltr_lock', '3-Script Quran Mushaf Lock & Permanent LTR Surface Lock'),
  ];

  return {
    passed: failures.length === 0,
    checks,
    failures,
    stats: {
      enKeyCount: enKeys.length,
      urKeyCount: urKeys.length,
      nastaleeqRolesChecked: TYPOGRAPHY_ROLES.length,
      ltrSurfacesChecked: REQUIRED_LTR_SURFACES.length,
    },
  };
}

export const runI18nAndNastaleeqAudit = auditI18nAndNastaleeq;

export function formatAuditReport(report: I18nNastaleeqAuditReport): string {
  const lines: string[] = [
    '=== Lawaih I18n, 3-Script & Nastaleeq Release Audit ===',
    `Keys audited: EN=${report.stats.enKeyCount}, UR=${report.stats.urKeyCount} | Nastaleeq roles=${report.stats.nastaleeqRolesChecked} | LTR surfaces=${report.stats.ltrSurfacesChecked}`,
  ];

  for (const check of report.checks) {
    const badge = check.passed ? '[PASS]' : `[FAIL: ${check.failureCount}]`;
    lines.push(`  ${badge} ${check.label}`);
  }

  if (report.failures.length > 0) {
    lines.push('Violations:');
    for (const failure of report.failures) {
      lines.push(`  - [${failure.code}] ${failure.message}`);
    }
  }

  lines.push(`Result: ${report.passed ? 'RELEASE GATE PASSED' : 'RELEASE GATE FAILED'}`);
  return lines.join('\n');
}

function isExecutedDirectly(): boolean {
  try {
    const currentFile = path.resolve(fileURLToPath(import.meta.url));
    const entryArg = process.argv[1] ? path.resolve(process.argv[1]) : '';
    return currentFile === entryArg;
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  const report = auditI18nAndNastaleeq();
  process.stdout.write(`${formatAuditReport(report)}\n`);
  process.exit(report.passed ? 0 : 1);
}
