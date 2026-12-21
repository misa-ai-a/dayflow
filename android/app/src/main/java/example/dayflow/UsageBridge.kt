package example.dayflow

import android.app.Activity
import android.app.AppOpsManager
import android.app.usage.UsageStats
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Read-only screen-time bridge.
 *
 * This is the only object exposed to the page besides the WebView itself:
 * four methods, no generic invoke, no file or URL access, nothing that can
 * change device state except opening the system Usage access screen.
 *
 * Everything is gated on the usage-access app-op. Without the user's grant in
 * Android settings every query returns "no access" and no data is read at all.
 */
class UsageBridge(private val activity: Activity) {

    companion object {
        const val TAG = "DAYFLOW-SCREENTIME"
        private const val OPSTR_GET_USAGE_STATS = "android:get_usage_stats"
        private const val MAX_APPS_PER_DAY = 40
        private const val MAX_DAYS = 30
    }

    private val usageManager: UsageStatsManager?
        get() = activity.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager

    /** True when the shell can read usage stats at all (API 21+ always can). */
    @JavascriptInterface
    fun available(): Boolean = usageManager != null

    /** True only when Android has granted usage access to this app. */
    @JavascriptInterface
    fun hasUsageAccess(): Boolean {
        val appOps = activity.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        val mode: Int = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            appOps.unsafeCheckOpNoThrow(OPSTR_GET_USAGE_STATS, Process.myUid(), activity.packageName)
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(OPSTR_GET_USAGE_STATS, Process.myUid(), activity.packageName)
        }
        val allowed = mode == AppOpsManager.MODE_ALLOWED
        Log.i(TAG, "hasUsageAccess mode=$mode allowed=$allowed")
        return allowed
    }

    /** Open Android's Usage access screen. Falls back to Settings, then to false. */
    @JavascriptInterface
    fun openUsageAccessSettings(): Boolean {
        val direct = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            activity.startActivity(direct)
            Log.i(TAG, "opened ACTION_USAGE_ACCESS_SETTINGS")
            true
        } catch (error: Exception) {
            Log.w(TAG, "usage access screen unavailable, falling back to Settings", error)
            try {
                activity.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            } catch (fallback: Exception) {
                Log.e(TAG, "no settings screen available", fallback)
                false
            }
        }
    }

    /**
     * JSON for the last [days] days, newest last:
     * { ok, hasAccess, days: [ { date, totalMs, apps: [ { pkg, label, ms } ] } ] }
     */
    @JavascriptInterface
    fun dailyUsage(days: Int): String {
        val wanted = days.coerceIn(1, MAX_DAYS)
        val result = JSONObject()
        val access = hasUsageAccess()
        result.put("ok", true)
        result.put("hasAccess", access)
        result.put("days", JSONArray())
        if (!access) {
            Log.i(TAG, "dailyUsage days=$wanted skipped: no usage access")
            return result.toString()
        }
        val manager = usageManager
        if (manager == null) {
            Log.e(TAG, "dailyUsage: no UsageStatsManager")
            result.put("ok", false)
            result.put("error", "no UsageStatsManager")
            return result.toString()
        }

        val daysJson = JSONArray()
        val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val now = System.currentTimeMillis()
        var grandTotal = 0L

        for (offset in wanted - 1 downTo 0) {
            val start = Calendar.getInstance().apply {
                add(Calendar.DAY_OF_YEAR, -offset)
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }.timeInMillis
            val end = minOf(start + 24L * 60L * 60L * 1000L, now)
            if (end <= start) continue

            val stats: List<UsageStats> = try {
                manager.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end) ?: emptyList()
            } catch (error: Exception) {
                Log.e(TAG, "queryUsageStats failed for $start..$end", error)
                emptyList()
            }

            val totals = HashMap<String, Long>()
            for (stat in stats) {
                val pkg = stat.packageName ?: continue
                val ms = stat.totalTimeInForeground
                if (ms <= 0L) continue
                if (pkg == activity.packageName) continue
                totals[pkg] = (totals[pkg] ?: 0L) + ms
            }
            val dayTotal = totals.values.sum()
            grandTotal += dayTotal

            val apps = JSONArray()
            for (entry in totals.entries.sortedByDescending { it.value }.take(MAX_APPS_PER_DAY)) {
                apps.put(
                    JSONObject()
                        .put("pkg", entry.key)
                        .put("label", labelFor(entry.key))
                        .put("ms", entry.value)
                )
            }
            daysJson.put(
                JSONObject()
                    .put("date", format.format(Date(start)))
                    .put("totalMs", dayTotal)
                    .put("apps", apps)
            )
        }

        result.put("days", daysJson)
        result.put("totalMs", grandTotal)
        Log.i(TAG, "dailyUsage days=$wanted access=true totalMin=${grandTotal / 60000}")
        return result.toString()
    }

    /** Best-effort app label; falls back to the package name. */
    private fun labelFor(pkg: String): String = try {
        val info = activity.packageManager.getApplicationInfo(pkg, 0)
        activity.packageManager.getApplicationLabel(info).toString()
    } catch (error: PackageManager.NameNotFoundException) {
        pkg
    } catch (error: Exception) {
        pkg
    }
}
