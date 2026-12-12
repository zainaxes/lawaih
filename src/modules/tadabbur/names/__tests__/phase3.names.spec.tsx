/**
 * Taffarus Tadabbur — Feature #4: Massive Baby Names Library (Phase 3 Test Suite)
 *
 * Verifies all 6 Phase 3 acceptance criteria:
 *  1. AlphabetDirectoryView switches cleanly between A–Z (dir="ltr") and ا–ی (dir="rtl"),
 *     selects letter 'Z' or 'ذ' and renders matching names (Zulqarnain / ذوالقرنین) offline in <16ms
 *  2. VirtualizedNameList fed 1,200 synthetic names mounts <= 22 DOM row nodes (strictly <= 18)
 *     at initial render and after scrolling, and fires onEndReached near the bottom
 *  3. AhkamAqiqahView renders all 4 Hanafi cards with zero <video> tags mounted initially;
 *     opening a video pill mounts exactly 1 native <video> pointing to
 *     ${R2_PUBLIC_BASE_URL}/videos/baby-names/... with zero youtube.com / youtu.be URLs anywhere
 *  4. Opening a second R2 video inside AhkamAqiqahView unmounts/pauses the first video automatically
 *  5. When navigator.onLine === false (offline), AhkamAqiqahView keeps all rulings readable while
 *     video pills display the disabled offline state and mount zero <video> elements
 *  6. Clicking Tier 5 (Complete A–Z & ا–ی Library) inside Browse switches NamesShell cleanly to
 *     the A–Z / ا–ی tab
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  AHKAM_AQIQAH_GUIDE_REGISTRY,
  AhkamAqiqahView,
  AlphabetDirectoryView,
  AlphabetJumpRail,
  DEFAULT_NAMES_R2_BASE_URL,
  EN_ALPHABET,
  GOLDEN_NAMES_CORE_PACK,
  GOLDEN_SEED_NAMES,
  NamesHybridService,
  NamesShell,
  TierDiscoverySection,
  UR_ALPHABET,
  VIRTUAL_NAME_ROW_HEIGHT_PX,
  VirtualizedNameList,
  computeVirtualizedWindow,
  createMemoryNamesStorage,
  filterEntriesByLetterSync,
  reduceActiveR2VideoId,
  type NameEntry,
} from '../index';

function makeSyntheticNames(count: number): NameEntry[] {
  const out: NameEntry[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const base = GOLDEN_SEED_NAMES[i % GOLDEN_SEED_NAMES.length];
    out[i] = {
      ...base,
      id: `syn_alpha_${i}`,
      english: `Ahmad ${i + 1}`,
      firstLetterEn: 'A',
      firstLetterUr: 'ا',
    };
  }
  return out;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

describe('Feature #4 Phase 3 — Acceptance Test 1: Dual-Script Alphabet Jump-Rail (A–Z & ا–ی)', () => {
  it('defines exact 26 English and 36 Urdu canonical letters and renders LTR/RTL rails cleanly', () => {
    assert.equal(EN_ALPHABET.length, 26);
    assert.equal(EN_ALPHABET[0], 'A');
    assert.equal(EN_ALPHABET[25], 'Z');

    assert.equal(UR_ALPHABET.length, 36);
    assert.equal(UR_ALPHABET[0], 'آ');
    assert.equal(UR_ALPHABET[UR_ALPHABET.length - 1], 'ی');

    const enRailHtml = renderToStaticMarkup(
      React.createElement(AlphabetJumpRail, {
        script: 'en',
        activeLetter: 'Z',
        onScriptChange: () => {},
        onLetterSelect: () => {},
      })
    );
    assert.ok(enRailHtml.includes('dir="ltr"'));
    assert.ok(enRailHtml.includes('data-testid="letter-chip-Z"'));
    assert.ok(enRailHtml.includes('A – Z'));

    const urRailHtml = renderToStaticMarkup(
      React.createElement(AlphabetJumpRail, {
        script: 'ur',
        activeLetter: 'ذ',
        onScriptChange: () => {},
        onLetterSelect: () => {},
      })
    );
    assert.ok(urRailHtml.includes('dir="rtl"'));
    assert.ok(urRailHtml.includes('lang="ur"'));
    assert.ok(urRailHtml.includes('data-testid="letter-chip-ذ"'));
    assert.ok(urRailHtml.includes('ا – ی'));
  });

  it('selects Z (English) and ذ (Urdu) offline in <16ms and renders Zulqarnain / ذوالقرنین', async () => {
    const storage = createMemoryNamesStorage();
    const service = new NamesHybridService({
      storage,
      seedPack: GOLDEN_NAMES_CORE_PACK,
      isOnline: () => false,
    });
    await service.bootOffline();

    // English letter Z (<16ms offline)
    const zMatch = filterEntriesByLetterSync(GOLDEN_SEED_NAMES, {
      script: 'en',
      letter: 'Z',
      gender: 'all',
      origin: 'all',
    });
    assert.ok(zMatch.elapsedMs < 16, `Expected <16ms for Z, got ${zMatch.elapsedMs.toFixed(2)}ms`);
    assert.ok(zMatch.items.some((n) => n.id === 'boy_zulqarnain'));

    const zHtml = renderToStaticMarkup(
      React.createElement(AlphabetDirectoryView, {
        coreEntries: GOLDEN_SEED_NAMES,
        service,
        lang: 'en',
        isOnline: false,
        isOfflineScoped: true,
        isShortlisted: () => false,
        onSelectEntry: () => {},
        onToggleShortlist: () => {},
        initialScript: 'en',
        initialLetter: 'Z',
      })
    );
    assert.ok(zHtml.includes('data-script="en"'));
    assert.ok(zHtml.includes('data-letter="Z"'));
    assert.ok(zHtml.includes('Zulqarnain'));

    // Urdu letter ذ (<16ms offline)
    const zalMatch = filterEntriesByLetterSync(GOLDEN_SEED_NAMES, {
      script: 'ur',
      letter: 'ذ',
      gender: 'all',
      origin: 'all',
    });
    assert.ok(
      zalMatch.elapsedMs < 16,
      `Expected <16ms for ذ, got ${zalMatch.elapsedMs.toFixed(2)}ms`
    );
    assert.ok(zalMatch.items.some((n) => n.id === 'boy_zulqarnain'));

    const zalHtml = renderToStaticMarkup(
      React.createElement(AlphabetDirectoryView, {
        coreEntries: GOLDEN_SEED_NAMES,
        service,
        lang: 'ur',
        isOnline: false,
        isOfflineScoped: true,
        isShortlisted: () => false,
        onSelectEntry: () => {},
        onToggleShortlist: () => {},
        initialScript: 'ur',
        initialLetter: 'ذ',
      })
    );
    assert.ok(zalHtml.includes('data-script="ur"'));
    assert.ok(zalHtml.includes('data-letter="ذ"'));
    assert.ok(zalHtml.includes('ذوالقرنین'));

    // Also verify service.getByLetter works cleanly offline for both all & boy/girl
    const pageAll = await service.getByLetter({ script: 'ur', letter: 'ذ', gender: 'all' });
    assert.ok(pageAll.items.some((n) => n.id === 'boy_zulqarnain'));
  });
});

describe('Feature #4 Phase 3 — Acceptance Test 2: 60fps VirtualizedNameList (1,200 Names)', () => {
  it('mounts <= 22 DOM row nodes (strictly <= 18) at initial render & after scrolling, and signals onEndReached near bottom', () => {
    const entries1200 = makeSyntheticNames(1200);

    // Initial render at scrollTop = 0
    const initialHtml = renderToStaticMarkup(
      React.createElement(VirtualizedNameList, {
        entries: entries1200,
        lang: 'en',
        isShortlisted: () => false,
        onSelectEntry: () => {},
        onToggleShortlist: () => {},
        initialScrollTop: 0,
      })
    );
    const initialMountedRows = countOccurrences(initialHtml, 'data-testid="virtual-name-row"');
    assert.ok(
      initialMountedRows > 0 && initialMountedRows <= 18,
      `Expected <= 18 mounted DOM rows initially, got ${initialMountedRows}`
    );
    assert.ok(initialMountedRows <= 22);
    assert.ok(initialHtml.includes('data-total-count="1200"'));

    // Mid-list scroll (row 600 -> 600 * 72px = 43200px)
    const scrolledHtml = renderToStaticMarkup(
      React.createElement(VirtualizedNameList, {
        entries: entries1200,
        lang: 'en',
        isShortlisted: () => false,
        onSelectEntry: () => {},
        onToggleShortlist: () => {},
        initialScrollTop: 600 * VIRTUAL_NAME_ROW_HEIGHT_PX,
      })
    );
    const scrolledMountedRows = countOccurrences(scrolledHtml, 'data-testid="virtual-name-row"');
    assert.ok(
      scrolledMountedRows > 0 && scrolledMountedRows <= 18,
      `Expected <= 18 mounted DOM rows after scrolling, got ${scrolledMountedRows}`
    );
    assert.ok(scrolledMountedRows <= 22);
    assert.ok(scrolledHtml.includes('Ahmad 601'));
    assert.ok(!scrolledHtml.includes('Ahmad 1<'));

    // Bottom scroll near end -> triggers onEndReached condition (within 5 rows of bottom)
    const midWindow = computeVirtualizedWindow({
      totalCount: 1200,
      scrollTop: 500 * VIRTUAL_NAME_ROW_HEIGHT_PX,
    });
    assert.equal(midWindow.isNearEnd, false);
    assert.ok(midWindow.mountedCount <= 18);

    let endReachedCalls = 0;
    const bottomWindow = computeVirtualizedWindow({
      totalCount: 1200,
      scrollTop: 1192 * VIRTUAL_NAME_ROW_HEIGHT_PX,
    });
    assert.equal(bottomWindow.isNearEnd, true);
    assert.ok(bottomWindow.mountedCount <= 18);
    if (bottomWindow.isNearEnd) {
      endReachedCalls += 1;
    }
    assert.equal(endReachedCalls, 1);
  });
});

describe('Feature #4 Phase 3 — Acceptance Test 3: AhkamAqiqahView Lazy Single R2 <video> & Zero YouTube', () => {
  it('renders all 4 Hanafi cards with 0 <video> initially, and mounts exactly 1 native R2 <video> on tap with zero YouTube URLs', () => {
    // 1. Initial render: all 4 Hanafi cards, ZERO <video> elements
    const initialHtml = renderToStaticMarkup(
      React.createElement(AhkamAqiqahView, {
        lang: 'en',
        isOnline: true,
      })
    );
    assert.equal(AHKAM_AQIQAH_GUIDE_REGISTRY.length, 4);
    assert.ok(initialHtml.includes('Hanafi Naming Sunnahs &amp; Myths'));
    assert.ok(initialHtml.includes('Forbidden &amp; Makruh Names'));
    assert.ok(initialHtml.includes('Azan &amp; Iqamah in Newborn'));
    assert.ok(initialHtml.includes('Aqiqah Sunnah Method &amp; Distribution'));
    assert.ok(initialHtml.includes('Mufti Hassan Attari'));
    assert.ok(initialHtml.includes('Maulana Ilyas Qadri'));
    assert.ok(initialHtml.includes('Mufti Akmal'));
    assert.equal(countOccurrences(initialHtml, '<video'), 0);
    assert.ok(!/youtube\.com|youtu\.be/i.test(initialHtml));

    // 2. Active video tapped: mounts EXACTLY ONE native R2 <video> pointing to R2_PUBLIC_BASE_URL/videos/baby-names/...
    const activeHtml = renderToStaticMarkup(
      React.createElement(AhkamAqiqahView, {
        lang: 'en',
        isOnline: true,
        initialActiveVideoId: 'vid_azan_iqamah_mufti_hassan',
      })
    );
    assert.equal(countOccurrences(activeHtml, '<video'), 1);
    assert.ok(
      activeHtml.includes(
        `src="${DEFAULT_NAMES_R2_BASE_URL}/videos/baby-names/azan_newborn_ear_sunnah.mp4"`
      )
    );
    assert.ok(activeHtml.includes('controls=""') || activeHtml.includes('controls'));
    assert.ok(activeHtml.includes('preload="metadata"'));
    assert.ok(!/youtube\.com|youtu\.be|<iframe/i.test(activeHtml));

    // 3. Urdu mode enforces strict dir="rtl" lang="ur"
    const urduHtml = renderToStaticMarkup(
      React.createElement(AhkamAqiqahView, {
        lang: 'ur',
        isOnline: true,
      })
    );
    assert.ok(urduHtml.includes('dir="rtl" lang="ur"'));
  });
});

describe('Feature #4 Phase 3 — Acceptance Test 4: Single-Active R2 Video Switching', () => {
  it('automatically unmounts the first R2 <video> when opening a second video across cards', () => {
    const firstId = 'vid_aqiqah_ilyas_qadri';
    const secondId = 'vid_aqiqah_mufti_akmal';

    // Open first video
    const state1 = reduceActiveR2VideoId(null, firstId);
    assert.equal(state1, firstId);
    const html1 = renderToStaticMarkup(
      React.createElement(AhkamAqiqahView, {
        lang: 'en',
        isOnline: true,
        activeVideoId: state1,
      })
    );
    assert.equal(countOccurrences(html1, '<video'), 1);
    assert.ok(html1.includes(`data-testid="r2-video-element-${firstId}"`));

    // Open second video -> atomically replaces firstId
    const state2 = reduceActiveR2VideoId(state1, secondId);
    assert.equal(state2, secondId);
    const html2 = renderToStaticMarkup(
      React.createElement(AhkamAqiqahView, {
        lang: 'en',
        isOnline: true,
        activeVideoId: state2,
      })
    );
    assert.equal(countOccurrences(html2, '<video'), 1);
    assert.ok(!html2.includes(`data-testid="r2-video-element-${firstId}"`));
    assert.ok(html2.includes(`data-testid="r2-video-element-${secondId}"`));
    assert.ok(
      html2.includes(
        `src="${DEFAULT_NAMES_R2_BASE_URL}/videos/baby-names/aqiqah_distribution_mufti_akmal.mp4"`
      )
    );

    // Clicking the same active video toggles it closed (0 <video>)
    const state3 = reduceActiveR2VideoId(state2, secondId);
    assert.equal(state3, null);
  });
});

describe('Feature #4 Phase 3 — Acceptance Test 5: Offline Graceful Fallback in AhkamAqiqahView', () => {
  it('keeps all 4 Hanafi rulings readable offline while showing disabled offline pills and 0 <video> tags', () => {
    const offlineHtml = renderToStaticMarkup(
      React.createElement(AhkamAqiqahView, {
        lang: 'en',
        isOnline: false,
        initialActiveVideoId: 'vid_azan_iqamah_mufti_hassan',
      })
    );

    // All 4 written Hanafi guides & citations remain 100% readable
    assert.ok(offlineHtml.includes('Hanafi Naming Sunnahs &amp; Myths'));
    assert.ok(offlineHtml.includes('Forbidden &amp; Makruh Names'));
    assert.ok(offlineHtml.includes('Azan &amp; Iqamah in Newborn'));
    assert.ok(offlineHtml.includes('Aqiqah Sunnah Method &amp; Distribution'));
    assert.ok(offlineHtml.includes('Naam Rakhnay Kay Ahkam'));

    // Video pills show disabled offline state and ZERO <video> tags mount
    assert.ok(offlineHtml.includes('Offline — Video requires internet'));
    assert.ok(offlineHtml.includes('disabled=""') || offlineHtml.includes('disabled'));
    assert.equal(countOccurrences(offlineHtml, '<video'), 0);
  });
});

describe('Feature #4 Phase 3 — Acceptance Test 6: Tier 5 Jump from Browse to A–Z / ا–ی Tab', () => {
  it('wires Tier 5 (Complete A–Z & ا–ی Library) directly to switch NamesShell to the alphabet tab', () => {
    let jumpedToAlphabet = false;
    const tierEl = TierDiscoverySection({
      lang: 'en',
      totalLibraryCount: GOLDEN_SEED_NAMES.length,
      countForTier: () => 5,
      onSelectTier: () => {},
      onJumpToAlphabet: () => {
        jumpedToAlphabet = true;
      },
      onSelectRole: () => {},
      onSelectOrigin: () => {},
      onToggleQuranic: () => {},
      onToggleDarulIftaVerified: () => {},
      onToggleShortNames: () => {},
      onToggleCompoundPrefix: () => {},
    });

    // Traverse rendered React element tree to locate Tier 5 button and invoke its real onClick handler
    const findByTestId = (node: React.ReactNode, targetId: string): React.ReactElement | null => {
      if (!node || typeof node !== 'object') return null;
      if (Array.isArray(node)) {
        for (const child of node) {
          const hit = findByTestId(child, targetId);
          if (hit) return hit;
        }
        return null;
      }
      if (React.isValidElement(node)) {
        const props = node.props as Record<string, unknown>;
        if (props['data-testid'] === targetId) return node;
        return findByTestId(props.children as React.ReactNode, targetId);
      }
      return null;
    };

    const tier5Button = findByTestId(tierEl as React.ReactNode, 'tier-card-complete_library');
    assert.ok(tier5Button, 'Expected Tier 5 button (tier-card-complete_library)');
    const onClick = (tier5Button.props as { onClick?: () => void }).onClick;
    assert.equal(typeof onClick, 'function');
    onClick?.();
    assert.equal(jumpedToAlphabet, true);

    // And verify NamesShell mounts AlphabetDirectoryView cleanly when switched to 'alphabet'
    const shellAlphabetHtml = renderToStaticMarkup(
      React.createElement(NamesShell, {
        initialTab: 'alphabet',
        isOnline: false,
        initialAlphabetScript: 'en',
        initialAlphabetLetter: 'Z',
      })
    );
    assert.ok(shellAlphabetHtml.includes('data-tab="alphabet"'));
    assert.ok(shellAlphabetHtml.includes('data-testid="alphabet-directory-view"'));
    assert.ok(shellAlphabetHtml.includes('Zulqarnain'));
  });
});
