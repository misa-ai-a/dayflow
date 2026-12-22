package com.planora.app

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * The launcher icon, from the page's side.
 *
 * window.PlanoraIcon: variants() -> JSON string of keys, current() -> key,
 * set(key) -> { ok, current } | { ok: false, error }.
 *
 * Each icon design is its own activity-alias in the manifest, and exactly one
 * of them is enabled at any moment: an alias is the launcher entry, so enabling
 * two would put two Planora icons on the home screen, and disabling all of them
 * would leave a dead shortcut. The new one is switched on before the old one is
 * switched off, and every call uses DONT_KILL_APP so the page and its WebView
 * keep running through the swap.
 */
class IconBridge(private val activity: Activity) {

    companion object {
        private const val TAG = "IconBridge"
        private const val PREFS = "planora_icon"
        private const val KEY = "variant"

        /** key -> alias class name. Adding a design means one line here, one
         *  alias in the manifest and one drawable: nothing else changes. */
        private val VARIANTS = listOf(
            "default" to ".IconDefault",
            "dawn" to ".IconDawn",
            "night" to ".IconNight"
        )
    }

    private fun componentFor(alias: String): ComponentName =
        ComponentName(activity.packageName, activity.packageName + alias)

    private fun enabled(alias: String): Boolean =
        try {
            activity.packageManager.getComponentEnabledSetting(componentFor(alias)) !=
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        } catch (error: Exception) {
            false
        }

    /** The designs this build ships, in the order the settings list shows them. */
    @JavascriptInterface
    fun variants(): String {
        val list = JSONArray()
        for ((key, _) in VARIANTS) list.put(key)
        return list.toString()
    }

    /**
     * The design really in force. The component state is the truth; the saved
     * key is only a fallback for the moment right after an install, when the
     * manifest default is still what the launcher shows.
     */
    @JavascriptInterface
    fun current(): String {
        for ((key, alias) in VARIANTS) {
            if (activity.packageManager.getComponentEnabledSetting(componentFor(alias)) ==
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            ) {
                return key
            }
        }
        val saved = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
        return saved ?: "default"
    }

    /** Switch the launcher entry to another design. */
    @JavascriptInterface
    fun set(key: String): String {
        val target = VARIANTS.firstOrNull { it.first == key }
            ?: return JSONObject().put("ok", false).put("error", "unknown-variant").toString()
        val pm = activity.packageManager
        try {
            // On first, off second: there is never a moment with no entry.
            pm.setComponentEnabledSetting(
                componentFor(target.second),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            )
            for ((other, alias) in VARIANTS) {
                if (other == key) continue
                pm.setComponentEnabledSetting(
                    componentFor(alias),
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP
                )
            }
            activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putString(KEY, key).apply()
            return JSONObject().put("ok", true).put("current", key).toString()
        } catch (error: Exception) {
            Log.w(TAG, "icon switch failed: " + error.message)
            return JSONObject().put("ok", false).put("error", error.message ?: "failed").toString()
        }
    }
}
