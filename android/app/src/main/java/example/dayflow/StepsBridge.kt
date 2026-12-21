package example.dayflow

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Step counting from the phone's own step-counter sensor.
 *
 * window.DayflowSteps: permissionState(), requestPermission(), todaySteps(),
 * startWatching(), stopWatching(). Updates arrive as
 * window.__dayflowSteps('steps', payload).
 *
 * TYPE_STEP_COUNTER counts from boot and resets when the phone reboots, so the
 * bridge keeps the last raw reading and adds the difference to a per-day total.
 * A raw value that goes backwards means a reboot: the day keeps what it has and
 * counting restarts from the new value. The day rolls over at local midnight.
 *
 * Everything stays on the phone: one SharedPreferences file, one key per day.
 * No Health Connect, no upload, no account.
 */
class StepsBridge(
    private val activity: Activity,
    private val webView: WebView
) : SensorEventListener {

    companion object {
        const val TAG = "DAYFLOW-STEPS"
        const val PREFS = "dayflow-steps"
        const val PERMISSION_REQUEST = 4713
        private const val KEY_LAST_RAW = "lastRaw"
        private const val KEY_DATE = "date"
        private const val KEY_TODAY = "today"
        private const val KEY_DAY_PREFIX = "day-"
    }

    private val prefs get() = activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
    private val sensors get() = activity.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    private var watching = false
    private var lastEmit = 0L

    private fun counter(): Sensor? = try {
        sensors?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
    } catch (error: Exception) {
        null
    }

    private fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    /** granted | prompt | unavailable (no sensor) */
    @JavascriptInterface
    fun permissionState(): String {
        val sensor = counter()
        val permission = when {
            sensor == null -> "unavailable"
            Build.VERSION.SDK_INT < Build.VERSION_CODES.Q -> "granted"
            activity.checkSelfPermission(android.Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED -> "granted"
            else -> "prompt"
        }
        return JSONObject()
            .put("permission", permission)
            .put("hasSensor", sensor != null)
            .put("source", if (sensor != null) "sensor" else "none")
            .put("platform", Build.VERSION.SDK_INT)
            .toString()
    }

    @JavascriptInterface
    fun requestPermission() {
        if (counter() == null) {
            emit("permission", JSONObject(permissionState()))
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            activity.checkSelfPermission(android.Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
        ) {
            emit("permission", JSONObject(permissionState()))
            return
        }
        activity.requestPermissions(arrayOf(android.Manifest.permission.ACTIVITY_RECOGNITION), PERMISSION_REQUEST)
    }

    /** Called from MainActivity.onRequestPermissionsResult. */
    fun onPermissionResult() {
        emit("permission", JSONObject(permissionState()))
    }

    /** { date, steps, source, watching } */
    @JavascriptInterface
    fun todaySteps(): String {
        val day = today()
        if (prefs.getString(KEY_DATE, "") != day) rollover(day)
        // A short read makes the first value real without starting a watch.
        if (!watching && counter() != null) peek()
        return JSONObject()
            .put("date", day)
            .put("steps", prefs.getInt(KEY_TODAY, 0))
            .put("source", if (counter() != null) "sensor" else "none")
            .put("watching", watching)
            .toString()
    }

    @JavascriptInterface
    fun startWatching() {
        val sensor = counter() ?: run {
            emit("error", JSONObject().put("message", "This phone has no step counter sensor."))
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            activity.checkSelfPermission(android.Manifest.permission.ACTIVITY_RECOGNITION) != PackageManager.PERMISSION_GRANTED
        ) {
            emit("permission", JSONObject(permissionState()))
            return
        }
        if (watching) return
        try {
            sensors?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL)
            watching = true
            Log.i(TAG, "watching step counter")
            emit("watching", JSONObject(todaySteps()))
        } catch (error: Exception) {
            Log.e(TAG, "could not register the step counter", error)
            emit("error", JSONObject().put("message", "Step counter could not start."))
        }
    }

    @JavascriptInterface
    fun stopWatching() {
        if (!watching) return
        try { sensors?.unregisterListener(this) } catch (error: Exception) { /* already gone */ }
        watching = false
        Log.i(TAG, "stopped watching step counter")
    }

    /** Register briefly so todaySteps() has a fresh value. */
    private fun peek() {
        val sensor = counter() ?: return
        try { sensors?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL) } catch (error: Exception) { return }
        webView.postDelayed({
            if (!watching) {
                try { sensors?.unregisterListener(this) } catch (error: Exception) { /* already gone */ }
            }
        }, 4000)
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type != Sensor.TYPE_STEP_COUNTER) return
        val raw = event.values[0].toLong()
        val day = today()
        if (prefs.getString(KEY_DATE, "") != day) rollover(day)
        val lastRaw = prefs.getLong(KEY_LAST_RAW, -1L)
        var steps = prefs.getInt(KEY_TODAY, 0)
        if (lastRaw < 0L) {
            // First reading ever: start counting from here, not from boot.
            steps = 0
        } else {
            val delta = raw - lastRaw
            if (delta < 0) {
                // The phone rebooted: the counter restarted, the day did not.
                Log.i(TAG, "counter reset ($lastRaw -> $raw), keeping $steps")
            } else {
                steps += delta.toInt()
            }
        }
        prefs.edit()
            .putLong(KEY_LAST_RAW, raw)
            .putInt(KEY_TODAY, steps)
            .putInt(KEY_DAY_PREFIX + day, steps)
            .apply()

        val now = System.currentTimeMillis()
        if (now - lastEmit < 2000) return
        lastEmit = now
        emit("steps", JSONObject().put("date", day).put("steps", steps).put("source", "sensor"))
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) { /* not used */ }

    private fun rollover(day: String) {
        val previous = prefs.getString(KEY_DATE, "")
        val carried = prefs.getInt(KEY_TODAY, 0)
        if (previous.isNotEmpty() && previous != day) {
            prefs.edit().putInt(KEY_DAY_PREFIX + previous, carried).apply()
        }
        prefs.edit()
            .putString(KEY_DATE, day)
            .putInt(KEY_TODAY, 0)
            .putLong(KEY_LAST_RAW, -1L)
            .apply()
        Log.i(TAG, "day rolled over to $day")
    }

    /** Steps stored for one day, for the UI's history. */
    @JavascriptInterface
    fun stepsFor(date: String): Int {
        if (date == today()) return prefs.getInt(KEY_TODAY, 0)
        return prefs.getInt(KEY_DAY_PREFIX + date, 0)
    }

    private fun emit(method: String, payload: JSONObject) {
        val script = "window.__dayflowSteps && window.__dayflowSteps(" +
            JSONObject.quote(method) + ", " + payload.toString() + ");"
        webView.post { webView.evaluateJavascript(script, null) }
    }
}
