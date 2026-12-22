package com.planora.app

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * window.PlanoraAlerts: the proactive notification system as the page sees it.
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
 * Results come back as window.__planoraAlerts(method, payload).
 */
class AlertsBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val stepsBridge: StepsBridge
) {

    companion object {
        const val PERMISSION_REQUEST = 4715
        private const val KEY_PERMISSION_DENIALS = "postNotificationsDenials"
        private const val MAX_TEST_DELAY_SECONDS = 60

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

    private val mainHandler = Handler(Looper.getMainLooper())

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
        val permission = when {
            granted -> "granted"
            notificationDenials() >= 2 -> "denied"
            else -> "prompt"
        }
        return JSONObject()
            .put("permission", permission)
            .put("exactAlarms", exact)
            .put("platform", Build.VERSION.SDK_INT)
            .toString()
    }

    private fun notificationDenials(): Int = try {
        AlertStore.prefs(activity).getInt(KEY_PERMISSION_DENIALS, 0)
    } catch (error: Exception) {
        0
    }

    private fun notificationsAllowed(): Boolean =
        (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(activity).areNotificationsEnabled()


    @JavascriptInterface
    fun requestPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        ) {
            emit("permission", JSONObject(permissionState()))
            return
        }
        val denials = notificationDenials()
        val rationale = activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
        if (denials >= 2 || (denials > 0 && !rationale)) {
            openNotificationSettings()
            emit("permission", JSONObject(permissionState()))
            return
        }
        // JavascriptInterface methods run on a background thread; Android drops
        // permission dialogs requested off the Activity's UI thread.
        activity.runOnUiThread {
            try {
                activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), PERMISSION_REQUEST)
            } catch (error: Exception) {
                Log.e(AlertStore.TAG, "notification permission request failed", error)
                emit("permission", JSONObject(permissionState()).put("message", "Could not open notification permission request."))
            }
        }
    }

    fun onPermissionResult() {
        val granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val prefs = AlertStore.prefs(activity)
        if (granted) {
            prefs.edit().putInt(KEY_PERMISSION_DENIALS, 0).apply()
            AlertScheduler.rescheduleAll(activity)
        } else {
            prefs.edit().putInt(KEY_PERMISSION_DENIALS, notificationDenials() + 1).apply()
        }
        emit("permission", JSONObject(permissionState()))
    }

    fun onAppResumed() {
        emit("permission", JSONObject(permissionState()))
    }

    @JavascriptInterface
    fun notificationState(): String {
        val manager = activity.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        val muted = JSONArray()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
            for (type in AlertStore.TYPES) {
                val id = AlertNotifier.channelId(type)
                if (manager.getNotificationChannel(id)?.importance == NotificationManager.IMPORTANCE_NONE) muted.put(id)
            }
        }
        val permission = JSONObject(permissionState())
        return JSONObject()
            .put("permission", permission.optString("permission", "unknown"))
            .put("enabled", NotificationManagerCompat.from(activity).areNotificationsEnabled())
            .put("channels", muted)
            .put("exactAlarms", permission.optBoolean("exactAlarms", false))
            .put("scheduled", AlertScheduler.scheduledCount(activity))
            .put("brand", Build.MANUFACTURER ?: "")
            .put("platform", Build.VERSION.SDK_INT)
            .toString()
    }

    @JavascriptInterface
    fun openNotificationSettings(): Boolean {
        if (activity.isFinishing) return false
        activity.runOnUiThread {
            try {
                val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
                } else {
                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.packageName))
                }
                activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (error: Exception) {
                Log.e(AlertStore.TAG, "could not open notification settings", error)
            }
        }
        return true
    }

    @JavascriptInterface
    fun openBatterySettings(): Boolean {
        if (activity.isFinishing) return false
        activity.runOnUiThread {
            val openedOemScreen = try {
                stepsBridge.openAutostartSettings()
            } catch (error: Exception) {
                Log.w(AlertStore.TAG, "could not open OEM autostart settings", error)
                false
            }
            if (!openedOemScreen) {
                try {
                    stepsBridge.openBatterySettings()
                } catch (error: Exception) {
                    Log.w(AlertStore.TAG, "could not open app battery settings", error)
                }
            }
        }
        return true
    }

    /** Exact alarms are a separate system switch on Android 12+. */
    @JavascriptInterface
    fun exactAlarmSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || activity.isFinishing) return
        activity.runOnUiThread {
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
    }

    /**
     * The web build currently passes a numeric delay (usually 10). The string
     * parameter is intentional: Android's JavascriptInterface coerces numbers
     * to strings here, while legacy type strings still select planned copy.
     */
    @JavascriptInterface
    fun testNotification(value: String?): Boolean {
        val input = value?.trim().orEmpty()
        val numericSeconds = input.toIntOrNull()
        val delaySeconds = numericSeconds?.coerceIn(0, MAX_TEST_DELAY_SECONDS) ?: 0
        val requestedType = if (numericSeconds == null) input else ""
        val plan = AlertStore.plan(activity)
        AlertNotifier.ensureChannels(activity, plan)
        val item = testItem(plan, requestedType)
        val type = item.optString("type", "morning")
        if (!notificationsAllowed()) {
            emit("test", JSONObject().put("ok", false).put("type", type).put("message", "Notifications are not allowed for Planora."))
            return false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = activity.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            if (manager?.getNotificationChannel(AlertNotifier.channelId(type))?.importance == NotificationManager.IMPORTANCE_NONE) {
                emit("test", JSONObject().put("ok", false).put("type", type).put("message", "This notification channel is muted."))
                return false
            }
        }
        val post = Runnable {
            val ok = notificationsAllowed() && AlertNotifier.show(activity, item)
            val result = JSONObject().put("ok", ok).put("type", type)
            if (!ok) result.put("message", "The test notification could not be posted.")
            emit("test", result)
        }
        if (delaySeconds == 0) {
            val ok = notificationsAllowed() && AlertNotifier.show(activity, item)
            val result = JSONObject().put("ok", ok).put("type", type)
            if (!ok) result.put("message", "The test notification could not be posted.")
            emit("test", result)
            return ok
        }
        val queued = mainHandler.postDelayed(post, delaySeconds * 1000L)
        if (!queued) {
            emit("test", JSONObject().put("ok", false).put("type", type).put("message", "The test notification could not be scheduled."))
        }
        return queued
    }

    private fun testItem(plan: JSONObject, requestedType: String): JSONObject {
        val items = plan.optJSONArray("items") ?: JSONArray()
        var source: JSONObject? = null
        for (i in 0 until items.length()) {
            val candidate = items.optJSONObject(i) ?: continue
            val candidateType = candidate.optString("type", "")
            val match = if (requestedType.isNotEmpty()) candidateType == requestedType else candidateType == "morning"
            if (match && candidateType in AlertStore.TYPES) {
                source = candidate
                break
            }
            if (requestedType.isEmpty() && source == null && candidateType in AlertStore.TYPES) source = candidate
        }
        val fallbackType = requestedType.takeIf { it in AlertStore.TYPES } ?: "morning"
        val type = source?.optString("type")?.takeIf { it in AlertStore.TYPES } ?: fallbackType
        val test = source?.let { JSONObject(it.toString()) } ?: JSONObject()
        test.remove("actions")
        test.put("id", "planora-test-notification")
            .put("type", type)
            .put("title", test.optString("title").ifBlank { "Planora" })
            .put("body", test.optString("body").ifBlank { "Test notification" })
            .put("route", test.optString("route").ifBlank { "home" })
        return test
    }

    fun detach() {
        if (live === this) live = null
    }

    private fun emit(method: String, payload: JSONObject) {
        val script = "window.__planoraAlerts && window.__planoraAlerts(" +
            JSONObject.quote(method) + ", " + payload.toString() + ");"
        webView.post { webView.evaluateJavascript(script, null) }
    }
}
