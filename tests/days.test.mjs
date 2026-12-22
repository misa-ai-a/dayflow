/** Role day builders: worker, business, homemaker, mixed, custom. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkerDay, buildBusinessDay, buildHomemakerDay, buildMixedDay, buildCustomDay, buildDayForRoles, reviewDue, punctuality } from '../web/js/core/days.js';
import { planDay } from '../web/js/core/rules.js';

const BASE = { now: 420, wake: '07:00', bed: '22:00' };

test('worker: commute and meetings are fixed locks, focus is flexible', () => {
  const built = buildWorkerDay({ commuteMinutes: 45, focusMinutes: 90 });
  assert.ok(built.locks.some((l) => l.id === 'commute-out'));
  assert.ok(built.locks.some((l) => l.id === 'commute-back'));
  // A meeting that falls inside the working day is part of that day, so it is
  // not a second block sitting on top of the work block.
  assert.equal(built.locks.filter((l) => l.id.startsWith('meeting')).length, 0);
  assert.ok(built.locks.some((l) => l.id === 'work-hours-am'), 'the working day is a block');
  assert.equal(built.tasks.find((t) => t.id === 'focus-1').splittable, true);
  const result = planDay({ ...BASE, tasks: built.tasks, locks: built.locks });
  assert.equal(result.placed.find((b) => b.id === 'meeting-1'), undefined, 'locks are not re-placed as tasks');
  const overlapsLock = (gap) => built.locks.some((lock) => {
    const [sh, sm] = lock.start.split(':').map(Number);
    const [eh, em] = lock.end.split(':').map(Number);
    const start = sh * 60 + sm;
    const end = eh * 60 + em;
    return gap.start < end && start < gap.end;
  });
  assert.equal(result.free.some(overlapsLock), false, 'no flexible work lands inside a lock');
});

test('worker: four or more meetings make the day heavy', () => {
  const built = buildWorkerDay({ meetings: [1, 2, 3, 4].map((i) => ({ label: 'M' + i, start: '1' + i + ':00', end: '1' + i + ':30' })) });
  assert.equal(built.heavy, true);
});

test('business: a deadline block is placed before it expires', () => {
  const built = buildBusinessDay({ deadline: '15:00', deadlineLabel: 'Invoice' });
  const result = planDay({ ...BASE, tasks: built.tasks, locks: built.locks });
  const deadline = result.placed.find((b) => b.id === 'deadline');
  assert.ok(deadline);
  assert.ok(deadline.end <= 900, 'finishes by 15:00');
});

test('homemaker: every flexible block is splittable into 10-15 minute pieces', () => {
  const built = buildHomemakerDay({ focusMinutes: 60 });
  const splittable = built.tasks.filter((t) => t.splittable);
  assert.ok(splittable.length >= 2);
  for (const task of splittable) assert.ok(task.minChunk >= 10 && task.minChunk <= 15, task.id + ' chunk is ' + task.minChunk);
});

test('mixed: several calendars merge into one lock set', () => {
  // A meeting outside working hours is its own lock; one inside is part of work.
  const built = buildMixedDay({ meetings: [{ label: 'Sync', start: '20:00', end: '20:30' }], locks: [{ label: 'School pickup', start: '15:00', end: '15:30' }] });
  assert.ok(built.locks.some((l) => l.label === 'Sync'));
  assert.ok(built.locks.some((l) => l.label === 'School pickup'));
});

test('custom: the user supplies the blocks', () => {
  const built = buildCustomDay({ tasks: [{ id: 'a', label: 'Write', minutes: 40 }] });
  assert.equal(built.tasks[0].kind, 'essential');
  assert.equal(built.tasks[0].order, 0);
});

test('buildDayForRoles picks the right builder and always returns tasks', () => {
  assert.equal(buildDayForRoles(['student'], { classes: 2 }).role, 'student');
  assert.equal(buildDayForRoles(['working']).role, 'working');
  assert.equal(buildDayForRoles(['business']).role, 'business');
  assert.equal(buildDayForRoles(['homemaker']).role, 'homemaker');
  assert.equal(buildDayForRoles(['mixed']).role, 'mixed');
  assert.equal(buildDayForRoles(['custom'], { tasks: [{ id: 'a', label: 'Write', minutes: 30 }] }).role, 'custom');
  // Nothing chosen yet is its own day, not a job someone never said they had.
  assert.equal(buildDayForRoles([]).role, 'none');
  assert.equal(buildDayForRoles(['habits']).role, 'habits');
  assert.ok(buildDayForRoles(['habits']).tasks.length >= 5, 'a habits-only day is still a day');
  for (const roles of [['student'], ['working'], ['business'], ['homemaker'], ['mixed'], ['custom'], []]) {
    const opts = roles.includes('custom') ? { classes: 1, tasks: [{ id: 'a', label: 'Write', minutes: 30 }] } : { classes: 1 };
    assert.ok(buildDayForRoles(roles, opts).tasks.length > 0, roles.join(',') + ' has tasks');
  }
  // "Apna" with nothing added yet still gets a real day, never a blank page.
  assert.ok(buildDayForRoles(['custom'], { tasks: [] }).tasks.length >= 5, 'an empty custom day is still a day');
});

test('goals: a review is due after fourteen days', () => {
  assert.equal(reviewDue('2026-12-01', '2026-12-10'), false);
  assert.equal(reviewDue('2026-12-01', '2026-12-15'), true);
  assert.equal(reviewDue(null, '2026-12-15'), false);
});

test('check-in: wake time is early, on time or late against the target with tolerance', () => {
  assert.equal(punctuality('07:10', '07:00', 30).status, 'on-time');
  assert.equal(punctuality('06:00', '07:00', 30).status, 'early');
  assert.equal(punctuality('08:30', '07:00', 30).status, 'late');
  assert.equal(punctuality('08:30', '07:00', 30).deltaMinutes, 90);
});
