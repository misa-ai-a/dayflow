/**
 * Engine tests: scheduling rules, student preset, habits, goals, sleep,
 * insights, progress. Every test injects time; nothing reads the real clock.
 * Run: node --test tests/
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseClock, formatClock, addDays, daysBetween, weekdayOf, splitAtMidnight, subtractIntervals, isDayKey } from '../web/js/core/time.js';
import { planDay, REASON, assertNoOverlap, RULE_VERSION } from '../web/js/core/rules.js';
import { buildStudentDay, scheduleRevisions, capacityReport, variantFor } from '../web/js/core/student.js';
import { evaluateHabit, createLibraryHabits, validateHabitDraft, logOpportunity, applyDecision } from '../web/js/core/habits.js';
import { allocate, override } from '../web/js/core/goals.js';
import { nextWakeReview, sleepOpportunity, bedtimeFor, teenProtection, persistentSleepinessAdvice } from '../web/js/core/sleep.js';
import { energyPeak, repeatedSkips, isQuiet, decide } from '../web/js/core/insights.js';
import { daySummary, periodSummary, pillarLevel, graceDays, sleepReport } from '../web/js/core/progress.js';

const BASE = { now: 420, wake: '07:00', bed: '22:00' };

function times(result) {
  return result.placed.map((b) => b.startLabel + '-' + b.endLabel + ' ' + b.label);
}

// ---------------------------------------------------------------- time helpers
test('time: parses and formats 24-hour clocks', () => {
  assert.equal(parseClock('07:00'), 420);
  assert.equal(parseClock('00:00'), 0);
  assert.equal(parseClock('23:59'), 1439);
  assert.equal(formatClock(420), '07:00');
  assert.equal(formatClock(1440 + 30), '00:30');
  assert.throws(() => parseClock('7:00'), /Use HH:MM/);
  assert.throws(() => parseClock('24:00'), /Use HH:MM/);
  assert.throws(() => parseClock('07:60'), /Use HH:MM/);
});

test('time: date keys, weekday and midnight split', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-12-22', '2027-01-20'), 29);
  assert.equal(weekdayOf('2026-12-21'), 1); // Monday
  assert.equal(isDayKey('2026-02-30'), false);
  const parts = splitAtMidnight(1320, 1800);
  assert.deepEqual(parts, [{ start: 1320, end: 1440, dayOffset: 0 }, { start: 1440, end: 1800, dayOffset: 1 }]);
});

test('time: subtractIntervals removes busy time exactly', () => {
  const free = subtractIntervals([{ start: 0, end: 1440 }], [{ start: 720, end: 780 }]);
  assert.deepEqual(free, [{ start: 0, end: 720 }, { start: 780, end: 1440 }]);
});

// ---------------------------------------------------------------- RULES.md
test('rules: reproduces the documented two-class example', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 2 });
  const result = planDay({ ...BASE, tasks: built.tasks, date: '2026-12-22' });
  const placed = result.placed.map((b) => b.startLabel + '-' + b.endLabel + ' ' + b.kind);
  // Classes sit in the school day: the preset used to start them at 12:15,
  // which pushed two recordings to 15:45 and a third into the evening. They now
  // run from 08:00, back to back on the timetable they actually have: a class
  // never waits behind a recall or a DPP, and two classes that meet at 10:00
  // meet at 10:00. Recall and DPP follow the block of classes, not the gaps
  // between them, and lunch keeps its own window after them.
  // One class, one follow-up: each class carries its own five-minute recall, and
  // the day has a single DPP instead of one behind every class.
  assert.deepEqual(placed.filter((line) => /class|recall|dpp|meal/.test(line)), [
    '07:30-07:55 meal',
    '08:00-10:00 class',
    '10:00-12:00 class',
    '12:00-12:05 recall',
    '12:15-12:20 recall',
    '12:20-12:45 dpp',
    '13:00-13:45 meal',
    '17:20-17:45 recall',
    '19:45-20:25 meal',
  ]);
  assert.equal(result.ruleVersion, RULE_VERSION);
  assert.equal(result.unplaced.length, 0, 'lunch is never dropped for a class');
});

test('rules: a fresh afternoon plan holds nothing from the morning', () => {
  // Built at 14:47 with classes at 08:00: those classes are over, and a plan
  // made now does not open with rows that already happened.
  const built = buildStudentDay({ date: '2026-12-22', classCount: 3, classStart: '08:00', classMinutes: 120 });
  const now = 14 * 60 + 47;
  const result = planDay({ ...BASE, now, fresh: true, tasks: built.tasks, date: '2026-12-22' });
  assert.deepEqual(result.pastBlocks, [], 'a fresh plan has no past rows');
  for (const block of result.placed) {
    assert.ok(block.start >= now, block.label + ' starts at ' + block.startLabel + ', before ' + formatClock(now));
  }
  assert.equal(result.placed.filter((b) => b.kind === 'class').length, 0, 'finished classes are not re-run');
  // Nothing depends on a class that never happened. The evening revision is
  // not tied to a class, so it is allowed to stay.
  const classWork = result.placed.filter((b) => /^(recall|dpp)-\d/.test(String(b.id)));
  assert.deepEqual(classWork.map((b) => b.id), []);
});

test('rules: a fresh plan uses the class time the person gave', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 2, classStart: '15:00', classMinutes: 90 });
  const now = 14 * 60 + 47;
  const result = planDay({ ...BASE, now, fresh: true, tasks: built.tasks, date: '2026-12-22' });
  const classes = result.placed.filter((b) => b.kind === 'class').sort((a, b) => a.start - b.start);
  assert.deepEqual(classes.map((b) => b.startLabel + '-' + b.endLabel), ['15:00-16:30', '16:30-18:00']);
  assert.equal(result.pastBlocks.length, 0);
  // The follow-ups sit after the classes, never between them.
  for (const block of result.placed.filter((b) => b.kind === 'recall' || b.kind === 'dpp')) {
    assert.ok(block.start >= 16 * 60 + 30, block.label + ' at ' + block.startLabel + ' interrupts the class block');
  }
});

test('rules: a rebuild keeps the morning it already planned', () => {
  // Same clock, but the day was built this morning: those rows are history and
  // stay on it, marked past, instead of disappearing.
  const built = buildStudentDay({ date: '2026-12-22', classCount: 3, classStart: '08:00', classMinutes: 120 });
  const now = 14 * 60 + 47;
  const result = planDay({ ...BASE, now, tasks: built.tasks, date: '2026-12-22' });
  const past = result.pastBlocks.slice().sort((a, b) => a.start - b.start).map((b) => b.startLabel + '-' + b.endLabel);
  assert.deepEqual(past, ['07:30-07:55', '08:00-10:00', '10:00-12:00', '12:00-14:00', '13:00-13:45']);
});

test('rules: a long timetable never costs a meal', () => {
  // 3 classes x 2h from 15:00 fills the evening. Dinner still happens, after
  // them, marked late - the day does not quietly stop eating.
  const built = buildStudentDay({ date: '2026-12-22', classCount: 3, classStart: '15:00', classMinutes: 120 });
  const now = 14 * 60 + 47;
  const result = planDay({ ...BASE, now, fresh: true, tasks: built.tasks, date: '2026-12-22' });
  const dinner = result.placed.find((b) => b.label === 'Dinner');
  assert.ok(dinner, 'dinner is on the plan');
  assert.equal(dinner.late, true, 'and it says it is late');
  assert.ok(dinner.start >= 21 * 60, 'after the classes, not inside them');
  assert.equal(result.unplaced.filter((u) => u.kind === 'meal').length, 0);

  // The extreme case: five two-hour classes from 17:00. Every meal still shows.
  const long = buildStudentDay({ date: '2026-12-22', classCount: 5, classStart: '17:00', classMinutes: 120 });
  const extreme = planDay({ ...BASE, now: 16 * 60 + 30, fresh: true, tasks: long.tasks, date: '2026-12-22' });
  const meals = extreme.placed.filter((b) => b.kind === 'meal').map((b) => b.label);
  assert.ok(meals.includes('Dinner'), 'dinner survives five classes: ' + meals.join(','));
  const rows = extreme.pastBlocks.concat(extreme.placed);
  assertNoOverlap(rows);
});

test('rules: the last hour before bed is not study time', () => {
  // 3 classes x 2h from 16:00 fill the evening. After 21:00 the plan holds the
  // meal and nothing else: no recall at 21:45, no stacked five-minute scraps.
  const built = buildStudentDay({ date: '2026-12-22', classCount: 3, classStart: '16:00', classMinutes: 120 });
  const result = planDay({ ...BASE, now: 14 * 60 + 47, fresh: true, tasks: built.tasks, date: '2026-12-22' });
  const cutoff = BASE.bed ? 22 * 60 - 60 : 21 * 60;
  const late = result.placed.filter((b) => b.start >= cutoff);
  assert.deepEqual(late.map((b) => b.kind), ['meal'], 'only the meal starts in the last hour: ' + late.map((b) => b.label).join(','));
  assert.equal(late[0].late, true);
  // One follow-up per class: no class carries both a recall and a DPP.
  const follows = result.placed.filter((b) => /^(recall|dpp)-\d/.test(String(b.id)));
  const perClass = new Map();
  for (const b of follows) {
    const key = String(b.id).split('-')[1];
    perClass.set(key, (perClass.get(key) || 0) + 1);
  }
  for (const [key, count] of perClass) assert.equal(count, 1, 'class ' + key + ' has ' + count + ' follow-ups');
});

test('rules: no classes today means no class blocks', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 0 });
  const result = planDay({ ...BASE, now: 9 * 60, fresh: true, tasks: built.tasks, date: '2026-12-22' });
  assert.equal(result.placed.filter((b) => b.kind === 'class').length, 0);
  assert.ok(result.placed.length > 0, 'the day still has meals and study');
});

test('rules: a class hour is never taken by another block', () => {
  // The bug the user hit: a recall landed at 13:50 inside a class running
  // 12:00-14:00, and a class could be pushed off its own hour by the blocks
  // that follow the class before it.
  const built = buildStudentDay({ date: '2026-12-22', classCount: 3 });
  for (const now of [0, 480, 700, 780, 830]) {
    const result = planDay({ ...BASE, now, tasks: built.tasks, date: '2026-12-22' });
    const rows = result.pastBlocks.concat(result.placed);
    assertNoOverlap(rows);
    const classes = rows.filter((b) => b.kind === 'class').sort((a, b) => a.start - b.start);
    assert.deepEqual(classes.map((b) => b.startLabel + '-' + b.endLabel), [
      '08:00-10:00', '10:00-12:00', '12:00-14:00',
    ], 'classes hold the hours the timetable gives them (now=' + now + ')');
    const others = rows.filter((b) => b.kind !== 'class');
    for (const block of others) {
      for (const cls of classes) {
        const inside = block.start < cls.end && block.end > cls.start;
        assert.equal(inside, false, block.label + ' ' + block.startLabel + ' sits inside ' + cls.label + ' (' + cls.startLabel + '-' + cls.endLabel + ', now=' + now + ')');
      }
    }
  }
});

test('rules: four two-hour classes cannot be forced into an eight-hour window', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 4 });
  const result = planDay({ ...BASE, bed: '15:00', windows: [{ start: '07:00', end: '15:00' }], tasks: built.tasks, heavy: built.heavy });
  const classes = result.placed.filter((b) => b.kind === 'class');
  assert.ok(classes.length < 4, 'not every class can fit');
  for (const block of classes) assert.equal(block.minutes, 120, 'a class is never compressed');
  assert.ok(result.unplaced.some((u) => u.reason === REASON.NO_WINDOW));
  const report = capacityReport(4, 480);
  assert.equal(report.feasible, false);
  assert.match(report.message, /Nothing is compressed/);
});

test('rules: never places a flexible task in the past', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 2 });
  const tasks = built.tasks.concat([{ id: 'morning-only', label: 'Morning only', kind: 'essential', minutes: 30, deadline: '14:00' }]);
  const result = planDay({ now: 900, wake: '07:00', bed: '22:00', tasks });
  for (const block of result.placed) assert.ok(block.start >= 900, block.label + ' starts at ' + block.startLabel);
  // A class whose hour has gone keeps its own place on the day, marked past: a
  // school day opened at three in the afternoon does not get two classes
  // stacked into the evening.
  const firstClass = result.placed.find((b) => b.id === 'class-1');
  assert.equal(firstClass, undefined, 'a class from the morning is not moved to now');
  const past = result.pastBlocks.find((b) => b.id === 'class-1');
  assert.ok(past, 'the class is still on the day');
  assert.equal(past.startLabel, '08:00');
  assert.equal(past.past, true);
  assert.equal(result.unplaced.find((u) => u.id === 'morning-only').reason, REASON.LATE_START);
});

test('rules: overlapping fixed commitments are surfaced, never moved', () => {
  const result = planDay({
    ...BASE,
    locks: [
      { id: 'a', label: 'Meeting A', start: '10:00', end: '11:00' },
      { id: 'b', label: 'Meeting B', start: '10:30', end: '11:30' },
    ],
    tasks: [],
  });
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].overlapMinutes, 30);
  assert.equal(result.conflicts[0].resolution, 'user');
  assert.equal(result.conflicts[0].a, 'a');
});

test('rules: recovery mode keeps only rest and essentials', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 2 });
  const result = planDay({ ...BASE, mode: 'recovery', tasks: built.tasks });
  assert.ok(result.placed.every((b) => ['meal', 'rest', 'recovery'].includes(b.kind)), 'only meals and rest survive a recovery day');
  assert.ok(result.unplaced.every((u) => u.reason === REASON.RECOVERY));
});

test('rules: travel keeps portable work only', () => {
  const result = planDay({
    ...BASE,
    mode: 'travel',
    tasks: [
      { id: 'read', label: 'Read notes', kind: 'recall', minutes: 20, portable: true },
      { id: 'lab', label: 'Lab practical', kind: 'class', minutes: 60, portable: false },
    ],
  });
  assert.deepEqual(result.placed.map((b) => b.id), ['read']);
  assert.equal(result.unplaced[0].reason, REASON.PORTABLE_ONLY);
});

test('rules: a no-motivation day starts with a five-minute entry and an exit', () => {
  const result = planDay({ ...BASE, mode: 'no-motivation', tasks: [{ id: 't', label: 'Study', kind: 'essential', minutes: 60 }] });
  const entry = result.placed.find((b) => b.id === 'entry-5');
  assert.ok(entry, 'entry block exists');
  assert.equal(entry.minutes, 5);
  assert.equal(entry.exitAllowed, true);
});

test('rules: heavy day drops optional challenges first', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 4 });
  const result = planDay({ ...BASE, tasks: built.tasks, heavy: true });
  const dropped = result.unplaced.find((u) => u.id === 'optional-challenge');
  assert.ok(dropped);
  assert.equal(dropped.detail, 'heavy-day-drop');
  assert.ok(result.changes.some((c) => c.type === 'dropped' && c.reason === 'HEAVY_DAY'));
});

test('rules: a real block is dropped rather than squeezed into a fragment', () => {
  // A ten-minute fragment is not a plan. If the day cannot hold the block, it
  // leaves the plan with a reason the user can read; only optional extras keep
  // a shortened version, and the five-minute entry and after-class recall are
  // short on purpose.
  const result = planDay({
    ...BASE,
    windows: [{ start: '07:00', end: '07:40' }],
    tasks: [{ id: 'walk', label: 'Long walk', kind: 'movement', minutes: 60, microMinutes: 10 }],
  });
  assert.equal(result.placed.find((b) => b.id === 'walk'), undefined);
  const dropped = result.unplaced.find((u) => u.id === 'walk');
  assert.ok(dropped);
  assert.equal(dropped.reason, REASON.MICRO_FIT);
});

test('rules: property - no overlap, inside the window, stable, no duplicates', () => {
  const kinds = ['class', 'recall', 'dpp', 'movement', 'optional', 'meal', 'essential'];
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let round = 0; round < 200; round += 1) {
    const tasks = [];
    const count = 1 + Math.floor(rand() * 8);
    for (let i = 0; i < count; i += 1) {
      tasks.push({
        id: 't' + i,
        label: 'Task ' + i,
        kind: kinds[Math.floor(rand() * kinds.length)],
        minutes: 5 + Math.floor(rand() * 120),
        microMinutes: rand() > 0.5 ? 5 : null,
        order: i,
        splittable: rand() > 0.7,
      });
    }
    const locks = rand() > 0.5 ? [{ id: 'lock', label: 'Fixed', start: '10:00', end: '11:00' }] : [];
    const input = { now: Math.floor(rand() * 600), wake: '07:00', bed: '22:00', tasks, locks };
    const first = planDay(input);
    const second = planDay(input);
    assertNoOverlap(first.placed);
    assert.deepEqual(first.placed, second.placed, 'planning is stable for the same input');
    const ids = first.placed.map((b) => b.parentId || b.id);
    assert.equal(new Set(ids).size, ids.length, 'no task is placed twice');
    for (const block of first.placed) {
      assert.ok(block.end > block.start, 'no negative duration');
      assert.ok(block.start >= 0 && block.end <= 1440, 'inside the day');
    }
  }
});

// ---------------------------------------------------------------- student
test('student: class variants cover 0 to 5+', () => {
  for (const n of [0, 1, 2, 3, 4, 5]) {
    const built = buildStudentDay({ date: '2026-12-22', classCount: n });
    assert.ok(built.variant);
    if (n > 0) assert.equal(built.tasks.filter((t) => t.kind === 'class').length, n);
    else assert.equal(built.tasks.filter((t) => t.kind === 'class').length, 0);
  }
  assert.equal(variantFor(5).key, '5+');
  assert.equal(variantFor(6).load, 'overflow');
});

test('student: revision is spaced at 1, 3 and 7 days and de-duplicated', () => {
  const revisions = scheduleRevisions([
    { topic: 'Optics', subject: 'Physics', learnedOn: '2026-12-22' },
    { topic: 'Optics', subject: 'Physics', learnedOn: '2026-12-22' },
  ]);
  assert.deepEqual(revisions.map((r) => r.date), ['2026-12-23', '2026-12-25', '2026-12-29']);
  assert.equal(revisions.length, 3, 'duplicates are dropped by topic + date');
});

test('student: a 45-50 minute break reminder exists inside a long recording', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 1 });
  assert.equal(built.breaks.length, 1);
  assert.ok(built.breaks[0].atMinutes >= 45 && built.breaks[0].atMinutes <= 50);
});

// ---------------------------------------------------------------- habits
const sleepHistory = (n, status = 'done', start = '2026-12-15') => Array.from({ length: n }, (_, i) => ({ date: addDays(start, i), status }));

test('habits: five successes grow one step and never past target', () => {
  const habit = createLibraryHabits().find((h) => h.label === 'Reading');
  const decision = evaluateHabit(habit, sleepHistory(5), { today: '2026-12-21' });
  assert.equal(decision.decision, 'grow');
  assert.equal(decision.next, 4);
  let current = 8;
  for (let i = 0; i < 4; i += 1) {
    const d = evaluateHabit({ ...habit, current }, sleepHistory(5), { today: '2026-12-21' });
    current = d.next;
  }
  assert.equal(current, 10, 'clamped at target');
});

test('habits: two to four successes hold, fewer than two offer an easier step', () => {
  const habit = createLibraryHabits().find((h) => h.label === 'Walking');
  const hold = evaluateHabit(habit, sleepHistory(3), { today: '2026-12-21' });
  assert.equal(hold.decision, 'hold');
  const sparse = evaluateHabit(habit, sleepHistory(2), { today: '2026-12-21' });
  assert.equal(sparse.decision, 'hold');
  assert.equal(sparse.reason, 'insufficient-evidence');
  const known = [...sleepHistory(5, 'skipped')];
  const ease = evaluateHabit(habit, known, { today: '2026-12-21' });
  assert.equal(ease.decision, 'ease');
  assert.equal(ease.next, 10);
});

test('habits: a screen-time limit decreases without any calendar block', () => {
  const habit = createLibraryHabits().find((h) => h.label === 'Screen limit');
  assert.equal(habit.direction, 'decrease');
  assert.equal(habit.timeBudgetMinutes, null);
  let current = habit.current;
  const steps = [];
  for (let i = 0; i < 5; i += 1) {
    const decision = evaluateHabit({ ...habit, current }, sleepHistory(5), { today: '2026-12-21' });
    current = decision.next;
    steps.push(current);
  }
  assert.deepEqual(steps, [240, 180, 120, 120, 120]);
});

test('habits: illness pauses the curve and unknowns never count', () => {
  const habit = createLibraryHabits()[0];
  const paused = evaluateHabit(habit, sleepHistory(5), { today: '2026-12-21', illness: true });
  assert.equal(paused.decision, 'pause');
  const unknown = evaluateHabit(habit, sleepHistory(5, 'unknown'), { today: '2026-12-21' });
  assert.equal(unknown.decision, 'hold');
  assert.equal(unknown.successes, 0);
});

test('habits: only three habits can grow at once', () => {
  const habit = createLibraryHabits()[0];
  const decision = evaluateHabit(habit, sleepHistory(5), { today: '2026-12-21', growingCount: 3 });
  assert.equal(decision.reason, 'growth-slots-full');
});

test('habits: an accuracy floor blocks growth for timed problem solving', () => {
  const habit = { ...createLibraryHabits()[0], accuracyFloor: 80 };
  const history = sleepHistory(5).map((row) => ({ ...row, accuracy: 55 }));
  const decision = evaluateHabit(habit, history, { today: '2026-12-21' });
  assert.equal(decision.decision, 'hold');
  assert.equal(decision.reason, 'accuracy-below-floor');
});

test('habits: custom drafts are validated and logging is idempotent per day', () => {
  assert.equal(validateHabitDraft({ label: '', direction: 'increase', start: 1, target: 2 }).ok, false);
  assert.equal(validateHabitDraft({ label: 'Stretch', direction: 'increase', start: 5, target: 20 }).ok, true);
  let events = logOpportunity([], 'habit-x', '2026-12-21', 'done', { value: 5 });
  events = logOpportunity(events, 'habit-x', '2026-12-21', 'partial', { value: 2 });
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'partial');
  const applied = applyDecision({ id: 'h', current: 2 }, { decision: 'grow', next: 4, to: '2026-12-21' });
  assert.equal(applied.current, 4);
  assert.equal(applied.growing, true);
});

// ---------------------------------------------------------------- goals
test('goals: 70/20/10 over flexible minutes, integers that add up', () => {
  const goals = [
    { id: 'a', title: 'A', weight: 70 },
    { id: 'b', title: 'B', weight: 20 },
    { id: 'c', title: 'C', weight: 10 },
  ];
  const result = allocate(goals, 100);
  assert.deepEqual(result.allocations.map((a) => a.minutes), [70, 20, 10]);
  assert.equal(result.remainderMinutes, 0);
  const odd = allocate(goals, 101);
  assert.equal(odd.allocations.reduce((s, a) => s + a.minutes, 0), 101);
});

test('goals: zero capacity, one goal and ties are all handled', () => {
  assert.equal(allocate([{ id: 'a', title: 'A' }], 0).reason, 'no-capacity');
  assert.deepEqual(allocate([{ id: 'a', title: 'A' }], 45).allocations.map((a) => a.minutes), [45]);
  const tie = allocate([{ id: 'b', title: 'B', weight: 50 }, { id: 'a', title: 'A', weight: 50 }], 1);
  assert.equal(tie.allocations.find((a) => a.id === 'a').minutes, 1, 'ties break on id, stably');
  const manual = override(allocate([{ id: 'a', title: 'A', weight: 50 }, { id: 'b', title: 'B', weight: 50 }], 60).allocations, 'a', 50);
  assert.equal(manual.find((a) => a.id === 'a').minutes, 50);
  assert.equal(manual.reduce((s, a) => s + a.minutes, 0), 60);
});

// ---------------------------------------------------------------- sleep
const nights = (values) => values.map((minutes, i) => ({ date: addDays('2026-12-18', i), minutes }));

test('sleep: a step needs three adequate nights, consent and a feasible bedtime', () => {
  const base = { startDate: '2026-12-22', today: '2026-12-25', currentWake: '07:00', goalWake: '05:00', sleepNeed: 540, bed: '22:00' };
  assert.equal(nextWakeReview({ ...base, consent: false, nights: nights([540, 540, 540]) }).held, 'needs-consent');
  assert.equal(nextWakeReview({ ...base, consent: true, nights: nights([540, 400, 540]) }).held, 'sleep-debt');
  assert.equal(nextWakeReview({ ...base, consent: true, nights: nights([540, 540]) }).held, 'sleep-unknown');
  const infeasible = nextWakeReview({ ...base, consent: true, nights: nights([540, 540, 540]) });
  assert.equal(infeasible.held, 'bedtime-infeasible');
  assert.equal(infeasible.requiredBedtime, '21:45');
  const ok = nextWakeReview({ ...base, bed: '21:45', consent: true, nights: nights([540, 540, 540]) });
  assert.equal(ok.change.to, '06:45');
  assert.equal(ok.nextReviewDate, '2026-12-25');
});

test('sleep: eight 15-minute steps reach 05:00 and never stack', () => {
  const base = { startDate: '2026-12-22', today: '2026-12-25', goalWake: '05:00', sleepNeed: 540, bed: '20:00', consent: true, nights: nights([540, 540, 540]) };
  let wake = '07:00';
  for (let i = 0; i < 8; i += 1) wake = nextWakeReview({ ...base, currentWake: wake }).change.to;
  assert.equal(wake, '05:00');
  const stuck = nextWakeReview({ ...base, currentWake: '06:45', stepSucceeded: false });
  assert.equal(stuck.held, 'previous-step-not-held');
  assert.equal(stuck.change, null);
});

test('sleep: teen protection, opportunity maths and supportive advice', () => {
  assert.equal(teenProtection(16).defaultMinutes, 540);
  assert.equal(teenProtection(16).applies, true);
  assert.equal(teenProtection(30).applies, false);
  assert.equal(sleepOpportunity('07:00', '22:00'), 540);
  assert.equal(bedtimeFor('07:00', 540), '22:00');
  assert.equal(persistentSleepinessAdvice([{ sleepy: true }, { sleepy: true }]), null);
  const advice = persistentSleepinessAdvice([{ sleepy: true }, { sleepy: true }, { sleepy: true }]);
  assert.match(advice, /doctor|clinician|parent/);
  assert.doesNotMatch(advice, /you have|diagnos/i);
});

// ---------------------------------------------------------------- insights
test('insights: sparse samples never produce a peak', () => {
  const sparse = energyPeak([{ date: '2026-12-20', minutes: 600, energy: 8 }]);
  assert.equal(sparse.peak, null);
  assert.equal(sparse.reason, 'sparse');
  const sameDay = energyPeak([{ date: '2026-12-20', minutes: 600, energy: 8 }, { date: '2026-12-20', minutes: 610, energy: 9 }]);
  assert.equal(sameDay.peak, null, 'one date is not a pattern');
});

test('insights: repeated samples on different dates produce a peak with counts', () => {
  const result = energyPeak([
    { date: '2026-12-19', minutes: 600, energy: 8 },
    { date: '2026-12-20', minutes: 615, energy: 9 },
    { date: '2026-12-19', minutes: 900, energy: 4 },
    { date: '2026-12-20', minutes: 910, energy: 5 },
  ]);
  assert.equal(result.peak.label, '10:00');
  assert.equal(result.peak.samples, 2);
  assert.equal(result.peak.dates, 2);
  assert.equal(result.peak.confidence, 'low');
  assert.match(result.note, /not a cause/);
});

test('insights: equal bins are reported as conflicting, not as a winner', () => {
  const result = energyPeak([
    { date: '2026-12-19', minutes: 600, energy: 7 },
    { date: '2026-12-20', minutes: 610, energy: 7 },
    { date: '2026-12-19', minutes: 900, energy: 7 },
    { date: '2026-12-20', minutes: 910, energy: 7 },
  ]);
  assert.equal(result.reason, 'conflicting');
  assert.equal(result.peak.margin, 0);
});

test('insights: repeated skips suggest an action and ignoring sets a cooldown', () => {
  const events = [1, 2, 3].map((i) => ({ date: addDays('2026-12-18', i), taskKey: 'dpp', status: 'skipped' }));
  const suggestions = repeatedSkips(events);
  assert.equal(suggestions.length, 1);
  assert.deepEqual(suggestions[0].options, ['move', 'shrink', 'pause', 'remove']);
  const decision = decide(suggestions[0], 'ignored', { at: '2026-12-21T00:00:00Z' });
  assert.equal(isQuiet(suggestions[0].id, [decision], '2026-12-24'), true);
  assert.equal(isQuiet(suggestions[0].id, [decision], '2027-01-05'), false);
});

// ---------------------------------------------------------------- progress
test('progress: completion and coverage are separate, and no denominator is no data', () => {
  const day = { date: '2026-12-21', blocks: [
    { id: 'a', status: 'done' }, { id: 'b', status: 'partial' }, { id: 'c', status: 'skipped' }, { id: 'd' },
  ] };
  const summary = daySummary(day);
  assert.equal(summary.completion, 1 / 3);
  assert.equal(summary.coverage, 3 / 4);
  assert.equal(summary.partial, 1);
  const empty = daySummary({ date: '2026-12-22', blocks: [] });
  assert.equal(empty.completion, null);
  const period = periodSummary([empty], '2026-12-22', '2026-12-22');
  assert.equal(period.status, 'no-data');
});

test('progress: pillar levels use confirmed successes and respect recovery', () => {
  assert.equal(pillarLevel(0).level, 'Starter');
  assert.equal(pillarLevel(7).level, 'Builder');
  assert.equal(pillarLevel(21).level, 'Pro');
  assert.equal(pillarLevel(30).level, 'Elite');
  assert.equal(pillarLevel(9, { recoveryAdequate: false }).blockedForRecovery, true);
});

test('progress: grace days cap at two per local week', () => {
  const events = [0, 1, 2].map((i) => ({ date: addDays('2026-12-21', i), status: 'skipped' }));
  const grace = graceDays(events, '2026-12-24');
  assert.equal(grace.used, 2);
  assert.equal(grace.raw, 3);
});

test('progress: sleep report only counts confirmed nights', () => {
  const report = sleepReport([{ minutes: 540 }, { minutes: 480 }, { minutes: null }], 540);
  assert.equal(report.nights, 2);
  assert.equal(report.averageMinutes, 510);
  assert.equal(report.adequateNights, 1);
  assert.equal(sleepReport([], 540).status, 'no-data');
});
