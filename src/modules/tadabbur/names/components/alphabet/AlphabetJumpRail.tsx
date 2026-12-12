/**
 * Taffarus Tadabbur — Feature #4: Dual-Script Alphabet Jump Rail (`AlphabetJumpRail.tsx`)
 *
 * Compact, sticky, thumb-friendly letter selector rail:
 *  - Clean 2-pill script switcher: `A – Z` (`dir="ltr"`) | `ا – ی` (`dir="rtl" lang="ur"`)
 *  - Scrollable single-row letter chip rail (`>= 40x40px` hit targets, active letter highlighted
 *    in `--brand-accent`, smoothly auto-centers active letter in viewport)
 */

import React, { useEffect, useRef } from 'react';
import {
  getAlphabetForScript,
  type AlphabetScript,
} from '../../constants/alphabets';

export interface AlphabetJumpRailProps {
  script: AlphabetScript;
  activeLetter: string;
  onScriptChange: (script: AlphabetScript) => void;
  onLetterSelect: (letter: string) => void;
}

export const AlphabetJumpRail: React.FC<AlphabetJumpRailProps> = ({
  script,
  activeLetter,
  onScriptChange,
  onLetterSelect,
}) => {
  const letters = getAlphabetForScript(script);
  const isUrduScript = script === 'ur';
  const activeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = activeButtonRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    try {
      el.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    } catch {
      // Fallback for runtimes without scrollIntoView options support
    }
  }, [script, activeLetter]);

  return (
    <div
      className="nm-alpha-rail-wrap"
      data-testid="alphabet-jump-rail"
      data-script={script}
    >
      {/* 2-Pill Script Switcher: A – Z | ا – ی */}
      <div
        className="nm-script-switcher"
        role="group"
        aria-label="Alphabet script"
        data-testid="alphabet-script-switcher"
      >
        <button
          type="button"
          className={`nm-script-pill ${script === 'en' ? 'is-active' : ''}`}
          aria-pressed={script === 'en'}
          onClick={() => onScriptChange('en')}
          dir="ltr"
          data-testid="script-pill-en"
        >
          A – Z
        </button>

        <button
          type="button"
          className={`nm-script-pill nm-script-pill-ur ${script === 'ur' ? 'is-active' : ''}`}
          aria-pressed={script === 'ur'}
          onClick={() => onScriptChange('ur')}
          dir="rtl"
          lang="ur"
          data-testid="script-pill-ur"
        >
          ا – ی
        </button>
      </div>

      {/* Scrollable Single-Row Letter Chip Rail */}
      <div
        className="nm-letter-rail"
        role="listbox"
        aria-label={isUrduScript ? 'Urdu alphabet letters' : 'English alphabet letters'}
        dir={isUrduScript ? 'rtl' : 'ltr'}
        lang={isUrduScript ? 'ur' : 'en'}
        data-testid="alphabet-letter-rail"
      >
        {letters.map((letter) => {
          const isActive = letter === activeLetter;
          return (
            <button
              key={letter}
              ref={isActive ? activeButtonRef : null}
              type="button"
              role="option"
              aria-selected={isActive}
              aria-label={`Letter ${letter}`}
              className={`nm-letter-chip ${isActive ? 'is-active' : ''} ${
                isUrduScript ? 'is-ur' : ''
              }`}
              onClick={() => onLetterSelect(letter)}
              data-testid={`letter-chip-${letter}`}
            >
              {letter}
            </button>
          );
        })}
      </div>
    </div>
  );
};
