# DAYFLOW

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
android/             Kotlin wrapper, built and signed in CI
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


## Release build and signing

The APK is built and signed in GitHub Actions (`.github/workflows/android.yml`) on every push to `main` that touches `web/`, `android/` or this file. Test-, tool-, asset- and doc-only changes run the `checks` workflow instead and do not mint an APK.

The workflow:

1. decodes the release keystore from the repository secret `DAYFLOW_KEYSTORE_BASE64` into the runner's temp directory,
2. runs `gradle assembleRelease` with `DAYFLOW_STORE_PASSWORD`, `DAYFLOW_KEY_ALIAS` and `DAYFLOW_KEY_PASSWORD` from repository secrets,
3. verifies the signature with `apksigner verify --print-certs -v`, which must report v1, v2 and v3,
4. uploads the APK as the `dayflow-release-apk` artifact and attaches it to a release tagged `v<versionName>-build<run number>`.

The signing key is the app's update identity. Every later build must be signed with the same key, or Android refuses to install it over an existing copy and the user has to uninstall first. The keystore exists only in those repository secrets: no copy is in this repository and none should ever be committed. Keep a backup of it somewhere safe outside GitHub, because losing it costs every installed copy an uninstall.

Building a signed APK locally:

```bash
export DAYFLOW_KEYSTORE=/absolute/path/to/dayflow-release.jks
export DAYFLOW_STORE_PASSWORD=...
export DAYFLOW_KEY_ALIAS=dayflow
export DAYFLOW_KEY_PASSWORD=...
cd android && gradle assembleRelease
# output: app/build/outputs/apk/release/app-release.apk
```

Without those variables the release build comes out unsigned and will not install. Debug builds (`gradle assembleDebug`) are signed with the throwaway CI debug key and cannot update a release install.
