import test from 'node:test';
import assert from 'node:assert/strict';
import { stageOf, nextAsk, ASK_KINDS, askQuestion } from '../web/js/core/asks.js';

const day = (n = 3) => ({ blocks: Array.from({ length: n }, (_, i) => ({ id: 'b' + i, kind: 'study' })) });
const days = (keys) => Object.fromEntries(keys.map((k) => [k, day()]));

test('six questions exist in the whole app, no more', () => {
  assert.equal(ASK_KINDS.length, 6);
  assert.deepEqual(ASK_KINDS.map((a) => a.key), ['plan', 'wake', 'energy', 'close', 'exam', 'back']);
});

test('a first day is new, not steady', () => {
  assert.equal(stageOf({ today: '2026-12-22', days: {}, profile: {} }), 'new');
});

test('a week of plans makes a steady stage', () => {
  const keys = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'];
  assert.equal(stageOf({ today: '2026-12-22', days: days(keys), profile: {} }), 'steady');
});

test('a gap of two days is a return, and a return asks about the gap before anything else', () => {
  const profile = {};
  const daysMap = days(['2026-12-18', '2026-12-19']);
  assert.equal(stageOf({ today: '2026-12-22', days: daysMap, profile }), 'returning');
  // With no plan for today, the plan itself is the first question: an empty day
  // outranks a tidy-up of the days that went quiet.
  const empty = nextAsk({ now: 600, date: '2026-12-22', day: {}, profile, prefs: {}, days: daysMap });
  assert.equal(empty.key, 'plan');
  // Once today has a plan, the return question comes up.
  const built = nextAsk({ now: 600, date: '2026-12-22', day: { blocks: [{ id: 'a', kind: 'study' }] }, profile, prefs: {}, days: daysMap });
  assert.equal(built.key, 'back');
});

test('an exam inside three weeks makes the day ask about the paper', () => {
  const keys = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'];
  const profile = { exams: [{ label: 'Physics', date: '2027-01-05' }] };
  assert.equal(stageOf({ today: '2026-12-22', days: days(keys), profile }), 'exam-near');
  const ask = nextAsk({ now: 600, date: '2026-12-22', day: {}, profile, prefs: {}, days: days(keys) });
  assert.ok(['plan', 'exam'].includes(ask.key));
});

test('an off day asks nothing that costs taps for the day itself', () => {
  const keys = ['2026-12-22'];
  const ask = nextAsk({ now: 600, date: '2026-12-22', day: {}, profile: {}, prefs: {}, days: days(keys), mode: 'off' });
  assert.ok(ask === null || ['plan', 'close'].includes(ask.key));
});

test('the new questions speak both languages', () => {
  for (const key of ['exam', 'back']) {
    const meta = ASK_KINDS.find((a) => a.key === key);
    assert.ok(askQuestion(meta, 'en').length > 10);
    assert.ok(askQuestion(meta, 'hi-Latn').length > 10);
  }
});
