/**
 * Taffarus Tadabbur — Canonical 3-Vault & Continuity Types
 *
 * Strictly separates Saved Quran Ayahs, Saved Hadiths, and Saved Hanafi Masail
 * into three independent schemas so items are never mixed across vaults.
 */

import type { ExplicitStopAnchor, StartupTarget } from '../progress/types';

export type VaultType = 'quran' | 'hadith' | 'masail';

export interface SavedAyahItem {
  /** Canonical key: "${surahId}:${ayahNumber}" */
  id: string;
  surahId: number;
  surahName: string;
  ayahNumber: number;
  pageNumber: number;
  /** Verbatim Arabic text from verified Quran corpus */
  arabicSnippet: string;
  translationSnippet?: string;
  note?: string;
  /** Unix ms */
  savedAt: number;
  /** Unix ms (used for last-write-wins sync merge) */
  updatedAt: number;
}

export interface SavedHadithItem {
  /** Canonical key: "${bookSlug}:${hadithNumber}" */
  id: string;
  bookSlug: string;
  /** e.g. "Sahih al-Bukhari" */
  bookTitle: string;
  chapterTitle?: string;
  hadithNumber: string;
  arabicSnippet?: string;
  translationSnippet: string;
  /** Classical Sunni grading only */
  grading?: string;
  savedAt: number;
  updatedAt: number;
}

export interface SavedMaslaItem {
  /** Canonical Masla ID, e.g. "bs-v1-p5-m042" */
  id: string;
  /** Short question / topic title */
  title: string;
  shortAnswer: string;
  /** e.g. "Permissible", "Wajib" */
  rulingTag?: string;
  categorySlug: string;
  categoryLabel: string;
  subcategorySlug: string;
  subcategoryLabel: string;
  /** e.g. "Bahar-e-Shariat · Vol 1, p. 982" */
  citationLabel: string;
  pdfId?: string;
  pdfPageIndex?: number;
  savedAt: number;
  updatedAt: number;
}

export interface ContinueHadithAnchor {
  bookSlug: string;
  bookTitle: string;
  hadithNumber: string;
  chapterTitle?: string;
  updatedAt: number;
}

export interface ContinueMasailAnchor {
  maslaId: string;
  title: string;
  citationLabel?: string;
  pdfId?: string;
  pdfPageIndex?: number;
  updatedAt: number;
}

export interface VaultItemBase {
  id: string;
  savedAt: number;
  updatedAt: number;
}

export interface TadabburVaultSyncAdapter {
  pushVault<T extends VaultItemBase>(vaultType: VaultType, items: ReadonlyArray<T>): Promise<void>;
  pullVault<T extends VaultItemBase>(vaultType: VaultType): Promise<T[]>;
}

export interface ContinueCardDescriptor {
  hasProgress: boolean;
  label: string;
  /** Subpath relative to Tadabbur basePath (e.g. "/quran/2/142" or "/hadith") */
  relativePath: string;
  updatedAt: number | null;
}

export interface ContinueStripSnapshot {
  quran: ContinueCardDescriptor & {
    startupTarget: StartupTarget;
    explicitStop: ExplicitStopAnchor | null;
  };
  hadith: ContinueCardDescriptor & {
    anchor: ContinueHadithAnchor | null;
  };
  masail: ContinueCardDescriptor & {
    anchor: ContinueMasailAnchor | null;
  };
}
