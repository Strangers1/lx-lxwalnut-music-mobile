package cn.kuwo.service.remote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Binder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Parcel
import android.os.SystemClock
import com.guichaguri.trackplayer.service.PlaybackStatus
import com.lxwalnut.music.mobile.carwith.CarWithBridge
import com.lxwalnut.music.mobile.carwith.CarWithDisplayMonitor
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Kuwo's exported "music box" endpoint.
 *
 * XiaoAi's car music plugin (VA_KwMusicPlayerV2 / KWCommonAPI) does not use
 * MediaSession for Kuwo: it binds the phone app's
 * cn.kuwo.player/cn.kuwo.service.remote.ProviderService with
 * cn.kuwo.kwmusicauto.action.STARTAPP, then drives it through the
 * cn.kuwo.player.sdk.IAutoSdkAidlInterface Binder (actions are Bundle based)
 * and/or the cn.kuwo.kwmusicauto.action.* service intents. Kuwo's own
 * implementation is disabled in the store APK until the app enables it, so a
 * normal install answers "not found" and the assistant aborts.
 *
 * This implementation accepts both paths and translates the incoming song
 * metadata into the app's existing playKeyword command. It also answers the
 * state queries the assistant polls, and mirrors Kuwo's event protocol so the
 * assistant can observe that playback started.
 *
 * The service deliberately runs in the main process: playKeyword has to reach
 * the same CarWithBridge / headless runtime as the rest of the car integration.
 */
class ProviderService : Service() {

  /**
   * Keep-alive contract: when nothing justifies the process any more,
   * KeepAliveService stops itself after three idle minutes and removes its own
   * notification. This service used to be left in foreground state forever -
   * `ensureForeground()` is called for every phone-side voice request and
   * nothing ever left it - so its ongoing 「车载语音点歌」 notification stayed in the
   * shade after the app had exited. Watch the same idle condition here and drop
   * the foreground state (which removes the notification) before stopping.
   */
  private val idleHandler = Handler(Looper.getMainLooper())
  private val idleCheck = object : Runnable {
    override fun run() {
      if (isIdleForExit()) {
        log("idle exit: remove foreground notification")
        stopForegroundCompat()
        listeners.clear()
        stopSelf()
        return
      }
      idleHandler.postDelayed(this, IDLE_CHECK_INTERVAL_MS)
    }
  }

  private data class Song(
    val name: String,
    val singer: String,
    val album: String,
    val rid: Long,
    val duration: Int,
  ) {
    fun toKuwoJson(): JSONObject = JSONObject().apply {
      put("rid", rid)
      put("name", name)
      put("singer", singer)
      put("album", album)
      put("artistid", 0)
      put("duration", duration)
      put("image", "")
      put("vip", false)
    }
  }

  private data class EventListener(val events: Set<String>, val binder: IBinder)

  private val handler = Handler(Looper.getMainLooper())
  private val listeners = CopyOnWriteArrayList<EventListener>()

  @Volatile private var lastSong: Song? = null
  @Volatile private var pendingSearchKeyword: String? = null
  @Volatile private var playMode = 1 // Kuwo: 0 single, 1 order, 2 circle, 3 random.
  @Volatile private var status = 4 // PlayProxy.Status: 1 playing, 3 pause, 4 stop.
  @Volatile private var lastPlayName = ""
  @Volatile private var lastPlayAt = 0L
  @Volatile private var transactCount = 0

  private val binder = object : Binder() {
    override fun onTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
      if (code == TX_INTERFACE) {
        reply?.writeString(DESCRIPTOR)
        return true
      }
      transactCount++
      log("transact code=$code size=${data.dataSize()} flags=$flags")
      if (transactCount <= MAX_HEX_TRANSACTS) logPayload(data)
      val token = runCatching { data.readString() }.getOrNull()
      data.setDataPosition(0)
      log("token=${token ?: ""}")
      return try {
        handleTransact(code, data, reply, flags)
      } catch (t: Throwable) {
        log("transact code=$code failed: ${t.message}")
        true
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    CarWithBridge.init(applicationContext)
    log("service onCreate")
    scheduleIdleCheck()
  }

  override fun onBind(intent: Intent?): IBinder? {
    log("service onBind ${describe(intent)}")
    scheduleIdleCheck()
    return binder
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    CarWithBridge.init(applicationContext)
    log("service onStartCommand ${describe(intent)}")
    if (intent != null) {
      ensureForeground()
      scheduleIdleCheck()
      runCatching { handleIntent(intent) }
        .onFailure { log("intent failed: ${it.message}") }
    }
    return START_NOT_STICKY
  }

  override fun onUnbind(intent: Intent?): Boolean {
    log("service onUnbind ${describe(intent)}")
    return super.onUnbind(intent)
  }

  override fun onDestroy() {
    log("service onDestroy")
    idleHandler.removeCallbacks(idleCheck)
    stopForegroundCompat()
    listeners.clear()
    super.onDestroy()
  }

  // ---- AIDL -------------------------------------------------------------

  private fun handleTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
    when (code) {
      TX_GET_PLAY_STATE -> {
        reply?.writeNoException()
        reply?.writeInt(status)
        return true
      }
      TX_IS_FAVORITE -> {
        reply?.writeNoException()
        reply?.writeInt(0)
        return true
      }
      TX_FAVORITE -> {
        reply?.writeNoException()
        return true
      }
      TX_PLAYLIST_JSON -> {
        reply?.writeNoException()
        reply?.writeString(null)
        return true
      }
      TX_CURRENT_MUSIC -> {
        reply?.writeNoException()
        reply?.writeInt(0)
        return true
      }
      TX_PLAY_MODE -> {
        reply?.writeNoException()
        reply?.writeInt(playMode)
        return true
      }
      TX_DURATION -> {
        reply?.writeNoException()
        reply?.writeInt(currentSong()?.duration ?: 0)
        return true
      }
      TX_WIFI_ONLY -> {
        reply?.writeNoException()
        reply?.writeInt(0)
        return true
      }
      TX_LIST_STATE -> {
        reply?.writeNoException()
        reply?.writeInt(0)
        return true
      }
      TX_UNREGISTER_EVENTS -> {
        val events = runCatching { data.createStringArrayList() }.getOrNull()
        val listener = runCatching { data.readStrongBinder() }.getOrNull()
        if (events != null && listener != null) unregisterListener(events, listener)
        reply?.writeNoException()
        return true
      }
      TX_REGISTER_EVENTS -> {
        val events = runCatching { data.createStringArrayList() }.getOrNull()
        val listener = runCatching { data.readStrongBinder() }.getOrNull()
        if (events != null && listener != null) registerListener(events, listener)
        reply?.writeNoException()
        return true
      }
      TX_EXECUTE -> {
        val action = runCatching { data.readString() }.getOrNull()
        val extras = readNullableBundle(data)
        log("action=${action ?: ""} extras=${describe(extras)}")
        val result = handleAction(action, extras)
        if (reply != null) {
          reply.writeNoException()
          if (result == null) {
            reply.writeInt(0)
          } else {
            reply.writeInt(1)
            result.writeToParcel(reply, 1)
          }
        }
        return true
      }
      TX_EXECUTE_ASYNC -> {
        val action = runCatching { data.readString() }.getOrNull()
        val extras = readNullableBundle(data)
        val callback = runCatching { data.readStrongBinder() }.getOrNull()
        log("async action=${action ?: ""} extras=${describe(extras)} callback=${callback != null}")
        val result = handleAction(action, extras)
        if (callback != null && result != null) notifyCallback(callback, result)
        // Kuwo's stub writes no reply for this oneway method; match it.
        return true
      }
      else -> return false
    }
  }

  private fun handleAction(action: String?, extras: Bundle?): Bundle {
    return when (action) {
      "ACTION_INIT" -> {
        log("ACTION_INIT")
        CarWithBridge.dispatchCommand("warmPlayer", Bundle())
        result(200)
      }
      "ACTION_SEARCH" -> {
        val keyword = extras?.getString("searchKeyword")?.trim().orEmpty()
        val type = extras?.getInt("searchType", 0) ?: 0
        log("ACTION_SEARCH type=$type keyword=$keyword")
        if (keyword.isEmpty()) {
          result(106, "搜索关键词为空")
        } else {
          // Only remember the query: a search must not change the reported
          // current song until the assistant actually starts playback.
          pendingSearchKeyword = keyword
          val song = Song(keyword, "", "", fakeRid(keyword), 0)
          val data = JSONObject().put("musicList", JSONArray().put(song.toKuwoJson()))
          result(200).apply {
            putInt("total", 1)
            putBoolean("hasMore", false)
            putString("data", data.toString())
          }
        }
      }
      "ACTION_FETCH_SONG_LIST" -> {
        log("ACTION_FETCH_SONG_LIST type=${extras?.getInt("listType", -1)}")
        result(101)
      }
      "ACTION_PLAY_BY_LIST_TYPE" -> {
        val listType = extras?.getInt("listType", 0) ?: 0
        val position = extras?.getInt("position", 0) ?: 0
        log("ACTION_PLAY_BY_LIST_TYPE type=$listType position=$position")
        val keyword = pendingSearchKeyword
        if (listType == 5 && !keyword.isNullOrBlank()) {
          playSong(Song(keyword, "", "", fakeRid(keyword), 0), "aidl-search")
        } else if (listType in 0..4) {
          // Queue based lists are owned by the phone UI; resuming is the only
          // meaningful translation for the projection flavour.
          command("resumeMusic")
          markPlaying(lastSong)
        }
        result(200)
      }
      "ACTION_PLAY" -> {
        log("ACTION_PLAY")
        command("resumeMusic")
        markPlaying(lastSong)
        result(200)
      }
      "ACTION_PAUSE" -> {
        log("ACTION_PAUSE")
        command("pauseMusic")
        setStatus(3)
        result(200)
      }
      "ACTION_SKIP_TO_NEXT" -> {
        log("ACTION_SKIP_TO_NEXT")
        command("skipToNext")
        result(200)
      }
      "ACTION_SKIP_TO_PREVIOUS" -> {
        log("ACTION_SKIP_TO_PREVIOUS")
        command("skipToPrevious")
        result(200)
      }
      "ACTION_SET_PLAY_MODE" -> {
        val requested = extras?.getInt("playMode", -1) ?: -1
        val kuwo = when (requested) {
          0 -> 1
          1 -> 3
          2 -> 0
          else -> playMode
        }
        val js = when (requested) {
          0 -> 0
          1 -> 2
          2 -> 1
          else -> null
        }
        playMode = kuwo
        log("ACTION_SET_PLAY_MODE requested=$requested kuwo=$kuwo js=$js")
        if (js != null) command("setPlayMode", Bundle().apply { putInt("playMode", js) })
        result(200)
      }
      "ACTION_GET_PLAY_MODE" -> result(200).apply { putInt("playMode", assistantPlayMode()) }
      "ACTION_GET_PLAY_STATUS" -> result(200).apply { putInt("playStatus", status) }
      "ACTION_GET_CURRENT_MUSIC" -> {
        val song = currentSong()
        if (song == null) {
          result(101)
        } else {
          result(200).apply {
            putString("music", song.toKuwoJson().toString())
            putInt("playMode", assistantPlayMode())
            putBoolean("currentProgress", false)
          }
        }
      }
      "ACTION_GET_CURRENT_PROGRESS" -> result(200).apply { putInt("currentProgress", 0) }
      "ACTION_GET_WHOLE_LYRIC" -> result(200).apply { putString("wholeLyric", "") }
      "ACTION_FAVORITE_STATUS" -> result(200).apply { putBoolean("currentProgress", false) }
      "ACTION_FAVORITE_MUSIC" -> result(200)
      else -> {
        log("unhandled action=${action ?: ""}")
        // Same fallback as the service intents: a request that plainly means
        // "open/show the app" has to surface the UI instead of answering 104
        // and leaving the card tap dead.
        if (OPEN_UI_ACTION_RE.containsMatchIn(action.orEmpty())) {
          log("aidl open player UI from $action")
          CarWithBridge.launchMainActivity()
          result(200)
        } else {
          result(104, "unknown action")
        }
      }
    }
  }

  private fun notifyCallback(callback: IBinder, bundle: Bundle) {
    val out = Parcel.obtain()
    val reply = Parcel.obtain()
    try {
      out.writeInterfaceToken(CALLBACK_DESCRIPTOR)
      out.writeInt(1)
      bundle.writeToParcel(out, 0)
      callback.transact(1, out, reply, 0)
      reply.readException()
    } catch (t: Throwable) {
      log("callback failed: ${t.message}")
    } finally {
      out.recycle()
      reply.recycle()
    }
  }

  // ---- service intents --------------------------------------------------

  private fun handleIntent(intent: Intent) {
    val action = intent.action ?: return
    when (action) {
      ACTION_START_APP -> {
        log("intent STARTAPP auto=${intent.bool("auto_play")} open=${intent.bool("open_player")}")
        if (intent.bool("auto_play")) CarWithBridge.dispatchCommand("warmPlayer", Bundle())
        // "open_player" is the app row ("LX-X Music >") inside XiaoAi's phone
        // music card: real Kuwo answers it by showing the player, so the tap
        // has to open MainActivity. Playback stays headless because a voice
        // play request carries auto_play (or a play/prefetch action) instead.
        if (intent.bool("open_player")) {
          log("intent STARTAPP open player UI")
          CarWithBridge.launchMainActivity()
        }
      }
      ACTION_SEARCH_MUSIC -> {
        val song = songFromIntent(intent)
        log("intent SEARCH_MUSIC name=${song.name} singer=${song.singer}")
        if (song.name.isNotBlank()) playSong(song, "intent-search")
      }
      ACTION_PLAY_MUSIC -> {
        val song = songFromIntent(intent)
        log("intent PLAY_MUSIC name=${song.name} singer=${song.singer} rid=${song.rid}")
        if (song.name.isNotBlank()) playSong(song, "intent-play")
      }
      ACTION_PREFETCH_MUSIC -> {
        val song = songFromIntent(intent)
        log("intent PREFETCH_MUSIC name=${song.name} singer=${song.singer} (warm only)")
        // Prefetch must not start audible playback ahead of the play command.
        lastSong = song
        CarWithBridge.dispatchCommand("warmPlayer", Bundle())
      }
      ACTION_PLAY_INSERT_MUSIC, ACTION_PLAY_ALL_MUSIC -> {
        val song = songFromList(intent)
        log("intent $action name=${song?.name ?: ""} singer=${song?.singer ?: ""}")
        if (song != null) playSong(song, "intent-list")
      }
      ACTION_PLAY_COMMON_MUSIC_LIST -> {
        val type = intent.intExtra("common_music_type")
        log("intent PLAY_COMMON_MUSIC_LIST type=$type")
        // Favourites/local/recent are phone-side lists; play the current queue.
        command("resumeMusic")
        markPlaying(lastSong)
      }
      ACTION_PLAY_RADIO -> {
        val name = intent.str("radioName")
        log("intent PLAY_RADIO name=$name cid=${intent.intExtra("radioCid")}")
      }
      ACTION_MEDIA_BUTTON -> handleMediaButton(intent.str("EXTRA"))
      ACTION_SETTING -> log(
        "intent SETTING type=${intent.str("settingType")} value=${intent.bool("settingBoolean")}"
      )
      ACTION_EXIT_APP -> log("intent EXITAPP")
      ACTION_FAV_MUSIC -> log("intent FAV_MUSIC")
      else -> {
        log("intent unhandled $action")
        // A few assistant builds ask the music box to reveal itself with an
        // action outside the documented set. Anything that plainly means
        // "open/show the app" should still surface the UI instead of dying
        // silently; everything else stays unhandled.
        if (OPEN_UI_ACTION_RE.containsMatchIn(action)) {
          log("intent open player UI from $action")
          CarWithBridge.launchMainActivity()
        }
      }
    }
  }

  private fun handleMediaButton(extra: String?) {
    log("media button extra=$extra")
    when (extra) {
      "MEDIA_PLAY" -> {
        command("resumeMusic")
        markPlaying(lastSong)
      }
      "MEDIA_PAUSE" -> {
        command("pauseMusic")
        setStatus(3)
      }
      "MEDIA_PLAY_PAUSE" -> {
        command("togglePlay")
        setStatus(if (status == 1) 3 else 1)
      }
      "MEDIA_NEXT" -> command("skipToNext")
      "MEDIA_PRE" -> command("skipToPrevious")
      "MEDIA_ORDER", "MEDIA_CIRCLE" -> {
        playMode = 1
        command("setPlayMode", Bundle().apply { putInt("playMode", 0) })
      }
      "MEDIA_ONE" -> {
        playMode = 0
        command("setPlayMode", Bundle().apply { putInt("playMode", 1) })
      }
      "MEDIA_RANDOM" -> {
        playMode = 3
        command("setPlayMode", Bundle().apply { putInt("playMode", 2) })
      }
    }
  }

  private fun songFromIntent(intent: Intent): Song {
    val name = intent.str("name").orEmpty()
    val singer = intent.str("singer").orEmpty()
    val album = intent.str("album").orEmpty()
    val rid = intent.longExtra("rid").takeIf { it > 0 } ?: fakeRid("$name$singer")
    return Song(name, singer, album, rid, 0)
  }

  private fun songFromList(intent: Intent): Song? {
    val raw = intent.str("music_all_list_key") ?: return null
    val index = intent.intExtra("music_index_key")
    return runCatching {
      val array = JSONArray(raw)
      if (array.length() == 0) return null
      val at = if (index in 0 until array.length()) index else 0
      val obj = array.optJSONObject(at) ?: return null
      val name = obj.optString("name")
      if (name.isBlank()) return null
      Song(
        name = name,
        singer = obj.optString("singer"),
        album = obj.optString("album"),
        rid = obj.optLong("rid").takeIf { it > 0 } ?: fakeRid(name),
        duration = 0,
      )
    }.getOrNull()
  }

  // ---- playback ---------------------------------------------------------

  private fun playSong(song: Song, source: String) {
    val name = song.name.trim()
    if (name.isEmpty()) return
    val now = SystemClock.elapsedRealtime()
    if (name == lastPlayName && now - lastPlayAt < DUPLICATE_WINDOW_MS) {
      log("skip duplicate \"$name\"")
      return
    }
    lastPlayName = name
    lastPlayAt = now
    lastSong = song
    pendingSearchKeyword = song.name
    // The intent path carries the singer; adding it disambiguates common song
    // titles without breaking the search (the JS matcher checks title tokens).
    val keyword = if (song.singer.isNotBlank()) "${song.singer} ${song.name}" else song.name
    log("play \"$name\" singer=\"${song.singer}\" from=$source keyword=\"$keyword\"")
    CarWithBridge.dispatchCommand("playKeyword", Bundle().apply { putString("keyword", keyword) })
    markPlaying(song)
  }

  private fun markPlaying(song: Song?) {
    setStatus(1)
    handler.postDelayed({
      if (status != 1) return@postDelayed
      pushEvent("EVENT_PLAY_STATUS_CHANGED", statusBundle(1))
      val target = song ?: lastSong
      if (target != null) pushEvent("EVENT_PLAY_MUSIC_CHANGED", musicBundle(target))
    }, EVENT_DELAY_MS)
  }

  private fun setStatus(value: Int) {
    status = value
    pushEvent("EVENT_PLAY_STATUS_CHANGED", statusBundle(value))
  }

  private fun statusBundle(value: Int): Bundle = Bundle().apply {
    putInt("code", 200)
    putInt("playStatus", value)
  }

  private fun musicBundle(song: Song): Bundle = Bundle().apply {
    putInt("code", 200)
    putString("music", song.toKuwoJson().toString())
    putInt("playMode", assistantPlayMode())
    putBoolean("currentProgress", false)
  }

  /** Native asks JS, but the current song may already be on disk. */
  private fun currentSong(): Song? {
    lastSong?.let { return it }
    val obj = runCatching { CarWithBridge.readCurrent() }.getOrNull() ?: return null
    val title = obj.optString("title")
    if (title.isBlank()) return null
    val singer = obj.optJSONObject("singer")?.optString("title").orEmpty()
    val album = obj.optJSONObject("album")?.optString("title").orEmpty()
    return Song(title, singer, album, fakeRid("$title$singer"), obj.optInt("duration", 0))
  }

  private fun assistantPlayMode(): Int = when (playMode) {
    0 -> 2
    1, 2 -> 0
    3 -> 1
    else -> -1
  }

  // ---- Kuwo event listeners --------------------------------------------

  private fun registerListener(events: List<String>, listener: IBinder) {
    val added = events.filter { it.isNotBlank() }.toSet()
    // Clients may register event groups in several calls with the same
    // listener binder; union instead of replacing the earlier groups.
    val existing = listeners.firstOrNull { it.binder === listener }
    if (existing != null) listeners.remove(existing)
    val merged = existing?.events.orEmpty() + added
    listeners.add(EventListener(merged, listener))
    log("event register ${added.joinToString(",")} total=${listeners.size}")
  }

  private fun unregisterListener(events: List<String>, listener: IBinder) {
    listeners.removeAll { it.binder === listener }
    log("event unregister ${events.joinToString(",")} total=${listeners.size}")
  }

  private fun pushEvent(name: String, bundle: Bundle) {
    listeners.removeAll { !it.binder.isBinderAlive }
    val targets = listeners.filter { name in it.events }
    if (targets.isEmpty()) return
    for (listener in targets) {
      val out = Parcel.obtain()
      val reply = Parcel.obtain()
      try {
        out.writeInterfaceToken(LISTENER_DESCRIPTOR)
        out.writeString(name)
        out.writeInt(1)
        bundle.writeToParcel(out, 0)
        listener.binder.transact(1, out, reply, 0)
        reply.readException()
      } catch (t: Throwable) {
        log("event $name failed: ${t.message}")
      } finally {
        out.recycle()
        reply.recycle()
      }
    }
    log("event $name sent=${targets.size}")
  }

  // ---- helpers ----------------------------------------------------------

  private fun command(name: String, args: Bundle = Bundle()) {
    CarWithBridge.dispatchCommand(name, args)
  }

  private fun result(code: Int, message: String? = null): Bundle = Bundle().apply {
    putInt("code", code)
    if (message != null) putString("message", message)
  }

  private fun readNullableBundle(data: Parcel): Bundle? =
    if (data.readInt() != 0) Bundle.CREATOR.createFromParcel(data) else null

  private fun logPayload(data: Parcel) {
    val size = data.dataSize()
    val bytes = runCatching { data.marshall() }.getOrNull()
    if (bytes == null || bytes.isEmpty()) {
      log("payload size=$size")
      return
    }
    val limit = minOf(bytes.size, MAX_HEX_BYTES)
    val hex = buildString(limit * 2) {
      for (i in 0 until limit) {
        val value = bytes[i].toInt() and 0xFF
        append(HEX[value ushr 4])
        append(HEX[value and 0x0F])
      }
    }
    log("payload size=$size hex=$hex")
  }

  private fun fakeRid(seed: String): Long {
    if (seed.isEmpty()) return 0L
    val hash = seed.hashCode().toLong()
    return (if (hash < 0) -hash else hash) + 1_000_000L
  }

  private fun describe(intent: Intent?): String {
    if (intent == null) return "intent=null"
    val extras = runCatching { intent.extras }.getOrNull()
    return "action=${intent.action} comp=${intent.component} keys=${extras?.keySet()?.joinToString(",") ?: ""}"
  }

  private fun describe(bundle: Bundle?): String {
    if (bundle == null) return "null"
    return bundle.keySet().joinToString(",") { key ->
      val value = runCatching { bundle.get(key) }.getOrNull()
      if (value is String && value.length > 80) "$key=${value.take(80)}…" else "$key=$value"
    }
  }

  private fun Intent.str(key: String): String? =
    runCatching { getStringExtra(key) }.getOrNull()?.takeIf { it.isNotBlank() }

  private fun Intent.intExtra(key: String): Int =
    runCatching { getIntExtra(key, 0) }.getOrDefault(0)

  private fun Intent.longExtra(key: String): Long =
    runCatching { getLongExtra(key, 0L) }.getOrDefault(0L)

  private fun Intent.bool(key: String): Boolean =
    runCatching {
      // Some assistant builds put the flag in as a String or Int instead of a
      // boolean, which would silently drop the app-row tap.
      when (val value = extras?.get(key)) {
        is Boolean -> value
        is String -> value.equals("true", ignoreCase = true) || value == "1"
        is Number -> value.toInt() != 0
        else -> getBooleanExtra(key, false)
      }
    }.getOrDefault(false)

  private fun ensureForeground() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val manager = getSystemService(NotificationManager::class.java)
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
          manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "车载语音点歌", NotificationManager.IMPORTANCE_LOW)
          )
        }
      }
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(this, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(this)
      }
      val notification = builder
        .setSmallIcon(android.R.drawable.ic_media_play)
        .setContentTitle("LX-X Music")
        .setContentText("车载语音点歌")
        .setOngoing(true)
        .build()
      startForeground(FOREGROUND_ID, notification)
    } catch (t: Throwable) {
      log("foreground failed: ${t.message}")
    }
  }

  /** Re-arm the idle watcher; it re-schedules itself while the service lives. */
  private fun scheduleIdleCheck() {
    idleHandler.removeCallbacks(idleCheck)
    idleHandler.postDelayed(idleCheck, IDLE_CHECK_INTERVAL_MS)
  }

  /**
   * Exactly the condition KeepAliveService uses to give up, so both services
   * stop at the same minute instead of leaving this one pinned in foreground.
   */
  private fun isIdleForExit(): Boolean {
    val carDisplay = CarWithDisplayMonitor.isCarDisplayPresent()
    val foreground = CarWithBridge.isAppForeground()
    val playing = PlaybackStatus.playing
    if (carDisplay || foreground || playing || CarWithBridge.isHeadlessBooting()) {
      CarWithBridge.touch()
      return false
    }
    val idle = CarWithBridge.lastActivityElapsedMs()
    if (idle < IDLE_TIMEOUT_MS) return false
    log("idle ${idle / 1000}s car=$carDisplay fg=$foreground playing=$playing")
    return true
  }

  /** Leaving foreground state is what actually removes the ongoing notification. */
  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= 24) {
      runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
    } else {
      @Suppress("DEPRECATION")
      runCatching { stopForeground(true) }
    }
    runCatching {
      getSystemService(NotificationManager::class.java).cancel(FOREGROUND_ID)
    }
  }

  private fun log(message: String) {
    CarWithBridge.log("kwService", message)
  }

  private companion object {
    const val DESCRIPTOR = "cn.kuwo.player.sdk.IAutoSdkAidlInterface"
    const val CALLBACK_DESCRIPTOR = "cn.kuwo.player.sdk.IAutoAidlCallback"
    const val LISTENER_DESCRIPTOR = "cn.kuwo.player.sdk.IAutoAidlEventListener"

    const val TX_INTERFACE = 1598968902
    const val TX_GET_PLAY_STATE = 1
    const val TX_IS_FAVORITE = 2
    const val TX_FAVORITE = 3
    const val TX_PLAYLIST_JSON = 4
    const val TX_CURRENT_MUSIC = 5
    const val TX_PLAY_MODE = 6
    const val TX_DURATION = 7
    const val TX_WIFI_ONLY = 8
    const val TX_LIST_STATE = 9
    const val TX_UNREGISTER_EVENTS = 10
    const val TX_REGISTER_EVENTS = 11
    const val TX_EXECUTE = 12
    const val TX_EXECUTE_ASYNC = 13

    const val ACTION_START_APP = "cn.kuwo.kwmusicauto.action.STARTAPP"
    const val ACTION_SEARCH_MUSIC = "cn.kuwo.kwmusicauto.action.SEARCH_MUSIC"
    const val ACTION_PLAY_MUSIC = "cn.kuwo.kwmusicauto.action.PLAY_MUSIC"
    const val ACTION_PREFETCH_MUSIC = "cn.kuwo.kwmusicauto.action.PREFETCH_MUSIC"
    const val ACTION_PLAY_INSERT_MUSIC = "cn.kuwo.kwmusicauto.action.PLAY_INSERT_MUSIC"
    const val ACTION_PLAY_ALL_MUSIC = "cn.kuwo.kwmusicauto.action.PLAY_ALL_MUSIC"
    const val ACTION_PLAY_COMMON_MUSIC_LIST = "cn.kuwo.kwmusicauto.action.PLAY_COMMON_MUSIC_LIST"
    const val ACTION_PLAY_RADIO = "cn.kuwo.kwmusicauto.action.PLAY_RADIO"
    const val ACTION_MEDIA_BUTTON = "cn.kuwo.kwmusicauto.action.MEDIA_BUTTON"
    const val ACTION_SETTING = "cn.kuwo.kwmusicauto.action.SETTING"
    const val ACTION_EXIT_APP = "cn.kuwo.kwmusicauto.action.EXITAPP"
    const val ACTION_FAV_MUSIC = "cn.kuwo.kwmusicauto.action.FAV_MUSIC"

    /** Undocumented service actions that clearly mean "reveal the app". */
    val OPEN_UI_ACTION_RE = Regex("open|show", RegexOption.IGNORE_CASE)

    const val DUPLICATE_WINDOW_MS = 10_000L
    const val EVENT_DELAY_MS = 900L
    const val IDLE_TIMEOUT_MS = 3 * 60_000L
    const val IDLE_CHECK_INTERVAL_MS = 60_000L
    const val MAX_HEX_TRANSACTS = 80
    const val MAX_HEX_BYTES = 1024
    const val CHANNEL_ID = "carwith_kw_provider"
    const val FOREGROUND_ID = 0x4B57
    const val HEX = "0123456789abcdef"
  }
}
