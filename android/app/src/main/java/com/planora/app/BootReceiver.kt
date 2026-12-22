package com.planora.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Alarms do not survive a reboot, so the stored reminder config is replayed.
 * It is also replayed after an app update, which clears pending alarms too.
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        // Before the phone is unlocked the credential-encrypted storage this
        // receiver reads is not open yet, so there is nothing to reschedule.
        // Registering for it still matters: the OEM autostart lists are built
        // from apps that ask for boot, and this is part of asking.
        if (action == Intent.ACTION_LOCKED_BOOT_COMPLETED) {
            Log.i(StepsStore.TAG, "locked boot seen, waiting for the unlocked boot")
            return
        }
        // Vivo, Oppo and HTC send QUICKBOOT_POWERON instead of BOOT_COMPLETED.
        // Without this the app never comes back after a restart on those phones.
        val quickBoot = action == "android.intent.action.QUICKBOOT_POWERON" ||
            action == "com.htc.intent.action.QUICKBOOT_POWERON"
        // A clock or time-zone change leaves every alarm at the wrong hour, and
        // exact-alarm permission being granted is the moment to arm them again.
        val retime = action == Intent.ACTION_TIME_CHANGED ||
            action == Intent.ACTION_TIMEZONE_CHANGED ||
            action == "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED"
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED && !quickBoot && !retime) return
        try {
            replayReminders(context, action)
            restartSteps(context, action)
            replayAlerts(context, action)
        } catch (error: Exception) {
            Log.e(StepsStore.TAG, "boot replay failed", error)
        }
    }

    private fun replayReminders(context: Context, action: String) {
        val prefs = context.getSharedPreferences(NotificationsBridge.PREFS, Context.MODE_PRIVATE)
        val config = prefs.getString(NotificationsBridge.KEY_CONFIG, null)
        if (config.isNullOrBlank()) return
        try {
            // The bridge needs an Activity; the scheduling itself only needs a context,
            // so replay through the shared helper in ReminderScheduler.
            ReminderScheduler.rescheduleAll(context, config)
            Log.i(NotificationsBridge.TAG, "rescheduled after $action")
        } catch (error: Exception) {
            Log.e(NotificationsBridge.TAG, "reschedule after boot failed", error)
        }
    }

    /** Alarms do not survive a reboot either; the stored plan is re-armed. */
    private fun replayAlerts(context: Context, action: String) {
        try {
            val armed = AlertScheduler.rescheduleAll(context)
            if (armed > 0) Log.i(AlertStore.TAG, "re-armed $armed alerts after $action")
        } catch (error: Exception) {
            Log.e(AlertStore.TAG, "re-arming alerts after boot failed", error)
        }
    }

    /**
     * All-day step counting is a foreground service, and a reboot ends it. The
     * counter restarts from zero at boot too, which the store treats as a
     * reset, so the day keeps what it already counted.
     */
    private fun restartSteps(context: Context, action: String) {
        if (!StepsStore.isEnabled(context)) return
        if (!StepsStore.hasPermission(context)) return
        if (StepsStore.sensor(context) == null) return
        StepsService.start(context)
        StepsCatchupJob.schedule(context)
        Log.i(StepsStore.TAG, "steps service restarted after $action")
    }
}
