package com.lxwalnut.music.mobile.carwith

import android.os.Bundle
import android.support.v4.media.MediaBrowserCompat
import androidx.media.MediaBrowserServiceCompat
import com.guichaguri.trackplayer.service.metadata.MetadataManager

/**
 * Minimal MediaBrowserService shim for car voice stacks.
 *
 * CarWith/XiaoAi and car head units enumerate music apps either through an
 * active MediaSession or through the standard browse service. RNTP only owns
 * the session, so this service exposes the same token and accepts the standard
 * search callback: a voice query is forwarded to the same headless playback
 * command queue used by every other car entry point.
 *
 * The library content itself is not browsable (the app keeps its own UI); the
 * goal is discovery and search, not a folder tree.
 */
class CarWithMediaBrowserService : MediaBrowserServiceCompat() {

  override fun onCreate() {
    super.onCreate()
    CarWithBridge.init(applicationContext)
    publishSessionToken()
  }

  private fun publishSessionToken(): Boolean {
    val token = runCatching { MetadataManager.getSessionTokenStatic() }.getOrNull() ?: return false
    sessionToken = token
    return true
  }

  override fun onGetRoot(
    clientPackageName: String,
    clientUid: Int,
    rootHints: Bundle?
  ): BrowserRoot {
    CarWithBridge.log("mediaBrowser", "onGetRoot client=$clientPackageName uid=$clientUid")
    if (sessionToken == null && !publishSessionToken()) {
      // The browser can connect before the player was ever set up. Warm the
      // session so a later browse/search finds a live token.
      CarWithBridge.dispatchCommand("warmPlayer", null)
    }
    return BrowserRoot(ROOT_ID, null)
  }

  override fun onLoadChildren(
    parentId: String,
    result: MediaBrowserServiceCompat.Result<MutableList<MediaBrowserCompat.MediaItem>>
  ) {
    CarWithBridge.log("mediaBrowser", "onLoadChildren $parentId")
    result.sendResult(ArrayList())
  }

  override fun onSearch(
    query: String,
    extras: Bundle?,
    result: MediaBrowserServiceCompat.Result<MutableList<MediaBrowserCompat.MediaItem>>
  ) {
    CarWithBridge.log("mediaBrowser", "onSearch query=$query")
    if (query.isNotBlank()) {
      CarWithBridge.dispatchCommand(
        "playKeyword",
        Bundle().apply { putString("keyword", query) }
      )
    }
    result.sendResult(ArrayList())
  }

  private companion object {
    const val ROOT_ID = "lx-x-music"
  }
}
