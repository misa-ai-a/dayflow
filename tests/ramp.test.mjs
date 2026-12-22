/** Study capacity ramp: grows only after a week that actually happened. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rampState, nextStep, rampQuestion, studyPlanFor, normalizeCapacity, rampCeiling,
  DEFAULT_CAPACITY, SITTING_CAP, STEP_MINUTES, MAX_DAILY_MINUTES,
} from '../web/js/core/ramp.js';

const base = (over = {}) => rampState({ capacity: 30, sittings: 2, completion: 0.8, misses: 0, examDaysLeft: 120, ...over });

test('ramp: a fresh student starts at two sittings of their capacity', () => {
  const state = base({ completion: null });
  assert.equal(state.perSitting, 30);
  assert.equal(state.sittings, 2);
  assert.equal(state.total, 60);
});

test('ramp: an unknown capacity defaults to 30 minutes', () => {
  assert.equal(normalizeCapacity(null), DEFAULT_CAPACITY);
  assert.equal(normalizeCapacity(undefined), DEFAULT_CAPACITY);
  assert.equal(normalizeCapacity(52), 45);
});

test('ramp: a good week lengthens the sitting before adding one', () => {
  const step = nextStep(base());
  assert.equal(step.change, 'longer-sitting');
  assert.equal(step.to.perSitting, 45);
  assert.equal(step.to.sittings, 2);
});

test('ramp: one step a week, never two', () => {
  const step = nextStep(base());
  assert.equal(step.to.perSitting - step.from.perSitting, STEP_MINUTES);
});

test('ramp: a bad week holds instead of growing', () => {
  const step = nextStep(base({ completion: 0.5 }));
  assert.equal(step.change, null);
  assert.equal(step.reason, 'not-enough-done');
});

test('ramp: two misses in a fortnight step back one sitting', () => {
  const step = nextStep(base({ misses: 2 }));
  assert.equal(step.change, 'fewer-sittings');
  assert.equal(step.to.sittings, 1);
});

test('ramp: the last sitting never shrinks below twenty minutes or to zero', () => {
  const step = nextStep(rampState({ capacity: 20, sittings: 1, completion: 0.9, misses: 3, examDaysLeft: 60 }));
  assert.equal(step.change, 'shorter');
  assert.equal(step.to.perSitting, 20);
});

test('ramp: a sitting never passes an hour, it adds a sitting instead', () => {
  const step = nextStep(rampState({ capacity: 60, sittings: 2, completion: 0.9, misses: 0, examDaysLeft: 120 }));
  assert.equal(step.change, 'more-sittings');
  assert.equal(step.to.perSitting, SITTING_CAP);
  assert.equal(step.to.sittings, 3);
});

test('ramp: the exam calendar sets the ceiling', () => {
  assert.equal(rampCeiling(20).daily, MAX_DAILY_MINUTES);
  assert.equal(rampCeiling(200).daily, 180);
  assert.equal(rampCeiling(null).daily, 150);
  assert.equal(rampCeiling(null).reason, 'no-exam');
});

test('ramp: the ramp stops at the ceiling instead of pushing past it', () => {
  const state = rampState({ capacity: 60, sittings: 4, completion: 0.95, misses: 0, examDaysLeft: 20 });
  const step = nextStep(state);
  assert.equal(state.total, 240);
  assert.equal(step.change, null);
  assert.equal(step.reason, 'at-ceiling');
});

test('ramp: five weeks of good weeks reach three hours', () => {
  let state = rampState({ capacity: 30, sittings: 2, completion: 0.85, misses: 0, examDaysLeft: 25 });
  const totals = [state.total];
  for (let week = 0; week < 5; week += 1) {
    const step = nextStep(state);
    if (!step.change) break;
    state = rampState({ capacity: step.to.perSitting, sittings: step.to.sittings, completion: 0.85, misses: 0, examDaysLeft: 25 });
    totals.push(state.total);
  }
  // Once a sitting is a full hour the only way up is another sitting, so the
  // last steps are an hour each: 1h -> 1.5h -> 2h -> 3h -> 4h.
  assert.deepEqual(totals, [60, 90, 120, 180, 240]);
});

test('ramp: the question names the change and the reason', () => {
  const step = nextStep(base());
  const line = rampQuestion(step, 'en');
  assert.match(line, /30 to 45/);
  assert.match(line, /80%/);
  const hi = rampQuestion(step, 'hi');
  assert.match(hi, /Theek hai/);
});

test('ramp: the plan it produces keeps sittings under an hour', () => {
  const plan = studyPlanFor(rampState({ capacity: 60, sittings: 3, completion: 0.9, misses: 0, examDaysLeft: 20 }));
  assert.ok(plan.minutesPerSitting <= 60);
  assert.equal(plan.totalMinutes, plan.sittings * plan.minutesPerSitting);
  assert.ok(plan.heavySubjects <= 2);
});
