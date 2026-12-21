package example.dayflow

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import org.json.JSONObject

/**
 * A button on a notification.
 *
 * Snooze is native: the same item is armed again a few minutes later. Anything
 * else ("Ho gaya", "Shift karo") is a change to the user's data, and the data
 * lives in the page, which may not be open. The press is written to the outbox
 * and applied the moment the page is back, so the button is never a dead end
 * and the user is not told about machinery they do not need to know.
 */
class AlertActionReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION = "example.dayflow.action.ALERT_ACTION"
        const val EXTRA_KIND = "alertKind"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(AlertScheduler.EXTRA_ITEM) ?: return
        val kind = intent.getStringExtra(EXTRA_KIND) ?: return
        val route = intent.getStringExtra(NotificationsBridge.EXTRA_ROUTE).orEmpty()
        try {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? android.app.NotificationManager
            manager?.cancel(id.hashCode())
        } catch (error: Exception) {
            Log.e(AlertStore.TAG, "could not clear the notification", error)
        }
        val item = AlertScheduler.findItem(context, id)
        if (kind == "snooze") {
            val minutes = item?.optInt("snooze", 10) ?: 10
            if (item != null) AlertScheduler.snooze(context, item, minutes)
            return
        }
        val record = JSONObject()
            .put("id", id)
            .put("type", item?.optString("type", "").orEmpty())
            .put("action", kind)
            .put("route", if (route.isNotEmpty()) route else item?.optString("route", "").orEmpty())
            .put("at", System.currentTimeMillis())
        item?.optJSONObject("payload")?.let { record.put("payload", it) }
        AlertStore.addAction(context, record)
        AlertsBridge.deliver(record.toString())
        Log.i(AlertStore.TAG, "action $kind on $id queued")
    }
}
