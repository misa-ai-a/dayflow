import test from 'node:test';
import assert from 'node:assert/strict';
import { ALERT_TYPES, ALERT_DEFAULTS, ALERT_CAP, notificationSpec, notificationSettings, alertPlan, applyNotifications, capOf, sendTestNotification } from '../web/js/core/notify.js';
import { STRINGS, hasKey } from '../web/js/core/i18n.js';

const TYPES = [...ALERT_TYPES];
const LOCALES = ['en', 'hi-Latn'];

test('every notification type has copy in both languages', () => {
  for (const locale of LOCALES) {
    assert.ok(hasKey(locale, 'notify.title'), 'title missing in ' + locale);
    for (const key of TYPES) {
      assert.ok(hasKey(locale, 'notify.' + key), 'notify.' + key + ' missing in ' + locale);
      const text = STRINGS[locale]['notify.' + key];
      assert.ok(text && text.length > 4, 'notify.' + key + ' too short in ' + locale);
    }
  }
});

test('notification copy is actually translated, not the same string twice', () => {
  for (const key of TYPES) {
    const en = STRINGS.en['notify.' + key];
    const hi = STRINGS['hi-Latn']['notify.' + key];
    assert.ok(en && hi, 'notify.' + key + ' exists in both');
    assert.notEqual(en, hi, 'notify.' + key + ' is not translated');
  }
});

test('the spec carries the language and its strings', () => {
  for (const locale of LOCALES) {
    const spec = notificationSpec({}, locale);
    assert.equal(spec.locale, locale);
    assert.equal(spec.strings.title, STRINGS[locale]['notify.title']);
    for (const key of TYPES) {
      assert.equal(spec.strings[key], STRINGS[locale]['notify.' + key]);
    }
    assert.ok(spec.quiet.from && spec.quiet.to, 'quiet hours present');
    assert.ok(ALERT_CAP[spec.cap], 'cap is a known step');
  }
});

test('types default on, quiet hours default 22:00-07:00, volume normal', () => {
  const spec = notificationSpec({});
  for (const key of TYPES) assert.equal(spec.types[key], true, key + ' defaults on');
  assert.deepEqual(spec.quiet, { from: '22:00', to: '07:00' });
  assert.equal(spec.cap, 'normal');
});

test('a saved switch survives into the spec', () => {
  const spec = notificationSpec({ notifications: { types: { steps: false }, cap: 'zyada' } });
  assert.equal(spec.types.steps, false);
  assert.equal(spec.types.morning, true);
  assert.equal(spec.cap, 'zyada');
});

test('without the native bridge the app still gets settings and does not throw', () => {
  const result = applyNotifications({}, 'hi-Latn');
  assert.equal(result.applied, false);
  assert.equal(result.settings.cap, 'normal');
  assert.equal(result.settings.quietFrom, '22:00');
  const spec = notificationSpec({}, 'hi-Latn');
  assert.ok(spec.strings.morning.includes('{blocks}'));
});

test('with the native bridge, settings and plan are handed over', () => {
  let settings = null;
  let plan = null;
  globalThis.window = { PlanoraAlerts: {
    setSettings: (value) => { settings = JSON.parse(value); },
    setPlan: (value) => { plan = JSON.parse(value); },
  } };
  const result = applyNotifications({}, 'hi-Latn', { items: [{ id: 'x', type: 'morning', at: '2026-12-22T07:00', title: 't', body: 'b', route: 'today', actions: [], priority: 5 }] });
  delete globalThis.window;
  assert.equal(result.applied, true);
  assert.equal(settings.cap, 'normal');
  assert.equal(settings.quietFrom, '22:00');
  assert.equal(settings.types.streak, undefined, 'there is no streak alert to switch on');
  assert.equal(plan.items[0].type, 'morning');
});

test('test notification passes its delay and respects the native result', () => {
  const calls = [];
  globalThis.window = { PlanoraAlerts: {
    setSettings: () => {},
    testNotification: (value) => { calls.push(value); return false; },
  } };
  assert.equal(sendTestNotification(10), false, 'a native failure is not reported as success');
  assert.deepEqual(calls, [10], 'the web keeps the requested delay');
  globalThis.window.PlanoraAlerts.testNotification = () => true;
  assert.equal(sendTestNotification(0), true, 'native success reaches the caller');
  delete globalThis.window;
});

test('settings use the native keys: quietFrom/quietTo, volume kam|normal|zyada, flat booleans', () => {
  const settings = notificationSettings({ reminders: { quietFrom: '23:00', quietTo: '06:30' }, notifications: { cap: 'zyada', types: { steps: false } } });
  assert.equal(settings.quietFrom, '23:00');
  assert.equal(settings.quietTo, '06:30');
  assert.equal(settings.cap, 'zyada');
  assert.equal(settings.types.steps, false);
  assert.equal(settings.types.morning, true);
  assert.equal(capOf('high'), 'zyada');
  assert.equal(capOf('low'), 'kam');
});

test('plan items carry the native fields', () => {
  const state = {
    today: '2026-12-22',
    prefs: {},
    days: { '2026-12-22': { blocks: [{ id: 'b1', label: 'DPP - Physics', startLabel: '14:20', status: 'unknown' }] } },
  };
  const built = alertPlan(state, 'hi-Latn');
  const plan = built.items;
  assert.ok(plan.length > 0, 'plan has items');
  assert.ok(built.channels.morning && built.channels.night, 'channels are named');
  assert.ok(built.stepsMilestone && built.stepsMilestone.thresholds.length, 'steps thresholds present');
  assert.ok(built.returnNudge && built.returnNudge.time, 'return nudge present');
  for (const item of plan) {
    assert.ok(item.id && item.type, 'id and type are present');
    // One-off items carry a wall clock, repeating items carry a time and days.
    const repeats = Array.isArray(item.days) && /^\d{2}:\d{2}$/.test(item.time || '');
    assert.ok(repeats || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(item.at), 'at is a local wall clock, or time and days repeat: ' + item.at);
    assert.ok(item.title && item.body, 'title and body are present');
    assert.ok(item.route, 'route is present');
    assert.ok(item.priority, 'priority is present');
    assert.ok(Array.isArray(item.actions) && item.actions.every((a) => a.kind && a.label), 'actions shape');
  }
  const reminder = plan.find((item) => item.type === 'blockSoon');
  assert.ok(reminder, 'a block reminder exists');
  assert.equal(reminder.at, '2026-12-22T14:15', 'five minutes before the block');
  assert.ok(reminder.body.includes('DPP - Physics'), 'body names the block');
});

test('a queued button press is applied and the outbox cleared', async () => {
  const applied = [];
  let cleared = 0;
  globalThis.window = { PlanoraAlerts: {
    setSettings: () => {},
    pendingActions: () => JSON.stringify([
      { id: 'soon-2026-12-22-block-1', action: 'done' },
      { id: 'habit-read', action: 'done' },
      { id: 'soon-2026-12-22-block-2', action: 'shift' },
      { id: 'soon-2026-12-22-block-3', action: 'unknown' },
    ]),
    clearActions: () => { cleared++; },
  } };
  const { applyPendingActions } = await import('../web/js/core/notify.js');
  const count = await applyPendingActions({
    markBlock: async (id, status, date) => { applied.push(['block', id, status, date]); },
    logHabit: async (id, status) => { applied.push(['habit', id, status]); },
    moveBlock: async (id, start, date) => { applied.push(['move', id, typeof start, date]); },
  });
  delete globalThis.window;
  assert.equal(count, 3, 'three of four actions applied');
  assert.equal(cleared, 1, 'the outbox is cleared once');
  assert.deepEqual(applied[0], ['block', 'block-1', 'done', '2026-12-22']);
  assert.deepEqual(applied[1], ['habit', 'read', 'done']);
  assert.equal(applied[2][0], 'move');
});

test('a stale action does not stop the rest', async () => {
  let cleared = 0;
  globalThis.window = { PlanoraAlerts: {
    setSettings: () => {},
    pendingActions: () => JSON.stringify([
      { id: 'habit-gone', action: 'done' },
      { id: 'habit-read', action: 'done' },
    ]),
    clearActions: () => { cleared++; },
  } };
  const { applyPendingActions } = await import('../web/js/core/notify.js');
  let logged = 0;
  const count = await applyPendingActions({
    markBlock: async () => {},
    logHabit: async (id) => { if (id === 'gone') throw new Error('Unknown habit'); logged++; },
    moveBlock: async () => {},
  });
  delete globalThis.window;
  assert.equal(logged, 1, 'the second habit was still logged');
  assert.equal(count, 1);
  assert.equal(cleared, 1);
});

test('a block that ran out without a status becomes a missed-block item', () => {
  const state = {
    today: '2026-12-22',
    prefs: {},
    days: {
      '2026-12-22': {
        blocks: [
          { id: 'recall', label: 'Recall - Physics', start: 14 * 60 + 15, end: 14 * 60 + 20, status: 'unknown' },
          { id: 'done', label: 'Walk', start: 7 * 60, end: 7 * 60 + 15, status: 'done' },
        ],
      },
    },
  };
  const items = alertPlan(state, 'hi-Latn').items;
  const missed = items.filter((item) => item.type === 'blockMissed');
  assert.equal(missed.length, 1, 'only the unfinished block is missed');
  assert.equal(missed[0].id, 'missed-2026-12-22-recall');
  assert.equal(missed[0].at, '2026-12-22T14:25', 'five minutes after it was meant to end');
  assert.ok(missed[0].body.includes('Recall - Physics'), 'body names the block');
  assert.deepEqual(missed[0].actions.map((a) => a.kind), ['shift', 'done'], 'native shift and done');
  assert.equal(missed[0].priority, 3, 'missed blocks outrank reminders');
});

test('every time in the plan comes from the person', () => {
  const state = {
    today: '2026-12-22',
    profile: { wake: '06:30', bed: '23:10' },
    prefs: { reminders: { evening: '20:15', weekly: '18:00' } },
    days: {},
  };
  const plan = alertPlan(state, 'hi-Latn');
  const at = (type) => (plan.items.find((item) => item.type === type) || {}).at;
  assert.equal(at('morning'), '2026-12-22T06:30', 'morning follows the wake time');
  assert.equal(at('evening'), '2026-12-22T20:15', 'evening comes from settings');
  assert.equal(at('night'), '2026-12-22T22:55', 'night is fifteen minutes before bed');
  const weekly = plan.items.find((item) => item.type === 'weekly');
  assert.equal(weekly.time, '18:00', 'weekly uses the saved time');
  assert.deepEqual(weekly.days, [0], 'weekly repeats on Sunday only');
  assert.equal(weekly.at, undefined, 'weekly repeats instead of firing once');
});

test('the plan reaches past today so a closed app still reminds', () => {
  const state = { today: '2026-12-22', prefs: {}, profile: {}, days: {} };
  const items = alertPlan(state, 'hi-Latn', { days: 3 }).items;
  const dates = [...new Set(items.filter((i) => i.at).map((i) => i.at.slice(0, 10)))].sort();
  assert.deepEqual(dates, ['2026-12-22', '2026-12-23', '2026-12-24'], 'three days of one-off items');
  for (const date of dates) {
    assert.ok(items.some((i) => i.id === 'evening-' + date), 'evening on ' + date);
    assert.ok(items.some((i) => i.id === 'night-' + date), 'night on ' + date);
    assert.ok(!items.some((i) => i.id.startsWith('streak-')), 'no streak warning on ' + date);
  }
  // A day with no plan nudges the person to make one instead of briefing zero blocks.
  assert.ok(items.some((i) => i.id === 'morning-plan-2026-12-23'), 'unplanned day asks for a plan');
});

test('a stored plan for tomorrow still sends its block reminders', () => {
  const state = {
    today: '2026-12-22',
    prefs: {},
    days: {
      '2026-12-23': { blocks: [{ id: 'lab', label: 'Lab - Chemistry', startLabel: '09:00', endLabel: '10:00', status: 'unknown' }] },
    },
  };
  const items = alertPlan(state, 'hi-Latn', { days: 3 }).items;
  const soon = items.find((i) => i.id === 'soon-2026-12-23-lab');
  assert.ok(soon, 'tomorrow block reminder exists');
  assert.equal(soon.at, '2026-12-23T08:55');
  const missed = items.find((i) => i.id === 'missed-2026-12-23-lab');
  assert.equal(missed.at, '2026-12-23T10:05', 'and its missed check');
});
