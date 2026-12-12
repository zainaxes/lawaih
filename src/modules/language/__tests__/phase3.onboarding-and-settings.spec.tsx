/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 3 Test Suite
 * (`src/modules/language/__tests__/phase3.onboarding-and-settings.spec.tsx`)
 *
 * Covers:
 *  1. First-Launch Onboarding Gate Behavior, Store Commit, Persistence & Transition to Children
 *  2. Zero Overhead / Zero Extra DOM for Returning Users (`hasCompletedLanguageOnboarding: true`)
 *  3. Independent Live Preview & Strict 3-Script Isolation (Quran Arabic + Urdu Nastaleeq + Latin UI)
 *  4. SettingsLanguagePanel Independent Live Switching (`appLanguage` vs `contentLanguage` + callback)
 *  5. Accessibility (`role="radiogroup"`, `role="radio"`, `aria-checked`, keyboard Enter/Space)
 *     & Nastaleeq Anti-Clipping (`overflow: visible`, `letter-spacing: 0`, `min-height: 48px`)
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  LanguageOnboardingGate,
  ONBOARDING_PREVIEW_AYAH_ARABIC,
  ONBOARDING_PREVIEW_TRANSLATIONS,
} from '../components/LanguageOnboardingGate';
import { LanguageOptionPill } from '../components/LanguageOptionPill';
import { SettingsLanguagePanel } from '../components/SettingsLanguagePanel';
import { getAppLanguageMeta } from '../registry/languageRegistry';
import {
  createMemoryLanguageStorage,
  LAWAIH_LANG_PREFS_STORAGE_KEY,
} from '../storage/languagePersistence';
import {
  createLanguageStore,
  LanguageProvider,
  type LanguageStoreInstance,
} from '../store/languageStore';
import type {
  AppLanguageCode,
  ContentLanguageCode,
} from '../types/language.types';

/**
 * Helper component that executes inside React's real render/hook context during
 * `renderToStaticMarkup`, capturing the live React element tree (including live
 * `onClick` / `onKeyDown` closures) while also producing the full HTML markup.
 */
function TreeCapture({
  render,
  onCapture,
}: {
  render: () => React.ReactNode | Promise<React.ReactNode>;
  onCapture: (node: React.ReactNode) => void;
}): React.ReactElement {
  const tree = render() as React.ReactNode;
  onCapture(tree);
  return React.createElement(React.Fragment, null, tree);
}

function renderWithLanguageStore(
  store: LanguageStoreInstance,
  render: () => React.ReactNode | Promise<React.ReactNode>
): { html: string; tree: React.ReactNode } {
  let captured: React.ReactNode = null;
  const html = renderToStaticMarkup(
    React.createElement(LanguageProvider, {
      store,
      children: React.createElement(TreeCapture, {
        render,
        onCapture: (node) => {
          captured = node;
        },
      }),
    })
  );
  return { html, tree: captured };
}

interface AnyElementProps {
  [key: string]: unknown;
  children?: React.ReactNode;
  onClick?: (event?: unknown) => void;
  onKeyDown?: (event: { key: string; preventDefault: () => void }) => void;
  style?: React.CSSProperties;
}

/**
 * Walks a React element tree (expanding stateless function components like
 * `LanguageOptionPill`) to locate the element with a matching `data-testid`.
 */
function findByTestId(
  node: React.ReactNode,
  testId: string
): React.ReactElement<AnyElementProps> | null {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
    return null;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findByTestId(child, testId);
      if (found) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) {
    return null;
  }

  const el = node as React.ReactElement<AnyElementProps>;
  if (el.props && el.props['data-testid'] === testId) {
    return el;
  }

  // Expand stateless child components (e.g., LanguageOptionPill) so we can inspect
  // their underlying `<button role="radio">` element and live handlers.
  if (typeof el.type === 'function' && el.type === LanguageOptionPill) {
    const rendered = (el.type as (p: AnyElementProps) => React.ReactNode)(el.props);
    return findByTestId(rendered, testId);
  }

  if (el.props && el.props.children !== undefined) {
    return findByTestId(el.props.children, testId);
  }

  return null;
}

function extractTagOpening(html: string, testId: string): string {
  const escaped = testId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(new RegExp(`<[^>]*data-testid="${escaped}"[^>]*>`, 'i'));
  return match ? match[0] : '';
}

function extractElementBlock(html: string, testId: string): string {
  const escaped = testId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(
    new RegExp(`<([a-z0-9]+)[^>]*data-testid="${escaped}"[^>]*>[\\s\\S]*?<\\/\\1>`, 'i')
  );
  return match ? match[0] : '';
}

// ---------------------------------------------------------------------------
// Test 1: First-Launch Gate Behavior, Commit, Persistence & Child Reveal
// ---------------------------------------------------------------------------
test('1. LanguageOnboardingGate blocks children until Continue, commits independently & persists', () => {
  const storage = createMemoryLanguageStorage();
  const store = createLanguageStore({
    webStorage: storage,
    initialState: {
      appLanguage: 'en',
      contentLanguage: 'en',
      hasCompletedLanguageOnboarding: false,
    },
  });

  const completedPayloads: Array<{
    appLanguage: AppLanguageCode;
    contentLanguage: ContentLanguageCode;
  }> = [];

  const { html: beforeHtml, tree } = renderWithLanguageStore(store, () =>
    LanguageOnboardingGate({
      initialDraftAppLanguage: 'en',
      initialDraftContentLanguage: 'ur',
      onComplete: (sel) => completedPayloads.push(sel),
      children: React.createElement('main', { 'data-testid': 'app-root' }, 'Taffarus Home'),
    })
  );

  // Onboarding gate is visible; child app is NOT mounted yet
  assert.ok(beforeHtml.includes('data-testid="language-onboarding-gate"'));
  assert.ok(!beforeHtml.includes('data-testid="app-root"'));
  assert.ok(!beforeHtml.includes('Taffarus Home'));

  // Click the primary Deep Ceramic Teal Continue button
  const continueBtn = findByTestId(tree, 'onboarding-continue-btn');
  assert.ok(continueBtn, 'Continue button must be present');
  assert.equal(typeof continueBtn.props.onClick, 'function');
  continueBtn.props.onClick!();

  // Store state committed independently
  const state = store.getState();
  assert.equal(state.appLanguage, 'en');
  assert.equal(state.contentLanguage, 'ur');
  assert.equal(state.hasCompletedLanguageOnboarding, true);

  // onComplete fired with exact selection
  assert.deepEqual(completedPayloads, [{ appLanguage: 'en', contentLanguage: 'ur' }]);

  // Persisted to storage under canonical key
  const rawPersisted = storage.getItem(LAWAIH_LANG_PREFS_STORAGE_KEY);
  assert.ok(rawPersisted, 'Preferences must be persisted to storage');
  const parsed = JSON.parse(rawPersisted) as Record<string, unknown>;
  assert.equal(parsed.appLanguage, 'en');
  assert.equal(parsed.contentLanguage, 'ur');
  assert.equal(parsed.hasCompletedLanguageOnboarding, true);

  // Re-rendering the gate now bypasses onboarding and renders children directly
  const { html: afterHtml } = renderWithLanguageStore(store, () =>
    LanguageOnboardingGate({
      children: React.createElement('main', { 'data-testid': 'app-root' }, 'Taffarus Home'),
    })
  );
  assert.equal(afterHtml, '<main data-testid="app-root">Taffarus Home</main>');
});

// ---------------------------------------------------------------------------
// Test 2: Zero Overhead for Returning Users
// ---------------------------------------------------------------------------
test('2. Returning users with completed onboarding receive children with zero extra DOM wrapper', () => {
  const storage = createMemoryLanguageStorage();
  const store = createLanguageStore({
    webStorage: storage,
    initialState: {
      appLanguage: 'en',
      contentLanguage: 'ur',
      hasCompletedLanguageOnboarding: true,
    },
  });

  const html = renderToStaticMarkup(
    React.createElement(LanguageProvider, {
      store,
      children: React.createElement(LanguageOnboardingGate, {
        children: React.createElement(
          'div',
          { 'data-testid': 'returning-app-shell' },
          'Already Onboarded'
        ),
      }),
    })
  );

  assert.equal(html, '<div data-testid="returning-app-shell">Already Onboarded</div>');
  assert.ok(!html.includes('language-onboarding-gate'));
  assert.ok(!html.includes('onboarding-continue-btn'));
});

// ---------------------------------------------------------------------------
// Test 3: Independent Live Preview & Strict 3-Script Isolation
// ---------------------------------------------------------------------------
test('3. Onboarding Live Preview strictly isolates Quran Arabic, Urdu Nastaleeq, and Latin UI', () => {
  const store = createLanguageStore({
    webStorage: createMemoryLanguageStorage(),
    initialState: {
      appLanguage: 'en',
      contentLanguage: 'ur',
      hasCompletedLanguageOnboarding: false,
    },
  });

  // Case A: English UI (`ltr`) + Urdu Content (`rtl`, Nastaleeq)
  const { html: mixedHtml } = renderWithLanguageStore(store, () =>
    LanguageOnboardingGate({
      initialDraftAppLanguage: 'en',
      initialDraftContentLanguage: 'ur',
      children: React.createElement('div', null, 'App'),
    })
  );

  const gateOpenTag = extractTagOpening(mixedHtml, 'language-onboarding-gate');
  assert.ok(gateOpenTag.includes('dir="ltr"'), 'Outer gate must follow draftAppLanguage (ltr)');
  assert.ok(gateOpenTag.includes('data-app-lang="en"'));
  assert.ok(gateOpenTag.includes('data-content-lang="ur"'));
  assert.ok(mixedHtml.includes('Choose Your Languages'));
  assert.ok(mixedHtml.includes('>Continue<'));

  // Quran Arabic preview uses Mushaf profile and NEVER leaks Noto Nastaliq Urdu
  const quranPreviewBlock = extractElementBlock(mixedHtml, 'onboarding-preview-quran');
  assert.ok(quranPreviewBlock.includes(ONBOARDING_PREVIEW_AYAH_ARABIC));
  assert.ok(quranPreviewBlock.includes('lawaih-script-quran'));
  assert.ok(quranPreviewBlock.includes('data-script-profile="quran_arabic"'));
  assert.ok(quranPreviewBlock.includes('--lawaih-mushaf-font'));
  assert.ok(
    !quranPreviewBlock.includes('Noto Nastaliq Urdu'),
    'Quran Arabic preview must never inherit Noto Nastaliq Urdu'
  );

  // Translation preview lives inside ContentDirectionIsland (`dir="rtl"`) with Kanz-ul-Iman Urdu
  const islandOpenTag = extractTagOpening(mixedHtml, 'onboarding-preview-translation-island');
  assert.ok(islandOpenTag.includes('dir="rtl"'));
  assert.ok(islandOpenTag.includes('data-content-lang="ur"'));

  const translationBlock = extractElementBlock(mixedHtml, 'onboarding-preview-translation');
  assert.ok(translationBlock.includes(ONBOARDING_PREVIEW_TRANSLATIONS.ur));
  assert.ok(translationBlock.includes('lawaih-script-urdu'));
  assert.ok(translationBlock.includes('Noto Nastaliq Urdu'));
  assert.ok(translationBlock.includes('letter-spacing:0'));
  assert.ok(translationBlock.includes('overflow:visible'));

  // Case B: Urdu UI (`rtl`) + English Content (`ltr`)
  const { html: reverseHtml } = renderWithLanguageStore(store, () =>
    LanguageOnboardingGate({
      initialDraftAppLanguage: 'ur',
      initialDraftContentLanguage: 'en',
      children: React.createElement('div', null, 'App'),
    })
  );

  const reverseGateTag = extractTagOpening(reverseHtml, 'language-onboarding-gate');
  assert.ok(reverseGateTag.includes('dir="rtl"'), 'Urdu UI draft must flip gate to dir="rtl"');
  assert.ok(reverseHtml.includes('اپنی زبانیں منتخب کریں'));
  assert.ok(reverseHtml.includes('آگے بڑھیں'));

  const reverseIslandTag = extractTagOpening(reverseHtml, 'onboarding-preview-translation-island');
  assert.ok(reverseIslandTag.includes('dir="ltr"'));
  assert.ok(reverseIslandTag.includes('data-content-lang="en"'));
  assert.ok(reverseHtml.includes(ONBOARDING_PREVIEW_TRANSLATIONS.en));
});

// ---------------------------------------------------------------------------
// Test 4: Settings Panel Independent Live Switching
// ---------------------------------------------------------------------------
test('4. SettingsLanguagePanel updates appLanguage and contentLanguage independently & fires callback', () => {
  const storage = createMemoryLanguageStorage();
  const store = createLanguageStore({
    webStorage: storage,
    initialState: {
      appLanguage: 'en',
      contentLanguage: 'ur',
      hasCompletedLanguageOnboarding: true,
    },
  });

  const contentChangedEvents: ContentLanguageCode[] = [];

  // Render initial state: app='en', content='ur'
  const firstRender = renderWithLanguageStore(store, () =>
    SettingsLanguagePanel({
      onContentLanguageChanged: (lang) => contentChangedEvents.push(lang),
    })
  );

  assert.ok(firstRender.html.includes('data-app-lang="en"'));
  assert.ok(firstRender.html.includes('data-content-lang="ur"'));
  assert.ok(firstRender.html.includes('data-testid="settings-override-note"'));

  // Switch ONLY App Language to Urdu
  const appUrPill = findByTestId(firstRender.tree, 'settings-app-lang-ur');
  assert.ok(appUrPill, 'settings-app-lang-ur pill must exist');
  appUrPill.props.onClick!();

  assert.equal(store.getState().appLanguage, 'ur');
  assert.equal(store.getState().contentLanguage, 'ur');
  assert.deepEqual(
    contentChangedEvents,
    [],
    'Changing App Language must NOT fire onContentLanguageChanged'
  );

  // Re-render panel and verify UI flipped to RTL while contentLanguage stayed 'ur'
  const secondRender = renderWithLanguageStore(store, () =>
    SettingsLanguagePanel({
      onContentLanguageChanged: (lang) => contentChangedEvents.push(lang),
    })
  );
  const panelOpenTag = extractTagOpening(secondRender.html, 'settings-language-panel');
  assert.ok(panelOpenTag.includes('dir="rtl"'));
  assert.ok(panelOpenTag.includes('data-app-lang="ur"'));
  assert.ok(panelOpenTag.includes('data-content-lang="ur"'));

  // Now switch ONLY Content Language to English
  const contentEnPill = findByTestId(secondRender.tree, 'settings-content-lang-en');
  assert.ok(contentEnPill, 'settings-content-lang-en pill must exist');
  contentEnPill.props.onClick!();

  assert.equal(store.getState().appLanguage, 'ur', 'App Language must remain Urdu');
  assert.equal(store.getState().contentLanguage, 'en', 'Content Language must update to English');
  assert.deepEqual(
    contentChangedEvents,
    ['en'],
    'Changing Content Language must invoke onContentLanguageChanged("en")'
  );
});

// ---------------------------------------------------------------------------
// Test 5: Accessibility & Nastaleeq Anti-Clipping Safety
// ---------------------------------------------------------------------------
test('5. Radio groups expose full ARIA semantics, keyboard activation, and Nastaleeq anti-clipping styles', () => {
  const store = createLanguageStore({
    webStorage: createMemoryLanguageStorage(),
    initialState: {
      appLanguage: 'en',
      contentLanguage: 'ur',
      hasCompletedLanguageOnboarding: false,
    },
  });

  // Check Onboarding ARIA + Nastaleeq styles
  const { html: onbHtml } = renderWithLanguageStore(store, () =>
    LanguageOnboardingGate({
      initialDraftAppLanguage: 'en',
      initialDraftContentLanguage: 'ur',
      children: React.createElement('div', null, 'App'),
    })
  );

  const onbAppGroup = extractTagOpening(onbHtml, 'onboarding-app-lang-group');
  const onbContentGroup = extractTagOpening(onbHtml, 'onboarding-content-lang-group');
  assert.ok(onbAppGroup.includes('role="radiogroup"'));
  assert.ok(onbAppGroup.includes('aria-labelledby="lawaih-onb-app-lang-label"'));
  assert.ok(onbContentGroup.includes('role="radiogroup"'));
  assert.ok(onbContentGroup.includes('aria-labelledby="lawaih-onb-content-lang-label"'));

  const onbAppEnTag = extractTagOpening(onbHtml, 'onboarding-app-lang-en');
  const onbAppUrBlock = extractElementBlock(onbHtml, 'onboarding-app-lang-ur');
  const onbContentUrBlock = extractElementBlock(onbHtml, 'onboarding-content-lang-ur');

  assert.ok(onbAppEnTag.includes('role="radio"'));
  assert.ok(onbAppEnTag.includes('aria-checked="true"'));
  assert.ok(onbAppUrBlock.includes('role="radio"'));
  assert.ok(onbAppUrBlock.includes('aria-checked="false"'));
  assert.ok(onbContentUrBlock.includes('aria-checked="true"'));

  // Nastaleeq anti-clipping guarantees on every Urdu pill
  for (const urduPillHtml of [onbAppUrBlock, onbContentUrBlock]) {
    assert.ok(urduPillHtml.includes('overflow:visible'), 'Urdu pill must enforce overflow:visible');
    assert.ok(urduPillHtml.includes('letter-spacing:0'), 'Urdu pill must enforce letter-spacing:0');
    assert.ok(urduPillHtml.includes('min-height:48px'), 'Urdu pill must have min-height:48px');
    assert.ok(
      urduPillHtml.includes('Noto Nastaliq Urdu'),
      'Urdu pill native label must render in Noto Nastaliq Urdu'
    );
    assert.ok(
      !urduPillHtml.includes('overflow:hidden'),
      'Urdu pill must never use overflow:hidden'
    );
  }

  // Check Settings ARIA radiogroups too
  const { html: settingsHtml } = renderWithLanguageStore(store, () =>
    SettingsLanguagePanel({})
  );
  assert.ok(
    extractTagOpening(settingsHtml, 'settings-app-lang-group').includes('role="radiogroup"')
  );
  assert.ok(
    extractTagOpening(settingsHtml, 'settings-content-lang-group').includes('role="radiogroup"')
  );

  // Check keyboard Enter / Space activation on LanguageOptionPill directly
  const urMeta = getAppLanguageMeta('ur');
  const keyboardSelected: AppLanguageCode[] = [];
  const pillEl = LanguageOptionPill({
    descriptor: urMeta,
    selected: false,
    onSelect: (code) => keyboardSelected.push(code),
    testId: 'kb-pill-ur',
  }) as React.ReactElement<AnyElementProps>;

  let preventedCount = 0;
  pillEl.props.onKeyDown!({
    key: 'Enter',
    preventDefault: () => {
      preventedCount += 1;
    },
  });
  pillEl.props.onKeyDown!({
    key: ' ',
    preventDefault: () => {
      preventedCount += 1;
    },
  });
  pillEl.props.onKeyDown!({
    key: 'Tab',
    preventDefault: () => {
      preventedCount += 1;
    },
  });

  assert.deepEqual(keyboardSelected, ['ur', 'ur']);
  assert.equal(preventedCount, 2);
});
