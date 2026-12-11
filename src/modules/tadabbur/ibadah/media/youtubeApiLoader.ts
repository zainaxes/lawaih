/**
 * Lawaih Tadabbur — Lazy Singleton YouTube IFrame API Loader
 *
 * Strictly zero-cost on initial page load:
 *  - NEVER injects `https://www.youtube.com/iframe_api` until the user explicitly taps Play.
 *  - Deduplicates concurrent calls into a single shared module-level Promise.
 *  - Enforces an 8000ms load timeout and an upfront offline guard.
 *  - Preserves any pre-existing `window.onYouTubeIframeAPIReady` callback cleanly.
 */

export const YOUTUBE_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';
export const YOUTUBE_NOCOOKIE_HOST = 'https://www.youtube-nocookie.com';
export const YOUTUBE_API_TIMEOUT_MS = 8000;

export interface YTPlayerVars {
  rel?: 0 | 1;
  modestbranding?: 0 | 1;
  playsinline?: 0 | 1;
  enablejsapi?: 0 | 1;
  controls?: 0 | 1;
  start?: number;
  origin?: string;
}

export interface YTPlayerEvent {
  target: YTPlayerInstance;
  data?: number;
}

export interface YTPlayerOptions {
  host?: string;
  videoId?: string;
  width?: string | number;
  height?: string | number;
  playerVars?: YTPlayerVars;
  events?: {
    onReady?: (event: YTPlayerEvent) => void;
    onStateChange?: (event: YTPlayerEvent) => void;
    onError?: (event: YTPlayerEvent) => void;
  };
}

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo?: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration?: () => number;
  getPlayerState?: () => number;
  loadVideoById?: (
    options:
      | string
      | {
          videoId: string;
          startSeconds?: number;
          endSeconds?: number;
        }
  ) => void;
  cueVideoById?: (
    options:
      | string
      | {
          videoId: string;
          startSeconds?: number;
        }
  ) => void;
  destroy: () => void;
}

export interface YTNamespace {
  Player: new (element: HTMLElement | string, options: YTPlayerOptions) => YTPlayerInstance;
  PlayerState?: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export type YouTubeApiLoadErrorCode = 'OFFLINE' | 'TIMEOUT' | 'SCRIPT_ERROR' | 'UNAVAILABLE_ENV';

export class YouTubeApiLoadError extends Error {
  readonly code: YouTubeApiLoadErrorCode;

  constructor(code: YouTubeApiLoadErrorCode, message: string) {
    super(message);
    this.name = 'YouTubeApiLoadError';
    this.code = code;
  }
}

export interface LoadYouTubeApiOptions {
  timeoutMs?: number;
  isOnline?: () => boolean;
}

let inFlightPromise: Promise<YTNamespace> | null = null;
let testOverrideLoader: (() => Promise<YTNamespace>) | null = null;

function defaultIsOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

function getReadyYT(): YTNamespace | null {
  if (typeof window === 'undefined') return null;
  if (window.YT && typeof window.YT.Player === 'function') {
    return window.YT;
  }
  return null;
}

export function loadYouTubeIframeAPI(
  options: LoadYouTubeApiOptions = {}
): Promise<YTNamespace> {
  if (testOverrideLoader) {
    if (!inFlightPromise) {
      inFlightPromise = testOverrideLoader().catch((err) => {
        inFlightPromise = null;
        throw err;
      });
    }
    return inFlightPromise;
  }

  const existingYT = getReadyYT();
  if (existingYT) {
    return Promise.resolve(existingYT);
  }

  const checkOnline = options.isOnline ?? defaultIsOnline;
  if (!checkOnline()) {
    return Promise.reject(
      new YouTubeApiLoadError('OFFLINE', 'Cannot load video player while offline.')
    );
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(
      new YouTubeApiLoadError(
        'UNAVAILABLE_ENV',
        'YouTube IFrame API requires a browser DOM environment.'
      )
    );
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  const timeoutMs = options.timeoutMs ?? YOUTUBE_API_TIMEOUT_MS;

  inFlightPromise = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
    };

    const fail = (err: YouTubeApiLoadError) => {
      if (settled) return;
      settled = true;
      cleanup();
      inFlightPromise = null;
      reject(err);
    };

    const succeed = (yt: YTNamespace) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(yt);
    };

    timeoutHandle = setTimeout(() => {
      fail(
        new YouTubeApiLoadError(
          'TIMEOUT',
          `YouTube IFrame API did not initialize within ${timeoutMs}ms.`
        )
      );
    }, timeoutMs);

    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousCallback === 'function') {
        try {
          previousCallback();
        } catch {
          // Ignore unrelated host callback errors
        }
      }
      const yt = getReadyYT();
      if (yt) {
        succeed(yt);
      } else {
        fail(
          new YouTubeApiLoadError(
            'SCRIPT_ERROR',
            'YouTube IFrame API ready callback fired without YT.Player.'
          )
        );
      }
    };

    let script = document.querySelector<HTMLScriptElement>(
      `script[src="${YOUTUBE_IFRAME_API_SRC}"]`
    );

    if (!script) {
      script = document.createElement('script');
      script.src = YOUTUBE_IFRAME_API_SRC;
      script.async = true;
      script.defer = true;
      script.dataset.lawaihYtApi = 'true';
      script.onerror = () => {
        fail(
          new YouTubeApiLoadError(
            'SCRIPT_ERROR',
            'Failed to load YouTube IFrame API script.'
          )
        );
      };
      const parent = document.head || document.body || document.documentElement;
      parent.appendChild(script);
    } else {
      const readyNow = getReadyYT();
      if (readyNow) {
        succeed(readyNow);
      }
    }
  });

  return inFlightPromise;
}

export function hasInjectedYouTubeApiScript(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector(`script[src="${YOUTUBE_IFRAME_API_SRC}"]`));
}

export function setYouTubeApiLoaderOverrideForTests(
  loader: (() => Promise<YTNamespace>) | null
): void {
  testOverrideLoader = loader;
  inFlightPromise = null;
}

export function resetYouTubeApiLoaderForTests(): void {
  testOverrideLoader = null;
  inFlightPromise = null;
}
