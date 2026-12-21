# Android debug source

Install JDK 17, Android SDK 35 and Gradle 8.9. Open android/ in Android Studio, or from android/ run `gradle assembleDebug` (CI does this in .github/workflows/android.yml). First build needs network for dependencies. Configure the SDK via ANDROID_HOME or local.properties. Debug output: app/build/outputs/apk/debug/app-debug.apk. App sourceSets refer to ../../web from android/app, so keep the folders together. No internet permission. Change the example package ID before distribution.

## How the web app is served

MainActivity does not use a file:// URL. It serves the bundled web folder through `androidx.webkit.WebViewAssetLoader`:

- the loader maps `/assets/` to the APK's assets (`AssetsPathHandler`), and the web sources arrive there through `sourceSets["main"].assets.srcDir("../../web")`
- the WebView loads `https://appassets.androidplatform.net/assets/index.html`
- `shouldInterceptRequest` hands every request to the loader, so the document and its CSS/JS/SVG come from the APK
- WebView settings: JavaScript on, DOM storage on, database on, file access off, content access off, network loads blocked

This gives the page a stable https origin instead of a file origin, which keeps localStorage stable across WebView versions and keeps service workers usable. Nothing is fetched from the network.

The project builds locally and in CI. Debug APKs are unsigned release builds in all but name: never commit signing material, and change the package ID before distribution. Test API 21/23/26/30/33/35 and current stable, physical API 21 included, and record the WebView version. minSdk is not a guarantee. JSON transfer is browser-only in this starter; no native reminders, database or durable Android backup yet.
