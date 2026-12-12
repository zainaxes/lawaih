import React from 'react';

const RELOAD_GUARD_KEY = 'lawaih_chunk_reload_ts';
const RELOAD_COOLDOWN_MS = 15_000;

export function isChunkFetchError(error: unknown): boolean {
  const msg = String((error as any)?.message || error || '').toLowerCase();
  const name = String((error as any)?.name || '').toLowerCase();
  return (
    name.includes('chunkloaderror') ||
    msg.includes('failed to fetch') ||
    msg.includes('loading chunk') ||
    msg.includes('importing a module script failed') ||
    msg.includes('dynamically imported module') ||
    msg.includes('requiring unknown module') ||
    msg.includes('networkerror')
  );
}

export function triggerGuardedChunkReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage?.getItem(RELOAD_GUARD_KEY) || '0');
    const now = Date.now();
    if (now - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage?.setItem(RELOAD_GUARD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Wraps React.lazy dynamic imports with automatic exponential retries on
 * transient network / Metro / post-deploy chunk `Failed to fetch` errors.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (!isChunkFetchError(err)) {
          throw err;
        }
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        }
      }
    }

    if (isChunkFetchError(lastError) && triggerGuardedChunkReload()) {
      // Keep Suspense fallback visible while browser reloads fresh manifest
      return new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  });
}
