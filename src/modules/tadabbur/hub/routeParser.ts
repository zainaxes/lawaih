/**
 * Lawaih Tadabbur — Pure Subpath-Agnostic Route Parser
 *
 * Zero DOM / React / React-Native dependencies so Node unit tests and standalone
 * builds can import routing helpers cleanly.
 */

import { LAWAIH_AI_GUIDE_ENABLED } from '../tadabburState';
import type { VaultType } from '../vaults/types';

export type TadabburHubRoute =
  | { kind: 'hub' }
  | {
      kind: 'quran';
      surah?: number;
      ayah?: number;
      page?: number;
      fromReminder?: boolean;
    }
  | { kind: 'hadith'; bookSlug?: string; hadithNumber?: string }
  | { kind: 'masail'; maslaId?: string }
  | { kind: 'saved'; vaultType: VaultType }
  | { kind: 'guide' };

const VALID_VAULTS = new Set<VaultType>(['quran', 'hadith', 'masail']);

/**
 * Joins a subpath-agnostic `basePath` (e.g. `"/tadabbur"` or `"/"`) with a relative
 * Tadabbur route (e.g. `"/quran/2/142"`, `"/saved/quran"`, or `"/"`).
 */
export function joinTadabburPath(basePath: string, relativePath: string): string {
  const cleanBase =
    !basePath || basePath === '/' ? '' : `/${basePath.replace(/^\/+|\/+$/g, '')}`;
  const [rawPath, rawQuery] = (relativePath || '/').split('?');
  const cleanRel = rawPath.replace(/^\/+|\/+$/g, '');
  const joined = cleanRel ? `${cleanBase}/${cleanRel}` : cleanBase || '/';
  return rawQuery ? `${joined}?${rawQuery}` : joined;
}

/**
 * Pure parser for all Tadabbur Hub & pillar routes.
 */
export function parseTadabburHubRoute(subPath: string, search = ''): TadabburHubRoute {
  const [rawPath, inlineQuery = ''] = (subPath || '/').split('?');
  const queryString = inlineQuery || (search ? search.replace(/^\?/, '') : '');

  let page: number | undefined;
  let fromReminder = false;

  if (queryString) {
    try {
      const params = new URLSearchParams(queryString);
      const rawPage = params.get('page');
      if (rawPage) {
        const parsedPage = Number.parseInt(rawPage, 10);
        if (Number.isInteger(parsedPage) && parsedPage >= 1) page = parsedPage;
      }
      fromReminder = params.get('from') === 'reminder';
    } catch {
      // ignore malformed query strings
    }
  }

  const clean = (rawPath || '/').replace(/^\/+|\/+$/g, '');
  if (!clean) {
    return { kind: 'hub' };
  }

  const parts = clean.split('/').filter(Boolean);
  const head = (parts[0] || '').toLowerCase();

  if (head === 'saved') {
    const candidate = (parts[1] || 'quran').toLowerCase() as VaultType;
    return {
      kind: 'saved',
      vaultType: VALID_VAULTS.has(candidate) ? candidate : 'quran',
    };
  }

  if (head === 'hadith') {
    return {
      kind: 'hadith',
      bookSlug: parts[1] ? decodeURIComponent(parts[1]) : undefined,
      hadithNumber: parts[2] ? decodeURIComponent(parts[2]) : undefined,
    };
  }

  if (head === 'masail') {
    return {
      kind: 'masail',
      maslaId: parts[1] ? decodeURIComponent(parts[1]) : undefined,
    };
  }

  if (head === 'guide') {
    return LAWAIH_AI_GUIDE_ENABLED ? { kind: 'guide' } : { kind: 'hub' };
  }

  if (head === 'quran') {
    const s = parts[1] ? Number.parseInt(parts[1], 10) : undefined;
    const a = parts[2] ? Number.parseInt(parts[2], 10) : undefined;
    return {
      kind: 'quran',
      surah: s && Number.isInteger(s) && s >= 1 && s <= 114 ? s : undefined,
      ayah: a && Number.isInteger(a) && a >= 1 ? a : undefined,
      page,
      fromReminder,
    };
  }

  // Legacy & 20-hour reminder deep-links: /tadabbur/2/142 or /tadabbur/2?page=24
  const surahNum = Number.parseInt(parts[0], 10);
  const ayahNum = parts[1] ? Number.parseInt(parts[1], 10) : undefined;
  if (Number.isInteger(surahNum) && surahNum >= 1 && surahNum <= 114) {
    return {
      kind: 'quran',
      surah: surahNum,
      ayah: ayahNum && Number.isInteger(ayahNum) && ayahNum >= 1 ? ayahNum : undefined,
      page,
      fromReminder,
    };
  }

  return { kind: 'hub' };
}
