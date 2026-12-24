package com.lxwalnut.music.mobile.carwith

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Cold-start playback without showing any UI.
 *
 * A voice request or a song tap on the car screen can arrive while the app
 * process only hosts the CarWith binder. Instead of launching MainActivity
 * (which pops the music UI to the foreground), this service boots the React
 * runtime headlessly and runs the "CarWithHeadlessBoot" JS task: core init ->
 * CarWith init -> pending commands -> playback. The JS task ends once playback
 * has been requested; TrackPlayer's own service keeps the audio alive afterwards.
 *
 * It is started as a foreground service on purpose: a plain startService from a
 * background process is rejected on Android 8+ (and on MIUI even when the app is
 * bound by the car), which used to leave the car tap queued forever.
 */
class CarWithHeadlessService : HeadlessJsTaskService() {

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig(
      TASK_KEY,
      Arguments.createMap(),
      TASK_TIMEOUT_MS,
      // We may be started while the user is still in the assistant app; the
      // task itself never renders UI, so allowing it in foreground is fine.
      true,
    )

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    promote()
    if (intent?.getBooleanExtra(EXTRA_WARM_PLAYER, false) == true) warmPlayer()
    return super.onStartCommand(intent, flags, startId)
  }

  /**
   * Promotes the RNTP service while this service is already in the foreground.
   * Starting it from the car binder process alone can be rejected on newer
   * Android builds; once JS calls setupPlayer it only binds to this instance,
   * so playback has a real foreground service from the first command.
   */
  private fun warmPlayer() {
    runCatching {
      val intent = Intent(this, com.guichaguri.trackplayer.service.MusicService::class.java)
      intent.action = com.guichaguri.trackplayer.service.Utils.CONNECT_INTENT
      ContextCompat.startForegroundService(this, intent)
      CarWithBridge.log("headless", "warm player service")
    }.onFailure { CarWithBridge.log("headless", "warm player failed: ${it.message}") }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    CarWithBridge.log("headless", "service onCreate")
  }

  override fun onDestroy() {
    CarWithBridge.log("headless", "service onDestroy")
    stopForegroundCompat()
    super.onDestroy()
  }

  /** The startForeground() half of startForegroundService(), as early as possible. */
  private fun promote() {
    createChannel()
    val notification = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.stat_sys_headset)
      .setContentTitle("车机音乐启动中")
      .setContentText("正在加载车机歌单与播放")
      .setOngoing(true)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .build()
    var promoted = false
    if (Build.VERSION.SDK_INT >= 34) {
      promoted = runCatching {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
      }.isSuccess
    }
    if (!promoted) {
      runCatching { startForeground(NOTIFICATION_ID, notification) }
        .onFailure { CarWithBridge.log("headless", "startForeground failed: ${it.message}") }
    }
  }

  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= 24) {
      runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
    } else {
      @Suppress("DEPRECATION")
      runCatching { stopForeground(true) }
    }
  }

  private fun createChannel() {
    if (Build.VERSION.SDK_INT < 26) return
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      "车机启动",
      NotificationManager.IMPORTANCE_MIN
    )
    channel.description = "CarWith 车机请求后台启动播放器"
    channel.setShowBadge(false)
    manager.createNotificationChannel(channel)
  }

  companion object {
    private const val CHANNEL_ID = "carwith_headless"
    private const val NOTIFICATION_ID = 0xCA7B
    private const val TASK_KEY = "CarWithHeadlessBoot"
    private const val TASK_TIMEOUT_MS = 120_000L
    private const val EXTRA_WARM_PLAYER = "warmPlayer"

    fun start(context: Context, warmPlayer: Boolean = false) {
      runCatching {
        ContextCompat.startForegroundService(
          context,
          Intent(context, CarWithHeadlessService::class.java)
            .putExtra(EXTRA_WARM_PLAYER, warmPlayer)
        )
      }.onFailure { CarWithBridge.log("headless", "start failed: ${it.message}") }
    }
  }
}
