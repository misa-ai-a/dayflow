import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOALS, STUDY_FOCUS, normalizeIntent, isEmptyIntent, primaryGoal, homeOrder,
  suggestedHabits, planSeeds, goalTitles, describeIntent,
} from '../web/js/core/intent.js';
import { buildDayForRoles } from '../web/js/core/days.js';
import { JOURNAL_PROMPTS, JOURNAL_MOODS, journalHistory, promptText } from '../web/js/ui/journal.js';
import { t } from '../web/js/core/i18n.js';

test('intent: unknown answers are dropped and duplicates collapse in canonical order', () => {
  const intent = normalizeIntent({ goals: ['sleep', 'study', 'study', 'nope'], studyFocus: 'entrance' });
  assert.deepEqual(intent.goals, ['study', 'sleep']);
  assert.equal(intent.studyFocus, 'entrance');
  assert.equal(intent.version, 1);
});

test('intent: a study focus without study is discarded', () => {
  const intent = normalizeIntent({ goals: ['fitness'], studyFocus: 'entrance' });
  assert.equal(intent.studyFocus, null);
});

test('intent: empty and malformed input is an empty answer, not a crash', () => {
  assert.equal(isEmptyIntent(null), true);
  assert.equal(isEmptyIntent({}), true);
  assert.equal(isEmptyIntent({ goals: ['bogus'] }), true);
  assert.deepEqual(normalizeIntent('nonsense').goals, []);
});

test('intent: "everything" never becomes the leading goal', () => {
  assert.equal(primaryGoal({ goals: ['everything'] }), null);
  assert.equal(primaryGoal({ goals: ['everything', 'habits'] }), 'habits');
  assert.deepEqual(homeOrder({ goals: ['everything'] }), ['priorities', 'checkin']);
});

test('intent: the answer reorders Home, and habits lead for a habits answer', () => {
  assert.deepEqual(homeOrder({ goals: ['study'] }), ['goal', 'priorities', 'checkin']);
  assert.deepEqual(homeOrder({ goals: ['habits'] }), ['goal', 'checkin', 'priorities']);
  assert.deepEqual(homeOrder(null), ['priorities', 'checkin']);
});

test('intent: suggested habits follow the goals, capped at four, with a sane default', () => {
  assert.deepEqual(suggestedHabits({ goals: ['study'] }), ['Recall', 'Reading', 'Focus', 'Plan']);
  assert.deepEqual(suggestedHabits({ goals: ['sleep'] }), ['Journal', 'Screen limit', 'Mindfulness']);
  assert.equal(suggestedHabits({ goals: ['study', 'habits'] }).length, 4);
  assert.deepEqual(suggestedHabits(null), ['Reading', 'Walking', 'Recall']);
});

test('intent: every goal maps to habits, and every specific goal to a plan seed', () => {
  for (const goal of GOALS.map((g) => g.key)) {
    assert.ok(suggestedHabits({ goals: [goal] }).length > 0, 'habits for ' + goal);
    // "Everything" adds no task of its own: the role template is the plan.
    if (goal === 'everything') continue;
    assert.ok(planSeeds({ goals: [goal] }).length > 0, 'plan seed for ' + goal);
  }
});

test('intent: the first plan gains the seed once, never twice', () => {
  const plain = buildDayForRoles(['working'], { classes: null });
  const seeded = buildDayForRoles(['working'], { classes: null, intent: { goals: ['study'] } });
  assert.equal(seeded.tasks.filter((task) => task.label === 'Recall').length, 1);
  assert.ok(seeded.tasks.length >= plain.tasks.length);
  const twice = buildDayForRoles(['working'], { classes: null, intent: { goals: ['study', 'study'] } });
  assert.equal(twice.tasks.filter((task) => task.label === 'Recall').length, 1);
});

test('intent: no answer leaves the plan untouched', () => {
  const plain = buildDayForRoles(['working'], { classes: null });
  const none = buildDayForRoles(['working'], { classes: null, intent: null });
  assert.equal(none.tasks.length, plain.tasks.length);
});

test('intent: goal names come from the answers, and only real ones', () => {
  assert.deepEqual(goalTitles({ goals: ['study'], studyFocus: 'entrance' }), ['Entrance exam']);
  assert.deepEqual(goalTitles({ goals: ['study'] }), ['Study']);
  assert.deepEqual(goalTitles({ goals: ['everything'] }), []);
  assert.deepEqual(goalTitles({ goals: ['fitness', 'sleep'] }), ['Fitness', 'Sleep']);
  // The same answers in Hinglish, because the language is a choice in Settings.
  assert.deepEqual(goalTitles({ goals: ['study'] }, 'hi-Latn'), ['Padhai']);
  assert.deepEqual(goalTitles({ goals: ['fitness', 'sleep'] }, 'hi-Latn'), ['Fitness', 'Neend']);
});

test('intent: the confirm screen says what changes, in plain words', () => {
  const described = describeIntent({ goals: ['study'], studyFocus: 'school' });
  assert.match(described.head, /Study leads the screen/);
  assert.match(described.habits, /Recall/);
  assert.match(described.plan, /Recall/);
  const hinglish = describeIntent({ goals: ['study'], studyFocus: 'school' }, 'hi-Latn');
  assert.match(hinglish.head, /Padhai .*lead karega/);
});

test('journal: the three prompts are the ones asked for, plus a mood', () => {
  assert.deepEqual(JOURNAL_PROMPTS.map((p) => p.key), ['best', 'improve', 'tomorrow']);
  for (const prompt of JOURNAL_PROMPTS) {
    for (const locale of ['en', 'hi-Latn']) {
      assert.ok(promptText(prompt.key, 'question', (key) => t(locale, key)).endsWith('?'), 'a question, not a label');
      assert.ok(promptText(prompt.key, 'hint', (key) => t(locale, key)).length > 0);
      assert.ok(promptText(prompt.key, 'chip', (key) => t(locale, key)).length > 0);
    }
  }
  assert.ok(JOURNAL_MOODS.length >= 4);
});

test('journal: history is newest first and skips empty records', () => {
  const state = { journal: { '2026-12-19': { date: '2026-12-19' }, '2026-12-21': { date: '2026-12-21' }, bad: null } };
  assert.deepEqual(journalHistory(state).map((e) => e.date), ['2026-12-21', '2026-12-19']);
  assert.deepEqual(journalHistory({}), []);
});

test('journal: study focus options all name a goal', () => {
  for (const focus of STUDY_FOCUS) assert.ok(focus.goal && focus.label);
});
