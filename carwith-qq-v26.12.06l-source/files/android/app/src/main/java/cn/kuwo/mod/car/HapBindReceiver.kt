package cn.kuwo.mod.car

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.lxwalnut.music.mobile.carwith.KuwoCar

/**
 * Keeps the component name the Kuwo phone app uses for its car bind hook, so a
 * firmware/launcher that targets it explicitly still reaches the projection
 * build. All work is delegated to the shared CarWith keep-alive/command bridge.
 */
class HapBindReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    KuwoCar.handle(context, intent)
  }
}
