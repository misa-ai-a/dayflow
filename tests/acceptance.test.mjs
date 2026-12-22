/**
 * The 26 acceptance cases from tests/cases.json, automated where the behaviour
 * is engine- or state-level. Three need a browser or a device and are marked
 * skipped with the manual step that covers them - skipped is never a pass.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { planDay, REASON } from '../web/js/core/rules.js';
import { buildStudentDay, capacityReport } from '../web/js/core/student.js';
import { createLibraryHabits, evaluateHabit } from '../web/js/core/habits.js';
import { energyPeak } from '../web/js/core/insights.js';
import { nextWakeReview } from '../web/js/core/sleep.js';
import { addDays, daysBetween, splitAtMidnight, weekdayOf } from '../web/js/core/time.js';
import { validateBackup } from '../web/js/core/backup.js';
import { createApp } from '../web/js/state.js';
import { createStore, createMemoryBackend } from '../web/js/core/store.js';

const BASE = { now: 420, wake: '07:00', bed: '22:00' };
const done = (n) => Array.from({ length: n }, (_, i) => ({ date: addDays('2026-12-15', i), status: 'done' }));

async function makeApp() {
  const app = createApp({ store: createStore(createMemoryBackend()), clock: () => new Date('2026-12-21T09:30:00+05:30') });
  await app.init();
  await app.saveProfile({ roles: ['student'], onboardingDone: true, startDate: '2026-12-21', wake: '07:00', bed: '22:00' });
  return app;
}

test('case 1: no classes -> a self-study day, and no invented subjects', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 0 });
  const kinds = built.tasks.map((t) => t.kind);
  // A first day must not be empty, and it must not name a class the person
  // never gave, so the template is study, reading and movement.
  assert.ok(built.tasks.length >= 5, 'a day with no classes still has a day in it');
  assert.ok(kinds.includes('study'));
  assert.ok(kinds.includes('recall'));
  assert.ok(!kinds.includes('class'), 'no class blocks without recorded classes');
  assert.ok(!built.tasks.some((t) => /Physics|Chemistry|Maths|Biology/.test(t.label)), 'no invented subject');
  const result = planDay({ ...BASE, tasks: built.tasks });
  assert.ok(result.placed.length >= 4, 'the self-study day places real blocks');
});

test('case 2: five classes -> overflow is reported, not compressed', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 5 });
  const result = planDay({ ...BASE, tasks: built.tasks, heavy: built.heavy });
  assert.ok(result.unplaced.length > 0);
  assert.equal(capacityReport(5, 480).feasible, false, 'five classes never fit an eight-hour window');
  for (const block of result.placed.filter((b) => b.kind === 'class')) assert.equal(block.minutes, 120);
});

test('case 3: late check-in -> nothing is placed in the past', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 2 });
  const result = planDay({ ...BASE, now: 1000, tasks: built.tasks });
  for (const block of result.placed) assert.ok(block.start >= 1000);
});

test('case 4: sleep debt -> no wake progression', () => {
  const review = nextWakeReview({
    startDate: '2026-12-22', today: '2026-12-25', currentWake: '07:00', goalWake: '05:00',
    sleepNeed: 540, bed: '21:45', consent: true,
    nights: [{ date: '2026-12-22', minutes: 540 }, { date: '2026-12-23', minutes: 420 }, { date: '2026-12-24', minutes: 540 }],
  });
  assert.equal(review.held, 'sleep-debt');
  assert.equal(review.change, null);
});

test('case 5: illness overrides exam mode', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 2 });
  const result = planDay({ ...BASE, mode: 'illness', tasks: built.tasks });
  assert.ok(result.unplaced.some((u) => u.reason === REASON.RECOVERY));
  assert.ok(result.placed.every((b) => ['meal', 'rest', 'recovery'].includes(b.kind)));
});

test('case 6: unknown energy -> no inferred peak', () => {
  const result = energyPeak([{ date: '2026-12-21', minutes: 600, energy: null }]);
  assert.equal(result.peak, null);
  assert.equal(result.reason, 'no-samples');
});

test('case 7: repeated save -> no duplicate events', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  const block = day.blocks[0];
  await app.markBlock(block.id, 'done');
  await app.markBlock(block.id, 'done');
  await app.markBlock(block.id, 'done');
  // Repeated saves never duplicate the block outcome; the check-in also writes
  // exactly one sleep entry for the night.
  assert.equal(app.state.events.filter((e) => e.kind !== 'sleep').length, 1);
  assert.equal(app.state.events.filter((e) => e.kind === 'sleep').length, 1);
});

test('case 8: offline reload after installation', (t) => {
  t.skip('Needs a browser: install the PWA, load once online, go offline, reload. Covered by the manual checklist in docs/QA.md; not automatable in Node.');
});

test('case 9: three absent days -> unknown, not missed', async () => {
  const app = await makeApp();
  await app.runCheckin({ date: '2026-12-17', classes: 1, wake: '07:00', bed: '22:00' }, { now: 0 });
  // Gaps are only offered from the day the person started, never before it.
  await app.saveProfile({ startDate: '2026-12-17' });
  const gaps = app.gaps();
  assert.ok(gaps.length >= 3);
  for (const date of gaps) assert.equal(app.summaryFor(date).known, 0, date + ' has no known outcomes');
});

test('case 10: backfill preserves occurred time separately from recorded time', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-18', classes: 1, wake: '07:00', bed: '22:00' }, { now: 0 });
  const block = day.blocks[0];
  const event = await app.markBlock(block.id, 'done', '2026-12-18');
  assert.notEqual(event.occurredAt, null);
  assert.notEqual(event.recordedAt, null);
  assert.notEqual(event.occurredAt, event.recordedAt);
  assert.ok(new Date(event.recordedAt) > new Date(event.occurredAt));
});

test('case 11: cross-midnight shift stays one interval, split only for display', () => {
  const result = planDay({ now: 0, wake: '07:00', bed: '22:00', locks: [{ id: 'shift', label: 'Night shift', start: '22:00', end: '06:00' }], tasks: [] });
  assert.equal(result.placed.length, 0);
  assert.equal(result.coverage.lockedMinutes, 480);
  const parts = splitAtMidnight(1320, 1800);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].end, 1440);
  assert.equal(parts[1].start, 1440);
});

test('case 12: DST - local dates stay one day apart and weekday is computed, not assumed', () => {
  // US DST starts 2026-03-08 and ends 2026-11-01. Date arithmetic is on local
  // calendar keys, so a 23-hour or 25-hour day does not shift the sequence.
  assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2);
  assert.equal(daysBetween('2026-10-31', '2026-11-02'), 2);
  assert.equal(weekdayOf('2026-03-08'), 0);
  assert.equal(weekdayOf('2026-11-01'), 0);
  assert.equal(addDays('2026-03-08', 1), '2026-03-09');
  // Limitation, stated on purpose: the engine works in local wall-clock minutes
  // and does not model a 23-hour day. The check-in captures the real clock, so
  // the plan is rebuilt from that rather than from a fixed offset.
});

test('case 13: overlapping fixed meetings are surfaced for the user', () => {
  const result = planDay({
    ...BASE,
    locks: [
      { id: 'm1', label: 'Standup', start: '09:00', end: '10:00' },
      { id: 'm2', label: 'Client call', start: '09:30', end: '10:30' },
    ],
    tasks: [],
  });
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].overlapMinutes, 30);
});

test('case 14: travel mode keeps portable work only', () => {
  const result = planDay({
    ...BASE,
    mode: 'travel',
    tasks: [
      { id: 'notes', label: 'Read notes', kind: 'recall', minutes: 15, portable: true },
      { id: 'lab', label: 'Lab', kind: 'class', minutes: 60 },
    ],
  });
  assert.deepEqual(result.placed.map((b) => b.id), ['notes']);
  assert.equal(result.unplaced[0].reason, REASON.PORTABLE_ONLY);
});

test('case 15: no motivation -> a five-minute entry with an exit', () => {
  const result = planDay({ ...BASE, mode: 'no-motivation', tasks: [{ id: 't', label: 'Study', kind: 'essential', minutes: 60 }] });
  const entry = result.placed[0];
  assert.equal(entry.id, 'entry-5');
  assert.equal(entry.minutes, 5);
  assert.equal(entry.exitAllowed, true);
});

test('case 16: four heavy sessions -> optional games are removed first', () => {
  const built = buildStudentDay({ date: '2026-12-22', classCount: 4 });
  const result = planDay({ ...BASE, tasks: built.tasks, heavy: true });
  assert.ok(result.unplaced.some((u) => u.id === 'optional-challenge' && u.detail === 'heavy-day-drop'));
});

test('case 17: a screen limit decreases without a calendar block', () => {
  const habit = createLibraryHabits().find((h) => h.label === 'Screen limit');
  assert.equal(habit.timeBudgetMinutes, null);
  const decision = evaluateHabit(habit, done(5), { today: '2026-12-21' });
  assert.equal(decision.decision, 'grow');
  assert.equal(decision.next, 240);
});

test('case 18: two pages of reading fit a packed day as a micro step', () => {
  // The window moved off 21:40: nothing that needs thinking starts in the last
  // hour before bed any more, and that rule outranks a five-minute micro step.
  // The behaviour under test - a 30-minute block shrunk to fit a small window -
  // is unchanged.
  const result = planDay({
    ...BASE,
    windows: [{ start: '19:40', end: '20:00' }],
    tasks: [{ id: 'reading', label: 'Reading', kind: 'optional', minutes: 30, microMinutes: 5 }],
  });
  const block = result.placed.find((b) => b.id === 'reading');
  assert.ok(block);
  assert.equal(block.minutes, 5);
  assert.equal(block.reason, REASON.MICRO_FIT);
});

test('case 19: journal off -> no new text is written', async () => {
  const app = await makeApp();
  await app.setTracking('journal', false);
  assert.equal(app.state.prefs.tracking.journal, false);
  assert.equal(app.journalFor('2026-12-21'), null);
  const entries = Object.keys(app.state.journal).length;
  assert.equal(entries, 0, 'turning the journal off writes nothing');
});

test('case 20: quota exhausted -> no false saved state', async () => {
  const storage = {
    value: null,
    getItem() { return this.value; },
    setItem(key, value) {
      if (String(value).length > 150) { const error = new Error('quota'); error.name = 'QuotaExceededError'; throw error; }
      this.value = String(value);
    },
    removeItem() { this.value = null; },
  };
  const { createLocalStorageBackend } = await import('../web/js/core/store.js');
  const store = createStore(createLocalStorageBackend(storage));
  await store.init();
  await assert.rejects(() => store.putDay({ date: '2026-12-21', blocks: new Array(20).fill({ id: 'pad', label: 'x'.repeat(30) }) }));
  assert.equal(store.getState().status, 'unsaved');
});

test('case 21: an invalid backup mutates nothing', async () => {
  const app = await makeApp();
  await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  const before = JSON.stringify((await app.exportBackup()).collections);
  const check = validateBackup({ format: 'planora-backup', version: 1, collections: { days: 'not-an-array' } });
  assert.equal(check.ok, false);
  await assert.rejects(() => app.importBackup(JSON.stringify({ format: 'planora-backup', version: 1, collections: { days: 'nope' } })));
  assert.equal(JSON.stringify((await app.exportBackup()).collections), before);
});

test('case 22: Android to web round trip', (t) => {
  t.skip('Needs a device: export from the Android wrapper, import in the browser. The import path itself is covered by case 25 and tests/store.test.mjs; the wrapper is unbuilt here.');
});

test('case 23: keyboard only at 200 percent', (t) => {
  t.skip('Needs a browser: zoom to 200%, complete a check-in with Tab/Enter only. Static checks cover focus styles and tap targets; the walk-through is in docs/QA.md.');
});

test('case 24: denied reminders do not block planning', () => {
  // The planner never touches Notification; planning is a pure function.
  const built = buildStudentDay({ date: '2026-12-22', classCount: 2 });
  const result = planDay({ ...BASE, tasks: built.tasks });
  assert.ok(result.placed.length > 0);
  assert.equal(typeof globalThis.Notification, 'undefined', 'no notification API is needed for planning');
});

test('case 25: upgrade and rollback preserve data', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  await app.markBlock(day.blocks[0].id, 'done');
  const doc = await app.exportBackup();
  await app.importBackup(JSON.stringify(doc), 'replace');
  assert.equal(app.summaryFor('2026-12-21').done, 1);
  await app.restoreSnapshot();
  assert.equal(app.summaryFor('2026-12-21').done, 1, 'rollback keeps the same day');
});

test('case 26: AI disabled -> no provider traffic', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (...args) => { calls.push(args); throw new Error('network is not available'); };
  try {
    const app = await makeApp();
    await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
    app.insights();
    assert.equal(calls.length, 0, 'insights are computed locally with no network call');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
