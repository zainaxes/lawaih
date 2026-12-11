/**
 * Lawaih Tadabbur — Feature #4: Production Pack & Cloudflare R2 Video QA Audit CLI
 * (`scripts/names/auditNamesRelease.ts`)
 *
 * Enforces release gates before publishing to Cloudflare R2 & D1:
 *  1. Re-validates every entry in `names_core_v1.json` through `hanafiNameAuditLock`
 *  2. Hard-fails on duplicate canonical `NameEntry.id`s
 *  3. Verifies every `firstLetterEn` (`A–Z`) and `firstLetterUr` (`آ..ی`) against canonical alphabets
 *  4. Verifies every video in `ahkamAqiqahRegistry.ts` uses canonical `videos/baby-names/*.mp4` R2 keys
 *     and hard-fails if ANY YouTube URL (`youtube.com`, `youtu.be`, `oembed`) exists
 *  5. Prints clean Tier / Role / Origin / Gender coverage breakdown
 *  6. Optional `--check-r2-head` flag verifies every R2 MP4 returns HTTP 200 + `Accept-Ranges: bytes`
 *     + `Content-Type: video/mp4` on `R2_PUBLIC_BASE_URL`
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EN_ALPHABET, UR_ALPHABET } from '../../src/modules/tadabbur/names/constants/alphabets';
import {
  AHKAM_AQIQAH_GUIDE_REGISTRY,
  getBabyNamesR2BaseUrl,
  resolveBabyNamesR2VideoUrl,
} from '../../src/modules/tadabbur/names/data/ahkamAqiqahRegistry';
import {
  NAME_HISTORICAL_TIERS,
  NAME_ORIGINS,
  NAME_ROLE_TAGS,
  type AhkamAqiqahGuideCard,
  type NameEntry,
  type NameHistoricalTier,
  type NameOrigin,
  type NameRoleTag,
  type NamesCorePackV1,
} from '../../src/modules/tadabbur/names/types/names.types';
import {
  HanafiNameAuditError,
  validateNameEntry,
} from '../../src/modules/tadabbur/names/validators/hanafiNameAuditLock';

const VALID_EN_SET = new Set<string>(EN_ALPHABET);
const VALID_UR_SET = new Set<string>(UR_ALPHABET);
const YOUTUBE_FORBIDDEN_RE = /youtube\.com|youtu\.be|youtube-nocookie|oembed/i;

export type NamesAuditIssueCode =
  | 'HANAFI_AUDIT_LOCK_VIOLATION'
  | 'DUPLICATE_ID'
  | 'INVALID_FIRST_LETTER_EN'
  | 'INVALID_FIRST_LETTER_UR'
  | 'YOUTUBE_URL_FORBIDDEN'
  | 'INVALID_R2_VIDEO_KEY'
  | 'R2_HEAD_FAILED';

export interface NamesAuditIssue {
  code: NamesAuditIssueCode;
  targetId: string;
  message: string;
}

export interface R2HeadProbeResult {
  r2Key: string;
  url: string;
  ok: boolean;
  status: number;
  acceptRanges?: string | null;
  contentType?: string | null;
  error?: string;
}

export interface AuditNamesReleaseOptions {
  pack?: NamesCorePackV1;
  packPath?: string;
  ahkamGuides?: readonly AhkamAqiqahGuideCard[];
  checkR2Head?: boolean;
  r2BaseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface AuditNamesReleaseResult {
  ok: boolean;
  issues: NamesAuditIssue[];
  totalEntries: number;
  checkedR2Keys: string[];
  r2Probes: R2HeadProbeResult[];
  coverage: {
    gender: { boy: number; girl: number };
    tier: Record<NameHistoricalTier, number>;
    role: Record<NameRoleTag, number>;
    origin: Record<NameOrigin, number>;
  };
}

export function collectAhkamR2Keys(
  guides: readonly AhkamAqiqahGuideCard[] = AHKAM_AQIQAH_GUIDE_REGISTRY
): string[] {
  const keys = new Set<string>();
  for (const guide of guides) {
    if (guide.r2Key) keys.add(guide.r2Key);
    if (Array.isArray(guide.videos)) {
      for (const vid of guide.videos) {
        if (vid.r2Key) keys.add(vid.r2Key);
      }
    }
  }
  return Array.from(keys);
}

export async function probeR2VideoHead(
  r2Key: string,
  options: { r2BaseUrl?: string; fetchImpl?: typeof fetch } = {}
): Promise<R2HeadProbeResult> {
  const baseUrl = getBabyNamesR2BaseUrl(options.r2BaseUrl);
  const url = resolveBabyNamesR2VideoUrl(r2Key, baseUrl);
  if (!url) {
    return {
      r2Key,
      url: `${baseUrl}/${r2Key}`,
      ok: false,
      status: 0,
      error: `Invalid canonical R2 video key "${r2Key}"`,
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(url, { method: 'HEAD' });
    const acceptRanges = res.headers.get('accept-ranges');
    const contentType = res.headers.get('content-type');
    const hasBytes = Boolean(acceptRanges && acceptRanges.toLowerCase().includes('bytes'));
    const isMp4 = Boolean(contentType && contentType.toLowerCase().includes('video/mp4'));
    const ok = res.status === 200 && hasBytes && isMp4;

    return {
      r2Key,
      url,
      ok,
      status: res.status,
      acceptRanges,
      contentType,
      error: ok
        ? undefined
        : `Expected HTTP 200 + Accept-Ranges: bytes + Content-Type: video/mp4 (got ${res.status}, Accept-Ranges=${String(acceptRanges)}, Content-Type=${String(contentType)})`,
    };
  } catch (err: unknown) {
    return {
      r2Key,
      url,
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function auditNamesRelease(
  options: AuditNamesReleaseOptions = {}
): Promise<AuditNamesReleaseResult> {
  const pack: NamesCorePackV1 =
    options.pack ??
    (JSON.parse(
      readFileSync(resolve(options.packPath ?? 'dist/names/names_core_v1.json'), 'utf8')
    ) as NamesCorePackV1);

  const ahkamGuides = options.ahkamGuides ?? AHKAM_AQIQAH_GUIDE_REGISTRY;
  const issues: NamesAuditIssue[] = [];

  const genderCounts = { boy: 0, girl: 0 };
  const tierCounts = Object.fromEntries(
    NAME_HISTORICAL_TIERS.map((t) => [t, 0])
  ) as Record<NameHistoricalTier, number>;
  const roleCounts = Object.fromEntries(
    NAME_ROLE_TAGS.map((r) => [r, 0])
  ) as Record<NameRoleTag, number>;
  const originCounts = Object.fromEntries(
    NAME_ORIGINS.map((o) => [o, 0])
  ) as Record<NameOrigin, number>;

  const seenIds = new Set<string>();
  const entries: readonly NameEntry[] = Array.isArray(pack?.entries) ? pack.entries : [];

  // 1. Validate every entry in names_core_v1.json
  for (const entry of entries) {
    const id = entry?.id || '<unknown>';
    if (seenIds.has(id)) {
      issues.push({
        code: 'DUPLICATE_ID',
        targetId: id,
        message: `Duplicate NameEntry.id "${id}" detected in core pack`,
      });
    } else {
      seenIds.add(id);
    }

    try {
      validateNameEntry(entry);
    } catch (err: unknown) {
      issues.push({
        code: 'HANAFI_AUDIT_LOCK_VIOLATION',
        targetId: id,
        message: err instanceof HanafiNameAuditError ? err.message : String(err),
      });
      continue;
    }

    if (!VALID_EN_SET.has(entry.firstLetterEn)) {
      issues.push({
        code: 'INVALID_FIRST_LETTER_EN',
        targetId: id,
        message: `firstLetterEn "${entry.firstLetterEn}" is outside A–Z`,
      });
    }

    if (!VALID_UR_SET.has(entry.firstLetterUr)) {
      issues.push({
        code: 'INVALID_FIRST_LETTER_UR',
        targetId: id,
        message: `firstLetterUr "${entry.firstLetterUr}" is outside canonical 36-letter UR_ALPHABET`,
      });
    }

    genderCounts[entry.gender] += 1;
    tierCounts[entry.tier] += 1;
    roleCounts[entry.roleTag] += 1;
    originCounts[entry.origin] += 1;
  }

  // 2. Audit Ahkam & Aqiqah registry for zero YouTube URLs & strictly canonical R2 keys
  for (const guide of ahkamGuides) {
    const serialized = JSON.stringify(guide);
    if (YOUTUBE_FORBIDDEN_RE.test(serialized)) {
      issues.push({
        code: 'YOUTUBE_URL_FORBIDDEN',
        targetId: guide.id,
        message: `Forbidden YouTube reference detected in Ahkam guide "${guide.id}"`,
      });
    }

    const keysToCheck = [
      guide.r2Key,
      ...(guide.videos?.map((v) => v.r2Key) ?? []),
    ];
    for (const key of keysToCheck) {
      if (!resolveBabyNamesR2VideoUrl(key, options.r2BaseUrl)) {
        issues.push({
          code: 'INVALID_R2_VIDEO_KEY',
          targetId: guide.id,
          message: `Invalid canonical R2 video key "${key}" in guide "${guide.id}"`,
        });
      }
    }
  }

  // 3. Optional `--check-r2-head` live HEAD verification for every R2 video stream
  const checkedR2Keys = collectAhkamR2Keys(ahkamGuides);
  const r2Probes: R2HeadProbeResult[] = [];

  if (options.checkR2Head) {
    for (const key of checkedR2Keys) {
      const probe = await probeR2VideoHead(key, {
        r2BaseUrl: options.r2BaseUrl,
        fetchImpl: options.fetchImpl,
      });
      r2Probes.push(probe);
      if (!probe.ok) {
        issues.push({
          code: 'R2_HEAD_FAILED',
          targetId: key,
          message: probe.error ?? `HEAD probe failed for ${key}`,
        });
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    totalEntries: entries.length,
    checkedR2Keys,
    r2Probes,
    coverage: {
      gender: genderCounts,
      tier: tierCounts,
      role: roleCounts,
      origin: originCounts,
    },
  };
}

// CLI Entrypoint
const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const args = process.argv.slice(2);
  let packPath = 'dist/names/names_core_v1.json';
  let checkR2Head = false;
  let r2BaseUrl: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check-r2-head') {
      checkR2Head = true;
    } else if (args[i] === '--r2-base-url' && args[i + 1]) {
      r2BaseUrl = args[++i];
    } else if (!args[i].startsWith('--')) {
      packPath = args[i];
    }
  }

  void auditNamesRelease({ packPath, checkR2Head, r2BaseUrl }).then((result) => {
    console.log(
      `[auditNamesRelease] Audited ${result.totalEntries} entries (Boys: ${result.coverage.gender.boy}, Girls: ${result.coverage.gender.girl})`
    );
    console.log(
      `  Tiers  : ${Object.entries(result.coverage.tier).map(([k, v]) => `${k}=${v}`).join(', ')}`
    );
    console.log(
      `  Roles  : ${Object.entries(result.coverage.role).map(([k, v]) => `${k}=${v}`).join(', ')}`
    );
    console.log(
      `  Origins: ${Object.entries(result.coverage.origin).map(([k, v]) => `${k}=${v}`).join(', ')}`
    );
    console.log(
      `  R2 Keys: ${result.checkedR2Keys.length} verified canonical keys${checkR2Head ? ` (${result.r2Probes.filter((p) => p.ok).length}/${result.r2Probes.length} HEAD OK)` : ''}`
    );

    if (!result.ok) {
      for (const issue of result.issues) {
        console.error(`  [FAIL:${issue.code}] (${issue.targetId}) ${issue.message}`);
      }
      process.exitCode = 1;
    } else {
      console.log('[auditNamesRelease] PASS — 0 violations detected.');
    }
  });
}
