# Status: working web build, NO-GO for release

## Implemented and tested
- Web PWA: five tabs, onboarding, check-in to plan, planner with move/split/remove/undo, habits with weekly curves, progress with coverage and pillars, evening reflection, insights, settings, backup/import/migrate/erase, offline shell, English and Hinglish.
- Engine: precedence, reason codes, half-open intervals, cross-midnight blocks, student variants, revision spacing, habit curves, goal allocation, wake progression, local insights.
- Storage: IndexedDB with localStorage and memory fallbacks, revision guards, quota and corruption handling.
- 86 automated tests pass, 3 skipped (browser or device), 17 static checks pass. See docs/TEST-REPORT.md.

## Not implemented or not verified
- Android: the Kotlin wrapper is written and has never been compiled. No APK exists.
- Background reminders: in-app due list only; no closed-browser alarms, and the UI says so.
- Install and offline reload in a real browser profile, 200% zoom, keyboard-only walk-through, contrast measurement, device matrix: manual, see docs/QA.md.
- Signed artifacts, store readiness, rollback drill: see docs/RELEASE.md (NO-GO).

## Known limitations
- The engine works in local wall-clock minutes and does not model a 23-hour DST day; the check-in captures the real clock instead.
- IndexedDB could not be exercised in the headless browser used here (it timed out and the app correctly fell back to localStorage). The IndexedDB path is unit-tested only through its backend interface, not in a real browser.

## 1.4.0 - preview light-mode fix (no app behaviour change)

- Preview B light: primary buttons were white on white. The theme-scoped generic `.btn` fill sat after `.btn-primary` at equal specificity and won. Scoped the generic fill to `.btn:not(.btn-primary)` and added a final explicit `.btn-primary` rule (accent fill, accent-ink label). Same latent ordering hazard removed from preview A light.
- Preview B dark: `--text-dim` raised from 0.52 to 0.62 alpha; the new measured audit caught it below 4.5:1.
- Added `docs/previews/palettes.json` (exact preview colours) and `tests/preview-contrast.test.mjs`, which composites the real translucent fills and measures contrast for both directions and themes, checks the palette JSON against the stylesheets, and fails if the B-light primary rule loses its fill or label.
- No application code changed: the two directions are still preview-only and neither is applied to the main app.
