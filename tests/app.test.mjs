/** Application flows through the real state layer, with an injected clock. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../web/js/state.js';
import { createStore, createMemoryBackend } from '../web/js/core/store.js';

const AT = (iso) => () => new Date(iso);

async function makeApp(iso = '2026-12-21T09:30:00+05:30') {
  const store = createStore(createMemoryBackend());
  const app = createApp({ store, clock: AT(iso) });
  await app.init();
  await app.saveProfile({ roles: ['student'], onboardingDone: true, startDate: '2026-12-21', wake: '07:00', bed: '22:00' });
  return app;
}

test('app: a check-in builds a plan and keeps it on the date', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', wake: '07:00', bed: '22:00', from: '07:00', until: '22:00', classes: 2, mode: 'normal' }, { now: 420 });
  assert.equal(day.date, '2026-12-21');
  assert.ok(day.blocks.length >= 7);
  assert.equal(app.currentDay('2026-12-21').blocks.length, day.blocks.length);
  assert.equal(day.ruleVersion, '1.0.1');
});

test('app: rebuilding a plan preserves completed rows and manual rows', async () => {
  const app = await makeApp();
  const first = await app.runCheckin({ date: '2026-12-21', classes: 2, wake: '07:00', bed: '22:00' }, { now: 420 });
  const target = first.blocks.find((b) => b.kind === 'class');
  await app.markBlock(target.id, 'done');
  await app.addBlock('Call the dentist', 20);
  const rebuilt = await app.runCheckin({ date: '2026-12-21', classes: 3, wake: '07:00', bed: '22:00' }, { now: 420 });
  const kept = rebuilt.blocks.find((b) => b.id === target.id);
  assert.equal(kept.status, 'done', 'a completed row survives a rebuild');
  assert.ok(rebuilt.blocks.some((b) => b.label === 'Call the dentist' && b.source === 'manual'));
  assert.ok(rebuilt.planRevision >= 2);
});

test('app: a rebuild never doubles a meal', async () => {
  // His report: breakfast twice, two lunches, dinner twice - one stale copy from
  // an earlier build sitting next to the new one.
  const app = await makeApp('2026-12-21T16:19:00+05:30');
  // Morning: a plan with no classes (its lunch is "self-lunch" at 12:45).
  const morning = await app.runCheckin({ date: '2026-12-21', wake: '07:00', bed: '22:00', classes: 0, mode: 'normal' }, { now: 7 * 60 });
  const lunch = morning.blocks.find((b) => b.kind === 'meal' && /lunch/i.test(b.label));
  assert.ok(lunch);
  await app.markBlock(lunch.id, 'done');
  // Afternoon: recovery day with classes. Different ids, same meals.
  const rebuilt = await app.runCheckin({ date: '2026-12-21', wake: '07:00', bed: '22:00', classes: 3, classStart: '08:00', classMinutes: 120, mode: 'recovery' }, { now: 16 * 60 + 19 });
  const meals = rebuilt.blocks.filter((b) => b.kind === 'meal');
  const names = meals.map((b) => String(b.label).trim().toLowerCase());
  assert.equal(new Set(names).size, names.length, 'one row per meal: ' + names.join(','));
  assert.equal(names.filter((n) => n === 'lunch').length, 1, 'exactly one lunch');
  // The lunch that already happened is the one that stays.
  const kept = meals.find((b) => /lunch/i.test(b.label));
  assert.equal(kept.status, 'done');
  // Ids stay unique too.
  const ids = rebuilt.blocks.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length, 'no block id appears twice');
});

test('app: the setup sketch does not survive the first real plan', async () => {
  // Onboarding writes a preview as the person's own rows. When the builder runs
  // for real, those rows are a shape, not a second set of tasks.
  const app = await makeApp();
  await app.updateDay('2026-12-21', (day) => {
    day.needsBuild = true;
    day.blocks = [
      { id: 'ob-0', label: 'Breakfast', kind: 'meal', minutes: 25, start: 450, end: 475, startLabel: '07:30', endLabel: '07:55', status: 'unknown', source: 'manual', date: '2026-12-21' },
      { id: 'ob-1', label: 'Lunch', kind: 'meal', minutes: 40, start: 765, end: 805, startLabel: '12:45', endLabel: '13:25', status: 'unknown', source: 'manual', date: '2026-12-21' },
      { id: 'ob-2', label: 'Study', kind: 'study', minutes: 40, start: 900, end: 940, startLabel: '15:00', endLabel: '15:40', status: 'unknown', source: 'manual', date: '2026-12-21' },
    ];
  });
  const built = await app.runCheckin({ date: '2026-12-21', classes: 3, classStart: '08:00', classMinutes: 120, wake: '07:00', bed: '22:00' }, { now: 8 * 60 });
  const names = built.blocks.filter((b) => b.kind === 'meal').map((b) => String(b.label).trim().toLowerCase());
  assert.equal(names.filter((n) => n === 'lunch').length, 1, 'one lunch: ' + names.join(','));
  assert.equal(names.filter((n) => n === 'breakfast').length, 1, 'one breakfast: ' + names.join(','));
  assert.ok(!built.blocks.some((b) => String(b.id).startsWith('ob-')), 'sketch rows are gone');
});

test('app: marking a block writes an event with occurredAt and recordedAt', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  const block = day.blocks[0];
  const event = await app.markBlock(block.id, 'done');
  assert.equal(event.status, 'done');
  assert.ok(event.recordedAt);
  assert.ok(event.occurredAt, 'the scheduled moment is kept separately from when it was recorded');
  assert.ok(event.pillar, 'events carry a pillar for progress');
  assert.equal(app.state.events.filter((e) => e.id === event.id).length, 1);
  await app.markBlock(block.id, 'partial');
  assert.equal(app.state.events.filter((e) => e.id === event.id).length, 1, 'saving twice does not duplicate the event');
});

test('app: undo restores the previous version of the day', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  const block = day.blocks[0];
  await app.markBlock(block.id, 'done');
  assert.equal(app.summaryFor('2026-12-21').done, 1);
  await app.undo();
  assert.equal(app.summaryFor('2026-12-21').done, 0);
});

test('app: removing and restoring a block is reversible', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  const block = day.blocks[0];
  await app.removeBlock(block.id);
  assert.equal(app.currentDay('2026-12-21').blocks.some((b) => b.id === block.id), false);
  await app.undo();
  assert.equal(app.currentDay('2026-12-21').blocks.some((b) => b.id === block.id), true);
});

test('app: moving a block keeps its length and marks the reason', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  const block = day.blocks.find((b) => !b.locked);
  const length = block.end - block.start;
  await app.moveBlock(block.id, 600);
  const moved = app.currentDay('2026-12-21').blocks.find((b) => b.id === block.id);
  assert.equal(moved.start, 600);
  assert.equal(moved.end, 600 + length);
  assert.equal(moved.reason, 'USER_EDIT');
});

test('app: gaps are offered for backfill and unknown stays unknown', async () => {
  const app = await makeApp();
  await app.runCheckin({ date: '2026-12-19', classes: 1, wake: '07:00', bed: '22:00' }, { now: 0 });
  await app.saveProfile({ startDate: '2026-12-19' });
  const gaps = app.gaps();
  assert.ok(gaps.includes('2026-12-20'), 'a day with no plan is a gap');
  assert.equal(app.summaryFor('2026-12-20').known, 0);
});

test('app: a journal entry is saved per date and never touches the plan', async () => {
  const app = await makeApp();
  await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  await app.saveJournal({ best: 'Finished the DPP', improve: 'Start earlier' }, '2026-12-21');
  assert.equal(app.journalFor('2026-12-21').fields.best, 'Finished the DPP');
  assert.equal(app.currentDay('2026-12-21').blocks.length > 0, true);
});

test('app: habit logging feeds the weekly decision', async () => {
  const app = await makeApp();
  await app.ensureHabits();
  const habit = app.state.habits[0];
  for (const date of ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']) {
    await app.logHabitOn(habit.id, date, 'done');
  }
  const decision = app.habitDecisions().find((d) => d.habitId === habit.id);
  assert.equal(decision.decision, 'grow');
  await app.acceptHabitDecision(habit.id);
  const updated = app.state.habits.find((h) => h.id === habit.id);
  assert.equal(updated.current, decision.next);
});

test('app: goals allocate only flexible minutes', async () => {
  const app = await makeApp();
  await app.addGoal('Board', 70);
  await app.addGoal('CET', 20);
  await app.addGoal('Fitness', 10);
  await assert.rejects(() => app.addGoal('Fourth', 10), /Three active goals/);
  const allocation = app.goalAllocation(90);
  assert.deepEqual(allocation.allocations.map((a) => a.minutes), [63, 18, 9]);
});

test('app: a backup export imports back with the same days and events', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  await app.markBlock(day.blocks[0].id, 'done');
  const doc = await app.exportBackup();
  const text = JSON.stringify(doc);
  const fresh = await makeApp();
  const result = await fresh.importBackup(text, 'replace');
  assert.equal(result.days, 1);
  assert.ok(result.events >= 1);
  assert.equal(fresh.currentDay('2026-12-21').blocks.length, day.blocks.length);
  assert.equal(fresh.summaryFor('2026-12-21').done, 1);
});

test('app: an invalid import changes nothing', async () => {
  const app = await makeApp();
  await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  const before = JSON.stringify((await app.exportBackup()).collections);
  await assert.rejects(() => app.importBackup('{"format":"planora-backup","version":1,"collections":{"days":[{"date":"bad"}]}}', 'replace'), /day entry|valid/i);
  assert.equal(JSON.stringify((await app.exportBackup()).collections), before);
});

test('app: erase clears everything and a restore from snapshot brings it back', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1, wake: '07:00', bed: '22:00' }, { now: 420 });
  await app.markBlock(day.blocks[0].id, 'done');
  const doc = await app.exportBackup();
  await app.importBackup(JSON.stringify(doc), 'replace');
  await app.eraseAll();
  assert.equal(Object.keys(app.state.days).length, 0);
  await app.restoreSnapshot();
  assert.equal(Object.keys(app.state.days).length, 1);
});

test('app: wake progression only moves with consent and sleep evidence', async () => {
  const app = await makeApp();
  const review = app.wakeReview();
  assert.equal(review.held, 'needs-consent');
  await app.saveProfile({ wakeConsent: true });
  const stillHeld = app.wakeReview();
  assert.equal(stillHeld.held, 'sleep-unknown');
});

test('app: locale switches change strings, not data', async () => {
  const app = await makeApp();
  const en = app.T('home.next');
  await app.setLocale('hi-Latn');
  const hi = app.T('home.next');
  assert.notEqual(en, hi);
  assert.equal(app.state.profile.locale, 'hi-Latn');
});

test('app: a worker day keeps commute and meetings as fixed blocks', async () => {
  const app = await makeApp();
  await app.saveProfile({ roles: ['working'] });
  const day = await app.runCheckin({ date: '2026-12-21', wake: '07:00', bed: '22:30', commuteMinutes: 45 }, { now: 420 });
  const locks = day.blocks.filter((b) => b.locked);
  assert.ok(locks.length >= 3, 'commute out, commute back and meetings');
  assert.equal(day.input.role, 'working');
  await assert.rejects(() => app.moveBlock(locks[0].id, 600), /fixed commitment/i);
});

test('app: a temporary mode expires on its own', async () => {
  const app = await makeApp();
  app.setMode('recovery', new Date('2026-12-20T10:00:00+05:30').toISOString());
  assert.equal(app.activeMode(), 'normal', 'a mode whose expiry has passed is over');
  app.setMode('travel', new Date('2026-12-22T10:00:00+05:30').toISOString());
  assert.equal(app.activeMode(), 'travel');
});

test('app: the check-in records early, on time or late against the target', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', wake: '08:15', bed: '22:00', classes: 1 }, { now: 420 });
  assert.equal(day.input.punctuality.status, 'late');
  assert.equal(day.input.punctuality.deltaMinutes, 75);
});

test('app: activity totals count only confirmed minutes', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 2 }, { now: 420 });
  const classBlock = day.blocks.find((b) => b.kind === 'class');
  const walk = day.blocks.find((b) => b.kind === 'movement');
  await app.markBlock(classBlock.id, 'done');
  await app.markBlock(walk.id, 'partial');
  const activity = app.activity('week');
  assert.ok(activity.focusMinutes >= 120, 'the class counts as focus minutes');
  assert.ok(activity.movementMinutes >= 5, 'the walk counts as movement minutes');
  assert.equal(activity.status, 'ok');
});

test('app: a running timer survives a reload and records actual minutes', async () => {
  const store = createStore(createMemoryBackend());
  const app = createApp({ store, clock: () => new Date('2026-12-21T09:30:00+05:30') });
  await app.init();
  await app.saveProfile({ roles: ['student'], onboardingDone: true, startDate: '2026-12-21' });
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1 }, { now: 420 });
  const block = day.blocks.find((b) => b.kind === 'class');
  await app.startTimer(block.id);
  const reopened = createApp({ store, clock: () => new Date('2026-12-21T10:30:00+05:30') });
  await reopened.init();
  assert.ok(reopened.currentDay('2026-12-21').blocks.find((b) => b.id === block.id).timer, 'the timer is still running after a reload');
  const elapsed = await reopened.stopTimer(block.id);
  assert.equal(elapsed, 60);
  const after = reopened.currentDay('2026-12-21').blocks.find((b) => b.id === block.id);
  assert.equal(after.timer, null);
  assert.equal(after.actualMinutes, 60);
  assert.equal(after.status, 'partial', '60 of 120 minutes is not done');
});

test('app: interval reps and checklist items are captured and complete the block', async () => {
  const app = await makeApp();
  const day = await app.runCheckin({ date: '2026-12-21', classes: 1 }, { now: 420 });
  const block = day.blocks.find((b) => b.kind === 'class');
  await app.addRep(block.id);
  await app.addRep(block.id);
  assert.equal(app.currentDay('2026-12-21').blocks.find((b) => b.id === block.id).reps.length, 2);
  await app.addChecklistItem(block.id, 'Watch part 1');
  await app.addChecklistItem(block.id, 'Watch part 2');
  const withItems = app.currentDay('2026-12-21').blocks.find((b) => b.id === block.id);
  assert.equal(withItems.checklist.length, 2);
  for (const item of withItems.checklist) await app.toggleChecklistItem(block.id, item.id);
  const done = app.currentDay('2026-12-21').blocks.find((b) => b.id === block.id);
  assert.ok(done.checklist.every((c) => c.done));
  assert.equal(done.status, 'done', 'a fully ticked checklist completes the block');
});

test('app: a journal entry can be deleted', async () => {
  const app = await makeApp();
  await app.saveJournal({ best: 'A good day', emoji: '🙂' }, '2026-12-21');
  assert.ok(app.journalFor('2026-12-21'));
  await app.deleteJournal('2026-12-21');
  assert.equal(app.journalFor('2026-12-21'), null);
});

test('app: accent and quiet hours persist as preferences', async () => {
  const app = await makeApp();
  await app.setAccent('violet');
  await app.setQuietHours('21:30', '06:30');
  assert.equal(app.state.prefs.accent, 'violet');
  assert.equal(app.state.prefs.reminders.quietFrom, '21:30');
  await assert.rejects(() => app.setAccent('neon'));
});

test('app: a check-in draft is stored and can be restored or discarded', async () => {
  const app = await makeApp();
  await app.saveDraft('2026-12-21', { wake: '06:45', bed: '21:45', classes: 3, mode: 'normal' });
  const draft = app.loadDraft('2026-12-21');
  assert.equal(draft.wake, '06:45');
  assert.ok(draft.savedAt);
  await app.clearDraft('2026-12-21');
  assert.equal(app.loadDraft('2026-12-21'), null);
});

test('app: a rebuild never schedules work that is already done', async () => {
  const app = await makeApp();
  const first = await app.runCheckin({ date: '2026-12-21', classes: 0, wake: '07:00', bed: '22:00' }, { now: 420 });
  const walk = first.blocks.find((b) => b.kind === 'movement');
  assert.ok(walk, 'the day starts with movement');
  await app.markBlock(walk.id, 'done');

  // 11:00: the day is rebuilt, but the walk already happened.
  const rebuilt = await app.runCheckin({ date: '2026-12-21', classes: 0, wake: '07:00', bed: '22:00' }, { now: 660 });
  const walks = rebuilt.blocks.filter((b) => b.kind === 'movement');
  assert.equal(walks.length, 1, 'the walk is not planned a second time');
  assert.equal(walks[0].status, 'done', 'and it still counts as done');
  // Nothing NEW is placed in the past; what the day already contained may stay,
  // marked as past, so a meal that already happened is never erased.
  assert.ok(rebuilt.blocks.every((b) => b.status === 'done' || b.start >= 660 || b.past === true), 'nothing new in the past');
  assert.ok(rebuilt.blocks.filter((b) => b.past === true).every((b) => b.kind === 'meal'), 'only meals keep a past slot');

  // A ticked lunch is not served again either, and a passed window is dropped.
  const lunch = rebuilt.blocks.find((b) => b.kind === 'meal');
  if (lunch) {
    await app.markBlock(lunch.id, 'done');
    const later = await app.runCheckin({ date: '2026-12-21', classes: 0, wake: '07:00', bed: '22:00' }, { now: 900 });
    // A lunch that already passed is never re-placed as fresh work at four; it
    // may only stay as a past row that can still be ticked.
    assert.ok(!later.blocks.some((b) => /lunch/i.test(b.label) && b.status !== 'done' && b.past !== true), 'no lunch at four');
  }
});
