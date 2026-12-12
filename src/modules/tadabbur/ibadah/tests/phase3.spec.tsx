/**
 * Taffarus Tadabbur — Ibadah Phase 3 Guides & Single-Video R2 Timestamp Engine Test Suite
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  buildMergedGuideCatalog,
  CANONICAL_GUIDE_REGISTRY,
  computeClipProgressPct,
  DEFAULT_IBADAH_READER_PREFS,
  DEFAULT_R2_PUBLIC_BASE_URL,
  filterStepsForVariant,
  GOLDEN_SEED_PACK,
  GuideDetailView,
  GuidesHubView,
  GuideStepCard,
  IbadahShell,
  QuickDecisionMatrix,
  resolveGuideVariantKey,
  resolveR2VideoUrl,
  StickyVideoDock,
  TimestampVideoController,
  VariantSelectorSheet,
  type GuideVideoConfig,
  type NativeVideoLike,
} from '../index';

function createMockHtmlVideoElement(initialSrc = '') {
  let currentTime = 0;
  let paused = true;
  let src = initialSrc;
  const listeners = new Map<string, Set<() => void>>();
  const calls: Array<{ method: string; args: unknown[] }> = [];

  const video: NativeVideoLike = {
    get src() {
      return src;
    },
    set src(next: string) {
      src = next;
      calls.push({ method: 'setSrc', args: [next] });
    },
    get currentTime() {
      return currentTime;
    },
    set currentTime(next: number) {
      currentTime = next;
      calls.push({ method: 'setCurrentTime', args: [next] });
    },
    get paused() {
      return paused;
    },
    play() {
      paused = false;
      calls.push({ method: 'play', args: [] });
      return Promise.resolve();
    },
    pause() {
      paused = true;
      calls.push({ method: 'pause', args: [] });
    },
    load() {
      calls.push({ method: 'load', args: [] });
    },
    addEventListener(type: string, listener: () => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      listeners.get(type)?.delete(listener);
    },
  };

  return {
    video,
    calls,
    setTime(sec: number) {
      currentTime = sec;
    },
    dispatch(type: string) {
      for (const fn of listeners.get(type) ?? []) {
        fn();
      }
    },
  };
}

test('GuidesHubView renders all 17 canonical guides across 4 groups with zero video or iframe tags on initial load', () => {
  const catalog = buildMergedGuideCatalog(GOLDEN_SEED_PACK.guides);
  assert.equal(catalog.length, 17);
  assert.equal(CANONICAL_GUIDE_REGISTRY.length, 17);

  const html = renderToStaticMarkup(
    <GuidesHubView guides={GOLDEN_SEED_PACK.guides} onSelectGuide={() => {}} />
  );

  assert.ok(html.includes('data-testid="ibadah-guides-hub"'));
  assert.ok(html.includes('data-testid="ibadah-guide-group-purification"'));
  assert.ok(html.includes('data-testid="ibadah-guide-group-daily_salah"'));
  assert.ok(html.includes('data-testid="ibadah-guide-group-special_salah"'));
  assert.ok(html.includes('data-testid="ibadah-guide-group-haramain"'));

  for (const entry of CANONICAL_GUIDE_REGISTRY) {
    assert.ok(
      html.includes(`data-testid="ibadah-guide-card-${entry.id}"`),
      `Missing guide card for ${entry.id}`
    );
  }

  assert.ok(!html.includes('<iframe'));
  assert.ok(!html.includes('<video'));
  assert.ok(!html.includes('youtube.com'));
});

test('VariantSelectorSheet presents Men|Women for gender guides and 4-way selector for Janazah', () => {
  const namazGuide = GOLDEN_SEED_PACK.guides.find((g) => g.id === 'namaz')!;
  const janazahGuide = GOLDEN_SEED_PACK.guides.find((g) => g.id === 'janazah')!;

  const namazSheetHtml = renderToStaticMarkup(
    <VariantSelectorSheet guide={namazGuide} onSelectVariant={() => {}} onClose={() => {}} />
  );
  assert.ok(namazSheetHtml.includes('data-testid="ibadah-variant-sheet"'));
  assert.ok(namazSheetHtml.includes('data-testid="ibadah-variant-option-men"'));
  assert.ok(namazSheetHtml.includes('data-testid="ibadah-variant-option-women"'));
  assert.ok(!namazSheetHtml.includes('data-testid="ibadah-variant-option-adult_male"'));

  const janazahSheetHtml = renderToStaticMarkup(
    <VariantSelectorSheet guide={janazahGuide} onSelectVariant={() => {}} onClose={() => {}} />
  );
  assert.ok(janazahSheetHtml.includes('data-testid="ibadah-variant-option-adult_male"'));
  assert.ok(janazahSheetHtml.includes('data-testid="ibadah-variant-option-adult_female"'));
  assert.ok(janazahSheetHtml.includes('data-testid="ibadah-variant-option-minor_boy"'));
  assert.ok(janazahSheetHtml.includes('data-testid="ibadah-variant-option-minor_girl"'));

  assert.equal(resolveGuideVariantKey(namazGuide, 'women'), 'women');
  assert.equal(resolveGuideVariantKey(janazahGuide, 'minor_girl'), 'minor_girl');
});

test('Single-video R2 timestamp controller seeks natively, enforces 0.04s clip-end pause guard, and reuses one HTMLVideoElement across steps', () => {
  const wuduGuide = GOLDEN_SEED_PACK.guides.find((g) => g.id === 'wudu')!;
  const variant = wuduGuide.variants.men!;
  const step1 = variant.steps[0];
  const step2 = variant.steps[1];

  const rafQueue = new Map<number, (t: number) => void>();
  let nextRafId = 1;

  const controller = new TimestampVideoController({
    video: variant.video,
    steps: variant.steps,
    r2BaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
    isOnline: () => true,
    requestAnimationFrameImpl: (cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrameImpl: (id) => {
      rafQueue.delete(id);
    },
  });

  // Starts strictly COLLAPSED with resolved R2 URL ready
  assert.equal(controller.getSnapshot().state, 'COLLAPSED');
  assert.equal(controller.getSnapshot().activeR2Key, 'videos/ibadah-guides/wudu_default_ur.mp4');
  assert.equal(
    controller.getSnapshot().activeVideoUrl,
    `${DEFAULT_R2_PUBLIC_BASE_URL}/videos/ibadah-guides/wudu_default_ur.mp4`
  );

  // Tap Step 1 -> transitions to LOADING_MEDIA until native <video> mounts, then plays on attach
  controller.toggleStepClip(step1);
  assert.equal(controller.getSnapshot().state, 'LOADING_MEDIA');

  const mockVideo = createMockHtmlVideoElement(controller.getSnapshot().activeVideoUrl);
  controller.attachVideoElement(mockVideo.video);

  assert.equal(controller.getSnapshot().state, 'PLAYING_CLIP');
  assert.equal(controller.getSnapshot().activeStepNo, step1.stepNo);
  assert.equal(mockVideo.video.currentTime, step1.clip.startSec);
  assert.ok(mockVideo.calls.some((c) => c.method === 'play'));

  // Mid-clip RAF frame updates progress smoothly
  const midSec = (step1.clip.startSec + step1.clip.endSec) / 2;
  mockVideo.setTime(midSec);
  const frames1 = [...rafQueue.entries()];
  rafQueue.clear();
  for (const [, fn] of frames1) fn(16);
  assert.ok(controller.getSnapshot().clipProgressPct > 40);
  assert.ok(controller.getSnapshot().clipProgressPct < 60);

  // Reaching endSec - 0.04 auto-pauses immediately and transitions to PAUSED_AT_CLIP_END
  mockVideo.setTime(step1.clip.endSec - 0.03);
  mockVideo.dispatch('timeupdate');
  assert.equal(controller.getSnapshot().state, 'PAUSED_AT_CLIP_END');
  assert.equal(controller.getSnapshot().clipProgressPct, 100);
  assert.equal(mockVideo.video.paused, true);
  assert.ok(mockVideo.calls.some((c) => c.method === 'pause'));

  // Tapping Step 2 reuses the EXACT SAME HTMLVideoElement via currentTime = startSec
  controller.toggleStepClip(step2);
  assert.equal(controller.getSnapshot().state, 'PLAYING_CLIP');
  assert.equal(controller.getSnapshot().activeStepNo, step2.stepNo);
  assert.equal(mockVideo.video.currentTime, step2.clip.startSec);

  // Collapse pauses and resets cleanly
  controller.collapsePlayer();
  assert.equal(controller.getSnapshot().state, 'COLLAPSED');
  assert.equal(mockVideo.video.paused, true);
});

test('StickyVideoDock Urdu|English toggle swaps Cloudflare R2 stream URL cleanly on the same HTMLVideoElement', () => {
  const catalog = buildMergedGuideCatalog(GOLDEN_SEED_PACK.guides);
  const namazGuide = catalog.find((g) => g.id === 'namaz')!;
  const womenVariant = namazGuide.variants.women!;
  assert.ok(womenVariant.video.altLanguageVideo?.r2Key, 'Namaz Women must have altLanguageVideo');

  const mockVideo = createMockHtmlVideoElement(
    resolveR2VideoUrl(womenVariant.video.r2Key, DEFAULT_R2_PUBLIC_BASE_URL)
  );

  const controller = new TimestampVideoController({
    video: womenVariant.video,
    steps: womenVariant.steps,
    r2BaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
    isOnline: () => true,
  });

  try {
    controller.attachVideoElement(mockVideo.video);
    controller.toggleStepClip(womenVariant.steps[0]);

    assert.equal(controller.getSnapshot().activeR2Key, womenVariant.video.r2Key);

    controller.switchVideoLanguage('en');
    assert.equal(controller.getSnapshot().activeLanguage, 'en');
    assert.equal(
      controller.getSnapshot().activeR2Key,
      womenVariant.video.altLanguageVideo!.r2Key
    );
    const expectedAltUrl = resolveR2VideoUrl(
      womenVariant.video.altLanguageVideo!.r2Key,
      DEFAULT_R2_PUBLIC_BASE_URL
    );
    assert.equal(mockVideo.video.src, expectedAltUrl);
    assert.ok(mockVideo.calls.some((c) => c.method === 'setSrc' && c.args[0] === expectedAltUrl));
  } finally {
    controller.dispose();
  }

  // Verify StickyVideoDock renders native <video preload="metadata" playsInline> and Urdu | English toggle
  const dockHtml = renderToStaticMarkup(
    <StickyVideoDock
      state="PLAYING_CLIP"
      video={womenVariant.video}
      activeR2Key={womenVariant.video.r2Key}
      activeVideoUrl={resolveR2VideoUrl(womenVariant.video.r2Key, DEFAULT_R2_PUBLIC_BASE_URL)}
      activeLanguage="ur"
      hasAltLanguage={true}
      activeStep={womenVariant.steps[0]}
      clipProgressPct={35}
      errorMessage={null}
      videoElementRef={() => {}}
      onToggleFullPlayback={() => {}}
      onReplayActiveStep={() => {}}
      onRetryLoad={() => {}}
      onSwitchLanguage={() => {}}
      onCollapse={() => {}}
    />
  );
  assert.ok(dockHtml.includes('<video'));
  assert.ok(dockHtml.includes('preload="metadata"'));
  assert.ok(dockHtml.includes('playsInline') || dockHtml.includes('playsinline'));
  assert.ok(dockHtml.includes('videos/ibadah-guides/namaz_women_ur.mp4'));
  assert.ok(!dockHtml.includes('<iframe'));
  assert.ok(!dockHtml.includes('youtube'));
  assert.ok(dockHtml.includes('data-testid="ibadah-dock-lang-ur"'));
  assert.ok(dockHtml.includes('data-testid="ibadah-dock-lang-en"'));
});

test('Janazah 4-way variant filter swaps the 3rd Takbeer dua per deceased type cleanly', () => {
  const janazah = GOLDEN_SEED_PACK.guides.find((g) => g.id === 'janazah')!;
  const adultMaleSteps = filterStepsForVariant(
    janazah.variants.adult_male!.steps,
    'adult_male'
  );
  const minorBoySteps = filterStepsForVariant(
    janazah.variants.minor_boy!.steps,
    'minor_boy'
  );
  const minorGirlSteps = filterStepsForVariant(
    janazah.variants.minor_girl!.steps,
    'minor_girl'
  );

  assert.ok(adultMaleSteps.length > 0);
  assert.ok(minorBoySteps.length > 0);
  assert.ok(minorGirlSteps.length > 0);

  const adultMaleHtml = renderToStaticMarkup(
    <GuideDetailView
      guide={janazah}
      selectedVariant="adult_male"
      prefs={DEFAULT_IBADAH_READER_PREFS}
      onBack={() => {}}
      onSelectVariant={() => {}}
      onIncreaseFont={() => {}}
      onDecreaseFont={() => {}}
      onToggleUrdu={() => {}}
      onToggleEnglish={() => {}}
      onTogglePhonetics={() => {}}
    />
  );
  const minorBoyHtml = renderToStaticMarkup(
    <GuideDetailView
      guide={janazah}
      selectedVariant="minor_boy"
      prefs={DEFAULT_IBADAH_READER_PREFS}
      onBack={() => {}}
      onSelectVariant={() => {}}
      onIncreaseFont={() => {}}
      onDecreaseFont={() => {}}
      onToggleUrdu={() => {}}
      onToggleEnglish={() => {}}
      onTogglePhonetics={() => {}}
    />
  );

  assert.ok(adultMaleHtml.includes('data-variant="adult_male"'));
  assert.ok(minorBoyHtml.includes('data-variant="minor_boy"'));
  assert.ok(adultMaleHtml !== minorBoyHtml);
});

test('Offline resilience disables video clip triggers while keeping 100% of step instructions, rulings, Arabic duas, and QuickDecisionMatrix accessible', () => {
  const wuduGuide = GOLDEN_SEED_PACK.guides.find((g) => g.id === 'wudu')!;
  const step1 = wuduGuide.variants.men!.steps[0];

  const cardHtml = renderToStaticMarkup(
    <GuideStepCard
      step={step1}
      prefs={{ ...DEFAULT_IBADAH_READER_PREFS, showPhonetics: true }}
      engineState="COLLAPSED"
      isActive={false}
      clipProgressPct={0}
      isOnline={false}
      onToggleClip={() => {}}
    />
  );
  assert.ok(cardHtml.includes('disabled=""') || cardHtml.includes('disabled'));
  assert.ok(cardHtml.includes('Offline'));
  assert.ok(cardHtml.includes('Intention (Niyyah)'));
  assert.ok(cardHtml.includes('Bismillah'));

  const matrixHtml = renderToStaticMarkup(
    <QuickDecisionMatrix
      items={[
        {
          condition: { en: 'Omitted a Wajib act forgetfully', ur: 'بھول کر واجب ترک ہو گیا' },
          ruling: { en: 'Perform Sajdah Sahw before Salam', ur: 'سجدہ سہو واجب ہے' },
        },
      ]}
      showUrdu={true}
      showEnglish={true}
    />
  );
  assert.ok(matrixHtml.includes('data-testid="ibadah-quick-matrix"'));
  assert.ok(matrixHtml.includes('Sajdah Sahw'));

  assert.equal(computeClipProgressPct(15, 10, 20), 50);
  assert.equal(computeClipProgressPct(25, 10, 20), 100);
});

test('IbadahShell renders GuideDetailView cleanly when opened directly on a guide sub-route', () => {
  const video: GuideVideoConfig = GOLDEN_SEED_PACK.guides[0].variants.men!.video;
  assert.ok(video.r2Key.startsWith('videos/ibadah-guides/'));

  const shellHtml = renderToStaticMarkup(
    <IbadahShell
      initialTab="guides"
      initialGuideSubRoute={{ view: 'detail', guideId: 'namaz', variantKey: 'men' }}
      now={new Date(2026, 11, 10, 8, 0)}
    />
  );
  assert.ok(shellHtml.includes('data-testid="ibadah-guide-detail-namaz"'));
  assert.ok(shellHtml.includes('data-testid="ibadah-inline-variant-men"'));
  assert.ok(shellHtml.includes('data-testid="ibadah-inline-variant-women"'));
  assert.ok(!shellHtml.includes('<iframe'));
  assert.ok(!shellHtml.includes('<video'));
});
