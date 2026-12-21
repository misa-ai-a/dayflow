/**
 * Wake progression (prompt 10). Earlier wake times are earned, never assumed.
 *
 * 07:00 -> 05:00 is 120 minutes, offered as eight 15-minute opportunities on
 * the review days the calendar suggests (4, 8, 11, 15, 19, 22, 26, 30).
 * A step only lands when every gate passes; a missed step is never stacked.
 */
import { parseClock, formatClock, addDays, daysBetween, MINUTES_PER_DAY } from './time.js';

export const REVIEW_DAYS = [4, 8, 11, 15, 19, 22, 26, 30];
export const STEP_MINUTES = 15;
export const ADEQUATE_TOLERANCE = 30; // minutes below need that still counts as adequate
export const TEEN_NEED = 540;         // 9h default inside the 8-10h protection band

/** Review dates from the start date, using the suggested day numbers. */
export function reviewDates(startDate, reviewDays = REVIEW_DAYS) {
  return reviewDays.map((day) => addDays(startDate, day - 1));
}

/** Sleep opportunity for a wake/bed pair (handles overnight). */
export function sleepOpportunity(wake, bed) {
  const w = parseClock(wake);
  let b = parseClock(bed);
  if (b >= w) b -= MINUTES_PER_DAY;
  return w - b;
}

/** Is a night adequate for the plan? Unknown sleep is never adequate. */
export function nightAdequate(minutes, need, tolerance = ADEQUATE_TOLERANCE) {
  if (!Number.isFinite(minutes)) return null;
  return minutes >= need - tolerance;
}

/**
 * @param {object} input
 * @param {string} input.startDate      first day of the programme
 * @param {string} input.today          local date key
 * @param {string} input.currentWake    "07:00"
 * @param {string} input.goalWake       "05:00"
 * @param {number} input.sleepNeed      minutes (540 = 9h)
 * @param {string} input.bed            planned bedtime
 * @param {Array<{date:string,minutes:number|null}>} input.nights confirmed sleep
 * @param {boolean} input.consent       user agreed to an earlier wake
 */
export function nextWakeReview(input) {
  const start = input.startDate;
  const today = input.today;
  if (!start || !today) throw new Error('nextWakeReview needs startDate and today');
  const currentWake = input.currentWake || '07:00';
  const goalWake = input.goalWake || '05:00';
  const current = parseClock(currentWake);
  const goal = parseClock(goalWake);
  const need = input.teen ? Math.max(input.sleepNeed || TEEN_NEED, 480) : (input.sleepNeed || 480);
  const dates = reviewDates(start);
  const dayIndex = daysBetween(start, today) + 1;

  const result = {
    dayIndex,
    currentWake,
    goalWake,
    reviewDates: dates,
    nextReviewDate: null,
    nextReviewDay: null,
    stepsRemaining: Math.max(0, Math.ceil(Math.abs(current - goal) / STEP_MINUTES)),
    change: null,
    held: null,
    advice: null,
  };

  if (input.illness) return { ...result, held: 'illness' };
  if (input.fatigue) return { ...result, held: 'fatigue' };
  if (!input.consent) return { ...result, held: 'needs-consent' };
  if (input.stepSucceeded === false) return { ...result, held: 'previous-step-not-held' };
  if (current <= goal) {
    return { ...result, held: 'at-goal', advice: 'You are at your target wake time. Keep the bedtime that supports it.' };
  }

  // Three consecutive adequate confirmed nights.
  const nights = (input.nights || []).filter((n) => n && typeof n.minutes === 'number');
  const last3 = nights.slice(-3);
  if (last3.length < 3) return { ...result, held: 'sleep-unknown' };
  if (!last3.every((n) => n.minutes >= need - ADEQUATE_TOLERANCE)) return { ...result, held: 'sleep-debt' };

  // Feasible earlier bedtime: the earlier wake still needs `need` of opportunity.
  const proposedWake = current - STEP_MINUTES;
  const bed = parseClock(input.bed || '22:00');
  const opportunity = (proposedWake + MINUTES_PER_DAY) - bed;
  if (opportunity < need) {
    return {
      ...result,
      held: 'bedtime-infeasible',
      requiredBedtime: bedtimeFor(proposedWake, need),
      detail: 'Waking at ' + formatClock(proposedWake) + ' needs a bedtime near ' + bedtimeFor(proposedWake, need) + ' to keep ' + Math.round(need / 60) + 'h of sleep opportunity.',
    };
  }
  const nextReview = dates.find((d) => d >= today) || null;
  return {
    ...result,
    change: { from: formatClock(current), to: formatClock(proposedWake), minutes: STEP_MINUTES },
    currentWake: formatClock(proposedWake),
    nextReviewDate: nextReview,
    nextReviewDay: nextReview ? daysBetween(start, nextReview) + 1 : null,
  };
}

/**
 * Supportive note when sleepiness keeps showing up. No diagnosis, ever.
 */
export function persistentSleepinessAdvice(reports) {
  const flagged = (reports || []).filter((r) => r && r.sleepy === true);
  if (flagged.length < 3) return null;
  return 'Sleepiness has shown up on ' + flagged.length + ' days. Worth mentioning to a parent, guardian or doctor rather than pushing the wake time earlier. This app cannot tell you why.';
}

/** Bedtime that leaves `need` minutes of opportunity before `wake` (minutes or "HH:MM"). */
export function bedtimeFor(wake, need) {
  const w = Number.isInteger(wake) ? wake : parseClock(wake);
  return formatClock((w - need + MINUTES_PER_DAY) % MINUTES_PER_DAY);
}

export function teenProtection(age) {
  if (age == null) return { applies: false, minMinutes: 480, maxMinutes: 600, defaultMinutes: TEEN_NEED };
  const applies = age >= 13 && age <= 19;
  return { applies, minMinutes: 480, maxMinutes: 600, defaultMinutes: TEEN_NEED };
}
