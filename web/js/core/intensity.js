/**
 * Habit intensity: the step ladder that moves a habit's daily target.
 *
 * The rule in one line: the target moves in small capped steps, judged on a
 * two-week window, and the streak is never the thing that moves it.
 *
 * The numbers here are judgement calibrated to the direction of the evidence,
 * not measured values. Thresholds (0.75/0.80 to rise, 0.50 to drop, 0.85
 * adherence), the 12% step, the reserves and the per-profile caps are meant to
 * be tuned from the app's own data after a month of real use. The comment on
 * each rule says which finding it follows, so a later change can argue with it.
 *
 * Deterministic: same inputs, same answer. No randomness, no clock reads beyond
 * the `today` and `now` the caller passes in.
 */
import { addDays, daysBetween, weekdayOf } from './time.js';

export const STEP_START = 5;
export const STEP_MIN = 0;
export const STEP_MAX = 10;
export const STEP_UP = 1;
export const STEP_DOWN = 1;
/** 1.12 per step: the ~12% is a judgement call inside the 0.8-1.3 band. */
export const STEP_RATIO = 1.12;

export const LEVELS = Object.freeze(['low', 'medium', 'high', 'advanced']);

/** Where each level starts. A manual pick jumps here, not to a hidden number. */
export const BAND_ENTRY = Object.freeze({ low: 1, medium: 5, high: 7, advanced: 9 });

/** Six profiles, one rulebook: only these numbers change. */
export const PROFILE_PARAMS = Object.freeze({
  student: { riseThreshold: 0.75, dropThreshold: 0.5, windowDays: 14, reserveBonus: 0, habitMinutesCap: 240, examMode: true, weekendSplit: false, maxStep: 10 },
  job: { riseThreshold: 0.8, dropThreshold: 0.5, windowDays: 14, reserveBonus: 0, habitMinutesCap: 120, examMode: false, weekendSplit: true, maxStep: 10 },
  business: { riseThreshold: 0.8, dropThreshold: 0.5, windowDays: 14, reserveBonus: 1, habitMinutesCap: 150, examMode: false, weekendSplit: true, maxStep: 10 },
  home: { riseThreshold: 0.8, dropThreshold: 0.5, windowDays: 21, reserveBonus: 1, habitMinutesCap: 180, examMode: false, weekendSplit: false, maxStep: 9 },
  mixed: { riseThreshold: 0.75, dropThreshold: 0.5, windowDays: 14, reserveBonus: 0, habitMinutesCap: 150, examMode: false, weekendSplit: true, maxStep: 10 },
  custom: { riseThreshold: 0.8, dropThreshold: 0.5, windowDays: 14, reserveBonus: 0, habitMinutesCap: 150, examMode: false, weekendSplit: false, maxStep: 10 },
});

/** Skips allowed per window at each level. The bar going up does not add slack. */
export const RESERVE = Object.freeze({ low: 4, medium: 3, high: 2, advanced: 2 });

export const RISE_ADHERENCE = 0.85;
export const RISE_LAST_WEEK_GAP = 0.05;
export const DROP_ADHERENCE = 0.6;
export const HARD_DROP_COMPLETION = 0.25;
export const HARD_DROP_ADHERENCE = 0.4;
export const MIN_SCHEDULED = 5;
export const MAX_OFF_DAY_SHARE = 0.4;
export const MIN_AGE_DAYS = 14;
export const CHANGE_GAP_DAYS = 7;
export const MANUAL_HOLD_DAYS = 14;
export const CHRONIC_GUARD = 1.3;
export const GAP_DAYS = 7;
export const LONG_GAP_DAYS = 30;
export const CONSECUTIVE_MISSES = 5;
export const BINARY_MAX_DAYS = 7;

/** Which parameter set a profile's roles map to. */
export function profileKey(roles) {
  const list = Array.isArray(roles) ? roles : roles ? [roles] : [];
  if (list.includes('mixed')) return 'mixed';
  if (list.includes('student')) return 'student';
  if (list.includes('business')) return 'business';
  if (list.includes('homemaker')) return 'home';
  if (list.includes('working')) return 'job';
  if (list.includes('custom')) return 'custom';
  return 'custom';
}

export function paramsFor(profileOrRoles) {
  const key = typeof profileOrRoles === 'string' && PROFILE_PARAMS[profileOrRoles]
    ? profileOrRoles
    : profileKey(Array.isArray(profileOrRoles) ? profileOrRoles : (profileOrRoles && profileOrRoles.roles));
  return { key, ...PROFILE_PARAMS[key] };
}

/** 1.12^(step - 5). */
export function multiplier(step) {
  const clamped = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(step) || 0)));
  return Math.round(Math.pow(STEP_RATIO, clamped - STEP_START) * 1000) / 1000;
}

export function levelOf(step) {
  const value = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(step) || 0)));
  if (value <= 2) return 'low';
  if (value <= 6) return 'medium';
  if (value <= 8) return 'high';
  return 'advanced';
}

/** Binary habits ("no phone after 11") count days a week, not amounts. */
export function isBinary(habit) {
  const base = Number(habit && habit.baseTarget);
  if (!Number.isFinite(base)) return false;
  return base < 4;
}

const timeUnit = (unit) => /^(min|mins|minute|minutes|hr|hour|hours)$/i.test(String(unit || ''));

/**
 * One target at one step. Counts round to whole units and never repeat the step
 * below (a ladder that stands still is not a ladder); minutes go to the nearest
 * five, never below five.
 */
export function targetAt(baseTarget, step, unit) {
  const rows = ladderTargets(baseTarget, unit);
  const index = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(step) || 0)));
  return rows[index];
}

/**
 * The eleven targets, built in order so the ladder always moves: a step whose
 * multiplier rounds onto the number below it is pushed one unit (counts) or five
 * minutes (time) above it. Without this, 10 min at step 6 reads the same as
 * step 5 and a "rise" would change nothing the person can see.
 */
export function ladderTargets(baseTarget, unit) {
  const base = Number(baseTarget);
  if (!Number.isFinite(base) || base <= 0) return new Array(STEP_MAX + 1).fill(0);
  const time = timeUnit(unit);
  const rows = [];
  for (let step = STEP_MIN; step <= STEP_MAX; step += 1) {
    const value = base * multiplier(step);
    rows.push(time ? Math.max(5, Math.round(value / 5) * 5) : Math.max(1, Math.round(value)));
  }
  // Minutes round to five, so a small base can repeat a step; counts never do.
  // A count step that rounds onto the number below is pushed one unit up, which
  // is what keeps "20 -> 22 questions" true at every step.
  if (!time) {
    for (let step = STEP_START + 1; step <= STEP_MAX; step += 1) {
      if (rows[step] <= rows[step - 1]) rows[step] = rows[step - 1] + 1;
    }
    for (let step = STEP_START - 1; step >= STEP_MIN; step -= 1) {
      if (rows[step] >= rows[step + 1]) rows[step] = Math.max(1, rows[step + 1] - 1);
    }
  }
  return rows;
}

/** The whole ladder, for the detail screen: every level with its amount. */
export function ladder(baseTarget, unit, minutesPerUnit) {
  const rows = [];
  for (let step = STEP_MIN; step <= STEP_MAX; step += 1) {
    const target = isBinary({ baseTarget }) ? binaryDays(step) : targetAt(baseTarget, step, unit);
    rows.push({
      step,
      level: isBinary({ baseTarget }) ? binaryLevel(step) : levelOf(step),
      target,
      minutes: isBinary({ baseTarget }) ? null : blockMinutes(target, minutesPerUnit),
    });
  }
  return rows;
}

/** Steps per week for a binary habit: 2 -> 3 -> 4 -> 5 -> 6 -> 7 across the ladder. */
export function binaryDays(step) {
  const clamped = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(step) || 0)));
  return Math.max(2, Math.min(BINARY_MAX_DAYS, 2 + Math.ceil(clamped / 2)));
}

/**
 * The next step that actually changes the number the person sees. Binary habits
 * move in days and minutes round to five, so one step can land on the same
 * value; a change nobody can see is not a change.
 */
function stepThatMoves(habit, step, direction, cap) {
  const base = Number(habit.baseTarget ?? habit.target ?? habit.start) || 0;
  const value = (s) => (isBinary(habit) ? binaryDays(s) : targetAt(base, s, habit.unit));
  let next = step + direction;
  const floor = direction > 0 ? step + 1 : STEP_MIN;
  while (direction > 0 ? next < cap : next > floor) {
    if (value(next) !== value(step)) return next;
    next += direction;
  }
  return Math.max(STEP_MIN, Math.min(cap, next));
}

export function binaryLevel(step) {
  const days = binaryDays(step);
  if (days <= 3) return 'low';
  if (days <= 5) return 'medium';
  if (days === 6) return 'high';
  return 'advanced';
}

/** A block never runs past 90 minutes; longer habits are split, not squeezed. */
export function blockMinutes(target, minutesPerUnit) {
  const per = Number(minutesPerUnit);
  if (!Number.isFinite(per) || per <= 0) return null;
  const minutes = Math.round((Number(target) * per) / 5) * 5;
  return Math.max(5, Math.min(90, minutes));
}

export function reserveFor(step, params, binary) {
  const base = RESERVE[levelOf(step)] ?? RESERVE.medium;
  return base + (params && params.reserveBonus ? params.reserveBonus : 0) + (binary ? 1 : 0);
}

const isScheduledDay = (habit, date) => {
  const frequency = habit && habit.frequency;
  if (!frequency || frequency === 'daily') return true;
  if (Array.isArray(frequency)) return frequency.includes(weekdayOf(date));
  return true;
};

/**
 * The window: the last `windowDays` scheduled days, off-days removed from both
 * the numerator and the denominator. An off-day is not a miss and spends no
 * reserve (Sharif & Shu: slack absorbs a lapse before it counts).
 */
export function buildWindow(habit, log, today, params) {
  const days = params.windowDays;
  const entries = [];
  let offDays = 0;
  let scheduled = 0;
  let hit = 0;
  let floorHit = 0;
  const target = currentTarget(habit);
  const floor = Number(habit && habit.minViable) || 0;
  let consecutiveMisses = 0;

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset);
    if (!isScheduledDay(habit, date)) continue;
    const entry = (log || []).find((row) => row && row.date === date);
    if (entry && entry.offDay) {
      offDays += 1;
      continue;
    }
    scheduled += 1;
    const amount = Number(entry && (entry.amount ?? entry.value));
    const ticked = Boolean(entry && (entry.ticked || entry.status === 'done'));
    // A tick with no amount is a minimum day: it can never be evidence for a rise.
    const counted = Number.isFinite(amount) ? amount : ticked ? floor : 0;
    const isHit = Number.isFinite(amount) && amount >= target;
    const isFloor = counted >= floor && (floor > 0 ? counted > 0 : ticked);
    if (isHit) hit += 1;
    if (isFloor) floorHit += 1;
    entries.push({ date, amount: counted, ticked, hit: isHit, floorHit: isFloor });
  }

  // consecutive misses from the most recent day backwards
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].floorHit) break;
    consecutiveMisses += 1;
  }

  const binary = isBinary(habit);
  let misses = scheduled - floorHit;
  let completion = scheduled ? hit / scheduled : 0;
  if (binary) {
    // A binary habit's target is days a week, so the comparison is done days
    // against the days it asked for, not an amount per day.
    const doneDays = entries.filter((entry) => entry.ticked || entry.amount > 0).length;
    const expected = Math.max(1, (target * scheduled) / 7);
    completion = Math.min(1, doneDays / expected);
    misses = Math.max(0, Math.round(expected) - doneDays);
    hit = doneDays;
  }
  const effMisses = Math.max(0, misses - reserveFor(Number(habit && habit.step) || STEP_START, params, binary));
  return {
    days,
    scheduled,
    offDays,
    hit,
    floorHit,
    misses,
    effMisses,
    consecutiveMisses,
    completionRate: binary ? completion : (scheduled ? hit / scheduled : 0),
    adherenceRate: binary
      ? (misses > 0 ? Math.max(0, 1 - effMisses / Math.max(1, Math.round((target * scheduled) / 7))) : 1)
      : (scheduled ? 1 - effMisses / scheduled : 0),
    entries,
  };
}

/** Today's target from the habit's own numbers. */
export function currentTarget(habit) {
  if (!habit) return 0;
  const base = Number(habit.baseTarget ?? habit.target ?? habit.start) || 0;
  const step = Number(habit.step ?? STEP_START);
  if (isBinary(habit)) return binaryDays(step);
  return targetAt(base, step, habit.unit);
}

/** The last-7-days completion rate, the "one good week is not enough" check. */
function lastWeekRate(habit, log, today) {
  let scheduled = 0;
  let hit = 0;
  const target = currentTarget(habit);
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset);
    if (!isScheduledDay(habit, date)) continue;
    const entry = (log || []).find((row) => row && row.date === date);
    if (entry && entry.offDay) continue;
    scheduled += 1;
    const amount = Number(entry && (entry.amount ?? entry.value));
    if (isBinary(habit)) {
      if (entry && (entry.ticked || amount > 0)) hit += 1;
    } else if (Number.isFinite(amount) && amount >= target) hit += 1;
  }
  if (!scheduled) return 0;
  if (isBinary(habit)) {
    // days asked for in a week, against days done
    const expected = Math.max(1, (target * scheduled) / 7);
    return Math.min(1, hit / expected);
  }
  return hit / scheduled;
}

/** Mean target over the trailing 28 days, for the chronic-load guard. */
function meanTarget(habit, log, today) {
  const days = 28;
  let sum = 0;
  let count = 0;
  for (let offset = 0; offset < days; offset += 1) {
    const date = addDays(today, -offset);
    const entry = (log || []).find((row) => row && row.date === date);
    const value = Number(entry && entry.target);
    sum += Number.isFinite(value) ? value : currentTarget(habit);
    count += 1;
  }
  return count ? sum / count : currentTarget(habit);
}

function inExamWindow(profile, today) {
  const windows = (profile && (profile.examWindows || profile.exams)) || [];
  if (!Array.isArray(windows)) return false;
  return windows.some((w) => {
    if (!w) return false;
    const from = w.from || w.start;
    const to = w.to || w.end;
    if (!from) return false;
    return today >= from && (!to || today <= to);
  });
}

const daysSince = (today, date) => (date ? daysBetween(date, today) : Number.POSITIVE_INFINITY);

/**
 * The decision. Returns an action, the step it lands on, a reason code and the
 * one line the person sees (an i18n key, never a built sentence).
 *
 * Order matters: the first matching rule wins, so a person who is inside exam
 * mode can never be read by the rise rule.
 */
export function evaluateIntensity(input = {}) {
  const habit = input.habit || {};
  const today = input.today;
  if (!today) throw new Error('evaluateIntensity needs today (a local date key)');
  const params = input.params || paramsFor(input.profile || input.roles || habit.profile);
  const profile = input.profile || {};
  const log = input.log || [];
  const step = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(habit.step ?? STEP_START))));
  const binary = isBinary(habit);
  const window = buildWindow(habit, log, today, params);
  const base = {
    habitId: habit.id,
    step,
    level: binary ? binaryLevel(step) : levelOf(step),
    target: currentTarget(habit),
    unit: habit.unit || '',
    binary,
    window,
    reason: 'hold',
  };

  const hold = (reason) => ({ ...base, action: 'hold', nextStep: step, reason });

  // Row 1: not enough signal. Silence, not a guess.
  if (window.scheduled < MIN_SCHEDULED) return hold('no_signal');
  if (window.days && window.offDays / window.days > MAX_OFF_DAY_SHARE) return hold('no_signal');

  // Row 2: the first fortnight is for repetition, not load (Lally).
  const age = daysSince(today, habit.createdAt || habit.startDate);
  if (habit.paused || habit.pausedAt) return hold('paused');
  if (age < MIN_AGE_DAYS) return hold('too_young');

  const exam = params.examMode && inExamWindow(profile, today);
  const dropThreshold = exam ? 0.45 : params.dropThreshold;
  const lastWeek = lastWeekRate(habit, log, today);

  // 5.6: ticks with no amounts are done days and nothing else. There is nothing
  // to rise from and nothing to drop for, so the honest answer is silence.
  const withAmounts = window.entries.filter((entry) => entry.amount > 0 && !entry.ticked);
  if (!binary && withAmounts.length === 0) return hold('no_amounts');

  // Row 7 before the rates: five scheduled misses in a row is a restart, and a
  // restart that stays silent leaves the person with a target they cannot reach.
  if (window.consecutiveMisses >= CONSECUTIVE_MISSES) {
    const nextStep = Math.min(step, 2);
    if (nextStep === step) return hold('window_missed');
    return { ...base, action: 'restart', nextStep, nextTarget: nextTargetFor(habit, nextStep), reason: 'gap_return' };
  }

  // Row 6: two steps down, once.
  if (window.completionRate < HARD_DROP_COMPLETION && window.adherenceRate < HARD_DROP_ADHERENCE) {
    const floor = exam ? 3 : STEP_MIN;
    const raw = Math.max(floor, step - 2);
    const nextStep = Math.max(floor, stepThatMoves(habit, step, -1, raw + 1));
    if (nextStep === step) return hold('window_missed');
    return { ...base, action: 'drop2', nextStep, nextTarget: nextTargetFor(habit, nextStep), reason: exam ? 'exam_mode' : 'window_missed' };
  }

  // Row 5: one step down. Allowed even in exam mode, floored at step 3.
  if (window.completionRate < dropThreshold || window.adherenceRate < DROP_ADHERENCE) {
    const floor = exam ? 3 : STEP_MIN;
    const raw = Math.max(floor, step - STEP_DOWN);
    const nextStep = Math.max(floor, stepThatMoves(habit, step, -1, raw + 1));
    if (nextStep === step) return hold('window_missed');
    return { ...base, action: 'drop1', nextStep, nextTarget: nextTargetFor(habit, nextStep), reason: exam ? 'exam_mode' : 'window_missed' };
  }

  // Row 3: exam mode pauses rises outright.
  if (exam) return hold('exam_mode');

  // Row 4: the rise, then its gates.
  const riseReady = window.completionRate >= params.riseThreshold
    && window.adherenceRate >= RISE_ADHERENCE
    && lastWeek >= params.riseThreshold - RISE_LAST_WEEK_GAP;
  if (!riseReady) return hold('hold');

  const gates = riseGates({ habit, today, step, params, profile, window, exam, log, minutesUsed: input.habitMinutesUsed });
  if (!gates.ok) return { ...base, action: 'hold', nextStep: step, reason: gates.reason };

  const cap = Math.min(params.maxStep, STEP_MAX);
  const nextStep = stepThatMoves(habit, step, 1, cap);
  if (nextStep === step) return hold('at_top');
  return {
    ...base,
    action: 'rise',
    nextStep,
    reason: 'window_hit',
    nextTarget: nextTargetFor(habit, nextStep),
  };
}

function nextTargetFor(habit, step) {
  const base = Number(habit.baseTarget ?? habit.target ?? habit.start) || 0;
  if (isBinary(habit)) return binaryDays(step);
  return targetAt(base, step, habit.unit);
}

/** Every gate a rise has to pass. A blocked gate holds silently, except G6. */
export function riseGates({ habit, today, step, params, profile, window, exam, log, minutesUsed }) {
  if (daysSince(today, habit.lastChangedAt) < CHANGE_GAP_DAYS) return { ok: false, reason: 'changed_recently' };
  if (exam) return { ok: false, reason: 'exam_mode' };
  if (habit.manualHoldUntil && today < habit.manualHoldUntil) return { ok: false, reason: 'manual_hold' };
  if (step >= Math.min(params.maxStep, STEP_MAX)) return { ok: false, reason: 'at_top' };
  if (habit.droppedAt && daysSince(today, habit.droppedAt) < 14) return { ok: false, reason: 'dropped_recently' };

  // G6: the plan has to still fit. This is the one blocked gate worth a line,
  // because the person can free a block.
  const nextStep = step + 1;
  const nextTarget = nextTargetFor(habit, nextStep);
  const nextMinutes = isBinary(habit) ? 0 : (blockMinutes(nextTarget, habit.minutesPerUnit) || 0);
  const used = Number(minutesUsed) || 0;
  if (params.habitMinutesCap && used + nextMinutes > params.habitMinutesCap) {
    return { ok: false, reason: 'plan_full' };
  }

  // G8: the chronic-load guard. A guard rail, not a law.
  const mean = meanTarget(habit, log, today);
  if (mean > 0 && nextTarget > CHRONIC_GUARD * mean) return { ok: false, reason: 'chronic_guard' };

  return { ok: true, reason: 'window_hit', nextTarget, nextMinutes };
}

/** What a manual pick does: jump to the band's entry step, then hold rises. */
export function manualStep(level, habit, today) {
  const entry = BAND_ENTRY[level];
  if (!Number.isFinite(entry)) return null;
  const from = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number((habit && habit.step) ?? STEP_START))));
  const jump = Math.abs(entry - from);
  return {
    step: entry,
    level,
    target: nextTargetFor(habit || {}, entry),
    confirm: jump > 3,
    manualHoldUntil: addDays(today, MANUAL_HOLD_DAYS),
  };
}

/**
 * The one line the person sees. A key and its numbers, never a built sentence:
 * the view owns the words, in whichever language is on.
 */
export function intensityMessage(decision) {
  if (!decision || decision.action === 'hold') return null;
  const target = decision.action === 'rise' || decision.action === 'restart'
    ? decision.nextTarget ?? currentTarget({ ...decision.habit, step: decision.nextStep })
    : null;
  const previous = decision.target;
  switch (decision.action) {
    case 'rise':
      return { key: 'intensity.rise', vars: { target: target ?? '', previous, unit: decision.unit || '' } };
    case 'drop1':
    case 'drop2':
      return { key: 'intensity.drop', vars: { target: decision.nextTarget ?? '', previous, unit: decision.unit || '' } };
    case 'restart':
      return { key: 'intensity.gapReturn', vars: { target: target ?? '', unit: decision.unit || '' } };
    default:
      return null;
  }
}

/**
 * Write a decision onto the habit: the step, the target it produces, the change
 * log the detail screen reads back, and the undo it offers for seven days.
 * Nothing else on the record moves.
 */
export function applyIntensityChange(habit, decision, today, options = {}) {
  if (!decision || decision.action === 'hold') return null;
  const before = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(habit.step ?? STEP_START))));
  const after = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(decision.nextStep ?? before))));
  if (after === before) return null;
  const target = nextTargetFor(habit, after);
  const change = {
    date: today,
    from: before,
    to: after,
    kind: decision.action === 'rise' ? 'rise' : decision.action === 'restart' ? 'restart' : 'drop',
    reason: decision.reason || 'window_hit',
    fromTarget: currentTarget(habit),
    toTarget: target,
    at: options.now || new Date().toISOString(),
  };
  return {
    ...habit,
    step: after,
    target,
    lastChangedAt: today,
    lastChangeKind: change.kind,
    droppedAt: change.kind === 'drop' ? today : habit.droppedAt || null,
    manualHoldUntil: options.manualHoldUntil || habit.manualHoldUntil || null,
    history: [...(habit.history || []), change].slice(-20),
  };
}

/** The last change, if it is still inside its seven-day undo window. */
export function undoableChange(habit, today) {
  const history = (habit && habit.history) || [];
  const last = history[history.length - 1];
  if (!last) return null;
  if (daysSince(today, last.date) > 7) return null;
  return last;
}

/** Undo puts the step back and sets the manual hold: the person has spoken. */
export function undoIntensityChange(habit, today) {
  const last = undoableChange(habit, today);
  if (!last) return null;
  const step = Math.max(STEP_MIN, Math.min(STEP_MAX, last.from));
  return {
    ...habit,
    step,
    target: nextTargetFor(habit, step),
    lastChangedAt: today,
    lastChangeKind: 'manual',
    manualHoldUntil: addDays(today, MANUAL_HOLD_DAYS),
    history: [...(habit.history || []).slice(0, -1), { ...last, undoneAt: today }].slice(-20),
  };
}

/** A manual pick: the band's entry step, the new target, and the hold. */
export function applyManualStep(habit, step, today) {
  const clamped = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(step))));
  const before = Math.max(STEP_MIN, Math.min(STEP_MAX, Math.round(Number(habit.step ?? STEP_START))));
  if (clamped === before) return null;
  const target = nextTargetFor(habit, clamped);
  return {
    ...habit,
    step: clamped,
    target,
    lastChangedAt: today,
    lastChangeKind: 'manual',
    manualHoldUntil: addDays(today, MANUAL_HOLD_DAYS),
    history: [...(habit.history || []), {
      date: today, from: before, to: clamped, kind: 'manual', reason: 'manual',
      fromTarget: currentTarget(habit), toTarget: target, at: new Date().toISOString(),
    }].slice(-20),
  };
}

/**
 * Streak, counted against the minimum, never against the target. A person who
 * does 5 of 20 questions on a bad day keeps the run; the intensity rule notices
 * the miss separately. Nothing here feeds the step.
 */
export function streaks(habit, log, today, options = {}) {
  const floor = Number(habit && habit.minViable) || 0;
  const done = (row) => {
    if (!row) return false;
    const amount = Number(row.amount ?? row.value);
    if (Number.isFinite(amount)) return floor > 0 ? amount >= floor : amount > 0;
    return row.ticked === true || row.status === 'done';
  };
  const byDate = new Map((log || []).filter((row) => row && row.date).map((row) => [row.date, row]));
  const lookback = Math.max(30, Number(options.days) || 120);
  let best = 0;
  let run = 0;
  const days = [];
  for (let offset = lookback; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset);
    const row = byDate.get(date);
    if (row && row.offDay) continue;
    if (done(row)) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
    if (offset < 7) days.push({ date, done: done(row) });
  }
  // Today is still open, so a gap today does not end the run.
  let current = 0;
  for (let offset = 0; offset <= lookback; offset += 1) {
    const date = addDays(today, -offset);
    const row = byDate.get(date);
    if (row && row.offDay) continue;
    if (done(row)) current += 1;
    else if (offset === 0) continue;
    else break;
  }
  return { current, best: Math.max(best, current), days };
}
