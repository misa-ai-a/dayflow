/**
 * The class routine: told once, believed until it expires.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoutine, routineCovers, routineFor, routineUntil, ROUTINE_SCOPES } from '../web/js/core/routine.js';

const base = { count: 3, start: '08:00', minutes: 120, scope: 'today', from: '2026-12-22' };

test('routine: an incomplete answer is no routine at all', () => {
  assert.equal(normalizeRoutine(null), null);
  assert.equal(normalizeRoutine({}), null);
  assert.equal(normalizeRoutine({ start: '08:00' }), null, 'no start day');
  assert.equal(normalizeRoutine({ from: '2026-12-22' }), null, 'no time');
  assert.equal(normalizeRoutine({ start: '8am', from: '2026-12-22' }), null, 'not a clock');
});

test('routine: a full answer is kept as given', () => {
  const normal = normalizeRoutine({ ...base, scope: 'weekdays' });
  assert.deepEqual(normal, { count: 3, start: '08:00', minutes: 120, scope: 'weekdays', from: '2026-12-22' });
  // The count is a small number of classes, never a wild one.
  assert.equal(normalizeRoutine({ ...base, count: 99 }).count, 5);
  assert.equal(normalizeRoutine({ ...base, count: -2 }).count, 0);
  // An unknown scope falls back to the narrowest one: today.
  assert.equal(normalizeRoutine({ ...base, scope: 'forever' }).scope, 'today');
});

test('routine: each scope reaches exactly as far as it says', () => {
  const today = normalizeRoutine(base);
  assert.equal(routineCovers(today, '2026-12-22'), true);
  assert.equal(routineCovers(today, '2026-12-23'), false);

  const three = normalizeRoutine({ ...base, scope: '3d' });
  assert.equal(routineUntil(three), '2026-12-24');
  assert.equal(routineCovers(three, '2026-12-24'), true);
  assert.equal(routineCovers(three, '2026-12-25'), false);

  const five = normalizeRoutine({ ...base, scope: '5d' });
  assert.equal(routineUntil(five), '2026-12-26');
  assert.equal(routineCovers(five, '2026-12-26'), true);
  assert.equal(routineCovers(five, '2026-12-27'), false);

  const daily = normalizeRoutine({ ...base, scope: 'daily' });
  assert.equal(routineUntil(daily), null);
  assert.equal(routineCovers(daily, '2027-06-01'), true);

  // 2026-12-26 is a Saturday, 2026-12-28 a Monday.
  const weekdays = normalizeRoutine({ ...base, scope: 'weekdays' });
  assert.equal(routineCovers(weekdays, '2026-12-26'), false, 'Saturday has no college');
  assert.equal(routineCovers(weekdays, '2026-12-28'), true);
});

test('routine: it never reaches backwards into a day already lived', () => {
  const routine = normalizeRoutine({ ...base, scope: 'daily' });
  assert.equal(routineCovers(routine, '2026-12-21'), false);
  assert.equal(routineFor(routine, '2026-12-21'), null);
  assert.deepEqual(routineFor(routine, '2026-12-22'), { count: 3, start: '08:00', minutes: 120 });
});

test('routine: every scope the builder offers is understood', () => {
  for (const scope of ROUTINE_SCOPES) {
    const routine = normalizeRoutine({ ...base, scope });
    assert.equal(routine.scope, scope);
    assert.equal(routineCovers(routine, '2026-12-22'), true, scope + ' covers its own first day');
  }
});
