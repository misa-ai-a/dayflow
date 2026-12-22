package com.planora.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import java.util.Locale

/**
 * All-day step counting.
 *
 * A WebView cannot hold a sensor listener while the app is closed, and a
 * broadcast alarm only wakes the app every so often, which loses readings in
 * between. So the listener lives here, in a foreground service: the sensor is
 * read continuously, every reading is folded into [StepsStore], and a quiet
 * notification keeps the service alive and tells the user it is counting.
 *
 * The foreground type is `health` (declared in the manifest). Android 14
 * requires one of the activity/health runtime permissions for that type, so the
 * service refuses to start without ACTIVITY_RECOGNITION.
 *
 * The service is optional: with the Settings switch off nothing runs here and
 * the app only reads the hardware counter while it is open. The counter is
 * cumulative, so switching back on recovers whatever was walked in between.
 */
class StepsService : Service(), SensorEventListener {

    companion object {
        const val CHANNEL_ID = "dayflow-steps"
        const val NOTIFICATION_ID = 4721
        const val ACTION_START = "example.planora.action.STEPS_START"

        /** Starts the service, or leaves it running if it already is. */
        fun start(context: Context) {
            val intent = Intent(context, StepsService::class.java).setAction(ACTION_START)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (error: Exception) {
                // Android 12+ refuses a foreground start from the background;
                // the app start path and the boot receiver are the ones that
                // are allowed, and this is the log for anything else.
                Log.e(StepsStore.TAG, "could not start the steps service", error)
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, StepsService::class.java))
            } catch (error: Exception) {
                Log.e(StepsStore.TAG, "could not stop the steps service", error)
            }
        }
    }

    private var sensors: SensorManager? = null
    private var listening = false
    private var lastNotificationAt = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        sensors = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        ensureChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android requires the notification within a few seconds of the start,
        // so it goes up before anything can fail.
        if (!startForegroundSafely()) {
            stopSelf()
            return START_NOT_STICKY
        }
        val sensor = sensors?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
        if (sensor == null || !StepsStore.hasPermission(this)) {
            Log.i(StepsStore.TAG, "no sensor or no permission, stopping the service")
            stopSelf()
            return START_NOT_STICKY
        }
        if (!listening) {
            try {
                sensors?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL)
                listening = true
                Log.i(StepsStore.TAG, "service watching the step counter")
            } catch (error: Exception) {
                Log.e(StepsStore.TAG, "could not register the step counter", error)
                stopSelf()
                return START_NOT_STICKY
            }
        }
        // START_STICKY: if Android kills the service it is restarted with a null
        // intent, and the cumulative counter means nothing is lost meanwhile.
        return START_STICKY
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type != Sensor.TYPE_STEP_COUNTER) return
        val steps = StepsStore.record(this, event.values[0].toLong())
        // A milestone can only be noticed here: only the sensor knows when the
        // day reaches 7,000 steps.
        AlertScheduler.checkSteps(this, steps)
        val now = System.currentTimeMillis()
        if (now - lastNotificationAt < 20000L) return
        lastNotificationAt = now
        updateNotification(steps)
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) { /* not used */ }

    override fun onDestroy() {
        if (listening) {
            try {
                sensors?.unregisterListener(this)
            } catch (error: Exception) {
                // the sensor manager is already gone
            }
            listening = false
        }
        super.onDestroy()
    }

    private fun startForegroundSafely(): Boolean {
        val notification = build(StepsStore.stepsToday(this))
        return try {
            startForeground(NOTIFICATION_ID, notification)
            true
        } catch (error: Exception) {
            Log.e(StepsStore.TAG, "could not put the service in the foreground", error)
            false
        }
    }

    private fun updateNotification(steps: Int) {
        try {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            manager.notify(NOTIFICATION_ID, build(steps))
        } catch (error: Exception) {
            Log.e(StepsStore.TAG, "could not update the steps notification", error)
        }
    }

    private fun build(steps: Int): Notification {
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        // Words come from the page (StepsBridge.setNotificationText), so this
        // follows the app's selected language; the fallbacks only cover the
        // seconds before the page has spoken.
        val strings = StepsStore.notificationStrings(this)
        val title = strings.optString("title", "Planora")
        val template = strings.optString("body", "Aaj {steps} steps")
        val idle = strings.optString("idle", "Steps chal rahe hain")
        val text = if (steps > 0) {
            template.replace("{steps}", String.format(Locale.US, "%,d", steps))
        } else {
            idle
        }
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_planora)
            .setLargeIcon(NotificationIcons.launcherLargeIcon(this))
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(CHANNEL_ID, "Planora steps", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Keeps all-day step counting running."
            setShowBadge(false)
            enableVibration(false)
        }
        manager.createNotificationChannel(channel)
    }
}
