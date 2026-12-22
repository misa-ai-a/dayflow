import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOALS, STUDY_FOCUS, normalizeIntent, isEmptyIntent, primaryGoal, homeOrder,
  suggestedHabits, planSeeds, goalTitles, describeIntent,
} from '../web/js/core/intent.js';
import { buildDayForRoles } from '../web/js/core/days.js';
import { JOURNAL_PROMPTS, JOURNAL_MOODS, journalHistory, promptText } from '../web/js/ui/journal.js';
import { t } from '../web/js/core/i18n.js';
import { planTarget } from '../web/js/core/time.js';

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

test('setup hands over to the plan builder, and late at night it is tomorrow', () => {
  // A fresh install at 06:52 still has today ahead of it.
  assert.deepEqual(planTarget('2026-12-22', '07:00', '22:00', 6 * 60 + 52), { date: '2026-12-22', late: false, wake: '07:00' });
  // 21:00 is inside the wind-down of a 22:00 bedtime: today is gone.
  assert.deepEqual(planTarget('2026-12-22', '07:00', '22:00', 21 * 60 + 5), { date: '2026-12-23', late: true, wake: '07:00' });
  // The month rolls over without a special case.
  assert.equal(planTarget('2026-12-31', '07:00', '22:00', 22 * 60 + 40).date, '2027-01-01');
  // Early morning is never "late".
  assert.equal(planTarget('2026-12-22', '07:00', '22:00', 4 * 60).late, false);
});

test('a late start re-anchors the day instead of keeping the morning', async () => {
  const { buildStudentDay } = await import('../web/js/core/student.js');
  const { planDay } = await import('../web/js/core/rules.js');
  const tasks = buildStudentDay({ classes: 0 }).tasks;
  const run = (now) => planDay({ now, wake: '07:00', bed: '22:00', tasks, mode: 'normal' });

  // 11:00: nothing before now, movement still first, lunch still lunch.
  const eleven = run(11 * 60);
  assert.ok(eleven.placed.every((b) => b.start >= 11 * 60), 'no block in the past');
  assert.equal(eleven.placed[0].kind, 'movement');
  assert.ok(eleven.placed.some((b) => b.label === 'Lunch'), 'lunch still ahead at 11:00');
  assert.ok(eleven.placed.every((b) => b.end <= 22 * 60), 'nothing after bedtime');

  // 15:00: the lunch window has gone, so lunch is gone, not moved to four.
  const three = run(15 * 60);
  assert.ok(three.placed.every((b) => b.start >= 15 * 60));
  assert.ok(!three.placed.some((b) => b.label === 'Lunch'), 'no lunch at 4pm');
  assert.ok(three.placed.some((b) => b.label === 'Dinner'), 'dinner is still ahead');

  // 21:00: the evening is nearly gone, so almost nothing is promised. Dinner is
  // the exception the person asked for: a meal is never dropped, it is placed
  // late and says so on its own row.
  const nine = run(21 * 60);
  assert.ok(nine.placed.every((b) => b.start >= 21 * 60));
  // Nothing that needs thinking starts in the last hour before bed: at 21:00
  // only the meal is left, and it says it is late.
  assert.deepEqual(nine.placed.map((b) => b.label), ['Dinner'], 'a late night holds the meal and nothing else');
  assert.equal(nine.placed[0].late, true);
  assert.ok(!nine.placed.some((b) => b.label === 'Lunch'), 'no lunch at night');
});
