package example.dayflow

import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorManager
import android.os.Build
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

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

    const val TAG = "DAYFLOW-STEPS"
    const val PREFS = "dayflow-steps"

    private const val KEY_DAY = "day"
    private const val KEY_TODAY = "today"
    private const val KEY_LAST_RAW = "lastRaw"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_DAY_PREFIX = "day-"

    fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun dayKey(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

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

    fun isEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_ENABLED, false)

    fun setEnabled(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(KEY_ENABLED, on).apply()
    }

    fun stepsToday(context: Context): Int {
        val stored = prefs(context)
        if (stored.getString(KEY_DAY, "") != dayKey()) return 0
        return stored.getInt(KEY_TODAY, 0)
    }

    fun stepsFor(context: Context, date: String): Int {
        if (date == dayKey()) return stepsToday(context)
        return prefs(context).getInt(KEY_DAY_PREFIX + date, 0)
    }

    /**
     * Folds one raw sensor reading into the stored total and returns today's
     * steps. Safe to call from several components and threads.
     */
    @Synchronized
    fun record(context: Context, raw: Long): Int {
        val stored = prefs(context)
        val day = dayKey()
        val storedDay = stored.getString(KEY_DAY, "") ?: ""
        var steps: Int

        if (storedDay != day) {
            // Midnight: keep the finished day, start the new one at zero. The
            // raw reading is left alone, so the first difference of the new day
            // is the walking done since the last reading.
            if (storedDay.isNotEmpty()) {
                stored.edit().putInt(KEY_DAY_PREFIX + storedDay, stored.getInt(KEY_TODAY, 0)).apply()
                Log.i(TAG, "day rolled over to $day")
            }
            steps = 0
            stored.edit().putString(KEY_DAY, day).putInt(KEY_TODAY, 0).apply()
        } else {
            steps = stored.getInt(KEY_TODAY, 0)
        }

        val lastRaw = stored.getLong(KEY_LAST_RAW, -1L)
        when {
            lastRaw < 0L -> {
                // First reading ever: this is the baseline, not the day's start.
                Log.i(TAG, "baseline reading $raw")
            }
            raw < lastRaw -> {
                // Counter went backwards: reboot. Steps since boot are today's.
                steps += raw.toInt()
                Log.i(TAG, "counter reset ($lastRaw -> $raw), keeping $steps")
            }
            else -> steps += (raw - lastRaw).toInt()
        }

        stored.edit()
            .putLong(KEY_LAST_RAW, raw)
            .putInt(KEY_TODAY, steps)
            .putInt(KEY_DAY_PREFIX + day, steps)
            .apply()
        return steps
    }

    /** Manual entry, only for phones without a step counter. */
    @Synchronized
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
