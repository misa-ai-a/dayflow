package example.dayflow

import android.app.Activity
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * Local reminders.
 *
 * DAYFLOW runs inside a WebView, which has no Notification API, so reminders are
 * scheduled natively: AlarmManager plus a BroadcastReceiver that posts the
 * notification and schedules the next day's.
 *
 * Deliberately inexact: setAndAllowWhileIdle() needs no special permission and
 * fires within a small window, which is right for a routine reminder. Exact
 * alarms would need SCHEDULE_EXACT_ALARM (denied by default on Android 14+ and
 * an extra settings trip for the user) or USE_EXACT_ALARM (restricted by Google
 * Play to alarm-clock and calendar apps). Neither is worth it here.
 *
 * Quiet hours are enforced twice: nothing is scheduled inside the window, and
 * the receiver drops a notification that somehow lands inside it.
 */
class NotificationsBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    companion object {
        const val TAG = "DAYFLOW-NOTIFY"
        const val CHANNEL_ID = "reminders_v1"
        const val EXTRA_REMINDER_KIND = "reminderKind"
        /** Every channel the app owns, so the settings card can report muted ones. */
        val CHANNELS = listOf("reminders_v1", "habits_v1", "daily_plan_v1", "weekly_review_v1", "misc_v1")

        /** Which channel a reminder kind posts on. */
        fun channelFor(kind: String?): String = when (kind) {
            "habit" -> "habits_v1"
            "plan" -> "daily_plan_v1"
            "review" -> "weekly_review_v1"
            else -> "reminders_v1"
        }

        /**
         * Create every channel once. A notification on a channel that does not
         * exist is silently dropped on API 26+, so this runs before anything posts.
         */
        fun ensureChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            val names = mapOf(
                "reminders_v1" to "DAYFLOW reminders",
                "habits_v1" to "Habit reminders",
                "daily_plan_v1" to "Day plan",
                "weekly_review_v1" to "Weekly summary",
                "misc_v1" to "Other"
            )
            for ((id, name) in names) {
                if (manager.getNotificationChannel(id) != null) continue
                val channel = NotificationChannel(id, name, NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "Reminders from your routine. Everything stays on this phone."
                    enableVibration(true)
                }
                manager.createNotificationChannel(channel)
            }
        }
        const val PREFS = "dayflow-reminders"
        const val KEY_CONFIG = "config"
        const val EXTRA_REMINDER_ID = "reminderId"
        const val EXTRA_REMINDER_LABEL = "reminderLabel"
        const val EXTRA_ROUTE = "route"
        const val PERMISSION_REQUEST = 4712
    }

    private val prefs get() = activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)

    @JavascriptInterface
    fun state(): String {
        val permission = when {
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU -> "granted"
            activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED -> "granted"
            else -> "prompt"
        }
        val config = JSONObject(prefs.getString(KEY_CONFIG, "{}") ?: "{}")
        return JSONObject()
            .put("permission", permission)
            .put("enabled", config.optBoolean("enabled", false))
            .put("scheduled", scheduledCount())
            .put("canExact", canExact())
            .put("platform", Build.VERSION.SDK_INT)
            .toString()
    }

    private fun canExact(): Boolean = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (activity.getSystemService(Context.ALARM_SERVICE) as? AlarmManager)?.canScheduleExactAlarms() == true
    } else {
        true
    }

    @JavascriptInterface
    fun requestPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            emit("permission", JSONObject(state()))
            return
        }
        if (activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            emit("permission", JSONObject(state()))
            return
        }
        // requestPermissions from the WebView bridge thread is dropped without a
        // dialog, which makes the button look dead.
        activity.runOnUiThread {
            try {
                activity.requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), PERMISSION_REQUEST)
            } catch (error: Exception) {
                Log.w(TAG, "permission request failed", error)
            }
        }
    }

    /** Called from MainActivity.onRequestPermissionsResult. */
    fun onPermissionResult() {
        val granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        prefs.edit().putBoolean("permissionDenied", !granted).apply()
        ensureChannel()
        // A grant is the moment to arm everything again: nothing could be
        // scheduled while the permission was missing.
        if (granted) {
            val config = prefs.getString(KEY_CONFIG, null)
            if (!config.isNullOrBlank()) {
                try {
                    ReminderScheduler.rescheduleAll(activity, config)
                } catch (error: Exception) {
                    Log.w(TAG, "re-arm after grant failed", error)
                }
            }
        }
        emit("permission", JSONObject(state()))
    }

    /**
     * configJson: { enabled, quietFrom, quietTo,
     *               reminders: [ { id, label, at: "HH:MM", route } ] }
     */
    @JavascriptInterface
    fun schedule(configJson: String) {
        try {
            val config = JSONObject(configJson)
            prefs.edit().putString(KEY_CONFIG, config.toString()).apply()
            ensureChannel()
            cancelAllInternal()
            val scheduled = JSONArray()
            val skipped = JSONArray()
            if (!config.optBoolean("enabled", false)) {
                emit("scheduled", JSONObject().put("scheduled", scheduled).put("skipped", skipped))
                return
            }
            val quietFrom = config.optString("quietFrom", "22:00")
            val quietTo = config.optString("quietTo", "07:00")
            val reminders = config.optJSONArray("reminders") ?: JSONArray()
            for (i in 0 until reminders.length()) {
                val reminder = reminders.optJSONObject(i) ?: continue
                val at = reminder.optString("at", "")
                if (at.isBlank()) continue
                if (inQuietHours(at, quietFrom, quietTo)) {
                    skipped.put(JSONObject().put("id", reminder.optString("id")).put("reason", "quiet-hours").put("at", at))
                    continue
                }
                val next = nextOccurrence(at) ?: continue
                scheduleOne(reminder.optString("id"), reminder.optString("label"), reminder.optString("route", "home"), next)
                scheduled.put(JSONObject().put("id", reminder.optString("id")).put("at", at).put("next", next))
            }
            Log.i(TAG, "scheduled ${scheduled.length()} reminders, skipped ${skipped.length()}")
            emit("scheduled", JSONObject().put("scheduled", scheduled).put("skipped", skipped))
        } catch (error: Exception) {
            Log.e(TAG, "schedule failed", error)
            emit("error", JSONObject().put("stage", "schedule").put("message", error.message ?: "Could not schedule reminders."))
        }
    }

    @JavascriptInterface
    fun cancelAll() {
        cancelAllInternal()
        prefs.edit().remove(KEY_CONFIG).apply()
        emit("cancelled", JSONObject().put("scheduled", 0))
    }

    @JavascriptInterface
    fun listScheduled(): String {
        val array = JSONArray()
        val config = JSONObject(prefs.getString(KEY_CONFIG, "{}") ?: "{}")
        val reminders = config.optJSONArray("reminders") ?: JSONArray()
        for (i in 0 until reminders.length()) {
            val reminder = reminders.optJSONObject(i) ?: continue
            array.put(
                JSONObject()
                    .put("id", reminder.optString("id"))
                    .put("label", reminder.optString("label"))
                    .put("at", reminder.optString("at"))
                    .put("next", nextOccurrence(reminder.optString("at")) ?: 0L)
            )
        }
        return array.toString()
    }

    private fun scheduledCount(): Int {
        val config = JSONObject(prefs.getString(KEY_CONFIG, "{}") ?: "{}")
        if (!config.optBoolean("enabled", false)) return 0
        return config.optJSONArray("reminders")?.length() ?: 0
    }

    private fun cancelAllInternal() {
        val config = JSONObject(prefs.getString(KEY_CONFIG, "{}") ?: "{}")
        val reminders = config.optJSONArray("reminders") ?: JSONArray()
        val manager = activity.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        for (i in 0 until reminders.length()) {
            val id = reminders.optJSONObject(i)?.optString("id") ?: continue
            pendingIntent(id)?.let { manager.cancel(it) }
        }
    }

    private fun scheduleOne(id: String, label: String, route: String, triggerAt: Long) {
        val manager = activity.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pending = pendingIntent(id, label, route) ?: return
        try {
            // Inexact on purpose: no permission needed, still survives Doze.
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            Log.i(TAG, "scheduled $id for $triggerAt")
        } catch (error: Exception) {
            Log.e(TAG, "could not schedule $id", error)
        }
    }

    private fun pendingIntent(id: String, label: String? = null, route: String? = null): PendingIntent? {
        val intent = Intent(activity, ReminderReceiver::class.java)
            .putExtra(EXTRA_REMINDER_ID, id)
            .putExtra(EXTRA_REMINDER_LABEL, label ?: id)
            .putExtra(EXTRA_ROUTE, route ?: "home")
        return PendingIntent.getBroadcast(
            activity,
            id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun nextOccurrence(at: String): Long? {
        val parts = at.split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull() ?: return null
        val minute = parts.getOrNull(1)?.toIntOrNull() ?: 0
        val calendar = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        return calendar.timeInMillis
    }

    private fun inQuietHours(at: String, quietFrom: String, quietTo: String): Boolean {
        val minutes = minutesOf(at) ?: return false
        val from = minutesOf(quietFrom) ?: return false
        val to = minutesOf(quietTo) ?: return false
        return if (from <= to) minutes in from until to else minutes >= from || minutes < to
    }

    private fun minutesOf(at: String): Int? {
        val parts = at.split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull() ?: return null
        val minute = parts.getOrNull(1)?.toIntOrNull() ?: 0
        return hour * 60 + minute
    }

    fun ensureChannel() = ensureChannels(activity)

    /**
     * Everything the settings card says, straight from the phone: the permission,
     * whether notifications are on at all, which channels are muted, exact timing,
     * how many alarms are armed, and the brand (some brands stop alarms).
     */
    @JavascriptInterface
    fun notificationState(): String {
        val compat = NotificationManagerCompat.from(activity)
        val manager = activity.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        val muted = JSONArray()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
            for (id in CHANNELS) {
                if (manager.getNotificationChannel(id)?.importance == NotificationManager.IMPORTANCE_NONE) muted.put(id)
            }
        }
        val permission = when {
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU -> "granted"
            activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED -> "granted"
            prefs.getBoolean("permissionDenied", false) -> "denied"
            else -> "not-asked"
        }
        return JSONObject()
            .put("permission", permission)
            .put("enabled", compat.areNotificationsEnabled())
            .put("channels", muted)
            .put("exact", canExact())
            .put("scheduled", scheduledCount())
            .put("brand", Build.MANUFACTURER ?: "")
            .put("platform", Build.VERSION.SDK_INT)
            .toString()
    }

    /** The phone's notification settings for this app; the way back after a refusal. */
    @JavascriptInterface
    fun openNotificationSettings(): Boolean = try {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.packageName))
        }
        activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (error: Exception) {
        Log.w(TAG, "notification settings did not open", error)
        false
    }

    /** The app's own settings page, where every OEM hides its battery switch. */
    @JavascriptInterface
    fun openBatterySettings(): Boolean = try {
        activity.startActivity(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        true
    } catch (error: Exception) {
        Log.w(TAG, "app settings did not open", error)
        false
    }

    /** Prove delivery: one notification after a few seconds, on the reminder channel. */
    @JavascriptInterface
    fun sendTestNotification(seconds: Int) {
        ensureChannel()
        val delay = seconds.coerceIn(1, 60) * 1000L
        scheduleOne("test-notification", "DAYFLOW test", "home", System.currentTimeMillis() + delay)
    }

    private fun emit(method: String, payload: JSONObject) {
        val script = "window.__dayflowNotify && window.__dayflowNotify(" +
            JSONObject.quote(method) + ", " + payload.toString() + ");"
        webView.post { webView.evaluateJavascript(script, null) }
    }
}
