import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  sliceTrackIntoVirtualClips,
  enforceAntiClumpingWindow,
  paginateByRandomKey,
  filterWordsToClipWindow,
  resolveFullTrackCtaLabel,
  stripTimestampsFromTitle,
  normalizeContentType,
  assignMixedBackdrop,
  CANONICAL_CONTENT_TYPES,
  VirtualClipContentType,
} from '../../shared/virtualClipsEngine.js';

import {
  createSmartBufferController,
  resolveSmartBufferStage,
  SMART_BUFFER_DISMISS_FADE_MS,
  SMART_BUFFER_GRACE_MS,
  SMART_BUFFER_RECOVERY_MS,
  SMART_BUFFER_STAGES,
  SmartBufferSnapshot,
} from '../hooks/useSmartClipBuffering';

function createFakeTimers() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map<number, { at: number; fn: () => void }>();

  const fakeSetTimeout = ((fn: () => void, ms = 0) => {
    const id = nextId++;
    tasks.set(id, { at: now + Math.max(0, ms), fn });
    return id as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;

  const fakeClearTimeout = ((id: ReturnType<typeof setTimeout>) => {
    tasks.delete(id as unknown as number);
  }) as typeof clearTimeout;

  const advance = (ms: number) => {
    const target = now + ms;
    while (true) {
      let earliestId: number | null = null;
      let earliestAt = Infinity;
      for (const [id, task] of tasks.entries()) {
        if (task.at <= target && task.at < earliestAt) {
          earliestAt = task.at;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const task = tasks.get(earliestId)!;
      tasks.delete(earliestId);
      now = task.at;
      task.fn();
    }
    now = target;
  };

  return {
    timers: { setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout },
    advance,
    pendingCount: () => tasks.size,
  };
}

function stripJsComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

test('1. 3-minute track slices cleanly into four ~45s virtual parts', () => {
  const clips = sliceTrackIntoVirtualClips({
    id: 'track-180',
    title: 'Surah Ar-Rahman',
    audio_url: 'https://cdn.example.com/rahman.m4a',
    duration_sec: 180,
    category_slug: 'quran',
    media_mode: 'audio',
  });

  assert.equal(clips.length, 4);
  assert.deepEqual(
    clips.map((c) => [c.part_number, c.total_parts, c.start_sec, c.end_sec]),
    [
      [1, 4, 0, 45],
      [2, 4, 45, 90],
      [3, 4, 90, 135],
      [4, 4, 135, 180],
    ]
  );
  for (const c of clips) {
    assert.equal(c.source_id, 'track-180');
    assert.equal(c.source_url, 'https://cdn.example.com/rahman.m4a');
    assert.equal(c.content_type, 'quran');
    assert.equal(c.media_mode, 'audio');
    assert.ok(c.random_key >= 0 && c.random_key < 1);
  }
});

test('2. Natural pause snapping snaps end boundaries cleanly within [38s, 50s] without cutting mid-word', () => {
  // Continuous speech with natural pause gaps (>0.22s) only at 42.4->43.2 (0.8s) and 87.2->88.1 (0.9s)
  const words = [
    { word: 'Bismillah', start: 0.2, end: 2.0 },
    { word: 'phrase1-a', start: 38.0, end: 40.7 },
    { word: 'line1-end', start: 40.8, end: 42.4 },
    { word: 'line2-start', start: 43.2, end: 45.0 },
    { word: 'line2-cont1', start: 45.05, end: 47.4 },
    { word: 'line2-cont2', start: 47.45, end: 50.6 },
    { word: 'line2-pre', start: 82.0, end: 85.3 },
    { word: 'line2-end', start: 85.4, end: 87.2 },
    { word: 'line3-start', start: 88.1, end: 90.0 },
    { word: 'line3-cont1', start: 90.05, end: 93.0 },
    { word: 'line3-cont2', start: 93.05, end: 96.0 },
    { word: 'line3-end', start: 133.5, end: 135.8 },
  ];

  const clips = sliceTrackIntoVirtualClips(
    {
      id: 'track-pause',
      title: 'Bayan on Sabr',
      audio_url: 'https://cdn.example.com/bayan.m4a',
      duration_sec: 136,
      category_slug: 'bayan',
    },
    { words }
  );

  assert.equal(clips.length, 3);
  assert.equal(clips[0].start_sec, 0);
  assert.equal(clips[0].end_sec, 42.4);
  assert.equal(clips[1].start_sec, 43.2);
  assert.equal(clips[1].end_sec, 87.2);
  assert.equal(clips[2].start_sec, 88.1);
  assert.equal(clips[2].end_sec, 136);
});

test('3. Trailing remainder <12s is merged into previous part instead of creating a tiny clip', () => {
  const clips = sliceTrackIntoVirtualClips({
    id: 'track-98',
    title: 'Short Naat',
    audio_url: 'https://cdn.example.com/naat.m4a',
    duration_sec: 98,
    category_slug: 'naat',
  });

  assert.equal(clips.length, 2);
  assert.equal(clips[0].start_sec, 0);
  assert.equal(clips[0].end_sec, 45);
  assert.equal(clips[1].start_sec, 45);
  assert.equal(clips[1].end_sec, 98);
  assert.equal(clips[1].total_parts, 2);
});

test('4. Short track (<=50s) yields a single Part 1 virtual clip', () => {
  const clips = sliceTrackIntoVirtualClips({
    id: 'track-36',
    title: 'Quick Dua',
    audio_url: 'https://cdn.example.com/dua.m4a',
    duration_sec: 36,
    category_slug: 'audio',
  });

  assert.equal(clips.length, 1);
  assert.equal(clips[0].part_number, 1);
  assert.equal(clips[0].total_parts, 1);
  assert.equal(clips[0].start_sec, 0);
  assert.equal(clips[0].end_sec, 36);
});

test('5. Mixed backdrop pool distributes ~50% looping videos and ~50% static images', () => {
  let videoCount = 0;
  let imageCount = 0;
  const total = 200;

  for (let i = 0; i < total; i += 1) {
    const res = assignMixedBackdrop('bayan', `track-${i}`, (i % 5) + 1);
    if (res.backdrop_type === 'video') videoCount += 1;
    else if (res.backdrop_type === 'image') imageCount += 1;
    assert.ok(res.backdrop_id.length > 0);
  }

  assert.equal(videoCount + imageCount, total);
  assert.ok(videoCount >= 70 && videoCount <= 130, `videoCount=${videoCount}`);
  assert.ok(imageCount >= 70 && imageCount <= 130, `imageCount=${imageCount}`);
});

test('6. paginateByRandomKey traverses full [0, 1) ring with wrap-around and zero duplicates', () => {
  const pool = Array.from({ length: 30 }, (_, i) => ({
    id: `clip-${i}`,
    random_key: Number(((i + 0.5) / 30).toFixed(6)),
  }));

  const seed = 0.72;
  const visited: string[] = [];
  let cursor: number | null = null;
  let sawWrap = false;

  for (let page = 0; page < 4; page += 1) {
    const res = paginateByRandomKey(pool, seed, cursor, 10);
    if (res.wrapped) sawWrap = true;
    for (const item of res.items) {
      if (!visited.includes(item.id)) visited.push(item.id);
    }
    cursor = res.nextCursorFloat;
  }

  assert.equal(visited.length, 30);
  assert.equal(sawWrap, true);
});

test('7. enforceAntiClumpingWindow enforces 5-swipe gap across full sequence and page boundaries', () => {
  const grouped: Array<{ id: string; source_id: string }> = [];
  for (let s = 1; s <= 8; s += 1) {
    for (let p = 1; p <= 3; p += 1) {
      grouped.push({ id: `s${s}_p${p}`, source_id: `src-${s}` });
    }
  }

  const recentBoundary = ['src-1', 'src-2', 'src-3'];
  const ordered = enforceAntiClumpingWindow(grouped, 5, recentBoundary);
  assert.equal(ordered.length, grouped.length);

  const combined = [
    ...recentBoundary.map((s) => ({ id: `prev-${s}`, source_id: s })),
    ...ordered,
  ];
  for (let i = 0; i < combined.length; i += 1) {
    for (let j = i + 1; j < Math.min(combined.length, i + 5); j += 1) {
      assert.notEqual(
        combined[i].source_id,
        combined[j].source_id,
        `Clump violation at positions ${i} and ${j}: ${combined[i].source_id}`
      );
    }
  }
});

test('8. filterWordsToClipWindow strictly filters lyrics/words to [start_sec, end_sec]', () => {
  const lines = [
    {
      start_sec: 10,
      end_sec: 20,
      text: 'Before window',
      words: [
        { word: 'Before', start: 10, end: 14 },
        { word: 'window', start: 15, end: 20 },
      ],
    },
    {
      start_sec: 44,
      end_sec: 52,
      text: 'Boundary crossing line',
      words: [
        { word: 'Early', start: 44.0, end: 44.7 },
        { word: 'Inside1', start: 45.2, end: 48.0 },
        { word: 'Inside2', start: 48.5, end: 52.0 },
      ],
    },
    {
      start_sec: 88,
      end_sec: 93,
      text: 'End boundary line',
      words: [
        { word: 'KeepMe', start: 88.0, end: 89.6 },
        { word: 'TooLate', start: 91.0, end: 93.0 },
      ],
    },
    {
      start_sec: 110,
      end_sec: 120,
      text: 'After window',
      words: [{ word: 'After', start: 110, end: 120 }],
    },
  ];

  const sliced = filterWordsToClipWindow(lines, 45, 90);
  assert.equal(sliced.length, 2);
  assert.deepEqual(
    sliced[0].words?.map((w) => w.word),
    ['Inside1', 'Inside2']
  );
  assert.deepEqual(
    sliced[1].words?.map((w) => w.word),
    ['KeepMe']
  );
});

test('9. resolveFullTrackCtaLabel maps every canonical content_type × media_mode accurately', () => {
  assert.equal(CANONICAL_CONTENT_TYPES.length, 8);

  const expectedAudio: Record<VirtualClipContentType, string> = {
    quran: 'Listen Full Quran',
    bayan: 'Listen Full Bayan',
    naat: 'Listen Full Naat',
    nasheed: 'Listen Full Nasheed',
    podcast: 'Listen Full Podcast',
    lecture: 'Listen Full Lecture',
    video: 'Watch Full Video',
    audio: 'Listen Full Audio',
  };

  const expectedVideo: Record<VirtualClipContentType, string> = {
    quran: 'Watch Full Quran',
    bayan: 'Watch Full Bayan',
    naat: 'Watch Full Naat',
    nasheed: 'Watch Full Nasheed',
    podcast: 'Watch Full Podcast',
    lecture: 'Watch Full Lecture',
    video: 'Watch Full Video',
    audio: 'Watch Full Video',
  };

  for (const type of CANONICAL_CONTENT_TYPES) {
    assert.equal(resolveFullTrackCtaLabel(type, 'audio'), expectedAudio[type]);
    assert.equal(resolveFullTrackCtaLabel(type, 'video'), expectedVideo[type]);
  }
  assert.equal(resolveFullTrackCtaLabel('quran', 'audio', { surahNumber: 55 }), 'Listen Full Surah');
});

test('10. stripTimestampsFromTitle removes range annotations and clip timestamps', () => {
  assert.equal(stripTimestampsFromTitle('Surah Yaseen (0:45 - 1:30)'), 'Surah Yaseen');
  assert.equal(stripTimestampsFromTitle('Bayan on Taqwa [01:20–02:05]'), 'Bayan on Taqwa');
  assert.equal(stripTimestampsFromTitle('Naat Sharif • 0:00 - 0:45'), 'Naat Sharif');
  assert.equal(stripTimestampsFromTitle('Clean Title'), 'Clean Title');
  assert.equal(normalizeContentType('Bayans', 'audio', 'Friday Bayan'), 'bayan');
});

test('11. Smart progressive buffering: 0-1s silent grace window (zero flash on 400ms fast load)', () => {
  const { timers, advance } = createFakeTimers();
  const snapshots: SmartBufferSnapshot[] = [];
  const ctrl = createSmartBufferController((s) => snapshots.push(s), timers);

  ctrl.startBuffering();
  advance(400);
  assert.equal(ctrl.getSnapshot().visible, false);
  assert.equal(ctrl.getSnapshot().message, null);

  ctrl.markReady();
  advance(2000);
  assert.equal(
    snapshots.every((s) => !s.visible),
    true,
    'Overlay must never become visible for fast (<1s) loads'
  );
});

test('12. Smart progressive buffering: exact staged messages at 1s, 3.5s, 6.5s, 10s and recovery at 14s', () => {
  const { timers, advance } = createFakeTimers();
  const ctrl = createSmartBufferController(() => {}, timers);

  assert.equal(SMART_BUFFER_GRACE_MS, 1000);
  assert.equal(SMART_BUFFER_RECOVERY_MS, 14000);
  assert.equal(SMART_BUFFER_STAGES.length, 4);

  ctrl.startBuffering();
  advance(999);
  assert.equal(ctrl.getSnapshot().visible, false);

  advance(1);
  assert.equal(ctrl.getSnapshot().visible, true);
  assert.equal(ctrl.getSnapshot().message, 'Finding the full clip for you...');
  assert.equal(ctrl.getSnapshot().showRecoveryActions, false);

  advance(2500);
  assert.equal(ctrl.getSnapshot().message, 'Bringing it into the Tafarrus ecosystem...');

  advance(3000);
  assert.equal(ctrl.getSnapshot().message, 'Syncing audio, lyrics, and visuals...');

  advance(3500);
  assert.equal(ctrl.getSnapshot().message, 'Optimizing playback for your connection...');
  assert.equal(ctrl.getSnapshot().showRecoveryActions, false);

  advance(4000);
  assert.equal(ctrl.getSnapshot().showRecoveryActions, true);

  ctrl.markReady();
  assert.equal(ctrl.getSnapshot().fadingOut, true);
  advance(SMART_BUFFER_DISMISS_FADE_MS);
  assert.equal(ctrl.getSnapshot().visible, false);
  assert.equal(ctrl.getSnapshot().fadingOut, false);
});

test('13. Smart progressive buffering: swipe reset immediately cancels all pending timers', () => {
  const { timers, advance, pendingCount } = createFakeTimers();
  const ctrl = createSmartBufferController(() => {}, timers);

  ctrl.startBuffering();
  assert.ok(pendingCount() >= 4);
  advance(1200);
  assert.equal(ctrl.getSnapshot().visible, true);

  ctrl.reset();
  assert.equal(pendingCount(), 0);
  assert.equal(ctrl.getSnapshot().visible, false);

  advance(20000);
  assert.equal(ctrl.getSnapshot().visible, false);
  assert.equal(resolveSmartBufferStage(500).visible, false);
});

test('14. SQL migration defines lightweight public.clips table with random_key index & unique part constraint', () => {
  const sql = fs.readFileSync(
    path.resolve(process.cwd(), 'migrations/0003_virtual_clips_engine.sql'),
    'utf8'
  );
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.clips/i);
  assert.match(sql, /random_key\s+DOUBLE PRECISION/i);
  assert.match(sql, /UNIQUE\s*\(\s*source_id\s*,\s*part_number\s*\)/i);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS\s+idx_clips_random_key/i);
});

test('15. Upload commit hook triggers non-blocking virtual auto-clipping via ctx.waitUntil without FFmpeg', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'worker/routes/studioUploads.js'),
    'utf8'
  );
  assert.match(src, /ctx\.waitUntil\s*\(/);
  assert.match(src, /generateAndUpsertVirtualClipsForTrack/);
  assert.doesNotMatch(src, /ffmpeg/i);
});

test('16. Worker clips feed uses indexed random_key pagination with zero ORDER BY RANDOM()', () => {
  const raw = fs.readFileSync(
    path.resolve(process.cwd(), 'worker/lamhatAndImport.js'),
    'utf8'
  );
  const code = stripJsComments(raw);
  assert.doesNotMatch(code, /ORDER\s+BY\s+RANDOM\s*\(/i);
  assert.match(code, /random_key/);
  assert.match(code, /enforceAntiClumpingWindow/);
});

test('17. Minimalist Clips UI enforces zero clipped timestamp displays and zero Auto-Scroll / Most Replayed clutter', () => {
  const playerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/LamhatPlayer.tsx'),
    'utf8'
  );
  const screenSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/screens/LamhatScreen.tsx'),
    'utf8'
  );

  assert.doesNotMatch(playerSrc, /scrubbingLabel|formatScrubTime/);
  assert.match(playerSrc, /useSmartClipBuffering/);
  assert.match(playerSrc, /resolveFullTrackCtaLabel/);

  assert.doesNotMatch(screenSrc, /Auto-Scroll:|Most Replayed Moment/);
  assert.match(screenSrc, /useSmartClipBuffering/);
  assert.match(screenSrc, /resolveFullTrackCtaLabel/);
});
