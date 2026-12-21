# DAYFLOW traceability matrix

Requirement -> code -> acceptance test -> verified state. Generated from `docs/traceability.json` by `node tools/build-matrix.mjs`; edit the JSON, not this file.

Rule version: `1.0.0`. Rows: 59 - verified 54, partial 3, unverified 1, blocked 1.

| ID | Requirement | Code | Test | State |
| --- | --- | --- | --- | --- |
| R01 | Runnable web PWA, no build step, no server account | `web/index.html`<br>`web/js/app.js`<br>`web/manifest.webmanifest`<br>`.github/workflows/ci.yml` | `tests/static-check.mjs` | verified |
| R02 | Offline shell with staged updates and a rollback path<br><em>Offline reload itself needs a browser: docs/QA.md</em> | `web/sw.js` | `tests/static-check.mjs` | verified |
| R03 | Local-first storage with revisions, conflict guard and quota handling | `web/js/core/store.js` | `tests/store.test.mjs` | verified |
| R04 | Half-open intervals, local wall clock, cross-midnight blocks | `web/js/core/time.js` | `tests/engine.test.mjs` | verified |
| R05 | Precedence: recovery > sleep/meals > fixed > essential/recall > movement > optional | `web/js/core/rules.js` | `tests/engine.test.mjs` | verified |
| R06 | Documented two-class example reproduces exactly | `web/js/core/student.js`<br>`web/js/core/rules.js` | `tests/engine.test.mjs` | verified |
| R07 | Four two-hour classes cannot be forced into eight hours | `web/js/core/rules.js`<br>`web/js/core/student.js` | `tests/engine.test.mjs`<br>`tests/acceptance.test.mjs` | verified |
| R08 | Reason codes on every unplaced task | `web/js/core/rules.js` | `tests/engine.test.mjs` | verified |
| R09 | Stable replanning: no overlap, no duplicate, no negative duration<br><em>200 randomised property rounds</em> | `web/js/core/rules.js` | `tests/engine.test.mjs` | verified |
| R10 | Fixed commitments never moved silently; conflicts surfaced | `web/js/core/rules.js`<br>`web/js/ui/plan.js` | `tests/engine.test.mjs` | verified |
| R11 | Student variants 0..5+, DPP and recall after each class | `web/js/core/student.js` | `tests/engine.test.mjs` | verified |
| R12 | Revision spaced 1/3/7 days, de-duplicated by topic and date | `web/js/core/student.js` | `tests/engine.test.mjs` | verified |
| R13 | Habit curves: 5 grow, 2-4 hold, <2 ease, clamp at target, max 3 growing | `web/js/core/habits.js` | `tests/engine.test.mjs` | verified |
| R14 | Screen-time cap is a measurement, never a calendar block | `web/js/core/habits.js` | `tests/engine.test.mjs`<br>`tests/acceptance.test.mjs` | verified |
| R15 | Goal weights 70/20/10 over flexible minutes, integer largest-remainder | `web/js/core/goals.js` | `tests/engine.test.mjs` | verified |
| R16 | Wake progression gated on 3 adequate nights, consent and bedtime | `web/js/core/sleep.js` | `tests/engine.test.mjs` | verified |
| R17 | Teen sleep protection 8-10h, default 9h, supportive advice not diagnosis | `web/js/core/sleep.js` | `tests/engine.test.mjs` | verified |
| R18 | Local insights: 2-hour bins, repeated samples on distinct dates, counts and uncertainty | `web/js/core/insights.js` | `tests/engine.test.mjs` | verified |
| R19 | Repeated skips produce move/shrink/pause/remove with a cooldown | `web/js/core/insights.js` | `tests/engine.test.mjs` | verified |
| R20 | Completion, coverage and partial reported separately; no denominator is no data | `web/js/core/progress.js` | `tests/engine.test.mjs` | verified |
| R21 | Pillar levels at 0/7/21/30 confirmed successes with recovery gate | `web/js/core/progress.js` | `tests/engine.test.mjs` | verified |
| R22 | Grace days: two per local week, raw numbers unchanged | `web/js/core/progress.js` | `tests/engine.test.mjs` | verified |
| R23 | Backfill never infers task completion from a day-level answer | `web/js/state.js`<br>`web/js/ui/home.js` | `tests/app.test.mjs`<br>`tests/acceptance.test.mjs` | verified |
| R24 | occurredAt and recordedAt stored separately | `web/js/state.js` | `tests/app.test.mjs`<br>`tests/acceptance.test.mjs` | verified |
| R25 | Backup validation before any write, rollback snapshot, atomic restore | `web/js/core/backup.js`<br>`web/js/state.js` | `tests/store.test.mjs`<br>`tests/app.test.mjs` | verified |
| R26 | Starter exports migrate without claiming planned time was actual | `web/js/core/backup.js` | `tests/store.test.mjs` | verified |
| R27 | No accounts, GPS, analytics, remote fonts or default cloud sync | `web/index.html`<br>`web/js/app.js` | `tests/static-check.mjs` | verified |
| R28 | Journal text never leaves the device or reaches notifications | `web/js/ui/home.js`<br>`web/js/ui/progress.js` | `tests/app.test.mjs` | verified |
| R29 | Journal off means nothing new is written | `web/js/state.js`<br>`web/js/ui/home.js` | `tests/acceptance.test.mjs` | verified |
| R30 | Reminders are opt-in, in-app first, and never required for planning<br><em>In-app due list and permission flow exist; background alarms are not implemented on web and are stated as such in the UI</em> | `web/js/ui/settings.js`<br>`web/js/core/rules.js` | `tests/acceptance.test.mjs` | partial |
| R31 | Five tabs with retained scroll and keyboard alternatives<br><em>Drag is not used at all; move/split are buttons, so a keyboard path always exists</em> | `web/js/app.js` | `tests/static-check.mjs` | verified |
| R32 | English and Hinglish with locale fallback and no concatenated sentences | `web/js/core/i18n.js` | `tests/static-check.mjs` | verified |
| R33 | Glass, flat and soft surfaces; light, dark and system themes; opaque fallback<br><em>Contrast and 200% zoom need a visual pass: docs/QA.md</em> | `web/css/tokens.css`<br>`web/css/app.css` | `tests/static-check.mjs` | verified |
| R34 | 320px layout, 48px targets, focus-visible, reduced motion, forced colours | `web/css/app.css` | `tests/static-check.mjs` | verified |
| R35 | Android wrapper packages the same web build with no remote loads<br><em>No Android SDK or Gradle in this environment: the project is written but has never been compiled. See docs/ANDROID.md</em> | `android/app/src/main/java/example/dayflow/MainActivity.kt` | - | unverified |
| R36 | Insight provider boundary stays local; no key in web or APK | `contracts/insights.ts`<br>`web/js/core/insights.js` | `tests/static-check.mjs`<br>`tests/acceptance.test.mjs` | verified |
| R37 | No fabricated test passes, screenshots or performance claims<br><em>Report lists the exact commands run and separates automated, manual and unverified</em> | `docs/TEST-REPORT.md`<br>`docs/ADR.md` | - | verified |
| R38 | Release gate: signed artifacts and store readiness<br><em>NO-GO: no signing environment, no device testing, no store account. Documented, not claimed</em> | `docs/RELEASE.md` | - | blocked |
| R39 | Contrast measured with a tool for every text pair, both themes<br><em>10 UI pairs per theme, 4.5:1 body and 3:1 control minimums; palette adjusted where a pair failed</em> | `web/js/core/contrast.js`<br>`assets/tokens.json`<br>`web/css/tokens.css` | `tests/contrast.test.mjs` | verified |
| R40 | One day builder per role: student, working, business, homemaker, mixed, custom<br><em>Worker meetings and commute are locks; homemaker blocks split into 10-15 minute pieces</em> | `web/js/core/days.js`<br>`web/js/state.js` | `tests/days.test.mjs` | verified |
| R41 | Temporary modes have a start, an expiry and a manual end<br><em>An expired mode reads as normal without a background job</em> | `web/js/state.js`<br>`web/js/ui/plan.js` | `tests/app.test.mjs` | verified |
| R42 | Component gallery with per-theme and per-surface rendering<br><em>Screenshot docs/screenshots/10-gallery.png</em> | `web/gallery.html`<br>`web/js/gallery.js` | `tests/static-check.mjs` | verified |
| R43 | Wake time compared with the stored target, with a tolerance | `web/js/core/days.js`<br>`web/js/ui/home.js` | `tests/days.test.mjs`<br>`tests/app.test.mjs` | verified |
| R44 | Focus minutes, movement minutes, meal days, mood and energy from confirmed logs only | `web/js/core/progress.js`<br>`web/js/state.js` | `tests/app.test.mjs` | verified |
| R45 | Goal review offered after fourteen days | `web/js/core/days.js`<br>`web/js/state.js` | `tests/days.test.mjs` | verified |
| R46 | Android project compiles with JDK 17, compileSdk 35, minSdk 21<br><em>An external build of v1.0.0 produced a debug APK (926,271 bytes) on JDK 17 + SDK 35 + Gradle 8.9. Device testing still missing</em> | `android/app/src/main/java/example/dayflow/MainActivity.kt`<br>`android/app/build.gradle.kts` | - | partial |
| R47 | Architecture decision record for the deviations<br><em>Five ADRs: no build step, day document, two-phase placement, preview data, skipped-not-faked</em> | `docs/ADR.md` | - | verified |
| R48 | Clean CI running type-free checks, tests and matrix drift<br><em>Workflow written; no CI service has run it in this environment</em> | `.github/workflows/ci.yml` | - | partial |
| R49 | Glassmorphic design system: mesh background, translucent layered surfaces, inner light border, multi-layer shadows<br><em>Glass, flat and soft are visibly different; flat is fully opaque</em> | `web/css/tokens.css`<br>`web/css/app.css` | `tests/contrast.test.mjs`<br>`tests/static-check.mjs` | verified |
| R50 | Type scale, spacing scale and hierarchy with one hero per screen | `web/css/tokens.css`<br>`web/js/ui/home.js` | `tests/static-check.mjs` | verified |
| R51 | Inline SVG icon set for tabs and actions | `web/js/ui/icons.js`<br>`web/js/app.js`<br>`web/js/ui/components.js` | `tests/static-check.mjs` | verified |
| R52 | Short tasteful motion that respects prefers-reduced-motion<br><em>View enter, sheet, menu, ring fill, meter; all disabled under reduce-motion</em> | `web/css/app.css` | `tests/static-check.mjs` | verified |
| R53 | Row actions: one primary action, secondary actions behind a menu | `web/js/ui/components.js` | `tests/static-check.mjs` | verified |
| R54 | Three accent themes (mint, violet, amber) in both light and dark | `web/css/tokens.css`<br>`web/js/state.js`<br>`web/js/ui/settings.js` | `tests/contrast.test.mjs`<br>`tests/app.test.mjs` | verified |
| R55 | Running timer that survives reload, records actual minutes | `web/js/state.js`<br>`web/js/ui/components.js` | `tests/app.test.mjs` | verified |
| R56 | Interval capture (one-tap reps) and checklist capture inside a block | `web/js/state.js`<br>`web/js/ui/home.js` | `tests/app.test.mjs` | verified |
| R57 | Journal emoji-only entry and delete an entry | `web/js/ui/home.js`<br>`web/js/state.js` | `tests/app.test.mjs` | verified |
| R58 | Check-in draft survives process death and is restored only with consent | `web/js/state.js`<br>`web/js/ui/home.js` | `tests/app.test.mjs` | verified |
| R59 | Quiet hours configurable in Settings<br><em>In-app reminders only; closed-browser alarms are still not promised</em> | `web/js/ui/settings.js`<br>`web/js/state.js` | `tests/app.test.mjs` | verified |

## What each state means

- **verified**: a test in this repository exercises it and passed in the run recorded in `docs/TEST-REPORT.md`.
- **partial**: the behaviour exists but part of it (a browser or device step) is only covered by the manual checklist in `docs/QA.md`.
- **unverified**: written but never executed here. Android is the only such row.
- **blocked**: needs something this environment does not have (signing, a device, a store account).
