package com.planora.app

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.util.Calendar

/**
 * Posts one reminder, then schedules the same reminder for the next day.
 * Quiet hours are re-checked here, so a reminder that lands inside the window
 * is dropped rather than shown.
 */
class ReminderReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(NotificationsBridge.EXTRA_REMINDER_ID) ?: return
        val label = intent.getStringExtra(NotificationsBridge.EXTRA_REMINDER_LABEL) ?: "Planora"
        val route = intent.getStringExtra(NotificationsBridge.EXTRA_ROUTE) ?: "home"
        // The kind picks the channel, so the person can mute habits without
        // losing the morning brief.
        val kind = intent.getStringExtra(NotificationsBridge.EXTRA_REMINDER_KIND) ?: kindOf(id)
        val prefs = context.getSharedPreferences(NotificationsBridge.PREFS, Context.MODE_PRIVATE)
        val config = JSONObject(prefs.getString(NotificationsBridge.KEY_CONFIG, "{}") ?: "{}")

        if (!config.optBoolean("enabled", false)) return

        val nowMinutes = Calendar.getInstance().let { it.get(Calendar.HOUR_OF_DAY) * 60 + it.get(Calendar.MINUTE) }
        if (inQuietHours(nowMinutes, config.optString("quietFrom", "22:00"), config.optString("quietTo", "07:00"))) {
            Log.i(NotificationsBridge.TAG, "dropped $id: quiet hours")
        } else {
            post(context, id, label, route, kind)
        }
        reschedule(context, config, id, label, route, kind)
    }

    /** Old alarms carry no kind extra; the id still says what they are. */
    private fun kindOf(id: String): String = when {
        id.startsWith("habit") -> "habit"
        id.startsWith("morning") || id.startsWith("soon-") || id.startsWith("missed-") -> "plan"
        id.startsWith("weekly") -> "review"
        else -> "reminder"
    }

    private fun post(context: Context, id: String, label: String, route: String, kind: String) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val channel = NotificationsBridge.channelFor(kind)
        NotificationsBridge.ensureChannels(context)
        val open = Intent(context, MainActivity::class.java)
            .putExtra(NotificationsBridge.EXTRA_ROUTE, route)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pending = PendingIntent.getActivity(
            context,
            id.hashCode(),
            open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_planora)
            .setLargeIcon(NotificationIcons.launcherLargeIcon(context))
            .setContentTitle("Planora")
            .setSubText(label.replace(Regex("DAYFLOW", RegexOption.IGNORE_CASE), "Planora").takeIf { it.isNotBlank() && !it.equals("Planora", ignoreCase = true) })
            .setContentText(textFor(id))
            .setPriority(if (kind == "habit") NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        try {
            manager.notify(id.hashCode(), notification)
            Log.i(NotificationsBridge.TAG, "posted $id")
        } catch (error: SecurityException) {
            Log.w(NotificationsBridge.TAG, "notification refused", error)
        }
    }

    private fun textFor(id: String): String = when (id) {
        "checkin" -> "Time for your check-in. It takes about 30 seconds."
        "evening" -> "Evening check-in: one line each, best moment and tomorrow's first thing."
        else -> "A habit is waiting."
    }

    /** The next day's alarm for this same reminder. */
    private fun reschedule(context: Context, config: JSONObject, id: String, label: String, route: String, kind: String) {
        val reminders = config.optJSONArray("reminders") ?: return
        for (i in 0 until reminders.length()) {
            val reminder = reminders.optJSONObject(i) ?: continue
            if (reminder.optString("id") != id) continue
            val at = reminder.optString("at", "")
            val calendar = Calendar.getInstance().apply {
                add(Calendar.DAY_OF_YEAR, 1)
                val parts = at.split(":")
                set(Calendar.HOUR_OF_DAY, parts.getOrNull(0)?.toIntOrNull() ?: 7)
                set(Calendar.MINUTE, parts.getOrNull(1)?.toIntOrNull() ?: 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val manager = context.getSystemService(Context.ALARM_SERVICE) as? android.app.AlarmManager ?: return
            val intent = Intent(context, ReminderReceiver::class.java)
                .putExtra(NotificationsBridge.EXTRA_REMINDER_ID, id)
                .putExtra(NotificationsBridge.EXTRA_REMINDER_LABEL, label)
                .putExtra(NotificationsBridge.EXTRA_ROUTE, route)
                .putExtra(NotificationsBridge.EXTRA_REMINDER_KIND, kind)
            val pending = PendingIntent.getBroadcast(
                context,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            try {
                manager.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, calendar.timeInMillis, pending)
            } catch (error: Exception) {
                Log.e(NotificationsBridge.TAG, "reschedule failed for $id", error)
            }
            return
        }
    }

    private fun inQuietHours(nowMinutes: Int, from: String, to: String): Boolean {
        val fromMinutes = minutesOf(from) ?: return false
        val toMinutes = minutesOf(to) ?: return false
        return if (fromMinutes <= toMinutes) nowMinutes in fromMinutes until toMinutes
        else nowMinutes >= fromMinutes || nowMinutes < toMinutes
    }

    private fun minutesOf(at: String): Int? {
        val parts = at.split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull() ?: return null
        return hour * 60 + (parts.getOrNull(1)?.toIntOrNull() ?: 0)
    }
}
