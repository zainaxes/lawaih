/**
 * Taffarus Tadabbur — Isolated Ibadah Module Error Boundary (`IbadahErrorBoundary`)
 *
 * Production safety net wrapping `IbadahShell`:
 *  - Catches any unexpected render or storage error without crashing the host Tadabbur app.
 *  - Offers a clean 1-tap `Reset Offline Cache & Reload` recovery action that purges the
 *    `lawaih_tadabbur_ibadah_v1` IndexedDB store and localStorage fallback keys, then
 *    remounts the Ibadah module cleanly from `GOLDEN_SEED_PACK`.
 */

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import {
  IBADAH_DB_NAME,
  IndexedDbIbadahStorage,
  type IbadahStorageAdapter,
} from '../storage/ibadahDb';

const LOCAL_FALLBACK_KEYS = [
  'lawaih_tadabbur_ibadah_prefs_v1',
  'lawaih_tadabbur_ibadah_saved_v1',
] as const;

const PROGRESS_LOCAL_FALLBACK_PREFIX = 'lawaih_tadabbur_ibadah_progress_v1_';

/**
 * Safely clears all Ibadah offline storage (IndexedDB + localStorage fallbacks)
 * without throwing, so the module can cleanly reboot from `GOLDEN_SEED_PACK`.
 */
export async function resetIbadahOfflineCache(
  storage?: IbadahStorageAdapter
): Promise<void> {
  // 1. Clear injected storage adapter if provided
  if (storage?.clear) {
    try {
      await storage.clear();
    } catch {
      // ignore adapter error and proceed to browser stores
    }
  } else if (typeof indexedDB !== 'undefined') {
    try {
      const idb = new IndexedDbIbadahStorage();
      await idb.clear();
    } catch {
      // fall through to deleteDatabase
    }
    try {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase(IBADAH_DB_NAME);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    } catch {
      // ignore IndexedDB deletion errors in restricted environments
    }
  }

  // 2. Clear localStorage fallback keys
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const key of LOCAL_FALLBACK_KEYS) {
        window.localStorage.removeItem(key);
      }
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(PROGRESS_LOCAL_FALLBACK_PREFIX)) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage access errors in private browsing / SSR
  }
}

export interface IbadahErrorBoundaryProps {
  children: React.ReactNode;
  theme?: 'dark' | 'light';
  storage?: IbadahStorageAdapter;
  onError?: (error: Error, info: React.ErrorInfo) => void;
  onReset?: () => void;
}

interface IbadahErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isResetting: boolean;
  remountKey: number;
}

export class IbadahErrorBoundary extends React.Component<
  IbadahErrorBoundaryProps,
  IbadahErrorBoundaryState
> {
  public state: IbadahErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    isResetting: false,
    remountKey: 0,
  };

  public static getDerivedStateFromError(error: Error): Partial<IbadahErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected Ibadah module error',
    };
  }

  public componentDidCatch(error: Error, info: React.ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  public handleResetCacheAndReload = async (): Promise<void> => {
    this.setState({ isResetting: true });
    await resetIbadahOfflineCache(this.props.storage);
    this.props.onReset?.();
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      isResetting: false,
      remountKey: prev.remountKey + 1,
    }));
  };

  public render(): React.ReactNode {
    const { hasError, errorMessage, isResetting, remountKey } = this.state;
    const theme = this.props.theme ?? 'dark';

    if (!hasError) {
      return <React.Fragment key={remountKey}>{this.props.children}</React.Fragment>;
    }

    const isLight = theme === 'light';
    const rootStyle: React.CSSProperties = {
      width: '100%',
      minHeight: '320px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '28px 16px',
      boxSizing: 'border-box',
      backgroundColor: isLight ? '#FAF9F6' : '#0A0B0C',
      color: isLight ? '#1A1C1C' : '#E5E5E7',
      fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
    };

    const cardStyle: React.CSSProperties = {
      width: '100%',
      maxWidth: '420px',
      borderRadius: '14px',
      padding: '24px 20px',
      backgroundColor: isLight ? '#FFFFFF' : '#141416',
      border: isLight
        ? '1px solid rgba(17, 18, 18, 0.10)'
        : '1px solid rgba(255, 255, 255, 0.08)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      textAlign: 'center',
      gap: '12px',
    };

    const btnStyle: React.CSSProperties = {
      minHeight: '44px',
      padding: '0 16px',
      borderRadius: '10px',
      border: `1px solid ${isLight ? '#155C59' : '#348888'}`,
      backgroundColor: isLight ? 'rgba(21, 92, 89, 0.10)' : 'rgba(52, 136, 136, 0.16)',
      color: isLight ? '#1A1C1C' : '#E5E5E7',
      fontSize: '13.5px',
      fontWeight: 600,
      cursor: isResetting ? 'wait' : 'pointer',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '8px',
      marginTop: '4px',
    };

    return (
      <div
        role="alert"
        data-testid="ibadah-error-boundary"
        data-theme={theme}
        style={rootStyle}
      >
        <div style={cardStyle}>
          <AlertTriangle
            size={24}
            strokeWidth={1.6}
            aria-hidden="true"
            style={{ color: isLight ? '#155C59' : '#348888' }}
          />
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
            Ibadah offline view encountered an error
          </h2>
          <p
            style={{
              margin: 0,
              fontSize: '13px',
              lineHeight: 1.5,
              color: isLight ? '#575B5E' : '#9A9FA6',
            }}
          >
            {errorMessage || 'Cached data could not be rendered cleanly.'}
          </p>
          <button
            type="button"
            data-testid="ibadah-error-reset-btn"
            disabled={isResetting}
            onClick={() => {
              void this.handleResetCacheAndReload();
            }}
            style={btnStyle}
          >
            <RotateCcw size={15} strokeWidth={1.6} aria-hidden="true" />
            <span>
              {isResetting ? 'Resetting Offline Cache...' : 'Reset Offline Cache & Reload'}
            </span>
          </button>
        </div>
      </div>
    );
  }
}

export default IbadahErrorBoundary;
