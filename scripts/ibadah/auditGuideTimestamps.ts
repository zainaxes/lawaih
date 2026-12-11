/**
 * Lawaih Tadabbur — 17-Guide Timestamp & Video Health QA Harness (`auditGuideTimestamps.ts`)
 *
 * Audits every canonical Ibadah guide across every variant (`default`, `men`, `women`,
 * `adult_male`, `adult_female`, `minor_boy`, `minor_girl`):
 *  - Hard-fails if any step has `startSec < 0`
 *  - Hard-fails if `endSec <= startSec`
 *  - Hard-fails if `endSec > video.durationSec`
 *  - Hard-fails on overlapping step clips (`next.startSec < prev.endSec`)
 *  - Hard-fails on placeholder clips (`endSec - startSec < 3` seconds unless whitelisted)
 *  - Prints a clean structured coverage table (Guide ID, Variant, YouTube ID, Steps, Covered Sec, Overlaps, Gaps)
 *  - Optional `--check-oembed` flag verifies every canonical `youtubeId` (and `altLanguageVideo`)
 *    returns HTTP 200 via YouTube's public oEmbed endpoint.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CANONICAL_GUIDE_REGISTRY,
  type CanonicalGuideRegistryEntry,
} from '../../src/modules/tadabbur/ibadah/data/canonicalGuideRegistry';
import { GOLDEN_SEED_PACK } from '../../src/modules/tadabbur/ibadah/data/goldenSeedPack';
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
  | 'MISSING_YOUTUBE_ID'
  | 'OEMBED_UNREACHABLE';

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
  youtubeId: string;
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
  checkOEmbed?: boolean;
  fetchImpl?: typeof fetch;
}

export interface AuditGuidesResult {
  ok: boolean;
  rows: VariantCoverageRow[];
  issues: TimestampAuditIssue[];
  oembedChecked: number;
}

export async function checkYouTubeOEmbed(
  youtubeId: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; title?: string; error?: string }> {
  const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${youtubeId}`
  )}&format=json`;
  try {
    const res = await fetchImpl(url);
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as { title?: string };
    return { ok: true, status: res.status, title: json?.title };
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

  if (!video?.youtubeId?.trim()) {
    issues.push({
      guideId,
      variantKey,
      code: 'MISSING_YOUTUBE_ID',
      message: 'Canonical video.youtubeId is missing',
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
  const checkOEmbed = options.checkOEmbed ?? false;
  const fetchImpl = options.fetchImpl ?? fetch;

  const guidesById = new Map<string, GuideRecord>();
  for (const g of guides) {
    guidesById.set(g.id, g);
  }

  const rows: VariantCoverageRow[] = [];
  const issues: TimestampAuditIssue[] = [];
  const youtubeIdsToVerify = new Map<string, { guideId: string; variantKey: string }>();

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

      if (video.youtubeId) {
        youtubeIdsToVerify.set(video.youtubeId, { guideId: reg.id, variantKey: vKey });
      }
      if (video.altLanguageVideo?.youtubeId) {
        youtubeIdsToVerify.set(video.altLanguageVideo.youtubeId, {
          guideId: reg.id,
          variantKey: `${vKey}:alt`,
        });
      }

      const steps = fullPayload?.steps ?? [];
      if (steps.length === 0) {
        rows.push({
          guideId: reg.id,
          variantKey: vKey,
          youtubeId: video.youtubeId,
          durationSec: video.durationSec,
          stepCount: 0,
          coveredSec: 0,
          overlapCount: 0,
          gapCount: 0,
          status: video.youtubeId ? 'PENDING_SHARD' : 'FAIL',
        });
        if (!video.youtubeId) {
          issues.push({
            guideId: reg.id,
            variantKey: vKey,
            code: 'MISSING_YOUTUBE_ID',
            message: 'Canonical video.youtubeId is missing',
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
        youtubeId: video.youtubeId,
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
      if (payload.video?.youtubeId) {
        youtubeIdsToVerify.set(payload.video.youtubeId, { guideId: guide.id, variantKey: vKey });
      }
      if (payload.video?.altLanguageVideo?.youtubeId) {
        youtubeIdsToVerify.set(payload.video.altLanguageVideo.youtubeId, {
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
        youtubeId: payload.video?.youtubeId ?? '',
        durationSec: payload.video?.durationSec ?? 0,
        stepCount: payload.steps?.length ?? 0,
        coveredSec: Math.round(stepAudit.coveredSec),
        overlapCount: stepAudit.overlapCount,
        gapCount: stepAudit.gapCount,
        status: stepAudit.issues.length === 0 ? 'PASS' : 'FAIL',
      });
    }
  }

  // 3. Optional YouTube oEmbed HTTP 200 verification
  let oembedChecked = 0;
  if (checkOEmbed) {
    for (const [youtubeId, meta] of youtubeIdsToVerify.entries()) {
      oembedChecked += 1;
      const check = await checkYouTubeOEmbed(youtubeId, fetchImpl);
      if (!check.ok) {
        issues.push({
          guideId: meta.guideId,
          variantKey: meta.variantKey,
          code: 'OEMBED_UNREACHABLE',
          message: `YouTube oEmbed check failed for "${youtubeId}" (${check.error ?? `HTTP ${check.status}`})`,
        });
      }
    }
  }

  return {
    ok: issues.length === 0,
    rows,
    issues,
    oembedChecked,
  };
}

export function formatAuditCoverageTable(rows: readonly VariantCoverageRow[]): string {
  const header = [
    'Guide ID'.padEnd(20),
    'Variant'.padEnd(14),
    'YouTube ID'.padEnd(13),
    'Steps'.padStart(5),
    'Covered(s)'.padStart(10),
    'Overlaps'.padStart(8),
    'Gaps'.padStart(5),
    'Status'.padStart(14),
  ].join(' | ');
  const sep = '-'.repeat(header.length);
  const body = rows.map((r) =>
    [
      r.guideId.padEnd(20),
      r.variantKey.padEnd(14),
      (r.youtubeId || '-').padEnd(13),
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
    const checkOEmbed = args.includes('--check-oembed');
    const packIdx = args.indexOf('--pack');
    const packPath = packIdx >= 0 ? args[packIdx + 1] : undefined;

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

    const result = await auditGuides(guides, { checkOEmbed });
    console.log(formatAuditCoverageTable(result.rows));
    console.log('');

    if (checkOEmbed) {
      console.log(`[auditGuideTimestamps] Verified ${result.oembedChecked} unique YouTube oEmbed endpoints.`);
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
