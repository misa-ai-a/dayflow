# Proactive notifications: the interface the web side codes against

Native keeps the alarms; the page owns the words and the timing. That split is
what makes notifications follow the app's selected language: native stores a
plan the page sends, and every sentence in it comes from the page's i18n.

```js
const alerts = window.PlanoraAlerts || null;   // null in a browser
```

## Methods

| Call | Returns |
| --- | --- |
| `alerts.setPlan(json)` | nothing; re-arms everything. `plan` event carries `{ ok, armed }` |
| `alerts.setSettings(json)` | nothing; re-arms with the new rules |
| `alerts.getSettings()` | the stored settings JSON |
| `alerts.pendingActions()` | `[{ id, type, action, route, at, payload }]` |
| `alerts.clearActions()` | nothing; call after applying them |
| `alerts.firedToday()` | how many notifications have fired today |
| `alerts.permissionState()` | `{ permission, exactAlarms, platform }` |
| `alerts.requestPermission()` | asks for POST_NOTIFICATIONS; after repeated denial, routes to app notification settings |
| `alerts.exactAlarmSettings()` | opens the system screen for exact alarms (Android 12+) |
| `alerts.notificationState()` | permission, enabled state, muted channels, scheduled alarms, and device brand |
| `alerts.openNotificationSettings()` | opens the app's notification settings |
| `alerts.openBatterySettings()` | tries the device's OEM autostart screen, then app battery settings |
| `alerts.testNotification(value)` | returns whether a real notification was posted/scheduled. A numeric value is a delay in seconds (0 = now); a type string posts a planned item of that type now, or a generic test item if none exists |

## Events

```js
window.__planoraAlerts = (method, payload) => { /* ... */ };
```

| method | payload |
| --- | --- |
| `plan` | `{ ok, armed }` |
| `settings` | `{ ok, armed }` |
| `permission` | same shape as `permissionState()` |
| `action` | one outbox record, delivered live when the page is open |
| `test` | `{ ok, type, message? }` |

## The plan

```js
alerts.setPlan({
  // channel names, in the app's language, shown in Android's notification settings
  channels: {
    morning: "Subah ka plan", blockSoon: "Block shuru hone wala hai",
    blockMissed: "Chhoota hua block", habit: "Aadat", evening: "Shaam ka check",
    night: "Raat ka check-in", streak: "Streak", steps: "Steps",
    weekly: "Hafte ka summary"
  },
  items: [
    { id: "morning-2026-12-22", type: "morning", at: "2026-12-22T07:00",
      title: "Aaj ka plan ready", body: "Pehla block 7:00", route: "today",
      priority: 5, actions: [{ kind: "open", label: "Kholo" }] },
    { id: "habit-read", type: "habit", time: "21:00", days: [0,1,2,3,4,5,6],
      title: "Reading ka time", body: "10 pages", route: "habits",
      group: "habit-read", actions: [{ kind: "done", label: "Ho gaya" },
                                     { kind: "snooze", label: "Snooze" }], snooze: 10 }
  ],
  // sent once, two days after the app was last opened, instead of the routine
  returnNudge: {
    time: "10:00", title: "Wapas aa jao",
    body: "Aaj ka plan ready hai", route: "today",
    actions: [{ kind: "open", label: "Kholo" }]
  },
  stepsMilestone: {
    thresholds: [7000, 10000], title: "Steps milestone",
    body: "Aaj {steps} steps ho gaye", route: "progress",
    actions: [{ kind: "open", label: "Dekho" }]
  }
});
```

- `at` is a local wall clock, `YYYY-MM-DDTHH:mm`, for one-off alerts (block
  reminders, missed blocks, today's brief).
- `time` + `days` (0 = Sunday) repeats, and native re-arms the next occurrence
  by itself, so the series survives days without the app being opened.
- `route` is the screen to open: `today`, `habits`, `journal`, `progress`, `home`.
- `group` is what "one per habit" counts: give each habit its own value.
- `stepsMilestone` is the one alert nobody can time in advance; the sensor tells
  native when a threshold is crossed. `{steps}` is replaced with the count.

## Settings

```js
alerts.setSettings({
  quietFrom: "22:00", quietTo: "07:00",
  cap: "normal",                       // "kam" (3) | "normal" (6) | "zyada" (10)
  types: { morning: true, blockSoon: true, blockMissed: true, habit: true,
           evening: true, night: true, streak: true, steps: true, weekly: true }
});
```

## Backoff when the app is not opened

Native records when the app was last opened. Two full days without an open and
the routine stops completely: no brief, no block reminders, no habit nudges, no
streak warning. Instead one gentle `returnNudge` is sent, once for that quiet
stretch, and then nothing at all until the app is opened again. Opening the app
resets the count, re-plans from now, and stale items (whose time has passed) are
never armed, so nothing missed is queued up and fired late.

## Rules native enforces

- **Quiet hours**: nothing fires inside the window, whatever its type. That
  includes the streak warning.
- **Daily cap**: 3 / 6 / 10. When a day holds more items than its budget, the
  lowest priority items are dropped, and equal priority keeps time order.
  Priority 1 is the most important:

  | # | Type |
  | --- | --- |
  | 1 | streak risk (night) |
  | 2 | night check-in |
  | 3 | missed block |
  | 4 | block starts in 5 min |
  | 5 | morning brief |
  | 6 | habit reminder |
  | 7 | evening check |
  | 8 | steps milestone |
  | 9 | weekly summary |

  Items may carry their own `priority`; the table is the fallback by `type`.
- **Per-type limits**: block-soon at most 6 a day, one reminder per habit group,
  one steps milestone, one weekly summary, one each of morning/evening/night/streak.
- **Re-planning**: the selection is re-run after every fire, so the budget shrinks
  through the day and a low-priority item armed in the morning gives up its slot
  to a streak warning at night.
- **Exactness**: exact alarms when Android allows them, otherwise
  `setAndAllowWhileIdle`, which still survives Doze but can be a few minutes late.
- **Reboot / app update**: the plan is re-armed from storage.
- **Language change**: send the plan again. Native cancels every alarm and
  re-arms with the new strings, and renames the channels.

## Actions

A button press is a change to the user's data, and the page may not be open.
Native records the press and hands it over the moment the page is back
(`pendingActions()`, or an `action` event if it is already open), then the page
applies it. `snooze` is handled entirely by native: the same notification
returns after `snooze` minutes.

| kind | meaning |
| --- | --- |
| `done` | the block or habit was completed |
| `shift` | move the block later |
| `snooze` | native only, re-fire later |
| `open` | just open `route` |
