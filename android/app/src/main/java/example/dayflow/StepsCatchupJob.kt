package example.dayflow

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log

/**
 * A periodic read of the step counter, for phones whose battery manager kills
 * the foreground service anyway (Xiaomi, Oppo, Vivo and friends are the usual
 * suspects).
 *
 * The job does not need to keep anything alive: the counter is cumulative, so
 * one reading every half hour carries every step taken since the previous one.
 * What the job buys is that the steps milestone can still fire, and that the
 * service gets asked to come back. Android 12+ may refuse that restart from a
 * background job; the read is the part that always works.
 *
 * It runs only while the Settings switch is on: off means no background work at
 * all, and the next app open recovers the count from the counter.
 */
class StepsCatchupJob : JobService(), SensorEventListener {

    companion object {
        const val JOB_ID = 4721
        private const val INTERVAL_MINUTES = 30L
        private const val LISTEN_MS = 12000L

        fun schedule(context: Context) {
            val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler ?: return
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && scheduler.getPendingJob(JOB_ID) != null) return
                val job = JobInfo.Builder(JOB_ID, ComponentName(context, StepsCatchupJob::class.java))
                    .setPeriodic(INTERVAL_MINUTES * 60_000L)
                    .setPersisted(true)
                    .build()
                scheduler.schedule(job)
                Log.i(StepsStore.TAG, "catch-up job scheduled every " + INTERVAL_MINUTES + " min")
            } catch (error: Exception) {
                Log.e(StepsStore.TAG, "could not schedule the catch-up job", error)
            }
        }

        fun cancel(context: Context) {
            val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler ?: return
            try {
                scheduler.cancel(JOB_ID)
                Log.i(StepsStore.TAG, "catch-up job cancelled")
            } catch (error: Exception) {
                Log.e(StepsStore.TAG, "could not cancel the catch-up job", error)
            }
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private var sensors: SensorManager? = null
    private var params: JobParameters? = null
    private var listening = false

    override fun onStartJob(params: JobParameters?): Boolean {
        this.params = params
        if (!StepsStore.isEnabled(this) || !StepsStore.hasPermission(this)) {
            finish()
            return false
        }
        // Best effort: a killed service should come back. Android 12+ refuses a
        // foreground start from the background, and StepsService logs that.
        StepsService.start(this)
        sensors = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        val sensor = sensors?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
        if (sensor == null) {
            finish()
            return false
        }
        return try {
            sensors?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL)
            listening = true
            handler.postDelayed(stopReading, LISTEN_MS)
            true
        } catch (error: Exception) {
            Log.e(StepsStore.TAG, "catch-up read could not start", error)
            finish()
            false
        }
    }

    override fun onStopJob(params: JobParameters?): Boolean {
        stopReading.run()
        return false
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type != Sensor.TYPE_STEP_COUNTER) return
        val steps = StepsStore.record(this, event.values[0].toLong())
        AlertScheduler.checkSteps(this, steps)
        stopReading.run()
        finish()
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) { /* not used */ }

    private val stopReading = Runnable {
        stop()
        finish()
    }

    private fun stop() {
        if (listening) {
            try {
                sensors?.unregisterListener(this)
            } catch (error: Exception) {
                // the sensor manager is already gone
            }
            listening = false
        }
        handler.removeCallbacks(stopReading)
    }

    private fun finish() {
        val current = params ?: return
        params = null
        try {
            jobFinished(current, false)
        } catch (error: Exception) {
            Log.e(StepsStore.TAG, "could not finish the catch-up job", error)
        }
    }
}
