import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeIslamicText,
  expandIslamicQueryVariants,
  scoreIslamicMatch,
  levenshteinDistance,
  trigramSimilarity,
} from '../src/utils/islamicTextNormalize';
import {
  isEditableTarget,
  resolvePlaybackShortcut,
} from '../src/utils/keyboardShortcuts';

test('Arabic/Urdu normalization aligns فاتحہ with الْفَاتِحَة', () => {
  const urdu = normalizeIslamicText('فاتحہ');
  const arabic = normalizeIslamicText('الْفَاتِحَة');
  assert.equal(urdu, 'فاتحه');
  assert.equal(arabic, 'فاتحه');
  assert.equal(urdu, arabic);

  const score = scoreIslamicMatch('Surah Al-Fatihah (الْفَاتِحَة)', 'فاتحہ');
  assert.ok(score >= 70, `Expected high score for فاتحہ vs Surah Al-Fatihah, got ${score}`);

  const variants = expandIslamicQueryVariants('فاتحہ');
  assert.ok(variants.includes('fatiha'), 'Expected fatiha in expanded variants for فاتحہ');
  assert.ok(variants.includes('الفاتحة'), 'Expected الفاتحة in expanded variants for فاتحہ');
});

test('Latin typo normalization & fuzzy matching maps Quraan to Quran catalog', () => {
  assert.equal(normalizeIslamicText('Quraan'), 'quran');
  assert.equal(normalizeIslamicText('Mishaary'), 'mishary');

  const variants = expandIslamicQueryVariants('Quraan');
  assert.ok(variants.includes('quran'), 'Expected quran in expanded variants for Quraan');
  assert.ok(variants.includes('tilawat'), 'Expected tilawat in expanded variants for Quraan');

  const trackScore = scoreIslamicMatch('Surah Al-Baqarah - Quran Tilawat', 'Quraan');
  assert.ok(trackScore >= 70, `Expected strong match for Quraan, got ${trackScore}`);

  const typoScore = scoreIslamicMatch('Sahih Bukhari Jild 1', 'Bukharri');
  assert.ok(typoScore > 0, `Expected 1-edit fuzzy match for Bukharri, got ${typoScore}`);
  assert.equal(levenshteinDistance('bukhari', 'bukharri'), 1);
  assert.ok(trigramSimilarity('bukhari', 'bukharri') > 0.5);
});

test('Nonexistent garbage query scores 0 and never false-matches', () => {
  assert.equal(scoreIslamicMatch('Surah Al-Fatihah (الْفَاتِحَة)', 'zzzznonexistent'), 0);
  assert.equal(scoreIslamicMatch('Sheikh Mishary Rashid Alafasy', 'zzzznonexistent'), 0);
  assert.equal(scoreIslamicMatch('Fatawa Razawiyya Jild 1', 'zzzznonexistent'), 0);
});

test('Keyboard shortcuts ignore INPUT, TEXTAREA, SELECT, and contentEditable', () => {
  const ctx = { hasCurrentTrack: true, isLiveStream: false, isBookRoute: false };

  assert.equal(isEditableTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEditableTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableTarget({ tagName: 'SELECT' }), true);
  assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableTarget({ tagName: 'BODY', isContentEditable: false }), false);

  assert.equal(resolvePlaybackShortcut({ key: ' ', code: 'Space' }, { tagName: 'INPUT' }, ctx), null);
  assert.equal(resolvePlaybackShortcut({ key: 'm' }, { tagName: 'TEXTAREA' }, ctx), null);
  assert.equal(resolvePlaybackShortcut({ key: '/' }, { tagName: 'DIV', isContentEditable: true }, ctx), null);
  assert.deepEqual(resolvePlaybackShortcut({ key: 'Escape' }, { tagName: 'INPUT' }, ctx), { type: 'escape' });
});

test('Global playback shortcuts map Space, Arrows, Shift+Arrows, M, L, /, and Esc', () => {
  const ctx = { hasCurrentTrack: true, isLiveStream: false, isBookRoute: false };
  const body = { tagName: 'BODY', isContentEditable: false };

  assert.deepEqual(resolvePlaybackShortcut({ key: ' ', code: 'Space' }, body, ctx), { type: 'toggle_play_pause' });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'ArrowRight' }, body, ctx), { type: 'seek_relative', deltaMillis: 10000 });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'ArrowLeft' }, body, ctx), { type: 'seek_relative', deltaMillis: -10000 });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'ArrowRight', shiftKey: true }, body, ctx), { type: 'play_next' });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'ArrowLeft', shiftKey: true }, body, ctx), { type: 'play_previous' });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'ArrowUp' }, body, ctx), { type: 'volume_relative', deltaVolume: 0.05 });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'ArrowDown' }, body, ctx), { type: 'volume_relative', deltaVolume: -0.05 });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'm' }, body, ctx), { type: 'toggle_mute' });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'L' }, body, ctx), { type: 'toggle_like' });
  assert.deepEqual(resolvePlaybackShortcut({ key: '/' }, body, ctx), { type: 'focus_search' });
  assert.deepEqual(resolvePlaybackShortcut({ key: 'Escape' }, body, ctx), { type: 'escape' });

  assert.equal(
    resolvePlaybackShortcut({ key: 'ArrowRight' }, body, { hasCurrentTrack: true, isLiveStream: true, isBookRoute: false }),
    null
  );
  assert.equal(
    resolvePlaybackShortcut({ key: 'ArrowRight' }, body, { hasCurrentTrack: true, isLiveStream: false, isBookRoute: true }),
    null
  );
  assert.equal(resolvePlaybackShortcut({ key: 'l', ctrlKey: true }, body, ctx), null);
  assert.equal(resolvePlaybackShortcut({ key: 'm', metaKey: true }, body, ctx), null);
});
