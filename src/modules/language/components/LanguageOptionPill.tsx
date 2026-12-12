/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 3
 * Accessible Native-Script Language Option Pill
 * (`src/modules/language/components/LanguageOptionPill.tsx`)
 *
 * Design & Anti-Clipping Invariants:
 *  - Obsidian surface (`#1C1D20` / `1px solid #242528`), selected Deep Ceramic Teal
 *    (`#162424` fill + `1.5px solid #348888` border).
 *  - Renders each language's `nativeName` in its own native script via `<LocalizedText>`
 *    so `اردو` ALWAYS renders in crisp, unclipped Noto Nastaliq Urdu (`letterSpacing: 0`,
 *    `overflow: 'visible'`, zero fixed height, `minHeight: 48`).
 *  - Full ARIA radio semantics (`role="radio"`, `aria-checked`) + Enter/Space keyboard support.
 */

import React from 'react';
import type {
  AppLanguageCode,
  ContentLanguageCode,
  LanguageDescriptor,
} from '../types/language.types';
import { LocalizedText } from './SafetyPrimitives';

export interface LanguageOptionPillProps<
  TCode extends AppLanguageCode | ContentLanguageCode = AppLanguageCode | ContentLanguageCode,
> {
  descriptor: LanguageDescriptor<TCode>;
  selected: boolean;
  onSelect: (code: TCode) => void;
  testId?: string;
}

export function LanguageOptionPill<
  TCode extends AppLanguageCode | ContentLanguageCode,
>({
  descriptor,
  selected,
  onSelect,
  testId,
}: LanguageOptionPillProps<TCode>): React.ReactElement {
  const showEnglishMeta =
    descriptor.englishName.trim().toLowerCase() !== descriptor.nativeName.trim().toLowerCase();
  const isUrdu = descriptor.scriptProfile === 'urdu_nastaleeq';

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      onSelect(descriptor.code);
    }
  };

  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-testid={testId ?? `lang-pill-${descriptor.code}`}
      data-lang-code={descriptor.code}
      data-selected={selected ? 'true' : 'false'}
      onClick={() => onSelect(descriptor.code)}
      onKeyDown={handleKeyDown}
      className={isUrdu ? 'lawaih-script-urdu' : undefined}
      style={{
        flex: '1 1 0',
        minWidth: 132,
        minHeight: 48,
        padding: '10px 14px',
        borderRadius: 10,
        border: selected ? '1.5px solid #348888' : '1px solid #242528',
        backgroundColor: selected ? '#162424' : '#1C1D20',
        color: '#E5E5E7',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        cursor: 'pointer',
        overflow: 'visible',
        letterSpacing: isUrdu ? 0 : undefined,
        textAlign: 'start',
        transition: 'background-color 150ms ease, border-color 150ms ease',
        boxSizing: 'border-box',
      }}
    >
      <span
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 2,
          overflow: 'visible',
          minWidth: 0,
        }}
      >
        <LocalizedText
          domain="ui"
          role="control"
          langOverride={descriptor.code}
          as="span"
          className={isUrdu ? 'lawaih-script-urdu' : 'lawaih-script-latin'}
          style={{
            color: '#E5E5E7',
            fontWeight: selected ? 700 : 500,
            paddingTop: isUrdu ? 4 : 0,
            paddingBottom: isUrdu ? 4 : 0,
            minHeight: isUrdu ? 32 : undefined,
            overflow: 'visible',
            letterSpacing: 0,
          }}
        >
          {descriptor.nativeName}
        </LocalizedText>

        {showEnglishMeta ? (
          <span
            dir="ltr"
            style={{
              fontSize: 11.5,
              lineHeight: 1.3,
              color: '#8E9696',
              fontFamily: 'var(--lawaih-font-ui, system-ui, -apple-system, sans-serif)',
              unicodeBidi: 'isolate',
            }}
          >
            {descriptor.englishName}
          </span>
        ) : null}
      </span>

      <span
        aria-hidden="true"
        style={{
          width: 18,
          height: 18,
          borderRadius: 999,
          flexShrink: 0,
          border: selected ? '1.5px solid #348888' : '1.5px solid #3A3D42',
          backgroundColor: selected ? '#348888' : 'transparent',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxSizing: 'border-box',
        }}
      >
        {selected ? (
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: 999,
              backgroundColor: '#0A0B0C',
            }}
          />
        ) : null}
      </span>
    </button>
  );
}
