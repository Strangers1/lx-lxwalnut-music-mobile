package com.lxwalnut.music.mobile.carwith

import android.app.Activity
import android.app.SearchManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.util.Base64
import java.net.URLDecoder

/**
 * Voice/search intents delivered straight to the visible UI.
 *
 * In the QQ flavour an invisible entry activity receives these intents. The
 * Kuwo flavour is projection-only: CarWith/XiaoAi launches the app's own
 * activity, so the same keyword extraction has to run here and feed the shared
 * command queue (headless boot included).
 */
object CarWithVoice {

  // Keys only sent by search/voice flows; safe to trust on any action.
  private val STRONG_KEYS = listOf(
    SearchManager.QUERY,
    "query",
    "keyword",
    "search_key",
    "searchKey",
    "searchWord",
    "search_word",
    "words",
    "key",
  )

  // Keys that also appear on plain launches; only read for search-like actions.
  private val WEAK_KEYS = listOf(
    "songName",
    "songname",
    "song_name",
    "name",
    "title",
  )

  // Last resort: any string extra whose name looks like a query. Keeps working
  // when the assistant invents its own key (music_name, voice_words, ...).
  private val KEY_PATTERN = Regex("(keyword|query|search|song|word|key)", RegexOption.IGNORE_CASE)

  /** Returns true when the intent carried a keyword that was dispatched. */
  fun handle(activity: Activity, intent: Intent?): Boolean {
    if (intent == null) return false
    // MainActivity calls this before any bridge traffic, so make sure the
    // shared context exists or queued commands are silently dropped.
    CarWithBridge.init(activity.applicationContext)
    // Log every launch: an unrecognised payload is otherwise invisible and the
    // voice path cannot be diagnosed on the car.
    CarWithBridge.log("voice", "activity intent ${describe(intent)}")
    val keyword = extractKeyword(intent) ?: keywordFromData(intent.dataString)
    if (keyword.isNullOrEmpty()) {
      if (intent.action == Intent.ACTION_MAIN) {
        /*
          XiaoAi launches the app first and only then drives the active
          MediaSession. Nothing plays here yet, so the session must exist
          before its search arrives; otherwise the assistant waits on its
          spinner and falls back to a list it cannot play.
        */
        CarWithBridge.log("voice", "warm session for launch")
        CarWithBridge.dispatchCommand("warmPlayer", null)
      }
      return false
    }
    CarWithBridge.log("voice", "activity search \"$keyword\" from=${intent.action}")
    CarWithBridge.dispatchCommand(
      "playKeyword",
      Bundle().apply { putString("keyword", keyword) }
    )
    return true
  }

  fun extractKeyword(intent: Intent?): String? {
    if (intent == null) return null

    strongKeyword(intent)?.let { return it }
    keywordFromExtras(intent)?.let { return it }

    if (!isSearchLike(intent)) return null
    val weak = firstNonEmpty(*WEAK_KEYS.map { stringExtra(intent, it) }.toTypedArray())
    if (weak != null) return decodeKeyword(weak)

    val text = runCatching { intent.extras?.get(Intent.EXTRA_TEXT) }.getOrNull()?.toString()
    return decodeKeyword(text)
  }

  /**
   * Query only from keys that never appear on plain launches. Used by legacy
   * play/pause broadcasts where a stray "name" must not turn into a search.
   */
  fun strongKeyword(intent: Intent?): String? {
    if (intent == null) return null
    val strong = firstNonEmpty(*STRONG_KEYS.map { stringExtra(intent, it) }.toTypedArray())
    if (strong != null) return decodeKeyword(strong)

    // MediaSession-style search extras.
    val mediaTitle = stringExtra(intent, MediaStore.EXTRA_MEDIA_TITLE)
    if (mediaTitle != null) {
      val title = decodeKeyword(mediaTitle)
      val artist = decodeKeyword(stringExtra(intent, MediaStore.EXTRA_MEDIA_ARTIST))
      if (title != null) return if (artist != null && !title.contains(artist)) "$title $artist" else title
    }
    return null
  }

  private fun stringExtra(intent: Intent, key: String): String? {
    val value = runCatching { intent.extras?.get(key) }.getOrNull() ?: return null
    val text = value.toString().trim()
    return text.ifEmpty { null }
  }

  /**
   * Scans the extras for query-shaped keys. The value must look like a song /
   * artist text, so component names and URIs are skipped.
   */
  private fun keywordFromExtras(intent: Intent): String? {
    val extras = intent.extras ?: return null
    for (key in extras.keySet()) {
      if (!KEY_PATTERN.containsMatchIn(key)) continue
      if (key == "command" || key == "cmd" || key == "action") continue
      val value = runCatching { extras.get(key) }.getOrNull() ?: continue
      if (value is Int || value is Long || value is Boolean) continue
      val text = value.toString().trim()
      if (text.isEmpty() || text.length > 80) continue
      if (text.startsWith("com.") || text.startsWith("android.") || text.contains("://")) continue
      return decodeKeyword(text)
    }
    return null
  }

  private fun isSearchLike(intent: Intent): Boolean {
    val action = intent.action.orEmpty()
    return action == Intent.ACTION_SEARCH ||
      action == MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH ||
      action == MediaStore.INTENT_ACTION_MEDIA_SEARCH ||
      action.contains("SEARCH", ignoreCase = true) ||
      action.contains("MUSIC_CONTROL", ignoreCase = true)
  }

  /** kuwo://search?keyword=... style links (also kwmusic:// and VIEW data). */
  fun keywordFromData(data: String?): String? {
    val text = data?.trim().orEmpty()
    if (text.isEmpty()) return null
    val uri = runCatching { Uri.parse(text) }.getOrNull() ?: return null
    val keys = listOf(
      "keyword", "query", "q", "search_key", "searchKey", "songName", "songname", "name",
    )
    for (key in keys) {
      val value = uri.getQueryParameter(key) ?: fragmentParameter(uri, key)
      if (!value.isNullOrBlank()) return decodeKeyword(value)
    }
    // com.kuwo.kwmusic.kwmusicForKwsing://search/xxx style path payload.
    val path = uri.path.orEmpty()
    if (path.contains("search", ignoreCase = true)) {
      val tail = path.trim('/').substringAfterLast('/')
      if (tail.isNotBlank()) return decodeKeyword(tail)
    }
    val fragment = uri.fragment.orEmpty()
    if (fragment.contains("search", ignoreCase = true) || fragment.contains("keyword", ignoreCase = true)) {
      val tail = fragment.substringAfterLast('/').substringAfterLast(':')
      if (tail.isNotBlank()) return decodeKeyword(tail)
    }
    return null
  }

  private fun fragmentParameter(uri: Uri, key: String): String? {
    val fragment = uri.fragment ?: return null
    if (!fragment.contains('=')) return null
    val query = fragment.substringAfter('?', fragment)
    return runCatching { Uri.parse("x://y/?$query").getQueryParameter(key) }.getOrNull()
  }

  private fun firstNonEmpty(vararg values: String?): String? =
    values.firstOrNull { !it.isNullOrBlank() }?.trim()

  /**
   * Some launchers pass the keyword URL-encoded or base64(UTF-8) encoded.
   * Plain text (the common case) passes through unchanged.
   */
  fun decodeKeyword(raw: String?): String? {
    val text = raw?.trim().orEmpty()
    if (text.isEmpty()) return null
    var value = text
    if (value.contains('%')) {
      runCatching { value = URLDecoder.decode(value, "UTF-8") }
    }
    if (value.length >= 8 && value.length % 4 != 1 && BASE64_RE.matches(value)) {
      runCatching {
        val decoded = String(Base64.decode(value, Base64.DEFAULT), Charsets.UTF_8)
        val printable = decoded.count { char ->
          char.isLetterOrDigit() || char.isWhitespace() || char.code > 0x2E80
        }
        if (decoded.isNotEmpty() && printable * 10 >= decoded.length * 9) value = decoded
      }
    }
    return value.ifEmpty { null }
  }

  fun describe(intent: Intent?): String {
    if (intent == null) return "-"
    return "action=${intent.action} comp=${intent.component?.flattenToShortString() ?: "-"} " +
      "data=${intent.dataString?.take(300) ?: "-"} flags=0x${Integer.toHexString(intent.flags)} " +
      "extras=${describeExtras(intent.extras)}"
  }

  fun describeExtras(extras: Bundle?): String {
    if (extras == null) return "-"
    return extras.keySet().sorted().joinToString(" ") { key ->
      val value = runCatching { extras.get(key) }.getOrNull()
      val text = when (value) {
        is ByteArray -> "bytes=${value.size}"
        is Collection<*> -> "size=${value.size}"
        else -> value?.toString()?.take(120)
      }
      "$key=$text"
    }
  }

  private val BASE64_RE = Regex("^[A-Za-z0-9+/=_-]+$")
}
