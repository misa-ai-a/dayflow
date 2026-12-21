# Screen time: what to test on the phone

This branch adds a read-only screen-time bridge. Nothing is read until the user turns on Usage access for DAYFLOW in Android settings.

## The three states

1. **Browser build** (the website): the card says screen time is measured in the Android app. No button, nothing read.
2. **Android app, permission not granted**: the card explains what it will read and shows one button, "Turn screen time on". Tapping it opens Android's Usage access screen.
3. **Android app, permission granted**: the card shows today's total app time and the five apps used most today.

## Steps for a tester

1. Install the APK. Uninstall any older DAYFLOW first if the install is refused (signature mismatch).
2. Open DAYFLOW and go to **Progress**. Scroll to the **Screen time** card.
3. Expected on a fresh install: the explanation and the button **Turn screen time on**. The dim line under it reads `Bridge yes - usage access no - 0 day(s) read`.
4. Tap the button. Android opens **Usage access** (Settings > Special app access > Usage access on most phones).
5. Find **DAYFLOW** in that list and turn it on. Some phones ask for a confirmation.
6. Press back. DAYFLOW re-draws the card by itself when it comes back to the foreground.
7. Expected now: a total like `2h 40m of app time today` and the five most used apps. The dim line reads `Bridge yes - usage access yes - 7 day(s) read`.

If step 7 shows a total of zero on a phone that has been used all day, the system may not have flushed stats yet; reopen the app a few minutes later.

## The debug line

The dim line at the bottom of the card is the whole diagnosis:

| Line | Meaning |
| --- | --- |
| `Bridge no - usage access no - 0 day(s) read` | The page never reached the native side. This is a build problem, not a permission problem. |
| `Bridge yes - usage access no - 0 day(s) read` | The bridge is there; Android has not granted usage access. The button should open the right screen. |
| `Bridge yes - usage access yes - 7 day(s) read` | Working. If the list is still empty, Android genuinely has no usage recorded for today. |

The same line is printed to the WebView console as `[DAYFLOW screentime] bridge=... access=... days=... totalMin=...`. On a developer machine, `adb logcat -s DAYFLOW-SCREENTIME` shows the native side: the app-op mode, whether the settings screen opened, and how many minutes were summed per query.

## Developer shortcuts

```bash
# grant usage access without touching Settings (test devices only)
adb shell appops set example.dayflow android:get_usage_stats allow

# what the OS actually holds
adb shell dumpsys usagestats | head -40

# native side of the bridge
adb logcat -s DAYFLOW-SCREENTIME
```

## Limits worth knowing

- Usage stats are **foreground time per app**, summed per calendar day. Background work does not count.
- Android keeps a limited history window. DAYFLOW snapshots each day into its own store the first time it sees it (`screentime-YYYY-MM-DD` records in the existing `samples` store), so a day that was seen once survives the OS dropping it.
- DAYFLOW's own time is excluded from the total.
- Labels need package visibility; the manifest declares a `<queries>` block for launcher apps instead of asking for `QUERY_ALL_PACKAGES`.
