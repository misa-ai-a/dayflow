import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestedView } from '../web/js/core/smart-entry.js';

const at = (hour, minute = 0) => new Date(2026, 11, 22, hour, minute, 0);

const state = (over = {}) => ({
  today: '2026-12-22',
  prefs: {},
  habits: [{ id: 'h1', label: 'Reading' }],
  events: [],
  journal: {},
  days: {
    '2026-12-22': { blocks: [
      { id: 'b1', label: 'Class 1', startLabel: '12:15', status: 'unknown' },
      { id: 'b2', label: 'Lunch', startLabel: '14:45', status: 'unknown' },
    ] },
  },
  ...over,
});

test('morning opens today, midday opens the plan', () => {
  assert.equal(suggestedView({ state: state(), now: at(7) }), 'home');
  assert.equal(suggestedView({ state: state(), now: at(13) }), 'plan');
});

test('evening and night open the journal', () => {
  assert.equal(suggestedView({ state: state(), now: at(18) }), 'journal');
  assert.equal(suggestedView({ state: state(), now: at(22) }), 'journal');
});

test('a block starting within half an hour wins over the hour', () => {
  assert.equal(suggestedView({ state: state(), now: at(12, 5) }), 'home');
});

test('a habit still open in the late afternoon points at Aadat', () => {
  const s = state({ days: { '2026-12-22': { blocks: [] } } });
  assert.equal(suggestedView({ state: s, now: at(16, 30) }), 'habits');
});

test('a hand-picked tab is never overridden', () => {
  assert.equal(suggestedView({ state: state(), now: at(13), explicit: true }), null);
});

test('coming back within two hours returns to the same tab', () => {
  const now = at(13);
  const recent = new Date(now.getTime() - 20 * 60000).toISOString();
  assert.equal(suggestedView({ state: state(), now, lastView: 'progress', lastSeenAt: recent }), 'progress');
  const old = new Date(now.getTime() - 5 * 60 * 60000).toISOString();
  assert.equal(suggestedView({ state: state(), now, lastView: 'progress', lastSeenAt: old }), 'plan');
});

test('an empty plan still opens a real tab', () => {
  const s = state({ days: {}, habits: [] });
  for (const hour of [3, 7, 13, 18, 23]) {
    const view = suggestedView({ state: s, now: at(hour) });
    assert.ok(['home', 'plan', 'journal', 'habits', 'progress'].includes(view), 'real tab at ' + hour + ': ' + view);
  }
});
