/**
 * Study capacity ramp.
 *
 * The point of a plan is not the plan: it is that in six weeks the person can
 * sit for three hours when they could sit for one. That does not happen by
 * writing a three-hour day on day one. It happens by adding one sitting, or
 * fifteen minutes to each sitting, and only after the last week actually
 * happened.
 *
 * The ramp is a pure function of (what the person can do today, how the last
 * week went, how close the exam is). Nothing here writes to a plan: the app
 * proposes, the person accepts, and only then does the day change.
 */
import { MAX_HEAVY_SUBJECTS } from './examplan.js';

export const CAPACITY_CHOICES = Object.freeze([30, 45, 60, 90]);
export const DEFAULT_CAPACITY = 30;
export const SITTING_CAP = 60;
export const STEP_MINUTES = 15;
export const START_SITTINGS = 2;
export const MAX_SITTINGS = 6;
export const COMPLETION_TO_GROW = 0.7;
export const MISSES_TO_DROP = 2;
export const MISS_WINDOW_DAYS = 14;
export const MAX_DAILY_MINUTES = 240;
export const MAX_DAILY_MINUTES_NO_EXAM = 150;
export const MAX_DAILY_MINUTES_FAR_EXAM = 180;
export const EXAM_CLOSE_DAYS = 28;
export const EXAM_NEAR_DAYS = 90;

export function normalizeCapacity(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_CAPACITY;
  const pick = CAPACITY_CHOICES.reduce((best, c) => (Math.abs(c - n) < Math.abs(best - n) ? c : best), CAPACITY_CHOICES[0]);
  return Math.min(SITTING_CAP, Math.max(20, pick));
}

/** How hard the ramp is allowed to push right now. */
export function rampCeiling(examDaysLeft) {
  // No exam date at all: there is nothing to be ready for, so the day stops at
  // two and a half hours. A four-hour day with no exam is a day nobody keeps.
  if (examDaysLeft == null) return { daily: MAX_DAILY_MINUTES_NO_EXAM, sittings: 3, reason: 'no-exam' };
  if (examDaysLeft <= EXAM_CLOSE_DAYS) return { daily: MAX_DAILY_MINUTES, sittings: MAX_SITTINGS, reason: 'exam-close' };
  if (examDaysLeft <= EXAM_NEAR_DAYS) return { daily: 180, sittings: 5, reason: 'exam-near' };
  return { daily: MAX_DAILY_MINUTES_FAR_EXAM, sittings: 4, reason: 'exam-far' };
}

/**
 * Where the ramp stands this week.
 *
 * @param {object} input
 * @param {number} input.capacity            minutes in one sitting today
 * @param {number} [input.sittings]          sittings currently planned
 * @param {number} [input.completion]        share of last week's blocks completed
 * @param {number} [input.misses]            misses in the last two weeks
 * @param {number|null} [input.examDaysLeft] days to the nearest exam
 */
export function rampState(input = {}) {
  const capacity = normalizeCapacity(input.capacity);
  const sittings = Math.min(MAX_SITTINGS, Math.max(1, Number(input.sittings) || START_SITTINGS));
  const completion = Number.isFinite(Number(input.completion)) ? Number(input.completion) : null;
  const misses = Number(input.misses) || 0;
  const ceiling = rampCeiling(input.examDaysLeft == null ? null : Number(input.examDaysLeft));
  const perSitting = Math.min(SITTING_CAP, capacity);
  const total = sittings * perSitting;
  return {
    capacity,
    perSitting,
    sittings,
    total,
    ceiling,
    completion,
    misses,
    examDaysLeft: input.examDaysLeft == null ? null : Number(input.examDaysLeft),
  };
}

/**
 * The next step, if there is one.
 *
 * Growth only after a week that actually happened, one step at a time, and
 * never past what the exam calendar allows. A bad two weeks steps back one
 * step; a week with too little evidence holds.
 */
export function nextStep(state) {
  const current = { perSitting: state.perSitting, sittings: state.sittings, completion: state.completion, misses: state.misses };
  const hold = (reason) => ({ change: null, from: current, to: current, reason });
  if (state.misses >= MISSES_TO_DROP) {
    // Step back: first give back a sitting, then shorten the sitting.
    if (state.sittings > 1) return { change: 'fewer-sittings', from: current, to: { perSitting: state.perSitting, sittings: state.sittings - 1 }, reason: 'two-misses', misses: state.misses };
    return { change: 'shorter', from: current, to: { perSitting: Math.max(20, state.perSitting - STEP_MINUTES), sittings: 1 }, reason: 'two-misses' };
  }
  if (state.completion == null || state.completion < COMPLETION_TO_GROW) return hold('not-enough-done');
  const room = state.ceiling.daily - state.total;
  if (room < STEP_MINUTES) return hold('at-ceiling');
  // Grow whichever is cheaper: a shorter sitting first while it is still under
  // an hour, because a longer sitting is the harder thing to sit through.
  if (state.perSitting < SITTING_CAP && room >= STEP_MINUTES) {
    return { change: 'longer-sitting', from: current, to: { perSitting: Math.min(SITTING_CAP, state.perSitting + STEP_MINUTES), sittings: state.sittings }, reason: 'week-completed', completion: state.completion };
  }
  if (state.sittings < state.ceiling.sittings && room >= state.perSitting) {
    return { change: 'more-sittings', from: current, to: { perSitting: state.perSitting, sittings: state.sittings + 1 }, reason: 'week-completed', completion: state.completion };
  }
  return hold('at-ceiling');
}

/** The one line the person sees before anything changes. */
export function rampQuestion(step, locale) {
  if (!step || !step.change) return '';
  const to = step.to;
  const from = step.from;
  if (step.change === 'longer-sitting') {
    return locale === 'hi'
      ? 'Is hafte ek sitting ' + from.perSitting + ' se ' + to.perSitting + ' min kar rahi hoon, kyunki pichhle hafte tum ' + Math.round((step.completion || 0) * 100) + '% kar rahe the. Theek hai?'
      : 'I am taking a sitting from ' + from.perSitting + ' to ' + to.perSitting + ' minutes this week, because you completed ' + Math.round((step.completion || 0) * 100) + '% last week. Fine?';
  }
  if (step.change === 'more-sittings') {
    return locale === 'hi'
      ? 'Is hafte ' + from.sittings + ' ki jagah ' + to.sittings + ' sitting rakh rahi hoon (' + to.perSitting + ' min each). Theek hai?'
      : 'I am putting ' + to.sittings + ' sittings this week instead of ' + from.sittings + ' (' + to.perSitting + ' minutes each). Fine?';
  }
  if (step.change === 'fewer-sittings') {
    return locale === 'hi'
      ? 'Pichhle do hafte me ' + step.misses + ' blocks chhoot gaye, isliye ek sitting hata rahi hoon. Theek hai?'
      : 'Two weeks had ' + step.misses + ' missed blocks, so I am dropping one sitting. Fine?';
  }
  return locale === 'hi'
    ? 'Pichhle do hafte bhaari rahe, isliye sitting chhoti kar rahi hoon. Theek hai?'
    : 'The last two weeks were heavy, so I am shortening the sitting. Fine?';
}

/** The study total a plan should carry this week, in sittings of at most an hour. */
export function studyPlanFor(state) {
  const per = Math.min(SITTING_CAP, state.perSitting);
  const sittings = Math.max(1, Math.min(state.sittings, state.ceiling.sittings));
  return {
    sittings,
    minutesPerSitting: per,
    totalMinutes: sittings * per,
    // Never more than two heavy subjects a day, however many sittings fit.
    heavySubjects: Math.min(MAX_HEAVY_SUBJECTS, sittings),
  };
}
