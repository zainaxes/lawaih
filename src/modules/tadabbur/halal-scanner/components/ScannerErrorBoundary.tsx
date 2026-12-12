/**
 * Taffarus Tadabbur — Feature #3, Phase 4: Isolated Halal Scanner Module Error Boundary
 *
 * Isolates camera, OCR, storage, or render failures inside the Halal Scanner without
 * crashing the parent Tadabbur shell. Offers a 1-tap `Reset Scanner Cache & Reload`
 * button that clears `lawaih_tadabbur_scanner_v1` IndexedDB cleanly and re-boots from
 * the bundled `goldenSeedPack`.
 */

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { SCANNER_DB_NAME, type ScannerStorageAdapter } from '../storage/scannerDb';

export const SCANNER_RELEASE_DB_NAME = 'lawaih_tadabbur_scanner_v1';

export async function purgeScannerIndexedDbCaches(
  storage?: ScannerStorageAdapter
): Promise<string[]> {
  const purged: string[] = [];

  if (storage) {
    try {
      await storage.clearAll();
      purged.push('adapter_storage');
    } catch {
      // Continue attempting raw IndexedDB deletion
    }
  }

  const idb = globalThis.indexedDB;
  if (idb && typeof idb.deleteDatabase === 'function') {
    const dbNames = Array.from(new Set([SCANNER_RELEASE_DB_NAME, SCANNER_DB_NAME]));
    for (const dbName of dbNames) {
      await new Promise<void>((resolve) => {
        try {
          const req = idb.deleteDatabase(dbName);
          req.onsuccess = () => {
            purged.push(dbName);
            resolve();
          };
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        } catch {
          resolve();
        }
      });
    }
  }

  return purged;
}

export interface ScannerErrorBoundaryProps {
  children: React.ReactNode;
  storage?: ScannerStorageAdapter;
  onResetComplete?: (purgedStores: string[]) => void;
}

export interface ScannerErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isResetting: boolean;
  resetNonce: number;
}

export class ScannerErrorBoundary extends React.Component<
  ScannerErrorBoundaryProps,
  ScannerErrorBoundaryState
> {
  constructor(props: ScannerErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isResetting: false,
      resetNonce: 0,
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<ScannerErrorBoundaryState> {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Unexpected error inside Halal & Boycott Scanner.';
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  componentDidCatch(_error: unknown, _info: React.ErrorInfo): void {
    // Error is contained strictly within the Halal Scanner module boundary.
  }

  handleResetCacheAndReload = async (): Promise<void> => {
    this.setState({ isResetting: true });
    try {
      const purged = await purgeScannerIndexedDbCaches(this.props.storage);
      this.props.onResetComplete?.(purged);
    } finally {
      this.setState((prev) => ({
        hasError: false,
        errorMessage: '',
        isResetting: false,
        resetNonce: prev.resetNonce + 1,
      }));
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return (
        <React.Fragment key={this.state.resetNonce}>
          {this.props.children}
        </React.Fragment>
      );
    }

    return (
      <section
        className="hs-boundary-card"
        role="alert"
        aria-live="assertive"
        data-testid="scanner-error-boundary-fallback"
      >
        <div className="hs-boundary-icon" aria-hidden="true">
          <AlertTriangle size={22} />
        </div>
        <h2 className="hs-boundary-title">Scanner Recovery Required</h2>
        <p className="hs-boundary-copy">
          {this.state.errorMessage ||
            'A camera, OCR, or local cache issue occurred. Resetting restores the verified offline database.'}
        </p>
        <button
          type="button"
          className="hs-boundary-btn"
          disabled={this.state.isResetting}
          onClick={() => void this.handleResetCacheAndReload()}
          data-testid="scanner-reset-cache-btn"
        >
          <RotateCcw size={15} aria-hidden="true" />
          <span>
            {this.state.isResetting ? 'Resetting…' : 'Reset Scanner Cache & Reload'}
          </span>
        </button>
      </section>
    );
  }
}
