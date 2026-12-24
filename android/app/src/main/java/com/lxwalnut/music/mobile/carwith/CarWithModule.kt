package com.lxwalnut.music.mobile.carwith

import android.os.Bundle
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.lxwalnut.music.mobile.BuildConfig
import org.json.JSONObject

/**
 * JS-facing half of the CarWith bridge. JS owns the snapshot content and the
 * playback queue; native owns the QQ Binder and the car-side wake/keep-alive.
 */
class CarWithModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "CarWithModule"

  override fun getConstants(): MutableMap<String, Any> = mutableMapOf(
    "applicationId" to reactContext.packageName,
    "carwithEnabled" to BuildConfig.CARWITH_ENABLED,
    // True for the Kuwo projection flavour: JS keeps playback/lyrics/keep-alive
    // but skips the QQ snapshot browsing tree.
    "carwithKuwo" to BuildConfig.CARWITH_KUWO,
  )

  @ReactMethod
  fun writeSnapshot(json: String, promise: Promise) {
    CarWithBridge.init(reactContext)
    CarWithBridge.writeJson("snapshot", json)
    promise.resolve(true)
  }

  @ReactMethod
  fun writeQueue(json: String, promise: Promise) {
    CarWithBridge.init(reactContext)
    CarWithBridge.writeJson("queue", json)
    promise.resolve(true)
  }

  @ReactMethod
  fun writeCurrent(json: String, promise: Promise) {
    CarWithBridge.init(reactContext)
    CarWithBridge.writeJson("current", json)
    promise.resolve(true)
  }

  @ReactMethod
  fun writeRefs(json: String, promise: Promise) {
    CarWithBridge.init(reactContext)
    CarWithBridge.writeJson("refs", json)
    promise.resolve(true)
  }

  @ReactMethod
  fun writePlayMode(mode: Double, promise: Promise) {
    CarWithBridge.init(reactContext)
    CarWithBridge.writePlayMode(mode.toInt())
    promise.resolve(true)
  }

  @ReactMethod
  fun writeFavorites(json: String, promise: Promise) {
    CarWithBridge.init(reactContext)
    CarWithBridge.writeJson("favorites", json)
    promise.resolve(true)
  }

  @ReactMethod
  fun readRefs(promise: Promise) {
    CarWithBridge.init(reactContext)
    promise.resolve(CarWithBridge.readRefs())
  }

  @ReactMethod
  fun readSnapshot(promise: Promise) {
    CarWithBridge.init(reactContext)
    promise.resolve(CarWithBridge.readFileText("snapshot"))
  }

  @ReactMethod
  fun folderReady(folderId: String, folderType: Double, promise: Promise) {
    CarWithBridge.folderReady(folderId, folderType.toInt())
    promise.resolve(true)
  }

  /**
   * Browsing requests parked before the JS runtime existed. The headless boot
   * consumes this after activateJs so those replies are answered without
   * waiting for the native timeout.
   */
  @ReactMethod
  fun pendingFolders(promise: Promise) {
    CarWithBridge.init(reactContext)
    promise.resolve(CarWithBridge.pendingFolderJson())
  }

  @ReactMethod
  fun pushEvent(name: String, promise: Promise) {
    promise.resolve(CarWithBridge.pushEvent(name))
  }

  @ReactMethod
  fun pushEventWithData(name: String, dataJson: String, promise: Promise) {
    val bundle = runCatching {
      val obj = JSONObject(dataJson)
      val out = Bundle()
      val keys = obj.keys()
      while (keys.hasNext()) {
        val key = keys.next()
        when (val value = obj.opt(key)) {
          is Int -> out.putInt(key, value)
          is Long -> out.putLong(key, value)
          is Boolean -> out.putBoolean(key, value)
          is Double -> out.putDouble(key, value)
          is Float -> out.putFloat(key, value)
          is String -> out.putString(key, value)
          else -> if (value != null) out.putString(key, value.toString())
        }
      }
      out
    }.getOrNull()
    promise.resolve(CarWithBridge.pushEvent(name, bundle))
  }

  @ReactMethod
  fun activateJs(promise: Promise) {
    CarWithBridge.init(reactContext)
    promise.resolve(CarWithBridge.activateJs())
  }

  @ReactMethod
  fun consumePendingCommand(promise: Promise) {
    // Kept for older bundles; new JS uses activateJs which also flips the
    // native ready flag atomically.
    promise.resolve(null)
  }

  @ReactMethod
  fun startKeepAlive() {
    KeepAliveService.start(reactContext)
  }

  @ReactMethod
  fun stopKeepAlive() {
    KeepAliveService.stop(reactContext)
  }

  @ReactMethod
  fun notifyUserPlay() {
    CarWithBridge.log("disconnect", "user initiated play")
  }

  @ReactMethod
  fun log(tag: String, message: String) {
    CarWithBridge.log(tag, message)
  }

  @ReactMethod
  fun isEnabled(promise: Promise) {
    promise.resolve(BuildConfig.CARWITH_ENABLED)
  }

  /**
   * Current Activity window geometry (px + density + display id), or null when
   * no Activity window is laid out yet. Lets JS pick up the car window size at
   * boot instead of waiting for the next ActiveWindowChanged layout event.
   */
  @ReactMethod
  fun getActiveWindowInfo(promise: Promise) {
    val activity = currentActivity
    if (activity == null) {
      promise.resolve(null)
      return
    }
    activity.runOnUiThread {
      val decor = activity.window?.decorView
      val width = decor?.width ?: 0
      val height = decor?.height ?: 0
      if (width <= 0 || height <= 0) {
        promise.resolve(null)
        return@runOnUiThread
      }
      val displayId = decor?.display?.displayId ?: android.view.Display.DEFAULT_DISPLAY
      val scale = activity.resources.displayMetrics.density
      promise.resolve(
        JSONObject().apply {
          put("width", width)
          put("height", height)
          put("scale", scale.toDouble())
          put("displayId", displayId)
        }.toString()
      )
    }
  }

  /** Initial CarWith connection/day-night state for the theme-follow logic. */
  @ReactMethod
  fun getCarWithState(promise: Promise) {
    promise.resolve(
      JSONObject().apply {
        put("connected", CarWithDisplayMonitor.isCarDisplayPresent())
        put("nightMode", CarWithDisplayMonitor.nightMode())
      }.toString()
    )
  }
}
