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
| `DayflowSteps.permissionState()` | JSON: `{ permission, hasSensor, source, platform, watching }` |
| `DayflowSteps.requestPermission()` | nothing; the answer arrives as a `permission` event |
| `DayflowSteps.todaySteps()` | JSON: `{ date, steps, source, watching }` |
| `DayflowSteps.stepsFor("YYYY-MM-DD")` | a number |
| `DayflowSteps.startWatching()` | nothing; turns all-day counting on |
| `DayflowSteps.stopWatching()` | nothing; turns it off |
| `DayflowSteps.setManualSteps(3240)` | nothing; phones with no counter only |
| `DayflowSteps.openBatterySettings()` | `true` when a battery/autostart screen opened, `false` when none exists |

`permission` is one of:

- `granted` - readings are allowed
- `prompt` - Android has not asked yet, or the user said no; call `requestPermission()`
- `unavailable` - this phone has no step-counter sensor

`source` is `sensor`, `manual`, or `none`.

`watching` is the Settings switch: `true` while all-day counting is on.

## All-day counting

`startWatching()` is the Settings switch turning on. It starts a foreground
service that keeps reading the hardware counter with the app closed, shows a
quiet "DAYFLOW / Aaj 3,240 steps" notification, and is put back after a reboot
or after the system kills it. `stopWatching()` turns the switch off: the service
stops and steps are only read while the app is open.

The switch state is stored, so the UI should call `permissionState()` (or
`todaySteps()`) and render `watching` rather than assuming it.

Phones with aggressive battery managers (Xiaomi, Oppo, Vivo and similar) kill
foreground services too. `openBatterySettings()` opens the maker's own autostart
screen so the user can exempt the app; it returns false when the phone has no
such screen, and the Settings UI can say so instead of doing nothing. A periodic job reads the counter every half hour while
the switch is on, so the count stays right and the steps milestone can still
fire; it also asks the service to come back, which Android 12+ may refuse. The
one thing no design can recover is a reboot while the switch was off.

Because the counter is cumulative, turning the switch back on recovers the
walking that happened while it was off: the next reading carries the whole
difference. The one gap that cannot be recovered is a reboot while the switch
was off.

## Events

```js
window.__dayflowSteps = (method, payload) => { /* ... */ };
```

| method | payload |
| --- | --- |
| `permission` | same shape as `permissionState()` |
| `steps` | `{ date, steps, source }`, at most one every 2 seconds |
| `watching` | `{ date, steps, source, watching }` after on/off |
| `error` | `{ message }` in plain language |

## What the numbers mean

- `steps` is today's count from local midnight, and it only grows.
- The sensor counts from boot, so the first reading after install sets the
  baseline: counting starts from zero, not from this morning.
- After a reboot the counter restarts. The day keeps what it already counted
  and the steps taken since boot are added.
- At local midnight the day rolls over to zero and the previous day is kept.
- History is one stored value per day; `stepsFor()` reads it.

## What the web side should do

1. On the card, call `permissionState()`.
2. `granted`: call `todaySteps()` once, then show the switch from `watching`.
   Leaving the switch on is what makes the number accurate all day; leaving it
   off means the number only moves while the app is open.
3. `prompt`: one button, "Steps on karo", calling `requestPermission()`.
   Handle the `permission` event to know the answer.
4. `unavailable`: no counter on this phone. Offer `setManualSteps()` entry.

## Health Connect

Not in this build. It needs the `androidx.health.connect` client, its own
permission contract activity and a Play data-safety declaration. If it is added
later it arrives as a second `source` value so this interface does not change.
