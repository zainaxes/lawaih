/**
 * Taffarus Tadabbur — Pure Subpath-Agnostic Route Parser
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
      fromIdentify?: boolean;
    }
  | { kind: 'hadith'; bookSlug?: string; hadithNumber?: string; returnTo?: string }
  | { kind: 'hadith_book'; bookSlug: string }
  | { kind: 'hadith_chapter'; bookSlug: string; chapterId: string }
  | { kind: 'masail'; maslaId?: string }
  | {
      kind: 'masail_pdf';
      pdfId: string;
      page: number;
      endPage?: number;
      bboxRaw?: string;
      overflowBboxRaw?: string;
      maslaId?: string;
      printedPage?: string;
      bookTitle?: string;
      r2Key?: string;
      returnTo?: string;
    }
  | { kind: 'saved'; vaultType: VaultType }
  | { kind: 'ibadah'; subPath?: string }
  | { kind: 'names'; subPath?: string }
  | { kind: 'halal_scanner'; subPath?: string }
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
  let fromIdentify = false;
  let params: URLSearchParams | null = null;

  if (queryString) {
    try {
      params = new URLSearchParams(queryString);
      const rawPage = params.get('page');
      if (rawPage) {
        const parsedPage = Number.parseInt(rawPage, 10);
        if (Number.isInteger(parsedPage) && parsedPage >= 1) page = parsedPage;
      }
      fromReminder = params.get('from') === 'reminder';
      fromIdentify = params.get('from') === 'identify';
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

  if (head === 'ibadah') {
    const rest = parts.slice(1).join('/');
    return rest ? { kind: 'ibadah', subPath: rest } : { kind: 'ibadah' };
  }

  if (head === 'names' || head === 'baby-names') {
    const rest = parts.slice(1).join('/');
    return rest ? { kind: 'names', subPath: rest } : { kind: 'names' };
  }

  if (head === 'halal-scanner' || head === 'scanner' || head === 'halal') {
    const rest = parts.slice(1).join('/');
    return rest ? { kind: 'halal_scanner', subPath: rest } : { kind: 'halal_scanner' };
  }

  if (head === 'hadith') {
    if ((parts[1] || '').toLowerCase() === 'book' && parts[2]) {
      const bookSlug = decodeURIComponent(parts[2]);
      if ((parts[3] || '').toLowerCase() === 'chapter' && parts[4]) {
        return {
          kind: 'hadith_chapter',
          bookSlug,
          chapterId: decodeURIComponent(parts[4]),
        };
      }
      return {
        kind: 'hadith_book',
        bookSlug,
      };
    }

    const returnTo = params?.get('returnTo') || undefined;
    const base: { kind: 'hadith'; bookSlug?: string; hadithNumber?: string; returnTo?: string } = {
      kind: 'hadith',
      bookSlug: parts[1] ? decodeURIComponent(parts[1]) : undefined,
      hadithNumber: parts[2] ? decodeURIComponent(parts[2]) : undefined,
    };
    if (returnTo) base.returnTo = returnTo;
    return base;
  }

  if (head === 'masail') {
    if ((parts[1] || '').toLowerCase() === 'book' && parts[2]) {
      const rawEndPage = params?.get('endPage');
      const parsedEndPage = rawEndPage ? Number.parseInt(rawEndPage, 10) : undefined;
      return {
        kind: 'masail_pdf',
        pdfId: decodeURIComponent(parts[2]),
        page: page ?? 1,
        endPage:
          parsedEndPage && Number.isInteger(parsedEndPage) && parsedEndPage >= 1
            ? parsedEndPage
            : undefined,
        bboxRaw: params?.get('bbox') || undefined,
        overflowBboxRaw: params?.get('overflowBbox') || undefined,
        maslaId: params?.get('maslaId') || undefined,
        printedPage: params?.get('printedPage') || undefined,
        bookTitle: params?.get('bookTitle') || undefined,
        r2Key: params?.get('r2Key') || undefined,
        returnTo: params?.get('returnTo') || undefined,
      };
    }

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
      ...(fromIdentify ? { fromIdentify: true } : {}),
    };
  }

  // Legacy, 20-hour reminder & Identify deep-links: /tadabbur/2/142?from=identify
  const surahNum = Number.parseInt(parts[0], 10);
  const ayahNum = parts[1] ? Number.parseInt(parts[1], 10) : undefined;
  if (Number.isInteger(surahNum) && surahNum >= 1 && surahNum <= 114) {
    return {
      kind: 'quran',
      surah: surahNum,
      ayah: ayahNum && Number.isInteger(ayahNum) && ayahNum >= 1 ? ayahNum : undefined,
      page,
      fromReminder,
      ...(fromIdentify ? { fromIdentify: true } : {}),
    };
  }

  return { kind: 'hub' };
}
