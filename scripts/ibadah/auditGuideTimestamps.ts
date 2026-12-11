/**
 * Lawaih Tadabbur — 17-Guide Timestamp & Cloudflare R2 Video Health QA Harness (`auditGuideTimestamps.ts`)
 *
 * Audits every canonical Ibadah guide across every variant (`default`, `men`, `women`,
 * `adult_male`, `adult_female`, `minor_boy`, `minor_girl`):
 *  - Hard-fails if any step has `startSec < 0`
 *  - Hard-fails if `endSec <= startSec`
 *  - Hard-fails if `endSec > video.durationSec`
 *  - Hard-fails on overlapping step clips (`next.startSec < prev.endSec`)
 *  - Hard-fails on placeholder clips (`endSec - startSec < 3` seconds unless whitelisted)
 *  - Hard-fails if `video.r2Key` is missing or invalid
 *  - Prints a clean structured coverage table (Guide ID, Variant, R2 Key, Steps, Covered Sec, Overlaps, Gaps)
 *  - Optional `--check-r2-head` flag sends a `HEAD` request to `${R2_PUBLIC_BASE_URL}/${r2Key}`
 *    and verifies HTTP 200 + `Accept-Ranges: bytes` + `Content-Type: video/mp4`.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CANONICAL_GUIDE_REGISTRY } from '../../src/modules/tadabbur/ibadah/data/canonicalGuideRegistry';

type CanonicalGuideRegistryEntry = (typeof CANONICAL_GUIDE_REGISTRY)[number];
import { GOLDEN_SEED_PACK } from '../../src/modules/tadabbur/ibadah/data/goldenSeedPack';
import {
  getConfiguredR2BaseUrl,
  isValidR2MediaKey,
  resolveR2VideoUrl,
} from '../../src/modules/tadabbur/ibadah/media/useTimestampVideoEngine';
import type {
  GuideRecord,
  GuideStep,
  GuideVariantKey,
  GuideVideoConfig,
  IbadahPackV1,
} from '../../src/modules/tadabbur/ibadah/types/ibadah.types';

export const MIN_CLIP_DURATION_SEC = 3;

export type TimestampIssueCode =
  | 'NEGATIVE_START'
  | 'NON_POSITIVE_DURATION'
  | 'EXCEEDS_VIDEO_DURATION'
  | 'OVERLAPPING_CLIP'
  | 'PLACEHOLDER_SHORT_CLIP'
  | 'MISSING_R2_KEY'
  | 'R2_HEAD_FAILED';

export interface TimestampAuditIssue {
  guideId: string;
  variantKey: string;
  stepNo?: number;
  code: TimestampIssueCode;
  message: string;
}

export interface VariantCoverageRow {
  guideId: string;
  variantKey: string;
  r2Key: string;
  durationSec: number;
  stepCount: number;
  coveredSec: number;
  overlapCount: number;
  gapCount: number;
  status: 'PASS' | 'PENDING_SHARD' | 'FAIL';
}

export interface AuditGuidesOptions {
  registry?: readonly CanonicalGuideRegistryEntry[];
  whitelistShortClips?: ReadonlySet<string>;
  checkR2Head?: boolean;
  r2BaseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface AuditGuidesResult {
  ok: boolean;
  rows: VariantCoverageRow[];
  issues: TimestampAuditIssue[];
  r2HeadChecked: number;
}

export interface R2HeadCheckResult {
  ok: boolean;
  status: number;
  acceptRanges?: string | null;
  contentType?: string | null;
  error?: string;
}

export async function checkR2VideoHead(
  r2Key: string,
  options: { r2BaseUrl?: string; fetchImpl?: typeof fetch } = {}
): Promise<R2HeadCheckResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  if (!isValidR2MediaKey(r2Key)) {
    return { ok: false, status: 0, error: `Invalid R2 key "${r2Key}"` };
  }
  const url = resolveR2VideoUrl(r2Key, options.r2BaseUrl);
  try {
    const res = await fetchImpl(url, { method: 'HEAD' });
    const acceptRanges = res.headers.get('accept-ranges');
    const contentType = res.headers.get('content-type');
    if (res.status !== 200) {
      return {
        ok: false,
        status: res.status,
        acceptRanges,
        contentType,
        error: `HTTP ${res.status}`,
      };
    }
    if (!acceptRanges || !acceptRanges.toLowerCase().includes('bytes')) {
      return {
        ok: false,
        status: res.status,
        acceptRanges,
        contentType,
        error: `Missing Accept-Ranges: bytes (got "${acceptRanges ?? 'none'}")`,
      };
    }
    if (!contentType || !contentType.toLowerCase().includes('video/mp4')) {
      return {
        ok: false,
        status: res.status,
        acceptRanges,
        contentType,
        error: `Invalid Content-Type (expected video/mp4, got "${contentType ?? 'none'}")`,
      };
    }
    return {
      ok: true,
      status: res.status,
      acceptRanges,
      contentType,
    };
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message };
  }
}

function auditStepClips(params: {
  guideId: string;
  variantKey: string;
  video: GuideVideoConfig;
  steps: readonly GuideStep[];
  whitelistShortClips: ReadonlySet<string>;
}): { issues: TimestampAuditIssue[]; coveredSec: number; overlapCount: number; gapCount: number } {
  const { guideId, variantKey, video, steps, whitelistShortClips } = params;
  const issues: TimestampAuditIssue[] = [];

  if (!isValidR2MediaKey(video?.r2Key)) {
    issues.push({
      guideId,
      variantKey,
      code: 'MISSING_R2_KEY',
      message: `Canonical video.r2Key is missing or invalid ("${String(video?.r2Key ?? '')}")`,
    });
  }

  let coveredSec = 0;
  let overlapCount = 0;
  let gapCount = 0;

  const sortedSteps = [...steps].sort((a, b) => a.stepNo - b.stepNo);

  for (let i = 0; i < sortedSteps.length; i++) {
    const step = sortedSteps[i];
    const clip = step.clip;
    const whitelistKey = `${guideId}:${variantKey}:${step.stepNo}`;

    if (!clip || typeof clip.startSec !== 'number' || !Number.isFinite(clip.startSec) || clip.startSec < 0) {
      issues.push({
        guideId,
        variantKey,
        stepNo: step.stepNo,
        code: 'NEGATIVE_START',
        message: `Step ${step.stepNo} has invalid startSec (${String(clip?.startSec)})`,
      });
      continue;
    }

    if (typeof clip.endSec !== 'number' || !Number.isFinite(clip.endSec) || clip.endSec <= clip.startSec) {
      issues.push({
        guideId,
        variantKey,
        stepNo: step.stepNo,
        code: 'NON_POSITIVE_DURATION',
        message: `Step ${step.stepNo} endSec (${String(clip.endSec)}) must be strictly > startSec (${clip.startSec})`,
      });
      continue;
    }

    const span = clip.endSec - clip.startSec;
    coveredSec += span;

    if (video.durationSec > 0 && clip.endSec > video.durationSec) {
      issues.push({
        guideId,
        variantKey,
        stepNo: step.stepNo,
        code: 'EXCEEDS_VIDEO_DURATION',
        message: `Step ${step.stepNo} endSec (${clip.endSec}s) exceeds video.durationSec (${video.durationSec}s)`,
      });
    }

    if (span < MIN_CLIP_DURATION_SEC && !whitelistShortClips.has(whitelistKey)) {
      issues.push({
        guideId,
        variantKey,
        stepNo: step.stepNo,
        code: 'PLACEHOLDER_SHORT_CLIP',
        message: `Step ${step.stepNo} clip span (${span.toFixed(1)}s) is under ${MIN_CLIP_DURATION_SEC}s minimum`,
      });
    }

    if (i > 0) {
      const prev = sortedSteps[i - 1];
      if (prev.clip && clip.startSec < prev.clip.endSec) {
        overlapCount += 1;
        issues.push({
          guideId,
          variantKey,
          stepNo: step.stepNo,
          code: 'OVERLAPPING_CLIP',
          message: `Step ${step.stepNo} startSec (${clip.startSec}s) overlaps Step ${prev.stepNo} endSec (${prev.clip.endSec}s)`,
        });
      } else if (prev.clip && clip.startSec > prev.clip.endSec) {
        gapCount += 1;
      }
    }
  }

  return { issues, coveredSec, overlapCount, gapCount };
}

export async function auditGuides(
  guides: readonly GuideRecord[],
  options: AuditGuidesOptions = {}
): Promise<AuditGuidesResult> {
  const registry = options.registry ?? CANONICAL_GUIDE_REGISTRY;
  const whitelistShortClips = options.whitelistShortClips ?? new Set<string>();
  const checkR2Head = options.checkR2Head ?? false;
  const r2BaseUrl = getConfiguredR2BaseUrl(options.r2BaseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;

  const guidesById = new Map<string, GuideRecord>();
  for (const g of guides) {
    guidesById.set(g.id, g);
  }

  const rows: VariantCoverageRow[] = [];
  const issues: TimestampAuditIssue[] = [];
  const r2KeysToVerify = new Map<string, { guideId: string; variantKey: string }>();

  // 1. Audit all 17 canonical registry guides (combining populated steps when available)
  const visitedIds = new Set<string>();
  for (const reg of registry) {
    visitedIds.add(reg.id);
    const fullGuide = guidesById.get(reg.id);
    const variantKeys = new Set<string>([
      ...Object.keys(reg.variants || {}),
      ...Object.keys(fullGuide?.variants || {}),
    ]);

    for (const vKey of variantKeys) {
      const fullPayload = fullGuide?.variants?.[vKey as GuideVariantKey];
      const regPayload = reg.variants?.[vKey as GuideVariantKey];
      const video = fullPayload?.video ?? regPayload?.video;

      if (!video) continue;

      if (video.r2Key) {
        r2KeysToVerify.set(video.r2Key, { guideId: reg.id, variantKey: vKey });
      }
      if (video.altLanguageVideo?.r2Key) {
        r2KeysToVerify.set(video.altLanguageVideo.r2Key, {
          guideId: reg.id,
          variantKey: `${vKey}:alt`,
        });
      }

      const steps = fullPayload?.steps ?? [];
      if (steps.length === 0) {
        const hasValidKey = isValidR2MediaKey(video.r2Key);
        rows.push({
          guideId: reg.id,
          variantKey: vKey,
          r2Key: video.r2Key ?? '',
          durationSec: video.durationSec,
          stepCount: 0,
          coveredSec: 0,
          overlapCount: 0,
          gapCount: 0,
          status: hasValidKey ? 'PENDING_SHARD' : 'FAIL',
        });
        if (!hasValidKey) {
          issues.push({
            guideId: reg.id,
            variantKey: vKey,
            code: 'MISSING_R2_KEY',
            message: 'Canonical video.r2Key is missing or invalid',
          });
        }
        continue;
      }

      const stepAudit = auditStepClips({
        guideId: reg.id,
        variantKey: vKey,
        video,
        steps,
        whitelistShortClips,
      });
      issues.push(...stepAudit.issues);

      rows.push({
        guideId: reg.id,
        variantKey: vKey,
        r2Key: video.r2Key,
        durationSec: video.durationSec,
        stepCount: steps.length,
        coveredSec: Math.round(stepAudit.coveredSec),
        overlapCount: stepAudit.overlapCount,
        gapCount: stepAudit.gapCount,
        status: stepAudit.issues.length === 0 ? 'PASS' : 'FAIL',
      });
    }
  }

  // 2. Also audit any extra custom guides passed in `guides` not listed in `registry`
  for (const guide of guides) {
    if (visitedIds.has(guide.id)) continue;
    for (const [vKey, payload] of Object.entries(guide.variants || {})) {
      if (!payload) continue;
      if (payload.video?.r2Key) {
        r2KeysToVerify.set(payload.video.r2Key, { guideId: guide.id, variantKey: vKey });
      }
      if (payload.video?.altLanguageVideo?.r2Key) {
        r2KeysToVerify.set(payload.video.altLanguageVideo.r2Key, {
          guideId: guide.id,
          variantKey: `${vKey}:alt`,
        });
      }
      const stepAudit = auditStepClips({
        guideId: guide.id,
        variantKey: vKey,
        video: payload.video,
        steps: payload.steps ?? [],
        whitelistShortClips,
      });
      issues.push(...stepAudit.issues);
      rows.push({
        guideId: guide.id,
        variantKey: vKey,
        r2Key: payload.video?.r2Key ?? '',
        durationSec: payload.video?.durationSec ?? 0,
        stepCount: payload.steps?.length ?? 0,
        coveredSec: Math.round(stepAudit.coveredSec),
        overlapCount: stepAudit.overlapCount,
        gapCount: stepAudit.gapCount,
        status: stepAudit.issues.length === 0 ? 'PASS' : 'FAIL',
      });
    }
  }

  // 3. Optional Cloudflare R2 HEAD verification (HTTP 200 + Accept-Ranges: bytes + video/mp4)
  let r2HeadChecked = 0;
  if (checkR2Head) {
    for (const [r2Key, meta] of r2KeysToVerify.entries()) {
      r2HeadChecked += 1;
      const check = await checkR2VideoHead(r2Key, { r2BaseUrl, fetchImpl });
      if (!check.ok) {
        issues.push({
          guideId: meta.guideId,
          variantKey: meta.variantKey,
          code: 'R2_HEAD_FAILED',
          message: `R2 HEAD check failed for "${r2Key}" (${check.error ?? `HTTP ${check.status}`})`,
        });
      }
    }
  }

  return {
    ok: issues.length === 0,
    rows,
    issues,
    r2HeadChecked,
  };
}

export function formatAuditCoverageTable(rows: readonly VariantCoverageRow[]): string {
  const header = [
    'Guide ID'.padEnd(18),
    'Variant'.padEnd(14),
    'R2 Key'.padEnd(48),
    'Steps'.padStart(5),
    'Covered(s)'.padStart(10),
    'Overlaps'.padStart(8),
    'Gaps'.padStart(5),
    'Status'.padStart(14),
  ].join(' | ');
  const sep = '-'.repeat(header.length);
  const body = rows.map((r) =>
    [
      r.guideId.padEnd(18),
      r.variantKey.padEnd(14),
      (r.r2Key || '-').padEnd(48),
      String(r.stepCount).padStart(5),
      `${r.coveredSec}/${r.durationSec}`.padStart(10),
      String(r.overlapCount).padStart(8),
      String(r.gapCount).padStart(5),
      r.status.padStart(14),
    ].join(' | ')
  );
  return [header, sep, ...body].join('\n');
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return resolve(entry) === resolve(fileURLToPath(import.meta.url));
}

if (isExecutedDirectly()) {
  (async () => {
    const args = process.argv.slice(2);
    const checkR2Head = args.includes('--check-r2-head');
    const packIdx = args.indexOf('--pack');
    const packPath = packIdx >= 0 ? args[packIdx + 1] : undefined;
    const baseIdx = args.indexOf('--r2-base-url');
    const r2BaseUrl = baseIdx >= 0 ? args[baseIdx + 1] : undefined;

    let guides: GuideRecord[] = GOLDEN_SEED_PACK.guides;
    if (packPath) {
      const resolvedPack = resolve(packPath);
      if (!existsSync(resolvedPack)) {
        console.error(`[auditGuideTimestamps] Pack file not found: ${resolvedPack}`);
        process.exit(1);
      }
      const parsed = JSON.parse(readFileSync(resolvedPack, 'utf8')) as IbadahPackV1;
      guides = parsed.guides ?? [];
    }

    const result = await auditGuides(guides, { checkR2Head, r2BaseUrl });
    console.log(formatAuditCoverageTable(result.rows));
    console.log('');

    if (checkR2Head) {
      console.log(
        `[auditGuideTimestamps] Verified ${result.r2HeadChecked} unique Cloudflare R2 HEAD endpoints.`
      );
    }

    if (!result.ok) {
      console.error(`[auditGuideTimestamps] FAILED with ${result.issues.length} issue(s):`);
      for (const issue of result.issues) {
        console.error(
          `  - [${issue.code}] ${issue.guideId}.${issue.variantKey}${
            issue.stepNo ? `#step${issue.stepNo}` : ''
          }: ${issue.message}`
        );
      }
      process.exit(1);
    }

    console.log(
      `[auditGuideTimestamps] PASSED — audited ${result.rows.length} variant configurations across ${CANONICAL_GUIDE_REGISTRY.length} canonical guides.`
    );
  })();
}
