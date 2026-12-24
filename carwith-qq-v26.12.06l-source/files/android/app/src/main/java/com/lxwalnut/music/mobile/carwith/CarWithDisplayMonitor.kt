package com.lxwalnut.music.mobile.carwith

import android.content.Context
import android.database.ContentObserver
import android.hardware.display.DisplayManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Display
import com.guichaguri.trackplayer.service.PlaybackStatus
import com.lxwalnut.music.mobile.BuildConfig

/**
 * Detects the CarWith virtual display and the car's day/night setting.
 *
 * Disconnect behaviour: the car tears down its virtual display right before it
 * hands audio back to the phone. We pause (JS) and try a media-key pause
 * (native) on the connected -> disconnected edge.
 */
object CarWithDisplayMonitor {
  private const val TAG = "CarWithDisplayMonitor"
  private var started = false
  private var hadCarDisplay = false
  private var appContext: Context? = null
  private val handler = Handler(Looper.getMainLooper())

  /** True while the CarWith virtual display is attached (car page visible). */
  fun isCarDisplayPresent(): Boolean = hadCarDisplay

  /** Current car day/night value: 1 = dark, 0 = light, -1 = unknown. */
  fun nightMode(): Int = appContext?.let { readNightMode(it) } ?: -1

  fun start(context: Context) {
    if (started) return
    started = true
    val app = context.applicationContext
    appContext = app
    runCatching {
      val manager = app.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
      hadCarDisplay = carDisplayCount(manager) > 0
      PlaybackStatus.carVisible = hadCarDisplay
      manager.registerDisplayListener(object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(displayId: Int) {
          update(manager)
        }

        override fun onDisplayRemoved(displayId: Int) {
          update(manager)
        }

        override fun onDisplayChanged(displayId: Int) = Unit
      }, handler)
      CarWithBridge.log("display", "watcher started car=$hadCarDisplay")
    }.onFailure { CarWithBridge.log("display", "start failed: ${it.message}") }

    runCatching {
      val resolver = app.contentResolver
      val observer = object : ContentObserver(handler) {
        override fun onChange(selfChange: Boolean) {
          CarWithBridge.onNightModeChanged(readNightMode(app))
        }
      }
      resolver.registerContentObserver(
        Settings.Global.getUriFor("ucar_night_mode"),
        false,
        observer
      )
      CarWithBridge.log("theme", "ucar_night_mode=${readNightMode(app)}")
    }.onFailure { CarWithBridge.log("theme", "observer failed: ${it.message}") }
  }

  private fun update(manager: DisplayManager) {
    val now = carDisplayCount(manager) > 0
    PlaybackStatus.carVisible = now
    if (hadCarDisplay && !now) CarWithBridge.onCarWithDisconnected()
    // Kuwo theme-follow needs the connect edge too; compile-time constant so
    // the QQ flavour keeps the 06c behaviour (disconnect edge only).
    if (BuildConfig.CARWITH_ENABLED && BuildConfig.CARWITH_KUWO && !hadCarDisplay && now) {
      CarWithBridge.onCarWithConnected(nightMode())
    }
    hadCarDisplay = now
    CarWithBridge.log("display", "car=$now")
  }

  private fun carDisplayCount(manager: DisplayManager): Int =
    manager.displays.count { display ->
      if (display.displayId == Display.DEFAULT_DISPLAY) return@count false
      val name = display.name?.lowercase() ?: return@count false
      name.contains("carlink") || name.contains("ucar")
    }

  private fun readNightMode(context: Context): Int =
    runCatching {
      Settings.Global.getInt(context.contentResolver, "ucar_night_mode", -1)
    }.getOrDefault(-1)
}
