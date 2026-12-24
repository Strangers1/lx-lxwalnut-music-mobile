package com.lxwalnut.music.mobile.carwith

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.lxwalnut.music.mobile.BuildConfig
import com.lxwalnut.music.mobile.MainActivity

/**
 * Invisible entry used by CarWith's "is this app available" probe, by
 * qqmusicactive:// / musictv:// / qqmusic:// deep links and by the standard
 * media-search / voice intents.
 *
 * In the Kuwo projection build it is also the activity side of the phone music
 * box protocol: the kuwo-only entry alias advertises cn.kuwo.kwmusicauto.action.*
 * and Kuwo's own URL schemes exactly like the real cn.kuwo.player app does.
 *
 * Playback requests are queued for the JS runtime (woken headlessly). A plain
 * "open the app" intent, such as the app row in XiaoAi's music card, may open
 * the UI after a short delay, but only when no playback command is in flight.
 */
class CarWithEntryActivity : Activity() {

  private val openUiHandler = Handler(Looper.getMainLooper())

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    CarWithBridge.init(applicationContext)
    // Keep the process (and later the media session) alive after a cold
    // voice-triggered start; best effort on newer Android versions.
    KeepAliveService.start(applicationContext)
    if (handleIntent(intent)) finish()
  }

  /**
   * singleInstance keeps the activity around for the delayed "open the app"
   * path; a voice intent arriving in that window used to be delivered here and
   * dropped. Treat it exactly like a fresh launch.
   */
  override fun onNewIntent(intent: Intent?) {
    super.onNewIntent(intent)
    if (intent == null) return
    setIntent(intent)
    openUiHandler.removeCallbacksAndMessages(null)
    if (handleIntent(intent)) finish()
  }

  /** Returns false when a delayed "open the UI" decision owns the finish. */
  private fun handleIntent(intent: Intent?): Boolean {
    val action = intent?.action.orEmpty()
    val data = intent?.dataString.orEmpty()
    CarWithBridge.log(
      "intent",
      "action=$action data=${data.take(300)} " +
        "comp=${intent?.component?.flattenToShortString() ?: "-"} " +
        "flags=0x${Integer.toHexString(intent?.flags ?: 0)} " +
        "extras=${describeExtras(intent?.extras)}"
    )

    val keyword = CarWithVoice.extractKeyword(intent)
    val command = intent?.getStringExtra("command") ?: intent?.getStringExtra("cmd")

    when {
      !keyword.isNullOrEmpty() -> {
        CarWithBridge.log("search", "keyword=\"$keyword\" from=$action")
        CarWithBridge.dispatchCommand(
          "playKeyword",
          Bundle().apply { putString("keyword", keyword) }
        )
      }
      action == Intent.ACTION_MAIN -> {
        // Launcher-style launch of the aliased entry (CarWith opens the app
        // through cn.kuwo.player.activities.EntryActivity). Show the UI unless
        // a playback command arrives around the same moment.
        CarWithBridge.log("voice", "warm session for entry launch")
        CarWithBridge.dispatchCommand("warmPlayer", null)
        scheduleOpenUi(data)
        return false
      }
      // The phone-side music box protocol (cn.kuwo.kwmusicauto.action.*) is
      // answered on an Activity by the real Kuwo app, so a tap on the app row of
      // XiaoAi's card reaches this activity with one of those actions instead of
      // dying in the resolver. Warm the session and reveal the UI once the
      // play-command grace passes, which keeps a voice request that also fires
      // STARTAPP headless. Kuwo only: the qq flavour keeps its v26.12.06c path.
      BuildConfig.CARWITH_KUWO && action.startsWith(KUWO_ACTION_PREFIX) -> {
        CarWithBridge.log("voice", "kuwo box action $action, open UI after grace")
        CarWithBridge.dispatchCommand("warmPlayer", null)
        scheduleOpenUi(data)
        return false
      }
      // An explicit alias launch with no action at all is the assistant opening
      // the app itself (the app row in its music card). Used to fall through and
      // finish without showing anything. Kuwo only, so the qq flavour keeps its
      // v26.12.06c behaviour unchanged.
      BuildConfig.CARWITH_KUWO && action.isEmpty() && intent?.component != null -> {
        CarWithBridge.log("voice", "warm session for explicit entry")
        CarWithBridge.dispatchCommand("warmPlayer", null)
        scheduleOpenUi(data)
        return false
      }
      action == Intent.ACTION_VIEW && data.isEmpty() -> {
        // Explicit component launch without data: the assistant/launcher is
        // opening the app itself.
        scheduleOpenUi(data)
        return false
      }
      action == Intent.ACTION_VIEW -> {
        when {
          // XiaoAi's app row is an explicit "show the player" tap and is the
          // only source of this URL, so it can open the UI immediately.
          isShowPlayView(data) -> {
            CarWithBridge.log("open", "showPlayView, open UI now")
            openMainActivity()
          }
          isPlainAppLink(data) -> {
            scheduleOpenUi(data)
            return false
          }
          // Kuwo's own scheme family (kuwo://, kwmusic://, kuwomusic://,
          // kwapp:// …) is how the phone side opens the player app. A song
          // payload is already taken by the keyword branch above, so anything
          // still reaching here is "open the app". Kuwo only: the qq flavour is
          // untouched.
          BuildConfig.CARWITH_KUWO && isKuwoFamilyLink(data) -> {
            CarWithBridge.log("open", "kuwo family link, open UI after grace")
            scheduleOpenUi(data)
            return false
          }
          else -> CarWithBridge.deliverDeepLink(data)
        }
      }
      action == "android.intent.action.MUSIC_PLAYER" ->
        CarWithBridge.dispatchCommand("playMusic", Bundle())
      !command.isNullOrEmpty() ->
        VoiceCommandReceiver.dispatch(applicationContext, command, intent)
    }
    return true
  }

  /**
   * XiaoAi fires an "open the music app" intent when playback starts as well as
   * when the user taps the app row in its card. Opening the UI on the former
   * would defeat headless playback, so wait briefly and only open the UI when
   * no playback command arrived around this intent.
   */
  private fun scheduleOpenUi(data: String) {
    val arrivedAt = SystemClock.elapsedRealtime()
    val label = if (data.isEmpty()) "plain launch" else "app link \"${data.take(120)}\""
    CarWithBridge.log(
      "open",
      "$label, wait ${OPEN_UI_WAIT_MS}ms"
    )
    openUiHandler.postDelayed({
      if (CarWithBridge.playCommandSince(arrivedAt - PLAY_COMMAND_GRACE_MS)) {
        CarWithBridge.log("open", "playback command nearby, keep headless")
        finish()
        return@postDelayed
      }
      CarWithBridge.log("open", "no playback command, open UI")
      openMainActivity()
      finish()
    }, OPEN_UI_WAIT_MS)
  }

  private fun openMainActivity() {
    runCatching {
      startActivity(
        Intent(this, MainActivity::class.java).addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        )
      )
    }.onFailure { CarWithBridge.log("open", "startActivity failed: ${it.message}") }
  }

  /**
   * qqmusic://qq.com/other/showPlayView is sent by XiaoAi when the user taps
   * the app row ("LX-X Music >") in its music card.
   */
  private fun isShowPlayView(data: String): Boolean {
    if (!data.startsWith("qqmusic://", ignoreCase = true)) return false
    val uri = runCatching { Uri.parse(data) }.getOrNull() ?: return false
    return uri.path.orEmpty().lowercase().contains("showplayview")
  }

  /**
   * qqmusic://home style links (no song payload) are "open the app" requests.
   * Links carrying a keyword/song stay on the headless playback path.
   */
  private fun isPlainAppLink(data: String): Boolean {
    if (!data.startsWith("qqmusic://", ignoreCase = true)) return false
    if (RESUME_LINK_RE.containsMatchIn(data)) return false
    val uri = runCatching { Uri.parse(data) }.getOrNull() ?: return false
    val host = uri.host.orEmpty().lowercase()
    if (host.isNotEmpty() && host !in HOME_HOSTS) return false
    val query = uri.query
    if (query.isNullOrEmpty()) {
      return uri.path.isNullOrEmpty() || uri.path == "/"
    }
    return query.split("&").none { pair ->
      pair.substringBefore("=").lowercase() in PLAYBACK_KEYS
    }
  }

  /**
   * Any link in the Kuwo app's own scheme family. The real cn.kuwo.player
   * manifest declares these on its entry activity (kwmusic, kwflow, kwapp,
   * kwurl, kwsdk, kwnavi, kwpaymusic, kwunionlogin, jxmboxapp); kuwomusic is the
   * scheme the phone-side assistant uses for the same purpose.
   */
  private fun isKuwoFamilyLink(data: String): Boolean {
    val sep = data.indexOf("://")
    if (sep <= 0) return false
    return data.substring(0, sep).lowercase() in KUWO_SCHEMES
  }

  /** A voice request may carry the song name in any of several extra keys. */
  private fun extractKeyword(intent: Intent?): String? =
    CarWithVoice.extractKeyword(intent)

  private fun describeExtras(extras: Bundle?): String =
    CarWithVoice.describeExtras(extras)

  private companion object {
    const val OPEN_UI_WAIT_MS = 1_000L
    const val PLAY_COMMAND_GRACE_MS = 2_000L

    /** Phone-side Kuwo music-box protocol, answered on an Activity by real Kuwo. */
    const val KUWO_ACTION_PREFIX = "cn.kuwo.kwmusicauto.action."

    /** Scheme family the real cn.kuwo.player entry activity advertises (lowercase). */
    val KUWO_SCHEMES = setOf(
      "kuwo", "kwmusic", "kuwomusic", "kwflow", "kwapp", "kwurl", "kwsdk",
      "kwnavi", "kwpaymusic", "kwunionlogin", "jxmboxapp",
      "com.kuwo.kwmusic.kwmusicforkwsing",
    )
    val RESUME_LINK_RE = Regex("resumeSong|continueplay", RegexOption.IGNORE_CASE)
    val HOME_HOSTS = setOf("home", "index", "main", "open", "launch", "root")
    val PLAYBACK_KEYS = setOf(
      "p", "action", "search_key", "keyword", "query", "q", "songname", "name",
      "m0", "m1", "mb", "songmid", "songid", "mid", "id", "song", "songs",
      "songlist", "playlist",
    )
  }
}
