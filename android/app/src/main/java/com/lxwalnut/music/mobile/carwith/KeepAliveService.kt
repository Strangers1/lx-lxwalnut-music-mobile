package com.lxwalnut.music.mobile.carwith

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.guichaguri.trackplayer.service.PlaybackStatus

/**
 * Keeps the process alive while the car page or playback needs it.
 *
 * It used to stay in the foreground forever: once the car had bound once, the
 * notification and the whole React runtime stayed resident even weeks later.
 * Now the foreground state is tied to real activity (car display, playback,
 * visible app or a recent car request). Three idle minutes after all of those
 * are gone, the foreground notification is removed and the service stops; the
 * process becomes a regular cached process that the system can reclaim. The
 * next car bind starts it again (the service is exported and the snapshot is
 * already on disk), so the media page still works after a cold start.
 */
class KeepAliveService : Service() {
  private val idleHandler = Handler(Looper.getMainLooper())
  private val idleCheck = object : Runnable {
    override fun run() {
      if (checkIdle()) idleHandler.postDelayed(this, CHECK_INTERVAL_MS)
    }
  }

  override fun onCreate() {
    super.onCreate()
    createChannel()
    CarWithBridge.touch()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle("车机音乐连接")
      .setContentText("保持车载媒体页面可用")
      .setOngoing(true)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .setContentIntent(
        PendingIntent.getActivity(
          this,
          0,
          Intent(this, com.lxwalnut.music.mobile.MainActivity::class.java),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      )
      .build()
    if (Build.VERSION.SDK_INT >= 34) {
      try {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
      } catch (e: Exception) {
        CarWithBridge.log("keepalive", "specialUse rejected: ${e.message}")
        runCatching { startForeground(NOTIFICATION_ID, notification) }
      }
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    // A sticky restart (null intent) lands here too: the idle timer decides
    // whether the process is still wanted instead of staying forever.
    CarWithBridge.touch()
    idleHandler.removeCallbacks(idleCheck)
    idleHandler.postDelayed(idleCheck, CHECK_INTERVAL_MS)
    return START_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    idleHandler.removeCallbacks(idleCheck)
    stopForegroundCompat()
    super.onDestroy()
  }

  /** Returns true when the service is still wanted and the timer should continue. */
  private fun checkIdle(): Boolean {
    val carDisplay = CarWithDisplayMonitor.isCarDisplayPresent()
    val foreground = CarWithBridge.isAppForeground()
    val playing = PlaybackStatus.playing
    if (carDisplay || foreground || playing || CarWithBridge.isHeadlessBooting()) {
      CarWithBridge.touch()
    }
    val idle = CarWithBridge.lastActivityElapsedMs()
    if (idle < IDLE_TIMEOUT_MS) return true
    CarWithBridge.log(
      "keepalive",
      "idle ${idle / 1000}s car=$carDisplay fg=$foreground playing=$playing, stopping"
    )
    stopForegroundCompat()
    stopSelf()
    return false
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
    val channel = NotificationChannel(
      CHANNEL_ID,
      "车机媒体",
      NotificationManager.IMPORTANCE_MIN
    )
    channel.description = "CarWith 媒体页连接保活"
    manager.createNotificationChannel(channel)
  }

  companion object {
    private const val CHANNEL_ID = "carwith_keepalive"
    private const val NOTIFICATION_ID = 0xCA7
    private const val IDLE_TIMEOUT_MS = 3 * 60_000L
    private const val CHECK_INTERVAL_MS = 60_000L

    fun start(context: Context) {
      runCatching {
        val intent = Intent(context, KeepAliveService::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
          ContextCompat.startForegroundService(context, intent)
        } else {
          context.startService(intent)
        }
      }.onFailure { CarWithBridge.log("keepalive", "start failed: ${it.message}") }
    }

    fun stop(context: Context) {
      runCatching { context.stopService(Intent(context, KeepAliveService::class.java)) }
    }
  }
}
