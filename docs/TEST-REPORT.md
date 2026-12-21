# Test report

**Date:** 21 December 2026
**Where:** the sandbox this build ran in (Linux, unprivileged user). Not a phone, not a real browser profile.

**Versions**
- Node `v22.24.0`
- Python `3.10.12`
- Google Chrome `159.0.8154.58` (headless, used for screenshots and for confirming the app boots and renders)

## Commands actually run, and what they returned

```bash
$ node --test tests/*.test.mjs
# tests 107
# pass 104
# fail 0
# skipped 3
# duration_ms 2972
```

```bash
$ node tests/static-check.mjs
17/17 static checks passed
```

```bash
$ node fixtures/starter-0.1-engine.cjs
Starter engine checks passed
```

```bash
$ node tools/build-matrix.mjs
wrote docs/TRACEABILITY.md with 38 rows
```

```bash
$ node tools/gen-data.mjs
wrote web/js/data/habits.js
wrote web/js/data/calendar.js
wrote web/js/data/student.js
```

```bash
$ python3 tools/gen-icons.py
wrote web/icons/icon-192.png
wrote web/icons/icon-512.png
wrote web/icons/maskable-512.png
```

```bash
$ python3 -m http.server 8099 --directory web
$ google-chrome --headless=new --window-size=420,1100 --screenshot=... 'http://127.0.0.1:8099/index.html?storage=memory&demo=1&view=home'
```

The screenshots below were produced this way and inspected. They are renders of the real app with preview data, not mockups.

## Test files

| File | Tests | Covers |
| --- | --- | --- |
| `tests/engine.test.mjs` | 36 | time maths, the documented two-class example, capacity, modes, conflicts, micro steps, splitting, 200 randomised property rounds, student variants, revisions, habit curves, goal allocation, sleep progression, insights, progress maths |
| `tests/store.test.mjs` | 10 | revisions, stale-write conflict, quota, corrupt data, backend fallback, export/replace, backup validation, starter migration, merge |
| `tests/app.test.mjs` | 15 | check-in to plan, rebuild preserving completed rows, events with occurredAt/recordedAt, undo, remove/restore, move, gaps, journal, habit decisions, goal limits, backup round trip, invalid import, erase and restore, wake review, locale |
| `tests/acceptance.test.mjs` | 26 | the 26 cases in `tests/cases.json`: 23 automated, 3 skipped with the manual step named |
| `tests/days.test.mjs` | 9 | role day builders, locks, deadline blocks, homemaker chunking, goal review, punctuality |
| `tests/contrast.test.mjs` | 5 | WCAG ratios for 10 UI pairs in both themes, reference values, translucent fills, CSS/token parity |
| `tests/starter.test.mjs` | 2 | the 0.1 starter still runs and is unmodified |
| `tests/static-check.mjs` | 17 checks | references resolve, service worker precache is complete, manifest icons match their sizes, no inline script or handlers, CSP present, no external requests, no placeholder buttons, locale parity, generated data matches JSON, tokens match `assets/tokens.json`, `web/` holds only shippable files, accessibility basics, insight provider is local only |

## Explicitly not run

- **Android build.** No Android SDK, no Gradle, no device. `android/` has never been compiled. Nothing here claims otherwise.
- **Install and offline reload in a real browser.** Needs a user-driven install; the manual script is `docs/QA.md` section 1.
- **200% zoom and keyboard-only walk-through.** `docs/QA.md` section 2.
- **Real device testing** on API 21, 23, 26, 30, 33, 35. Not possible here.
- **Contrast measurement with a tool.** The palette is checked by eye in the screenshots; no contrast checker was available.
- **Performance measurement.** No timings are claimed anywhere.
- **iOS Safari.** Not tested.

## Screenshots produced (inspected, not mocked)

| File | What it shows |
| --- | --- |
| `docs/screenshots/01-onboarding.png` | first run, step 1 of 4 |
| `docs/screenshots/02-home.png` | welcome-back banner, next action, check-in summary, priorities |
| `docs/screenshots/03-plan.png` | week strip, timeline with done/partly states, row actions |
| `docs/screenshots/04-habits.png` | habit cards, weekly curve decisions, library |
| `docs/screenshots/05-progress.png` | completion vs coverage, pillar levels, grace days |
| `docs/screenshots/06-settings.png` | profile, goals with allocation, tracking switches |
| `docs/screenshots/07-light.png` | light theme, same screen |
| `docs/screenshots/08-hinglish.png` | Hinglish strings |
| `docs/screenshots/09-narrow-320.png` | 320 px width |
| `docs/screenshots/10-gallery.png` | component gallery with the measured contrast table |

## Boot check on every view

Each view was loaded in headless Chrome with preview data and the DOM inspected for the start-up error banner:

```
home errors:0   plan errors:0   habits errors:0   progress errors:0   settings errors:0
```

No view produced a start-up or render error.

## Not verified here, stated plainly

- **IndexedDB in a real browser.** In the headless browser used for these runs the IndexedDB open timed out, and the app correctly fell back to localStorage (visible in the header chip). The IndexedDB backend is covered by its interface and by the fallback tests, but it has not been exercised in a real browser profile.
- **Anything on Android.** See above.
