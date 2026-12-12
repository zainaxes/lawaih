/**
 * Taffarus Tadabbur — Reactive Vault & Continuity Hooks
 *
 * Clean, reusable React hooks ready for Phase A (Hub + Saved Vaults),
 * Phase B (Masail), and Phase C (Hadith).
 */

import { useCallback, useEffect, useState } from 'react';
import {
  savedAyahsStore,
  savedHadithsStore,
  savedMasailStore,
  type VaultStore,
} from './savedVaultsStore';
import {
  clearContinueHadithAnchor,
  clearContinueMasailAnchor,
  resolveContinueStripSnapshot,
  saveContinueHadithAnchor,
  saveContinueMasailAnchor,
  subscribeContinueStrip,
} from './continueProgressStore';
import type {
  ContinueHadithAnchor,
  ContinueMasailAnchor,
  ContinueStripSnapshot,
  SavedAyahItem,
  SavedHadithItem,
  SavedMaslaItem,
  VaultItemBase,
} from './types';

export interface UseSavedVaultResult<T extends VaultItemBase> {
  items: T[];
  count: number;
  isSaved: (id: string) => boolean;
  toggleSave: (
    item: Omit<T, 'savedAt' | 'updatedAt'> & Partial<Pick<T, 'savedAt' | 'updatedAt'>>
  ) => boolean;
  removeSaved: (id: string) => T | null;
  restoreSaved: (item: T) => void;
}

function useIsolatedVault<T extends VaultItemBase>(
  store: VaultStore<T>
): UseSavedVaultResult<T> {
  const [items, setItems] = useState<T[]>(() => store.listSaved());

  useEffect(() => {
    setItems(store.listSaved());
    return store.subscribe(() => {
      setItems(store.listSaved());
    });
  }, [store]);

  const isSaved = useCallback(
    (id: string) => items.some((entry) => entry.id === id),
    [items]
  );

  const toggleSave = useCallback(
    (item: Omit<T, 'savedAt' | 'updatedAt'> & Partial<Pick<T, 'savedAt' | 'updatedAt'>>) =>
      store.toggleSave(item),
    [store]
  );

  const removeSaved = useCallback((id: string) => store.removeSaved(id), [store]);
  const restoreSaved = useCallback((item: T) => store.restoreSaved(item), [store]);

  return {
    items,
    count: items.length,
    isSaved,
    toggleSave,
    removeSaved,
    restoreSaved,
  };
}

export function useSavedAyahs(): UseSavedVaultResult<SavedAyahItem> {
  return useIsolatedVault(savedAyahsStore);
}

export function useSavedHadiths(): UseSavedVaultResult<SavedHadithItem> {
  return useIsolatedVault(savedHadithsStore);
}

export function useSavedMasail(): UseSavedVaultResult<SavedMaslaItem> {
  return useIsolatedVault(savedMasailStore);
}

export interface UseContinueStripResult {
  snapshot: ContinueStripSnapshot;
  refresh: () => void;
  setContinueHadith: (
    anchor: Omit<ContinueHadithAnchor, 'updatedAt'> & { updatedAt?: number }
  ) => ContinueHadithAnchor;
  clearContinueHadith: () => void;
  setContinueMasail: (
    anchor: Omit<ContinueMasailAnchor, 'updatedAt'> & { updatedAt?: number }
  ) => ContinueMasailAnchor;
  clearContinueMasail: () => void;
}

export function useContinueStrip(): UseContinueStripResult {
  const [snapshot, setSnapshot] = useState<ContinueStripSnapshot>(() =>
    resolveContinueStripSnapshot()
  );

  const refresh = useCallback(() => {
    setSnapshot(resolveContinueStripSnapshot());
  }, []);

  useEffect(() => {
    refresh();
    const unsub = subscribeContinueStrip(refresh);
    const onFocus = () => refresh();
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onFocus);
    }
    return () => {
      unsub();
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onFocus);
      }
    };
  }, [refresh]);

  const setContinueHadith = useCallback(
    (anchor: Omit<ContinueHadithAnchor, 'updatedAt'> & { updatedAt?: number }) =>
      saveContinueHadithAnchor(anchor),
    []
  );

  const clearContinueHadith = useCallback(() => clearContinueHadithAnchor(), []);

  const setContinueMasail = useCallback(
    (anchor: Omit<ContinueMasailAnchor, 'updatedAt'> & { updatedAt?: number }) =>
      saveContinueMasailAnchor(anchor),
    []
  );

  const clearContinueMasail = useCallback(() => clearContinueMasailAnchor(), []);

  return {
    snapshot,
    refresh,
    setContinueHadith,
    clearContinueHadith,
    setContinueMasail,
    clearContinueMasail,
  };
}
