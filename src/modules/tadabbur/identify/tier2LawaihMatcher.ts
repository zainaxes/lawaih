/**
 * Taffarus Unified Audio Identifier — Tier 2 Client Matcher
 *
 * Posts the 16 kHz mono WAV clip (`<= 260 KB`) from the rolling ring buffer to
 * Cloudflare Worker `POST /api/identify/audio` with `AbortController` support.
 *
 * Zero-LLM-Quran Integrity:
 *  - In `quran_cloud_boost` (or Arabic transcript hits), ONLY integer `(surah, ayah)`
 *    coordinates are returned — never raw Whisper Arabic text.
 */

import { IDENTIFY_AUDIO_API_PATH } from './config';
import type {
  IdentifyCandidateCoordinate,
  LawaihMatchedTrack,
  Tier2IdentifyMode,
  Tier2MatchOptions,
  Tier2MatchResult,
} from './types';

function resolveIdentifyEndpoint(apiBaseUrl?: string): string {
  const base = String(apiBaseUrl || '').trim().replace(/\/+$/, '');
  if (base) return `${base}${IDENTIFY_AUDIO_API_PATH}`;
  return IDENTIFY_AUDIO_API_PATH;
}

function sanitizeCoverUrl(raw: unknown): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  if (val.startsWith('/') && !val.startsWith('//')) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

function normalizeCategory(raw: unknown): 'naat' | 'bayan' | 'nasheed' {
  const s = String(raw || '').toLowerCase();
  if (s === 'bayan') return 'bayan';
  if (s === 'nasheed') return 'nasheed';
  return 'naat';
}

function parseCoordinate(raw: unknown): IdentifyCandidateCoordinate | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const surah = Number(obj.surah);
  const ayah = Number(obj.ayah);
  const score = Number(obj.confidence ?? obj.score ?? 0);
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) return null;
  if (!Number.isInteger(ayah) || ayah < 1 || ayah > 286) return null;
  return {
    surah,
    ayah,
    word: 1,
    score: Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : 0,
  };
}

/**
 * Executes Tier 2 audio identification (`ecosystem` or `quran_cloud_boost`) against
 * Taffarus's Cloudflare Worker endpoint. Aborts cleanly when `options.signal` fires.
 */
export async function runTier2LawaihMatch(
  wavBlob: Blob,
  mode: Tier2IdentifyMode = 'ecosystem',
  options?: Tier2MatchOptions
): Promise<Tier2MatchResult> {
  if (options?.signal?.aborted) {
    return {
      tier: 2,
      matched: false,
      kind: 'error',
      code: 'aborted',
      message: 'Identification cancelled.',
    };
  }

  if (!wavBlob || wavBlob.size === 0) {
    return { tier: 2, matched: false, kind: 'no_speech' };
  }

  const fetchFn = options?.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : null);
  if (!fetchFn) {
    return {
      tier: 2,
      matched: false,
      kind: 'error',
      code: 'offline',
      message: 'Network fetch is unavailable in this environment.',
    };
  }

  const formData = new FormData();
  formData.append('audio', wavBlob, 'identify.wav');
  formData.append('mode', mode);

  let response: Response;
  try {
    response = await fetchFn(resolveIdentifyEndpoint(options?.apiBaseUrl), {
      method: 'POST',
      body: formData,
      signal: options?.signal,
    });
  } catch (err) {
    const isAbort =
      options?.signal?.aborted ||
      (err instanceof Error && err.name === 'AbortError');
    if (isAbort) {
      return {
        tier: 2,
        matched: false,
        kind: 'error',
        code: 'aborted',
        message: 'Identification cancelled.',
      };
    }
    return {
      tier: 2,
      matched: false,
      kind: 'error',
      code: 'offline',
      message: 'Could not reach Taffarus catalog. Check your internet connection and try again.',
    };
  }

  if (response.status === 429) {
    return {
      tier: 2,
      matched: false,
      kind: 'error',
      code: 'rate_limited',
      message: 'Too many identification requests. Please wait a moment and try again.',
    };
  }

  if (!response.ok) {
    return {
      tier: 2,
      matched: false,
      kind: 'error',
      code: 'tier2_failed',
      message: 'Could not check Taffarus catalog right now. Please try again.',
    };
  }

  let data: Record<string, unknown>;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    return {
      tier: 2,
      matched: false,
      kind: 'error',
      code: 'tier2_failed',
      message: 'Received an invalid response from Taffarus catalog.',
    };
  }

  const status = String(data?.status || '');

  if (status === 'no_speech') {
    return { tier: 2, matched: false, kind: 'no_speech' };
  }

  if (status === 'quran_locked') {
    const coord = parseCoordinate(data);
    if (!coord) {
      return { tier: 2, matched: false, kind: 'no_speech' };
    }
    return {
      tier: 2,
      matched: true,
      kind: 'quran_locked',
      coordinate: coord,
    };
  }

  if (status === 'quran_ambiguous') {
    const rawList = Array.isArray(data.candidates) ? data.candidates : [];
    const candidates = rawList
      .map(parseCoordinate)
      .filter((c): c is IdentifyCandidateCoordinate => c !== null)
      .slice(0, 4);
    if (candidates.length === 0) {
      return { tier: 2, matched: false, kind: 'no_speech' };
    }
    return {
      tier: 2,
      matched: false,
      kind: 'quran_ambiguous',
      candidates,
    };
  }

  if (status === 'lawaih_track' && data.track && typeof data.track === 'object') {
    const t = data.track as Record<string, unknown>;
    const id = String(t.id || '').trim();
    const title = String(t.title || '').trim();
    if (!id || !title) {
      return { tier: 2, matched: false, kind: 'no_speech' };
    }
    const track: LawaihMatchedTrack = {
      id,
      title,
      scholar_name: String(t.scholar_name || 'Taffarus Scholar').trim(),
      category: normalizeCategory(t.category),
      cover_url: sanitizeCoverUrl(t.cover_url),
      matched_ms: Math.max(0, Math.round(Number(t.matched_ms) || 0)),
      confidence: Number.isFinite(Number(t.confidence))
        ? Math.max(0, Math.min(1, Number(t.confidence)))
        : 0.7,
    };
    return {
      tier: 2,
      matched: true,
      kind: 'lawaih_track',
      track,
    };
  }

  if (status === 'not_in_ecosystem') {
    return {
      tier: 2,
      matched: false,
      kind: 'not_in_ecosystem',
      transcript: String(data.transcript || '').trim(),
      detected_language: String(data.detected_language || 'unknown').trim(),
      cleaned_query: String(data.cleaned_query || '').trim(),
    };
  }

  return { tier: 2, matched: false, kind: 'no_speech' };
}
