/**
 * Taffarus Tadabbur — Mushaf-Grade Dua Reader Card (`DuaCard`)
 *
 * Features:
 *  - Quiet unboxed metadata header: Category · Authentic Sunni Citation · Surah:Ayah pointer ref
 *  - Strict RTL/LTR bidi isolation (`dir="rtl" lang="ar"` Mushaf stack + `dir="rtl" lang="ur"` Nastaliq stack)
 *  - Zero-Duplicate Quranic Text: dynamically hydrates `quranPointers` via `MushafPointerResolver`
 *    with a clean non-crashing fallback notice if the Mushaf bundle is offline/unavailable
 *  - Compact inline utility bar: `A- / A+` (20px–38px), `Urdu | English | Phonetics`, `Save`, `Copy`, `Share`
 *  - Subtle 1-line `virtueNote` footer and integrated `TasbihCounterBar` when `repetitions > 1`
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, Copy, Share2 } from 'lucide-react';
import type {
  DuaItem,
  HydratedDuaItem,
  QuranPointer,
} from '../../types/ibadah.types';
import type { MushafPointerResolver } from '../../services/mushafPointerResolver';
import type { IbadahReaderPrefs } from '../../storage/ibadahDb';
import {
  MAX_DUA_FONT_PX,
  MIN_DUA_FONT_PX,
} from '../../state/useIbadahStore';
import { DUA_CATEGORY_META } from './DuaCategoryGrid';
import { TasbihCounterBar } from './TasbihCounterBar';

export interface DuaCardProps {
  dua: DuaItem;
  prefs: IbadahReaderPrefs;
  mushafResolver: MushafPointerResolver;
  remainingCount: number;
  isSaved: boolean;
  onIncreaseFont: () => void;
  onDecreaseFont: () => void;
  onToggleUrdu: () => void;
  onToggleEnglish: () => void;
  onTogglePhonetics: () => void;
  onToggleSave: (duaId: string) => void;
  onTapCount: (dua: DuaItem) => void;
  onResetCount: (dua: DuaItem) => void;
  onCountComplete?: (dua: DuaItem) => void;
}

export function formatQuranPointerLabel(pointers: readonly QuranPointer[]): string {
  if (pointers.length === 0) return '';
  if (pointers.length === 1) {
    const p = pointers[0];
    return p.fromAyah === p.toAyah
      ? `Surah ${p.surah}:${p.fromAyah}`
      : `Surah ${p.surah}:${p.fromAyah}–${p.toAyah}`;
  }
  const first = pointers[0];
  const last = pointers[pointers.length - 1];
  return `${pointers.length} Quranic passages (${first.surah}:${first.fromAyah} – ${last.surah}:${last.toAyah})`;
}

export function buildDuaShareText(params: {
  dua: DuaItem;
  arabicText: string;
  urduText: string;
  englishText: string;
  prefs: IbadahReaderPrefs;
}): string {
  const { dua, arabicText, urduText, englishText, prefs } = params;
  const sections: string[] = [dua.title.en];
  if (arabicText.trim()) sections.push(arabicText.trim());
  if (prefs.showPhonetics && dua.transliteration.trim()) {
    sections.push(dua.transliteration.trim());
  }
  if (prefs.showUrdu && urduText.trim()) {
    sections.push(urduText.trim());
  }
  if (prefs.showEnglish && englishText.trim()) {
    sections.push(englishText.trim());
  }
  const citation = dua.citation.referenceDetail
    ? `${dua.citation.sourceBook} (${dua.citation.referenceDetail})`
    : dua.citation.sourceBook;
  sections.push(`${citation} — Taffarus`);
  return sections.join('\n\n');
}

export const DuaCard: React.FC<DuaCardProps> = ({
  dua,
  prefs,
  mushafResolver,
  remainingCount,
  isSaved,
  onIncreaseFont,
  onDecreaseFont,
  onToggleUrdu,
  onToggleEnglish,
  onTogglePhonetics,
  onToggleSave,
  onTapCount,
  onResetCount,
  onCountComplete,
}) => {
  const hasPointers = Boolean(dua.quranPointers && dua.quranPointers.length > 0);
  const [hydrated, setHydrated] = useState<HydratedDuaItem | null>(null);
  const [hydrationState, setHydrationState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>(
    hasPointers ? 'loading' : 'ready'
  );
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!hasPointers) {
      setHydrated(null);
      setHydrationState('ready');
      return;
    }

    let cancelled = false;
    setHydrationState('loading');
    mushafResolver
      .hydrateDuaItem(dua)
      .then((resolved) => {
        if (!cancelled) {
          setHydrated(resolved);
          setHydrationState('ready');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHydrated(null);
          setHydrationState('unavailable');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dua, hasPointers, mushafResolver]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const categoryLabel = DUA_CATEGORY_META[dua.categoryId]?.title.en ?? dua.categoryId;
  const pointerBadge = useMemo(
    () => (dua.quranPointers ? formatQuranPointerLabel(dua.quranPointers) : ''),
    [dua.quranPointers]
  );

  const displayArabic = hasPointers
    ? hydrated?.resolvedArabic ?? ''
    : dua.arabic ?? '';
  const displayUrdu =
    hasPointers && hydrated?.resolvedTranslation.ur
      ? hydrated.resolvedTranslation.ur
      : dua.translation.ur;
  const displayEnglish =
    hasPointers && hydrated?.resolvedTranslation.en
      ? hydrated.resolvedTranslation.en
      : dua.translation.en;

  const flashCopied = () => {
    setCopiedFeedback(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedFeedback(false);
    }, 1500);
  };

  const handleCopy = async () => {
    const text = buildDuaShareText({
      dua,
      arabicText: displayArabic,
      urduText: displayUrdu,
      englishText: displayEnglish,
      prefs,
    });
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        flashCopied();
      }
    } catch {
      // Ignore restricted clipboard contexts cleanly
    }
  };

  const handleShare = async () => {
    const text = buildDuaShareText({
      dua,
      arabicText: displayArabic,
      urduText: displayUrdu,
      englishText: displayEnglish,
      prefs,
    });
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: dua.title.en, text });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        flashCopied();
      }
    } catch {
      // User dismissed share sheet or clipboard unavailable
    }
  };

  return (
    <article
      data-testid={`dua-card-${dua.id}`}
      data-dua-id={dua.id}
      className="ibadah-dua-card"
    >
      {/* Compact Unboxed Metadata Header */}
      <header className="ibadah-dua-header">
        <div className="ibadah-dua-meta">
          <span>{categoryLabel}</span>
          <span aria-hidden="true">·</span>
          <span data-testid={`dua-citation-${dua.id}`}>
            {dua.citation.sourceBook}
            {dua.citation.referenceDetail ? ` · ${dua.citation.referenceDetail}` : ''}
          </span>
          {pointerBadge ? (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid={`dua-pointer-ref-${dua.id}`}>{pointerBadge}</span>
            </>
          ) : null}
        </div>

        <div className="ibadah-dua-title-row">
          <h3 className="ibadah-dua-title-en">{dua.title.en}</h3>
          <span dir="rtl" lang="ur" className="ibadah-dua-title-ur">
            {dua.title.ur}
          </span>
        </div>
      </header>

      {/* Hydrated Mushaf-Grade Arabic Block */}
      <div className="ibadah-dua-arabic-box">
        {hasPointers && hydrationState === 'loading' ? (
          <div
            data-testid={`dua-arabic-loading-${dua.id}`}
            className="ibadah-arabic-fallback"
            aria-busy="true"
          >
            Loading Mushaf passage...
          </div>
        ) : hasPointers && hydrationState === 'unavailable' ? (
          <div
            data-testid={`dua-arabic-unavailable-${dua.id}`}
            className="ibadah-arabic-fallback"
          >
            Mushaf pack unavailable offline · {pointerBadge}
          </div>
        ) : (
          <p
            dir="rtl"
            lang="ar"
            data-testid={`dua-arabic-${dua.id}`}
            className="ibadah-dua-arabic"
            style={{ fontSize: `${prefs.fontSizePx}px` }}
          >
            {displayArabic}
          </p>
        )}
      </div>

      {/* Inline Reading Controls & Actions */}
      <div className="ibadah-dua-toolbar" role="toolbar" aria-label={`Controls for ${dua.title.en}`}>
        <div className="ibadah-dua-toolbar-group">
          <button
            type="button"
            data-testid={`dua-font-dec-${dua.id}`}
            aria-label="Decrease Arabic font size"
            onClick={onDecreaseFont}
            disabled={prefs.fontSizePx <= MIN_DUA_FONT_PX}
            className="ibadah-tool-btn"
          >
            A-
          </button>
          <button
            type="button"
            data-testid={`dua-font-inc-${dua.id}`}
            aria-label="Increase Arabic font size"
            onClick={onIncreaseFont}
            disabled={prefs.fontSizePx >= MAX_DUA_FONT_PX}
            className="ibadah-tool-btn"
          >
            A+
          </button>
        </div>

        <div className="ibadah-dua-toolbar-group">
          <button
            type="button"
            data-testid={`dua-toggle-urdu-${dua.id}`}
            aria-pressed={prefs.showUrdu}
            onClick={onToggleUrdu}
            className={prefs.showUrdu ? 'ibadah-tool-btn ibadah-tool-btn-active' : 'ibadah-tool-btn'}
          >
            Urdu
          </button>
          <button
            type="button"
            data-testid={`dua-toggle-english-${dua.id}`}
            aria-pressed={prefs.showEnglish}
            onClick={onToggleEnglish}
            className={prefs.showEnglish ? 'ibadah-tool-btn ibadah-tool-btn-active' : 'ibadah-tool-btn'}
          >
            English
          </button>
          <button
            type="button"
            data-testid={`dua-toggle-phonetics-${dua.id}`}
            aria-pressed={prefs.showPhonetics}
            onClick={onTogglePhonetics}
            className={prefs.showPhonetics ? 'ibadah-tool-btn ibadah-tool-btn-active' : 'ibadah-tool-btn'}
          >
            Phonetics
          </button>
        </div>

        <div className="ibadah-dua-toolbar-group ibadah-dua-toolbar-actions">
          <button
            type="button"
            data-testid={`dua-save-${dua.id}`}
            aria-label={isSaved ? `Remove ${dua.title.en} from Saved` : `Save ${dua.title.en}`}
            aria-pressed={isSaved}
            onClick={() => onToggleSave(dua.id)}
            className={isSaved ? 'ibadah-tool-btn ibadah-tool-btn-active' : 'ibadah-tool-btn'}
          >
            <Bookmark
              size={15}
              strokeWidth={1.5}
              fill={isSaved ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </button>

          <button
            type="button"
            data-testid={`dua-copy-${dua.id}`}
            aria-label={`Copy ${dua.title.en}`}
            onClick={handleCopy}
            className="ibadah-tool-btn"
          >
            {copiedFeedback ? (
              <>
                <Check size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid={`dua-share-${dua.id}`}
            aria-label={`Share ${dua.title.en}`}
            onClick={handleShare}
            className="ibadah-tool-btn"
          >
            <Share2 size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>Share</span>
          </button>
        </div>
      </div>

      {/* Conditional Translations & Phonetics (Strict Bidi Isolation) */}
      {prefs.showPhonetics && dua.transliteration ? (
        <p
          dir="ltr"
          data-testid={`dua-phonetics-${dua.id}`}
          className="ibadah-dua-phonetics"
        >
          {dua.transliteration}
        </p>
      ) : null}

      {prefs.showUrdu && displayUrdu ? (
        <p
          dir="rtl"
          lang="ur"
          data-testid={`dua-urdu-${dua.id}`}
          className="ibadah-dua-urdu"
        >
          {displayUrdu}
        </p>
      ) : null}

      {prefs.showEnglish && displayEnglish ? (
        <p
          dir="ltr"
          data-testid={`dua-english-${dua.id}`}
          className="ibadah-dua-english"
        >
          {displayEnglish}
        </p>
      ) : null}

      {/* Concise 1-line Virtue Footer */}
      {dua.virtueNote?.en ? (
        <p className="ibadah-dua-virtue" data-testid={`dua-virtue-${dua.id}`}>
          {dua.virtueNote.en}
        </p>
      ) : null}

      {/* Integrated Haptic Tasbih Counter when repetitions > 1 */}
      {dua.repetitions > 1 ? (
        <TasbihCounterBar
          duaId={dua.id}
          duaTitle={dua.title.en}
          remaining={remainingCount}
          total={dua.repetitions}
          onTap={() => onTapCount(dua)}
          onReset={() => onResetCount(dua)}
          onComplete={() => onCountComplete?.(dua)}
        />
      ) : null}
    </article>
  );
};

export default DuaCard;
