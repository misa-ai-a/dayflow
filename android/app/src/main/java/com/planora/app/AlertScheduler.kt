package com.planora.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

/**
 * Turns the web layer's plan into alarms.
 *
 * The plan is a list of notifications with either an absolute `at`
 * ("2026-12-22T07:00") or a daily `time` ("07:00") plus optional `days`, and the
 * words the app's selected language produced. Nothing here writes a sentence.
 *
 * Two rules decide what actually gets armed:
 *
 *  - Quiet hours: an item whose trigger falls inside the window is not armed,
 *    whatever its type. That includes the streak warning.
 *  - The daily cap (Kam 3 / Normal 6 / Zyada 10): when a day has more items
 *    than its budget, the lowest priority ones are dropped. Equal priority
 *    keeps time order. Per-type limits sit on top: block-soon at most 6 a day,
 *    one reminder per habit, one steps milestone, one weekly summary.
 *
 * The selection is re-run after every fire, so the budget shrinks as the day
 * goes on and a low-priority item armed in the morning loses its slot to a
 * streak warning at night. Exact alarms are used when Android allows them and
 * inexact, still-Doze-surviving alarms when it does not.
 */
object AlertScheduler {

    const val EXTRA_ITEM = "alertItem"
    const val NUDGE_ID = "return-nudge"
    const val NUDGE_TYPE = "nudge"

    /** Quiet after this many days without the app being opened. */
    private const val BACKOFF_DAYS = 2

    private const val SNOOZE_SHIFT = 0x5F5F

    private fun alarms(context: Context): AlarmManager? =
        context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager

    fun items(context: Context): JSONArray = AlertStore.plan(context).optJSONArray("items") ?: JSONArray()

    /** How many of the plan's alarms have a PendingIntent currently registered. */
    fun scheduledCount(context: Context): Int {
        var count = 0
        val list = items(context)
        for (i in 0 until list.length()) {
            val id = list.optJSONObject(i)?.optString("id").orEmpty()
            if (id.isNotEmpty() && pending(context, id, PendingIntent.FLAG_NO_CREATE) != null) count++
        }
        if (pending(context, NUDGE_ID, PendingIntent.FLAG_NO_CREATE) != null) count++
        return count
    }

    fun findItem(context: Context, id: String): JSONObject? {
        val list = items(context)
        for (i in 0 until list.length()) {
            val item = list.optJSONObject(i) ?: continue
            if (item.optString("id") == id) return item
        }
        return null
    }

    /** 1 is the most important. Falls back to the type's own rank. */
    fun priorityOf(item: JSONObject): Int {
        val explicit = item.optInt("priority", 0)
        if (explicit > 0) return explicit
        return when (item.optString("type", "habit")) {
            "streak" -> 1
            "night" -> 2
            "blockMissed" -> 3
            "blockSoon" -> 4
            "morning" -> 5
            "habit" -> 6
            "evening" -> 7
            "steps" -> 8
            "weekly" -> 9
            "nudge" -> 3
            else -> 6
        }
    }

    private fun groupOf(item: JSONObject): String =
        item.optString("group", item.optString("id", item.optString("type", "")))

    private fun typeLimit(type: String): Int = when (type) {
        "blockSoon" -> 6
        "steps", "weekly", "morning", "evening", "night", "streak", "nudge" -> 1
        else -> 99
    }

    private fun groupLimit(type: String): Int = if (type == "habit") 1 else 99

    private fun calendarAt(at: Long): Calendar = Calendar.getInstance().apply { timeInMillis = at }

    fun rescheduleAll(context: Context): Int {
        val plan = AlertStore.plan(context)
        AlertNotifier.ensureChannels(context, plan)
        cancelAll(context)
        val settings = AlertStore.settings(context)
        val list = plan.optJSONArray("items") ?: return 0
        val today = StepsStore.dayKey()
        val cap = AlertStore.cap(settings)
        val now = System.currentTimeMillis()

        // Two days without the app and the routine stops: one gentle nudge,
        // once, and then silence until the app is opened again.
        if (AlertStore.idleDays(context) >= BACKOFF_DAYS) {
            if (AlertStore.nudgeSent(context)) {
                Log.i(AlertStore.TAG, "backing off, nudge already sent")
                return 0
            }
            val nudge = nudgeItem(context)
            if (nudge == null) {
                Log.i(AlertStore.TAG, "backing off, no nudge in the plan")
                return 0
            }
            return if (arm(context, nudge, settings) != null) 1 else 0
        }

        val byDay = LinkedHashMap<String, MutableList<JSONObject>>()
        val triggers = HashMap<String, Long>()
        for (i in 0 until list.length()) {
            val item = list.optJSONObject(i) ?: continue
            val id = item.optString("id")
            if (id.isEmpty()) continue
            if (!AlertStore.typeEnabled(settings, item.optString("type", "habit"))) continue
            val at = nextTrigger(item) ?: continue
            if (at <= now + 1000L) continue
            if (AlertStore.inQuietHours(settings, calendarAt(at))) continue
            byDay.getOrPut(StepsStore.dayKey(at)) { mutableListOf() }.add(item)
            triggers[id] = at
        }

        var armed = 0
        for ((day, dayItems) in byDay) {
            val budget = if (day == today) maxOf(0, cap - AlertStore.firedToday(context)) else cap
            if (budget <= 0) continue
            val sorted = dayItems.sortedWith(
                compareBy<JSONObject>({ priorityOf(it) }, { triggers[it.optString("id")] ?: 0L })
            )
            val typeCount = HashMap<String, Int>()
            val groupCount = HashMap<String, Int>()
            var slots = budget
            for (item in sorted) {
                if (slots <= 0) break
                val id = item.optString("id")
                val type = item.optString("type", "habit")
                val group = type + ":" + groupOf(item)
                val usedType = typeCount[type] ?: 0
                if (usedType >= typeLimit(type)) continue
                val usedGroup = groupCount[group] ?: 0
                if (usedGroup >= groupLimit(type)) continue
                val at = triggers[id] ?: continue
                val pending = pending(context, id, PendingIntent.FLAG_UPDATE_CURRENT) ?: continue
                if (!set(context, at, pending)) continue
                typeCount[type] = usedType + 1
                groupCount[group] = usedGroup + 1
                slots--
                armed++
            }
        }
        Log.i(AlertStore.TAG, "armed $armed of " + list.length() + " alerts")
        return armed
    }

    /**
     * The "come back" line, built from the plan so its words are the app's
     * language: { time, title, body, route, actions }.
     */
    private fun nudgeItem(context: Context): JSONObject? {
        val nudge = AlertStore.plan(context).optJSONObject("returnNudge") ?: return null
        val item = JSONObject()
            .put("id", NUDGE_ID)
            .put("type", NUDGE_TYPE)
            .put("time", nudge.optString("time", "10:00"))
            .put("title", nudge.optString("title", "Planora"))
            .put("body", nudge.optString("body", ""))
            .put("route", nudge.optString("route", "today"))
            .put("priority", 1)
        nudge.optJSONArray("actions")?.let { item.put("actions", it) }
        return item
    }

    fun cancelAll(context: Context) {
        val manager = alarms(context) ?: return
        val list = items(context)
        for (i in 0 until list.length()) {
            val id = list.optJSONObject(i)?.optString("id").orEmpty()
            if (id.isEmpty()) continue
            pending(context, id, PendingIntent.FLAG_NO_CREATE)?.let { manager.cancel(it) }
            snoozePending(context, id, PendingIntent.FLAG_NO_CREATE)?.let { manager.cancel(it) }
        }
    }

    /** Arms one item, if it is enabled, in the future and outside quiet hours. */
    fun arm(context: Context, item: JSONObject, settings: JSONObject): Long? {
        val id = item.optString("id")
        if (id.isEmpty()) return null
        if (!AlertStore.typeEnabled(settings, item.optString("type", "habit"))) return null
        val at = nextTrigger(item) ?: return null
        if (at <= System.currentTimeMillis() + 1000L) return null
        if (AlertStore.inQuietHours(settings, calendarAt(at))) return null
        val pending = pending(context, id, PendingIntent.FLAG_UPDATE_CURRENT) ?: return null
        return if (set(context, at, pending)) at else null
    }

    /** Snooze keeps the same item and fires it again a few minutes later. */
    fun snooze(context: Context, item: JSONObject, minutes: Int) {
        val id = item.optString("id")
        if (id.isEmpty()) return
        val at = System.currentTimeMillis() + maxOf(1, minutes) * 60000L
        val pending = snoozePending(context, id, PendingIntent.FLAG_UPDATE_CURRENT) ?: return
        if (set(context, at, pending)) Log.i(AlertStore.TAG, "snoozed $id for $minutes min")
    }

    fun nextTrigger(item: JSONObject): Long? {
        val at = item.optString("at", "")
        if (at.isNotEmpty()) {
            val parsed = try {
                SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US).parse(at)
            } catch (error: Exception) {
                null
            }
            return parsed?.time
        }
        val time = item.optString("time", "")
        if (time.isEmpty()) return null
        return nextTime(time, item.optJSONArray("days"))
    }

    private fun nextTime(time: String, days: JSONArray?): Long? {
        val minutes = AlertStore.minutesOf(time) ?: return null
        val now = System.currentTimeMillis()
        val calendar = Calendar.getInstance()
        for (step in 0..8) {
            calendar.timeInMillis = now
            calendar.add(Calendar.DAY_OF_YEAR, step)
            calendar.set(Calendar.HOUR_OF_DAY, minutes / 60)
            calendar.set(Calendar.MINUTE, minutes % 60)
            calendar.set(Calendar.SECOND, 0)
            calendar.set(Calendar.MILLISECOND, 0)
            if (calendar.timeInMillis <= now + 1000L) continue
            if (!dayAllowed(calendar, days)) continue
            return calendar.timeInMillis
        }
        return null
    }

    private fun dayAllowed(calendar: Calendar, days: JSONArray?): Boolean {
        if (days == null || days.length() == 0) return true
        val day = calendar.get(Calendar.DAY_OF_WEEK) - 1
        for (i in 0 until days.length()) {
            if (days.optInt(i, -1) == day) return true
        }
        return false
    }

    /**
     * Steps milestones are the one alert the plan cannot time: only the sensor
     * knows when 7,000 is reached. The words still come from the plan.
     */
    fun checkSteps(context: Context, steps: Int) {
        val milestone = AlertStore.plan(context).optJSONObject("stepsMilestone") ?: return
        val settings = AlertStore.settings(context)
        if (!AlertStore.typeEnabled(settings, "steps")) return
        if (AlertStore.inQuietHoursNow(settings)) return
        val thresholds = milestone.optJSONArray("thresholds") ?: return
        val already = AlertStore.stepsMilestoneToday(context)
        for (i in 0 until thresholds.length()) {
            val threshold = thresholds.optInt(i, 0)
            if (threshold <= 0 || threshold <= already || steps < threshold) continue
            if (AlertStore.firedToday(context) >= AlertStore.cap(settings)) {
                Log.i(AlertStore.TAG, "cap reached, steps milestone $threshold dropped")
                return
            }
            AlertStore.setStepsMilestone(context, threshold)
            AlertStore.countFire(context)
            val item = JSONObject()
                .put("id", "steps-" + threshold)
                .put("type", "steps")
                .put("title", milestone.optString("title", "Planora"))
                .put("body", milestone.optString("body", "").replace("{steps}", formatSteps(steps)))
                .put("route", milestone.optString("route", "home"))
            milestone.optJSONArray("actions")?.let { item.put("actions", it) }
            AlertNotifier.show(context, item)
            Log.i(AlertStore.TAG, "steps milestone $threshold")
            return
        }
    }

    private fun formatSteps(steps: Int): String = String.format(Locale.US, "%,d", steps)

    private fun alertIntent(context: Context, id: String): Intent =
        Intent(context, AlertReceiver::class.java)
            .setAction("example.planora.action.ALERT")
            .putExtra(EXTRA_ITEM, id)

    private fun pending(context: Context, id: String, flags: Int): PendingIntent? =
        PendingIntent.getBroadcast(
            context,
            id.hashCode(),
            alertIntent(context, id),
            flags or PendingIntent.FLAG_IMMUTABLE
        )

    private fun snoozePending(context: Context, id: String, flags: Int): PendingIntent? =
        PendingIntent.getBroadcast(
            context,
            id.hashCode() xor SNOOZE_SHIFT,
            Intent(context, AlertReceiver::class.java)
                .setAction("example.planora.action.ALERT_SNOOZE")
                .putExtra(EXTRA_ITEM, id),
            flags or PendingIntent.FLAG_IMMUTABLE
        )

    private fun set(context: Context, at: Long, pending: PendingIntent): Boolean {
        val manager = alarms(context) ?: return false
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            } else {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            }
            true
        } catch (error: Exception) {
            Log.e(AlertStore.TAG, "exact alarm refused, using an inexact one", error)
            try {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
                true
            } catch (fallbackError: Exception) {
                Log.e(AlertStore.TAG, "could not arm an alert", fallbackError)
                false
            }
        }
    }
}
