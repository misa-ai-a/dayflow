/** Auto-learn: only from real local evidence, only with the person's yes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { learnProposals, stepFor, proposalQuestion, changedThisWeek, weekKey, MIN_SAMPLES } from '../web/js/core/learn.js';

const day = (date, blocks) => ({ [date]: { date, blocks } });
const block = (id, over = {}) => ({ id, label: 'Study', kind: 'study', minutes: 30, start: 600, end: 630, status: 'unknown', ...over });
const timerAt = (minutes) => ({ startedAt: new Date(2026, 11, 22, Math.floor(minutes / 60), minutes % 60).toISOString() });

function daysWith(entries) {
  const out = {};
  for (const [date, blocks] of entries) out[date] = { date, blocks };
  return out;
}

test('learn: a step is five minutes or a quarter, never a jump', () => {
  assert.equal(stepFor(20), 5);
  assert.equal(stepFor(40), 5);
  assert.equal(stepFor(60), 5);
});

test('learn: nothing is proposed from a single day', () => {
  const days = day('2026-12-22', [block('s1', { status: 'done' })]);
  assert.deepEqual(learnProposals({ days, today: '2026-12-22' }), []);
});

test('learn: five late starts shift the block', () => {
  const dates = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'];
  const days = daysWith(dates.map((d) => [d, [block('s1', { status: 'done', timer: timerAt(640) })]]));
  const proposals = learnProposals({ days, today: '2026-12-22' });
  const shift = proposals.find((p) => p.kind === 'shift-time');
  assert.ok(shift, 'a late block is shifted');
  assert.equal(shift.from, 600);
  assert.ok(shift.to > shift.from);
});

test('learn: four of five skips shorten or drop the block', () => {
  const dates = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'];
  const days = daysWith(dates.map((d, i) => [d, [block('s1', { status: i === 0 ? 'done' : 'skipped' })]]));
  const proposals = learnProposals({ days, today: '2026-12-22' });
  const change = proposals.find((p) => p.kind === 'shorter' || p.kind === 'drop');
  assert.ok(change, 'a skipped block is changed');
});

test('learn: a block done every time can hold a little more, one step', () => {
  const dates = ['2026-12-15', '2026-12-16', '2026-12-17'];
  const days = daysWith(dates.map((d) => [d, [block('s1', { status: 'done' })]]));
  const proposals = learnProposals({ days, today: '2026-12-22' });
  const grow = proposals.find((p) => p.kind === 'longer');
  assert.ok(grow);
  assert.equal(grow.to - grow.from, 5);
});

test('learn: actual time uses the median, not the average', () => {
  const dates = ['2026-12-15', '2026-12-16', '2026-12-17'];
  const days = daysWith(dates.map((d, i) => [d, [block('s1', { status: 'done', actualMinutes: [10, 40, 42][i] })]]));
  const proposals = learnProposals({ days, today: '2026-12-22' });
  const actual = proposals.find((p) => p.reason === 'real-time-differs');
  assert.ok(actual);
  assert.equal(actual.evidence.includes('median 40'), true);
});

test('learn: the question names the change and the reason', () => {
  const dates = ['2026-12-15', '2026-12-16', '2026-12-17'];
  const days = daysWith(dates.map((d) => [d, [block('s1', { status: 'done' })]]));
  const grow = learnProposals({ days, today: '2026-12-22' }).find((p) => p.kind === 'longer');
  const line = proposalQuestion(grow, 'en');
  assert.match(line, /30/);
  assert.match(line, /35/);
  assert.match(line, /100%/);
});

test('learn: one change per block per week', () => {
  const today = '2026-12-22';
  const week = weekKey(today);
  const log = [{ blockId: 's1', week }];
  assert.equal(changedThisWeek({ blockId: 's1' }, log, today), true);
  assert.equal(changedThisWeek({ blockId: 's2' }, log, today), false);
});

test('learn: the minimum sample count is three', () => {
  assert.equal(MIN_SAMPLES, 3);
});
