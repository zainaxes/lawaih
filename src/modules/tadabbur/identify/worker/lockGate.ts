/**
 * Taffarus Unified Audio Identifier — Pure Lock Gate & Coordinate Normalizer
 *
 * Strictly zero DOM/Worker dependencies so unit tests (`tsx --test`) can verify
 * Mutashabihat disambiguation, lock margins, and PCM16->Float32 conversion directly.
 *
 * Quran Integrity Law:
 *  - Outputs ONLY integer coordinates `(surah: 1..114, ayah: 1..286, word)` + score.
 *  - Zero raw ASR text ever crosses this boundary.
 */

import type { PositionCandidate, PositionEvent } from '@tilawa/core';
import { MAX_DISAMBIGUATION_CANDIDATES, MIN_LOCK_CONFIDENCE, MIN_RUNNER_UP_MARGIN } from '../config';
import type { IdentifyCandidateCoordinate } from '../types';

export interface LockGateThresholds {
  minLockConfidence: number;
  minRunnerUpMargin: number;
}

export interface LockGateEvaluation {
  state: 'listening' | 'narrowing' | 'locked';
  candidates: IdentifyCandidateCoordinate[];
}

/**
 * Converts signed 16-bit PCM samples (`Int16Array`) to normalized `Float32Array` in `[-1, 1]`
 * for `@tilawa/core`'s `TilawaSession.pushAudio(samples, 16000)`.
 */
export function int16ToFloat32(pcm16: Int16Array): Float32Array {
  const out = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i += 1) {
    const v = pcm16[i];
    out[i] = v < 0 ? v / 32768 : v / 32767;
  }
  return out;
}

function isValidWordRef(ref: { surah?: number; ayah?: number; word?: number } | undefined | null): boolean {
  if (!ref) return false;
  return (
    Number.isInteger(ref.surah) &&
    (ref.surah as number) >= 1 &&
    (ref.surah as number) <= 114 &&
    Number.isInteger(ref.ayah) &&
    (ref.ayah as number) >= 1 &&
    (ref.ayah as number) <= 286 &&
    Number.isInteger(ref.word) &&
    (ref.word as number) >= 0
  );
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * Extracts, validates, deduplicates (by Surah:Ayah), and ranks pure coordinate candidates
 * from a Tilawa `PositionEvent` (`observed` + `hypotheses`).
 */
export function extractCoordinatesFromPositionEvent(
  event: Pick<PositionEvent, 'observed' | 'hypotheses'>,
  maxCount: number = MAX_DISAMBIGUATION_CANDIDATES
): IdentifyCandidateCoordinate[] {
  const rawPool: PositionCandidate[] = [];
  if (Array.isArray(event.observed)) rawPool.push(...event.observed);
  if (Array.isArray(event.hypotheses)) rawPool.push(...event.hypotheses);

  const byAyahKey = new Map<string, IdentifyCandidateCoordinate>();

  for (const item of rawPool) {
    // Prefer span start ayah when locking onto a verse opening, falling back to current word
    const anchorRef = item?.word;
    if (!isValidWordRef(anchorRef)) continue;

    const score = clampScore(item.confidence);
    const key = `${anchorRef.surah}:${anchorRef.ayah}`;
    const existing = byAyahKey.get(key);

    const spanValid =
      item.span && isValidWordRef(item.span.start) && isValidWordRef(item.span.end);

    const normalized: IdentifyCandidateCoordinate = {
      surah: anchorRef.surah,
      ayah: anchorRef.ayah,
      word: Math.max(1, anchorRef.word),
      score,
      ...(spanValid
        ? {
            span: {
              start: {
                surah: item.span.start.surah,
                ayah: item.span.start.ayah,
                word: Math.max(1, item.span.start.word),
              },
              end: {
                surah: item.span.end.surah,
                ayah: item.span.end.ayah,
                word: Math.max(1, item.span.end.word),
              },
            },
          }
        : {}),
    };

    if (!existing || normalized.score > existing.score) {
      byAyahKey.set(key, normalized);
    }
  }

  return Array.from(byAyahKey.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.surah !== b.surah) return a.surah - b.surah;
      return a.ayah - b.ayah;
    })
    .slice(0, Math.max(1, maxCount));
}

/**
 * Enforces the Strict Lock Gate for Zero False Confidence on Mutashabihat:
 *  - Auto-locks ONLY when Tilawa confirms `state === 'locked'` AND
 *    `top.score >= minLockConfidence` (0.78) AND
 *    either there is no competing runner-up OR `(top.score - second.score) >= minRunnerUpMargin` (0.30).
 *  - When multiple verses compete (e.g., Bismillah, Alif Lam Mim, Ar-Rahman refrain),
 *    returns `state: 'narrowing'` with top 2..4 distinct candidates so we never guess wrong.
 */
export function evaluateLockGate(
  event: Pick<PositionEvent, 'state' | 'observed' | 'hypotheses'>,
  thresholds: LockGateThresholds = {
    minLockConfidence: MIN_LOCK_CONFIDENCE,
    minRunnerUpMargin: MIN_RUNNER_UP_MARGIN,
  }
): LockGateEvaluation {
  const candidates = extractCoordinatesFromPositionEvent(event, MAX_DISAMBIGUATION_CANDIDATES);
  if (candidates.length === 0) {
    return { state: 'listening', candidates: [] };
  }

  const top = candidates[0];
  const runnerUp = candidates.length > 1 ? candidates[1] : null;
  const margin = runnerUp ? top.score - runnerUp.score : 1;

  const passesLockGate =
    event.state === 'locked' &&
    top.score >= thresholds.minLockConfidence &&
    margin >= thresholds.minRunnerUpMargin;

  if (passesLockGate) {
    return { state: 'locked', candidates };
  }

  return { state: 'narrowing', candidates };
}

/**
 * Maps Tilawa's 3 sequential load stages (`reference`, `model`, `warmup`) into a
 * single smooth 0..1 progress fraction for the hairline download progress bar.
 */
export function combineLoadProgress(
  stage: 'model' | 'reference' | 'warmup',
  stageFraction: number
): number {
  const f = Math.max(0, Math.min(1, Number.isFinite(stageFraction) ? stageFraction : 0));
  if (stage === 'reference') return 0.08 * f;
  if (stage === 'model') return 0.08 + 0.84 * f;
  return 0.92 + 0.08 * f;
}
