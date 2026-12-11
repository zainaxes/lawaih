/**
 * Lawaih Tadabbur — Feature #3, Phase 4: Automated Pack Integrity & Cloudflare R2 Video Health QA CLI
 *
 * Enforces strict release gates before R2 upload:
 * 1. Every E-code must match `/^E\d{3,4}[A-Z]?$/`, have zero duplicates, and include a valid `https://` citation URL.
 * 2. Every BoycottCompanyRecord must have non-empty `proofSources` / `proofUrls` with valid `https://` URLs.
 * 3. Every referenced `defaultCategory` and `subBrandCategories` entry must have a matching alternatives bucket.
 * 4. Optional `--check-r2-head` flag verifies every scholar R2 video key in `fiqhHalalGuideRegistry.ts` and `eCodes`
 *    returns HTTP 200 + `Accept-Ranges: bytes` + `Content-Type: video/mp4` via `HEAD ${R2_PUBLIC_BASE_URL}/${r2Key}`.
 *
 * Usage:
 *   npx tsx scripts/halal-scanner/auditScannerPack.ts [dist/halal-scanner/halal_boycott_pack_v1.json] [--check-r2-head]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getScannerR2BaseUrl,
  resolveScannerR2MediaUrl,
} from '../../src/modules/tadabbur/halal-scanner/components/fiqh/LazyOfficialVideoPlayer';
import { FIQH_HALAL_GUIDE_REGISTRY } from '../../src/modules/tadabbur/halal-scanner/data/fiqhHalalGuideRegistry';
import type {
  BoycottAlternative,
  BoycottBrandRecord,
  ECodeEntry,
  FiqhHalalGuideCard,
} from '../../src/modules/tadabbur/halal-scanner/types/scanner.types';
import { STRICT_ECODE_REGEX } from './buildScannerPack';
import { isValidHttpsUrl } from './importTechForPalestineCsv';

export interface AuditableECode extends ECodeEntry {
  citation?: { label?: string; url?: string };
}

export interface AuditableBoycottCompany extends BoycottBrandRecord {
  proofUrls?: string[];
}

export interface AuditableScannerPack {
  eCodes: readonly AuditableECode[];
  boycottBrands: readonly AuditableBoycottCompany[];
  alternatives?: Record<string, BoycottAlternative[]>;
  fiqhGuides?: readonly FiqhHalalGuideCard[];
}

export interface AuditScannerPackOptions {
  checkR2Head?: boolean;
  r2BaseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface AuditScannerPackResult {
  ok: boolean;
  errors: string[];
  missingAlternativeCategories: string[];
  checkedR2Keys: string[];
  stats: {
    eCodesChecked: number;
    boycottCompaniesChecked: number;
    categoriesChecked: number;
  };
}

function getECodeCitationUrl(entry: AuditableECode): string | undefined {
  return entry.citationUrl || entry.citation?.url;
}

function getBoycottUrls(company: AuditableBoycottCompany): string[] {
  const urls: string[] = [];
  if (Array.isArray(company.proofSources)) {
    for (const src of company.proofSources) {
      if (src?.url) urls.push(src.url);
    }
  }
  if (Array.isArray(company.proofUrls)) {
    for (const url of company.proofUrls) {
      if (url) urls.push(url);
    }
  }
  return urls;
}

export function collectScannerR2Keys(
  guides: readonly FiqhHalalGuideCard[] = FIQH_HALAL_GUIDE_REGISTRY,
  eCodes: readonly AuditableECode[] = []
): string[] {
  const keys = new Set<string>();
  for (const card of guides) {
    if (card.r2Key) keys.add(card.r2Key);
    if (Array.isArray(card.videoClips)) {
      for (const clip of card.videoClips) {
        if (clip.r2Key) keys.add(clip.r2Key);
      }
    }
  }
  for (const entry of eCodes) {
    if (entry.r2Key) keys.add(entry.r2Key);
  }
  return Array.from(keys);
}

export async function auditScannerPack(
  pack: AuditableScannerPack,
  options: AuditScannerPackOptions = {}
): Promise<AuditScannerPackResult> {
  const errors: string[] = [];
  const seenCodes = new Set<string>();
  const referencedCategories = new Set<string>();
  const missingAlternativeCategories = new Set<string>();

  // 1. Validate E-Codes: strict regex, zero duplicates, valid https:// citation URL
  for (const entry of pack.eCodes ?? []) {
    const code = (entry.code || '').trim();
    if (!STRICT_ECODE_REGEX.test(code)) {
      errors.push(`Invalid E-code format "${code}" (must match /^E\\d{3,4}[A-Z]?$/).`);
    }

    if (seenCodes.has(code)) {
      errors.push(`Duplicate E-code detected: "${code}".`);
    } else {
      seenCodes.add(code);
    }

    const citationUrl = getECodeCitationUrl(entry);
    if (!citationUrl || !isValidHttpsUrl(citationUrl)) {
      errors.push(`E-code "${code}" is missing a valid https:// citation URL.`);
    }

    if (entry.r2Key && !resolveScannerR2MediaUrl(entry.r2Key, options.r2BaseUrl)) {
      errors.push(`E-code "${code}" has invalid Cloudflare R2 video key "${entry.r2Key}".`);
    }
  }

  // 2. Validate Boycott Companies: non-empty valid https:// proof URLs + alternatives coverage
  for (const company of pack.boycottBrands ?? []) {
    const label = company.brandName || company.id || '<unnamed>';
    const urls = getBoycottUrls(company);

    if (urls.length === 0) {
      errors.push(`Boycott company "${label}" has empty proofSources / proofUrls.`);
    } else {
      for (const url of urls) {
        if (!isValidHttpsUrl(url)) {
          errors.push(`Boycott company "${label}" contains invalid non-https proof URL: "${url}".`);
        }
      }
    }

    const categoriesForCompany = new Set<string>();
    if (company.defaultCategory) {
      categoriesForCompany.add(company.defaultCategory);
    }
    if (company.subBrandCategories) {
      for (const catId of Object.values(company.subBrandCategories)) {
        if (catId) categoriesForCompany.add(catId);
      }
    }

    for (const catId of categoriesForCompany) {
      referencedCategories.add(catId);
      const hasTopLevel =
        Boolean(pack.alternatives?.[catId] && pack.alternatives[catId].length > 0);
      const hasCompanyCategory = Boolean(
        company.alternativesByCategory?.[catId] &&
          company.alternativesByCategory[catId].length > 0
      );
      const hasCompanyDefault =
        catId === company.defaultCategory &&
        Boolean(company.alternatives && company.alternatives.length > 0);

      if (!hasTopLevel && !hasCompanyCategory && !hasCompanyDefault) {
        missingAlternativeCategories.add(catId);
      }
    }
  }

  if (missingAlternativeCategories.size > 0) {
    const sortedMissing = Array.from(missingAlternativeCategories).sort();
    errors.push(
      `Missing alternatives for referenced BoycottCategoryId(s): ${sortedMissing.join(', ')}.`
    );
  }

  // 3. Optional Cloudflare R2 HEAD health check (HTTP 200 + Accept-Ranges: bytes + Content-Type: video/mp4)
  const checkedR2Keys: string[] = [];
  if (options.checkR2Head) {
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    const baseUrl = getScannerR2BaseUrl(options.r2BaseUrl);
    const r2Keys = collectScannerR2Keys(
      pack.fiqhGuides ?? FIQH_HALAL_GUIDE_REGISTRY,
      pack.eCodes ?? []
    );

    for (const r2Key of r2Keys) {
      checkedR2Keys.push(r2Key);
      const url = resolveScannerR2MediaUrl(r2Key, baseUrl);
      if (!url) {
        errors.push(`Invalid Cloudflare R2 key "${r2Key}".`);
        continue;
      }
      try {
        const res = await fetchImpl(url, { method: 'HEAD' });
        const acceptRanges = res.headers.get('accept-ranges') ?? '';
        const contentType = res.headers.get('content-type') ?? '';
        if (res.status !== 200) {
          errors.push(`R2 HEAD check failed for "${r2Key}" (HTTP ${res.status}).`);
        } else if (!acceptRanges.toLowerCase().includes('bytes')) {
          errors.push(
            `R2 HEAD check failed for "${r2Key}" (missing Accept-Ranges: bytes, got "${acceptRanges || 'none'}").`
          );
        } else if (!contentType.toLowerCase().includes('video/mp4')) {
          errors.push(
            `R2 HEAD check failed for "${r2Key}" (expected video/mp4, got "${contentType || 'none'}").`
          );
        }
      } catch (err) {
        errors.push(
          `R2 HEAD request error for "${r2Key}": ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    missingAlternativeCategories: Array.from(missingAlternativeCategories).sort(),
    checkedR2Keys,
    stats: {
      eCodesChecked: (pack.eCodes ?? []).length,
      boycottCompaniesChecked: (pack.boycottBrands ?? []).length,
      categoriesChecked: referencedCategories.size,
    },
  };
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2);
  const checkR2Head = args.includes('--check-r2-head');
  const baseIdx = args.indexOf('--r2-base-url');
  const r2BaseUrl = baseIdx >= 0 ? args[baseIdx + 1] : undefined;
  const packPathArg = args.find((a, idx) => !a.startsWith('--') && idx !== baseIdx + 1);
  const packPath = path.resolve(
    packPathArg ?? 'dist/halal-scanner/halal_boycott_pack_v1.json'
  );

  if (!fs.existsSync(packPath)) {
    console.error(`[auditScannerPack] Pack file not found: ${packPath}`);
    process.exit(1);
  }

  const parsed = JSON.parse(fs.readFileSync(packPath, 'utf8')) as AuditableScannerPack;
  const result = await auditScannerPack(parsed, { checkR2Head, r2BaseUrl });

  if (!result.ok) {
    console.error(`[auditScannerPack] FAILED with ${result.errors.length} integrity error(s):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `[auditScannerPack] PASS — ${result.stats.eCodesChecked} E-codes, ${result.stats.boycottCompaniesChecked} boycott companies, ${result.stats.categoriesChecked} alternative categories verified.`
  );
  if (checkR2Head) {
    console.log(
      `[auditScannerPack] R2 HEAD verified ${result.checkedR2Keys.length} scholar video(s).`
    );
  }
}

const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  void runCli();
}
