import test from 'node:test';
import assert from 'node:assert/strict';
import { changeWords } from '../web/js/core/changes.js';

test('a dropped task says what happened, why, and the minutes', () => {
  const line = changeWords({ type: 'dropped', reason: 'HEAVY_DAY', before: 60, after: 0 }, 'hi-Latn');
  assert.match(line, /^Hata diya/);
  assert.match(line, /60 → 0 min/);
  assert.doesNotMatch(line, /HEAVY_DAY/);
  const english = changeWords({ type: 'dropped', reason: 'HEAVY_DAY', before: 60, after: 0 }, 'en');
  assert.match(english, /^Dropped/);
  assert.doesNotMatch(english, /Hata diya|HEAVY_DAY/);
});

test('a shrunk task names the reason in words', () => {
  const line = changeWords({ type: 'shrunk', reason: 'MICRO_FIT', before: 45, after: 15 }, 'hi-Latn');
  assert.match(line, /^Chhota kiya/);
  assert.match(line, /45 → 15 min/);
  assert.doesNotMatch(line, /MICRO_FIT/);
});

test('the line opens like a sentence, with a capital', () => {
  const line = changeWords({ type: 'moved', reason: 'MICRO_FIT', before: 30, after: 45 });
  assert.equal(line[0], line[0].toUpperCase());
});

test('an unknown code still reads as a sentence, not a code', () => {
  const line = changeWords({ type: 'split', reason: 'WEIRD_CODE', before: 30, after: 30 }, 'hi-Latn');
  assert.match(line, /^Do hisson me baanta/);
  assert.doesNotMatch(line, /WEIRD_CODE/);
  const english = changeWords({ type: 'split', reason: 'WEIRD_CODE', before: 30, after: 30 }, 'en');
  assert.match(english, /^Split in two/);
  assert.doesNotMatch(english, /WEIRD_CODE/);
});
