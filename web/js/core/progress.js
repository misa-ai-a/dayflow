/**
 * Progress reporting (prompt 16). Actual logs only - planned minutes are never
 * counted as done. Completion = done / known eligible outcomes; coverage and
 * partial are reported separately, and a missing denominator is "no data",
 * never 0%.
 */
import { addDays, daysBetween, weekdayOf } from './time.js';

export const PILLAR_LEVELS = [
  { at: 0, name: 'Starter' },
  { at: 7, name: 'Builder' },
  { at: 21, name: 'Pro' },
  { at: 30, name: 'Elite' },
];

export const PILLARS = [
  { key: 'sleep', label: 'Sleep' },
  { key: 'morning', label: 'Morning' },
  { key: 'focus', label: 'Focus' },
  { key: 'movement', label: 'Movement' },
  { key: 'learning', label: 'Learning' },
  { key: 'reflection', label: 'Reflection' },
  { key: 'planning', label: 'Planning' },
  { key: 'regulation', label: 'Emotional regulation' },
];

/** Which of the eight pillars a scheduled block feeds, by kind. */
export const PILLAR_BY_KIND = Object.freeze({
  class: 'learning', dpp: 'learning', recall: 'learning', revision: 'learning', essential: 'focus',
  movement: 'movement', meal: 'morning', rest: 'regulation', recovery: 'regulation',
  optional: 'regulation', sleep: 'sleep', plan: 'planning', journal: 'reflection',
});

export function pillarForKind(kind) {
  return PILLAR_BY_KIND[kind] || null;
}

/**
 * Summarise one day.
 * @param {{date:string, blocks:Array<{id:string,kind:string,status?:string}>, events?:Array}} day
 */
export function daySummary(day) {
  const all = (day && day.blocks) || [];
  // A locked block (a class, a shift) cannot be checked off, so it never sits in
  // the denominator: a day with two classes could otherwise never reach 100%.
  const blocks = all.filter((b) => !b.locked && b.source !== 'lock');
  const known = blocks.filter((b) => b.status === 'done' || b.status === 'partial' || b.status === 'skipped');
  const done = blocks.filter((b) => b.status === 'done').length;
  const partial = blocks.filter((b) => b.status === 'partial').length;
  const skipped = blocks.filter((b) => b.status === 'skipped').length;
  const unknown = blocks.filter((b) => !b.status || b.status === 'unknown').length;
  return {
    date: day && day.date,
    eligible: blocks.length,
    locked: all.length - blocks.length,
    known: known.length,
    done,
    partial,
    skipped,
    unknown,
    completion: known.length ? done / known.length : null,
    coverage: blocks.length ? known.length / blocks.length : null,
  };
}

/** Aggregate a date range (inclusive). Days with no blocks are excluded from denominators. */
export function periodSummary(days, from, to) {
  const inRange = (days || []).filter((d) => d && d.date >= from && d.date <= to);
  const totals = { eligible: 0, known: 0, done: 0, partial: 0, skipped: 0, unknown: 0, days: inRange.length };
  for (const d of inRange) {
    const s = daySummary(d);
    totals.eligible += s.eligible;
    totals.known += s.known;
    totals.done += s.done;
    totals.partial += s.partial;
    totals.skipped += s.skipped;
    totals.unknown += s.unknown;
  }
  return {
    from,
    to,
    days: totals.days,
    eligible: totals.eligible,
    known: totals.known,
    done: totals.done,
    partial: totals.partial,
    skipped: totals.skipped,
    unknown: totals.unknown,
    completion: totals.known ? totals.done / totals.known : null,
    partialRate: totals.known ? totals.partial / totals.known : null,
    coverage: totals.eligible ? totals.known / totals.eligible : null,
    status: totals.known ? 'ok' : 'no-data',
  };
}

/** Day / 7-day / 30-day / calendar month windows for a given day. */
export function reportWindows(today) {
  const monthStart = today.slice(0, 8) + '01';
  return {
    day: { from: today, to: today, label: 'Today' },
    week: { from: addDays(today, -6), to: today, label: 'Last 7 days' },
    month30: { from: addDays(today, -29), to: today, label: 'Last 30 days' },
    calendarMonth: { from: monthStart, to: today, label: 'This month' },
  };
}

/**
 * Grace days: two explicit misses per local week stop counting against
 * consistency, without touching the raw completion numbers.
 */
export function graceDays(events, today) {
  const weekStart = addDays(today, -((weekdayOf(today) + 6) % 7));
  const misses = (events || []).filter((e) => e.status === 'skipped' && e.date >= weekStart && e.date <= today);
  return {
    weekStart,
    used: Math.min(2, misses.length),
    available: Math.max(0, 2 - misses.length),
    raw: misses.length,
  };
}

/**
 * Pillar level from confirmed successes. Recovery must be adequate before a
 * level is granted; unknowns never subtract.
 */
export function pillarLevel(successes, options = {}) {
  const count = Math.max(0, Math.floor(successes || 0));
  let level = PILLAR_LEVELS[0];
  for (const step of PILLAR_LEVELS) if (count >= step.at) level = step;
  const next = PILLAR_LEVELS.find((s) => s.at > count) || null;
  const blocked = options.recoveryAdequate === false && count >= 7;
  return {
    successes: count,
    level: blocked ? 'Builder' : level.name,
    nextLevel: next ? next.name : null,
    toNext: next ? next.at - count : 0,
    blockedForRecovery: blocked,
  };
}

/** Streak of days with at least one known outcome and no unexcused skip. */
export function streak(days, today) {
  let count = 0;
  let cursor = today;
  const byDate = new Map((days || []).map((d) => [d.date, d]));
  for (let i = 0; i < 400; i += 1) {
    const day = byDate.get(cursor);
    if (!day) break; // unknown breaks nothing, but ends the counted run
    const s = daySummary(day);
    if (s.known === 0) break;
    if (s.skipped > 2) break;
    count += 1;
    cursor = addDays(cursor, -1);
  }
  return count;
}

/**
 * Activity totals from confirmed events: focus and movement minutes, mood and
 * energy averages, and how many days had a logged meal. Planned minutes are
 * never counted - only what was marked done or partly done.
 */
export function activitySummary(events, from, to) {
  const rows = (events || []).filter((e) => e && e.date >= from && e.date <= to && (e.status === 'done' || e.status === 'partial'));
  const minutes = (row) => (Number.isFinite(row.minutes) ? row.minutes : 0);
  const focus = rows.filter((e) => e.kind === 'essential' || e.kind === 'class' || e.kind === 'dpp' || e.pillar === 'focus');
  const movement = rows.filter((e) => e.kind === 'movement' || e.pillar === 'movement');
  const meals = new Set(rows.filter((e) => e.kind === 'meal').map((e) => e.date));
  const mood = rows.filter((e) => Number.isFinite(e.mood));
  const energy = rows.filter((e) => Number.isFinite(e.energy));
  const avg = (list) => (list.length ? Math.round((list.reduce((s, r) => s + r.value, 0) / list.length) * 10) / 10 : null);
  return {
    status: rows.length ? 'ok' : 'no-data',
    focusMinutes: focus.reduce((s, e) => s + minutes(e), 0),
    movementMinutes: movement.reduce((s, e) => s + minutes(e), 0),
    mealDays: meals.size,
    moodAverage: avg(mood),
    energyAverage: avg(energy),
    known: rows.length,
  };
}

/** Sleep vs target, from confirmed logs only. */
export function sleepReport(nights, need) {
  const known = (nights || []).filter((n) => Number.isFinite(n.minutes));
  if (!known.length) return { status: 'no-data', averageMinutes: null, targetMinutes: need, adequateNights: 0, nights: 0 };
  const total = known.reduce((s, n) => s + n.minutes, 0);
  return {
    status: 'ok',
    nights: known.length,
    averageMinutes: Math.round(total / known.length),
    targetMinutes: need,
    adequateNights: known.filter((n) => n.minutes >= need - 30).length,
  };
}

/** Accessible table alternative: rows a screen reader can read in order. */
export function asTable(rows, columns) {
  return {
    head: columns.map((c) => c.label),
    rows: rows.map((r) => columns.map((c) => (typeof c.get === 'function' ? c.get(r) : r[c.key]))),
  };
}

export function spanDays(from, to) {
  return daysBetween(from, to) + 1;
}
