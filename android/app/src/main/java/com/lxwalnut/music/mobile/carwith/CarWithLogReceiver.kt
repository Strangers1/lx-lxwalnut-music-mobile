package com.lxwalnut.music.mobile.carwith

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Same-process log relay used by the RNTP fork.
 *
 * The native player lives in a library module and cannot call CarWithBridge
 * directly. Explicit broadcasts let it record session milestones (warm state,
 * session token) in the same carwith.log the car-side diagnosis uses, instead
 * of leaving them in logcat only.
 */
class CarWithLogReceiver : BroadcastReceiver() {

  override fun onReceive(context: Context, intent: Intent) {
    val message = intent.getStringExtra("msg") ?: return
    CarWithBridge.init(context.applicationContext)
    CarWithBridge.log(intent.getStringExtra("tag") ?: "native", message)
  }
}
