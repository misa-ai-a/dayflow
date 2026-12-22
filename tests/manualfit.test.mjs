import test from 'node:test';
import assert from 'node:assert/strict';
import { fitManual, planDay, MIN_BLOCK, MAX_BLOCK } from '../web/js/core/rules.js';

const b = (start, end) => ({ start, end });

test('a task keeps the length asked for when the window holds it', () => {
  const fit = fitManual({ busy: [b(600, 660)], minutes: 30, from: 480, until: 1320 });
  assert.equal(fit.start, 480);
  assert.equal(fit.minutes, 30);
  assert.equal(fit.changed, null);
});

test('a task shrinks to the window instead of landing past bedtime', () => {
  // 21:00 -> 22:00 is the only free hour left and the ask is 90 minutes.
  const fit = fitManual({ busy: [], minutes: 90, from: 1260, until: 1320 });
  assert.equal(fit.start, 1260);
  assert.equal(fit.minutes, 60);
  assert.equal(fit.changed, 'shrunk');
});

test('a task grows into a window that would leave a sliver behind', () => {
  // 50 free minutes, ask 45: the leftover five minutes are nobody's plan.
  const fit = fitManual({ busy: [b(530, 1320)], minutes: 45, from: 480, until: 1320 });
  assert.equal(fit.minutes, 50);
  assert.equal(fit.changed, 'grown');
});

test('nothing is placed when the day has no room for a real block', () => {
  const fit = fitManual({ busy: [b(480, 1320)], minutes: 30, from: 480, until: 1320 });
  assert.equal(fit, null);
});

test('the first window that fits wins, not the biggest', () => {
  const fit = fitManual({ busy: [b(540, 1320)], minutes: 30, from: 480, until: 1320 });
  assert.equal(fit.start, 480);
  assert.equal(fit.minutes, 30);
});

test('a short block never grows past the hour a sitting gets', () => {
  const fit = fitManual({ busy: [b(500, 1320)], minutes: 15, from: 480, until: 1320 });
  assert.ok(fit.minutes <= MAX_BLOCK);
  assert.ok(fit.minutes >= MIN_BLOCK);
});

test('a paused day says how many minutes are waiting', () => {
  const result = planDay({
    now: 480, wake: '07:00', bed: '22:00', date: '2026-12-22', mode: 'off',
    tasks: [
      { id: 'study', label: 'Study', kind: 'study', minutes: 45 },
      { id: 'walk', label: 'Walk', kind: 'movement', minutes: 30 },
      { id: 'breakfast', label: 'Breakfast', kind: 'meal', minutes: 20, notBefore: 480 },
    ],
    fillers: [],
  });
  const paused = result.unplaced.filter((u) => u.reason === 'RECOVERY');
  assert.equal(paused.length, 2);
  assert.equal(paused.reduce((sum, u) => sum + u.needsMinutes, 0), 75);
});

test('a travel day says how much work waits at home', () => {
  const result = planDay({
    now: 480, wake: '07:00', bed: '22:00', date: '2026-12-22', mode: 'travel',
    tasks: [
      { id: 'study', label: 'Study', kind: 'study', minutes: 45 },
      { id: 'recall', label: 'Recall', kind: 'recall', minutes: 20, portable: true },
    ],
    fillers: [],
  });
  const left = result.unplaced.filter((u) => u.reason === 'PORTABLE_ONLY');
  assert.equal(left.length, 1);
  assert.equal(left[0].needsMinutes, 45);
});
