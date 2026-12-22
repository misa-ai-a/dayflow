package com.planora.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * One alarm, one notification. The checks here are the last line: the type may
 * have been switched off, the window may have become quiet, or the day's cap
 * may already be used up.
 */
class AlertReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(AlertScheduler.EXTRA_ITEM) ?: return
        val item = AlertScheduler.findItem(context, id)
        if (item == null) {
            Log.i(AlertStore.TAG, "alert $id is no longer in the plan")
            return
        }
        val settings = AlertStore.settings(context)
        val type = item.optString("type", "habit")
        // While the app has not been opened for two days only the single nudge
        // is allowed through; everything else would be stale news.
        val backingOff = AlertStore.idleDays(context) >= 2 && id != AlertScheduler.NUDGE_ID
        val allowed = !backingOff && AlertStore.typeEnabled(settings, type) &&
            !AlertStore.inQuietHoursNow(settings) &&
            AlertStore.firedToday(context) < AlertStore.cap(settings)
        if (allowed) {
            AlertStore.countFire(context)
            if (type == AlertScheduler.NUDGE_TYPE) AlertStore.setNudgeSent(context, true)
            AlertNotifier.show(context, item)
        } else {
            Log.i(AlertStore.TAG, "dropped $id ($type)")
        }
        // Re-plan: the budget is one smaller, and a repeating item needs its
        // next occurrence armed.
        AlertScheduler.rescheduleAll(context)
    }
}
