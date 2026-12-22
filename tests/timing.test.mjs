/** A tick says done; the flow says when. The window is what learning reads. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { plannedStart, plannedEnd, durationFor, chipTimes } from '../web/js/core/timing.js';

const block = { id: 'study-1', kind: 'study', start: 8 * 60 + 30, end: 9 * 60 + 15, minutes: 45 };

test('timing: the planned window comes off the block itself', () => {
  assert.equal(plannedStart(block), 510);
  assert.equal(plannedEnd(block), 555);
  assert.equal(plannedEnd({ start: 600, minutes: 30 }), 630);
  assert.equal(plannedEnd({ minutes: 30 }), null);
  assert.equal(plannedStart({}), null);
});

test('timing: a real duration is never zero and never a whole day', () => {
  assert.equal(durationFor(510, 555), 45);
  assert.equal(durationFor(510, 600), 90);
  assert.equal(durationFor(510, 512), null);
  assert.equal(durationFor(510, 510 + 600), null);
  assert.equal(durationFor(null, 555), null);
});

test('timing: start chips sit either side of the planned start', () => {
  assert.deepEqual(chipTimes(510, 'start'), [480, 510, 540]);
});

test('timing: end chips run from the planned end forward', () => {
  assert.deepEqual(chipTimes(555, 'end'), [555, 570, 600]);
});

test('timing: a midnight-adjacent start wraps instead of going negative', () => {
  assert.deepEqual(chipTimes(10, 'start'), [1420, 10, 40]);
});

test('timing: a block with no planned time offers no chips', () => {
  assert.deepEqual(chipTimes(null, 'end'), []);
});
