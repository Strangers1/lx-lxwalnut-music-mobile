package com.lxwalnut.music.mobile.carwith

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLDecoder
import java.net.URLEncoder

/**
 * Read-only view over the QQ-shaped snapshot written by JS.
 *
 * The car does not always echo the exact `folderId|folderType` pair that was
 * handed to it: some firmware drops the folderId on container requests, some
 * sends type 1/101 for "my playlists", some asks for songs on a container.
 * Resolution therefore goes by folderType and id fallbacks instead of relying
 * on one exact key.
 *
 * Paging still follows the QQ contract: 100 entries per page, `hasMore`
 * follows the total.
 */
object CarWithSnapshot {
  private const val PAGE_SIZE = 100
  private const val MAX_SONGS = 2000
  private const val MAX_QUEUE = 1000

  fun folders(folderId: String, folderType: Int, page: Int): Pair<JSONArray, Boolean> {
    val snapshot = CarWithBridge.readSnapshot()
    val all = foldersArray(snapshot, folderId, folderType) ?: JSONArray()
    return page(all, page, PAGE_SIZE)
  }

  fun songs(folderId: String, folderType: Int, page: Int): Pair<JSONArray, Boolean> {
    val snapshot = CarWithBridge.readSnapshot()
    val all = songsArray(snapshot, folderId, folderType)
      ?: singleChildSongs(snapshot, folderId)
      ?: JSONArray()
    if (all.length() > MAX_SONGS) {
      val clipped = JSONArray()
      for (i in 0 until MAX_SONGS) clipped.put(all.opt(i))
      return page(clipped, page, PAGE_SIZE)
    }
    return page(all, page, PAGE_SIZE)
  }

  fun queue(page: Int): Pair<JSONArray, Boolean> {
    val all = CarWithBridge.readQueue()
    if (all.length() > MAX_QUEUE) {
      val clipped = JSONArray()
      for (i in 0 until MAX_QUEUE) clipped.put(all.opt(i))
      return page(clipped, page, PAGE_SIZE)
    }
    return page(all, page, PAGE_SIZE)
  }

  fun current(): JSONObject? = CarWithBridge.readCurrent()

  /** If the key is marked lazy and no data has been written yet, JS should load it. */
  fun isLazy(folderId: String, folderType: Int): Boolean {
    val snapshot = CarWithBridge.readSnapshot() ?: return false
    val lazy = snapshot.optJSONArray("lazy") ?: return false
    val exact = "$folderId|$folderType"
    for (i in 0 until lazy.length()) {
      val key = lazy.optString(i)
      if (key == exact || key == folderId) return true
      if (key.startsWith("$folderId|")) return true
    }
    return false
  }

  fun hasSongs(folderId: String, folderType: Int): Boolean {
    val snapshot = CarWithBridge.readSnapshot() ?: return false
    val songs = songsArray(snapshot, folderId, folderType)
      ?: singleChildSongs(snapshot, folderId)
      ?: return false
    if (songs.length() > 0) return true
    // An empty list cached by an older buggy build (or a load that is still
    // marked lazy) is not an answer: park the request and let JS fetch again.
    if (isEmptyRetryable(folderId)) return false
    return !isLazy(folderId, folderType)
  }

  /** Mirrors the JS-side list of sources that can never legitimately be empty. */
  private fun isEmptyRetryable(folderId: String): Boolean =
    folderId.startsWith("cw_rank_") ||
      folderId.startsWith("cw_rpl_") ||
      folderId.startsWith("cw_rec_") ||
      folderId.startsWith("cw_radio_")

  fun hasFolders(folderId: String, folderType: Int): Boolean {
    val snapshot = CarWithBridge.readSnapshot() ?: return false
    return foldersArray(snapshot, folderId, folderType) != null
  }

  /**
   * True when the id belongs to a top-level container (本地歌曲 / 我的歌单 /
   * 推荐歌单 / 排行榜 / 电台). Asking for songs on one of these is a client
   * quirk; JS has no song list to add, so parking the reply would only delay
   * an empty answer.
   */
  fun isContainer(folderId: String): Boolean {
    if (folderId.isEmpty()) return true
    // 本地歌曲 is the one container that is normally flattened to its child
    // song list. When JS has dropped the stale song array for a cover rebuild
    // the request must be parked like a song folder, not answered empty.
    if (folderId == "cw_local") return false
    val snapshot = CarWithBridge.readSnapshot() ?: return false
    for (item in rootAndRadio(snapshot)) {
      if (item.optString("id") == folderId) return !item.optBoolean("isSongFolder", true)
    }
    return false
  }

  // ---- resolution ---------------------------------------------------------

  /**
   * 1 and 101 are the login-gated "my folders" containers. We expose the same
   * content as type 5; accept the gated numbers too so an older firmware that
   * ignores our type still finds the list.
   */
  private fun normalizeType(type: Int): Int = when (type) {
    1, 101 -> 5
    else -> type
  }

  private fun foldersArray(
    snapshot: JSONObject?,
    folderId: String,
    folderType: Int,
  ): JSONArray? {
    if (snapshot == null) return null
    val root = snapshot.optJSONArray("root") ?: JSONArray()
    val radio = snapshot.optJSONArray("radio") ?: JSONArray()
    return when {
      // The car appends the radio tab itself and asks for it with an empty id.
      folderType == 4 -> radio
      folderId.isEmpty() && normalizeType(folderType) == 0 -> root
      folderId.isEmpty() -> containerByType(snapshot, folderType)
      else -> resolveFolders(snapshot, folderId, folderType)
        ?: containerChildrenById(snapshot, folderId)
    }
  }

  private fun songsArray(
    snapshot: JSONObject?,
    folderId: String,
    folderType: Int,
  ): JSONArray? {
    val songs = snapshot?.optJSONObject("songs") ?: return null
    return lookupEntry(songs, folderId, folderType)
  }

  private fun resolveFolders(
    snapshot: JSONObject?,
    folderId: String,
    folderType: Int,
  ): JSONArray? {
    val children = snapshot?.optJSONObject("children") ?: return null
    return lookupEntry(children, folderId, folderType)
  }

  /**
   * Resolve a container request that arrived with an empty folderId by looking
   * at the type stored in the snapshot keys (or in the root item).
   */
  private fun containerByType(snapshot: JSONObject?, folderType: Int): JSONArray? {
    val children = snapshot?.optJSONObject("children") ?: return null
    val wanted = normalizeType(folderType)
    if (wanted == 0 || wanted == 4) return null
    // First: a children key whose type suffix matches.
    val keys = children.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      val sep = key.lastIndexOf('|')
      if (sep < 0) continue
      val type = key.substring(sep + 1).toIntOrNull() ?: continue
      if (normalizeType(type) == wanted) {
        children.optJSONArray(key)?.let { return it }
      }
    }
    // Then: a root item with that type, resolved by its id.
    for (item in rootAndRadio(snapshot)) {
      if (normalizeType(item.optInt("type", 0)) != wanted) continue
      val id = item.optString("id")
      if (id.isEmpty()) continue
      lookup(children, id, item.optInt("type", 0))?.let { return it }
      lookupAny(children, id)?.let { return it }
    }
    return null
  }

  private fun containerChildrenById(snapshot: JSONObject?, folderId: String): JSONArray? {
    if (folderId.isEmpty()) return null
    val children = snapshot?.optJSONObject("children") ?: return null
    for (item in rootAndRadio(snapshot)) {
      if (item.optString("id") != folderId) continue
      lookup(children, folderId, item.optInt("type", 0))?.let { return it }
      lookupAny(children, folderId)?.let { return it }
    }
    return null
  }

  /**
   * 本地歌曲 is a container whose only child is the actual song folder. If the
   * car skips the child level and asks for songs on the container, answer with
   * that child's songs instead of an empty page.
   */
  private fun singleChildSongs(snapshot: JSONObject?, folderId: String): JSONArray? {
    if (folderId.isEmpty()) return null
    val children = snapshot?.optJSONObject("children") ?: return null
    val list = lookupAny(children, folderId) ?: return null
    if (list.length() != 1) return null
    val child = list.optJSONObject(0) ?: return null
    if (!child.optBoolean("isSongFolder", false)) return null
    val childId = child.optString("id")
    if (childId.isEmpty()) return null
    val songs = snapshot.optJSONObject("songs") ?: return null
    return lookupEntry(songs, childId, child.optInt("type", 0))
  }

  private fun lookupEntry(
    container: JSONObject?,
    folderId: String,
    folderType: Int,
  ): JSONArray? {
    if (container == null || folderId.isEmpty()) return null
    lookup(container, folderId, folderType)?.let { return it }
    for (variant in variants(folderId)) {
      lookup(container, variant, folderType)?.let { return it }
      lookupAny(container, variant)?.let { return it }
    }
    return lookupAny(container, folderId)
  }

  private fun variants(id: String): List<String> {
    val out = ArrayList<String>(2)
    runCatching { URLDecoder.decode(id, "UTF-8") }.getOrNull()?.let {
      if (it != id && it.isNotEmpty()) out.add(it)
    }
    runCatching { URLEncoder.encode(id, "UTF-8") }.getOrNull()?.let {
      if (it != id && it.isNotEmpty()) out.add(it)
    }
    return out
  }

  private fun rootAndRadio(snapshot: JSONObject?): List<JSONObject> {
    val out = ArrayList<JSONObject>()
    for (array in listOf(snapshot?.optJSONArray("root"), snapshot?.optJSONArray("radio"))) {
      if (array == null) continue
      for (i in 0 until array.length()) {
        array.optJSONObject(i)?.let { out.add(it) }
      }
    }
    return out
  }

  private fun lookup(container: JSONObject?, folderId: String, folderType: Int): JSONArray? {
    if (container == null || folderId.isEmpty()) return null
    val keys = arrayOf("$folderId|$folderType", "$folderId|0", folderId)
    for (key in keys) {
      if (container.has(key) && !container.isNull(key)) {
        container.optJSONArray(key)?.let { return it }
      }
    }
    return null
  }

  private fun lookupAny(container: JSONObject?, folderId: String): JSONArray? {
    if (container == null || folderId.isEmpty()) return null
    val keys = container.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      if (key.startsWith("$folderId|") && !container.isNull(key)) {
        container.optJSONArray(key)?.let { return it }
      }
    }
    return null
  }

  private fun page(all: JSONArray, page: Int, size: Int): Pair<JSONArray, Boolean> {
    val from = page.coerceAtLeast(0) * size
    if (from >= all.length()) return Pair(JSONArray(), false)
    val to = minOf(from + size, all.length())
    val out = JSONArray()
    for (i in from until to) out.put(all.opt(i))
    return Pair(out, to < all.length())
  }
}
