/**
 * The class routine: the one thing about a student's day that does not change
 * every morning.
 *
 * The app used to guess it - classes at 08:00, two hours each - and then ask
 * again every day anyway. A routine is the answer to both: the person says once
 * how their classes run and for how long that holds, and the plan is built from
 * it without a daily question. It expires on the day it says it expires, and
 * then the app asks once more.
 */
import { addDays, isDayKey, weekdayOf } from './time.js';

export const ROUTINE_SCOPES = Object.freeze(['today', '3d', '5d', 'weekdays', 'daily']);

const DEFAULT_MINUTES = 120;

function clampCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(5, Math.round(n)));
}

/**
 * A routine is only real when it knows when it starts and from which day: an
 * incomplete one is no routine, and the app asks instead of guessing.
 */
export function normalizeRoutine(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const start = typeof raw.start === 'string' && /^\d{2}:\d{2}$/.test(raw.start) ? raw.start : null;
  const from = isDayKey(raw.from) ? raw.from : null;
  if (!start || !from) return null;
  const minutes = Number(raw.minutes);
  return {
    count: clampCount(raw.count),
    start,
    minutes: Number.isFinite(minutes) && minutes >= 15 && minutes <= 240 ? minutes : DEFAULT_MINUTES,
    scope: ROUTINE_SCOPES.includes(raw.scope) ? raw.scope : 'today',
    from,
  };
}

/** The last day the routine speaks for, or null when it is open-ended. */
export function routineUntil(routine) {
  if (!routine) return null;
  if (routine.scope === 'today') return routine.from;
  if (routine.scope === '3d') return addDays(routine.from, 2);
  if (routine.scope === '5d') return addDays(routine.from, 4);
  return null;
}

/** Does the routine say anything about this day? */
export function routineCovers(routine, dateKey) {
  if (!routine || !isDayKey(dateKey)) return false;
  // A routine never reaches backwards: a past day keeps the plan it was given.
  if (dateKey < routine.from) return false;
  if (routine.scope === 'weekdays') {
    const day = weekdayOf(dateKey);
    return day >= 1 && day <= 5;
  }
  const until = routineUntil(routine);
  if (until == null) return true;
  return dateKey <= until;
}

/** The classes for this day, or null when the routine has nothing to say. */
export function routineFor(routine, dateKey) {
  if (!routineCovers(routine, dateKey)) return null;
  return { count: routine.count, start: routine.start, minutes: routine.minutes };
}

/** True when the routine was open-ended and has now been replaced or removed. */
export function routineExpired(routine, dateKey) {
  if (!routine) return false;
  if (dateKey < routine.from) return false;
  return !routineCovers(routine, dateKey);
}

/** Short line for settings and for the builder's own summary. */
export function routineShape(routine) {
  if (!routine) return null;
  return { count: routine.count, start: routine.start, minutes: routine.minutes, scope: routine.scope };
}
