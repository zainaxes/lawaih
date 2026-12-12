/**
 * Taffarus Tadabbur — Canonical Data Models for Daily Reading Continuity,
 * Auto Exit-Save Priority Engine & 20-Hour Smart Local Reminders
 */

export interface ExplicitStopAnchor {
  surahId: number;
  surahName: string; // e.g. "Al-Baqara"
  ayahId: number; // Global or canonical Ayah ID
  ayahNumber: number; // Surah-relative Ayah number (e.g. 142)
  pageNumber: number; // 1-based Mushaf/Surah display page number
  updatedAt: number; // Unix ms — also anchors the 20-hour reminder clock
}

export interface LastSelectionAnchor {
  surahId: number;
  surahName: string;
  ayahId: number;
  ayahNumber: number;
  wordStartIndex: number; // 0-based word index within the Ayah
  wordEndIndex: number; // Inclusive; equals wordStartIndex for single word
  /** Optional ending Ayah number when a selection spans across multiple Ayahs */
  endAyahNumber?: number;
  isFullAyah: boolean;
  pageNumber: number; // 1-based display page number
  updatedAt: number;
}

export interface LastViewedPageAnchor {
  surahId: number;
  surahName: string;
  pageNumber: number; // 1-based display page number
  topVisibleAyahId: number;
  topVisibleAyahNumber: number;
  updatedAt: number;
}

export interface ReminderPrefs {
  enabled: boolean;
  permissionPrompted: boolean;
  deckOrder: number[]; // Remaining template indices in current Fisher-Yates cycle
  lastTemplateIndex: number | null;
}

export interface ReadingProgressState {
  schemaVersion: 1;
  explicitStop: ExplicitStopAnchor | null;
  lastSelection: LastSelectionAnchor | null;
  lastViewedPage: LastViewedPageAnchor | null;
  lastExitAt: number | null;
  reminderPrefs: ReminderPrefs;
}

export type StartupTarget =
  | { kind: 'EXPLICIT_STOP'; anchor: ExplicitStopAnchor }
  | { kind: 'PAGE_SELECTION'; anchor: LastSelectionAnchor }
  | { kind: 'VIEWED_PAGE'; anchor: LastViewedPageAnchor }
  | { kind: 'DEFAULT_START'; surahId: 1; ayahNumber: 1 };

export interface ScheduledReminderRecord {
  id: number; // Fixed ID 2001
  scheduledAt: number;
  triggerAt: number;
  templateIndex: number;
  title: string;
  body: string;
  route: string; // e.g. /tadabbur/2/142?from=reminder
  targetKind: StartupTarget['kind'];
  surahId: number;
  surahName: string;
  ayahNumber?: number;
  pageNumber?: number;
  fired: boolean;
}
