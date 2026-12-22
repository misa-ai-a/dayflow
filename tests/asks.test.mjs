/** The day's questions: three asks, six taps, windows, cooldown, expiry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextAsk, askBudget, budgetLeft, recordAnswer, askQuestion, ASKS_PER_DAY, TAPS_PER_DAY, COOLDOWN_MINUTES } from '../web/js/core/asks.js';

const empty = { date: '2026-12-22', blocks: [] };
const built = { date: '2026-12-22', blocks: [{ id: 'a', kind: 'study', start: 600, end: 660, minutes: 60 }] };

test('asks: a morning with no plan asks for the plan first', () => {
  const ask = nextAsk({ now: 7 * 60, date: '2026-12-22', day: empty, profile: {} });
  assert.equal(ask.key, 'plan');
  assert.equal(ask.taps, 2);
});

test('asks: nothing is asked outside its window', () => {
  const ask = nextAsk({ now: 2 * 60, date: '2026-12-22', day: empty, profile: {} });
  assert.equal(ask, null);
});

test('asks: the budget is three asks and six taps', () => {
  const budget = { date: '2026-12-22', asks: 3, taps: 4, lastAt: null, answers: [] };
  assert.equal(budgetLeft(budget).asks, 0);
  assert.equal(ASKS_PER_DAY, 3);
  assert.equal(TAPS_PER_DAY, 6);
});

test('asks: an answered question is not asked again the same day', () => {
  const budget = { date: '2026-12-22', asks: 1, taps: 2, lastAt: null, answers: [{ kind: 'plan', value: 'yes' }] };
  const ask = nextAsk({ now: 7 * 60, date: '2026-12-22', day: built, profile: {}, prefs: { asks: budget } });
  assert.notEqual(ask && ask.key, 'plan');
});

test('asks: a cooldown keeps the next question quiet', () => {
  const prefs = { asks: { date: '2026-12-22', asks: 1, taps: 1, lastAt: '2026-12-22T11:10:00', answers: [{ kind: 'wake' }] } };
  const ask = nextAsk({ now: 11 * 60 + 30, date: '2026-12-22', day: built, profile: {}, prefs });
  assert.equal(ask, null, 'asked ten minutes ago');
  const later = nextAsk({ now: 11 * 60 + 30 + COOLDOWN_MINUTES, date: '2026-12-22', day: built, profile: {}, prefs });
  assert.ok(later, 'asked again after the cooldown');
});

test('asks: an off day asks nothing', () => {
  const ask = nextAsk({ now: 12 * 60, date: '2026-12-22', day: empty, profile: {}, mode: 'off' });
  assert.equal(ask, null);
});

test('asks: a recovery day keeps only what changes something', () => {
  const ask = nextAsk({ now: 7 * 60, date: '2026-12-22', day: empty, profile: {}, mode: 'recovery' });
  assert.equal(ask.key, 'plan');
});

test('asks: every ask carries its expiry and what is left', () => {
  const ask = nextAsk({ now: 11 * 60, date: '2026-12-22', day: built, profile: {} });
  assert.ok(ask.expiresInMinutes > 0);
  assert.equal(ask.budgetLeft.asks, 3);
});

test('asks: answering spends taps and starts the cooldown', () => {
  const budget = askBudget({}, '2026-12-22');
  const ask = nextAsk({ now: 7 * 60, date: '2026-12-22', day: empty, profile: {} });
  const after = recordAnswer(budget, ask, 'yes', '2026-12-22T07:05:00');
  assert.equal(after.asks, 1);
  assert.equal(after.taps, 2);
  assert.equal(after.lastAt, '2026-12-22T07:05:00');
});

test('asks: the question follows the app language', () => {
  const ask = nextAsk({ now: 7 * 60, date: '2026-12-22', day: empty, profile: {} });
  assert.match(askQuestion(ask, 'en'), /Build today/);
  assert.match(askQuestion(ask, 'hi-Latn'), /plan bana/);
});
