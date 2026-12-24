package com.lxwalnut.music.mobile.carwith

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent

/**
 * Cold media-key entry.
 *
 * After the 3-minute idle exit no MediaSession is registered, so a headset /
 * Bluetooth / car key press cannot reach the player. RNTP's service is started
 * by the system for the key but has no manager in a fresh process; it relays
 * the event here. The command goes through the normal CarWith path (queue +
 * headless boot), so the key resumes the last song exactly like a voice
 * request instead of silently doing nothing.
 */
class CarWithMediaButtonReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != ACTION_COLD_MEDIA_BUTTON) return
    CarWithBridge.init(context.applicationContext)
    val event = runCatching {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra<KeyEvent>(Intent.EXTRA_KEY_EVENT)
    }.getOrNull()
    val keyCode = if (event == null) -1 else event.keyCode
    val command = commandForKeyCode(keyCode)
    if (command == null) {
      CarWithBridge.log("media", "cold key ignored code=" + keyCode)
      return
    }
    CarWithBridge.log("media", "cold key code=" + keyCode + " -> " + command)
    CarWithBridge.dispatchCommand(command, Bundle())
  }

  private fun commandForKeyCode(keyCode: Int): String? = when (keyCode) {
    KeyEvent.KEYCODE_MEDIA_PLAY -> "playMusic"
    KeyEvent.KEYCODE_MEDIA_PAUSE -> "pauseMusic"
    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK -> "togglePlay"
    KeyEvent.KEYCODE_MEDIA_NEXT -> "skipToNext"
    KeyEvent.KEYCODE_MEDIA_PREVIOUS -> "skipToPrevious"
    KeyEvent.KEYCODE_MEDIA_STOP -> "stopMusic"
    else -> null
  }

  private companion object {
    const val ACTION_COLD_MEDIA_BUTTON = "com.lxwalnut.music.mobile.MEDIA_BUTTON_COLD"
  }
}
