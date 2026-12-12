/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 2
 * Static CSS, Font Pipeline & Root DOM Sync Safety Audit Suite
 * (`src/modules/language/__tests__/phase2.fonts-and-css.spec.ts`)
 *
 * Verifies all 4 mandatory Phase 2 acceptance gates:
 *  1. Static CSS Nastaleeq Integrity (`font-display: swap`, `unicode-range` with `U+0600-06FF`, self-hosted `.woff2`)
 *  2. Static CSS Anti-Breakage Audit (`letter-spacing: 0 !important`, `overflow: visible`, Quran Mushaf immunity,
 *     permanent LTR lock on all 5 protected surfaces)
 *  3. Decoupled Root DOM Sync (`EN/UR` -> `dir="ltr"` + `contentDir="rtl"` + Urdu font pre-warm;
 *     `UR/EN` -> `dir="rtl"` + `contentDir="ltr"`)
 *  4. Offline Font Loader Safety (zero thrown errors when `caches`, `document.fonts`, or `fetch` are unavailable/failing)
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  DocumentLanguageSync,
  syncDocumentLanguageAndFonts,
  type DocumentRootLike,
} from '../components/DocumentLanguageSync';
import {
  DEFAULT_URDU_FONT_URLS,
  ensureUrduFontReady,
  LAWAIH_FONT_CACHE_NAME,
} from '../fonts/fontLoader';
import { createLanguageStore, LanguageProvider } from '../store/languageStore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const STYLES_DIR = resolve(__dirname, '../styles');

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

interface CssRuleBlock {
  selector: string;
  body: string;
}

function parseTopLevelCssBlocks(css: string): CssRuleBlock[] {
  const clean = stripCssComments(css);
  const blocks: CssRuleBlock[] = [];
  const regex = /([^{}]+)\{([^{}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(clean)) !== null) {
    blocks.push({
      selector: match[1].trim(),
      body: match[2].trim(),
    });
  }
  return blocks;
}

function createMockDocumentRoot(): DocumentRootLike {
  return {
    dir: '',
    lang: '',
    dataset: {},
  };
}

describe('Taffarus Language Engine — Phase 2 Fonts, CSS & Root Sync Audit', () => {
  it('1. Static CSS Nastaleeq Integrity: every Noto Nastaliq Urdu @font-face has font-display: swap, unicode-range U+0600-06FF, and self-hosted woff2', () => {
    const fontsCss = readFileSync(resolve(STYLES_DIR, 'lawaih-fonts.css'), 'utf8');
    const blocks = parseTopLevelCssBlocks(fontsCss);

    const rootBlock = blocks.find((b) => b.selector === ':root');
    assert.ok(rootBlock, 'lawaih-fonts.css must define :root custom properties');
    assert.ok(rootBlock.body.includes('--lawaih-font-ui:'));
    assert.ok(rootBlock.body.includes('--lawaih-font-urdu:'));
    assert.ok(rootBlock.body.includes('--lawaih-font-mushaf:'));

    const nastaleeqFaceBlocks = blocks.filter(
      (b) =>
        b.selector === '@font-face' &&
        /font-family\s*:\s*["']?Noto Nastaliq Urdu["']?/i.test(b.body)
    );

    assert.equal(
      nastaleeqFaceBlocks.length,
      2,
      'Expected exactly 2 @font-face declarations for Noto Nastaliq Urdu (weights 400 and 700)'
    );

    const seenWeights = new Set<string>();
    for (const face of nastaleeqFaceBlocks) {
      assert.match(
        face.body,
        /font-display\s*:\s*swap\s*;/i,
        'Every @font-face rule must declare font-display: swap'
      );
      assert.match(
        face.body,
        /unicode-range\s*:[^;]*U\+0600-06FF/i,
        'Every @font-face rule must isolate Nastaleeq via unicode-range containing U+0600-06FF'
      );
      assert.match(
        face.body,
        /url\(["']?\/fonts\/NotoNastaliqUrdu-(Regular|Bold)\.woff2["']?\)/i,
        'Every @font-face rule must reference self-hosted /fonts/NotoNastaliqUrdu-*.woff2'
      );
      const weightMatch = face.body.match(/font-weight\s*:\s*(\d+)/i);
      if (weightMatch) seenWeights.add(weightMatch[1]);
    }

    assert.ok(seenWeights.has('400'), 'Missing weight 400 @font-face');
    assert.ok(seenWeights.has('700'), 'Missing weight 700 @font-face');
  });

  it('2. Static CSS Anti-Breakage Audit: Nastaleeq anti-clipping, zero tracking, Quran Mushaf immunity, and permanent LTR lock on all 5 surfaces', () => {
    const safetyCss = readFileSync(resolve(STYLES_DIR, 'lawaih-i18n-safety.css'), 'utf8');
    const blocks = parseTopLevelCssBlocks(safetyCss);

    // 2a. .lawaih-script-urdu enforces letter-spacing: 0 !important & overflow: visible
    const urduBlock = blocks.find((b) => b.selector === '.lawaih-script-urdu');
    assert.ok(urduBlock, 'Missing .lawaih-script-urdu rule');
    assert.match(urduBlock.body, /letter-spacing\s*:\s*0\s*!important/i);
    assert.match(urduBlock.body, /overflow\s*:\s*visible/i);
    assert.match(urduBlock.body, /direction\s*:\s*rtl/i);

    // 2b. [data-app-lang="ur"] anti-clipping custom properties & interactive control rules
    const urVarsBlock = blocks.find((b) => b.selector === '[data-app-lang="ur"]');
    assert.ok(urVarsBlock, 'Missing [data-app-lang="ur"] variables rule');
    assert.match(urVarsBlock.body, /--lawaih-control-min-h\s*:\s*44px/);
    assert.match(urVarsBlock.body, /--lawaih-control-py\s*:\s*6px/);
    assert.match(urVarsBlock.body, /--lawaih-control-lh\s*:\s*2\.1/);
    assert.match(urVarsBlock.body, /--lawaih-badge-lh\s*:\s*2\.0/);
    assert.match(urVarsBlock.body, /--lawaih-heading-lh\s*:\s*2\.3/);
    assert.match(urVarsBlock.body, /--lawaih-body-lh\s*:\s*2\.5/);

    const urControlsBlock = blocks.find(
      (b) =>
        b.selector.includes('[data-app-lang="ur"] button') &&
        b.selector.includes('[data-app-lang="ur"] a') &&
        b.selector.includes('[data-app-lang="ur"] label') &&
        b.selector.includes('[data-app-lang="ur"] [role="tab"]')
    );
    assert.ok(urControlsBlock, 'Missing [data-app-lang="ur"] interactive controls rule');
    assert.match(urControlsBlock.body, /letter-spacing\s*:\s*0\s*!important/i);
    assert.match(urControlsBlock.body, /overflow\s*:\s*visible/i);

    // 2c. .lawaih-script-quran enforces var(--lawaih-mushaf-font...) with !important
    const quranBlock = blocks.find((b) => b.selector === '.lawaih-script-quran');
    assert.ok(quranBlock, 'Missing .lawaih-script-quran rule');
    assert.match(
      quranBlock.body,
      /font-family\s*:\s*var\(--lawaih-mushaf-font[^;]*\)\s*!important/i,
      '.lawaih-script-quran must enforce var(--lawaih-mushaf-font) with !important'
    );
    assert.ok(
      !quranBlock.body.includes('--lawaih-font-urdu'),
      '.lawaih-script-quran must NEVER reference Urdu Nastaleeq font'
    );

    // 2d. .lawaih-ltr-lock and all 5 protected surfaces enforce direction: ltr !important
    const ltrLockBlock = blocks.find((b) => b.selector.includes('.lawaih-ltr-lock'));
    assert.ok(ltrLockBlock, 'Missing .lawaih-ltr-lock rule');
    assert.match(ltrLockBlock.body, /direction\s*:\s*ltr\s*!important/i);
    assert.match(ltrLockBlock.body, /unicode-bidi\s*:\s*isolate\s*!important/i);

    const protectedSurfaces = [
      'audio-player',
      'video-scrubber',
      'clips-stage',
      'mushaf-page',
      'barcode-scanner',
    ];
    for (const surface of protectedSurfaces) {
      assert.ok(
        ltrLockBlock.selector.includes(`[data-lawaih-surface="${surface}"]`),
        `Protected surface [data-lawaih-surface="${surface}"] missing from permanent LTR lock`
      );
    }

    // 2e. Opt-in directional icon mirroring & logical utilities present
    const flipBlock = blocks.find((b) => b.selector === '[data-app-dir="rtl"] .lawaih-rtl-flip');
    assert.ok(flipBlock, 'Missing opt-in [data-app-dir="rtl"] .lawaih-rtl-flip rule');
    assert.match(flipBlock.body, /transform\s*:\s*scaleX\(-1\)/i);

    for (const util of [
      '.lawaih-text-start',
      '.lawaih-text-end',
      '.lawaih-ms-auto',
      '.lawaih-me-auto',
      '.lawaih-row-logical',
    ]) {
      assert.ok(
        blocks.some((b) => b.selector === util),
        `Missing logical utility class ${util}`
      );
    }
  });

  it('3. Decoupled Root DOM Sync: EN/UR keeps dir="ltr" + pre-warms Urdu font; UR/EN sets dir="rtl" + contentDir="ltr"', () => {
    // 3a. appLanguage: 'en', contentLanguage: 'ur'
    const enUrRoot = createMockDocumentRoot();
    let fontLoaderCalls = 0;
    const enUrResult = syncDocumentLanguageAndFonts('en', 'ur', {
      documentRoot: enUrRoot,
      fontLoader: () => {
        fontLoaderCalls += 1;
      },
    });

    assert.equal(enUrRoot.dir, 'ltr');
    assert.equal(enUrRoot.lang, 'en');
    assert.equal(enUrRoot.dataset.appLang, 'en');
    assert.equal(enUrRoot.dataset.appDir, 'ltr');
    assert.equal(enUrRoot.dataset.contentLang, 'ur');
    assert.equal(enUrRoot.dataset.contentDir, 'rtl');
    assert.equal(enUrResult.shouldPrewarmUrduFont, true);
    assert.equal(fontLoaderCalls, 1, 'ensureUrduFontReady MUST be called when contentLanguage === "ur"');

    // 3b. appLanguage: 'ur', contentLanguage: 'en'
    const urEnRoot = createMockDocumentRoot();
    let urEnFontCalls = 0;
    const urEnResult = syncDocumentLanguageAndFonts('ur', 'en', {
      documentRoot: urEnRoot,
      fontLoader: () => {
        urEnFontCalls += 1;
      },
    });

    assert.equal(urEnRoot.dir, 'rtl');
    assert.equal(urEnRoot.lang, 'ur');
    assert.equal(urEnRoot.dataset.appLang, 'ur');
    assert.equal(urEnRoot.dataset.appDir, 'rtl');
    assert.equal(urEnRoot.dataset.contentLang, 'en');
    assert.equal(urEnRoot.dataset.contentDir, 'ltr');
    assert.equal(urEnResult.shouldPrewarmUrduFont, true);
    assert.equal(urEnFontCalls, 1, 'ensureUrduFontReady MUST be called when appLanguage === "ur"');

    // 3c. appLanguage: 'en', contentLanguage: 'en' -> zero unnecessary Urdu font pre-warm
    const enEnRoot = createMockDocumentRoot();
    let enEnFontCalls = 0;
    syncDocumentLanguageAndFonts('en', 'en', {
      documentRoot: enEnRoot,
      fontLoader: () => {
        enEnFontCalls += 1;
      },
    });
    assert.equal(enEnRoot.dir, 'ltr');
    assert.equal(enEnRoot.dataset.contentDir, 'ltr');
    assert.equal(enEnFontCalls, 0);

    // 3d. SSR / React mount safety: <DocumentLanguageSync /> renders null cleanly with zero throw
    const store = createLanguageStore({
      webStorage: null,
      initialState: { appLanguage: 'en', contentLanguage: 'ur' },
    });
    const html = renderToStaticMarkup(
      React.createElement(LanguageProvider, {
        store,
        children: React.createElement(DocumentLanguageSync),
      })
    );
    assert.equal(html, '');
  });

  it('4. Offline Font Loader Safety: resolves cleanly with zero thrown errors when caches, document.fonts, or fetch fail, and caches offline when available', async () => {
    // 4a. Completely unavailable caches & document.fonts + rejecting fetch (Airplane Mode)
    const offlineResult = await ensureUrduFontReady({
      cachesImpl: null,
      fontFaceSet: null,
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as typeof fetch,
    });
    assert.equal(offlineResult.loaded, false);
    assert.equal(offlineResult.cachedOffline, false);
    assert.deepEqual(offlineResult.cachedUrls, []);

    // 4b. Cache Storage present, fetch rejects in Airplane Mode -> zero throw
    const storedMap = new Map<string, Response>();
    let openedCacheName = '';
    const mockCaches = {
      async open(name: string) {
        openedCacheName = name;
        return {
          async match(url: string) {
            return storedMap.get(url);
          },
          async put(url: string, res: Response) {
            storedMap.set(url, res);
          },
        } as unknown as Cache;
      },
    } as unknown as CacheStorage;

    const rejectingFetchResult = await ensureUrduFontReady({
      cachesImpl: mockCaches,
      fontFaceSet: null,
      fetchImpl: (async () => {
        throw new TypeError('Network unreachable');
      }) as typeof fetch,
    });
    assert.equal(openedCacheName, LAWAIH_FONT_CACHE_NAME);
    assert.equal(rejectingFetchResult.cachedOffline, false);
    assert.deepEqual(rejectingFetchResult.cachedUrls, []);

    // 4c. Online pre-warm populates `lawaih-fonts-v1` and marks `loaded: true`
    const mockFontSet = {
      check: () => false,
      load: async () => [{} as FontFace],
    } as unknown as FontFaceSet;

    const onlineResult = await ensureUrduFontReady({
      cachesImpl: mockCaches,
      fontFaceSet: mockFontSet,
      fetchImpl: (async () =>
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { 'content-type': 'font/woff2' },
        })) as typeof fetch,
    });

    assert.equal(onlineResult.loaded, true);
    assert.equal(onlineResult.cachedOffline, true);
    assert.deepEqual(onlineResult.cachedUrls, [...DEFAULT_URDU_FONT_URLS]);
    assert.equal(storedMap.size, 2);
  });
});
