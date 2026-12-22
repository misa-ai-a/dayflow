/**
 * Day builders: one per role. Each returns an ordered task list plus any fixed
 * locks, ready for planDay(). The student builder lives in student.js and is
 * re-exported here so the app has a single entry point per role.
 */
import { buildStudentDay } from './student.js';
import { planSeeds } from './intent.js';

export { buildStudentDay };

function minutesLater(start, delta) {
  const [h, m] = String(start).split(':').map(Number);
  const total = (h * 60 + m + delta) % 1440;
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

/**
 * Worker: commute, meetings and a focus block, then a shutdown.
 * Meetings and commute are locks (they are not ours to move).
 */
export function buildWorkerDay(opts = {}) {
  const commute = Number.isFinite(opts.commuteMinutes) ? opts.commuteMinutes : 40;
  const focus = Number.isFinite(opts.focusMinutes) ? opts.focusMinutes : 90;
  const meetings = Array.isArray(opts.meetings) && opts.meetings.length
    ? opts.meetings
    : [{ label: 'Standup', start: '09:30', end: '10:00' }, { label: 'Team meeting', start: '11:00', end: '11:45' }];
  const locks = [];
  // The working day itself is a lock, not a gap: nine to six is where the job
  // is, and a plan that leaves it blank reads as four empty hours.
  // Split around lunch: the hours are work, the half hour in the middle is not.
  if (opts.workStart !== false) {
    const label = opts.workLabel || 'Work';
    locks.push({ id: 'work-hours-am', label, start: opts.workStart || '09:00', end: '12:30' });
    locks.push({ id: 'work-hours-pm', label, start: '13:10', end: opts.workEnd || '18:00' });
  }
  if (commute > 0) {
    locks.push({ id: 'commute-out', label: 'Commute', start: opts.commuteOut || '08:00', end: minutesLater(opts.commuteOut || '08:00', commute) });
    locks.push({ id: 'commute-back', label: 'Commute home', start: opts.commuteBack || '18:00', end: minutesLater(opts.commuteBack || '18:00', commute) });
  }
  const workStart = opts.workStart || '09:00';
  const workEnd = opts.workEnd || '18:00';
  meetings.forEach((meeting, i) => {
    // A meeting inside the working day is already inside the work block: a
    // second block there would overlap it on the timeline.
    const inside = meeting.start >= workStart && meeting.end <= workEnd && opts.workStart !== false;
    if (inside) return;
    locks.push({ id: meeting.id || 'meeting-' + (i + 1), label: meeting.label || 'Meeting', start: meeting.start, end: meeting.end });
  });
  const tasks = [
    // Zero means the person said they have no focus time today. A zero-minute
    // block is not a block: it never reaches the planner.
    ...(focus > 0 ? [{ id: 'focus-1', label: 'Mindfulness block', kind: 'essential', minutes: focus, microMinutes: Math.min(25, focus), order: 100, splittable: true, minChunk: Math.min(25, focus) }] : []),
    { id: 'breakfast', label: 'Breakfast', kind: 'meal', minutes: 25, order: 5, notBefore: '07:30' },
    { id: 'lunch', label: 'Lunch', kind: 'meal', minutes: 40, order: 90, notBefore: '12:30' },
    { id: 'dinner', label: 'Dinner', kind: 'meal', minutes: 40, order: 91, notBefore: '19:45' },
    { id: 'movement', label: 'Walk', kind: 'movement', minutes: 20, microMinutes: 8, order: 10, splittable: true, minChunk: 8 },
    { id: 'shutdown', label: 'Shutdown and tomorrow', kind: 'wind-down', minutes: 15, microMinutes: 15, order: 940, droppableOnHeavy: false },
  ];
  return { tasks, locks, variant: { key: 'worker', label: 'Working day', load: 'normal' }, heavy: meetings.length >= 4, breaks: [] };
}

/** Business: client work, admin and one deadline-shaped block. */
export function buildBusinessDay(opts = {}) {
  const client = Number.isFinite(opts.clientMinutes) ? opts.clientMinutes : 120;
  const tasks = [
    { id: 'client', label: 'Client work', kind: 'essential', minutes: client, microMinutes: 30, order: 100, splittable: true, minChunk: 30 },
    { id: 'admin', label: 'Admin and replies', kind: 'optional', minutes: 30, microMinutes: 10, order: 200, droppableOnHeavy: false },
    { id: 'breakfast', label: 'Breakfast', kind: 'meal', minutes: 25, order: 5, notBefore: '07:30' },
    { id: 'lunch', label: 'Lunch', kind: 'meal', minutes: 40, order: 90, notBefore: '13:00' },
    { id: 'dinner', label: 'Dinner', kind: 'meal', minutes: 40, order: 91, notBefore: '19:45' },
    { id: 'movement', label: 'Walk', kind: 'movement', minutes: 15, microMinutes: 5, order: 10, splittable: true, minChunk: 5 },
  ];
  if (opts.deadline) tasks.push({ id: 'deadline', label: opts.deadlineLabel || 'Deadline work', kind: 'essential', minutes: 90, microMinutes: 30, order: 50, deadline: opts.deadline });
  // The business day is a long day too, split around lunch so the middle of it
  // is not a five-hour hole on the timeline.
  const locks = (opts.locks || []).slice();
  if (opts.workStart !== false) {
    locks.push({ id: 'business-hours-am', label: opts.workLabel || 'Dukaan / kaam', start: opts.workStart || '10:00', end: '13:00' });
    locks.push({ id: 'business-hours-pm', label: opts.workLabel || 'Dukaan / kaam', start: '13:40', end: opts.workEnd || '19:30' });
  }
  return { tasks, locks, variant: { key: 'business', label: 'Business day', load: 'normal' }, heavy: false, breaks: [] };
}

/**
 * Homemaker: the day is interruptible, so every flexible block is short and
 * splittable into 10-15 minute pieces.
 */
export function buildHomemakerDay(opts = {}) {
  const tasks = [
    { id: 'kitchen', label: 'Kitchen and meals', kind: 'meal', minutes: 45, order: 90, notBefore: '08:00' },
    { id: 'tidy', label: 'Tidy and reset', kind: 'movement', minutes: 20, microMinutes: 10, order: 10, splittable: true, minChunk: 10 },
    { id: 'personal', label: 'Something for you', kind: 'optional', minutes: 30, microMinutes: 10, order: 300, splittable: true, minChunk: 10 },
    { id: 'breakfast', label: 'Breakfast', kind: 'meal', minutes: 25, order: 5, notBefore: '07:30' },
    { id: 'lunch', label: 'Lunch', kind: 'meal', minutes: 40, order: 95, notBefore: '12:30' },
    { id: 'dinner', label: 'Dinner', kind: 'meal', minutes: 40, order: 96, notBefore: '19:45' },
  ];
  if (opts.focusMinutes) {
    tasks.push({ id: 'focus', label: 'Interruptible focus', kind: 'essential', minutes: opts.focusMinutes, microMinutes: 10, order: 150, splittable: true, minChunk: 10 });
  }
    // The home day has its own long hours; they are work, not empty time.
  const homeLocks = (opts.locks || []).slice();
  if (opts.workStart !== false) {
    homeLocks.push({ id: 'homemaker-hours-am', label: 'Ghar ka kaam', start: opts.workStart || '09:30', end: '13:00' });
    homeLocks.push({ id: 'homemaker-hours-pm', label: 'Ghar ka kaam', start: '14:30', end: opts.workEnd || '19:00' });
  }
return { tasks, locks: homeLocks, variant: { key: 'homemaker', label: 'Home day', load: 'light' }, heavy: false, breaks: [] };
}

/** Mixed: several calendars merged into one lock set, plus flexible work. */
export function buildMixedDay(opts = {}) {
  const worker = buildWorkerDay({ ...opts, meetings: opts.meetings || [] });
  const extra = (opts.locks || []).map((lock, i) => ({ id: lock.id || 'mixed-' + i, ...lock }));
  return {
    tasks: worker.tasks,
    locks: worker.locks.concat(extra),
    variant: { key: 'mixed', label: 'Mixed day', load: 'normal' },
    heavy: worker.locks.length >= 4,
    breaks: [],
  };
}

export function buildCustomDay(opts = {}) {
  const tasks = (opts.tasks || []).map((task, i) => ({ order: i * 10, kind: 'essential', ...task }));
  return { tasks, locks: opts.locks || [], variant: { key: 'custom', label: 'Custom day', load: 'normal' }, heavy: false, breaks: [] };
}

/** Add the intent's tasks on top of the role template, without duplicates. */
function withIntentSeeds(built, intent) {
  const seeds = planSeeds(intent);
  if (!seeds.length) return built;
  const seen = new Set(built.tasks.map((task) => String(task.label).toLowerCase()));
  const ids = new Set(built.tasks.map((task) => task.id));
  const extra = seeds.filter((seed) => !seen.has(seed.label.toLowerCase()) && !ids.has(seed.id));
  if (!extra.length) return built;
  return { ...built, tasks: built.tasks.concat(extra) };
}

/** Pick the builder from the profile's roles. */
export function buildDayForRoles(roles, opts = {}) {
  return withIntentSeeds(pickRoleDay(roles, opts), opts.intent);
}

/**
 * A day for someone whose goal is not a job: habits, fitness, sleep, or nothing
 * chosen yet. It is still a day - meals, a walk, a little reading, a habit slot
 * and a wind-down - because a screen with no blocks is a dead end, not a plan.
 */
function buildLightDay(opts = {}) {
  const tasks = [
    { id: 'light-walk', label: 'Walk or stretch', kind: 'movement', minutes: 20, microMinutes: 10, order: 10, splittable: true, minChunk: 10, tags: ['movement'] },
    { id: 'breakfast', label: 'Breakfast', kind: 'meal', minutes: 25, order: 5, notBefore: '07:30' },
    { id: 'light-read', label: 'Reading', kind: 'optional', minutes: 25, microMinutes: 15, order: 300, splittable: false, minChunk: 15, notBefore: '11:00', tags: ['optional'] },
    { id: 'lunch', label: 'Lunch', kind: 'meal', minutes: 40, order: 90, notBefore: '13:00' },
    { id: 'light-practice', label: 'Practice', kind: 'practice', minutes: 30, microMinutes: 15, order: 420, notBefore: '16:00', tags: [] },
    { id: 'dinner', label: 'Dinner', kind: 'meal', minutes: 40, order: 91, notBefore: '19:45' },
    { id: 'shutdown', label: 'Shutdown and tomorrow', kind: 'wind-down', minutes: 15, microMinutes: 15, order: 940, droppableOnHeavy: false },
  ];
  return { tasks, locks: [], variant: { key: 'light', label: 'Light day', load: 'light' }, heavy: false, breaks: [] };
}

function pickRoleDay(roles, opts) {
  const list = Array.isArray(roles) ? roles : [];
  if (list.includes('student') && opts.classes != null) return { ...buildStudentDay(opts), role: 'student' };
  if (list.includes('mixed')) return { ...buildMixedDay(opts), role: 'mixed' };
  if (list.includes('homemaker')) return { ...buildHomemakerDay(opts), role: 'homemaker' };
  if (list.includes('business')) return { ...buildBusinessDay(opts), role: 'business' };
  if (list.includes('working')) return { ...buildWorkerDay(opts), role: 'working' };
  if (list.includes('custom')) {
    const custom = buildCustomDay(opts);
    // "Apna" with nothing added yet is not an empty page: it is the light day,
    // and the person's own blocks land on top of it.
    if (!custom.tasks || custom.tasks.length === 0) return { ...buildLightDay(opts), role: 'custom' };
    return { ...custom, role: 'custom' };
  }
  // Habits only, fitness only, sleep only, or nothing chosen yet: a real day,
  // not the worker template and not an empty page.
  if (list.length === 0 || list.every((role) => ['habits', 'fitness', 'sleep', 'none'].includes(role))) {
    return { ...buildLightDay(opts), role: list[0] || 'none' };
  }
  return { ...buildWorkerDay(opts), role: 'working' };
}

/** A goal review is offered after fourteen days. */
export function reviewDue(createdOn, today, days = 14) {
  if (!createdOn) return false;
  const diff = (new Date(createdOn + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000;
  return diff <= -days;
}

/** Early / on time / late against the stored wake target, with a tolerance. */
export function punctuality(wake, target, tolerance = 30) {
  const toMinutes = (clock) => {
    const [h, m] = String(clock).split(':').map(Number);
    return h * 60 + m;
  };
  const delta = toMinutes(wake) - toMinutes(target);
  if (Math.abs(delta) <= tolerance) return { status: 'on-time', deltaMinutes: delta };
  return delta < 0 ? { status: 'early', deltaMinutes: delta } : { status: 'late', deltaMinutes: delta };
}
