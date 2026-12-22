/**
 * Habit curves (prompt 12). A habit is a measured count or a limit, separate
 * from any scheduled time budget: a screen-time cap is a measurement, not a
 * block on the calendar.
 *
 * Decision rule over the trailing seven local days of *confirmed* opportunity:
 *   >= 5 successes -> offer one growth step (never past target)
 *   2..4          -> hold
 *   < 2           -> offer one easier step
 * Sparse data (fewer than 5 known opportunities) never moves the target.
 */
import { HABIT_LIBRARY } from '../data/habits.js';
import { addDays, daysBetween } from './time.js';

export const GROWTH_WINDOW_DAYS = 7;
export const GROWTH_SUCCESSES = 5;
export const HOLD_FLOOR = 2;
export const MAX_GROWING = 3;

export function defaultStep(habit) {
  if (Number.isFinite(habit.step) && habit.step > 0) return Math.round(habit.step);
  const span = Math.abs((habit.target ?? habit.start) - habit.start);
  return Math.max(1, Math.ceil(span / 5));
}

/** Normalise one library entry into a tracked habit record. */
export function fromLibrary(entry, index = 0) {
  return {
    id: entry.id || 'habit-' + (entry.label || index).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    label: entry.label,
    name: entry.name || entry.label,
    unit: entry.unit || 'count',
    direction: entry.direction || 'increase',
    start: entry.start ?? 1,
    target: entry.target ?? entry.start ?? 1,
    current: entry.start ?? 1,
    min: entry.min ?? 0,
    max: entry.max ?? Math.max(entry.target ?? 1, entry.start ?? 1) * 3,
    step: defaultStep(entry),
    frequency: entry.frequency || 'daily',
    anchor: entry.anchor || null,
    micro: entry.micro || null,
    baseTarget: entry.baseTarget ?? entry.target ?? entry.start ?? 1,
    minViable: entry.minViable ?? Math.max(1, Math.round((entry.target ?? entry.start ?? 1) / 5)),
    minutesPerUnit: entry.minutesPerUnit ?? null,
    history: [],
    lastChangedAt: null,
    manualHoldUntil: null,
    timeBudgetMinutes: entry.timeBudgetMinutes ?? null,
    accuracyFloor: entry.accuracyFloor ?? null,
    goalId: entry.goalId || null,
    archivedAt: null,
    growing: false,
  };
}

export function createLibraryHabits() {
  return HABIT_LIBRARY.map((entry, i) => fromLibrary(entry, i));
}

/** Validate a custom habit draft. Returns {ok, errors[]}. */
export function validateHabitDraft(draft) {
  const errors = [];
  if (!draft || typeof draft.label !== 'string' || !draft.label.trim()) errors.push('Give the habit a name.');
  if (draft && !['increase', 'decrease', 'maintain'].includes(draft.direction)) errors.push('Choose increase, decrease or maintain.');
  const numeric = ['start', 'target', 'step', 'min', 'max'];
  for (const key of numeric) {
    if (draft && draft[key] != null && (!Number.isFinite(Number(draft[key])) || Number(draft[key]) < 0)) {
      errors.push('"' + key + '" must be a number of 0 or more.');
    }
  }
  if (draft && Number.isFinite(Number(draft.start)) && Number.isFinite(Number(draft.target))) {
    if (draft.direction === 'increase' && Number(draft.target) < Number(draft.start)) errors.push('An increase habit needs a target at or above the start.');
    if (draft.direction === 'decrease' && Number(draft.target) > Number(draft.start)) errors.push('A decrease habit needs a target at or below the start.');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Evaluate a habit curve.
 * @param {object} habit
 * @param {Array<{date:string,status:'done'|'partial'|'skipped'|'unknown',value?:number,accuracy?:number}>} history
 * @param {object} options {today, illness, sleepAdequate, growingCount}
 */
export function evaluateHabit(habit, history, options = {}) {
  const today = options.today;
  if (!today) throw new Error('evaluateHabit needs options.today (a local date key)');
  const from = addDays(today, -(GROWTH_WINDOW_DAYS - 1));
  const inWindow = (history || []).filter((e) => e && e.date >= from && e.date <= today);
  const known = inWindow.filter((e) => e.status && e.status !== 'unknown');
  const successes = known.filter((e) => e.status === 'done').length;
  const partials = known.filter((e) => e.status === 'partial').length;
  const skipped = known.filter((e) => e.status === 'skipped').length;

  const base = {
    habitId: habit.id,
    label: habit.label,
    unit: habit.unit,
    known: known.length,
    successes,
    partials,
    skipped,
    from,
    to: today,
    current: habit.current,
    target: habit.target,
  };

  if (options.illness === true || options.sleepAdequate === false) {
    return { ...base, decision: 'pause', next: habit.current, reason: options.illness ? 'illness' : 'inadequate-sleep' };
  }
  if (known.length < GROWTH_SUCCESSES) {
    return { ...base, decision: 'hold', next: habit.current, reason: 'insufficient-evidence' };
  }
  if (habit.accuracyFloor != null && known.some((e) => Number.isFinite(e.accuracy))) {
    const scored = known.filter((e) => Number.isFinite(e.accuracy));
    const avg = scored.reduce((sum, e) => sum + e.accuracy, 0) / scored.length;
    if (avg < habit.accuracyFloor) {
      return { ...base, decision: 'hold', next: habit.current, reason: 'accuracy-below-floor', accuracy: Math.round(avg * 10) / 10 };
    }
  }
  if (habit.direction === 'maintain') {
    return { ...base, decision: 'hold', next: habit.current, reason: 'maintain' };
  }

  const step = defaultStep(habit);
  if (successes >= GROWTH_SUCCESSES) {
    if (options.growingCount != null && options.growingCount >= MAX_GROWING && !habit.growing) {
      return { ...base, decision: 'hold', next: habit.current, reason: 'growth-slots-full' };
    }
    if (habit.direction === 'increase') {
      if (habit.current >= habit.target) {
        return { ...base, decision: 'at-target', next: habit.current, reason: 'target-reached' };
      }
      const next = Math.min(habit.target, habit.current + step);
      return { ...base, decision: 'grow', next, reason: 'five-or-more-successes', delta: next - habit.current };
    }
    // decrease
    if (habit.current <= habit.target) {
      return { ...base, decision: 'at-target', next: habit.current, reason: 'target-reached' };
    }
    const next = Math.max(habit.target, habit.current - step);
    return { ...base, decision: 'grow', next, reason: 'five-or-more-successes', delta: next - habit.current };
  }
  if (successes >= HOLD_FLOOR) {
    return { ...base, decision: 'hold', next: habit.current, reason: 'two-to-four-successes' };
  }
  // fewer than two successes with enough known opportunities: offer an easier step
  if (habit.direction === 'increase') {
    const next = Math.max(habit.min ?? 0, habit.current - step);
    return { ...base, decision: 'ease', next, reason: 'fewer-than-two-successes' };
  }
  const next = Math.min(habit.max, habit.current + step);
  return { ...base, decision: 'ease', next, reason: 'fewer-than-two-successes' };
}

/** Evaluate a set of habits, enforcing the three-growing-habits ceiling. */
export function evaluateAll(habits, historyByHabit, options = {}) {
  const growingCount = habits.filter((h) => h.growing).length;
  const results = habits.map((h) => evaluateHabit(h, historyByHabit[h.id] || [], { ...options, growingCount }));
  return results;
}

/** Apply an accepted decision to the habit record (never rewrites history). */
export function applyDecision(habit, decision) {
  if (!decision || !['grow', 'ease', 'hold', 'pause', 'at-target'].includes(decision.decision)) {
    throw new Error('Unknown decision');
  }
  return {
    ...habit,
    current: decision.next,
    growing: decision.decision === 'grow',
    lastDecisionAt: decision.to || null,
    lastDecision: decision.decision,
  };
}

/** Log one opportunity. Status is explicit; absence of a row is "unknown". */
export function logOpportunity(events, habitId, date, status, extra = {}) {
  if (!['done', 'partial', 'skipped', 'unknown'].includes(status)) throw new Error('Invalid status: ' + status);
  const existing = events.find((e) => e.habitId === habitId && e.date === date);
  const row = {
    id: existing ? existing.id : 'ev-' + habitId + '-' + date,
    habitId,
    date,
    status,
    value: extra.value ?? null,
    unit: extra.unit ?? null,
    accuracy: extra.accuracy ?? null,
    occurredAt: extra.occurredAt || null,
    recordedAt: extra.recordedAt || new Date().toISOString(),
    source: extra.source || 'manual',
  };
  return events.filter((e) => !(e.habitId === habitId && e.date === date)).concat([row]);
}

/** Screen-time style limit: measured, never a calendar block. */
export function limitProgress(habit, valueToday) {
  if (habit.direction !== 'decrease') throw new Error('limitProgress is for decrease habits');
  return {
    overBy: Math.max(0, valueToday - habit.current),
    remaining: Math.max(0, habit.current - valueToday),
    atLimit: valueToday >= habit.current,
    unit: habit.unit,
  };
}
