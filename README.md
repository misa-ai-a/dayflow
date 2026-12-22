# Planora

A local-first daily routine that adapts to the day you actually had. Capture -> understand -> adapt -> improve. No account, no server, no sync: everything stays in the browser on the device.

This repository is the implementation of the build kit (`prompts/00-master.md` and the numbered work orders). It replaces the 0.1 starter, which is kept unchanged in `fixtures/starter-0.1-web/` for comparison.

## Run it

No build step, no npm install, no API key.

```bash
python3 -m http.server 8080 --directory web
# open http://localhost:8080
```

A local server is required: service workers and IndexedDB do not work from `file://`. `?demo=1` loads preview data (a week of plans, habits and reflections) through the normal import path; Settings -> Erase everything removes it.

## What works today

- **Five tabs**: Home, Plan, Habits, Progress, Settings. Real screens, no placeholder buttons.
- **Check-in to plan**: wake, bedtime, available window, recorded class count, mode (normal, recovery, low energy, no motivation, travel, off). The engine places classes, recall, DPP, lunch and movement around fixed commitments and explains anything it could not place.
- **Planner**: timeline with done / partly / skip, move, split, remove, undo, conflict drawer, plan revisions, unscheduled list with reason codes.
- **Habits**: library picker, custom editor, unit-aware logging, weekly curve decisions (grow at five successes, hold at two to four, easier step below two, pause on illness or short sleep), three-growing-habits ceiling.
- **Progress**: today, 7 days, 30 days and calendar month; completion and coverage kept separate; eight pillars; sleep actual vs target; accessible table; journal archive; change history; grace days.
- **Evening reflection**: three short fields plus optional details, per date, never in reminders.
- **Backup**: JSON export, validated import with rollback snapshot, starter-export migration, erase.
- **Offline**: service worker with a versioned cache, staged update prompt and stale-cache cleanup.
- **Two languages**: English and Hinglish, with named placeholders so no sentence is assembled from fragments.

## What is not done

- **Android is unbuilt.** The Kotlin wrapper and Gradle files are written but no Android SDK exists in the environment where this was made, so the APK has never been compiled or run. `docs/ANDROID.md` has the exact commands and the list of unverified behaviour.
- **No background notifications.** Reminders are an in-app due list plus an optional browser notification permission; reliable closed-browser alarms are not possible on the web and the UI says so.
- **No end-to-end browser automation in the repo.** Three acceptance cases need a browser or a device; they are marked skipped (never "passed") and have manual steps in `docs/QA.md`.
- **Not release-ready.** `docs/RELEASE.md` records the NO-GO and the missing evidence.

## Checks you can run

```bash
node --test tests/*.test.mjs      # engine, storage, app flows, 26 acceptance cases
node tests/static-check.mjs       # shell, assets, CSP, locales, tokens, placeholders
node fixtures/starter-0.1-engine.cjs  # the 0.1 starter still runs
node tools/build-matrix.mjs       # regenerate docs/TRACEABILITY.md
node tools/gen-data.mjs           # regenerate web/js/data/*.js from data/*.json
python3 tools/gen-icons.py        # regenerate the PWA icons
```

Node 18 or newer. Results of the last run, including what was not run, are in `docs/TEST-REPORT.md`.

## Layout

```
web/                 the shipped app (static, no build step)
  index.html         shell: app bar, five-tab navigation, CSP
  css/               tokens.css (themes, surfaces) and app.css
  js/core/           pure domain: time, rules, student, habits, goals, sleep,
                     insights, progress, backup, store, i18n
  js/ui/             views and components (Surface, Button, Chip, TimeField,
                     Sheet, TimelineRow, Meter, Alert, Toast)
  js/data/           generated from data/*.json
  sw.js              offline shell
android/             Kotlin wrapper (written, never compiled)
contracts/           the insight provider boundary (local only)
data/                habit library, 30-day suggestions, student preset
docs/                architecture, rules, data, screens, QA, test report,
                     traceability, privacy, release
fixtures/            the 0.1 starter, preserved for comparison
prompts/             the original work orders
tests/               engine, storage, app, acceptance, static checks
tools/               matrix and data generators, icon generator
```

## Design decisions worth knowing

- **No dependencies.** The app is plain ES modules, so it runs from any static host, works offline, and the engine can be unit-tested in Node without a bundler.
- **The engine is pure.** `planDay(input)` takes the current time as a number and returns placed blocks, unplaced tasks with reason codes, conflicts, changes and a rule version. No clock, no storage, no DOM.
- **Completion is not coverage.** A day where you answered three of nine things is 100% of what you answered and 33% covered. The app never shows one number pretending to be the other.
- **Unknown is not failure.** A day with no answer has no denominator and reports "no data", not 0%.

### Visual language (approved 22 Dec 2026)

The reference is an icon sheet the owner approved: navy-purple depth, glassy tiles with a lit top edge, glossy controls, squircle corners, light purple and cyan accents, soft drop shadows.

- **The field.** `body::before` paints three soft radial lights on a navy-purple base: cyan at the top left (`rgba(94,214,255,.22)`), violet at the top right (`rgba(150,118,255,.34)`), indigo at the bottom (`rgba(96,74,226,.34)`). It is decoration only and never sits in front of content.
- **Tiles.** Every `.surface` keeps its calm, near-opaque reading fill (`--content-fill`, 88% in dark) and gains two things: a lit top edge (`--tile-rim`, `0 1px 0 rgba(255,255,255,.16) inset`) and a faint violet-to-transparent gradient over the top third. Text never sits on raw transparency: the layer rule holds, content is the reading layer, chrome is glass.
- **Controls.** The primary button carries a gloss gradient (`rgba(255,255,255,.22)` to transparent at 52%) plus the accent shadow. Chips carry the same gloss and a violet shadow when selected. Secondary buttons get a 1px inner highlight, not a glow.
- **Empty tiles.** `.empty` is the first screen a new person sees, so it is the one tile allowed a violet glow (`0 20px 44px -30px rgba(124,92,255,.5)`).
- **Chrome.** The tab bar and sheets keep real glass (blur + saturate) and gain one stop of rim light.
- **Restraint.** One accent glow per screen at most: the hero or the progress ring, plus the empty tile. Everything else is rim light only. Layout, spacing and type sizes are untouched by the visual layer; it is paint, not structure.
- **Contrast.** Body copy stays at or above 4.5:1 on the tile fill in both themes; `tests/design-contrast.test.mjs` fails the build if a text token drops below it.
