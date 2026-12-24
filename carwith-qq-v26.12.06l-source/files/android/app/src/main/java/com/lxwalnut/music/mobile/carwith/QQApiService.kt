package com.lxwalnut.music.mobile.carwith

import android.app.Service
import android.content.Intent
import android.os.IBinder

/** CarWith binds this service by action (and package com.tencent.qqmusic). */
class QQApiService : Service() {
  override fun onCreate() {
    super.onCreate()
    CarWithBridge.init(applicationContext)
    CarWithDisplayMonitor.start(applicationContext)
    KeepAliveService.start(this)
    CarWithBridge.log("service", "created pkg=$packageName")
    /*
      A tap must be able to play immediately, not only after the first browse miss.
      Wake the runtime as soon as the car binds, headless, so the snapshot, the song
      refs and the player are already there when the command arrives. This runs even
      when the old runtime still looks alive: after the idle exit its player service
      may be gone or the JS thread frozen.
    */
    CarWithBridge.onCarConnected()
  }

  override fun onBind(intent: Intent?): IBinder {
    CarWithBridge.touch()
    // The keep-alive may have stopped itself after an idle period; a new bind
    // (car page reopened) must bring the foreground slot back before the page
    // starts querying, otherwise the process is unprotected while it is used.
    KeepAliveService.start(this)
    CarWithBridge.log("service", "bound action=${intent?.action}")
    return QQApiBinder(applicationContext)
  }
}
