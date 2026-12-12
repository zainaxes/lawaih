/**
 * Taffarus Unified Audio Identifier — Canonical 3-Tier Contracts
 *
 * Phase 1 Scope Lock:
 *  - Tier 1 (On-Device Offline Quran Recognition via @tilawa/core/web) is ACTIVE.
 *  - Tier 2 (Taffarus Naat/Bayan/Reciter Catalog Match) is a typed no-op stub for Phase 2.
 *  - Tier 3 (Internet Fallback Search) is a typed no-op stub for Phase 3.
 *
 * Quran Integrity Law:
 *  - Identification candidates carry ONLY integer Mushaf coordinates (surah, ayah, word).
 *  - Never store or render raw ASR text as Quranic scripture.
 */

export type IdentifyTier = 1 | 2 | 3;

export type IdentifySessionState =
  | 'idle'
  | 'downloading_model'
  | 'listening'
  | 'narrowing'
  | 'checking_catalog'
  | 'cloud_boost'
  | 'locked'
  | 'ambiguous'
  | 'lawaih_track'
  | 'not_in_ecosystem'
  | 'no_match'
  | 'error';

/**
 * Pure coordinate candidate emitted by the off-thread Tilawa Web Worker
 * (or Tier 2 Noisy-Quran Cloud Boost). Strictly integer coordinates + score; zero raw ASR text.
 */
export interface IdentifyCandidateCoordinate {
  /** 1..114 */
  surah: number;
  /** 1..286 */
  ayah: number;
  /** 1-based word position within the ayah (as reported by Tilawa WordRef) */
  word: number;
  /** 0..1 confidence score */
  score: number;
  /** Optional matched span start/end coordinates for future Hifz / range highlighting */
  span?: {
    start: { surah: number; ayah: number; word: number };
    end: { surah: number; ayah: number; word: number };
  };
}

/**
 * Enriched candidate strictly hydrated from Taffarus's verified Mushaf store
 * (`quran-kanzuliman-all.json` + `surahs-meta.json`).
 */
export interface VerifiedMushafCandidate extends IdentifyCandidateCoordinate {
  ayahKey: string;
  surahNameEn: string;
  surahNameAr: string;
  /** Verbatim Uthmani Arabic text of the matched Ayah from Taffarus's verified Mushaf store */
  arabicVerse: string;
  /** Up to 5 verified continuation Arabic words from Taffarus's Mushaf store (may cross into next Ayah) */
  nextWordsArabic: string;
  /** Optional verified English translation (Kanzul Iman) */
  translationEn?: string;
}

export interface LawaihMatchedTrack {
  id: string;
  title: string;
  scholar_name: string;
  category: 'naat' | 'bayan' | 'nasheed';
  cover_url: string | null;
  matched_ms: number;
  confidence: number;
}

export interface NotInEcosystemInfo {
  transcript: string;
  detected_language: string;
  cleaned_query: string;
}

export interface ModelDownloadProgress {
  /** 0..1 combined progress fraction */
  fraction: number;
  /** Tilawa load stage or user-readable phase label */
  phase: 'model' | 'reference' | 'warmup';
  loadedBytes: number;
  totalBytes: number;
  fromCache: boolean;
}

export type IdentifyErrorCode =
  | 'mic_denied'
  | 'mic_unavailable'
  | 'insecure_context'
  | 'worker_unavailable'
  | 'model_load_failed'
  | 'inference_failed'
  | 'rate_limited'
  | 'offline'
  | 'tier2_failed'
  | 'aborted'
  | 'cancelled';

export interface IdentifyErrorInfo {
  code: IdentifyErrorCode;
  message: string;
}

export type IdentifyWorkerInMessage =
  | {
      type: 'INIT_AND_START';
      sessionId: string;
      config: {
        assetBaseUrl?: string;
        wasmPaths?: string;
        tier: 'auto' | 'lite' | 'full';
        models: 'v2';
        cacheName: string;
        minLockConfidence: number;
        minRunnerUpMargin: number;
      };
    }
  | {
      type: 'AUDIO_FRAME';
      sessionId: string;
      pcm16: ArrayBuffer;
      sampleRate: 16000;
    }
  | {
      type: 'STOP_SESSION';
      sessionId: string;
    }
  | {
      type: 'ABORT_DOWNLOAD';
    }
  | {
      type: 'DISPOSE';
    };

export type IdentifyWorkerOutMessage =
  | {
      type: 'MODEL_PROGRESS';
      fraction: number;
      phase: 'model' | 'reference' | 'warmup';
      loadedBytes: number;
      totalBytes: number;
      fromCache: boolean;
    }
  | {
      type: 'READY';
      sessionId: string;
      tier: string;
      fromCache: boolean;
    }
  | {
      type: 'CANDIDATES_UPDATE';
      sessionId: string;
      state: 'listening' | 'narrowing' | 'locked';
      candidates: IdentifyCandidateCoordinate[];
    }
  | {
      type: 'SESSION_ENDED';
      sessionId: string;
      candidates: IdentifyCandidateCoordinate[];
    }
  | {
      type: 'ERROR';
      sessionId?: string;
      code: IdentifyErrorCode;
      message: string;
    };

export type Tier1QuranMatchResult =
  | {
      tier: 1;
      matched: true;
      kind: 'locked';
      primary: VerifiedMushafCandidate;
      candidates: VerifiedMushafCandidate[];
    }
  | {
      tier: 1;
      matched: false;
      kind: 'ambiguous';
      candidates: VerifiedMushafCandidate[];
    }
  | {
      tier: 1;
      matched: false;
      kind: 'no_match';
      reason: 'silence' | 'timeout' | 'stopped_no_candidates';
    };

export type Tier2IdentifyMode = 'ecosystem' | 'quran_cloud_boost';

export interface Tier2MatchOptions {
  apiBaseUrl?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export type Tier2MatchResult =
  | {
      tier: 2;
      matched: true;
      kind: 'quran_locked';
      coordinate: IdentifyCandidateCoordinate;
    }
  | {
      tier: 2;
      matched: false;
      kind: 'quran_ambiguous';
      candidates: IdentifyCandidateCoordinate[];
    }
  | {
      tier: 2;
      matched: true;
      kind: 'lawaih_track';
      track: LawaihMatchedTrack;
    }
  | {
      tier: 2;
      matched: false;
      kind: 'not_in_ecosystem';
      transcript: string;
      detected_language: string;
      cleaned_query: string;
    }
  | {
      tier: 2;
      matched: false;
      kind: 'no_speech';
    }
  | {
      tier: 2;
      matched: false;
      kind: 'error';
      code: 'offline' | 'rate_limited' | 'tier2_failed' | 'aborted';
      message: string;
    };

/**
 * Tier 3 Contract (Phase 3 — Internet Fallback)
 * Cleanly typed no-op stub in Phase 2 so Phase 3 plugs in with zero refactoring.
 */
export interface Tier3FallbackRequest {
  transcript: string;
  detected_language: string;
  cleaned_query: string;
  signal?: AbortSignal;
}

export type Tier3FallbackResult =
  | {
      tier: 3;
      matched: true;
      query: string;
      suggestedTitle?: string;
    }
  | {
      tier: 3;
      matched: false;
      reason: 'not_implemented_phase_3' | 'disabled' | 'offline' | 'aborted';
    };

export interface IdentifyOrchestratorSnapshot {
  state: IdentifySessionState;
  rmsLevel: number;
  elapsedMs: number;
  silenceWarning: boolean;
  softTimeoutReached: boolean;
  downloadProgress: ModelDownloadProgress | null;
  lockedMatch: VerifiedMushafCandidate | null;
  candidates: VerifiedMushafCandidate[];
  matchedTrack: LawaihMatchedTrack | null;
  trackHandoffPending: boolean;
  notInEcosystem: NotInEcosystemInfo | null;
  canTryCloudBoost: boolean;
  error: IdentifyErrorInfo | null;
  modelCachedHint: boolean;
}
