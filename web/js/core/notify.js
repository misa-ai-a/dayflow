/**
 * Alerts bridge. Native keeps the alarms; the page owns the words and timing.
 * Contract: docs/ALERTS-BRIDGE.md (branch feature/notifications, f4e6cbc).
 *
 *   window.DayflowAlerts = {
 *     setPlan(json), setSettings(json), getSettings(), pendingActions(),
 *     clearActions(), firedToday(), permissionState(), requestPermission(),
 *     exactAlarmSettings(), testNotification(type)
 *   }
 *   window.__dayflowAlerts(method, payload)  - plan | settings | permission | action | test
 *
 * Without the bridge every call is a no-op and the app keeps its in-app
 * reminders. Nothing here throws.
 */
import { t } from './i18n.js';
import { addDays } from './time.js';

/** Native type names, in the order the priority table lists them. */
export const ALERT_TYPES = Object.freeze(['morning', 'blockSoon', 'blockMissed', 'habit', 'evening', 'night', 'streak', 'steps', 'weekly']);

export const ALERT_DEFAULTS = Object.freeze({
  morning: true,
  blockSoon: true,
  blockMissed: true,
  habit: true,
  evening: true,
  night: true,
  streak: true,
  steps: true,
  weekly: true,
});

/** Fallback priority per type: 1 is the most important. */
export const ALERT_PRIORITY = Object.freeze({
  streak: 1, night: 2, blockMissed: 3, blockSoon: 4, morning: 5, habit: 6, evening: 7, steps: 8, weekly: 9,
});

export const ALERT_CAP = Object.freeze({ kam: 3, normal: 6, zyada: 10 });

const CAP_ALIAS = Object.freeze({ low: 'kam', normal: 'normal', high: 'zyada' });

export function capOf(value) {
  const named = CAP_ALIAS[value] || value;
  return ALERT_CAP[named] ? named : 'normal';
}

export function alertBridge() {
  const bridge = typeof window !== 'undefined' ? window.DayflowAlerts : null;
  return bridge && typeof bridge.setSettings === 'function' ? bridge : null;
}

/** Settings exactly as native reads them. */
export function notificationSettings(prefs) {
  const saved = (prefs && prefs.notifications) || {};
  const reminders = (prefs && prefs.reminders) || {};
  const types = {};
  for (const key of ALERT_TYPES) {
    types[key] = saved.types && typeof saved.types[key] === 'boolean' ? saved.types[key] : ALERT_DEFAULTS[key];
  }
  return {
    quietFrom: reminders.quietFrom || '22:00',
    quietTo: reminders.quietTo || '07:00',
    cap: capOf(saved.cap || saved.volume),
    types,
  };
}

/** Back-compat shape used by the Settings screen. */
export function notificationSpec(prefs, locale = 'en') {
  const settings = notificationSettings(prefs);
  const strings = { title: t(locale, 'notify.title') };
  for (const key of ALERT_TYPES) strings[key] = t(locale, 'notify.' + key);
  return { types: settings.types, quiet: { from: settings.quietFrom, to: settings.quietTo }, cap: settings.cap, locale, strings };
}

const clockMinutes = (clock) => {
  const [h, m] = String(clock || '00:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
};

const minutesClock = (minutes) => {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  return String(Math.floor(clamped / 60)).padStart(2, '0') + ':' + String(clamped % 60).padStart(2, '0');
};

const weekdayIndex = (date) => {
  const parsed = new Date(String(date) + 'T12:00:00');
  return Number.isFinite(parsed.getTime()) ? parsed.getDay() : 0;
};

const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** A saved clock value, or the fallback when it is missing or malformed. */
function clockOr(value, fallback) {
  const match = CLOCK.exec(String(value || '').trim());
  if (!match) return fallback;
  return String(match[1]).padStart(2, '0') + ':' + match[2];
}

/**
 * Every time in the plan comes from the person, not from this file: the morning
 * brief from their wake time, the night check-in fifteen minutes before bed, the
 * streak warning forty-five minutes before it, and the evening check and weekly
 * summary from Settings.
 */
export function reminderTimes(state) {
  const profile = (state && state.profile) || {};
  const reminders = (state && state.prefs && state.prefs.reminders) || {};
  const wake = clockOr(profile.wake, '07:00');
  const bed = clockOr(profile.bed, '22:00');
  return {
    wake,
    evening: clockOr(reminders.evening, '19:30'),
    night: minutesClock(clockMinutes(bed) - 15),
    streak: minutesClock(clockMinutes(bed) - 45),
    weekly: clockOr(reminders.weekly, '20:00'),
    weeklyDay: Number.isInteger(reminders.weeklyDay) ? reminders.weeklyDay : 0,
  };
}

/**
 * The whole plan native arms: channels, one-off items, repeating items, the
 * return nudge and the steps thresholds. It covers the next few days, not only
 * today, because a day the app is never opened still has to remind the person.
 */
export function alertPlan(state, locale = 'en', options = {}) {
  const settings = notificationSettings(state && state.prefs);
  const times = reminderTimes(state);
  const today = (state && state.today) || '';
  const horizon = Math.max(1, Math.min(7, Number(options.days) || 3));
  const T = (key, vars) => t(locale, 'notify.' + key, vars);
  const items = [];
  const add = (item) => {
    const type = item.type;
    if (!settings.types[type]) return;
    items.push({
      route: 'today',
      priority: ALERT_PRIORITY[type] || 5,
      actions: [{ kind: 'open', label: 'Kholo' }],
      ...item,
    });
  };

  for (let offset = 0; offset < horizon; offset += 1) {
    const date = today ? addDays(today, offset) : '';
    if (!date) break;
    const day = state && state.days ? state.days[date] : null;
    const blocks = ((day && day.blocks) || []).filter((b) => !b.locked && b.source !== 'lock');
    const pending = blocks.filter((b) => !b.status || b.status === 'unknown');

    // Morning: the real brief when the day is planned, and the nudge to make one
    // when it is not. Both land at the person's own wake time.
    if (pending.length) {
      add({
        id: 'morning-' + date, type: 'morning', at: date + 'T' + times.wake,
        title: T('title'), body: T('morning', { blocks: pending.length, first: pending[0].startLabel || minutesClock(pending[0].start || 0) }),
      });
    } else {
      add({
        id: 'morning-plan-' + date, type: 'morning', at: date + 'T' + times.wake,
        title: T('title'), body: T('morningPlan'),
      });
    }

    for (const block of pending.slice(0, 8)) {
      const startLabel = block.startLabel || minutesClock(block.start || 0);
      const at = clockMinutes(startLabel) - 5;
      if (at <= 0) continue;
      add({
        id: 'soon-' + date + '-' + block.id, type: 'blockSoon', at: date + 'T' + minutesClock(at),
        title: T('title'), body: T('blockSoon', { label: block.label }),
        actions: [{ kind: 'done', label: 'Ho gaya' }, { kind: 'snooze', label: 'Snooze' }],
      });
    }

    // A block whose time has run out without a status is the one thing worth
    // interrupting for. Native drops an item whose moment has already gone, so
    // this never queues up old news.
    for (const block of blocks.slice(0, 12)) {
      if (block.status === 'done' || block.status === 'partial' || block.status === 'skipped') continue;
      const endLabel = block.endLabel || minutesClock(block.end || 0);
      const at = clockMinutes(endLabel) + 5;
      if (at >= 24 * 60) continue;
      add({
        id: 'missed-' + date + '-' + block.id, type: 'blockMissed', at: date + 'T' + minutesClock(at),
        title: T('title'), body: T('blockMissed', { label: block.label }),
        actions: [{ kind: 'shift', label: 'Aage shift' }, { kind: 'done', label: 'Ho gaya' }],
      });
    }

    add({ id: 'evening-' + date, type: 'evening', at: date + 'T' + times.evening, title: T('title'), body: T('evening'), route: 'journal' });
    add({ id: 'night-' + date, type: 'night', at: date + 'T' + times.night, title: T('title'), body: T('night'), route: 'journal' });
    add({ id: 'streak-' + date, type: 'streak', at: date + 'T' + times.streak, title: T('title'), body: T('streakPlain'), route: 'progress' });
  }

  if (settings.types.habit) {
    for (const habit of (state && state.habits) || []) {
      if (habit.pausedAt || habit.archivedAt) continue;
      items.push({
        id: 'habit-' + habit.id, type: 'habit', time: habit.reminderAt || '21:00', days: [0, 1, 2, 3, 4, 5, 6],
        title: T('title'), body: T('habit', { habit: habit.name || habit.label }), route: 'habits',
        group: 'habit-' + habit.id, priority: ALERT_PRIORITY.habit,
        actions: [{ kind: 'done', label: 'Ho gaya' }, { kind: 'snooze', label: 'Snooze' }], snooze: 10,
      });
    }
  }

  // The weekly summary repeats on one weekday of the person's choosing, so it
  // survives weeks the app is never opened.
  add({
    id: 'weekly', type: 'weekly', time: times.weekly, days: [times.weeklyDay],
    title: T('title'), body: T('weekly', { percent: 0 }), route: 'progress',
  });

  return {
    channels: {
      morning: T('chMorning'),
      blockSoon: T('chBlockSoon'),
      blockMissed: T('chBlockMissed'),
      habit: T('chHabit'),
      evening: T('chEvening'),
      night: T('chNight'),
      streak: T('chStreak'),
      steps: T('chSteps'),
      weekly: T('chWeekly'),
    },
    items,
    returnNudge: settings.types.morning ? {
      time: '10:00', title: T('returnTitle'), body: T('returnBody'), route: 'today',
      actions: [{ kind: 'open', label: 'Kholo' }],
    } : null,
    stepsMilestone: settings.types.steps ? {
      thresholds: [7000, 10000], title: T('title'), body: T('steps', { steps: '{steps}' }), route: 'progress',
      actions: [{ kind: 'open', label: 'Dekho' }],
    } : null,
    weekday: weekdayIndex(today),
  };
}

/** Hand settings and plan to the device. Always returns what was asked for. */
export function applyNotifications(prefs, locale = 'en', plan = null) {
  const settings = notificationSettings(prefs);
  const bridge = alertBridge();
  if (!bridge) return { applied: false, settings, plan };
  try {
    // Native takes JSON text, not an object: a JS object reaches Java as
    // "[object Object]", which would parse to nothing.
    bridge.setSettings(JSON.stringify(settings));
    if (plan && typeof bridge.setPlan === 'function') bridge.setPlan(JSON.stringify(plan));
    return { applied: true, settings, plan };
  } catch (error) {
    return { applied: false, settings, plan };
  }
}

/** { permission, exactAlarms, platform } from native, or a safe default. */
export function alertPermission() {
  const bridge = alertBridge();
  if (!bridge || typeof bridge.permissionState !== 'function') return { permission: 'unknown', exactAlarms: 'unknown', platform: 'web' };
  try {
    return bridge.permissionState() || { permission: 'unknown', exactAlarms: 'unknown', platform: 'android' };
  } catch (error) {
    return { permission: 'unknown', exactAlarms: 'unknown', platform: 'android' };
  }
}

const SOON = /^soon-(\d{4}-\d{2}-\d{2})-(.+)$/;
const MISSED = /^missed-(\d{4}-\d{2}-\d{2})-(.+)$/;
const HABIT = /^habit-(.+)$/;

/** Where a shifted block should land: the next five-minute mark from now. */
function shiftTarget(clock = () => new Date()) {
  const now = clock();
  const minutes = now.getHours() * 60 + now.getMinutes();
  return Math.min(23 * 60 + 55, Math.ceil(minutes / 5) * 5 + 5);
}

async function applyOne(actions, entry) {
  const id = String((entry && entry.id) || '');
  const kind = String((entry && entry.action) || '');
  const block = SOON.exec(id) || MISSED.exec(id);
  if (block && kind === 'done') {
    await actions.markBlock(block[2], 'done', block[1]);
    return true;
  }
  if (block && kind === 'shift') {
    await actions.moveBlock(block[2], shiftTarget(), block[1]);
    return true;
  }
  const habit = HABIT.exec(id);
  if (habit && kind === 'done') {
    await actions.logHabit(habit[1], 'done');
    return true;
  }
  return false;
}

/**
 * Button presses from notifications, applied now that the page is back.
 * Native queues them because a closed WebView cannot change the data; this is
 * the other half. Resolves with how many were applied.
 */
export function applyPendingActions(actions) {
  const bridge = alertBridge();
  if (!bridge || typeof bridge.pendingActions !== 'function' || !actions) return Promise.resolve(0);
  let list = [];
  try {
    const raw = bridge.pendingActions();
    list = JSON.parse(typeof raw === 'string' ? raw : '[]');
  } catch (error) {
    return Promise.resolve(0);
  }
  if (!Array.isArray(list) || !list.length) return Promise.resolve(0);
  return (async () => {
    let applied = 0;
    for (const entry of list) {
      try {
        if (await applyOne(actions, entry)) applied++;
      } catch (error) {
        // A stale action (block gone, habit archived) must not block the rest.
      }
    }
    try { bridge.clearActions(); } catch (error) { /* nothing else to do */ }
    return applied;
  })();
}
