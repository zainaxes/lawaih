/**
 * Taffarus Tadabbur — 3 Strictly Isolated Saved Vault Stores
 *
 * Independent versioned localStorage keys:
 *  - `lawaih_tadabbur_saved_ayahs_v1`
 *  - `lawaih_tadabbur_saved_hadiths_v1`
 *  - `lawaih_tadabbur_saved_masail_v1`
 *
 * Guarantees:
 *  - Never mixes Ayahs, Hadiths, and Masail into a single array.
 *  - Safe JSON.parse recovery (corrupted storage falls back to [] without crashing).
 *  - Idempotent per-vault operations: isSaved, toggleSave, removeSaved, restoreSaved, listSaved, getCount.
 *  - Same-tab reactive pub/sub + cross-tab `window.storage` synchronization.
 *  - Cloud-sync adapter hook (`TadabburVaultSyncAdapter`) with `updatedAt` last-write-wins merge,
 *    defaulting to local-only for Guests.
 */

import type {
  SavedAyahItem,
  SavedHadithItem,
  SavedMaslaItem,
  TadabburVaultSyncAdapter,
  VaultItemBase,
  VaultType,
} from './types';

export const SAVED_AYAHS_STORAGE_KEY = 'lawaih_tadabbur_saved_ayahs_v1';
export const SAVED_HADITHS_STORAGE_KEY = 'lawaih_tadabbur_saved_hadiths_v1';
export const SAVED_MASAIL_STORAGE_KEY = 'lawaih_tadabbur_saved_masail_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface VaultStore<T extends VaultItemBase> {
  readonly vaultType: VaultType;
  readonly storageKey: string;
  listSaved(): T[];
  getCount(): number;
  isSaved(id: string): boolean;
  /**
   * Idempotently toggles save state for `item`.
   * Returns `true` if the item is now saved, `false` if removed.
   */
  toggleSave(item: Omit<T, 'savedAt' | 'updatedAt'> & Partial<Pick<T, 'savedAt' | 'updatedAt'>>): boolean;
  /** Removes item by id and returns the removed item (for Undo toast), or null if absent. */
  removeSaved(id: string): T | null;
  /** Restores a previously removed item preserving its metadata (for Undo toast). */
  restoreSaved(item: T): void;
  /** Replaces vault contents using last-write-wins merge against remote items. */
  syncWithAdapter(adapter?: TadabburVaultSyncAdapter | null): Promise<T[]>;
  subscribe(listener: () => void): () => void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore private browsing / SSR
  }
  return null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isValidAyahItem(raw: unknown): raw is SavedAyahItem {
  if (!isRecord(raw)) return false;
  return (
    typeof raw.id === 'string' &&
    raw.id.length > 0 &&
    Number.isInteger(raw.surahId) &&
    (raw.surahId as number) >= 1 &&
    (raw.surahId as number) <= 114 &&
    typeof raw.surahName === 'string' &&
    Number.isInteger(raw.ayahNumber) &&
    (raw.ayahNumber as number) >= 1 &&
    Number.isInteger(raw.pageNumber) &&
    (raw.pageNumber as number) >= 1 &&
    typeof raw.arabicSnippet === 'string' &&
    typeof raw.savedAt === 'number' &&
    typeof raw.updatedAt === 'number'
  );
}

function isValidHadithItem(raw: unknown): raw is SavedHadithItem {
  if (!isRecord(raw)) return false;
  return (
    typeof raw.id === 'string' &&
    raw.id.length > 0 &&
    typeof raw.bookSlug === 'string' &&
    typeof raw.bookTitle === 'string' &&
    typeof raw.hadithNumber === 'string' &&
    typeof raw.translationSnippet === 'string' &&
    typeof raw.savedAt === 'number' &&
    typeof raw.updatedAt === 'number'
  );
}

function isValidMaslaItem(raw: unknown): raw is SavedMaslaItem {
  if (!isRecord(raw)) return false;
  return (
    typeof raw.id === 'string' &&
    raw.id.length > 0 &&
    typeof raw.title === 'string' &&
    typeof raw.shortAnswer === 'string' &&
    typeof raw.categorySlug === 'string' &&
    typeof raw.categoryLabel === 'string' &&
    typeof raw.subcategorySlug === 'string' &&
    typeof raw.subcategoryLabel === 'string' &&
    typeof raw.citationLabel === 'string' &&
    typeof raw.savedAt === 'number' &&
    typeof raw.updatedAt === 'number'
  );
}

function sortDesc<T extends VaultItemBase>(items: T[]): T[] {
  return [...items].sort((a, b) => b.savedAt - a.savedAt || b.updatedAt - a.updatedAt);
}

/**
 * Pure last-write-wins merge keyed by canonical `item.id` using `updatedAt`.
 */
export function mergeVaultLastWriteWins<T extends VaultItemBase>(
  localItems: ReadonlyArray<T>,
  remoteItems: ReadonlyArray<T>
): T[] {
  const byId = new Map<string, T>();
  for (const item of localItems) {
    byId.set(item.id, item);
  }
  for (const remote of remoteItems) {
    const existing = byId.get(remote.id);
    if (!existing || remote.updatedAt >= existing.updatedAt) {
      byId.set(remote.id, remote);
    }
  }
  return sortDesc(Array.from(byId.values()));
}

/**
 * Guest default sync adapter: strictly local-only no-op until a user signs in
 * and registers a cloud adapter via `setTadabburVaultSyncAdapter`.
 */
export const LOCAL_ONLY_VAULT_SYNC_ADAPTER: TadabburVaultSyncAdapter = {
  async pushVault() {
    // Guest local-only mode
  },
  async pullVault() {
    return [];
  },
};

let activeSyncAdapter: TadabburVaultSyncAdapter = LOCAL_ONLY_VAULT_SYNC_ADAPTER;

export function setTadabburVaultSyncAdapter(adapter: TadabburVaultSyncAdapter | null): void {
  activeSyncAdapter = adapter ?? LOCAL_ONLY_VAULT_SYNC_ADAPTER;
}

export function getTadabburVaultSyncAdapter(): TadabburVaultSyncAdapter {
  return activeSyncAdapter;
}

export function createIsolatedVaultStore<T extends VaultItemBase>(params: {
  vaultType: VaultType;
  storageKey: string;
  validator: (raw: unknown) => raw is T;
  storage?: StorageLike;
}): VaultStore<T> {
  const { vaultType, storageKey, validator } = params;
  const listeners = new Set<() => void>();
  let storageBound = false;

  const getStorage = (): StorageLike | null => params.storage ?? getDefaultStorage();

  const readItems = (): T[] => {
    const st = getStorage();
    if (!st) return [];
    const raw = st.getItem(storageKey);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const seen = new Set<string>();
      const valid: T[] = [];
      for (const entry of parsed) {
        if (validator(entry) && !seen.has(entry.id)) {
          seen.add(entry.id);
          valid.push(entry);
        }
      }
      return sortDesc(valid);
    } catch {
      // Corrupted JSON recovers gracefully to []
      return [];
    }
  };

  const emit = () => {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // isolate subscriber errors
      }
    }
  };

  const writeItems = (items: T[]): void => {
    const sorted = sortDesc(items);
    const st = getStorage();
    if (st) {
      try {
        st.setItem(storageKey, JSON.stringify(sorted));
      } catch {
        // ignore quota errors
      }
    }
    emit();
    if (activeSyncAdapter !== LOCAL_ONLY_VAULT_SYNC_ADAPTER) {
      void activeSyncAdapter.pushVault(vaultType, sorted).catch(() => {});
    }
  };

  const ensureCrossTabListener = () => {
    if (storageBound || params.storage || typeof window === 'undefined') return;
    storageBound = true;
    window.addEventListener('storage', (ev) => {
      if (ev.key === null || ev.key === storageKey) {
        emit();
      }
    });
  };

  return {
    vaultType,
    storageKey,
    listSaved() {
      return readItems();
    },
    getCount() {
      return readItems().length;
    },
    isSaved(id: string) {
      return readItems().some((item) => item.id === id);
    },
    toggleSave(input) {
      const current = readItems();
      const exists = current.some((item) => item.id === input.id);
      if (exists) {
        writeItems(current.filter((item) => item.id !== input.id));
        return false;
      }
      const now = Date.now();
      const complete = {
        ...input,
        savedAt: typeof input.savedAt === 'number' ? input.savedAt : now,
        updatedAt: typeof input.updatedAt === 'number' ? input.updatedAt : now,
      } as T;
      writeItems([complete, ...current]);
      return true;
    },
    removeSaved(id: string) {
      const current = readItems();
      const target = current.find((item) => item.id === id) ?? null;
      if (!target) return null;
      writeItems(current.filter((item) => item.id !== id));
      return target;
    },
    restoreSaved(item: T) {
      const current = readItems();
      if (current.some((entry) => entry.id === item.id)) {
        writeItems(
          current.map((entry) => (entry.id === item.id ? { ...item, updatedAt: Date.now() } : entry))
        );
        return;
      }
      writeItems([{ ...item, updatedAt: Date.now() }, ...current]);
    },
    async syncWithAdapter(adapter) {
      const targetAdapter = adapter ?? activeSyncAdapter;
      const local = readItems();
      if (!targetAdapter || targetAdapter === LOCAL_ONLY_VAULT_SYNC_ADAPTER) {
        return local;
      }
      const remote = await targetAdapter.pullVault<T>(vaultType);
      const merged = mergeVaultLastWriteWins(local, remote.filter(validator));
      const st = getStorage();
      if (st) {
        try {
          st.setItem(storageKey, JSON.stringify(merged));
        } catch {
          // ignore quota errors
        }
      }
      emit();
      await targetAdapter.pushVault(vaultType, merged);
      return merged;
    },
    subscribe(listener: () => void) {
      ensureCrossTabListener();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const savedAyahsStore = createIsolatedVaultStore<SavedAyahItem>({
  vaultType: 'quran',
  storageKey: SAVED_AYAHS_STORAGE_KEY,
  validator: isValidAyahItem,
});

export const savedHadithsStore = createIsolatedVaultStore<SavedHadithItem>({
  vaultType: 'hadith',
  storageKey: SAVED_HADITHS_STORAGE_KEY,
  validator: isValidHadithItem,
});

export const savedMasailStore = createIsolatedVaultStore<SavedMaslaItem>({
  vaultType: 'masail',
  storageKey: SAVED_MASAIL_STORAGE_KEY,
  validator: isValidMaslaItem,
});
