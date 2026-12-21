package example.dayflow

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import org.json.JSONObject
import java.util.Calendar

/**
 * Context-only scheduling, shared by the bridge and by the boot receiver.
 * Inexact on purpose: setAndAllowWhileIdle needs no permission and still
 * survives Doze, which is the right trade for a routine reminder.
 */
object ReminderScheduler {

    fun rescheduleAll(context: Context, configJson: String) {
        val config = try {
            JSONObject(configJson)
        } catch (error: Exception) {
            return
        }
        if (!config.optBoolean("enabled", false)) return
        val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val quietFrom = config.optString("quietFrom", "22:00")
        val quietTo = config.optString("quietTo", "07:00")
        val reminders = config.optJSONArray("reminders") ?: return
        for (i in 0 until reminders.length()) {
            val reminder = reminders.optJSONObject(i) ?: continue
            val id = reminder.optString("id")
            val at = reminder.optString("at", "")
            if (id.isBlank() || at.isBlank()) continue
            if (inQuietHours(at, quietFrom, quietTo)) continue
            val triggerAt = nextOccurrence(at) ?: continue
            val intent = Intent(context, ReminderReceiver::class.java)
                .putExtra(NotificationsBridge.EXTRA_REMINDER_ID, id)
                .putExtra(NotificationsBridge.EXTRA_REMINDER_LABEL, reminder.optString("label", id))
                .putExtra(NotificationsBridge.EXTRA_ROUTE, reminder.optString("route", "home"))
            val pending = PendingIntent.getBroadcast(
                context,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            try {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
                Log.i(NotificationsBridge.TAG, "rescheduled $id for $triggerAt")
            } catch (error: Exception) {
                Log.e(NotificationsBridge.TAG, "could not reschedule $id", error)
            }
        }
    }

    fun nextOccurrence(at: String): Long? {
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

    fun inQuietHours(at: String, quietFrom: String, quietTo: String): Boolean {
        val minutes = minutesOf(at) ?: return false
        val from = minutesOf(quietFrom) ?: return false
        val to = minutesOf(quietTo) ?: return false
        return if (from <= to) minutes in from until to else minutes >= from || minutes < to
    }

    private fun minutesOf(at: String): Int? {
        val parts = at.split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull() ?: return null
        return hour * 60 + (parts.getOrNull(1)?.toIntOrNull() ?: 0)
    }
}
