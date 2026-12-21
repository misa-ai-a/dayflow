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

function sleepMinutes(state, date) {
  const event = state.events.find((e) => e.kind === 'sleep' && e.date === date);
  return event && Number.isFinite(event.value) ? Number(event.value) : null;
}

function journalDone(state, date) {
  const entry = (state.journal || {})[date];
  if (!entry) return null;
  const filled = Object.keys(entry).some((key) => typeof entry[key] === 'string' && entry[key].trim() !== '');
  return filled ? 1 : null;
}

function habitsDone(state, date) {
  const active = state.habits.filter((habit) => !habit.pausedAt && !habit.archivedAt);
  if (!active.length) return null;
  const done = state.events.filter((e) => e.date === date && e.status === 'done' && active.some((habit) => habit.id === e.habitId));
  return { done: done.length, total: active.length };
}

/**
 * The metrics this device can honestly show, in the order they matter.
 * `target` is a per-day target in the same unit as `value`.
 */
export function metricDefs(state) {
  const detail = state.profile.goalDetail || {};
  const studyTarget = Number(detail.studyHours) ? Number(detail.studyHours) * 60 : null;
  const focusTarget = Number(detail.focusLength) || null;
  const hasStudyBlocks = Object.keys(state.days || {}).some((date) => blocksOf(state.days[date]).some((b) => STUDY.test(b.label || '') || b.kind === 'class'));
  const hasFocusBlocks = Object.keys(state.days || {}).some((date) => blocksOf(state.days[date]).some((b) => FOCUS.test(b.label || '')));
  const hasMoveBlocks = Object.keys(state.days || {}).some((date) => blocksOf(state.days[date]).some((b) => MOVE.test(b.label || '') || b.kind === 'movement'));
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
  if (hasMoveBlocks) {
    defs.push({
      key: 'movement',
      label: 'Movement',
      unit: 'min',
      target: null,
      read: (date) => blockMinutes(state, date, MOVE, ['movement']).done,
      planned: (date) => blockMinutes(state, date, MOVE, ['movement']).planned,
      logged: (date) => blockMinutes(state, date, MOVE, ['movement']).logged,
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

/** One metric's day-by-day series, newest last. */
export function metricSeries(state, def, days, today) {
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    const value = def.read(date);
    out.push({
      date,
      value,
      target: def.planned ? def.planned(date) : def.target,
      logged: def.logged ? def.logged(date) : value != null,
    });
  }
  return out;
}

/** Today, the target, and how consistent the last week was. */
export function metricSummary(state, def, today) {
  const week = metricSeries(state, def, 7, today);
  const month = metricSeries(state, def, 30, today);
  const todayValue = def.read(today);
  const target = def.target != null ? def.target : (def.planned ? def.planned(today) : null);
  const met = (row) => row.logged && row.target && row.value != null && row.value >= row.target;
  const hit = week.filter(met).length;
  const logged = month.filter((row) => row.logged && row.value != null);
  const average = logged.length ? Math.round(logged.reduce((sum, row) => sum + row.value, 0) / logged.length) : null;
  const best = logged.slice().sort((a, b) => b.value - a.value)[0] || null;
  // A streak counts back from today; an unlogged day ends it but is not a zero.
  let streak = 0;
  for (let i = week.length - 1; i >= 0; i -= 1) {
    const row = week[i];
    if (!row.logged) break;
    if (!met(row)) break;
    streak += 1;
  }
  return { today: todayValue, target, week, month, hit, average, best, streak, loggedDays: logged.length };
}
