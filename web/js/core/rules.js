/**
 * Planora scheduling engine - pure, deterministic, clock-injected.
 *
 * Contract (docs/RULES.md):
 *   input  -> now, zone, date, profile version, mode + expiry, confirmed sleep,
 *             windows, locks, active goals, task dependencies, previous events
 *   output -> placed[], unplaced[{id,reason}], conflicts[], changes[], ruleVersion
 *
 * Intervals are half-open [start,end) in integer minutes from local midnight.
 * Precedence: safety & recovery > sleep & meals > fixed obligations >
 * essential work & recall > movement > optional challenges.
 */
import {
  parseClock, formatClock, sortByStart, overlaps, overlapMinutes,
  subtractIntervals, mergeIntervals, duration, MINUTES_PER_DAY,
} from './time.js';

export const RULE_VERSION = '1.0.1';

/** A block shorter than this is not a plan: it is a fragment. */
export const MIN_BLOCK = 15;
export const MAX_BLOCK = 60;
// Nothing in a day should sit empty for longer than this.
export const MAX_GAP = 120;

export const REASON = Object.freeze({
  SLEEP_HOLD: 'SLEEP_HOLD',
  LOCK_CONFLICT: 'LOCK_CONFLICT',
  LATE_START: 'LATE_START',
  RECOVERY: 'RECOVERY',
  PORTABLE_ONLY: 'PORTABLE_ONLY',
  MICRO_FIT: 'MICRO_FIT',
  LOW_ENERGY: 'LOW_ENERGY',
  GAP_FILL: 'GAP_FILL',
  GAP_FILL_TRAVEL: 'GAP_FILL_TRAVEL',
  NO_WINDOW: 'NO_WINDOW',
  MEAL_LATE: 'MEAL_LATE',
  CUTOFF: 'CUTOFF',
  USER_EDIT: 'USER_EDIT',
});

/** Precedence tiers. Lower number = placed earlier. */
export const TIER = Object.freeze({
  RECOVERY: 10,
  MEAL: 20,
  FIXED: 30,
  ESSENTIAL: 40,
  RECALL: 50,
  MOVEMENT: 35,
  OPTIONAL: 70,
});

export const KIND_TIER = Object.freeze({
  recovery: TIER.RECOVERY,
  meal: TIER.MEAL,
  fixed: TIER.FIXED,
  class: TIER.FIXED,
  essential: TIER.ESSENTIAL,
  dpp: TIER.ESSENTIAL,
  recall: TIER.RECALL,
  revision: TIER.RECALL,
  movement: TIER.MOVEMENT,
  optional: TIER.OPTIONAL,
  rest: TIER.RECOVERY,
});

// On a recovery day the day still ends: meals and the wind-down stay, work goes.
const ESSENTIAL_ON_RECOVERY = new Set(['recovery', 'rest', 'meal', 'wind-down']);
// A day off is a day without work, not a day without food.
const ESSENTIAL_ON_OFF = new Set(['recovery', 'rest', 'meal', 'wind-down']);

function clampInt(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(label + ' must be an integer in ' + min + '..' + max + ', got ' + JSON.stringify(value));
  }
  return value;
}

function toMinutes(value, label) {
  if (Number.isInteger(value)) return value;
  if (typeof value === 'string') return parseClock(value);
  throw new Error(label + ' must be an integer minute count or "HH:MM"');
}

function normaliseTask(task, index) {
  if (!task || typeof task.id !== 'string' || !task.id) throw new Error('Task at index ' + index + ' needs a string id');
  if (typeof task.label !== 'string' || !task.label) throw new Error('Task ' + task.id + ' needs a label');
  const kind = task.kind || 'essential';
  // An hour is as long as one sitting gets. A class is a class, and a meal is a
  // meal; everything else is a piece of work a person sits through.
  const raw = clampInt(task.minutes, 1, 24 * 60, 'Task ' + task.id + ' minutes');
  const minutes = (kind === 'class' || kind === 'meal') ? raw : Math.min(raw, MAX_BLOCK);
  const tier = task.priority != null ? clampInt(task.priority, 0, 999, 'Task ' + task.id + ' priority')
    : (KIND_TIER[kind] != null ? KIND_TIER[kind] : TIER.ESSENTIAL);
  return {
    id: task.id,
    label: task.label,
    kind,
    minutes,
    microMinutes: task.microMinutes == null ? null : clampInt(task.microMinutes, 1, minutes, 'Task ' + task.id + ' microMinutes'),
    tier,
    order: task.order == null ? null : Number(task.order),
    deps: Array.isArray(task.deps) ? task.deps.slice() : [],
    deadline: task.deadline == null ? null : toMinutes(task.deadline, 'Task ' + task.id + ' deadline'),
    notBefore: task.notBefore == null ? null : toMinutes(task.notBefore, 'Task ' + task.id + ' notBefore'),
    portable: task.portable === true,
    splittable: task.splittable === true,
    minChunk: task.minChunk == null ? 15 : clampInt(task.minChunk, 5, minutes, 'Task ' + task.id + ' minChunk'),
    droppableOnHeavy: task.droppableOnHeavy === true,
    tags: Array.isArray(task.tags) ? task.tags.slice() : [],
    topic: task.topic || null,
    subject: task.subject || null,
  };
}

function normaliseInterval(raw, label) {
  const start = toMinutes(raw.start, label + ' start');
  let end = toMinutes(raw.end, label + ' end');
  if (end <= start) end += MINUTES_PER_DAY; // overnight interval, absolute
  if (end <= start) throw new Error(label + ' must end after it starts');
  return { start, end };
}

function stableOrder(a, b) {
  // Precedence first, then the builder's own order inside a tier. Meals are
  // protected before any class can claim the hour they belong to.
  if (a.tier !== b.tier) return a.tier - b.tier;
  const ao = a.order == null ? Number.MAX_SAFE_INTEGER : a.order;
  const bo = b.order == null ? Number.MAX_SAFE_INTEGER : b.order;
  if (ao !== bo) return ao - bo;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Find the earliest gap that can hold `minutes` at or after `earliest`. */
function earliestFit(free, minutes, earliest, deadline) {
  const sorted = sortByStart(free);
  for (const gap of sorted) {
    const start = Math.max(gap.start, earliest);
    if (deadline != null && start + minutes > deadline) continue;
    if (gap.end - start >= minutes) return { start, end: start + minutes };
  }
  return null;
}

function occupy(free, block) {
  return subtractIntervals(free, [{ start: block.start, end: block.end }]);
}

/**
 * Split a task across gaps when it is splittable and no single gap fits.
 * Returns array of placed pieces (>= minChunk each) or null.
 */
function splitFit(free, task, earliest, deadline) {
  const chunks = [];
  let remaining = task.minutes;
  for (const gap of sortByStart(free)) {
    if (remaining <= 0) break;
    const start = Math.max(gap.start, earliest);
    const limit = deadline == null ? gap.end : Math.min(gap.end, deadline);
    const room = limit - start;
    if (room < Math.max(task.minChunk, MIN_BLOCK)) continue;
    const take = Math.min(room, remaining);
    if (remaining - take > 0 && remaining - take < task.minChunk) {
      // avoid leaving an unusable tail: take enough to finish or skip this gap
      if (room >= remaining) { chunks.push({ start, end: start + remaining }); remaining = 0; break; }
      // A meal is the exception: a 20-minute gap is a breakfast, not a tail to
      // throw away. It takes what the gap has and is done.
      if (task.kind === 'meal') { chunks.push({ start, end: start + take }); remaining = 0; break; }
      continue;
    }
    chunks.push({ start, end: start + take });
    remaining -= take;
  }
  return remaining === 0 && chunks.length ? chunks : null;
}

/**
 * planDay - place flexible demands around locked ones.
 * @param {object} input see docs/ARCHITECTURE.md "Engine contract"
 * @returns {{placed:Array,unplaced:Array,conflicts:Array,changes:Array,ruleVersion:string,free:Array,coverage:object}}
 */
export function planDay(input) {
  if (!input || typeof input !== 'object') throw new Error('planDay needs an input object');
  const now = clampInt(input.now == null ? 0 : input.now, 0, 3 * MINUTES_PER_DAY, 'now');
  const wake = toMinutes(input.wake == null ? '07:00' : input.wake, 'wake');
  let bed = toMinutes(input.bed == null ? '22:00' : input.bed, 'bed');
  if (bed <= wake) bed += MINUTES_PER_DAY;
  const mode = input.mode || 'normal';
  const heavy = input.heavy === true;
  // A plan built for the first time today starts now, not this morning: an
  // afternoon build does not invent a 07:30 breakfast and three classes that
  // already happened. A rebuild of an existing plan keeps them, marked past.
  const fresh = input.fresh === true;
  // Nothing that needs thinking starts in the last hour before bed: a five
  // minute recall at 21:45 is not a plan, it is clutter. Meals, rest and the
  // wind-down are the only things that belong there.
  const studyCutoff = Math.max(0, bed - 60);
  const AFTER_CUTOFF = new Set(['meal', 'rest', 'wind-down', 'class', 'recovery']);
  const dateKey = input.date || null;

  const locks = (input.locks || []).map((raw, i) => {
    const iv = normaliseInterval(raw, 'Lock ' + (raw.id || i));
    return {
      id: raw.id || 'lock-' + i,
      label: raw.label || 'Fixed commitment',
      kind: raw.kind || 'fixed',
      locked: true,
      start: iv.start,
      end: iv.end,
      tier: TIER.FIXED,
    };
  });
  const completed = (input.completed || []).map((raw, i) => {
    const iv = normaliseInterval(raw, 'Completed ' + (raw.id || i));
    return { id: raw.id || 'done-' + i, label: raw.label || 'Completed', start: iv.start, end: iv.end, done: true };
  });

  // Lock conflicts are surfaced, never silently resolved.
  const conflicts = [];
  const orderedLocks = sortByStart(locks);
  for (let i = 0; i < orderedLocks.length; i += 1) {
    for (let j = i + 1; j < orderedLocks.length; j += 1) {
      if (!overlaps(orderedLocks[i], orderedLocks[j])) continue;
      conflicts.push({
        a: orderedLocks[i].id,
        b: orderedLocks[j].id,
        aLabel: orderedLocks[i].label,
        bLabel: orderedLocks[j].label,
        overlapMinutes: overlapMinutes(orderedLocks[i], orderedLocks[j]),
        resolution: 'user',
      });
    }
  }

  // Availability windows: caller-provided, otherwise wake -> bed.
  const rawWindows = Array.isArray(input.windows) && input.windows.length
    ? input.windows.map((w, i) => normaliseInterval(w, 'Window ' + i))
    : [{ start: wake, end: bed }];
  const windows = mergeIntervals(rawWindows);
  const free0 = subtractIntervals(windows, locks.concat(completed));

  const tasks = (input.tasks || []).map(normaliseTask).map((task) => {
    // A meal has a window, not just a start: lunch belongs between 12:30 and
    // 14:00, so if the day leaves no room in that window it is dropped, never
    // pushed to four in the afternoon.
    if (task.kind === 'meal' && task.notBefore != null && task.deadline == null) {
      // Breakfast is the first thing after waking, not a fixed 07:30 window: a
      // person who wakes at 08:40 still eats. Every other meal keeps its hour.
      const anchor = task.id === 'breakfast' ? Math.max(task.notBefore, wake) : task.notBefore;
      // A meal keeps its window, but it may be eaten in less time: a 20-minute
      // gap between waking and leaving is a real breakfast, and a meal is never
      // dropped for want of five minutes.
      // A meal keeps its window, but it may be eaten in less time: a 20-minute
      // gap between waking and leaving is a real breakfast, and a meal is never
      // dropped for want of five minutes.
      return {
        ...task,
        notBefore: anchor,
        deadline: anchor + 90,
        minChunk: Math.min(15, task.minutes),
        // Only the first meal of the day gets a short version: a rushed
        // breakfast is real, a 15-minute dinner squeezed in at nine is not.
        microMinutes: task.id === 'breakfast' ? Math.min(15, task.minutes) : task.microMinutes,
      };
    }
    // Closing the day belongs at the end of it, not at the first free minute.
    if (task.kind === 'wind-down' && task.notBefore == null) {
      return { ...task, notBefore: Math.max(0, bed - task.minutes) };
    }
    return task;
  });
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const t of tasks) {
    for (const dep of t.deps) if (!byId.has(dep)) throw new Error('Task ' + t.id + ' depends on unknown task ' + dep);
  }

  // TEMPORARY TRACE (input.trace): names exactly where a meal is lost.
  const trace = typeof input.trace === 'function' ? input.trace : null;
  const tlog = (msg) => { if (trace) trace(msg); };
  const changes = [];
  const placed = [];
  const pastBlocks = [];
  const unplaced = [];
  const placedIds = new Set();
  const placedById = new Map();
  let free = free0.map((g) => ({ ...g }));

  // Two-phase placement. Committed demands (recovery, meals, fixed obligations,
  // essential work, recall) are placed first, in their own order; only then do
  // movement and optional challenges take what is left. This keeps a morning
  // walk from eating the 45 minutes lunch needed.
  // Every class claims its own hour before anything that follows a class does:
  // a recall or a DPP placed between two classes used to push the second class
  // forty minutes late, off the timetable it actually has.
  // A class is the one thing on the day with a time the person did not choose:
  // it claims its hour before meals and follow-ups do, so a 12:00 class is not
  // pushed to 13:45 by a lunch that could have been at two.
  const committed = tasks.filter((t) => t.tier <= TIER.RECALL).sort((a, b) => {
    const ac = a.kind === 'class' ? 0 : 1;
    const bc = b.kind === 'class' ? 0 : 1;
    if (ac !== bc) return ac - bc;
    return stableOrder(a, b);
  });
  const flexible = tasks.filter((t) => t.tier > TIER.RECALL).sort(stableOrder);
  const queue = committed.concat(flexible);

  // Heavy day: optional challenges go first, before anything is placed.
  const active = [];
  for (const t of queue) {
    // A class that has already started is not moved to now either: a school day
    // opened at two in the afternoon must not stack three classes into the
    // evening. It stays on the day where it was, marked past.
    if (t.kind === 'class' && t.notBefore != null && (now > t.notBefore + 30 || (fresh && now > t.notBefore))) {
      const start = t.notBefore;
      const end = start + t.minutes;
      // A class that is still running is today's current block, not a memory:
      // only one that has finished is marked past.
      const over = now >= end;
      // A fresh plan does not open with a row that already ended. The class is
      // gone, and so is its recall and its DPP: they depended on it.
      if (fresh && over) {
        unplaced.push({ id: t.id, label: t.label, reason: REASON.LATE_START, detail: 'class-already-over' });
        changes.push({ id: t.id, type: 'dropped', reason: 'LATE_START', before: t.minutes, after: 0 });
        continue;
      }
      pastBlocks.push({
        id: t.id, label: t.label, kind: t.kind, minutes: t.minutes, start, end,
        startLabel: formatClock(start), endLabel: formatClock(end),
        tier: t.tier, locked: false, past: over, running: !over, reason: null, date: dateKey,
        subject: t.subject || null, topic: t.topic || null,
      });
      // The hour is taken even though the row is not "placed": a class that is
      // running right now is still the person's time, and a recall block was
      // landing at 13:50 inside a class that runs 12:00-14:00.
      free = occupy(free, { start, end });
      placedIds.add(t.id);
      continue;
    }
    // A meal that belongs to a time already gone is not moved to now: nobody
    // eats lunch at four. The window is the anchor, the clock is the judge.
    if (t.kind === 'meal' && t.notBefore != null && (now > t.notBefore + 90 || (fresh && now > t.notBefore + 30))) {
      // A fresh plan does not carry a breakfast it never planned: the window is
      // gone, so the meal is simply not on this plan.
      if (fresh) {
        unplaced.push({ id: t.id, label: t.label, reason: REASON.LATE_START, detail: 'meal-window-gone' });
        changes.push({ id: t.id, type: 'dropped', reason: 'LATE_START', before: t.minutes, after: 0 });
        continue;
      }
      // The window has gone, but the meal has not: it stays on the day in its
      // own slot, marked as past, so the person can still tick it off or say it
      // did not happen. Nothing new is ever placed in the past.
      const start = t.notBefore;
      const end = Math.min(start + t.minutes, start + 60);
      pastBlocks.push({
        id: t.id, label: t.label, kind: t.kind, minutes: end - start, start, end,
        startLabel: formatClock(start), endLabel: formatClock(end),
        tier: t.tier, locked: false, past: true, reason: null, date: dateKey,
      });
      placedIds.add(t.id);
      // Not a drop: the meal is on the day, in its own slot. The change list is
      // for what the planner did to the plan, and it did nothing to this one.
      continue;
    }
    if (heavy && t.droppableOnHeavy) {
      unplaced.push({ id: t.id, label: t.label, reason: REASON.NO_WINDOW, detail: 'heavy-day-drop' });
      changes.push({ id: t.id, type: 'dropped', reason: 'HEAVY_DAY', before: t.minutes, after: 0 });
      continue;
    }
    active.push(t);
  }

  const recoveryMode = mode === 'recovery' || mode === 'illness';
  const offMode = mode === 'off';

  // Low energy is its own day, not a label on a normal one: half the work, one
  // heavy subject, a light walk, and one real rest. A plan that looks identical
  // to a normal day is a mode that does nothing.
  if (mode === 'low-energy') {
    let workSeen = 0;
    for (let i = active.length - 1; i >= 0; i -= 1) {
      const task = active[i];
      if (task.kind === 'movement') {
        task.minutes = Math.min(task.minutes, 15);
        continue;
      }
      if (task.kind !== 'study' && task.kind !== 'focus' && task.kind !== 'practice' && task.kind !== 'dpp') continue;
      workSeen += 1;
      if (workSeen > 2) {
        active.splice(i, 1);
        unplaced.push({ id: task.id, label: task.label, reason: REASON.LOW_ENERGY, detail: 'mode:low-energy' });
        changes.push({ id: task.id, type: 'dropped', reason: 'LOW_ENERGY', before: task.minutes, after: 0 });
        continue;
      }
      // The length of a sitting is the person's capacity, not the day's mood:
      // low energy means fewer sittings, never a 30-minute block cut to 15.
      task.microMinutes = Math.min(task.microMinutes || task.minutes, task.minutes);
    }
    active.push({
      id: 'low-energy-rest', label: 'Rest', kind: 'rest', minutes: 20, microMinutes: 20,
      tier: TIER.RECOVERY, order: 998, deps: [], deadline: null, tags: [],
    });
  }

  // The same kind of block never runs straight into itself: a second study
  // sitting waits for a short gap, so the day does not read as one long pile.
  const lastEndByKind = new Map();
  const placeOne = (task, minutes, reasonOverride) => {
    // A block defined short on purpose (a five-minute entry, a two-page micro
    // step) stays short. What is not allowed is shrinking a real block into a
    // fragment: if only ten minutes fit, the block is dropped, not squeezed.
    // Under fifteen minutes only where the product means it: the five-minute
    // entry that gets someone started, and the recall right after a class.
    // A habit is a small daily act by design: two minutes is the whole point of
    // starting small, so it is never treated as a squeezed block.
    const meansIt = task.kind === 'recall' || task.kind === 'recovery' || task.kind === 'rest'
      || task.kind === 'habit' || task.kind === 'wind-down' || task.kind === 'break'
      || (reasonOverride === REASON.MICRO_FIT && task.kind === 'optional');
    if (minutes < MIN_BLOCK && !meansIt) {
      if (task.kind === 'meal') tlog('MEAL ' + task.id + ' DROPPED below-minimum-block (' + minutes + ' < ' + MIN_BLOCK + ')');
      unplaced.push({ id: task.id, label: task.label, reason: REASON.MICRO_FIT, detail: 'below-minimum-block' });
      changes.push({ id: task.id, type: 'dropped', reason: 'MIN_BLOCK', before: minutes, after: 0 });
      return null;
    }
    const sameKindEnd = lastEndByKind.get(task.kind);
    // A class is not a sitting: its time comes from the timetable, so the
    // "never straight into itself" gap does not apply. Two classes that meet at
    // 10:00 meet at 10:00.
    const spaced = task.kind !== 'class' && task.kind !== 'fixed';
    const afterSameKind = sameKindEnd == null || !spaced ? 0 : sameKindEnd + 10;
    const mealOpen = task.kind === 'meal' && task.deadline != null && task.deadline > now
      && task.notBefore != null && now - task.notBefore <= 60;
    const earliest = Math.max(mealOpen ? 0 : now, task.notBefore == null ? 0 : task.notBefore, afterSameKind);
    let deadline = task.deadline;
    if (deadline != null && deadline <= earliest && deadline < MINUTES_PER_DAY) deadline = null;
    let fit = earliestFit(free, minutes, earliest, deadline);
    // The last hour before bed is for food, rest and closing the day. A block
    // that could only start in that hour is not a plan, it is clutter.
    if (fit && fit.start >= studyCutoff && !AFTER_CUTOFF.has(task.kind)) {
      unplaced.push({ id: task.id, label: task.label, reason: REASON.CUTOFF, detail: 'after-cutoff' });
      changes.push({ id: task.id, type: 'dropped', reason: 'CUTOFF', before: minutes, after: 0 });
      return 'cutoff';
    }
    if (task.kind === 'meal') tlog('MEAL ' + task.id + ' placeOne(' + minutes + ') earliest=' + earliest + ' deadline=' + deadline + ' -> ' + (fit ? fit.start + '-' + fit.end : 'NO FIT'));
    if (fit) {
      const block = {
        id: task.id,
        label: task.label,
        kind: task.kind,
        minutes,
        start: fit.start,
        end: fit.end,
        startLabel: formatClock(fit.start),
        endLabel: formatClock(fit.end),
        tier: task.tier,
        locked: false,
        topic: task.topic,
        subject: task.subject,
        reason: reasonOverride || null,
        date: dateKey,
      };
      // A long sitting is followed by ten minutes that stay empty, so the plan
      // itself leaves room for a break instead of packing the next block on.
      // A class owns its hour and hands the next one straight on: a timetable
      // that ends at 10:00 starts the next class at 10:00, not at 10:10.
      const breathing = minutes >= 50 && task.kind !== 'class' && task.kind !== 'fixed';
      const withGap = breathing ? { start: block.start, end: block.end + 10 } : block;
      free = occupy(free, withGap);
      lastEndByKind.set(task.kind, block.end);
      placed.push(block);
      placedIds.add(task.id);
      placedById.set(task.id, block);
      return block;
    }
    return null;
  };

  // A five-minute entry point for a no-motivation day, before everything else.
  if (mode === 'no-motivation') {
    const entry = {
      id: 'entry-5',
      label: input.entryLabel || 'Just start for 5 minutes, then decide',
      kind: 'recovery',
      minutes: 5,
      microMinutes: null,
      tier: TIER.RECOVERY,
      order: -1,
      deps: [],
      deadline: null,
      notBefore: null,
      portable: true,
      splittable: false,
      minChunk: 5,
      droppableOnHeavy: false,
      tags: ['exit-allowed'],
    };
    const block = placeOne(entry, 5, null);
    if (block) block.exitAllowed = true;
    else unplaced.push({ id: entry.id, label: entry.label, reason: REASON.NO_WINDOW, detail: 'no-gap-for-entry' });
  }

  for (const task of active) {
    if (recoveryMode && !ESSENTIAL_ON_RECOVERY.has(task.kind)) {
      // The minutes travel with the pause: "3 things paused" without a size
      // reads like nothing was lost, and the day's total has to say what it
      // would have held.
      unplaced.push({ id: task.id, label: task.label, reason: REASON.RECOVERY, detail: 'mode:' + mode, needsMinutes: task.minutes });
      continue;
    }
    if (offMode && !ESSENTIAL_ON_OFF.has(task.kind)) {
      unplaced.push({ id: task.id, label: task.label, reason: REASON.RECOVERY, detail: 'mode:off', needsMinutes: task.minutes });
      continue;
    }
    if (mode === 'travel' && !task.portable && task.kind !== 'meal' && task.kind !== 'wind-down') {
      unplaced.push({ id: task.id, label: task.label, reason: REASON.PORTABLE_ONLY, detail: 'mode:travel', needsMinutes: task.minutes });
      continue;
    }
    const missingDep = task.deps.find((dep) => !placedIds.has(dep));
    if (missingDep) {
      unplaced.push({ id: task.id, label: task.label, reason: REASON.NO_WINDOW, detail: 'dependency-unplaced:' + missingDep });
      continue;
    }
    // A meal whose window is still open belongs to the slot it was given, even
    // if the app was opened a little later: at 09:11 the 08:40 breakfast is a
    // fact about the morning, not something the clock deletes. Once the window
    // has passed, the meal is gone and the day re-anchors as usual.
    // "Open" means the slot is close enough to now to be true: a breakfast
    // half an hour ago is the morning, a dinner three hours ago is not today's
    // plan and the day re-anchors instead.
    const mealWindowOpen = task.kind === 'meal' && task.deadline != null && task.deadline > now
      && task.notBefore != null && now - task.notBefore <= 60;
    const floor = mealWindowOpen ? 0 : now;
    const earliest = Math.max(floor, task.notBefore == null ? 0 : task.notBefore);
    if (task.kind === 'meal') {
      tlog('MEAL ' + task.id + ' now=' + now + ' notBefore=' + task.notBefore + ' deadline=' + task.deadline
        + ' minutes=' + task.minutes + ' earliest=' + earliest
        + ' free=' + JSON.stringify(free.map((g) => [g.start, g.end])));
    }
    if (task.deadline != null && task.deadline <= earliest) {
      if (task.kind === 'meal') tlog('MEAL ' + task.id + ' DROPPED at deadline-passed (deadline ' + task.deadline + ' <= earliest ' + earliest + ')');
      unplaced.push({ id: task.id, label: task.label, reason: REASON.LATE_START, detail: 'deadline-passed' });
      continue;
    }
    // Dependency ordering: a dependent task starts no earlier than its last dependency end.
    const depEnd = task.deps.reduce((max, dep) => {
      const b = placedById.get(dep);
      return b ? Math.max(max, b.end) : max;
    }, 0);
    const effective = { ...task, notBefore: Math.max(earliest, depEnd) };
    if (effective.notBefore >= studyCutoff && !AFTER_CUTOFF.has(task.kind)) {
      unplaced.push({ id: task.id, label: task.label, reason: REASON.CUTOFF, detail: 'after-cutoff' });
      changes.push({ id: task.id, type: 'dropped', reason: 'CUTOFF', before: task.minutes, after: 0 });
      continue;
    }

    const wholeBlock = placeOne(effective, task.minutes, null);
    if (wholeBlock === 'cutoff') continue;
    if (wholeBlock) {
      if (task.kind === 'meal') tlog('MEAL ' + task.id + ' placed whole');
      continue;
    }
    if (task.kind === 'meal') tlog('MEAL ' + task.id + ' no whole fit (earliest ' + effective.notBefore + ', deadline ' + task.deadline + ', free ' + JSON.stringify(free.map((g) => [g.start, g.end])) + ')');

    // Micro variant before giving up (approved smaller step).
    if (task.microMinutes && task.microMinutes < task.minutes) {
      const microBlock = placeOne(effective, task.microMinutes, REASON.MICRO_FIT);
      if (microBlock === 'cutoff') continue;
      if (microBlock) {
        changes.push({ id: task.id, type: 'shrunk', reason: REASON.MICRO_FIT, before: task.minutes, after: task.microMinutes });
        continue;
      }
    }
    // Splitting across gaps for movement/focus style demands.
    if (task.splittable) {
      const pieces = splitFit(free, task, effective.notBefore, task.deadline);
      if (pieces) {
        let index = 0;
        for (const piece of pieces) {
          index += 1;
          const block = {
            id: task.id + '#' + index,
            parentId: task.id,
            label: task.label,
            kind: task.kind,
            minutes: piece.end - piece.start,
            start: piece.start,
            end: piece.end,
            startLabel: formatClock(piece.start),
            endLabel: formatClock(piece.end),
            tier: task.tier,
            locked: false,
            reason: REASON.MICRO_FIT,
            date: dateKey,
          };
          free = occupy(free, block);
          placed.push(block);
        }
        placedIds.add(task.id);
        changes.push({ id: task.id, type: 'split', reason: REASON.MICRO_FIT, before: task.minutes, after: pieces.map((p) => p.end - p.start) });
        continue;
      }
    }
    // No space: explain why.
    if (task.kind === 'meal') tlog('MEAL ' + task.id + ' DROPPED after all fallbacks');
    const totalFree = free.reduce((sum, g) => sum + Math.max(0, g.end - Math.max(g.start, earliest)), 0);
    const blockedByLock = locks.some((l) => l.end > earliest && l.start < (task.deadline == null ? bed : task.deadline));
    const reason = totalFree < task.minutes && blockedByLock ? REASON.LOCK_CONFLICT : REASON.NO_WINDOW;
    unplaced.push({
      id: task.id,
      label: task.label,
      reason,
      detail: totalFree < task.minutes ? 'insufficient-time' : 'no-contiguous-gap',
      needsMinutes: task.minutes,
      freeMinutes: totalFree,
    });
  }

  placed.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
  const placedMinutes = placed.reduce((sum, b) => sum + duration(b), 0);
  const windowMinutes = windows.reduce((sum, w) => sum + duration(w), 0);

  // Two hours of nothing is not a plan: it is a hole where the day used to be.
  // Whatever the role calls useful - a practice set, reading, a walk, the work
  // itself - goes into a hole this size, until no hole is longer than two hours.
  const fillers = Array.isArray(input.fillers) ? input.fillers.filter((f) => f && f.label) : [];
  // A day off is a day off: filling it with practice and revision is the same
  // as not having the mode at all. The gaps stay, and the plan says they are
  // the person's own time.
  if (fillers.length && !offMode && !recoveryMode) {
    let fillerIndex = 0;
    let guard = 0;
    while (guard < 24) {
      guard += 1;
      free.sort((a, b) => a.start - b.start);
      const gap = free.find((g) => g.end - g.start > MAX_GAP);
      if (!gap) break;
      // Do not put the same activity straight after itself: a gap is filled
      // with something else, not with more of the block that just ended.
      let filler = null;
      for (let attempt = 0; attempt < fillers.length; attempt += 1) {
        const candidate = fillers[(fillerIndex + attempt) % fillers.length];
        const before = placed.filter((b) => b.end === gap.start).map((b) => b.kind);
        const after = placed.filter((b) => b.start === gap.end).map((b) => b.kind);
        if (before.includes(candidate.kind) || after.includes(candidate.kind)) continue;
        filler = candidate;
        fillerIndex += attempt + 1;
        break;
      }
      if (!filler) {
        filler = fillers[fillerIndex % fillers.length];
        fillerIndex += 1;
      }
      // Never fill a stretch that has already gone by: what is past is past.
      const start = Math.max(gap.start, now);
      const available = gap.end - start;
      if (available < MIN_BLOCK) {
        free.splice(free.indexOf(gap), 1);
        continue;
      }
      const length = Math.max(MIN_BLOCK, Math.min(MAX_BLOCK, available - MAX_GAP + MIN_BLOCK));
      const block = {
        id: 'fill-' + guard,
        label: filler.label,
        kind: filler.kind || 'optional',
        minutes: Math.min(length, available),
        start,
        end: start + Math.min(length, available),
        startLabel: formatClock(start),
        endLabel: formatClock(start + Math.min(length, available)),
        tier: TIER.OPTIONAL,
        locked: false,
        reason: mode === 'travel' ? REASON.GAP_FILL_TRAVEL : REASON.GAP_FILL,
        date: dateKey,
        filled: true,
      };
      if (block.minutes < MIN_BLOCK) break;
      placed.push(block);
      const next = [];
      if (start > gap.start) next.push({ start: gap.start, end: start });
      if (block.end < gap.end) next.push({ start: block.end, end: gap.end });
      free.splice(free.indexOf(gap), 1, ...next.filter((g) => g.end - g.start > 0));
    }
  }

  // Meals are not optional. A day can run long, a class can eat the evening, and
  // dinner still happens: a meal the engine could not fit is placed after the
  // last block and marked late, instead of vanishing from the plan.
  const lastEndNow = () => {
    let last = 0;
    for (const b of placed) last = Math.max(last, b.end);
    for (const b of pastBlocks) last = Math.max(last, b.end);
    return last;
  };
  for (const task of tasks.filter((t) => t.kind === 'meal')) {
    if (placedIds.has(task.id)) continue;
    const drop = unplaced.find((u) => u.id === task.id);
    if (!drop) continue;
    // A meal whose window is gone before the plan was made is not late, it is
    // over: a fresh plan does not eat breakfast at four. Only a meal with no
    // room left in a day that is simply full gets the late slot.
    if (drop.detail === 'meal-window-gone') continue;
    if (drop.reason !== REASON.NO_WINDOW) continue;
    const start = Math.max(lastEndNow(), task.notBefore == null ? 0 : task.notBefore, now);
    const end = start + task.minutes;
    placed.push({
      id: task.id,
      label: task.label,
      kind: task.kind,
      minutes: task.minutes,
      start,
      end,
      startLabel: formatClock(start),
      endLabel: formatClock(end),
      tier: task.tier,
      locked: false,
      topic: null,
      subject: null,
      reason: REASON.MEAL_LATE,
      late: true,
      date: dateKey,
    });
    placedIds.add(task.id);
    placedById.set(task.id, { start, end });
    const at = unplaced.findIndex((u) => u.id === task.id);
    if (at >= 0) unplaced.splice(at, 1);
    changes.push({ id: task.id, type: 'moved', reason: 'MEAL_LATE', before: task.minutes, after: task.minutes });
  }
  placed.sort((a, b) => a.start - b.start);

  return {
    placed,
    pastBlocks,
    unplaced,
    conflicts,
    changes,
    ruleVersion: RULE_VERSION,
    free: sortByStart(free),
    coverage: {
      placedMinutes,
      windowMinutes,
      unplacedCount: unplaced.length,
      lockedMinutes: locks.reduce((sum, l) => sum + duration(l), 0),
    },
  };
}

/**
 * Where a task the person typed themselves can actually go.
 *
 * The day decides the length, not the number typed into the box: a free window
 * shorter than asked means the task runs for the window (never under a quarter
 * hour), and a window that would leave a sliver behind means the task takes the
 * whole window instead. Nothing is ever placed past bedtime or over another
 * block, which is what a raw "start at the end of the day" rule used to do.
 *
 * @param {{busy:Array<{start:number,end:number}>, minutes:number, from?:number, until?:number}} input
 * @returns {{start:number,end:number,minutes:number,asked:number,changed:null|'shrunk'|'grown'}|null}
 */
export function fitManual(input) {
  const minutes = clampInt(input.minutes, 1, 24 * 60, 'fitManual minutes');
  const from = input.from == null ? 0 : clampInt(input.from, 0, MINUTES_PER_DAY, 'fitManual from');
  let until = input.until == null ? MINUTES_PER_DAY : clampInt(input.until, 0, MINUTES_PER_DAY, 'fitManual until');
  if (until <= from) until = MINUTES_PER_DAY;
  const busy = (input.busy || [])
    .filter((b) => b && Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start)
    .map((b) => ({ start: Math.max(0, b.start), end: Math.min(until, b.end) }))
    .filter((b) => b.end > b.start);
  const windows = subtractIntervals([{ start: from, end: until }], busy);
  const longest = windows.reduce((max, w) => Math.max(max, w.end - w.start), 0);
  if (longest < Math.min(MIN_BLOCK, minutes)) return null;
  // The first window that holds the whole task wins: an asked length is kept
  // when the day can hold it.
  for (const w of windows) {
    if (w.end - w.start >= minutes) {
      const sliver = (w.end - w.start) - minutes;
      // A leftover smaller than a real block is dead time, so the task takes
      // the window instead of leaving fifteen minutes nobody can use.
      if (sliver > 0 && sliver < MIN_BLOCK && w.end - w.start <= MAX_BLOCK) {
        return { start: w.start, end: w.end, minutes: w.end - w.start, asked: minutes, changed: 'grown' };
      }
      return { start: w.start, end: w.start + minutes, minutes, asked: minutes, changed: null };
    }
  }
  // Nothing holds it whole: the longest window is the answer, shortened to fit.
  const best = windows.slice().sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start)[0];
  const given = Math.min(best.end - best.start, MAX_BLOCK);
  if (given < MIN_BLOCK) return null;
  return { start: best.start, end: best.start + given, minutes: given, asked: minutes, changed: 'shrunk' };
}

/** Human sentence for a reason code (English keys; the UI localises them). */
export const REASON_TEXT = Object.freeze({
  SLEEP_HOLD: 'Held for sleep - the plan never borrows from rest.',
  LOCK_CONFLICT: 'A fixed commitment blocks the only window that fits.',
  LATE_START: 'The day already started; this moved to tomorrow.',
  RECOVERY: 'Paused for today because today is a recovery day.',
  PORTABLE_ONLY: 'Needs more than a phone-sized window while travelling.',
  MICRO_FIT: 'Shortened to the smallest useful version.',
  LOW_ENERGY: 'Not today - low energy day.',
  GAP_FILL: 'Added to fill a long empty stretch.',
  MEAL_LATE: 'After the long block - the meal still happens.',
  CUTOFF: 'Too late in the day to start this - tomorrow is the next real slot.',
  GAP_FILL_TRAVEL: 'Travel-sized block - it fits on a phone.',
  NO_WINDOW: 'No window is long enough today.',
  USER_EDIT: 'You changed this yourself.',
  SKIP_MOVED: 'You skipped it earlier, so it came back shorter.',
});

/** Validate that a result never overlaps itself (property used by tests). */
export function assertNoOverlap(placed) {
  const sorted = sortByStart(placed);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].start < sorted[i - 1].end) {
      throw new Error('Overlap: ' + sorted[i - 1].id + ' and ' + sorted[i].id);
    }
  }
  return true;
}
