/**
 * One progress line per tracked thing. A metric only exists when the app has
 * real input for it: no input, no row, because a progress bar for something
 * nobody records is a lie. Every value is either measured or "not logged" -
 * a missing day is never counted as zero.
 */
import { addDays, humanDuration } from './time.js';

const STUDY = /recall|revision|study|practice|class|homework|exam|lecture|school/i;
const FOCUS = /focus|deep work|work block|client/i;
const MOVE = /walk|run|train|gym|move|yoga|stretch/i;

const isDone = (block) => block && block.status === 'done';
const minutesOf = (block) => Math.max(0, (block.end || 0) - (block.start || 0));

function blocksOf(day) {
  return (day && day.blocks) || [];
}

/** Minutes done and minutes planned for a block matcher on one date. */
function blockMinutes(state, date, matcher, kinds) {
  const blocks = blocksOf(state.days[date]);
  const matching = blocks.filter((b) => matcher.test(b.label || '') || (kinds && kinds.includes(b.kind)));
  const done = matching.filter(isDone).reduce((sum, b) => sum + minutesOf(b), 0);
  const planned = matching.reduce((sum, b) => sum + minutesOf(b), 0);
  return { done, planned, logged: matching.some((b) => b.status && b.status !== 'unknown') };
}

/**
 * Events are read through one index per state revision. Scanning the whole
 * event list once per day per metric is what made the tab take a second on a
 * phone: 90 days x 6 metrics x every event.
 */
let eventIdx = { state: null, rev: null, sleep: new Map(), water: new Map(), food: new Map(), habitDone: new Map(), habitStatus: new Map(), habitValue: new Map(), activeHabits: 0 };

function eventIndex(state) {
  if (eventIdx.state === state && eventIdx.rev === state.rev) return eventIdx;
  const active = (state.habits || []).filter((habit) => !habit.pausedAt && !habit.archivedAt);
  const activeIds = new Set(active.map((habit) => habit.id));
  const sleep = new Map();
  const water = new Map();
  const food = new Map();
  const habitDone = new Map();
  const habitStatus = new Map();
  const habitValue = new Map();
  for (const event of state.events || []) {
    if (!event || !event.date) continue;
    if (event.kind === 'sleep' && Number.isFinite(event.value)) sleep.set(event.date, Number(event.value));
    if (event.kind === 'water') water.set(event.date, Number(event.value) || 0);
    if (event.kind === 'food') food.set(event.date, (food.get(event.date) || 0) + 1);
    if (event.habitId && activeIds.has(event.habitId)) {
      if (event.status === 'done') habitDone.set(event.date, (habitDone.get(event.date) || 0) + 1);
      if (!habitStatus.has(event.date)) habitStatus.set(event.date, new Map());
      habitStatus.get(event.date).set(event.habitId, event.status);
      if (Number.isFinite(Number(event.value))) {
        if (!habitValue.has(event.date)) habitValue.set(event.date, new Map());
        habitValue.get(event.date).set(event.habitId, Number(event.value));
      }
    }
  }
  eventIdx = { state, rev: state.rev, sleep, water, food, habitDone, habitStatus, habitValue, activeHabits: active.length };
  return eventIdx;
}

/**
 * Walking and Movement measure the same thing. One of them has to own the
 * number, so Movement does: minutes from a done walk/move block when there is
 * one, otherwise the minutes the person logged on the walking habit. Steps
 * stay their own count on their own row - a step is not a minute.
 */
export function linkedMovementHabit(state) {
  return (state.habits || []).find((habit) => !habit.archivedAt
    && (habit.unit || '') === 'min' && /walk|move/i.test(habit.label || '')) || null;
}

export function movementFor(state, date) {
  const blocks = blockMinutes(state, date, MOVE, ['movement']);
  const habit = linkedMovementHabit(state);
  const habitMinutes = habit ? (eventIndex(state).habitValue.get(date) || new Map()).get(habit.id) : null;
  const habitTarget = habit ? Math.max(1, Number(habit.target || 0)) || null : null;
  const planned = blocks.planned || habitTarget || null;
  if (blocks.done > 0) return { minutes: blocks.done, source: 'blocks', planned, logged: true };
  if (habitMinutes != null) return { minutes: habitMinutes, source: 'habit', planned, logged: true };
  return { minutes: null, source: null, planned, logged: blocks.logged };
}

function sleepMinutes(state, date) {
  const value = eventIndex(state).sleep.get(date);
  return value == null ? null : value;
}

function journalDone(state, date) {
  const entry = (state.journal || {})[date];
  if (!entry) return null;
  const filled = Object.keys(entry).some((key) => typeof entry[key] === 'string' && entry[key].trim() !== '');
  return filled ? 1 : null;
}

function habitsDone(state, date) {
  const index = eventIndex(state);
  if (!index.activeHabits) return null;
  const linked = linkedMovementHabit(state);
  const movedByBlock = linked ? blockMinutes(state, date, MOVE, ['movement']).done > 0 : false;
  let done = index.habitDone.get(date) || 0;
  // A walk done as a block already satisfies the walking habit: the person
  // does not have to log the same walk a second time.
  if (linked && movedByBlock) {
    const status = (index.habitStatus.get(date) || new Map()).get(linked.id);
    if (status !== 'done') done += 1;
  }
  return { done, total: index.activeHabits };
}

/**
 * The metrics this device can honestly show, in the order they matter.
 * `target` is a per-day target in the same unit as `value`.
 */
export function metricDefs(state) {
  return memo(state, 'defs', () => buildMetricDefs(state));
}
function buildMetricDefs(state) {
  const detail = state.profile.goalDetail || {};
  const studyTarget = Number(detail.studyHours) ? Number(detail.studyHours) * 60 : null;
  const focusTarget = Number(detail.focusLength) || null;
  const hasStudyBlocks = Object.keys(state.days || {}).some((date) => blocksOf(state.days[date]).some((b) => STUDY.test(b.label || '') || b.kind === 'class'));
  const hasFocusBlocks = Object.keys(state.days || {}).some((date) => blocksOf(state.days[date]).some((b) => FOCUS.test(b.label || '')));
  const hasMoveBlocks = Object.keys(state.days || {}).some((date) => blocksOf(state.days[date]).some((b) => MOVE.test(b.label || '') || b.kind === 'movement'));
  const hasWalkHabit = Boolean(linkedMovementHabit(state));
  const hasSleep = (state.events || []).some((e) => e.kind === 'sleep');
  const hasHabits = (state.habits || []).some((habit) => !habit.pausedAt && !habit.archivedAt);
  const hasJournal = state.prefs && state.prefs.tracking && state.prefs.tracking.journal;

  const defs = [];
  if (hasStudyBlocks || studyTarget) {
    defs.push({
      key: 'study',
      label: 'Study',
      unit: 'min',
      target: studyTarget,
      read: (date) => blockMinutes(state, date, STUDY, ['class', 'study', 'recall']).done,
      planned: (date) => blockMinutes(state, date, STUDY, ['class', 'study', 'recall']).planned,
      logged: (date) => blockMinutes(state, date, STUDY, ['class', 'study', 'recall']).logged,
      format: (value) => humanDuration(value),
    });
  }
  if (hasFocusBlocks || focusTarget) {
    defs.push({
      key: 'focus',
      label: 'Focus',
      unit: 'min',
      target: focusTarget,
      read: (date) => blockMinutes(state, date, FOCUS).done,
      planned: (date) => blockMinutes(state, date, FOCUS).planned,
      logged: (date) => blockMinutes(state, date, FOCUS).logged,
      format: (value) => humanDuration(value),
    });
  }
  if (hasSleep || state.profile.sleepNeed) {
    defs.push({
      key: 'sleep',
      label: 'Sleep',
      unit: 'min',
      target: Number(state.profile.sleepNeed) || null,
      read: (date) => sleepMinutes(state, date),
      planned: () => Number(state.profile.sleepNeed) || null,
      logged: (date) => sleepMinutes(state, date) != null,
      format: (value) => humanDuration(value),
    });
  }
  if (hasMoveBlocks || hasWalkHabit) {
    defs.push({
      key: 'movement',
      label: 'Movement',
      unit: 'min',
      target: null,
      read: (date) => movementFor(state, date).minutes,
      planned: (date) => movementFor(state, date).planned,
      logged: (date) => movementFor(state, date).logged,
      source: (date) => movementFor(state, date).source,
      format: (value) => humanDuration(value),
    });
  }
  if (hasHabits) {
    defs.push({
      key: 'habits',
      label: 'Habits',
      unit: 'count',
      target: null,
      read: (date) => (habitsDone(state, date) ? habitsDone(state, date).done : null),
      planned: (date) => (habitsDone(state, date) ? habitsDone(state, date).total : null),
      logged: (date) => habitsDone(state, date) != null,
      format: (value, date) => {
        const info = habitsDone(state, date);
        return info ? value + ' of ' + info.total : 'not logged';
      },
    });
  }
  const tracking = (state.prefs && state.prefs.tracking) || {};
  const waterTarget = Number(detail.waterGlasses) || 8;
  if (tracking.water) {
    defs.push({
      key: 'water',
      label: 'Paani',
      unit: 'glass',
      target: waterTarget,
      read: (date) => { const value = eventIndex(state).water.get(date); return value == null ? null : value; },
      planned: () => waterTarget,
      logged: (date) => eventIndex(state).water.has(date),
      format: (value) => value + ' glass',
    });
  }
  if (tracking.food) {
    const foodTarget = Number(detail.meals) || 3;
    defs.push({
      key: 'food',
      label: 'Khana',
      unit: 'count',
      target: foodTarget,
      read: (date) => { const value = eventIndex(state).food.get(date); return value == null ? null : value; },
      planned: () => foodTarget,
      logged: (date) => eventIndex(state).food.has(date),
      format: (value, date) => {
        const entries = (state.events || []).filter((e) => e.kind === 'food' && e.date === date);
        const last = entries.length ? entries[entries.length - 1].label : '';
        return value + ' baar' + (last ? ' · ' + last : '');
      },
    });
  }
  if (hasJournal) {
    defs.push({
      key: 'journal',
      label: 'Journal',
      unit: 'count',
      target: 1,
      read: (date) => journalDone(state, date),
      planned: () => 1,
      logged: (date) => journalDone(state, date) != null,
      format: (value) => (value ? 'written' : 'not logged'),
    });
  }
  return defs;
}

/** A series function bound to one metric, for the detail view's range switch. */
export function seriesFor(state, def, today) {
  return (days) => metricSeries(state, def, days, today);
}

// Series are pure for a given state revision, so a render that asks for the
// same window twice (hero, row, sheet) pays for it once.
let seriesMemo = new Map();
let seriesMemoRev = null;

/** One metric's day-by-day series, newest last. */
export function metricSeries(state, def, days, today) {
  const cacheable = typeof def.key === 'string';
  if (cacheable) {
    if (seriesMemoRev !== state.rev) { seriesMemo.clear(); seriesMemoRev = state.rev; }
    const key = def.key + '|' + days + '|' + today;
    const hit = seriesMemo.get(key);
    if (hit) return hit;
    const built = buildSeries(state, def, days, today);
    if (seriesMemo.size > 60) seriesMemo.clear();
    seriesMemo.set(key, built);
    return built;
  }
  return buildSeries(state, def, days, today);
}

// The rest of the aggregates are pure too. One map, dropped whenever the state
// revision moves, keeps a render from recomputing the same week three times.
let memoMap = new Map();
let memoRev = null;

function memo(state, key, build) {
  if (memoRev !== state.rev) { memoMap.clear(); memoRev = state.rev; }
  const hit = memoMap.get(key);
  if (hit !== undefined) return hit;
  const value = build();
  if (memoMap.size > 80) memoMap.clear();
  memoMap.set(key, value);
  return value;
}

function buildSeries(state, def, days, today) {
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    const raw = def.read(date);
    const logged = def.logged ? def.logged(date) : raw != null;
    out.push({
      date,
      // A day with nothing planned is not a zero: it has no entry at all.
      value: logged ? raw : null,
      target: def.planned ? def.planned(date) : def.target,
      logged,
    });
  }
  return out;
}

/** Today, the target, and how consistent the last week was. */
export function metricSummary(state, def, today) {
  return memo(state, 'summary|' + def.key + '|' + today, () => buildMetricSummary(state, def, today));
}
function buildMetricSummary(state, def, today) {
  const week = metricSeries(state, def, 7, today);
  const month = metricSeries(state, def, 30, today);
  const todayValue = def.read(today);
  const target = def.target != null ? def.target : (def.planned ? def.planned(today) : null);
  const met = (row) => row.logged && row.target && row.value != null && row.value >= row.target;
  const hit = week.filter(met).length;
  const logged = month.filter((row) => row.logged && row.value != null);
  const average = logged.length ? Math.round(logged.reduce((sum, row) => sum + row.value, 0) / logged.length) : null;
  const best = logged.slice().sort((a, b) => b.value - a.value)[0] || null;
  // A streak counts back from the newest day. Today can still be met, so a day
  // that is unlogged or under target so far does not read as a broken streak:
  // the run is counted from the day before it.
  let streak = 0;
  let end = week.length - 1;
  if (end >= 0 && !met(week[end])) end -= 1;
  for (let i = end; i >= 0; i -= 1) {
    const row = week[i];
    if (!met(row)) break;
    streak += 1;
  }
  return { today: todayValue, target, week, month, hit, average, best, streak, loggedDays: logged.length };
}

/** Completion for each of the last `days` days: done over known, null when unknown. */
export function overallSeries(state, days, today) {
  return memo(state, 'overall|' + days + '|' + today, () => buildOverallSeries(state, days, today));
}
function buildOverallSeries(state, days, today) {
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    const day = state.days[date];
    const blocks = (day && day.blocks ? day.blocks : []).filter((b) => !b.locked && b.source !== 'lock');
    const known = blocks.filter((b) => b.status === 'done' || b.status === 'partial' || b.status === 'skipped');
    const done = blocks.filter((b) => b.status === 'done').length;
    out.push({
      date,
      value: known.length ? Math.round((done / known.length) * 100) : null,
      target: known.length ? 100 : null,
      logged: known.length > 0,
      blocks: blocks.length,
    });
  }
  return out;
}

/** Minutes done per subject across the last `days` days, for the stacked chart. */
export function subjectSeries(state, days, today) {
  return memo(state, 'subjects|' + days + '|' + today, () => buildSubjectSeries(state, days, today));
}
function buildSubjectSeries(state, days, today) {
  const bySubject = new Map();
  const perDay = new Map();
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    perDay.set(date, new Map());
    const blocks = (state.days[date] && state.days[date].blocks) || [];
    for (const block of blocks) {
      if (block.status !== 'done' && block.status !== 'partial') continue;
      const name = block.subject || block.topic || (STUDY.test(block.label || '') ? 'Study' : null);
      if (!name) continue;
      const minutes = Math.max(0, (block.end || 0) - (block.start || 0));
      if (!minutes) continue;
      bySubject.set(name, (bySubject.get(name) || 0) + minutes);
      const dayMap = perDay.get(date);
      dayMap.set(name, (dayMap.get(name) || 0) + minutes);
    }
  }
  const dates = Array.from(perDay.keys());
  const colors = ['--accent', '--accent-2', '--accent-3', '--text-3'];
  const names = Array.from(bySubject.keys()).sort((a, b) => bySubject.get(b) - bySubject.get(a)).slice(0, 4);
  const stacks = names.map((name, index) => ({
    label: name,
    color: colors[index % colors.length],
    values: Object.fromEntries(dates.map((date) => [date, perDay.get(date).get(name) || 0])),
  }));
  return { dates, stacks, totals: bySubject };
}

/** How a goal is doing: minutes done against its planned share, over a range. */
export function goalSeries(state, goal, days, today) {
  return memo(state, 'goal|' + (goal && goal.id) + '|' + days + '|' + today, () => buildGoalSeries(state, goal, days, today));
}
function buildGoalSeries(state, goal, days, today) {
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    const blocks = (state.days[date] && state.days[date].blocks) || [];
    const mine = blocks.filter((b) => (b.goalId && b.goalId === goal.id) || (b.goal && b.goal === goal.id));
    const done = mine.filter((b) => b.status === 'done').reduce((sum, b) => sum + Math.max(0, (b.end || 0) - (b.start || 0)), 0);
    const planned = mine.reduce((sum, b) => sum + Math.max(0, (b.end || 0) - (b.start || 0)), 0);
    out.push({ date, value: planned ? done : null, target: planned || null, logged: planned > 0, planned, done });
  }
  return out;
}

/** Longest run of days on target in a series, and the current run. */
export function streaks(series, targetOf) {
  let best = 0;
  let run = 0;
  for (const row of series) {
    const target = targetOf ? targetOf(row) : row.target;
    const hit = row.value != null && target && row.value >= target;
    if (hit) { run += 1; best = Math.max(best, run); } else { run = 0; }
  }
  // Same rule as metricSummary: today still has time, so when the newest day has
  // not hit its target yet the current run is the one ending yesterday.
  let current = 0;
  let end = series.length - 1;
  if (end >= 0) {
    const row = series[end];
    const target = targetOf ? targetOf(row) : row.target;
    if (!(row.value != null && target && row.value >= target)) end -= 1;
  }
  for (let i = end; i >= 0; i -= 1) {
    const row = series[i];
    const target = targetOf ? targetOf(row) : row.target;
    if (row.value != null && target && row.value >= target) current += 1;
    else break;
  }
  return { current, best };
}
