package com.planora.app

import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorManager
import android.os.Build
import android.os.SystemClock
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.json.JSONObject

/**
 * Step totals, kept on the phone.
 *
 * One SharedPreferences file holds:
 *   - the last raw TYPE_STEP_COUNTER reading (a count that starts at boot),
 *   - today's total and the day it belongs to,
 *   - one `day-YYYY-MM-DD` key per finished day,
 *   - the on/off switch for the background service.
 *
 * The sensor reports a cumulative count, so the day's steps are the sum of the
 * differences between readings. Two consequences that matter:
 *
 *   - Every reading is worth recording, whichever component sees it. The
 *     bridge (app open) and the service (app closed) both funnel through
 *     record(), and a second reading of the same value adds nothing.
 *   - A gap in readings costs nothing: the next reading carries everything
 *     that happened while nobody was listening. That is also how a killed
 *     background service recovers the steps it missed on aggressive OEM
 *     builds. The one gap that cannot be recovered is a reboot while nothing
 *     was listening, because the counter restarts from zero.
 *
 * A reading lower than the stored one means the phone rebooted. What the
 * sensor has counted since boot is then real, uncounted steps, so it is added
 * to the day rather than dropped.
 */
object StepsStore {

    const val TAG = "Planora-STEPS"
    const val PREFS = "planora-steps"

    private const val KEY_DAY = "day"
    private const val KEY_TODAY = "today"
    private const val KEY_LAST_RAW = "lastRaw"
    private const val KEY_LAST_RAW_AT = "lastRawAt"
    private const val KEY_BASELINE = "baselineRaw"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_DAY_PREFIX = "day-"
    private const val KEY_STRINGS = "strings"

    fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    // SharedPreferences throws when a stored value has another type, which is
    // what a half-written or hand-edited file looks like. Every read goes
    // through these, so bad data costs one default instead of a crash.
    private fun intOf(context: Context, key: String, fallback: Int): Int = try {
        prefs(context).getInt(key, fallback)
    } catch (error: Exception) {
        fallback
    }

    private fun longOf(context: Context, key: String, fallback: Long): Long = try {
        prefs(context).getLong(key, fallback)
    } catch (error: Exception) {
        fallback
    }

    private fun stringOf(context: Context, key: String, fallback: String): String = try {
        prefs(context).getString(key, fallback) ?: fallback
    } catch (error: Exception) {
        fallback
    }

    fun dayKey(at: Long = System.currentTimeMillis()): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(at))

    /** The hardware step counter, or null on a phone that has none. */
    fun sensor(context: Context): Sensor? = try {
        (context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager)
            ?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
    } catch (error: Exception) {
        null
    }

    /** Activity recognition is a runtime permission from Android 10. */
    fun hasPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true
        return context.checkSelfPermission(android.Manifest.permission.ACTIVITY_RECOGNITION) ==
            PackageManager.PERMISSION_GRANTED
    }

    /**
     * The service notification's words, pushed by the page so it speaks the
     * app's selected language: { title, body, idle }. body may contain {steps}.
     */
    fun notificationStrings(context: Context): JSONObject = try {
        JSONObject(stringOf(context, KEY_STRINGS, "{}"))
    } catch (error: Exception) {
        JSONObject()
    }

    fun setNotificationStrings(context: Context, json: String) {
        try {
            JSONObject(json)
        } catch (error: Exception) {
            Log.e(TAG, "ignoring unreadable notification strings", error)
            return
        }
        prefs(context).edit().putString(KEY_STRINGS, json).apply()
    }

    fun isEnabled(context: Context): Boolean = try {
        prefs(context).getBoolean(KEY_ENABLED, false)
    } catch (error: Exception) {
        false
    }

    fun setEnabled(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(KEY_ENABLED, on).apply()
    }

    fun stepsToday(context: Context): Int {
        if (stringOf(context, KEY_DAY, "") != dayKey()) return 0
        return intOf(context, KEY_TODAY, 0)
    }

    fun stepsFor(context: Context, date: String): Int {
        if (date == dayKey()) return stepsToday(context)
        return intOf(context, KEY_DAY_PREFIX + date, 0)
    }

    /**
     * Folds one raw sensor reading into the stored total and returns today's
     * steps. Safe to call from several components and threads.
     */
    @Synchronized
    fun record(context: Context, raw: Long): Int {
        val stored = prefs(context)
        val now = System.currentTimeMillis()
        val day = dayKey(now)
        val midnight = startOfDay(now)
        val storedDay = stringOf(context, KEY_DAY, "")
        val lastRaw = longOf(context, KEY_LAST_RAW, -1L)
        val lastAt = longOf(context, KEY_LAST_RAW_AT, 0L)

        // Everything walked since the previous reading. A counter that went
        // backwards means a reboot, and what it has counted since boot is real.
        var delta = 0L
        var rebooted = false
        if (lastRaw >= 0L) {
            if (raw < lastRaw) {
                delta = raw
                rebooted = true
                Log.i(TAG, "counter reset (" + lastRaw + " -> " + raw + ")")
            } else {
                delta = raw - lastRaw
            }
        } else {
            // On a fresh install, the sensor's first cumulative value includes
            // steps since boot. If this boot started today and no total for today
            // exists yet, those steps are all today's and must not be discarded.
            val bootTime = now - SystemClock.elapsedRealtime()
            if (storedDay != day && bootTime >= midnight) {
                delta = maxOf(0L, raw)
                rebooted = true
                Log.i(TAG, "fresh install after today's boot; crediting " + delta + " steps")
            } else {
                // If boot predates today, raw may include yesterday's steps, so
                // the first reading remains a baseline rather than today's delta.
                Log.i(TAG, "baseline reading " + raw)
            }
        }

        // A reading that spans midnight carries two days inside it. Credit the
        // earlier part to the day it was walked on, in proportion to the time
        // spent on either side, instead of dumping the whole gap on today.
        var carriedToPrevious = 0L
        var todayDelta = delta
        if (delta > 0 && !rebooted && lastAt > 0L && lastAt < midnight && now > lastAt) {
            val share = (midnight - lastAt).toDouble() / (now - lastAt).toDouble()
            val split = (delta * share.coerceIn(0.0, 1.0)).toLong()
            carriedToPrevious = split
            todayDelta = delta - split
            Log.i(TAG, "split " + delta + " across midnight: " + split + " before, " + todayDelta + " after")
        }

        var steps: Int
        if (storedDay != day) {
            // Midnight: keep the finished day, start the new one at zero.
            if (storedDay.isNotEmpty()) {
                stored.edit().putInt(KEY_DAY_PREFIX + storedDay, intOf(context, KEY_TODAY, 0)).apply()
                Log.i(TAG, "day rolled over to " + day)
            }
            steps = 0
            stored.edit()
                .putString(KEY_DAY, day)
                .putInt(KEY_TODAY, 0)
                .apply()
            prune(context)
        } else {
            steps = intOf(context, KEY_TODAY, 0)
        }

        if (carriedToPrevious > 0) {
            val previousDay = if (storedDay.isNotEmpty() && storedDay != day) {
                storedDay
            } else {
                dayKey(midnight - 1L)
            }
            val previous = intOf(context, KEY_DAY_PREFIX + previousDay, 0) + carriedToPrevious.toInt()
            stored.edit().putInt(KEY_DAY_PREFIX + previousDay, previous).apply()
        }

        steps += todayDelta.toInt()

        stored.edit()
            .putLong(KEY_LAST_RAW, raw)
            .putLong(KEY_LAST_RAW_AT, now)
            .putInt(KEY_TODAY, steps)
            .putInt(KEY_DAY_PREFIX + day, steps)
            // The baseline is derived, not sampled: raw minus today's steps is
            // exactly the counter's value at local midnight, so the sensor check
            // shows arithmetic the person can follow. After a reboot the counter
            // restarts at zero, and zero is the honest floor.
            .putLong(KEY_BASELINE, maxOf(0L, raw - steps))
            .apply()
        return steps
    }

    /** Local midnight that starts the day containing [at]. */
    private fun startOfDay(at: Long): Long {
        val calendar = java.util.Calendar.getInstance()
        calendar.timeInMillis = at
        calendar.set(java.util.Calendar.HOUR_OF_DAY, 0)
        calendar.set(java.util.Calendar.MINUTE, 0)
        calendar.set(java.util.Calendar.SECOND, 0)
        calendar.set(java.util.Calendar.MILLISECOND, 0)
        return calendar.timeInMillis
    }

    /**
     * Keeps the per-day history bounded: about four months of days, so a year of
     * use cannot grow the file without limit. ISO dates compare as strings.
     */
    private fun prune(context: Context) {
        val cutoff = dayKey(System.currentTimeMillis() - 120L * 24L * 60L * 60L * 1000L)
        val stored = prefs(context)
        val removable = ArrayList<String>()
        for (key in stored.all.keys) {
            if (!key.startsWith(KEY_DAY_PREFIX)) continue
            val day = key.removePrefix(KEY_DAY_PREFIX)
            if (day.length == 10 && day < cutoff) removable.add(key)
        }
        if (removable.isEmpty()) return
        val editor = stored.edit()
        for (key in removable) editor.remove(key)
        editor.apply()
        Log.i(TAG, "pruned " + removable.size + " old days")
    }

    /** Manual entry, only for phones without a step counter. */
    @Synchronized
    /** The last raw counter value the phone gave us, or -1 if there never was one. */
    fun lastRaw(context: Context): Long = longOf(context, KEY_LAST_RAW, -1L)

    /** The raw value the day is measured from, or -1 before the first reading. */
    fun baseline(context: Context): Long = longOf(context, KEY_BASELINE, -1L)

    fun setManual(context: Context, steps: Int): Boolean {
        if (sensor(context) != null) return false
        val value = maxOf(0, steps)
        val day = dayKey()
        prefs(context).edit()
            .putString(KEY_DAY, day)
            .putInt(KEY_TODAY, value)
            .putInt(KEY_DAY_PREFIX + day, value)
            .apply()
        return true
    }
}
