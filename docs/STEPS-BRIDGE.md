# Steps bridge: the interface the web side can rely on

The Android shell exposes one object, `window.DayflowSteps`, plus one event
channel, `window.__dayflowSteps(method, payload)`. Everything else about steps
stays on the phone.

## Presence check

```js
const stepsBridge = window.DayflowSteps || null;   // null in a browser
```

If it is null, the browser build has no step data. Do not fake a number.

## Methods

| Call | Returns |
| --- | --- |
| `DayflowSteps.permissionState()` | JSON: `{ permission, hasSensor, source, platform }` |
| `DayflowSteps.requestPermission()` | nothing; the answer arrives as a `permission` event |
| `DayflowSteps.todaySteps()` | JSON: `{ date, steps, source, watching }` |
| `DayflowSteps.stepsFor("YYYY-MM-DD")` | a number |
| `DayflowSteps.startWatching()` | nothing; readings arrive as `steps` events |
| `DayflowSteps.stopWatching()` | nothing |

`permission` is one of:

- `granted` - readings are allowed
- `prompt` - Android has not asked yet, or the user said no; call `requestPermission()`
- `unavailable` - this phone has no step-counter sensor

`source` is `sensor` or `none`. There is no Health Connect source in this build.

## Events

```js
window.__dayflowSteps = (method, payload) => { /* ... */ };
```

| method | payload |
| --- | --- |
| `permission` | same shape as `permissionState()` |
| `steps` | `{ date, steps, source }`, throttled to at most one every 2 seconds |
| `watching` | `{ date, steps, source, watching }` after a successful start |
| `error` | `{ message }` in plain language |

## What the numbers mean

- `steps` is today's count from local midnight, and it only grows.
- The sensor counts from boot, so the first reading after install sets the
  baseline: counting starts from zero, not from this morning. That is a limit of
  the sensor, not a bug.
- After a reboot the sensor restarts; the day keeps what it already counted and
  continues from the new value.
- At local midnight the day rolls over to zero and the previous day is kept.
- History is one stored value per day; `stepsFor()` reads it.

## What the web side should do

1. On the card, call `permissionState()`.
2. `granted`: call `todaySteps()` once, then `startWatching()` while the app is
   in the foreground, and `stopWatching()` when it goes hidden.
3. `prompt`: show one button, "Steps on karo", which calls `requestPermission()`.
   Handle the `permission` event to know the answer.
4. `unavailable`: show that this phone cannot count steps. No button.

## Health Connect

Not included. It needs the `androidx.health.connect` client, its own permission
contract activity and a Play data-safety declaration, while the step-counter
sensor already covers most phones. If it is wanted later it should arrive as a
second `source` value so this interface does not change.
