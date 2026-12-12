/**
 * Taffarus Tadabbur — Feature #4: Dual-Script Alphabet Directory Tab (`AlphabetDirectoryView.tsx`)
 *
 * Complete `A–Z / ا–ی` directory assembling:
 *  - Sticky `<AlphabetJumpRail />` (`A – Z` LTR / `ا – ی` RTL)
 *  - Persistent `All | Boys (لڑکے) | Girls (لڑکیاں)` pill strip
 *  - Compact Origin filter chip rail (`All Origins`, `Arabic`, `Turkish`, `Persian / Urdu`)
 *  - Instant `<16ms` synchronous local Core Pack results merged smoothly with IndexedDB
 *    `letter_cache` + Cloudflare D1 cursor pages via `namesHybridService.getByLetter(...)`
 *  - 60fps `<VirtualizedNameList />` wired directly to `NameDetailSheet` and `Shortlist`
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getDefaultLetterForScript,
  type AlphabetScript,
} from '../../constants/alphabets';
import { searchNamesOffline } from '../../search/namesOfflineSearch';
import type { NamesHybridService } from '../../services/namesHybridService';
import type { NamesGenderSelection } from '../../state/useNamesStore';
import type {
  NameEntry,
  NamesLang,
  NamesOriginFilter,
} from '../../types/names.types';
import { AlphabetJumpRail } from './AlphabetJumpRail';
import { VirtualizedNameList } from './VirtualizedNameList';

export type AlphabetOriginSelection = 'all' | NamesOriginFilter;

const ORIGIN_OPTIONS: ReadonlyArray<{
  id: AlphabetOriginSelection;
  labelEn: string;
  labelUr: string;
}> = [
  { id: 'all', labelEn: 'All Origins', labelUr: 'تمام نسبتیں' },
  { id: 'arabic', labelEn: 'Arabic', labelUr: 'عربی' },
  { id: 'turkish', labelEn: 'Turkish', labelUr: 'ترکی' },
  { id: 'persian_urdu', labelEn: 'Persian / Urdu', labelUr: 'فارسی/اردو' },
];

export interface AlphabetDirectoryViewProps {
  coreEntries: readonly NameEntry[];
  service: NamesHybridService;
  lang: NamesLang;
  isOnline: boolean;
  isOfflineScoped: boolean;
  isShortlisted: (entryId: string) => boolean;
  onSelectEntry: (entry: NameEntry) => void;
  onToggleShortlist: (entry: NameEntry) => void;
  initialScript?: AlphabetScript;
  initialLetter?: string;
  initialGender?: NamesGenderSelection;
  initialOrigin?: AlphabetOriginSelection;
}

function dedupeById(primary: readonly NameEntry[], secondary: readonly NameEntry[]): NameEntry[] {
  const seen = new Set<string>();
  const out: NameEntry[] = [];
  for (const item of primary) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  for (const item of secondary) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

/**
 * Pure synchronous `<16ms` letter lookup over local Core Pack entries.
 */
export function filterEntriesByLetterSync(
  entries: readonly NameEntry[],
  params: {
    script: AlphabetScript;
    letter: string;
    gender: NamesGenderSelection;
    origin: AlphabetOriginSelection;
  }
): { items: NameEntry[]; elapsedMs: number } {
  const t0 =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const items = searchNamesOffline(entries, '', {
    gender: params.gender === 'all' ? undefined : params.gender,
    origin: params.origin === 'all' ? undefined : params.origin,
    ...(params.script === 'en'
      ? { firstLetterEn: params.letter }
      : { firstLetterUr: params.letter }),
  });
  const elapsedMs =
    (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()) - t0;
  return { items, elapsedMs };
}

export const AlphabetDirectoryView: React.FC<AlphabetDirectoryViewProps> = ({
  coreEntries,
  service,
  lang,
  isOnline,
  isOfflineScoped,
  isShortlisted,
  onSelectEntry,
  onToggleShortlist,
  initialScript = 'en',
  initialLetter,
  initialGender = 'all',
  initialOrigin = 'all',
}) => {
  const [script, setScript] = useState<AlphabetScript>(initialScript);
  const [letter, setLetter] = useState<string>(
    initialLetter ?? getDefaultLetterForScript(initialScript)
  );
  const [gender, setGender] = useState<NamesGenderSelection>(initialGender);
  const [origin, setOrigin] = useState<AlphabetOriginSelection>(initialOrigin);

  const [hybridExtraEntries, setHybridExtraEntries] = useState<NameEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isLoadingPage, setIsLoadingPage] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  const querySeqRef = useRef<number>(0);

  const handleScriptChange = useCallback((nextScript: AlphabetScript) => {
    setScript(nextScript);
    setLetter(getDefaultLetterForScript(nextScript));
  }, []);

  // 1. Instant synchronous <16ms local Core Pack results (zero flicker)
  const localMatch = useMemo(
    () => filterEntriesByLetterSync(coreEntries, { script, letter, gender, origin }),
    [coreEntries, script, letter, gender, origin]
  );

  // 2. Async hydration from IndexedDB letter_cache + online Cloudflare D1 edge
  useEffect(() => {
    const seq = ++querySeqRef.current;
    setHybridExtraEntries([]);
    setNextCursor(null);
    setHasMore(false);
    setIsLoadingPage(true);

    void service
      .getByLetter({
        script,
        letter,
        gender,
        origin: origin === 'all' ? undefined : origin,
        limit: 50,
      })
      .then((page) => {
        if (seq !== querySeqRef.current) return;
        setHybridExtraEntries(page.items);
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
      })
      .finally(() => {
        if (seq === querySeqRef.current) {
          setIsLoadingPage(false);
        }
      });
  }, [service, script, letter, gender, origin, isOnline]);

  const combinedEntries = useMemo(() => {
    if (hybridExtraEntries.length === 0) return localMatch.items;
    return dedupeById(localMatch.items, hybridExtraEntries);
  }, [localMatch.items, hybridExtraEntries]);

  const handleLoadMore = useCallback(async () => {
    if (!isOnline || !nextCursor || isLoadingMore) return;
    const seq = querySeqRef.current;
    setIsLoadingMore(true);
    try {
      const page = await service.getByLetter({
        script,
        letter,
        gender,
        origin: origin === 'all' ? undefined : origin,
        cursor: nextCursor,
        limit: 50,
      });
      if (seq !== querySeqRef.current) return;
      setHybridExtraEntries((prev) => dedupeById(prev, page.items));
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } finally {
      if (seq === querySeqRef.current) {
        setIsLoadingMore(false);
      }
    }
  }, [isOnline, nextCursor, isLoadingMore, service, script, letter, gender, origin]);

  const isUrduUi = lang === 'ur';

  return (
    <div
      className="nm-alphabet-view"
      data-testid="alphabet-directory-view"
      data-script={script}
      data-letter={letter}
    >
      {/* Sticky Controls: AlphabetJumpRail + Gender Pill + Origin Chips */}
      <div className="nm-alpha-sticky-header">
        <AlphabetJumpRail
          script={script}
          activeLetter={letter}
          onScriptChange={handleScriptChange}
          onLetterSelect={setLetter}
        />

        <div
          className="nm-gender-strip"
          role="group"
          aria-label="Filter letter directory by gender"
          data-testid="alphabet-gender-strip"
        >
          <button
            type="button"
            className={`nm-gender-pill ${gender === 'all' ? 'is-active' : ''}`}
            aria-pressed={gender === 'all'}
            onClick={() => setGender('all')}
            data-testid="alpha-gender-all"
          >
            <span dir="ltr">All</span>
          </button>
          <button
            type="button"
            className={`nm-gender-pill ${gender === 'boy' ? 'is-active' : ''}`}
            aria-pressed={gender === 'boy'}
            onClick={() => setGender('boy')}
            data-testid="alpha-gender-boy"
          >
            <span dir="ltr">Boys</span>
            <span className="nm-gender-ur" dir="rtl" lang="ur">
              (لڑکے)
            </span>
          </button>
          <button
            type="button"
            className={`nm-gender-pill ${gender === 'girl' ? 'is-active' : ''}`}
            aria-pressed={gender === 'girl'}
            onClick={() => setGender('girl')}
            data-testid="alpha-gender-girl"
          >
            <span dir="ltr">Girls</span>
            <span className="nm-gender-ur" dir="rtl" lang="ur">
              (لڑکیاں)
            </span>
          </button>
        </div>

        <div
          className="nm-chip-rail nm-alpha-origin-rail"
          role="group"
          aria-label="Filter letter directory by origin"
          data-testid="alphabet-origin-strip"
        >
          {ORIGIN_OPTIONS.map((opt) => {
            const active = origin === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className={`nm-origin-mini-chip ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setOrigin(opt.id)}
                data-testid={`alpha-origin-${opt.id}`}
              >
                <span dir={isUrduUi ? 'rtl' : 'ltr'} lang={lang}>
                  {isUrduUi ? opt.labelUr : opt.labelEn}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Letter Summary Count */}
      <div className="nm-results-header nm-alpha-count-bar">
        <span className="nm-results-count" data-testid="alphabet-letter-count">
          Letter{' '}
          <strong dir={script === 'ur' ? 'rtl' : 'ltr'} lang={script}>
            {letter}
          </strong>{' '}
          · {combinedEntries.length} {combinedEntries.length === 1 ? 'name' : 'names'}
          {isLoadingPage && !isOfflineScoped ? ' · Syncing...' : ''}
        </span>

        {isOfflineScoped && (
          <span className="nm-offline-scope-note" data-testid="alphabet-offline-note">
            Offline cached directory
          </span>
        )}
      </div>

      {/* 60fps Virtualized Letter List */}
      <VirtualizedNameList
        entries={combinedEntries}
        lang={lang}
        isShortlisted={isShortlisted}
        onSelectEntry={onSelectEntry}
        onToggleShortlist={onToggleShortlist}
        hasMore={hasMore && !isOfflineScoped}
        isLoadingMore={isLoadingMore}
        onEndReached={() => void handleLoadMore()}
      />
    </div>
  );
};
