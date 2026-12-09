import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePilotPassage } from '../../src/tadabbur/reader.mjs';

test('guest deep link preserves the anchor when no pack is active', () => {
  assert.deepEqual(resolvePilotPassage('/tadabbur/1/5'), {status:'unavailable', anchor:'1:5'});
});

test('exact lookup sees removal without serving cached content', () => {
  const pack = new Map([['1:5', 'Synthetic sample E']]);
  assert.equal(resolvePilotPassage('/tadabbur/1/5/', pack).passage, 'Synthetic sample E');
  assert.equal(resolvePilotPassage('/tadabbur/1/4', pack).status, 'unavailable');
  pack.clear();
  assert.equal(resolvePilotPassage('/tadabbur/1/5', pack).status, 'unavailable');
});

test('invalid routes cannot select a pilot passage', () => {
  for (const path of ['/tadabbur/1/0', '/tadabbur/1/8', '/tadabbur/2/1', '/tadabbur/1/5/extra']) {
    assert.equal(resolvePilotPassage(path).status, 'unknown-route');
  }
});
