package com.lxwalnut.music.mobile.carwith

import android.content.Context
import android.os.Binder
import android.os.Bundle
import android.os.IBinder
import android.os.Parcel
import org.json.JSONArray

/**
 * Hand-written implementation of the QQ Music third-party API Binder.
 *
 * Callers bind with
 *   Intent("com.tencent.qqmusic.third.api.QQMusicApiService").setPackage("com.tencent.qqmusic")
 * and expect:
 *   transaction 1 execute(String cmd, Bundle args) -> Bundle
 *   transaction 2 executeAsync(String cmd, Bundle args, IQQMusicApiCallback)
 *   transaction 3 registerEventListener(List<String>, IQQMusicApiEventListener)
 *   transaction 4 unregisterEventListener(List<String>, IQQMusicApiEventListener)
 *
 * Browsing is answered from the JS snapshot. Playback commands are forwarded
 * to JS; when JS is not running, native leaves a pending command for the UI
 * to consume after launch.
 */
class QQApiBinder(private val context: Context) : Binder() {
  private fun handleCommand(cmd: String, args: Bundle?): Bundle {
    CarWithBridge.touch()
    CarWithBridge.log("cmd", "$cmd ${describe(args)} from=${callerPackage()}")
    return when (cmd) {
      CMD_FOLDER_LIST, CMD_USER_FOLDER_LIST -> {
        val folderId = folderIdOf(args)
        val folderType = folderTypeOf(args, 0)
        // execute() cannot park a reply, but waking the runtime here means the
        // next request is answered from a complete snapshot.
        if (!CarWithSnapshot.hasFolders(folderId, folderType)) {
          CarWithBridge.wakeForBrowsing()
        }
        val (items, more) = CarWithSnapshot.folders(folderId, folderType, pageOf(args))
        reply(items, more)
      }
      CMD_SONG_LIST, CMD_USER_SONG_LIST -> {
        val folderId = folderIdOf(args)
        val folderType = folderTypeOf(args, -1)
        if (!CarWithSnapshot.hasSongs(folderId, folderType)) {
          CarWithBridge.wakeForBrowsing()
        }
        val (items, more) = CarWithSnapshot.songs(folderId, folderType, pageOf(args))
        reply(items, more)
      }
      CMD_PLAY_LIST -> {
        val (items, more) = CarWithSnapshot.queue(pageOf(args))
        reply(items, more)
      }
      CMD_CURRENT_SONG -> {
        val song = CarWithSnapshot.current()
        if (song == null) errorCode(ERR_UNKNOWN) else ok(song.toString())
      }
      CMD_PLAY_SONG_ID, CMD_PLAY_SONG_ID_AT_INDEX,
      CMD_PLAY_SONG_MID, CMD_PLAY_SONG_MID_AT_INDEX,
      CMD_PLAY_SONG_LOCAL_PATH -> {
        CarWithBridge.dispatchCommand(cmd, args)
        ok(EMPTY_LIST)
      }
      CMD_GET_PLAY_MODE -> playModeReply()
      CMD_SET_PLAY_MODE -> {
        // Persist immediately: the car usually calls getPlayMode right after
        // tapping 播放顺序, before the JS setting change round-trips.
        applyPlayMode(playModeArg(args))
        CarWithBridge.dispatchCommand(cmd, args)
        ok(EMPTY_LIST)
      }
      CMD_SET_PLAY_MODE_WITH_RET -> {
        val mode = applyPlayMode(playModeArg(args))
        CarWithBridge.dispatchCommand(cmd, args)
        intReply(mode)
      }
      CMD_GET_FAVOURITE_FOLDER_ID, CMD_GET_FAVOURITE_FOLDER_ID_US -> ok(FAVOURITE_FOLDER_ID)
      CMD_ADD_FAVOURITE, CMD_ADD_FAVOURITE_US,
      CMD_ADD_LOCAL_FAVOURITE, CMD_ADD_LOCAL_FAVOURITE_US -> {
        updateFavouriteCache(true, args)
        CarWithBridge.dispatchCommand(cmd, args)
        ack()
      }
      CMD_REMOVE_FAVOURITE, CMD_REMOVE_FAVOURITE_US,
      CMD_REMOVE_LOCAL_FAVOURITE, CMD_REMOVE_LOCAL_FAVOURITE_US -> {
        updateFavouriteCache(false, args)
        CarWithBridge.dispatchCommand(cmd, args)
        ack()
      }
      CMD_IS_FAVOURITE_MID, CMD_IS_FAVOURITE_MID_US -> favouriteMidReply(args)
      CMD_IS_FAVOURITE_LOCAL, CMD_IS_FAVOURITE_LOCAL_US -> favouritePathReply(args)
      CMD_PLAY_FOLDER -> {
        CarWithBridge.dispatchCommand(cmd, args)
        ok(EMPTY_LIST)
      }
      CMD_PLAY_MUSIC, CMD_RESUME_MUSIC,
      CMD_PAUSE_MUSIC, CMD_STOP_MUSIC,
      CMD_SKIP_NEXT, CMD_SKIP_PREV -> {
        CarWithBridge.dispatchCommand(cmd, args)
        ok(EMPTY_LIST)
      }
      CMD_REQUEST_AUTH -> authReply(args)
      CMD_HI -> ack()
      else -> {
        if (!handleUnknown(cmd, args)) {
          CarWithBridge.log("unhandled", "$cmd ${describe(args)}")
        }
        ok(EMPTY_LIST)
      }
    }
  }

  /**
   * The third-party API is not fully documented and assistants ship newer
   * command names over time. Recognize the obvious search/play variants so a
   * voice request is not acknowledged and then silently dropped.
   */
  private fun handleUnknown(cmd: String, args: Bundle?): Boolean {
    val lowered = cmd.lowercase()
    val isSearch = lowered.contains("search") || lowered.contains("keyword")
    val isPlay = lowered.startsWith("play") ||
      lowered.contains("playsong") ||
      lowered.contains("playmusic")
    if (!isSearch && !isPlay) return false

    // "播放周杰伦" variants carry a singer name, not a song keyword.
    if (lowered.contains("singer") || lowered.contains("artist")) {
      val name = firstString(
        args,
        "singer",
        "singerName",
        "singer_name",
        "artist",
        "artistName",
        "artist_name",
        "name",
        "keyword",
        "query",
        "w",
      )
      if (name != null) {
        CarWithBridge.log("fallback", "$cmd -> playArtist \"$name\"")
        CarWithBridge.dispatchCommand(
          "playArtist",
          Bundle().apply { putString("keyword", name) }
        )
        return true
      }
    }

    val keyword = firstString(
      args,
      "keyword",
      "query",
      "searchKey",
      "search_key",
      "key",
      "songName",
      "name",
      "w",
      "text",
    )
    val ref = firstString(args, "songMid", "songmid", "mid", "songId", "songid", "id")
    when {
      keyword != null -> {
        CarWithBridge.log("fallback", "$cmd -> playKeyword \"$keyword\"")
        CarWithBridge.dispatchCommand(
          "playKeyword",
          Bundle().apply { putString("keyword", keyword) }
        )
      }
      isPlay && ref != null -> {
        val useMid = lowered.contains("mid")
        val mapped = if (useMid) "playSongMid" else "playSongId"
        CarWithBridge.log("fallback", "$cmd -> $mapped $ref")
        CarWithBridge.dispatchCommand(
          mapped,
          Bundle().apply { putString(if (useMid) "songMid" else "songId", ref) }
        )
      }
      else -> return false
    }
    return true
  }

  private fun firstString(args: Bundle?, vararg keys: String): String? {
    if (args == null) return null
    for (key in keys) {
      val value = runCatching { args.get(key) }.getOrNull()
      if (value is String && value.isNotBlank()) return value.trim()
      if (value is Number) return value.toString()
    }
    return null
  }

  override fun onTransact(code: Int, data: Parcel, replyTo: Parcel?, flags: Int): Boolean {
    if (code == TX_EXECUTE) {
      data.enforceInterface(DESCRIPTOR)
      val cmd = data.readString().orEmpty()
      val args = if (data.readInt() != 0) Bundle.CREATOR.createFromParcel(data) else null
      replyTo?.writeNoException()
      writeBundle(replyTo, handleCommand(cmd, args))
      return true
    }
    if (code == TX_EXECUTE_ASYNC) {
      data.enforceInterface(DESCRIPTOR)
      val cmd = data.readString().orEmpty()
      val args = if (data.readInt() != 0) Bundle.CREATOR.createFromParcel(data) else null
      val callback = data.readStrongBinder()
      if (deferIfNeeded(cmd, args, callback)) {
        replyTo?.writeNoException()
        return true
      }
      val result = handleCommand(cmd, args)
      replyTo?.writeNoException()
      CarWithBridge.sendReturn(callback, result)
      return true
    }
    if (code == TX_REGISTER || code == TX_UNREGISTER) {
      data.enforceInterface(DESCRIPTOR)
      val events = data.createStringArrayList()
      val listener = data.readStrongBinder()
      if (code == TX_REGISTER) {
        CarWithBridge.addEventListener(listener, events)
      } else {
        CarWithBridge.removeEventListener(listener)
      }
      CarWithBridge.log(
        "event",
        (if (code == TX_REGISTER) "register" else "unregister") +
          " events=$events listener=${if (listener == null) "null" else "set"}"
      )
      replyTo?.writeNoException()
      writeBundle(replyTo, Bundle().apply { putInt(KEY_CODE, CODE_OK) })
      return true
    }
    return super.onTransact(code, data, replyTo, flags)
  }

  /**
   * Browsing has to work before JS exists. If the snapshot cannot answer a
   * folder/song request, park the callback (CarWith does not time out
   * executeAsync), wake the headless runtime and let JS write the missing
   * part before the reply is sent.
   */
  private fun deferIfNeeded(cmd: String, args: Bundle?, callback: IBinder?): Boolean {
    if (callback == null) return false
    val isFolder = cmd == CMD_FOLDER_LIST || cmd == CMD_USER_FOLDER_LIST
    val isSongs = cmd == CMD_SONG_LIST || cmd == CMD_USER_SONG_LIST
    if (!isFolder && !isSongs) return false
    val page = pageOf(args)
    // Paging beyond the first page is answered from the snapshot: if page 0
    // was available the rest is too, and if it was not the earlier request is
    // already parked.
    if (page != 0) return false
    val folderId = folderIdOf(args)
    val folderType = folderTypeOf(args, if (isFolder) 0 else -1)
    val loaded = if (isFolder) {
      CarWithSnapshot.hasFolders(folderId, folderType)
    } else {
      CarWithSnapshot.hasSongs(folderId, folderType)
    }
    if (loaded) return false
    // A container has no song list of its own; parking would only delay an
    // empty answer.
    if (isSongs && CarWithSnapshot.isContainer(folderId)) return false
    return CarWithBridge.deferReply(
      if (isFolder) "folder" else "songs",
      folderId,
      folderType,
      page,
      callback
    )
  }

  /**
   * The third-party contract is not documented and different CarWith builds
   * name the browse arguments differently. Accept the common aliases instead
   * of treating a request as root/dirless and answering empty.
   */
  private fun folderIdOf(args: Bundle?): String {
    if (args == null) return ""
    val direct = runCatching { args.get(KEY_FOLDER_ID) }.getOrNull()
    if (direct is String && direct.isNotEmpty()) return direct
    return firstString(args, "parentId", "parent_id", "folder_id", "dirId", "dirid", "id")
      ?: ""
  }

  private fun folderTypeOf(args: Bundle?, default: Int): Int {
    if (args == null) return default
    for (key in arrayOf(KEY_FOLDER_TYPE, "folder_type", "type")) {
      val value = runCatching { args.get(key) }.getOrNull() ?: continue
      when (value) {
        is Int -> return value
        is Long -> return value.toInt()
        is Number -> return value.toInt()
        is String -> value.toIntOrNull()?.let { return it }
      }
    }
    return default
  }

  private fun pageOf(args: Bundle?): Int {
    if (args == null) return 0
    for (key in arrayOf(KEY_PAGE, "pageIndex", "page_index", "pageNum", "page_num")) {
      val value = runCatching { args.get(key) }.getOrNull() ?: continue
      when (value) {
        is Int -> return value.coerceAtLeast(0)
        is Long -> return value.toInt().coerceAtLeast(0)
        is Number -> return value.toInt().coerceAtLeast(0)
        is String -> value.toIntOrNull()?.let { return it.coerceAtLeast(0) }
      }
    }
    return 0
  }

  // ---- play mode ---------------------------------------------------------

  private fun playModeArg(args: Bundle?): Int? {
    if (args == null) return null
    for (key in arrayOf(KEY_PLAY_MODE, "mode", "play_mode")) {
      val value = runCatching { args.get(key) }.getOrNull() ?: continue
      val mode = when (value) {
        is Int -> value
        is Long -> value.toInt()
        is Number -> value.toInt()
        is String -> value.toIntOrNull()
        else -> null
      } ?: continue
      return if (mode in 0..2) mode else null
    }
    return null
  }

  /** Keep native state in sync so getPlayMode answers without waiting for JS. */
  private fun applyPlayMode(mode: Int?): Int {
    if (mode != null) {
      CarWithBridge.writePlayMode(mode)
      CarWithBridge.pushEvent(
        PLAY_MODE_EVENT,
        Bundle().apply { putInt(KEY_PLAY_MODE, mode) }
      )
    }
    return CarWithBridge.readPlayMode()
  }

  private fun playModeReply(): Bundle = intReply(CarWithBridge.readPlayMode())

  private fun intReply(value: Int): Bundle = Bundle().apply {
    putInt(KEY_CODE, CODE_OK)
    putInt(KEY_DATA, value)
    putInt(KEY_PLAY_MODE, value)
  }

  // ---- favourites --------------------------------------------------------

  private fun stringList(args: Bundle?, vararg keys: String): List<String> {
    if (args == null) return emptyList()
    for (key in keys) {
      val value = runCatching { args.get(key) }.getOrNull() ?: continue
      when (value) {
        is Collection<*> -> return value.mapNotNull {
          it?.toString()?.trim()?.takeIf { text -> text.isNotEmpty() }
        }
        is Array<*> -> return value.mapNotNull {
          it?.toString()?.trim()?.takeIf { text -> text.isNotEmpty() }
        }
        is String -> {
          val text = value.trim()
          if (text.isEmpty()) continue
          if (text.startsWith("[")) {
            val parsed = runCatching { JSONArray(text) }.getOrNull()
            if (parsed != null) {
              return (0 until parsed.length()).mapNotNull {
                parsed.optString(it).trim().takeIf { item -> item.isNotEmpty() }
              }
            }
          }
          return listOf(text)
        }
      }
    }
    return emptyList()
  }

  private fun updateFavouriteCache(add: Boolean, args: Bundle?) {
    val refs = stringList(
      args,
      "midList",
      "songMidList",
      "mids",
      "songMids",
      "idList",
      "songIds",
      "ids",
      "songMid",
      "songId",
      "mid",
      "id",
    )
    val paths = stringList(
      args,
      "localPathList",
      "localPaths",
      "pathList",
      "paths",
      "localPath",
      "path",
      "filePath",
    )
    CarWithBridge.updateFavoriteCache(add, refs, paths)
  }

  private fun favouriteMidReply(args: Bundle?): Bundle {
    val mids = stringList(args, "midList", "songMidList", "mids", "songMids")
      .ifEmpty { stringList(args, "songMid", "mid") }
    val ids = stringList(args, "idList", "songIds", "ids")
      .ifEmpty { stringList(args, "songId", "id") }
    val tokens = CarWithBridge.favoriteTokens()
    val size = maxOf(mids.size, ids.size)
    val result = BooleanArray(size)
    for (i in 0 until size) {
      val mid = mids.getOrNull(i)
      val id = ids.getOrNull(i)
      result[i] = listOfNotNull(mid, id).any { it.isNotEmpty() && tokens.contains(it) }
    }
    return boolArrayReply(result)
  }

  private fun favouritePathReply(args: Bundle?): Bundle {
    val paths = stringList(
      args,
      "localPathList",
      "localPaths",
      "pathList",
      "paths",
      "localPath",
      "path",
      "filePath",
    )
    val known = CarWithBridge.favoritePaths()
    val tokens = CarWithBridge.favoriteTokens()
    val result = BooleanArray(paths.size)
    for (i in paths.indices) {
      val path = paths[i]
      val normalized = normalizePath(path)
      result[i] = known.contains(path) ||
        known.contains(normalized) ||
        tokens.contains(path) ||
        tokens.contains(normalized)
    }
    return boolArrayReply(result)
  }

  private fun boolArrayReply(values: BooleanArray): Bundle = Bundle().apply {
    putInt(KEY_CODE, CODE_OK)
    putBooleanArray(KEY_DATA, values)
  }

  private fun normalizePath(value: String): String {
    var text = value.trim()
    if (text.startsWith("file://", ignoreCase = true)) text = text.substring(7)
    return runCatching { java.net.URLDecoder.decode(text, "UTF-8") }.getOrDefault(text)
  }

  private fun reply(data: JSONArray, hasMore: Boolean = false): Bundle = Bundle().apply {
    putInt(KEY_CODE, CODE_OK)
    putString(KEY_DATA, data.toString())
    putBoolean(KEY_HAS_MORE, hasMore)
  }

  private fun ok(data: String): Bundle = Bundle().apply {
    putInt(KEY_CODE, CODE_OK)
    putString(KEY_DATA, data)
    putBoolean(KEY_HAS_MORE, false)
  }

  private fun ack(): Bundle = Bundle().apply { putInt(KEY_CODE, CODE_OK) }

  private fun authReply(args: Bundle?): Bundle = Bundle().apply {
    putInt(KEY_CODE, CODE_OK)
    val echoed = args?.getString(KEY_ENCRYPT_STRING)
    if (echoed != null) putString(KEY_ENCRYPT_STRING, echoed)
    CarWithBridge.log("auth", "requestAuth echo=${echoed?.length ?: 0}B")
  }

  private fun errorCode(code: Int): Bundle = Bundle().apply {
    putInt(KEY_CODE, code)
    putString(KEY_ERROR, "lxwalnut")
  }

  private fun writeBundle(replyTo: Parcel?, bundle: Bundle?) {
    if (replyTo == null) return
    if (bundle == null) {
      replyTo.writeInt(0)
      return
    }
    replyTo.writeInt(1)
    bundle.writeToParcel(replyTo, 0)
  }

  private fun callerPackage(): String = runCatching {
    val uid = Binder.getCallingUid()
    context.packageManager.getPackagesForUid(uid)?.joinToString("|")?.takeIf { it.isNotEmpty() }
      ?: "uid=$uid"
  }.getOrDefault("uid=?")

  private fun describe(args: Bundle?): String {
    if (args == null) return "-"
    return buildString {
      for (key in args.keySet().sorted()) {
        val value = runCatching { args.get(key) }.getOrNull()
        val text = when (value) {
          is Collection<*> -> "size=${value.size} first=${value.firstOrNull()}"
          else -> value?.toString()?.take(80)
        }
        append(key).append('=').append(text).append(' ')
      }
    }.trim()
  }

  companion object {
    private const val DESCRIPTOR = "com.tencent.qqmusic.third.api.contract.IQQMusicApi"

    private const val TX_EXECUTE = 1
    private const val TX_EXECUTE_ASYNC = 2
    private const val TX_REGISTER = 3
    private const val TX_UNREGISTER = 4

    private const val KEY_CODE = "code"
    private const val KEY_DATA = "data"
    private const val KEY_HAS_MORE = "hasMore"
    private const val KEY_ERROR = "error"
    private const val KEY_FOLDER_ID = "folderId"
    private const val KEY_FOLDER_TYPE = "folderType"
    private const val KEY_PAGE = "page"
    private const val KEY_ENCRYPT_STRING = "encryptString"
    private const val KEY_PLAY_MODE = "playMode"
    private const val PLAY_MODE_EVENT = "API_EVENT_PLAY_MODE_CHANGED"
    private const val FAVOURITE_FOLDER_ID = "cw_love"

    private const val CMD_GET_PLAY_MODE = "getPlayMode"
    private const val CMD_SET_PLAY_MODE_WITH_RET = "setPlayModeWithRet"
    private const val CMD_GET_FAVOURITE_FOLDER_ID = "getFavouriteFolderId"
    private const val CMD_GET_FAVOURITE_FOLDER_ID_US = "getFavoriteFolderId"
    private const val CMD_ADD_FAVOURITE = "addToFavourite"
    private const val CMD_ADD_FAVOURITE_US = "addToFavorite"
    private const val CMD_ADD_LOCAL_FAVOURITE = "addLocalPathToFavourite"
    private const val CMD_ADD_LOCAL_FAVOURITE_US = "addLocalPathToFavorite"
    private const val CMD_REMOVE_FAVOURITE = "removeFromFavourite"
    private const val CMD_REMOVE_FAVOURITE_US = "removeFromFavorite"
    private const val CMD_REMOVE_LOCAL_FAVOURITE = "removeLocalPathFromFavourite"
    private const val CMD_REMOVE_LOCAL_FAVOURITE_US = "removeLocalPathFromFavorite"
    private const val CMD_IS_FAVOURITE_MID = "isFavouriteMid"
    private const val CMD_IS_FAVOURITE_MID_US = "isFavoriteMid"
    private const val CMD_IS_FAVOURITE_LOCAL = "isFavouriteLocalPath"
    private const val CMD_IS_FAVOURITE_LOCAL_US = "isFavoriteLocalPath"

    private const val CMD_FOLDER_LIST = "getFolderList"
    private const val CMD_USER_FOLDER_LIST = "getUserFolderList"
    private const val CMD_SONG_LIST = "getSongList"
    private const val CMD_USER_SONG_LIST = "getUserSongList"
    private const val CMD_PLAY_LIST = "getPlayList"
    private const val CMD_CURRENT_SONG = "getCurrentSong"
    private const val CMD_PLAY_SONG_ID = "playSongId"
    private const val CMD_PLAY_SONG_ID_AT_INDEX = "playSongIdAtIndex"
    private const val CMD_PLAY_SONG_MID = "playSongMid"
    private const val CMD_PLAY_SONG_MID_AT_INDEX = "playSongMidAtIndex"
    private const val CMD_PLAY_SONG_LOCAL_PATH = "playSongLocalPath"
    private const val CMD_PLAY_FOLDER = "playFolderType"
    private const val CMD_REQUEST_AUTH = "requestAuth"
    private const val CMD_SET_PLAY_MODE = "setPlayMode"
    private const val CMD_PLAY_MUSIC = "playMusic"
    private const val CMD_PAUSE_MUSIC = "pauseMusic"
    private const val CMD_RESUME_MUSIC = "resumeMusic"
    private const val CMD_STOP_MUSIC = "stopMusic"
    private const val CMD_SKIP_NEXT = "skipToNext"
    private const val CMD_SKIP_PREV = "skipToPrevious"
    private const val CMD_HI = "hi"

    private const val EMPTY_LIST = "[]"
    private const val CODE_OK = 0
    private const val ERR_UNKNOWN = 1
  }
}
