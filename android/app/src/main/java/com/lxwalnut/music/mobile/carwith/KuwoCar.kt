package com.lxwalnut.music.mobile.carwith

import android.content.Context
import android.content.Intent
import android.os.Bundle

/**
 * Entry point for Kuwo's own car-bind broadcast (HAP_BIND).
 *
 * The projection flavour does not speak any private protocol; a bind is only a
 * sign that the car side is (re)connecting. Warm the process, the display
 * monitor and the keep-alive, then forward a keyword/command when the sender
 * included one.
 */
object KuwoCar {
  fun handle(context: Context, intent: Intent?) {
    CarWithBridge.init(context.applicationContext)
    CarWithDisplayMonitor.start(context.applicationContext)
    KeepAliveService.start(context)
    CarWithBridge.log(
      "kuwo",
      "HAP bind action=${intent?.action} extras=${describe(intent)}"
    )

    val keyword = CarWithVoice.extractKeyword(intent)
      ?: CarWithVoice.keywordFromData(intent?.dataString)
    if (!keyword.isNullOrEmpty()) {
      CarWithBridge.dispatchCommand(
        "playKeyword",
        Bundle().apply { putString("keyword", keyword) }
      )
      return
    }

    val command = intent?.getStringExtra("command") ?: intent?.getStringExtra("cmd")
    if (!command.isNullOrEmpty()) {
      VoiceCommandReceiver.dispatch(context, command, intent)
      return
    }

    CarWithBridge.touch()
  }

  private fun describe(intent: Intent?): String {
    val extras = intent?.extras ?: return "-"
    return extras.keySet().sorted().joinToString(" ") { key ->
      val value = runCatching { extras.get(key) }.getOrNull()
      "$key=${value?.toString()?.take(120) ?: "null"}"
    }
  }
}
