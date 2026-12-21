# Android wrapper

**Status: builds in CI, not yet run on a device.** GitHub Actions compiles a debug APK on every push to main (`.github/workflows/android.yml`) and attaches it to a release. The APK has not been launched on a physical phone from this environment, so runtime behaviour is still unverified below.

## What it does

The Kotlin shell packages the same `web/` folder into assets (`sourceSets["main"].assets.srcDir("../../web")`) and serves it through `androidx.webkit.WebViewAssetLoader` from one https origin:

```
https://appassets.androidplatform.net/assets/index.html
```

`shouldInterceptRequest` hands every request to the loader, which maps `/assets/` to `AssetsPathHandler` and resolves paths inside the APK's assets only.

Why not `file://`, and why the loader rather than a hand-written interceptor:

- A stable https origin gives `localStorage` a durable home. On older WebViews a `file://` origin is unreliable for storage, which would silently lose data.
- The loader only ever serves packaged assets, so nothing can escape into the filesystem.
- No `INTERNET` permission is declared, so the app cannot make a network request even if a script tried.
- A hand-written interceptor against a made-up origin (`https://dayflow.local`) does not load the main document on a device without the `INTERNET` permission; the asset loader is the supported way to serve packaged content offline.

Hardening in the shell:

- `allowFileAccess = false`, `allowContentAccess = false`, no `file://` origin at all.
- No `INTERNET` permission in the manifest.
- No `@JavascriptInterface` bridge: nothing in the page can call into Kotlin. Backup import and export stay in the web layer, exactly as in the browser build.
- Links off `appassets.androidplatform.net` are dropped.
- System back goes back inside the WebView first.
- `android:allowBackup="false"` so the OS backup transport does not copy the database off-device.
- Cleartext traffic disabled, insets applied for edge-to-edge.

## Build it

CI (what actually produced the APK):

```bash
# .github/workflows/android.yml — JDK 17 (temurin), Android SDK 35, Gradle 8.9
cd android
gradle assembleDebug
# output: app/build/outputs/apk/debug/app-debug.apk
```

Locally, with JDK 17, Android SDK 35 and Gradle 8.9:

```bash
cd android
gradle wrapper --gradle-version 8.9      # optional, only if you want ./gradlew
./gradlew :app:assembleDebug             # first run needs network for Gradle + AGP + Kotlin + AndroidX WebKit
```

Configure the SDK with `ANDROID_HOME` or `android/local.properties` (`sdk.dir=/path/to/Android/sdk`). Keep `local.properties` and any signing material out of version control (`.gitignore` already covers both).

## What has not been verified

- That the APK launches and renders on a physical device (Anurag reported a launch crash with the old interceptor build; this asset-loader build is the replacement and has not been run on hardware yet).
- That the asset loader serves `index.html`, `js/*`, `css/*` and the icons with correct MIME types on API 21.
- Whether `WebView.saveState`/`restoreState` survives process death with this setup.
- Storage behaviour and quota on old WebViews (API 21/23).
- Rotation, large text, screen reader, edge-to-edge insets on a real device.
- Notification behaviour. There is none: reminders are in-app only, as in the web build.

Change `applicationId` from `example.dayflow` before any distribution. An APK built here is signed with the CI debug key, so it will not update over a copy built on a laptop: uninstall the old one first.

## Known gaps to close before release

1. Native file import/export through the system document picker (currently the web download path inside the WebView).
2. Native database if WebView storage proves unreliable on API 21.
3. A native fallback screen for WebViews without ES modules (API 21 WebView may not support `<script type="module">`; check the WebView version on the target device and consider a bundled build if not).
