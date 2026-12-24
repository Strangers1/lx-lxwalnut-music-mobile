package com.lxwalnut.music.mobile.carwith

import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Parcel
import android.os.SystemClock
import android.util.Log
import com.facebook.react.ReactApplication
import com.lxwalnut.music.mobile.BuildConfig
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Shared state for the CarWith bridge.
 *
 * The JS side owns the music data model and writes QQ-shaped snapshots to
 * filesDir/carwith. The native side only speaks the QQ Binder contract, pages
 * the snapshots and forwards playback commands to JS (or to the UI as a
 * fallback when JS is not running yet).
 */
object CarWithBridge {
  private const val TAG = "CarWith"
  private const val LOG_FILE = "carwith.log"
  private const val MAX_LOG_BYTES = 256 * 1024L
  private const val SNAPSHOT_DIR = "carwith"
  private const val PENDING_COMMAND_FILE = "pending_command.json"
  private const val PENDING_COMMANDS_FILE = "pending_commands.json"
  private const val MAX_PENDING_COMMANDS = 32
  private const val WAKE_THROTTLE_MS = 8_000L
  private const val BROWSE_WAKE_THROTTLE_MS = 10_000L
  private const val RECONNECT_THROTTLE_MS = 3_000L
  private const val HEADLESS_FALLBACK_MS = 30_000L
  private const val FOLDER_PREFETCH_TIMEOUT_MS = 25_000L

  private const val EVENT_DESCRIPTOR =
    "com.tencent.qqmusic.third.api.contract.IQQMusicApiEventListener"
  private const val TX_EVENT_ON = 1

  private var appContext: Context? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private val eventListeners = CopyOnWriteArrayList<IBinder>()
  private val eventNames = CopyOnWriteArrayList<String>()
  private val writeLock = Any()

  @Volatile private var jsReady = false
  // Negative seeds: elapsedRealtime() is small right after boot and the first
  // request must never be swallowed by the throttle.
  @Volatile private var lastWakeAt = -WAKE_THROTTLE_MS
  @Volatile private var lastBrowseWakeAt = -BROWSE_WAKE_THROTTLE_MS
  @Volatile private var lastPlayCommandAt = 0L
  @Volatile private var headlessBooting = false
  @Volatile private var headlessBootAt = 0L
  @Volatile private var headlessRetries = 0
  @Volatile private var lastCarConnectedAt = 0L
  // Seeds the keep-alive idle timer at process start; every car request, boot,
  // visible UI or connected car display refreshes it.
  @Volatile private var lastActivityAt = SystemClock.elapsedRealtime()
  @Volatile private var appForeground = false

  private const val BOOT_STALE_MS = 18_000L
  private const val MAX_HEADLESS_RETRIES = 2

  private val headlessFallback = Runnable {
    if (jsReady) return@Runnable
    log("headless", "js not ready after ${HEADLESS_FALLBACK_MS}ms, fallback to UI")
    headlessBooting = false
    launchMainActivity()
  }

  /**
   * A boot request that never reaches JS (service start rejected, runtime died
   * during init) used to pin headlessBooting forever, so every later car tap
   * was queued and nobody ever consumed it. Retry, then fall back to the UI.
   */
  private val headlessWatchdog = Runnable {
    if (jsReady) {
      headlessBooting = false
      return@Runnable
    }
    log("headless", "boot silent after ${BOOT_STALE_MS}ms retries=$headlessRetries")
    headlessBooting = false
    if (headlessRetries < MAX_HEADLESS_RETRIES) {
      headlessRetries++
      val pendingPlay = pendingPlaybackQueued()
      startHeadlessBoot(fallbackToUi = pendingPlay, warmPlayer = pendingPlay)
      return@Runnable
    }
    if (pendingPlaybackQueued()) {
      log("headless", "giving up headless, opening UI for pending play")
      launchMainActivity()
    }
  }

  private class PendingReply(
    val kind: String,
    val folderId: String,
    val folderType: Int,
    val page: Int,
    val callback: IBinder,
  )

  private val pendingReplies = LinkedHashMap<String, MutableList<PendingReply>>()
  private val pendingTimeouts = HashMap<String, Runnable>()

  fun init(context: Context) {
    if (appContext != null) return
    appContext = context.applicationContext
    touch()
    log("build", if (BuildConfig.CARWITH_ENABLED) "carwith" else "normal")
  }

  fun context(): Context? = appContext

  /** Marks car-side activity for the keep-alive idle timer. */
  fun touch() {
    lastActivityAt = SystemClock.elapsedRealtime()
  }

  fun lastActivityElapsedMs(): Long = SystemClock.elapsedRealtime() - lastActivityAt

  fun isAppForeground(): Boolean = appForeground

  fun setAppForeground(foreground: Boolean) {
    appForeground = foreground
    if (foreground) touch()
  }

  fun isHeadlessBooting(): Boolean = headlessBooting

  // ---- files -------------------------------------------------------------

  private fun dir(context: Context): File =
    File(context.filesDir, SNAPSHOT_DIR).apply { mkdirs() }

  fun writeJson(name: String, json: String) {
    val context = appContext ?: return
    val file = File(dir(context), "$name.json")
    val tmp = File(dir(context), "$name.json.tmp")
    val trimmed = json.trim()
    try {
      if (trimmed == "null" || trimmed.isEmpty()) {
        if (file.exists()) file.delete()
        return
      }
      // Validate before replacing the previous good snapshot. An invalid
      // payload must never leave the car UI with an empty folder.
      if (trimmed.startsWith("[")) JSONArray(trimmed) else JSONObject(trimmed)
      tmp.writeText(trimmed)
      if (!tmp.renameTo(file)) {
        file.writeText(trimmed)
        tmp.delete()
      }
    } catch (e: Exception) {
      log("file", "write $name failed: ${e.message}")
      tmp.delete()
    }
  }

  fun readFileText(name: String): String? {
    val context = appContext ?: return null
    return runCatching {
      val file = File(dir(context), "$name.json")
      if (file.exists()) file.readText() else null
    }.getOrNull()
  }

  fun readSnapshot(): JSONObject? =
    runCatching { readFileText("snapshot")?.let { JSONObject(it) } }.getOrNull()

  fun readQueue(): JSONArray =
    runCatching { readFileText("queue")?.let { JSONArray(it) } }.getOrNull() ?: JSONArray()

  fun readCurrent(): JSONObject? =
    runCatching {
      val text = readFileText("current")?.trim()
      if (text.isNullOrEmpty() || text == "null") null else JSONObject(text)
    }.getOrNull()

  fun readRefs(): String? = readFileText("refs")

  // ---- play mode / favourites (answered while JS sleeps) ------------------

  fun readPlayMode(): Int {
    val text = readFileText("playmode") ?: return 0
    return runCatching { JSONObject(text).optInt("mode", 0) }.getOrDefault(0).coerceIn(0, 2)
  }

  fun writePlayMode(mode: Int) {
    writeJson("playmode", JSONObject().put("mode", mode.coerceIn(0, 2)).toString())
  }

  fun readFavorites(): JSONObject? =
    runCatching { readFileText("favorites")?.let { JSONObject(it) } }.getOrNull()

  private fun jsonStringSet(source: JSONObject?, key: String): MutableSet<String> {
    val out = linkedSetOf<String>()
    val array = source?.optJSONArray(key) ?: return out
    for (i in 0 until array.length()) {
      val value = array.optString(i).trim()
      if (value.isNotEmpty()) out.add(value)
    }
    return out
  }

  fun favoriteTokens(): Set<String> = jsonStringSet(readFavorites(), "tokens")

  fun favoritePaths(): Set<String> = jsonStringSet(readFavorites(), "paths")

  /**
   * The car may query isFavourite immediately after add/remove, before JS has
   * written the updated LOVE list. Apply the same change optimistically so the
   * heart does not flicker back; JS rewrites the file once it syncs.
   */
  fun updateFavoriteCache(add: Boolean, tokens: List<String>, paths: List<String>) {
    if (tokens.isEmpty() && paths.isEmpty()) return
    synchronized(writeLock) {
      val current = readFavorites() ?: JSONObject()
      val tokenSet = jsonStringSet(current, "tokens")
      val pathSet = jsonStringSet(current, "paths")
      for (value in tokens) {
        val text = value.trim()
        if (text.isEmpty()) continue
        if (add) tokenSet.add(text) else tokenSet.remove(text)
      }
      for (value in paths) {
        val text = value.trim()
        if (text.isEmpty()) continue
        if (add) {
          pathSet.add(text)
          tokenSet.add(text)
        } else {
          pathSet.remove(text)
          tokenSet.remove(text)
        }
      }
      val payload = JSONObject()
        .put("tokens", JSONArray(tokenSet.toList()))
        .put("paths", JSONArray(pathSet.toList()))
        .put("updatedAt", System.currentTimeMillis())
      writeJson("favorites", payload.toString())
    }
  }

  /**
   * Commands are appended, never overwritten: a voice request can arrive as
   * several binder calls (choose track, set mode, play) before the JS runtime
   * is ready. The single-slot file used to lose all but the last one.
   */
  fun queuePendingCommand(cmd: String, argsJson: String, source: String) {
    val context = appContext ?: return
    val payload = JSONObject().apply {
      put("cmd", cmd)
      put("args", runCatching { JSONObject(argsJson) }.getOrDefault(JSONObject()))
      put("source", source)
      put("ts", System.currentTimeMillis())
    }
    val total = synchronized(writeLock) {
      val file = File(dir(context), PENDING_COMMANDS_FILE)
      val list = runCatching {
        if (file.exists()) JSONArray(file.readText()) else JSONArray()
      }.getOrDefault(JSONArray())
      val legacy = File(dir(context), PENDING_COMMAND_FILE)
      if (legacy.exists()) {
        runCatching { list.put(JSONObject(legacy.readText())) }
        legacy.delete()
      }
      list.put(payload)
      while (list.length() > MAX_PENDING_COMMANDS) list.remove(0)
      runCatching { file.writeText(list.toString()) }
      list.length()
    }
    log("pending", "queued $cmd from=$source total=$total")
  }

  /**
   * Called by JS once its listeners are registered: atomically marks the JS
   * side ready and hands over every command queued while the runtime booted.
   */
  fun activateJs(): String {
    touch()
    val context = appContext ?: return "[]"
    val text = synchronized(writeLock) {
      jsReady = true
      headlessBooting = false
      headlessRetries = 0
      val file = File(dir(context), PENDING_COMMANDS_FILE)
      val list = runCatching {
        if (file.exists()) JSONArray(file.readText()) else JSONArray()
      }.getOrDefault(JSONArray())
      val legacy = File(dir(context), PENDING_COMMAND_FILE)
      if (legacy.exists()) {
        runCatching { list.put(JSONObject(legacy.readText())) }
        legacy.delete()
      }
      file.delete()
      list.toString()
    }
    mainHandler.removeCallbacks(headlessFallback)
    mainHandler.removeCallbacks(headlessWatchdog)
    val count = runCatching { JSONArray(text).length() }.getOrDefault(0)
    log("js", "ready pending=$count")
    schedulePendingReplay()
    return text
  }

  /** True when a queued command still expects audio to start. */
  private fun pendingPlaybackQueued(): Boolean {
    val text = readFileText("pending_commands") ?: return false
    return runCatching {
      val list = JSONArray(text)
      (0 until list.length()).any { isPlaybackCommand(list.optJSONObject(it)?.optString("cmd") ?: "") }
    }.getOrDefault(false)
  }

  /**
   * Browsing requests that were parked while JS did not exist. JS registers
   * its listeners before calling activateJs, but the original CarWithNeedFolder
   * emit had no runtime to reach. Replay once the runtime is up; JS dedupes
   * by folder so the two passes are harmless.
   */
  private fun schedulePendingReplay() {
    mainHandler.postDelayed({ replayPendingReplies() }, 300)
    mainHandler.postDelayed({ replayPendingReplies() }, 2_500)
  }

  private fun replayPendingReplies() {
    val pending = ArrayList<PendingReply>()
    synchronized(pendingReplies) {
      for (replies in pendingReplies.values) {
        replies.firstOrNull()?.let { pending.add(it) }
      }
    }
    if (pending.isEmpty()) return
    for (reply in pending) emitNeedFolder(reply)
    log("defer", "replay pending=${pending.size}")
  }

  private fun emitNeedFolder(reply: PendingReply) {
    emit(
      "CarWithNeedFolder",
      JSONObject().apply {
        put("folderId", reply.folderId)
        put("folderType", reply.folderType)
        put("kind", reply.kind)
      }.toString()
    )
  }

  /** JSON list of replies currently parked, consumed by the headless boot. */
  fun pendingFolderJson(): String {
    val array = JSONArray()
    synchronized(pendingReplies) {
      for (replies in pendingReplies.values) {
        val first = replies.firstOrNull() ?: continue
        array.put(
          JSONObject().apply {
            put("folderId", first.folderId)
            put("folderType", first.folderType)
            put("kind", first.kind)
          }
        )
      }
    }
    return array.toString()
  }

  fun clearPendingCommand() {
    appContext?.let {
      runCatching { File(dir(it), PENDING_COMMAND_FILE).delete() }
      runCatching { File(dir(it), PENDING_COMMANDS_FILE).delete() }
    }
  }

  // ---- React Native bridge ----------------------------------------------

  private fun reactContext(): ReactContext? {
    val context = appContext ?: return null
    return runCatching {
      (context as? ReactApplication)?.reactNativeHost?.reactInstanceManager?.currentReactContext
    }.getOrNull()
  }

  fun hasReactContext(): Boolean = reactContext() != null

  private fun emit(name: String, payloadJson: String) {
    val context = reactContext() ?: return
    val map = Arguments.createMap()
    map.putString("payload", payloadJson)
    mainHandler.post {
      runCatching {
        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(name, map)
      }.onFailure { Log.w(TAG, "emit $name failed: ${it.message}") }
    }
  }

  fun dispatchCommand(cmd: String, args: Bundle?) {
    touch()
    val argsJson = runCatching { argsToJson(args) }.getOrDefault("{}")
    if (isPlaybackCommand(cmd)) lastPlayCommandAt = SystemClock.elapsedRealtime()
    val context = reactContext()
    if (context == null) jsReady = false
    if (context == null || !jsReady) {
      log("command", "$cmd queued (${if (context == null) "no-js" else "boot"}) args=${argsJson.take(300)}")
      queuePendingCommand(cmd, argsJson, "carwith")
      // A runtime that exists but never reported ready (failed or stuck boot)
      // must be woken too, otherwise a car tap sits in the queue forever.
      if (isPlaybackCommand(cmd)) wakeForPlayback()
      else if (isFavoriteCommand(cmd)) wakeForBrowsing()
      return
    }
    emit(
      "CarWithCommand",
      JSONObject().apply {
        put("cmd", cmd)
        put("args", runCatching { JSONObject(argsJson) }.getOrDefault(JSONObject()))
      }.toString()
    )
    log("command", "$cmd -> js args=${argsJson.take(300)}")
  }

  fun deliverDeepLink(url: String) {
    touch()
    log("deeplink", url.take(240))
    lastPlayCommandAt = SystemClock.elapsedRealtime()
    val context = reactContext()
    if (context == null) jsReady = false
    if (context != null && jsReady) {
      emit("CarWithDeepLink", JSONObject().put("url", url).toString())
      return
    }
    queuePendingCommand("deepLink", JSONObject().put("url", url).toString(), "entry")
    wakeForPlayback()
  }

  /** Coalesces the burst of wake-ups a single voice request produces. */
  private fun wakeForPlayback() {
    val now = SystemClock.elapsedRealtime()
    if (now - lastWakeAt < WAKE_THROTTLE_MS) return
    lastWakeAt = now
    // A fresh request deserves a fresh retry budget, even if an earlier boot gave up.
    headlessRetries = 0
    startHeadlessBoot(warmPlayer = true)
  }

  /**
   * The car page was (re)opened. After the idle exit the runtime may be gone,
   * or it may still be alive with its player service already stopped. Always
   * run one headless pass: it thaws a frozen JS thread, refreshes the player
   * and drains anything that was queued while no runtime existed. Browsing
   * alone must not start the music service, so the player is only warmed when
   * a playback command is waiting.
   */
  fun onCarConnected() {
    touch()
    val context = appContext ?: return
    KeepAliveService.start(context)
    val now = SystemClock.elapsedRealtime()
    if (now - lastCarConnectedAt < RECONNECT_THROTTLE_MS) return
    lastCarConnectedAt = now
    log("headless", "car connected js=$jsReady, refresh runtime")
    if (jsReady) emit("CarWithReconnect", "{}")
    startHeadlessBoot(
      fallbackToUi = false,
      force = true,
      warmPlayer = pendingPlaybackQueued() || playedRecently(60_000L),
    )
  }

  /**
   * Browsing must never pop the UI: the user is looking at the car screen.
   * A headless boot builds the snapshot; if it cannot start, the parked reply
   * falls back to whatever is on disk when its timeout expires.
   */
  fun wakeForBrowsing() {
    val now = SystemClock.elapsedRealtime()
    if (now - lastBrowseWakeAt < BROWSE_WAKE_THROTTLE_MS) return
    lastBrowseWakeAt = now
    log("headless", "browse wake")
    startHeadlessBoot(false)
  }

  /**
   * Boots JS without an Activity. Playback wake-ups arm a MainActivity
   * fallback so a voice request is never lost; browsing passes
   * [fallbackToUi] = false and stays headless.
   */
  fun startHeadlessBoot(
    fallbackToUi: Boolean = true,
    force: Boolean = false,
    warmPlayer: Boolean = false,
  ) {
    touch()
    val context = appContext ?: return
    /*
      jsReady is only cleared by activateJs/dispatch when the React context is
      missing at that moment. A runtime that died later leaves the flag true,
      and the early return would then skip every wake-up: the "everything is
      silent after the idle exit" state. Require a live context as well.
    */
    if (jsReady && !hasReactContext()) {
      jsReady = false
      log("headless", "js flag stale (no react context), rebooting")
    }
    if (jsReady && !force) {
      headlessBooting = false
      return
    }
    val now = SystemClock.elapsedRealtime()
    if (headlessBooting && now - headlessBootAt < BOOT_STALE_MS) {
      log("headless", "boot already running age=${now - headlessBootAt}ms")
      if (fallbackToUi) armHeadlessFallback()
      return
    }
    if (headlessBooting) log("headless", "previous boot never reported ready, retrying")
    headlessBooting = true
    headlessBootAt = now
    log("headless", "boot requested uiFallback=$fallbackToUi force=$force warm=$warmPlayer")
    KeepAliveService.start(context)
    CarWithHeadlessService.start(context, warmPlayer)
    mainHandler.removeCallbacks(headlessWatchdog)
    mainHandler.postDelayed(headlessWatchdog, BOOT_STALE_MS)
    if (fallbackToUi) armHeadlessFallback()
  }

  private fun armHeadlessFallback() {
    mainHandler.removeCallbacks(headlessFallback)
    mainHandler.postDelayed(headlessFallback, HEADLESS_FALLBACK_MS)
  }

  /** True when a playback command arrived within [windowMs]. */
  fun playedRecently(windowMs: Long): Boolean {
    val at = lastPlayCommandAt
    return at > 0 && SystemClock.elapsedRealtime() - at < windowMs
  }

  /** True when a playback command arrived at or after [since]. */
  fun playCommandSince(since: Long): Boolean {
    val at = lastPlayCommandAt
    return at > 0 && at >= since
  }

  fun launchMainActivity() {
    val context = appContext ?: return
    runCatching {
      // No data URI on purpose: the app's Linking handler would parse it and
      // pop an error dialog. The pending command file is the only payload.
      val intent = android.content.Intent()
      intent.setClassName(
        context.packageName,
        "com.lxwalnut.music.mobile.MainActivity"
      )
      intent.addFlags(
        android.content.Intent.FLAG_ACTIVITY_NEW_TASK or
          android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP
      )
      context.startActivity(intent)
      log("wake", "started MainActivity")
    }.onFailure { log("wake", "startActivity failed: ${it.message}") }
  }

  /**
   * Only commands that have to start audio wake the UI. Pause/skip have nothing
   * to act on once the JS runtime (and with it the player) is gone.
   */
  private fun isPlaybackCommand(cmd: String): Boolean =
    cmd.startsWith("playSong") ||
      cmd == "playFolderType" ||
      cmd == "playFolder" ||
      cmd == "playMusic" ||
      cmd == "resumeMusic" ||
      cmd == "playKeyword" ||
      cmd == "playArtist" ||
      cmd == "togglePlay"

  /** Heart taps must still reach JS when the runtime is asleep, but headless. */
  private fun isFavoriteCommand(cmd: String): Boolean {
    val lower = cmd.lowercase()
    if (lower.contains("isfav") || lower.contains("isfavourite") || lower.contains("isfavorite")) {
      return false
    }
    return lower.contains("favourite") || lower.contains("favorite")
  }

  // ---- deferred folder/song replies -------------------------------------

  fun deferReply(
    kind: String,
    folderId: String,
    folderType: Int,
    page: Int,
    callback: IBinder?,
  ): Boolean {
    if (callback == null || appContext == null) return false
    // A missing JS runtime is exactly the cold-start case browsing has to
    // support: park the reply first, then boot headlessly.
    val context = reactContext()
    if (context == null) jsReady = false
    val key = "$folderId|$folderType"
    val reply = PendingReply(kind, folderId, folderType, page, callback)
    synchronized(pendingReplies) {
      pendingReplies.getOrPut(key) { ArrayList() }.add(reply)
    }
    if (context == null) {
      wakeForBrowsing()
    } else if (jsReady) {
      emitNeedFolder(reply)
    }
    // else: an Activity booted JS and it is still initializing; activateJs
    // replays every parked request once the listeners are registered.
    val timeout = Runnable {
      log("defer", "timeout $key")
      completeReplies(key)
    }
    synchronized(pendingTimeouts) {
      pendingTimeouts.remove(key)?.let { mainHandler.removeCallbacks(it) }
      pendingTimeouts[key] = timeout
    }
    mainHandler.postDelayed(timeout, FOLDER_PREFETCH_TIMEOUT_MS)
    log("defer", "wait $kind $key js=${context != null && jsReady}")
    return true
  }

  fun folderReady(folderId: String, folderType: Int) {
    completeReplies("$folderId|$folderType")
  }

  private fun completeReplies(key: String) {
    val replies = synchronized(pendingReplies) { pendingReplies.remove(key) } ?: return
    synchronized(pendingTimeouts) {
      pendingTimeouts.remove(key)?.let { mainHandler.removeCallbacks(it) }
    }
    for (reply in replies) {
      val data = if (reply.kind == "folder") {
        CarWithSnapshot.folders(reply.folderId, reply.folderType, reply.page)
      } else {
        CarWithSnapshot.songs(reply.folderId, reply.folderType, reply.page)
      }
      val bundle = Bundle().apply {
        putInt("code", 0)
        putString("data", data.first.toString())
        putBoolean("hasMore", data.second)
      }
      sendReturn(reply.callback, bundle)
    }
    log("defer", "answered $key n=${replies.size}")
  }

  // ---- QQ event listeners ------------------------------------------------

  fun addEventListener(listener: IBinder?, events: List<String>?) {
    if (listener == null) return
    if (eventListeners.none { it === listener }) eventListeners.add(listener)
    events?.forEach { name ->
      if (name.isNotEmpty() && eventNames.none { it == name }) eventNames.add(name)
    }
  }

  fun removeEventListener(listener: IBinder?) {
    if (listener == null) return
    eventListeners.removeAll { it === listener }
  }

  fun pushEvent(name: String, bundle: Bundle? = null): String {
    eventListeners.removeAll { !it.isBinderAlive }
    val targets = eventListeners.toList()
    if (targets.isEmpty()) {
      log("event", "push $name no listener")
      return "no-listener"
    }
    var sent = 0
    var failed = 0
    for (listener in targets) {
      runCatching {
        val out = Parcel.obtain()
        out.writeInterfaceToken(EVENT_DESCRIPTOR)
        out.writeString(name)
        if (bundle == null) {
          out.writeInt(0)
        } else {
          out.writeInt(1)
          bundle.writeToParcel(out, 0)
        }
        listener.transact(TX_EVENT_ON, out, null, IBinder.FLAG_ONEWAY)
        out.recycle()
      }.onSuccess { sent++ }.onFailure {
        failed++
        log("event", "push $name failed: ${it.message}")
      }
    }
    log("event", "push $name sent=$sent failed=$failed")
    return "sent=$sent failed=$failed"
  }

  // ---- disconnect / theme ------------------------------------------------

  fun onCarWithDisconnected() {
    log("disconnect", "CarWith display gone")
    emit("CarWithDisconnected", "{}")
    // Best effort: the car teardown may re-send PLAY to the media session.
    // JS pauses as well; this native key event covers the case where JS is
    // between isolates (MediaService keeps the session alive).
    runCatching {
      val context = appContext ?: return@runCatching
      val audio = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
      val down = android.view.KeyEvent(
        android.view.KeyEvent.ACTION_DOWN,
        android.view.KeyEvent.KEYCODE_MEDIA_PAUSE
      )
      audio.dispatchMediaKeyEvent(down)
    }.onFailure { log("disconnect", "media pause failed: ${it.message}") }
  }

  /**
   * Real window geometry of the visible Activity. RN's Dimensions module always
   * reads the default (phone) display, so when CarWith projects the Activity onto
   * its virtual display JS has no way to learn the car window size. MainActivity
   * reports it here on every layout change; JS uses it to pick the landscape UI.
   */
  fun emitActiveWindow(widthPx: Int, heightPx: Int, scale: Float, displayId: Int) {
    if (appContext == null) return
    emit(
      "ActiveWindowChanged",
      JSONObject().apply {
        put("width", widthPx)
        put("height", heightPx)
        put("scale", scale.toDouble())
        put("displayId", displayId)
      }.toString()
    )
  }

  fun onNightModeChanged(mode: Int) {
    log("theme", "ucar_night_mode=$mode")
    emit("CarWithNightMode", JSONObject().put("mode", mode).toString())
  }

  /** Connect edge of the CarWith virtual display (Kuwo theme-follow). */
  fun onCarWithConnected(mode: Int) {
    log("connect", "CarWith display up night=$mode")
    emit("CarWithConnected", JSONObject().put("mode", mode).toString())
  }

  // ---- logging -----------------------------------------------------------

  fun log(event: String, detail: String) {
    val line = "$event $detail"
    Log.i(TAG, line)
    val context = appContext ?: return
    runCatching {
      val stamped = "${SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US).format(Date())} $line\n"
      synchronized(writeLock) {
        val files = listOfNotNull(
          File(context.filesDir, LOG_FILE),
          // Reachable over MTP / file managers without root; useful on device.
          context.getExternalFilesDir(null)?.let { File(it, LOG_FILE) },
        )
        for (file in files) {
          file.appendText(stamped)
          if (file.length() > MAX_LOG_BYTES) {
            val lines = file.readLines()
            file.writeText(lines.takeLast(600).joinToString("\n") + "\n")
          }
        }
      }
    }
  }

  // ---- AIDL helpers ------------------------------------------------------

  fun sendReturn(callback: IBinder?, bundle: Bundle) {
    if (callback == null) return
    runCatching {
      val out = Parcel.obtain()
      out.writeInterfaceToken(
        "com.tencent.qqmusic.third.api.contract.IQQMusicApiCallback"
      )
      out.writeInt(1)
      bundle.writeToParcel(out, 0)
      callback.transact(1, out, null, IBinder.FLAG_ONEWAY)
      out.recycle()
    }.onFailure { log("callback", "onReturn failed: ${it.message}") }
  }

  private fun argsToJson(args: Bundle?): String {
    val obj = JSONObject()
    if (args == null) return obj.toString()
    for (key in args.keySet()) {
      val value = runCatching { args.get(key) }.getOrNull()
      when (value) {
        null -> obj.put(key, JSONObject.NULL)
        is String -> obj.put(key, value)
        is Int -> obj.put(key, value)
        is Long -> obj.put(key, value)
        is Boolean -> obj.put(key, value)
        is Double -> obj.put(key, value)
        is Float -> obj.put(key, value)
        is Collection<*> -> obj.put(key, JSONArray(value))
        is Array<*> -> obj.put(key, JSONArray(value.toList()))
        else -> obj.put(key, value.toString())
      }
    }
    return obj.toString()
  }
}
