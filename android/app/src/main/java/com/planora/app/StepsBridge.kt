package com.planora.app

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.util.Locale

/**
 * The web side's view of step counting.
 *
 * window.PlanoraSteps: permissionState(), requestPermission(), todaySteps(),
 * stepsFor(date), startWatching(), stopWatching(), setManualSteps(n).
 * Updates arrive as window.__planoraSteps(method, payload).
 *
 * The numbers themselves live in [StepsStore]; the all-day listener lives in
 * [StepsService]. startWatching() turns that service on for good (it survives
 * the app closing and a reboot), stopWatching() turns it off and leaves only
 * the reads this bridge makes while the page is open.
 */
class StepsBridge(
    private val activity: Activity,
    private val webView: WebView
) : SensorEventListener {

    companion object {
        const val PERMISSION_REQUEST = 4713
        private const val TAG = "StepsBridge"
    }

    private val sensors get() = activity.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    private var registered = false
    private var lastEmit = 0L
    // Facts the page can read back, so a phone that says no can say why.
    private var lastError: String? = null
    private var callbackFired = false

    private fun hasSensor(): Boolean = StepsStore.sensor(activity) != null

    /** granted | prompt | unavailable */
    @JavascriptInterface
    fun permissionState(): String {
        val sensor = hasSensor()
        val permission = when {
            !sensor -> "unavailable"
            StepsStore.hasPermission(activity) -> "granted"
            else -> "prompt"
        }
        return JSONObject()
            .put("permission", permission)
            .put("hasSensor", sensor)
            .put("source", if (sensor) "sensor" else "none")
            .put("platform", Build.VERSION.SDK_INT)
            .put("watching", StepsStore.isEnabled(activity))
            // A refusal can be asked about again, or it can be final. The page
            // has to say which one it is instead of showing a button that can
            // never work.
            .put("canAsk", canAsk())
            // A refusal is remembered: the card then sends the person to the
            // phone's own settings instead of asking the same question again.
            .put("denied", wasDenied())
            .toString()
    }

    @JavascriptInterface
    fun requestPermission() {
        if (!hasSensor()) {
            emit("permission", JSONObject(permissionState()))
            return
        }
        val wanted = ArrayList<String>()
        if (!StepsStore.hasPermission(activity)) wanted.add(Manifest.permission.ACTIVITY_RECOGNITION)
        // The service is only allowed to run quietly if its notification may be
        // shown, so ask for that in the same breath.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            wanted.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (wanted.isEmpty()) {
            startCounting()
            emit("permission", JSONObject(permissionState()))
            return
        }
        // requestPermissions must run on the main thread: this method is called
        // from the WebView's bridge thread, where the call is dropped and no
        // dialog ever appears - the button then looks dead.
        activity.runOnUiThread {
            try {
                activity.requestPermissions(wanted.toTypedArray(), PERMISSION_REQUEST)
            } catch (error: Exception) {
                lastError = "request: " + (error.message ?: "failed")
                Log.w(TAG, "permission request failed: " + error.message)
                emit("error", JSONObject().put("reason", error.message ?: "request-failed"))
            }
        }
    }

    /** Counting is what the button promises, so a grant turns it on. */
    private fun startCounting() {
        if (!StepsStore.hasPermission(activity)) return
        StepsStore.setEnabled(activity, true)
        StepsService.start(activity)
    }

    private fun prefs() = activity.getSharedPreferences("planora_steps", Context.MODE_PRIVATE)

    private fun wasDenied(): Boolean =
        !StepsStore.hasPermission(activity) && prefs().getBoolean("denied", false)

    private fun setDenied(value: Boolean) {
        prefs().edit().putBoolean("denied", value).apply()
    }

    /** True while Android would still show the permission dialog. */
    private fun canAsk(): Boolean {
        if (StepsStore.hasPermission(activity)) return true
        return try {
            activity.shouldShowRequestPermissionRationale(Manifest.permission.ACTIVITY_RECOGNITION)
        } catch (error: Exception) {
            false
        }
    }

    /** The phone's own settings page, for a permission that can no longer be asked. */
    @JavascriptInterface
    fun openAppSettings(): Boolean = try {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
        intent.data = Uri.parse("package:" + activity.packageName)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(intent)
        true
    } catch (error: Exception) {
        false
    }

    /** Called from MainActivity.onRequestPermissionsResult. */
    fun onPermissionResult() {
        // The result is the truth: granted turns counting on and clears any
        // earlier refusal; a refusal is recorded so the card stops asking.
        callbackFired = true
        if (StepsStore.hasPermission(activity)) setDenied(false) else setDenied(true)
        startCounting()
        // The listener registered before the grant may be dead: register again.
        if (StepsStore.hasPermission(activity)) {
            try {
                // peek() re-registers for a few seconds and refreshes the store.
                peek()
                peek()
            } catch (error: Exception) {
                lastError = "listen: " + (error.message ?: "failed")
            }
        }
        emit("permission", JSONObject(permissionState()))
    }

    /**
     * Everything the page needs to say why steps are not counting, straight
     * from the phone: declared in the manifest, runtime state, the sensor, the
     * last bridge error, and whether the permission callback ever fired.
     */
    @JavascriptInterface
    fun stepsDebug(): String {
        val declared = try {
            val info = activity.packageManager.getPackageInfo(
                activity.packageName,
                PackageManager.GET_PERMISSIONS
            )
            (info.requestedPermissions ?: emptyArray()).contains(Manifest.permission.ACTIVITY_RECOGNITION)
        } catch (error: Exception) {
            lastError = "manifest: " + (error.message ?: "failed")
            false
        }
        val sensor = StepsStore.sensor(activity)
        val sensorType = when (sensor?.type) {
            Sensor.TYPE_STEP_COUNTER -> "TYPE_STEP_COUNTER"
            Sensor.TYPE_STEP_DETECTOR -> "TYPE_STEP_DETECTOR"
            else -> "none"
        }
        val state = when {
            !hasSensor() -> "no-sensor"
            StepsStore.hasPermission(activity) -> "granted"
            wasDenied() -> "denied"
            else -> "not-asked"
        }
        return JSONObject()
            .put("declared", declared)
            .put("state", state)
            .put("sensor", hasSensor())
            .put("sensorType", sensorType)
            .put("lastError", lastError ?: "none")
            .put("callbackFired", callbackFired)
            .put("sdk", Build.VERSION.SDK_INT)
            .toString()
    }

    /**
     * What the phone actually has, in numbers the person can read: the sensor by
     * name and vendor, the raw counter, the permission, and the steps derived
     * from it. A missing sensor says so, rather than "not available".
     */
    @JavascriptInterface
    fun sensorCheck(): String {
        val sensor = StepsStore.sensor(activity)
        val raw = StepsStore.lastRaw(activity)
        val baseline = StepsStore.baseline(activity)
        val permission = if (StepsStore.hasPermission(activity)) "granted" else "missing"
        return JSONObject()
            .put("present", sensor != null)
            .put("name", sensor?.name ?: "")
            .put("vendor", sensor?.vendor ?: "")
            .put("type", when (sensor?.type) {
                Sensor.TYPE_STEP_COUNTER -> "counter"
                Sensor.TYPE_STEP_DETECTOR -> "detector"
                else -> "none"
            })
            .put("raw", raw)
            .put("baseline", baseline)
            .put("permission", permission)
            .put("today", StepsStore.stepsToday(activity))
            .put("canAsk", canAsk())
            .put("sdk", Build.VERSION.SDK_INT)
            .toString()
    }

    /** { date, steps, source, watching } */
    @JavascriptInterface
    fun todaySteps(): String {
        // Reading the counter while the page is open also picks up any walking
        // that happened while the service was off or killed.
        peek()
        return JSONObject()
            .put("date", StepsStore.dayKey())
            .put("steps", StepsStore.stepsToday(activity))
            .put("source", if (hasSensor()) "sensor" else "none")
            .put("watching", StepsStore.isEnabled(activity))
            .toString()
    }

    /**
     * The phone maker's autostart / protected-apps list.
     *
     * This is the screen where Planora has to be switched on for a Xiaomi, Oppo,
     * Vivo or Transsion phone to keep the step service alive, and there is no
     * public API for it: each maker ships its own activity name. The known ones
     * are tried with this phone's own maker first, then the rest, and finally the
     * app-info page, which carries the same toggles on several of them.
     *
     * Returns true when a screen opened, false when nothing on this phone did.
     */
    @JavascriptInterface
    fun openAutostartSettings(): Boolean = openFirst(autostartIntents())

    /**
     * What the Settings card needs to say the right thing: the phone, and which
     * maker's autostart instructions apply. No text here; the page owns the words.
     */
    @JavascriptInterface
    fun deviceInfo(): String {
        val maker = (Build.MANUFACTURER + " " + Build.BRAND).lowercase(Locale.ROOT)
        val autostart = when {
            maker.contains("vivo") || maker.contains("iqoo") -> "vivo"
            maker.contains("xiaomi") || maker.contains("redmi") || maker.contains("poco") -> "xiaomi"
            maker.contains("oppo") || maker.contains("realme") || maker.contains("oplus") -> "oppo"
            maker.contains("oneplus") -> "oneplus"
            maker.contains("samsung") -> "samsung"
            maker.contains("huawei") || maker.contains("honor") -> "huawei"
            maker.contains("tecno") || maker.contains("infinix") || maker.contains("itel") || maker.contains("transsion") -> "transsion"
            maker.contains("asus") -> "asus"
            maker.contains("nokia") -> "nokia"
            maker.contains("meizu") -> "meizu"
            maker.contains("letv") -> "letv"
            else -> "other"
        }
        return JSONObject()
            .put("manufacturer", Build.MANUFACTURER)
            .put("brand", Build.BRAND)
            .put("model", Build.MODEL)
            .put("autostart", autostart)
            .put("platform", Build.VERSION.SDK_INT)
            .toString()
    }

    /**
     * true when Android is not restricting this app's background work. This one
     * is a real query (PowerManager), so the card can state it instead of asking
     * the user to look.
     */
    @JavascriptInterface
    fun batteryUnrestricted(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        return try {
            val power = activity.getSystemService(Context.POWER_SERVICE) as? android.os.PowerManager
            power?.isIgnoringBatteryOptimizations(activity.packageName) ?: false
        } catch (error: Exception) {
            Log.e(StepsStore.TAG, "could not read the battery optimisation state", error)
            false
        }
    }

    /** Battery optimisation / app battery settings, the non-maker-specific half. */
    @JavascriptInterface
    fun openBatterySettings(): Boolean = openFirst(batteryIntents())

    private data class Autostart(val makers: List<String>, val component: ComponentName)

    private val autostartScreens = listOf(
        Autostart(listOf("xiaomi", "redmi", "poco"), ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")),
        Autostart(listOf("oppo", "realme", "oneplus"), ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity")),
        Autostart(listOf("oppo", "realme", "oneplus"), ComponentName("com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity")),
        Autostart(listOf("vivo", "iqoo"), ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity")),
        // Older Funtouch (Vivo V9 and friends) names this screen differently.
        Autostart(listOf("vivo", "iqoo"), ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.PurviewTabActivity")),
        Autostart(listOf("vivo", "iqoo"), ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity")),
        Autostart(listOf("huawei", "honor"), ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity")),
        Autostart(listOf("samsung"), ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity")),
        Autostart(listOf("oneplus"), ComponentName("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity")),
        Autostart(listOf("asus"), ComponentName("com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity")),
        Autostart(listOf("meizu"), ComponentName("com.meizu.safe", "com.meizu.safe.permission.SmartBGActivity")),
        Autostart(listOf("letv"), ComponentName("com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity")),
        Autostart(listOf("nokia"), ComponentName("com.evenwell.powersaving.g3", "com.evenwell.powersaving.g3.exception.PowerSaverExceptionActivity")),
        // Transsion (Tecno, Infinix, itel): Phone Master holds the autostart list.
        // The activity names differ between builds, so both known ones are tried
        // and a miss simply falls through to the next screen.
        Autostart(listOf("tecno", "infinix", "itel", "transsion"), ComponentName("com.transsion.phonemaster", "com.transsion.phonemaster.ui.power.PowerActivity")),
        Autostart(listOf("tecno", "infinix", "itel", "transsion"), ComponentName("com.transsion.phonemaster", "com.transsion.phonemaster.ui.optimize.OptimizeActivity")),
    )

    private fun isThisMaker(makers: List<String>): Boolean {
        val maker = (Build.MANUFACTURER + " " + Build.BRAND).lowercase(Locale.ROOT)
        return makers.any { maker.contains(it) }
    }

    private fun autostartIntents(): List<Intent> {
        val mine = autostartScreens.filter { isThisMaker(it.makers) }.map { Intent().setComponent(it.component) }
        val others = autostartScreens.filterNot { isThisMaker(it.makers) }.map { Intent().setComponent(it.component) }
        // The app-info page is the last resort: MIUI and ColorOS put the same
        // autostart toggle inside it, so the user is never left with nothing.
        val appInfo = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
            .setData(Uri.parse("package:" + activity.packageName))
        return mine + others + listOf(appInfo)
    }

    private fun batteryIntents(): List<Intent> = listOf(
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
            .setData(Uri.parse("package:" + activity.packageName))
    )

    private fun openFirst(intents: List<Intent>): Boolean {
        for (intent in intents) {
            try {
                activity.startActivity(intent)
                return true
            } catch (error: Exception) {
                // This phone does not have that screen; try the next one.
            }
        }
        Log.i(StepsStore.TAG, "no settings screen could be opened")
        return false
    }

    /**
     * The words the background notification uses, in the app's language:
     * {"title":"Planora","body":"Aaj {steps} steps","idle":"Steps chal rahe hain"}.
     * Called again on every language change.
     */
    @JavascriptInterface
    fun setNotificationText(json: String) {
        StepsStore.setNotificationStrings(activity, json)
        if (StepsStore.isEnabled(activity)) StepsService.start(activity)
    }

    /** Steps stored for one day, for the UI's history. */
    @JavascriptInterface
    fun stepsFor(date: String): Int = StepsStore.stepsFor(activity, date)

    @JavascriptInterface
    fun startWatching() {
        if (!hasSensor()) {
            emit("error", JSONObject().put("message", "Is phone me step counter nahi hai."))
            return
        }
        if (!StepsStore.hasPermission(activity)) {
            requestPermission()
            return
        }
        StepsStore.setEnabled(activity, true)
        StepsService.start(activity)
        // A half-hourly read keeps the count right even if the phone kills the
        // service, and gives the steps milestone a chance to fire.
        StepsCatchupJob.schedule(activity)
        Log.i(StepsStore.TAG, "all-day counting on")
        emit("watching", JSONObject(todaySteps()))
    }

    @JavascriptInterface
    fun stopWatching() {
        StepsStore.setEnabled(activity, false)
        StepsService.stop(activity)
        StepsCatchupJob.cancel(activity)
        Log.i(StepsStore.TAG, "all-day counting off")
        emit("watching", JSONObject(todaySteps()))
    }

    /** Manual entry for phones with no step counter. Ignored when one exists. */
    @JavascriptInterface
    fun setManualSteps(steps: Int) {
        if (!StepsStore.setManual(activity, steps)) {
            emit("error", JSONObject().put("message", "Is phone ka counter khud gin raha hai."))
            return
        }
        emit("steps", JSONObject()
            .put("date", StepsStore.dayKey())
            .put("steps", StepsStore.stepsToday(activity))
            .put("source", "manual"))
    }

    /** The page is going away: drop this bridge's listener, keep the service. */
    fun detach() {
        if (registered) {
            try {
                sensors?.unregisterListener(this)
            } catch (error: Exception) {
                // already gone
            }
            registered = false
        }
        webView.removeCallbacks(stopPeek)
    }

    /** Register briefly so the store gets a fresh reading. */
    private fun peek() {
        val sensor = StepsStore.sensor(activity) ?: return
        if (!registered) {
            try {
                sensors?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL)
                registered = true
            } catch (error: Exception) {
                Log.e(StepsStore.TAG, "could not read the step counter", error)
                return
            }
        }
        webView.removeCallbacks(stopPeek)
        webView.postDelayed(stopPeek, 6000L)
    }

    private val stopPeek = Runnable {
        if (registered) {
            try {
                sensors?.unregisterListener(this)
            } catch (error: Exception) {
                // already gone
            }
            registered = false
        }
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type != Sensor.TYPE_STEP_COUNTER) return
        val steps = StepsStore.record(activity, event.values[0].toLong())
        val now = System.currentTimeMillis()
        if (now - lastEmit < 2000L) return
        lastEmit = now
        emit("steps", JSONObject()
            .put("date", StepsStore.dayKey())
            .put("steps", steps)
            .put("source", "sensor"))
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) { /* not used */ }

    /** The one dialog that actually changes Vivo's mind about killing the app. */
    @JavascriptInterface
    fun requestBatteryExemption(): Boolean {
        return try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.fromParts("package", activity.packageName, null))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            true
        } catch (error: Exception) {
            Log.w("PlanoraSteps", "battery exemption dialog failed", error)
            openBatterySettings()
        }
    }

    /** The block that is running, so the phone keeps the app alive while it runs. */
    @JavascriptInterface
    fun startBlock(label: String, endsAt: Long) {
        FocusService.start(activity, label, endsAt)
    }

    @JavascriptInterface
    fun stopBlock() {
        FocusService.stop(activity)
    }

    private fun emit(method: String, payload: JSONObject) {
        val script = "window.__planoraSteps && window.__planoraSteps(" +
            JSONObject.quote(method) + ", " + payload.toString() + ");"
        webView.post { webView.evaluateJavascript(script, null) }
    }
}
