package expo.modules.patchworkagent

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs while an assistant is working and Patchwork is not on screen. Being a
 * foreground service stops Android from freezing the process, and being a
 * headless JS task keeps React Native's timers going. The JS side of the task
 * (`PatchworkAgent`) ends when the last run does, which stops this service.
 */
class AgentRunService : HeadlessJsTaskService() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val type =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE else 0
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(this), type)
    } catch (_: IllegalStateException) {
      // Android refused (the app was already too far in the background).
      stopSelf()
      return START_NOT_STICKY
    }
    super.onStartCommand(intent, flags, startId)
    // A run lives in this process's JS. If the process dies there is nothing to resume.
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig("PatchworkAgent", Arguments.createMap(), 0, true)

  /** Android's time limit for a short service. Not stopping here is an ANR. */
  override fun onTimeout(startId: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    AgentRun.serving = false
    super.onDestroy()
  }

  companion object {
    private const val CHANNEL_ID = "patchwork-assistant"
    const val NOTIFICATION_ID = 4108

    private fun notification(context: Context): Notification {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val system = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        system.createNotificationChannel(
          NotificationChannel(CHANNEL_ID, "Assistant at work", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shown while an assistant finishes a request in the background"
            setShowBadge(false)
          }
        )
      }
      val open = Intent(Intent.ACTION_VIEW, Uri.parse("patchwork://${AgentRun.path}")).apply {
        setPackage(context.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
      val builder = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(R.drawable.pw_agent_spark)
        .setContentTitle(AgentRun.title)
        .setContentText(AgentRun.text)
        .setContentIntent(
          PendingIntent.getActivity(context, NOTIFICATION_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        )
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setProgress(0, 0, true)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      // A Live Update (status bar chip) on Android 16+, like the focus timer.
      builder.extras.putBoolean("android.requestPromotedOngoing", true)
      return builder.build()
    }

    /** Refresh the notification's text while the service is up. */
    fun refresh(context: Context) {
      val system = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      try {
        system.notify(NOTIFICATION_ID, notification(context))
      } catch (_: SecurityException) {
        // Notifications are off. The service still runs.
      }
    }
  }
}
