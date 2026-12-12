/**
 * Taffarus Tadabbur — Dual Theme Tokens & Persistent Reader State
 *
 * Dark Mode: Matte black (#0D0E0E), elevated (#141515), 1px hairlines rgba(255,255,255,0.07)
 * Light Mode: Warm book-paper (#FAF9F6), elevated (#FFFFFF), ink (#111212), hairlines rgba(17,18,18,0.08)
 * Accent: Teal (#14B8A6) strictly as accent only (active tab underline, spoken word highlight, active toggle dot)
 */

/**
 * Master frontend visibility switch for the AI Guide (floating chat, Guide tab, Ask Guide triggers).
 * Kept intact in the codebase; flip to `true` when ready to expose publicly.
 */
export const LAWAIH_AI_GUIDE_ENABLED = false;

export type TadabburColorScheme = 'dark' | 'light';
export type TadabburSpace = 'quran' | 'hadith' | 'masail' | 'guide';
export type TranslationLanguage = 'ur' | 'en';

export interface TadabburThemeTokens {
  mode: TadabburColorScheme;
  bg: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  modalBackdrop: string;
  floatingBg: string;
  floatingText: string;
  floatingBorder: string;
  dangerText: string;
  dangerBg: string;
}

export const TADABBUR_PALETTE: Record<TadabburColorScheme, TadabburThemeTokens> = {
  dark: {
    mode: 'dark',
    bg: '#0D0E0E',
    surface: '#141515',
    surfaceSubtle: '#1A1C1C',
    border: 'rgba(255, 255, 255, 0.07)',
    borderStrong: 'rgba(255, 255, 255, 0.14)',
    text: '#F2F2F0',
    textSecondary: '#A4A8A8',
    textMuted: '#6F7474',
    accent: '#14B8A6',
    accentText: '#14B8A6',
    accentSoft: 'rgba(20, 184, 166, 0.14)',
    modalBackdrop: 'rgba(0, 0, 0, 0.6)',
    floatingBg: '#181A1A',
    floatingText: '#F2F2F0',
    floatingBorder: 'rgba(255, 255, 255, 0.11)',
    dangerText: '#F4A39B',
    dangerBg: 'rgba(185, 58, 48, 0.14)',
  },
  light: {
    mode: 'light',
    bg: '#FAF9F6',
    surface: '#FFFFFF',
    surfaceSubtle: '#F3F1EC',
    border: 'rgba(17, 18, 18, 0.08)',
    borderStrong: 'rgba(17, 18, 18, 0.16)',
    text: '#111212',
    textSecondary: '#4E5252',
    textMuted: '#787C7C',
    accent: '#14B8A6',
    accentText: '#0F766E',
    accentSoft: 'rgba(20, 184, 166, 0.12)',
    modalBackdrop: 'rgba(17, 18, 18, 0.45)',
    floatingBg: '#FFFFFF',
    floatingText: '#111212',
    floatingBorder: 'rgba(17, 18, 18, 0.12)',
    dangerText: '#991B1B',
    dangerBg: 'rgba(185, 28, 28, 0.08)',
  },
};

export interface MushafBookmark {
  key: string; // e.g. "1:5"
  surah: number;
  ayah: number;
  surahName: string;
  arabicSnippet: string;
  createdAt: number;
}

const KEY_THEME = 'lawaih_tadabbur_theme_v2';
const KEY_DEMO_SEEN = 'lawaih_tadabbur_demo_seen_v2';
const KEY_BOOKMARKS = 'lawaih_tadabbur_bookmarks_v2';
const KEY_LAST_POS = 'lawaih_tadabbur_last_pos_v2';

function safeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function loadTadabburTheme(): TadabburColorScheme {
  const st = safeStorage();
  const raw = st?.getItem(KEY_THEME);
  return raw === 'light' ? 'light' : 'dark';
}

export function saveTadabburTheme(mode: TadabburColorScheme): void {
  safeStorage()?.setItem(KEY_THEME, mode);
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('lawaih-tadabbur-theme', { detail: mode }));
    }
  } catch {
    // ignore
  }
}

export function hasSeenTadabburDemo(): boolean {
  return safeStorage()?.getItem(KEY_DEMO_SEEN) === '1';
}

export function markTadabburDemoSeen(): void {
  safeStorage()?.setItem(KEY_DEMO_SEEN, '1');
}

export function loadMushafBookmarks(): MushafBookmark[] {
  const raw = safeStorage()?.getItem(KEY_BOOKMARKS);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function toggleMushafBookmark(
  existing: MushafBookmark[],
  item: Omit<MushafBookmark, 'createdAt'>
): { next: MushafBookmark[]; added: boolean } {
  const has = existing.some((b) => b.key === item.key);
  const next = has
    ? existing.filter((b) => b.key !== item.key)
    : [{ ...item, createdAt: Date.now() }, ...existing];
  safeStorage()?.setItem(KEY_BOOKMARKS, JSON.stringify(next));
  return { next, added: !has };
}

export function loadLastMushafPosition(): { surah: number; pageIndex: number } {
  const raw = safeStorage()?.getItem(KEY_LAST_POS);
  if (!raw) return { surah: 1, pageIndex: 0 };
  try {
    const parsed = JSON.parse(raw);
    const surah = Number(parsed?.surah);
    const pageIndex = Number(parsed?.pageIndex);
    if (Number.isInteger(surah) && surah >= 1 && surah <= 114 && Number.isInteger(pageIndex) && pageIndex >= 0) {
      return { surah, pageIndex };
    }
  } catch {
    // ignore
  }
  return { surah: 1, pageIndex: 0 };
}

export function saveLastMushafPosition(surah: number, pageIndex: number): void {
  safeStorage()?.setItem(KEY_LAST_POS, JSON.stringify({ surah, pageIndex }));
}
