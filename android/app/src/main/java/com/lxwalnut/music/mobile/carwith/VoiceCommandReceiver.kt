package com.lxwalnut.music.mobile.carwith

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.MediaStore

/**
 * Voice assistants and car launchers still send the legacy
 * "com.android.music.musicservicecommand" broadcast (some with a dotted action
 * such as ".next"). A manifest receiver also covers the cold case where no
 * MediaSession exists yet, which an active-session based assistant would miss.
 */
class VoiceCommandReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    CarWithBridge.init(context.applicationContext)
    val action = intent?.action.orEmpty()
    CarWithBridge.log("broadcast", "action=$action extras=${CarWithVoice.describeExtras(intent?.extras)}")

    // Standard search actions can also arrive as a plain broadcast; play the
    // keyword through the same path as every other voice channel.
    if (action == MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH ||
      action == MediaStore.INTENT_ACTION_MEDIA_SEARCH
    ) {
      val keyword = CarWithVoice.extractKeyword(intent)
      if (!keyword.isNullOrEmpty()) {
        CarWithBridge.log("broadcast", "search \"$keyword\" from=$action")
        CarWithBridge.dispatchCommand(
          "playKeyword",
          Bundle().apply { putString("keyword", keyword) }
        )
        return
      }
    }

    val command = intent?.getStringExtra("command")
      ?: intent?.getStringExtra("cmd")
      ?: action.substringAfterLast('.')
    dispatch(context, command, intent)
  }

  companion object {
    fun dispatch(context: Context, rawCommand: String?, intent: Intent?) {
      val command = rawCommand?.trim()?.lowercase().orEmpty()
      if (command.isEmpty()) return

      val keyword = CarWithVoice.strongKeyword(intent)
      if (!keyword.isNullOrBlank() && (command.contains("play") || command.contains("search"))) {
        CarWithBridge.log("broadcast", "search \"$keyword\"")
        CarWithBridge.dispatchCommand(
          "playKeyword",
          Bundle().apply { putString("keyword", keyword.trim()) }
        )
        return
      }

      val mapped = when (command) {
        "play", "resume", "start" -> "playMusic"
        "pause" -> "pauseMusic"
        "togglepause", "toggle", "playpause" -> "togglePlay"
        "stop" -> "stopMusic"
        "next", "skip", "skipnext", "forward" -> "skipToNext"
        "previous", "prev", "skipprevious", "rewind" -> "skipToPrevious"
        "search", "playsearch" -> {
          CarWithBridge.log("broadcast", "search command without keyword")
          return
        }
        else -> null
      }
      if (mapped == null) {
        CarWithBridge.log("broadcast", "ignored command=$command")
        return
      }
      CarWithBridge.dispatchCommand(mapped, Bundle())
    }
  }
}
