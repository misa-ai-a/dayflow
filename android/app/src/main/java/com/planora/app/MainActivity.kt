package com.planora.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import java.io.IOException
import java.util.Locale

/**
 * Planora Android shell.
 *
 * The web build in ../../web is packaged into assets (sourceSets["main"]
 * .assets.srcDir("../../web")) and served through androidx.webkit's
 * WebViewAssetLoader from a single https origin:
 *
 *     https://appassets.androidplatform.net/assets/index.html
 *
 * Why the asset loader and not file:// or a hand-written interceptor:
 *   - a stable https origin gives localStorage a durable home, which a file://
 *     origin does not on older WebViews;
 *   - the loader resolves paths against the APK's assets only, so nothing can
 *     escape into the filesystem, and the manifest declares no INTERNET
 *     permission, so the app cannot reach the network at all.
 *
 * No JavaScript bridge is exposed: nothing in the page can call into Kotlin.
 * Backup import/export stays in the web layer, which is the same path the
 * browser build uses.
 */
class MainActivity : Activity() {

    private lateinit var page: WebView
    private lateinit var loader: WebViewAssetLoader
    private lateinit var updates: UpdateBridge
    private lateinit var notifications: NotificationsBridge
    private lateinit var steps: StepsBridge
    private lateinit var alerts: AlertsBridge

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)

        // Opening the app ends any backoff and re-plans from now: whatever was
        // missed while it was closed is not queued up.
        AlertStore.noteOpen(this)

        loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", assetHandler())
            .build()

        page = WebView(this)
        page.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            mediaPlaybackRequiresUserGesture = true
            // No INTERNET permission is declared, so the app cannot reach the
            // network; the asset loader is the only content source.
        }
        // Launcher icon: one activity-alias per design, one enabled at a time.
        page.addJavascriptInterface(IconBridge(this), "PlanoraIcon")
        // Screen time: four read-only usage methods, gated on the usage-access app-op.
        page.addJavascriptInterface(UsageBridge(this), "PlanoraNative")
        // Updates: check, download, install. Results arrive as window.__planoraUpdate().
        updates = UpdateBridge(this, page)
        page.addJavascriptInterface(updates, "PlanoraUpdate")
        // Local reminders: AlarmManager + notifications, since a WebView has no
        // Notification API. Inexact alarms, no special permission.
        notifications = NotificationsBridge(this, page)
        page.addJavascriptInterface(notifications, "PlanoraNotify")
        notifications.ensureChannel()
        // Steps: the phone's own step-counter sensor, stored per day on the device.
        steps = StepsBridge(this, page)
        page.addJavascriptInterface(steps, "PlanoraSteps")
        // All-day counting lives in a foreground service, so opening the app is
        // also where a service killed by the system gets put back.
        if (StepsStore.isEnabled(this) && StepsStore.hasPermission(this)) {
            StepsService.start(this)
            StepsCatchupJob.schedule(this)
        }
        // Proactive notifications: the page sends the plan, native keeps the
        // alarms. Nothing here writes notification text.
        alerts = AlertsBridge(this, page, steps)
        page.addJavascriptInterface(alerts, "PlanoraAlerts")
        // Stale alarms are dropped here; the page sends a fresh plan as soon as
        // it has loaded its data.
        AlertScheduler.rescheduleAll(this)
        page.webChromeClient = WebChromeClient()
        page.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                // There are no links out: anything off our own origin is dropped.
                request.url.host != "appassets.androidplatform.net"
        }
        page.setOnApplyWindowInsetsListener { view, insets ->
            view.setPadding(
                insets.systemWindowInsetLeft,
                insets.systemWindowInsetTop,
                insets.systemWindowInsetRight,
                insets.systemWindowInsetBottom
            )
            insets
        }

        setContentView(page)
        if (state != null && page.restoreState(state) != null) {
            // restored the previous page and its history
        } else {
            val route = intent?.getStringExtra(NotificationsBridge.EXTRA_ROUTE)
            page.loadUrl(
                "https://appassets.androidplatform.net/assets/index.html" + (route?.let { "#$it" } ?: "")
            )
        }
    }

    /**
     * AssetsPathHandler guesses MIME types through Android's MimeTypeMap, which
     * has no entry for woff2 (it maps woff to application/font-woff) and falls
     * back to text/plain. Fonts are served with their real type here so the
     * bundled Inter face loads instead of silently falling back to a system
     * font. Everything else goes to the stock handler.
     */
    private fun assetHandler(): WebViewAssetLoader.PathHandler =
        object : WebViewAssetLoader.PathHandler {
            private val inner = WebViewAssetLoader.AssetsPathHandler(this@MainActivity)

            override fun handle(path: String): WebResourceResponse? {
                val mime = when (path.substringAfterLast('.', "").lowercase(Locale.ROOT)) {
                    "woff2" -> "font/woff2"
                    "woff" -> "font/woff"
                    "ttf" -> "font/ttf"
                    "otf" -> "font/otf"
                    else -> return inner.handle(path)
                }
                return try {
                    WebResourceResponse(mime, null, 200, "OK", mapOf("Cache-Control" to "no-cache"), assets.open(path))
                } catch (error: IOException) {
                    null
                }
            }
        }

    override fun onResume() {
        super.onResume()
        if (::alerts.isInitialized) {
            AlertStore.noteOpen(this)
            AlertScheduler.rescheduleAll(this)
            alerts.onAppResumed()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        page.saveState(outState)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK && page.canGoBack()) {
            page.goBack()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == NotificationsBridge.PERMISSION_REQUEST && ::notifications.isInitialized) {
            notifications.onPermissionResult()
        }
        if (requestCode == StepsBridge.PERMISSION_REQUEST && ::steps.isInitialized) {
            steps.onPermissionResult()
        }
        if (requestCode == AlertsBridge.PERMISSION_REQUEST && ::alerts.isInitialized) {
            alerts.onPermissionResult()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val route = intent.getStringExtra(NotificationsBridge.EXTRA_ROUTE) ?: return
        page.post {
            page.evaluateJavascript("window.planora && window.planora.setView(" + org.json.JSONObject.quote(route) + ")", null)
        }
    }

    @Deprecated("Required to receive the folder picker result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 4711 && ::updates.isInitialized) {
            updates.onFolderPicked(if (resultCode == RESULT_OK) data?.data else null)
        }
    }

    override fun onDestroy() {
        // Only this page's listener goes; the service keeps counting if it is on.
        if (::steps.isInitialized) steps.detach()
        if (::alerts.isInitialized) alerts.detach()
        page.destroy()
        super.onDestroy()
    }
}
