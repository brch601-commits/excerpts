package com.excerpts.timernotification

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Ongoing "timer running" notification whose clock is driven by Android's own
 * chronometer, so it keeps ticking in the notification shade while the app is
 * in the background or closed. Uses only framework classes (no androidx).
 */
class TimerNotificationModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("React context is not available")

  override fun definition() = ModuleDefinition {
    Name("TimerNotification")

    // whenMillis: the moment the chronometer counts down to (countDown = true)
    // or counts up from (countDown = false), as epoch milliseconds.
    Function("show") { id: Int, title: String, text: String, whenMillis: Double, countDown: Boolean ->
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val channel = NotificationChannel(CHANNEL_ID, "Running timer", NotificationManager.IMPORTANCE_LOW)
        channel.description = "Shows the task timer while it is running"
        channel.setShowBadge(false)
        channel.lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        manager.createNotificationChannel(channel)
      }

      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val pending = if (launch != null) {
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
          (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        PendingIntent.getActivity(context, id, launch, flags)
      } else {
        null
      }

      @Suppress("DEPRECATION")
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        Notification.Builder(context)
      }
      builder
        .setSmallIcon(smallIcon())
        .setContentTitle(title)
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(true)
        .setWhen(whenMillis.toLong())
        .setUsesChronometer(true)
        .setCategory(Notification.CATEGORY_PROGRESS)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        builder.setChronometerCountDown(countDown)
      }
      if (pending != null) {
        builder.setContentIntent(pending)
      }
      manager.notify(id, builder.build())
    }

    Function("dismiss") { id: Int ->
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.cancel(id)
    }

    Function("isAvailable") {
      true
    }
  }

  private fun smallIcon(): Int {
    val res = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    return if (res != 0) res else android.R.drawable.ic_lock_idle_alarm
  }

  companion object {
    const val CHANNEL_ID = "timer_running"
  }
}
