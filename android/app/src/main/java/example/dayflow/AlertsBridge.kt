package example.dayflow

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

/**
 * window.DayflowAlerts: the proactive notification system as the page sees it.
 *
 *   setPlan(json)        the notifications the page wants, in the app's language
 *   setSettings(json)    quiet hours, cap, per-type switches
 *   getSettings()        what is stored
 *   pendingActions()     button presses that happened while the page was away
 *   clearActions()       drop them once applied
 *   firedToday()         how much of the cap is used
 *   permissionState()    POST_NOTIFICATIONS + whether exact alarms are allowed
 *   requestPermission()  asks for notifications
 *   exactAlarmSettings() opens the system screen for exact alarms
 *   testNotification(t)  shows one now, for the Settings preview
 *
 * Results come back as window.__dayflowAlerts(method, payload).
 */
class AlertsBridge(
    private val activity: Activity,
    private val webView: WebView
) {

    companion object {
        const val PERMISSION_REQUEST = 4715

        @Volatile
        private var live: AlertsBridge? = null

        /** A button pressed while the page was closed reaches it as soon as it is back. */
        fun deliver(actionJson: String) {
            val bridge = live ?: return
            try {
                bridge.emit("action", JSONObject(actionJson))
            } catch (error: Exception) {
                Log.e(AlertStore.TAG, "could not hand an action to the page", error)
            }
        }
    }

    init {
        live = this
    }

    @JavascriptInterface
    fun setPlan(json: String) {
        AlertStore.setPlan(activity, json)
        val armed = AlertScheduler.rescheduleAll(activity)
        emit("plan", JSONObject().put("ok", true).put("armed", armed))
    }

    @JavascriptInterface
    fun setSettings(json: String) {
        AlertStore.setSettings(activity, json)
        val armed = AlertScheduler.rescheduleAll(activity)
        emit("settings", JSONObject().put("ok", true).put("armed", armed))
    }

    @JavascriptInterface
    fun getSettings(): String = AlertStore.settings(activity).toString()

    @JavascriptInterface
    fun pendingActions(): String = AlertStore.outbox(activity).toString()

    @JavascriptInterface
    fun clearActions() {
        AlertStore.clearActions(activity)
    }

    @JavascriptInterface
    fun firedToday(): Int = AlertStore.firedToday(activity)

    @JavascriptInterface
    fun permissionState(): String {
        val granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val exact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (activity.getSystemService(Context.ALARM_SERVICE) as? AlarmManager)?.canScheduleExactAlarms() ?: false
        } else {
            true
        }
        return JSONObject()
            .put("permission", if (granted) "granted" else "prompt")
            .put("exactAlarms", exact)
            .put("platform", Build.VERSION.SDK_INT)
            .toString()
    }

    @JavascriptInterface
    fun requestPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        ) {
            emit("permission", JSONObject(permissionState()))
            return
        }
        activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), PERMISSION_REQUEST)
    }

    fun onPermissionResult() {
        emit("permission", JSONObject(permissionState()))
    }

    /** Exact alarms are a separate system switch on Android 12+. */
    @JavascriptInterface
    fun exactAlarmSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        try {
            activity.startActivity(
                Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)
                    .setData(Uri.parse("package:" + activity.packageName))
            )
        } catch (error: Exception) {
            Log.e(AlertStore.TAG, "could not open the exact alarm screen", error)
            try {
                activity.startActivity(Intent(Settings.ACTION_SETTINGS))
            } catch (nested: Exception) {
                Log.e(AlertStore.TAG, "could not open settings", nested)
            }
        }
    }

    /** Settings preview: the next planned notification of this type, right now. */
    @JavascriptInterface
    fun testNotification(type: String) {
        val items = AlertScheduler.items(activity)
        for (i in 0 until items.length()) {
            val item = items.optJSONObject(i) ?: continue
            if (item.optString("type") != type) continue
            AlertNotifier.ensureChannels(activity, AlertStore.plan(activity))
            AlertNotifier.show(activity, item)
            emit("test", JSONObject().put("ok", true).put("type", type))
            return
        }
        emit("test", JSONObject().put("ok", false).put("type", type)
            .put("message", "No planned notification of that type yet."))
    }

    fun detach() {
        if (live === this) live = null
    }

    private fun emit(method: String, payload: JSONObject) {
        val script = "window.__dayflowAlerts && window.__dayflowAlerts(" +
            JSONObject.quote(method) + ", " + payload.toString() + ");"
        webView.post { webView.evaluateJavascript(script, null) }
    }
}
