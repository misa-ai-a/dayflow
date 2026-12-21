package example.dayflow

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale

/**
 * What the notification system remembers.
 *
 * The web layer owns the words and the timing: it sends a plan of notifications
 * (already localized, so the app's selected language is the language of the
 * notification) and the settings the user picked. Native keeps the plan, the
 * quiet hours, the per-type switches, today's fire count and the small outbox
 * of button presses that still have to reach the page.
 */
object AlertStore {

    const val TAG = "DAYFLOW-ALERT"
    const val PREFS = "dayflow-alerts"

    private const val KEY_PLAN = "plan"
    private const val KEY_SETTINGS = "settings"
    private const val KEY_COUNT_DAY = "countDay"
    private const val KEY_COUNT = "count"
    private const val KEY_OUTBOX = "outbox"
    private const val KEY_STEP_DAY = "stepMilestoneDay"
    private const val KEY_LAST_OPEN = "lastOpen"
    private const val KEY_NUDGE_SENT = "nudgeSent"
    private const val KEY_STEP_AT = "stepMilestoneAt"

    /** One notification channel per type, so each can be switched off alone. */
    val TYPES = listOf(
        "morning", "blockSoon", "blockMissed", "habit",
        "evening", "night", "streak", "steps", "weekly", "nudge"
    )

    fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun parse(json: String?): JSONObject = try {
        if (json.isNullOrBlank()) JSONObject() else JSONObject(json)
    } catch (error: Exception) {
        JSONObject()
    }

    private fun stringOf(context: Context, key: String, fallback: String): String = try {
        prefs(context).getString(key, fallback) ?: fallback
    } catch (error: Exception) {
        fallback
    }

    private fun intOf(context: Context, key: String, fallback: Int): Int = try {
        prefs(context).getInt(key, fallback)
    } catch (error: Exception) {
        fallback
    }

    fun plan(context: Context): JSONObject = parse(stringOf(context, KEY_PLAN, "{}"))

    fun setPlan(context: Context, json: String) {
        prefs(context).edit().putString(KEY_PLAN, json).apply()
    }

    fun settings(context: Context): JSONObject = parse(stringOf(context, KEY_SETTINGS, "{}"))

    fun setSettings(context: Context, json: String) {
        prefs(context).edit().putString(KEY_SETTINGS, json).apply()
    }

    fun quietFrom(settings: JSONObject): String = settings.optString("quietFrom", "22:00")

    fun quietTo(settings: JSONObject): String = settings.optString("quietTo", "07:00")

    fun typeEnabled(settings: JSONObject, type: String): Boolean {
        val types = settings.optJSONObject("types") ?: return true
        return types.optBoolean(type, true)
    }

    /** Kam 3, Normal 6, Zyada 10 notifications a day. */
    fun cap(settings: JSONObject): Int = when (settings.optString("cap", "normal").lowercase(Locale.US)) {
        "kam" -> 3
        "zyada" -> 10
        else -> 6
    }

    fun minutesOf(value: String): Int? {
        val parts = value.split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull() ?: return null
        val minute = parts.getOrNull(1)?.toIntOrNull() ?: 0
        if (hour !in 0..23 || minute !in 0..59) return null
        return hour * 60 + minute
    }

    private fun minutesOf(calendar: Calendar): Int =
        calendar.get(Calendar.HOUR_OF_DAY) * 60 + calendar.get(Calendar.MINUTE)

    fun inQuietHours(settings: JSONObject, at: Calendar): Boolean {
        val from = minutesOf(quietFrom(settings)) ?: return false
        val to = minutesOf(quietTo(settings)) ?: return false
        if (from == to) return false
        val minute = minutesOf(at)
        return if (from < to) minute in from until to else minute >= from || minute < to
    }

    fun inQuietHoursNow(settings: JSONObject): Boolean = inQuietHours(settings, Calendar.getInstance())

    fun firedToday(context: Context): Int {
        if (stringOf(context, KEY_COUNT_DAY, "") != StepsStore.dayKey()) return 0
        return intOf(context, KEY_COUNT, 0)
    }

    fun countFire(context: Context) {
        val day = StepsStore.dayKey()
        val count = if (stringOf(context, KEY_COUNT_DAY, "") == day) intOf(context, KEY_COUNT, 0) else 0
        prefs(context).edit().putString(KEY_COUNT_DAY, day).putInt(KEY_COUNT, count + 1).apply()
    }

    /**
     * When the app was last opened. Two quiet days stop the routine
     * notifications, because a plan nobody looked at is not news.
     */
    fun noteOpen(context: Context) {
        prefs(context).edit()
            .putLong(KEY_LAST_OPEN, System.currentTimeMillis())
            .remove(KEY_NUDGE_SENT)
            .apply()
    }

    fun idleDays(context: Context): Int {
        val last = try {
            prefs(context).getLong(KEY_LAST_OPEN, 0L)
        } catch (error: Exception) {
            0L
        }
        if (last <= 0L) return 0
        val days = (System.currentTimeMillis() - last) / (24L * 60L * 60L * 1000L)
        return maxOf(0, days.toInt())
    }

    fun nudgeSent(context: Context): Boolean = try {
        prefs(context).getBoolean(KEY_NUDGE_SENT, false)
    } catch (error: Exception) {
        false
    }

    fun setNudgeSent(context: Context, sent: Boolean) {
        prefs(context).edit().putBoolean(KEY_NUDGE_SENT, sent).apply()
    }

    /** Button presses waiting for the page: [{ id, type, action, route, at, payload }] */
    fun outbox(context: Context): JSONArray = try {
        JSONArray(stringOf(context, KEY_OUTBOX, "[]"))
    } catch (error: Exception) {
        JSONArray()
    }

    fun addAction(context: Context, action: JSONObject) {
        val list = outbox(context)
        list.put(action)
        val trimmed = JSONArray()
        val from = maxOf(0, list.length() - 50)
        for (i in from until list.length()) trimmed.put(list.opt(i))
        prefs(context).edit().putString(KEY_OUTBOX, trimmed.toString()).apply()
    }

    fun clearActions(context: Context) {
        prefs(context).edit().putString(KEY_OUTBOX, "[]").apply()
    }

    /** Highest steps threshold already announced today; 0 when none. */
    fun stepsMilestoneToday(context: Context): Int {
        if (stringOf(context, KEY_STEP_DAY, "") != StepsStore.dayKey()) return 0
        return intOf(context, KEY_STEP_AT, 0)
    }

    fun setStepsMilestone(context: Context, value: Int) {
        prefs(context).edit()
            .putString(KEY_STEP_DAY, StepsStore.dayKey())
            .putInt(KEY_STEP_AT, value)
            .apply()
    }
}
