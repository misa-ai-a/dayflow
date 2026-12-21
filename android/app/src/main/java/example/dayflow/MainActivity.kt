package example.dayflow

import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader

/**
 * DAYFLOW Android shell.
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

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)

        loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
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
            page.loadUrl("https://appassets.androidplatform.net/assets/index.html")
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

    override fun onDestroy() {
        page.destroy()
        super.onDestroy()
    }
}
