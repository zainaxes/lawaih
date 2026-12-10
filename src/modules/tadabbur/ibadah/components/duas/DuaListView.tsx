/**
 * Lawaih Tadabbur — Category, Sequence & Saved Dua List View (`DuaListView`)
 *
 * Features:
 *  - Compact sticky header (Back button, title, sequence progress fraction + thin fill bar,
 *    and `Reset Today's Progress` action)
 *  - Smooth auto-scroll to the next uncompleted Dua after a 280ms beat when a counted Dua hits 0
 *  - Clean 1-line empty state for Saved Vault
 */

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import type { DuaItem } from '../../types/ibadah.types';
import type { MushafPointerResolver } from '../../services/mushafPointerResolver';
import type { IbadahReaderPrefs } from '../../storage/ibadahDb';
import { DuaCard } from './DuaCard';

export interface DuaListViewProps {
  title: string;
  urduTitle?: string;
  mode: 'category' | 'sequence' | 'saved';
  duas: DuaItem[];
  prefs: IbadahReaderPrefs;
  mushafResolver: MushafPointerResolver;
  getRemainingCount: (dua: DuaItem) => number;
  isDuaSaved: (duaId: string) => boolean;
  onBack: () => void;
  onIncreaseFont: () => void;
  onDecreaseFont: () => void;
  onToggleUrdu: () => void;
  onToggleEnglish: () => void;
  onTogglePhonetics: () => void;
  onToggleSave: (duaId: string) => void;
  onTapCount: (dua: DuaItem) => void;
  onResetCount: (dua: DuaItem) => void;
  onResetPackProgress: (duasInPack: readonly DuaItem[]) => void;
}

export const DuaListView: React.FC<DuaListViewProps> = ({
  title,
  urduTitle,
  mode,
  duas,
  prefs,
  mushafResolver,
  getRemainingCount,
  isDuaSaved,
  onBack,
  onIncreaseFont,
  onDecreaseFont,
  onToggleUrdu,
  onToggleEnglish,
  onTogglePhonetics,
  onToggleSave,
  onTapCount,
  onResetCount,
  onResetPackProgress,
}) => {
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const progress = useMemo(() => {
    const total = duas.length;
    let completed = 0;
    let anyStarted = false;
    for (const d of duas) {
      const rem = getRemainingCount(d);
      if (rem === 0) completed += 1;
      if (rem < d.repetitions) anyStarted = true;
    }
    return {
      completed,
      total,
      ratio: total > 0 ? completed / total : 0,
      anyStarted,
    };
  }, [duas, getRemainingCount]);

  const handleCountComplete = useCallback(
    (completedDua: DuaItem) => {
      const idx = duas.findIndex((d) => d.id === completedDua.id);
      if (idx === -1) return;

      // Find next uncompleted dua after current index
      const nextDua = duas.slice(idx + 1).find((d) => getRemainingCount(d) > 0);
      if (!nextDua) return;

      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(() => {
        const node = cardRefs.current.get(nextDua.id);
        if (!node || typeof node.scrollIntoView !== 'function') return;
        const prefersReducedMotion =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        node.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      }, 280);
    },
    [duas, getRemainingCount]
  );

  const showResetProgress = mode === 'sequence' || progress.anyStarted;

  return (
    <section
      aria-label={title}
      data-testid={`ibadah-list-view-${mode}`}
      className="ibadah-list-view"
    >
      <header className="ibadah-list-header">
        <div className="ibadah-list-header-row">
          <button
            type="button"
            data-testid="ibadah-list-back"
            aria-label="Back to Duas & Azkar"
            onClick={onBack}
            className="ibadah-icon-btn"
          >
            <ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" />
            <span>Back</span>
          </button>

          <div className="ibadah-list-heading-group">
            <h2 className="ibadah-list-title">{title}</h2>
            {urduTitle ? (
              <span dir="rtl" lang="ur" className="ibadah-list-title-ur">
                {urduTitle}
              </span>
            ) : null}
          </div>

          <div className="ibadah-list-header-right">
            {mode === 'sequence' && progress.total > 0 ? (
              <span
                data-testid="ibadah-sequence-progress"
                className="ibadah-list-fraction"
              >
                {progress.completed}/{progress.total}
              </span>
            ) : null}

            {showResetProgress && duas.length > 0 ? (
              <button
                type="button"
                data-testid="ibadah-reset-pack-progress"
                aria-label="Reset Today's Progress"
                onClick={() => onResetPackProgress(duas)}
                className="ibadah-reset-pack-btn"
              >
                <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>Reset Today&apos;s Progress</span>
              </button>
            ) : null}
          </div>
        </div>

        {mode === 'sequence' ? (
          <div className="ibadah-list-progress-track" aria-hidden="true">
            <div
              className="ibadah-list-progress-fill"
              style={{ transform: `scaleX(${progress.ratio})` }}
            />
          </div>
        ) : null}
      </header>

      {duas.length === 0 ? (
        <div
          data-testid="ibadah-list-empty"
          className="ibadah-empty-state"
        >
          {mode === 'saved' ? 'No saved duas yet.' : 'No duas in this list.'}
        </div>
      ) : (
        <div className="ibadah-card-stack">
          {duas.map((dua) => (
            <div
              key={dua.id}
              ref={(el) => {
                if (el) cardRefs.current.set(dua.id, el);
                else cardRefs.current.delete(dua.id);
              }}
              className="ibadah-card-anchor"
            >
              <DuaCard
                dua={dua}
                prefs={prefs}
                mushafResolver={mushafResolver}
                remainingCount={getRemainingCount(dua)}
                isSaved={isDuaSaved(dua.id)}
                onIncreaseFont={onIncreaseFont}
                onDecreaseFont={onDecreaseFont}
                onToggleUrdu={onToggleUrdu}
                onToggleEnglish={onToggleEnglish}
                onTogglePhonetics={onTogglePhonetics}
                onToggleSave={onToggleSave}
                onTapCount={onTapCount}
                onResetCount={onResetCount}
                onCountComplete={handleCountComplete}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default DuaListView;
