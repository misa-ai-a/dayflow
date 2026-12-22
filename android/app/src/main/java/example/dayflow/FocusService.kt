package example.dayflow

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.util.Log

/**
 * The block that is running right now.
 *
 * While a block runs, a low-priority notification says which one and how long
 * is left. That is honest information first, and it is also the only thing that
 * stops a Vivo from clearing the process mid-block: a foreground service is the
 * one guarantee Android still gives. Nothing here counts time - the page owns
 * the timer; this service only shows it and keeps the app alive.
 */
class FocusService : Service() {

    companion object {
        const val CHANNEL = "dayflow-block"
        const val NOTIFICATION_ID = 4711
        private const val TAG = "DayflowFocus"

        /** label: what the person is doing. endsAt: epoch millis, 0 when untimed. */
        fun start(context: Context, label: String, endsAt: Long) {
            val intent = Intent(context, FocusService::class.java)
                .putExtra("label", label)
                .putExtra("endsAt", endsAt)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
                else context.startService(intent)
            } catch (error: Exception) {
                Log.w(TAG, "could not start the block service", error)
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, FocusService::class.java))
            } catch (error: Exception) {
                Log.w(TAG, "could not stop the block service", error)
            }
        }

        private fun channel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(CHANNEL) != null) return
            manager.createNotificationChannel(NotificationChannel(
                CHANNEL,
                "Running block",
                // LOW: it sits quietly in the shade. It is a reminder, not an alarm.
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shows the block that is running"
                setShowBadge(false)
                enableVibration(false)
            })
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val label = intent?.getStringExtra("label") ?: "Block"
        val endsAt = intent?.getLongExtra("endsAt", 0L) ?: 0L
        channel(this)
        startForeground(NOTIFICATION_ID, build(label, endsAt))
        return START_NOT_STICKY
    }

    private fun build(label: String, endsAt: Long): Notification {
        val left = if (endsAt > 0L) {
            val minutes = ((endsAt - System.currentTimeMillis()) / 60000L).coerceAtLeast(0L)
            if (minutes >= 1) " · " + minutes + " min left" else " · almost done"
        } else ""
        val open = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pending = PendingIntent.getActivity(
            this, 0, open,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            else PendingIntent.FLAG_UPDATE_CURRENT
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle(label + left)
            .setContentText("Running now")
            .setSmallIcon(android.R.drawable.ic_menu_recent_history)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pending)
            .setPriority(Notification.PRIORITY_LOW)
            .build()
    }
}
