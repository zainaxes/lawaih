/**
 * Taffarus Tadabbur — Multi-Alternative Chips Strip (PK + Global)
 *
 * Shared across Phase 2 `DualResultSheet` and Phase 3 `BoycottBrandSearchView`.
 * Never shows a single-brand endorsement — always surfaces multiple verified local (PK) & global alternatives.
 */

import React from 'react';
import type { BoycottAlternative, ScannerLang } from '../../types/scanner.types';

export interface AlternativesStripProps {
  localAlternativesPk: readonly BoycottAlternative[];
  globalAlternatives: readonly BoycottAlternative[];
  lang?: ScannerLang;
}

export const AlternativesStrip: React.FC<AlternativesStripProps> = ({
  localAlternativesPk,
  globalAlternatives,
  lang = 'en',
}) => {
  if (localAlternativesPk.length === 0 && globalAlternatives.length === 0) {
    return null;
  }

  return (
    <div className="hs-alt-wrap" data-testid="alternatives-strip">
      {localAlternativesPk.length > 0 && (
        <div className="hs-alt-group">
          <div
            className="hs-alt-label"
            dir={lang === 'ur' ? 'rtl' : 'ltr'}
            lang={lang}
          >
            {lang === 'ur' ? 'مقامی متبادل (پاکستان)' : 'Local Alternatives (PK)'}
          </div>
          <div className="hs-chip-row" role="list" aria-label="Local Alternatives Pakistan">
            {localAlternativesPk.map((alt) => (
              <span
                key={`pk-${alt.name}`}
                role="listitem"
                className="hs-alt-chip hs-alt-chip-pk"
                dir="ltr"
              >
                {alt.name}
              </span>
            ))}
          </div>
        </div>
      )}

      {globalAlternatives.length > 0 && (
        <div className="hs-alt-group">
          <div
            className="hs-alt-label"
            dir={lang === 'ur' ? 'rtl' : 'ltr'}
            lang={lang}
          >
            {lang === 'ur' ? 'عالمی متبادل' : 'Global Alternatives'}
          </div>
          <div className="hs-chip-row" role="list" aria-label="Global Alternatives">
            {globalAlternatives.map((alt) => (
              <span
                key={`gl-${alt.name}`}
                role="listitem"
                className="hs-alt-chip hs-alt-chip-global"
                dir="ltr"
              >
                {alt.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
