/** One word five times down the screen reads as one long chore. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { varyLabels, LABEL_POOLS } from '../web/js/core/labels.js';

const block = (kind, label, start) => ({ id: kind + start, kind, label, start, end: start + 40, minutes: 40 });

test('labels: a run of the same kind never repeats a word', () => {
  const out = varyLabels([block('study', 'Study', 600), block('study', 'Study', 660), block('study', 'Study', 720)]);
  const labels = out.map((b) => b.label);
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(labels[0], 'Study', 'the first keeps the name the engine gave it');
});

test('labels: the kind and the times are never touched', () => {
  const input = [block('study', 'Study', 600), block('study', 'Study', 660)];
  const out = varyLabels(input);
  assert.deepEqual(out.map((b) => b.kind), ['study', 'study']);
  assert.deepEqual(out.map((b) => b.start), [600, 660]);
});

test('labels: movement gets its own words, not the study ones', () => {
  const out = varyLabels([block('movement', 'Walk', 600), block('movement', 'Walk', 660)]);
  assert.deepEqual(out.map((b) => b.label), ['Walk', 'Stretch']);
  for (const b of out) assert.ok(LABEL_POOLS.movement.includes(b.label));
});

test('labels: a different kind in between resets the run', () => {
  const out = varyLabels([
    block('study', 'Study', 600),
    block('meal', 'Lunch', 660),
    block('study', 'Study', 720),
  ]);
  assert.equal(out[0].label, 'Study');
  assert.equal(out[2].label, 'Study', 'the meal broke the run');
  assert.equal(out[1].label, 'Lunch', 'a meal keeps its own name');
});

test('labels: locked blocks are left alone', () => {
  const out = varyLabels([{ ...block('study', 'Study', 600), locked: true }, block('study', 'Study', 660)]);
  assert.equal(out[0].label, 'Study');
});
