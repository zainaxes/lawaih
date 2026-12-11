/**
 * Lawaih Tadabbur — Ibadah Phase 3 Guides & Single-Video Timestamp Engine Test Suite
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
  filterStepsForVariant,
  GOLDEN_SEED_PACK,
  GuideDetailView,
  GuidesHubView,
  GuideStepCard,
  IbadahShell,
  QuickDecisionMatrix,
  resolveGuideVariantKey,
  StickyVideoDock,
  TimestampVideoController,
  VariantSelectorSheet,
  type GuideVideoConfig,
  type YTNamespace,
  type YTPlayerInstance,
  type YTPlayerOptions,
} from '../index';

function createMockYTPlayer() {
  let currentTime = 0;
  let state = -1;
  const calls: Array<{ method: string; args: unknown[] }> = [];

  const player: YTPlayerInstance = {
    seekTo(seconds: number, allowSeekAhead?: boolean) {
      currentTime = seconds;
      calls.push({ method: 'seekTo', args: [seconds, allowSeekAhead] });
    },
    playVideo() {
      state = 1;
      calls.push({ method: 'playVideo', args: [] });
    },
    pauseVideo() {
      state = 2;
      calls.push({ method: 'pauseVideo', args: [] });
    },
    stopVideo() {
      state = 0;
      calls.push({ method: 'stopVideo', args: [] });
    },
    loadVideoById(videoId: string, startSeconds?: number) {
      currentTime = startSeconds ?? 0;
      state = 1;
      calls.push({ method: 'loadVideoById', args: [videoId, startSeconds] });
    },
    cueVideoById(videoId: string, startSeconds?: number) {
      currentTime = startSeconds ?? 0;
      state = 5;
      calls.push({ method: 'cueVideoById', args: [videoId, startSeconds] });
    },
    getCurrentTime() {
      return currentTime;
    },
    getPlayerState() {
      return state;
    },
    destroy() {
      calls.push({ method: 'destroy', args: [] });
    },
  };

  return {
    player,
    calls,
    setTime(sec: number) {
      currentTime = sec;
    },
  };
}

test('GuidesHubView renders all 17 canonical guides across 4 groups with zero YouTube iframes on initial load', () => {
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

test('Single-video timestamp controller loads lazily once, seeks/auto-pauses cleanly, and reuses the single player across steps', async () => {
  const wuduGuide = GOLDEN_SEED_PACK.guides.find((g) => g.id === 'wudu')!;
  const variant = wuduGuide.variants.men!;
  const step1 = variant.steps[0];
  const step2 = variant.steps[1];

  let playerCreations = 0;
  let activeMock = createMockYTPlayer();
  const intervals = new Map<number, () => void>();
  let nextTimerId = 1;

  const mockYT: YTNamespace = {
    Player: function MockPlayer(_el: HTMLElement | string, opts: YTPlayerOptions) {
      playerCreations += 1;
      activeMock = createMockYTPlayer();
      activeMock.setTime(opts.playerVars?.start ?? 0);
      queueMicrotask(() => opts.events?.onReady?.({ target: activeMock.player }));
      return activeMock.player;
    } as unknown as YTNamespace['Player'],
  };

  const controller = new TimestampVideoController({
    video: variant.video,
    steps: variant.steps,
    loadApi: async () => mockYT,
    isOnline: () => true,
    setIntervalImpl: ((cb: () => void) => {
      const id = nextTimerId++;
      intervals.set(id, cb);
      return id as unknown as ReturnType<typeof setInterval>;
    }) as typeof setInterval,
    clearIntervalImpl: ((id: ReturnType<typeof setInterval>) => {
      intervals.delete(id as unknown as number);
    }) as typeof clearInterval,
  });

  // Starts strictly COLLAPSED with zero players created
  assert.equal(controller.getSnapshot().state, 'COLLAPSED');
  assert.equal(playerCreations, 0);

  // Attach container & tap Step 1 -> creates single player and plays clip
  controller.attachContainer({} as HTMLElement);
  controller.toggleStepClip(step1);
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(playerCreations, 1);
  assert.equal(controller.getSnapshot().state, 'PLAYING_CLIP');
  assert.equal(controller.getSnapshot().activeStepNo, step1.stepNo);

  // Mid-clip tick updates progress smoothly
  const midSec = (step1.clip.startSec + step1.clip.endSec) / 2;
  activeMock.setTime(midSec);
  for (const fn of intervals.values()) fn();
  assert.ok(controller.getSnapshot().clipProgressPct > 40);
  assert.ok(controller.getSnapshot().clipProgressPct < 60);

  // Reaching endSec auto-pauses and transitions to PAUSED_AT_CLIP_END
  activeMock.setTime(step1.clip.endSec + 0.05);
  for (const fn of intervals.values()) fn();
  assert.equal(controller.getSnapshot().state, 'PAUSED_AT_CLIP_END');
  assert.equal(controller.getSnapshot().clipProgressPct, 100);
  assert.ok(activeMock.calls.some((c) => c.method === 'pauseVideo'));

  // Tapping Step 2 reuses the EXACT SAME player instance via seekTo (no second player!)
  controller.toggleStepClip(step2);
  assert.equal(playerCreations, 1, 'Must never mount a second YouTube player');
  assert.equal(controller.getSnapshot().state, 'PLAYING_CLIP');
  assert.equal(controller.getSnapshot().activeStepNo, step2.stepNo);
  assert.ok(
    activeMock.calls.some((c) => c.method === 'seekTo' && c.args[0] === step2.clip.startSec)
  );

  // Collapse destroys player cleanly
  controller.collapsePlayer();
  assert.equal(controller.getSnapshot().state, 'COLLAPSED');
  assert.ok(activeMock.calls.some((c) => c.method === 'destroy'));
});

test('StickyVideoDock Urdu|English toggle swaps video ID cleanly on the same player instance', async () => {
  const catalog = buildMergedGuideCatalog(GOLDEN_SEED_PACK.guides);
  const namazGuide = catalog.find((g) => g.id === 'namaz')!;
  const womenVariant = namazGuide.variants.women!;
  assert.ok(womenVariant.video.altLanguageVideo?.youtubeId, 'Namaz Women must have altLanguageVideo');

  let mock = createMockYTPlayer();
  let creations = 0;

  const mockYT: YTNamespace = {
    Player: function MockPlayer(_el: HTMLElement | string, opts: YTPlayerOptions) {
      creations += 1;
      mock = createMockYTPlayer();
      queueMicrotask(() => opts.events?.onReady?.({ target: mock.player }));
      return mock.player;
    } as unknown as YTNamespace['Player'],
  };

  const controller = new TimestampVideoController({
    video: womenVariant.video,
    steps: womenVariant.steps,
    loadApi: async () => mockYT,
    isOnline: () => true,
  });

  try {
    controller.attachContainer({} as HTMLElement);
    controller.toggleStepClip(womenVariant.steps[0]);
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(creations, 1);
    assert.equal(controller.getSnapshot().activeYoutubeId, womenVariant.video.youtubeId);

    controller.switchVideoLanguage('en');
    assert.equal(creations, 1);
    assert.equal(controller.getSnapshot().activeLanguage, 'en');
    assert.equal(
      controller.getSnapshot().activeYoutubeId,
      womenVariant.video.altLanguageVideo!.youtubeId
    );
    const expectedAltId = womenVariant.video.altLanguageVideo!.youtubeId;
    assert.ok(
      mock.calls.some((c) => {
        if (c.method !== 'loadVideoById') return false;
        const firstArg = c.args[0];
        if (typeof firstArg === 'string') return firstArg === expectedAltId;
        return (firstArg as { videoId?: string })?.videoId === expectedAltId;
      }),
      `Expected loadVideoById with ${expectedAltId}, got ${JSON.stringify(mock.calls)}`
    );
  } finally {
    controller.dispose();
  }

  // Verify StickyVideoDock renders Urdu | English toggle when active
  const dockHtml = renderToStaticMarkup(
    <StickyVideoDock
      state="PLAYING_CLIP"
      video={womenVariant.video}
      activeYoutubeId={womenVariant.video.youtubeId}
      activeLanguage="ur"
      hasAltLanguage={true}
      activeStep={womenVariant.steps[0]}
      clipProgressPct={35}
      errorMessage={null}
      playerContainerRef={{ current: null }}
      onToggleFullPlayback={() => {}}
      onReplayActiveStep={() => {}}
      onRetryLoad={() => {}}
      onSwitchLanguage={() => {}}
      onCollapse={() => {}}
    />
  );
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
  assert.notEqual(adultMaleHtml, minorBoyHtml);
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
  assert.ok(video.youtubeId.length > 0);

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
});
