/**
 * Preview data, loaded only when the URL carries ?demo=1. It builds a real
 * backup document and runs it through the normal import path, so the app is
 * exercising the same code a user's own backup would - and Settings > Erase
 * everything removes it like any other data.
 */
import { addDays } from './core/time.js';
import { buildStudentDay } from './core/student.js';
import { planDay, RULE_VERSION } from './core/rules.js';
import { createLibraryHabits } from './core/habits.js';
import { pillarForKind } from './core/progress.js';

function dayDoc(date, classCount, statuses) {
  const built = buildStudentDay({ date, classCount });
  const result = planDay({ now: 0, wake: '07:00', bed: '22:00', windows: [{ start: '07:00', end: '22:00' }], tasks: built.tasks, heavy: built.heavy });
  const blocks = result.placed.map((block, index) => ({
    id: block.id,
    label: block.label,
    kind: block.kind,
    start: block.start,
    end: block.end,
    minutes: block.minutes,
    locked: block.locked,
    reason: block.reason,
    status: statuses[index] || 'unknown',
    source: 'plan',
    tier: block.tier,
    occurredAt: statuses[index] && statuses[index] !== 'unknown' ? new Date(date + 'T00:00:00').toISOString() : null,
  }));
  return {
    date,
    revision: 2,
    input: { date, wake: '07:00', bed: '22:00', from: '07:00', until: '22:00', classes: classCount, mode: 'normal' },
    blocks,
    unplaced: result.unplaced,
    conflicts: result.conflicts,
    changes: result.changes,
    reason: built.variant.label + ' \u00b7 ' + blocks.length + ' placed',
    ruleVersion: RULE_VERSION,
    planRevision: 1,
    updatedAt: new Date().toISOString(),
  };
}

function statusesFor(total, done, partial, skipped) {
  const out = [];
  for (let i = 0; i < total; i += 1) {
    if (i < done) out.push('done');
    else if (i < done + partial) out.push('partial');
    else if (i < done + partial + skipped) out.push('skipped');
    else out.push('unknown');
  }
  return out;
}

export async function seedDemo(app, options = {}) {
  const today = app.state.today;
  // QA can ask for a longer history (demo=1&demoDays=90) so performance work
  // runs against a realistic 60-90 day dataset instead of six days.
  const historyDays = Math.max(7, Math.min(400, Number(options.days) || 7));
  const habits = createLibraryHabits().filter((h) => ['Reading', 'Walking', 'Recall', 'Screen limit'].includes(h.label));
  const days = [];
  const events = [];

  const todayPlan = dayDoc(today, 2, statusesFor(9, 3, 0, 0));
  days.push(todayPlan);
  for (const block of todayPlan.blocks) {
    if (block.status === 'unknown') continue;
    events.push({ id: 'ev:' + today + ':' + block.id, date: today, taskKey: block.id, label: block.label, pillar: pillarForKind(block.kind), status: block.status, occurredAt: block.occurredAt, recordedAt: new Date().toISOString(), source: 'manual' });
  }

  const history = [
    { offset: -1, classes: 2, done: 6, partial: 1, skipped: 1 },
    { offset: -2, classes: 3, done: 8, partial: 1, skipped: 0 },
    { offset: -3, classes: 2, done: 5, partial: 0, skipped: 2 },
    { offset: -4, classes: 4, done: 7, partial: 2, skipped: 1 },
    { offset: -6, classes: 1, done: 4, partial: 0, skipped: 0 },
  ];
  for (const row of history) {
    const date = addDays(today, row.offset);
    const plan = dayDoc(date, row.classes, []);
    const statuses = statusesFor(plan.blocks.length, row.done, row.partial, row.skipped);
    plan.blocks.forEach((block, index) => {
      const status = statuses[index];
      block.status = status;
      if (status === 'unknown') return;
      events.push({ id: 'ev:' + date + ':' + block.id, date, taskKey: block.id, label: block.label, pillar: pillarForKind(block.kind), status, occurredAt: null, recordedAt: new Date().toISOString(), source: 'manual' });
    });
    days.push(plan);
    events.push({ id: 'ev:sleep:' + date, date, taskKey: 'sleep', label: 'Sleep', pillar: 'sleep', kind: 'sleep', status: 'done', value: row.offset === -6 ? 430 : 545, recordedAt: new Date().toISOString() });
  }

  // Older days for a long-history dataset: same shapes, deterministic, so the
  // charts and aggregates see a realistic 90-day spread.
  const olderPattern = [
    { done: 6, partial: 1, skipped: 1, classes: 2 },
    { done: 8, partial: 1, skipped: 0, classes: 3 },
    { done: 5, partial: 0, skipped: 2, classes: 2 },
    { done: 7, partial: 2, skipped: 1, classes: 4 },
    { done: 9, partial: 0, skipped: 0, classes: 1 },
    { done: 4, partial: 1, skipped: 1, classes: 0 },
  ];
  for (let i = 0; i < historyDays - 7; i += 1) {
    const date = addDays(today, -(7 + i));
    const row = olderPattern[i % olderPattern.length];
    const plan = dayDoc(date, row.classes, []);
    const statuses = statusesFor(plan.blocks.length, Math.min(row.done, plan.blocks.length), row.partial, row.skipped);
    plan.blocks.forEach((block, index) => {
      const status = statuses[index];
      block.status = status;
      if (status === 'unknown') return;
      events.push({ id: 'ev:' + date + ':' + block.id, date, taskKey: block.id, label: block.label, pillar: pillarForKind(block.kind), status, occurredAt: null, recordedAt: new Date().toISOString(), source: 'manual' });
    });
    days.push(plan);
    events.push({ id: 'ev:sleep:' + date, date, taskKey: 'sleep', label: 'Sleep', pillar: 'sleep', kind: 'sleep', status: 'done', value: 480 + (i % 5) * 25, recordedAt: new Date().toISOString() });
    for (const habit of habits) {
      const status = i % 7 === 3 ? 'skipped' : 'done';
      events.push({
        id: 'ev-' + habit.id + '-' + date, habitId: habit.id, date, taskKey: habit.id, label: habit.label,
        pillar: habit.label === 'Screen limit' ? 'regulation' : habit.label === 'Walking' ? 'movement' : 'learning',
        status, value: status === 'done' ? habit.current : null, unit: habit.unit, recordedAt: new Date().toISOString(), source: 'manual',
      });
    }
  }

  for (let i = 1; i <= 6; i += 1) {
    const date = addDays(today, -i);
    for (const habit of habits) {
      const status = i <= 4 ? 'done' : 'skipped';
      events.push({
        id: 'ev-' + habit.id + '-' + date, habitId: habit.id, date, taskKey: habit.id, label: habit.label,
        pillar: habit.label === 'Screen limit' ? 'regulation' : habit.label === 'Walking' ? 'movement' : 'learning',
        status, value: status === 'done' ? habit.current : null, unit: habit.unit, recordedAt: new Date().toISOString(), source: 'manual',
      });
    }
  }

  const samples = [[0, 10, 8], [-1, 10, 9], [-2, 10, 7], [-1, 16, 4], [0, 16, 5]].map(([offset, hour, energy]) => ({
    id: 'sample-' + addDays(today, offset) + '-' + (hour * 60 + 15),
    date: addDays(today, offset),
    minutes: hour * 60 + 15,
    energy,
    at: new Date().toISOString(),
  }));

  const doc = {
    format: 'dayflow-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    zone: 'Asia/Kolkata',
    collections: {
      profile: [{
        roles: ['student'], wake: '07:00', bed: '22:00', sleepNeed: 540, effort: 'balanced',
        startDate: addDays(today, -9), locale: 'en', teen: true, onboardingDone: true,
        wakeConsent: true, createdAt: new Date().toISOString(),
      }],
      preferences: [{ theme: 'dark', surface: 'glass', density: 'comfortable', locale: 'en',
        tracking: { energy: true, journal: true, mood: true, movement: true, food: false, water: false, screen: false } }],
      goals: [
        { id: 'goal-board', title: 'Maharashtra Board', weight: 70, state: 'active', createdAt: new Date().toISOString() },
        { id: 'goal-cet', title: 'MHT-CET', weight: 20, state: 'active', createdAt: new Date().toISOString() },
        { id: 'goal-fit', title: 'Fitness', weight: 10, state: 'active', createdAt: new Date().toISOString() },
      ],
      days,
      events,
      habits,
      journal: [{
        date: addDays(today, -1),
        fields: { best: 'Finished the physics DPP without opening the phone.', improve: 'Started the second class 10 minutes late.', tomorrow: 'Recall before lunch, not after.', mood: 'steady' },
        updatedAt: new Date().toISOString(),
      }],
      samples,
    },
  };

  await app.importBackup(JSON.stringify(doc), 'replace');
  app.state.toast = null;
  app.state.today = today;
  app.state.selectedDate = today;
  return true;
}
