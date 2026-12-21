# Release status: NO-GO

Compiling is not shipping. This build is a working web app, not a release.

## What is ready

- Web build runs from a static host with no build step, no account and no server data.
- 86 automated tests pass, 3 are skipped (browser or device), 17 static checks pass. See `docs/TEST-REPORT.md`.
- Traceability matrix audited row by row: `docs/TRACEABILITY.md` (35 verified, 1 partial, 1 unverified, 1 blocked).

## Missing evidence for a release

| Gate | State | What is needed |
| --- | --- | --- |
| Android build | **unverified** | Android SDK 35, JDK 17, Gradle 8.9; build and run on API 21 and a current device |
| Signed AAB / test APK | **absent** | Owner-controlled signing environment; never commit signing material |
| Install and offline reload | **not run** | `docs/QA.md` section 1 in a real browser profile |
| Keyboard and 200% zoom | **not run** | `docs/QA.md` section 2 |
| Contrast measurement | **by eye only** | A contrast checker against the palette in `assets/tokens.json` |
| Device matrix | **not run** | API 21, 23, 26, 30, 33, 35 and current stable; record WebView versions |
| Store requirements | **not checked** | Play Console target API rules change; confirm at release time |
| Privacy notice | **draft** | `docs/PRIVACY.md` needs the operator's name, contact and retention wording reviewed |
| Rollback drill | **not run** | Staged rollout, restore and rollback with real data |

## What must not be claimed

- That an APK exists. None has been built.
- That the app is tested on Android. It has never run on a device.
- Any performance number. None was measured.
- That the privacy notice is legally reviewed. It is a draft for a reviewer.

## Path to GO

1. Build the Android app per `docs/ANDROID.md`; fix whatever the compiler finds; record the commands and results.
2. Run `docs/QA.md` end to end on a real device and a real browser profile; append results to `docs/TEST-REPORT.md`.
3. Measure contrast; adjust `assets/tokens.json` and `css/tokens.css` together (the static check keeps them in step).
4. Complete the privacy notice and have it reviewed.
5. Sign in the owner's environment, produce an AAB and a test APK, run the rollback drill.
