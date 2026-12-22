# Manual QA checklist

Three acceptance cases cannot run in Node. They are marked `skipped` in the suite, never `passed`. This file is the script for them, plus the visual checks the static checks can only approximate.

Record the date, browser version and result for each line. Anything not run stays unrun.

## 1. Offline reload after installation (case 8)

1. Serve the app: `python3 -m http.server 8080 --directory web`.
2. Open `http://localhost:8080` twice (the second load is what installs the cache).
3. DevTools -> Application -> Service Workers: confirm `planora-v1-...` is activated.
4. Complete one check-in so there is data.
5. DevTools -> Network -> Offline. Reload.
6. Expect: the app loads, the plan is still there, the header shows `Offline`.
7. Repeat with DevTools -> Application -> Storage cleared and offline: expect the shell from cache and an empty app, not a crash.

## 2. Keyboard only at 200% (case 23)

1. Zoom the browser to 200% (Cmd/Ctrl + `+`).
2. Tab through the shell: brand, status, then the five tabs. Arrow keys move between tabs.
3. Open a check-in with Enter, fill every field with the keyboard, submit.
4. On the Plan tab, reach a row's Done / Partly / Skip / Move / Split / Remove with Tab and activate with Enter.
5. Expect: a visible focus ring on every control, no control hidden behind the tab bar, no horizontal scrolling at 320 px width.

## 3. Android round trip (case 22)

Blocked here: no Android SDK, so the APK has never been built. Steps for when it is:

1. Build a debug APK (see `docs/ANDROID.md`).
2. Install, complete a check-in, export a backup from Settings.
3. Share the JSON to the desktop, import it in the browser build, confirm the same days and statuses.

## 4. Visual and contrast pass

- **Themes**: dark, light, system. In each: Home, Plan, Habits, Progress, Settings.
- **Surfaces**: glass, flat, soft. Flat must be fully opaque with no blur.
- **Contrast**: body text at least 4.5:1, controls at least 3:1. The palette in `assets/tokens.json` is checked by eye here, not by a tool in this repo.
- **Widths**: 320 px, 390 px, 768 px, 1280 px, and landscape at 720 px height.
- **Motion**: enable "reduce motion" at OS level; transitions should stop.
- **Forced colours**: Windows high-contrast mode should keep borders and the primary button visible.

## 5. Update and rollback

1. Change `VERSION` in `web/sw.js` and edit any file.
2. Reload: expect the "A new version is ready" toast with Reload.
3. Reload: the new version serves, the old cache is deleted, data is intact.
4. Roll back by restoring the previous `sw.js` and reloading twice; data must survive.

## 6. Privacy spot-check

- DevTools -> Network: with `?demo=1` off, the only requests are same-origin files.
- No `fetch`, `XMLHttpRequest` or `sendBeacon` in `web/` (the static check enforces this).
- Journal text never appears in a notification body or in `localStorage` under a different key than the app's own document.
