package com.planora.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import org.json.JSONObject

/**
 * Posts a planned notification. Every word comes from the plan, so the
 * notification speaks the language the app is set to; the only strings here are
 * the channel names' fallback.
 */
object AlertNotifier {

    private const val CHANNEL_PREFIX = "dayflow-alert-"

    fun channelId(type: String): String = CHANNEL_PREFIX + type

    fun ensureChannels(context: Context, plan: JSONObject) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val names = plan.optJSONObject("channels") ?: JSONObject()
        for (type in AlertStore.TYPES) {
            val id = channelId(type)
            val fallback = if (type == "nudge") names.optString("morning", "Planora") else "Planora " + type
            val name = names.optString(type, fallback)
            val description = names.optString(type + "Description", "")
            val importance = if (type == "streak") {
                NotificationManager.IMPORTANCE_HIGH
            } else {
                NotificationManager.IMPORTANCE_DEFAULT
            }
            // Re-creating with the same id updates the name, which is how a
            // language change reaches the Android settings list.
            val channel = NotificationChannel(id, name, importance).apply {
                setDescription(description)
                setShowBadge(type != "steps")
            }
            manager.createNotificationChannel(channel)
        }
        // 1.5.18 dropped the streak warning, so its channel is removed rather
        // than left sitting in Android's notification settings forever.
        val stale = channelId("streak")
        if (manager.getNotificationChannel(stale) != null) manager.deleteNotificationChannel(stale)
    }

    fun show(context: Context, item: JSONObject): Boolean {
        val type = item.optString("type", "habit")
        val id = item.optString("id", type)
        val route = item.optString("route", "home")
        val notificationId = id.hashCode()
        val body = item.optString("body", "")
        val builder = NotificationCompat.Builder(context, channelId(type))
            .setSmallIcon(R.drawable.ic_stat_planora)
            .setLargeIcon(NotificationIcons.launcherLargeIcon(context))
            .setContentTitle(item.optString("title", "Planora"))
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(open(context, route, notificationId))
        if (type == "streak") builder.setPriority(NotificationCompat.PRIORITY_HIGH)
        val actions = item.optJSONArray("actions")
        if (actions != null) {
            for (i in 0 until actions.length()) {
                val action = actions.optJSONObject(i) ?: continue
                val label = action.optString("label", "")
                val kind = action.optString("kind", "open")
                if (label.isEmpty()) continue
                builder.addAction(0, label, action(context, id, kind, route, notificationId * 31 + i))
            }
        }
        try {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
            manager.notify(notificationId, builder.build())
            return true
        } catch (error: Exception) {
            Log.e(AlertStore.TAG, "could not post an alert", error)
            return false
        }
    }

    private fun open(context: Context, route: String, requestCode: Int): PendingIntent? =
        PendingIntent.getActivity(
            context,
            requestCode,
            Intent(context, MainActivity::class.java)
                .putExtra(NotificationsBridge.EXTRA_ROUTE, route)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

    private fun action(
        context: Context,
        id: String,
        kind: String,
        route: String,
        requestCode: Int
    ): PendingIntent? =
        PendingIntent.getBroadcast(
            context,
            requestCode,
            Intent(context, AlertActionReceiver::class.java)
                .setAction(AlertActionReceiver.ACTION)
                .putExtra(AlertScheduler.EXTRA_ITEM, id)
                .putExtra(AlertActionReceiver.EXTRA_KIND, kind)
                .putExtra(NotificationsBridge.EXTRA_ROUTE, route),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
}
