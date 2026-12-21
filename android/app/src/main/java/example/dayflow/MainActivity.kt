package example.dayflow
import android.app.Activity
import android.os.Bundle
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
class MainActivity : Activity() {
    private lateinit var page: WebView
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        page = WebView(this)
        page.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowContentAccess = false
            allowFileAccess = false
            blockNetworkLoads = true
        }
        page.webChromeClient = WebChromeClient()
        page.webViewClient = object : WebViewClient() {
            @Deprecated("Legacy API compatibility")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean = true
        }
        page.setOnApplyWindowInsetsListener { v, i ->
            v.setPadding(i.systemWindowInsetLeft, i.systemWindowInsetTop, i.systemWindowInsetRight, i.systemWindowInsetBottom)
            i
        }
        setContentView(page)
        page.loadUrl("file:///android_asset/index.html")
    }
    override fun onDestroy() { page.destroy(); super.onDestroy() }
}
