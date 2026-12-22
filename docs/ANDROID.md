# Android wrapper

**Status: written, never compiled.** No Android SDK, Gradle or device existed in the environment where this was built. Nothing here has been run. Treat it as a buildable starting point, not a tested app.

## What it does

The Kotlin shell packages the same `web/` folder into assets and serves it from one https origin (`https://planora.local`) through a `WebViewClient` asset interceptor.

Why not `file://`:

- A stable https origin gives `localStorage` and IndexedDB a durable home. On older WebViews a `file://` origin is unreliable for storage, which would silently lose data.
- The interceptor refuses every request that is not a packaged asset, so the page cannot reach the network even if a script tried.

Hardening in the shell:

- `allowFileAccess = false`, `allowContentAccess = false`, no `file://` origin at all.
- No `INTERNET` permission in the manifest: the app cannot make a network request.
- No `@JavascriptInterface` bridge: nothing in the page can call into Kotlin. Backup import and export stay in the web layer, exactly as in the browser build.
- System back goes back inside the WebView first.
- `android:allowBackup="false"` so the OS backup transport does not copy the database off-device.
- Cleartext traffic disabled, insets applied for edge-to-edge.

## Build it

```bash
# prerequisites: JDK 17, Android SDK 35, Gradle 8.9
cd android
gradle wrapper --gradle-version 8.9      # once, creates the wrapper JAR
./gradlew :app:assembleDebug             # first run needs network for Gradle + AGP + Kotlin
# output: app/build/outputs/apk/debug/app-debug.apk
```

Configure the SDK with `ANDROID_HOME` or `android/local.properties` (`sdk.dir=/path/to/Android/sdk`). Keep `local.properties` and any signing material out of version control (`.gitignore` already covers both).

## What has not been verified

- That the Kotlin compiles at all.
- That the asset interceptor serves `index.html`, `js/*`, `css/*` and the icons with correct MIME types on API 21, where `WebResourceResponse` behaves differently.
- Whether `WebView.saveState`/`restoreState` survives process death with this setup.
- Storage behaviour and quota on old WebViews (API 21/23).
- Rotation, large text, screen reader, edge-to-edge insets on a real device.
- Notification behaviour. There is none: reminders are in-app only, as in the web build.

Change `applicationId` from `example.planora` before any distribution.

## Known gaps to close before release

1. Native file import/export through the system document picker (currently the web download path inside the WebView).
2. Native database if WebView storage proves unreliable on API 21.
3. A native fallback screen for WebViews without ES modules (API 21 WebView may not support `<script type="module">`; check the WebView version on the target device and consider a bundled build if not).
