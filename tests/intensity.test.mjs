/**
 * Intensity rules, checked against the worked examples in the spec and against
 * the cases the rule exists to get right: a long streak never moves the target,
 * one bad week never collapses it, exam mode pauses rises, and a manual change
 * wins.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STEP_START, PROFILE_PARAMS, multiplier, levelOf, ladder, ladderTargets,
  targetAt, binaryDays, blockMinutes, reserveFor, profileKey, paramsFor, buildWindow,
  evaluateIntensity, riseGates, manualStep, intensityMessage, isBinary, currentTarget,
} from '../web/js/core/intensity.js';
import { addDays } from '../web/js/core/time.js';

const TODAY = '2026-12-22';

/** A log of the last N days: amounts[i] is the oldest. */
function logOf(amounts, today = TODAY, extra = {}) {
  const out = [];
  const n = amounts.length;
  amounts.forEach((amount, i) => {
    const date = addDays(today, -(n - 1 - i));
    out.push({ date, amount, ...(extra[date] || {}) });
  });
  return out;
}

const student = { roles: ['student'] };
const job = { roles: ['working'] };

function habit(over = {}) {
  return {
    id: 'habit-dpp',
    label: 'DPP Physics',
    unit: 'questions',
    baseTarget: 20,
    step: STEP_START,
    minViable: 5,
    minutesPerUnit: 1.5,
    createdAt: addDays(TODAY, -40),
    lastChangedAt: addDays(TODAY, -30),
    ...over,
  };
}

test('intensity: the ladder matches the spec multipliers', () => {
  assert.equal(multiplier(5), 1);
  assert.equal(Math.round(multiplier(0) * 100) / 100, 0.57);
  assert.equal(Math.round(multiplier(10) * 100) / 100, 1.76);
  assert.equal(levelOf(0), 'low');
  assert.equal(levelOf(5), 'medium');
  assert.equal(levelOf(8), 'high');
  assert.equal(levelOf(9), 'advanced');
});

test('intensity: counts move every step, minutes round to five', () => {
  const counts = ladderTargets(20, 'questions');
  assert.equal(counts[5], 20);
  assert.equal(counts[6], 22);
  for (let i = 1; i < counts.length; i += 1) assert.ok(counts[i] > counts[i - 1], 'count ladder must rise every step');
  const minutes = ladderTargets(30, 'min');
  assert.equal(minutes[5], 30);
  assert.equal(minutes[6], 35);
  assert.equal(minutes[7], 40);
  assert.ok(minutes.every((m) => m % 5 === 0 && m >= 5));
});

test('intensity: binary habits move in days a week, 2 to 7', () => {
  assert.equal(binaryDays(0), 2);
  assert.equal(binaryDays(5), 5);
  assert.equal(binaryDays(10), 7);
  assert.ok(isBinary({ baseTarget: 1 }));
  assert.ok(!isBinary({ baseTarget: 20 }));
});

test('intensity: block minutes never pass 90', () => {
  assert.equal(blockMinutes(22, 1.5), 35);
  assert.equal(blockMinutes(200, 2), 90);
  assert.equal(blockMinutes(1, 0.5), 5);
});

test('intensity: profiles carry their own numbers', () => {
  assert.equal(profileKey(['student']), 'student');
  assert.equal(profileKey(['working']), 'job');
  assert.equal(profileKey(['homemaker']), 'home');
  assert.equal(PROFILE_PARAMS.student.riseThreshold, 0.75);
  assert.equal(PROFILE_PARAMS.job.riseThreshold, 0.8);
  assert.equal(PROFILE_PARAMS.home.windowDays, 21);
  assert.equal(PROFILE_PARAMS.student.habitMinutesCap, 240);
  assert.equal(PROFILE_PARAMS.job.habitMinutesCap, 120);
  assert.equal(PROFILE_PARAMS.business.reserveBonus, 1);
  assert.equal(paramsFor(['working']).key, 'job');
});

test('intensity: reserve grows with the profile, not with the level', () => {
  assert.equal(reserveFor(1, PROFILE_PARAMS.student, false), 4);
  assert.equal(reserveFor(5, PROFILE_PARAMS.student, false), 3);
  assert.equal(reserveFor(9, PROFILE_PARAMS.student, false), 2);
  assert.equal(reserveFor(9, PROFILE_PARAMS.business, false), 3);
  assert.equal(reserveFor(5, PROFILE_PARAMS.student, true), 4);
});

test('example A: a student hitting the bar rises one step, 20 -> 22', () => {
  const log = logOf([20, 22, 20, 18, 20, 20, 20, 20, 15, 20, 20, 22, 20, 20]);
  const decision = evaluateIntensity({ habit: habit(), log, profile: student, today: TODAY });
  assert.equal(decision.action, 'rise');
  assert.equal(decision.nextStep, 6);
  assert.equal(decision.nextTarget, 22);
  assert.equal(decision.reason, 'window_hit');
  assert.equal(decision.window.completionRate.toFixed(3), '0.857');
  const message = intensityMessage(decision);
  assert.equal(message.key, 'intensity.rise');
  assert.equal(message.vars.target, 22);
  assert.equal(message.vars.previous, 20);
});

test('example B: a job profile walking 40 min drops to 35', () => {
  const walk = habit({ id: 'habit-walk', unit: 'min', baseTarget: 30, step: 7, minViable: 10, minutesPerUnit: 1 });
  // 10 scheduled days in the window: 4 hit the 40 min bar, 7 cleared the 10 min floor
  const amounts = [40, 10, 45, 10, 10, 40, 10, 40, 10, 40, 10, 10, 10, 10];
  const log = logOf(amounts);
  const decision = evaluateIntensity({ habit: walk, log, profile: job, today: TODAY });
  assert.equal(decision.action, 'drop1');
  assert.equal(decision.nextStep, 6);
  assert.equal(decision.nextTarget, 35);
  assert.equal(decision.target, 40);
  const message = intensityMessage(decision);
  assert.equal(message.key, 'intensity.drop');
  assert.equal(message.vars.target, 35);
  assert.equal(message.vars.previous, 40);
});

test('example C: a binary habit rises one day a week', () => {
  const noPhone = habit({ id: 'habit-nophone', unit: 'days', baseTarget: 1, step: 5, minViable: 1, minutesPerUnit: null });
  // 14 days scheduled for a daily binary habit; done on 13
  const amounts = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1];
  const decision = evaluateIntensity({ habit: noPhone, log: logOf(amounts), profile: student, today: TODAY });
  assert.equal(decision.action, 'rise');
  assert.equal(decision.nextStep, 7);
  assert.equal(decision.nextTarget, 6);
});

test('example D: a long streak at 55% completion holds, and says nothing', () => {
  // 8 of 14 days at target (0.57 completion), every day above the 5 minimum
  const log = logOf([22, 11, 22, 11, 22, 11, 22, 11, 22, 11, 22, 11, 22, 11]);
  const decision = evaluateIntensity({ habit: habit(), log, profile: student, today: TODAY });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.reason, 'hold');
  assert.equal(intensityMessage(decision), null, 'a hold never produces a line');
});

test('intensity: a new habit gets no change in its first fortnight', () => {
  const young = habit({ createdAt: addDays(TODAY, -9) });
  const log = logOf([20, 22, 20, 22, 20, 20, 20, 20, 20, 20, 20, 22, 20, 20]);
  const decision = evaluateIntensity({ habit: young, log, profile: student, today: TODAY });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.reason, 'too_young');
});

test('intensity: not enough scheduled days holds silently', () => {
  // a twice-a-week habit has only four scheduled days in a fortnight
  const log = logOf([20, 22, 20, 20]);
  const twice = habit({ frequency: [1, 3] });
  const decision = evaluateIntensity({ habit: twice, log, profile: student, today: TODAY });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.reason, 'no_signal');
});

test('intensity: too many off-days is no signal, not a win', () => {
  const log = logOf([20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20]);
  log.forEach((row, i) => { if (i < 8) row.offDay = true; });
  const decision = evaluateIntensity({ habit: habit(), log, profile: student, today: TODAY });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.reason, 'no_signal');
});

test('intensity: exam mode pauses rises but allows a drop', () => {
  const profile = { roles: ['student'], examWindows: [{ from: addDays(TODAY, -3), to: addDays(TODAY, 10) }] };
  const good = logOf([20, 22, 20, 22, 20, 20, 20, 20, 20, 20, 20, 22, 20, 20]);
  const held = evaluateIntensity({ habit: habit(), log: good, profile, today: TODAY });
  assert.equal(held.action, 'hold');
  assert.equal(held.reason, 'exam_mode');

  const weak = logOf([10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10]);
  const dropped = evaluateIntensity({ habit: habit({ step: 4 }), log: weak, profile, today: TODAY });
  assert.equal(dropped.action, 'drop1');
  assert.ok(dropped.nextStep >= 3, 'exam mode floors a drop at step 3');
});

test('intensity: a manual change holds rises for a fortnight', () => {
  const held = habit({ manualHoldUntil: addDays(TODAY, 6), lastChangedAt: addDays(TODAY, -10) });
  const log = logOf([20, 22, 20, 22, 20, 20, 20, 20, 20, 20, 20, 22, 20, 20]);
  const decision = evaluateIntensity({ habit: held, log, profile: student, today: TODAY });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.reason, 'manual_hold');
});

test('intensity: one change a week, and none the day after a drop', () => {
  const log = logOf([20, 22, 20, 22, 20, 20, 20, 20, 20, 20, 20, 22, 20, 20]);
  const recent = habit({ lastChangedAt: addDays(TODAY, -3) });
  assert.equal(evaluateIntensity({ habit: recent, log, profile: student, today: TODAY }).reason, 'changed_recently');
  const droppedYesterday = habit({ droppedAt: addDays(TODAY, -2) });
  assert.equal(evaluateIntensity({ habit: droppedYesterday, log, profile: student, today: TODAY }).reason, 'dropped_recently');
});

test('intensity: a full plan holds the rise and says why', () => {
  const log = logOf([20, 22, 20, 22, 20, 20, 20, 20, 20, 20, 20, 22, 20, 20]);
  const decision = evaluateIntensity({ habit: habit(), log, profile: student, today: TODAY, habitMinutesUsed: 235 });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.reason, 'plan_full');
});

test('intensity: the chronic guard blocks a jump past 1.3x the recent mean', () => {
  const log = logOf([20, 22, 20, 22, 20, 20, 20, 20, 20, 20, 20, 22, 20, 20]);
  // a habit that has been sitting at 12 for a month cannot jump to 22 in one step
  log.forEach((row) => { row.target = 12; });
  const low = habit({ baseTarget: 20 });
  const decision = evaluateIntensity({ habit: low, log, profile: student, today: TODAY });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.reason, 'chronic_guard');
});

test('intensity: five missed days in a row restarts small', () => {
  const log = logOf([20, 20, 20, 20, 20, 20, 20, 20, 20, 0, 0, 0, 0, 0]);
  const decision = evaluateIntensity({ habit: habit({ step: 6 }), log, profile: student, today: TODAY });
  assert.equal(decision.action, 'restart');
  assert.equal(decision.nextStep, 2);
  assert.equal(intensityMessage(decision).key, 'intensity.gapReturn');
});

test('intensity: a tick with no amount is a minimum day, never a rise', () => {
  const log = [];
  for (let i = 13; i >= 0; i -= 1) log.push({ date: addDays(TODAY, -i), ticked: true });
  const decision = evaluateIntensity({ habit: habit(), log, profile: student, today: TODAY });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.window.hit, 0);
  assert.equal(decision.window.floorHit, 14);
});

test('intensity: at the top there is no rise to give', () => {
  const top = habit({ step: 10 });
  const log = logOf([40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40]);
  const decision = evaluateIntensity({ habit: top, log, profile: student, today: TODAY });
  assert.equal(decision.action, 'hold');
  assert.equal(decision.reason, 'at_top');
});

test('intensity: a manual pick jumps to the band entry and sets the hold', () => {
  const pick = manualStep('high', habit(), TODAY);
  assert.equal(pick.step, 7);
  assert.equal(pick.target, 25);
  assert.equal(pick.confirm, false, 'a 2-step jump needs no confirm');
  assert.equal(pick.manualHoldUntil, addDays(TODAY, 14));
  const big = manualStep('advanced', habit({ step: 1 }), TODAY);
  assert.equal(big.confirm, true, 'a jump past 3 steps asks once');
});

test('intensity: the window drops off-days from both sides', () => {
  const log = logOf([20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20]);
  log[13].offDay = true;
  const window = buildWindow(habit(), log, TODAY, PROFILE_PARAMS.student);
  assert.equal(window.offDays, 1);
  assert.equal(window.scheduled, 13);
  assert.equal(window.hit, 13);
});
