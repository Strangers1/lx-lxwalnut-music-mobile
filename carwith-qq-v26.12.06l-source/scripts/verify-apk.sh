#!/usr/bin/env bash
#
# Sanity-check a CarWith release APK against the v26.12.06k (kuwo) /
# v26.12.06l (qq) reference builds.
# Usage: bash verify-apk.sh /path/to/app-release.apk [kuwo|qq]
#
# kuwo (default): projection flavour, package cn.kuwo.player  -> v26.12.06k
# qq            : five-column flavour, package com.tencent.qqmusic -> v26.12.06l
#
# Note: a rebuild is NOT byte-identical (APK timestamps / zip ordering), so
# this checks identity of package, version, ABI, signature, manifest
# components and code markers instead of comparing the whole-file SHA-256.
set -euo pipefail

APK="${1:?usage: verify-apk.sh <apk> [kuwo|qq]}"
FLAVOUR="${2:-kuwo}"
ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="${BUILD_TOOLS:-$(ls -d "$ANDROID_HOME"/build-tools/* 2>/dev/null | sort -V | tail -1)}"
# build-tools 35 ships aapt2 only; older SDKs ship aapt. Support both.
if [ -x "$BUILD_TOOLS/aapt" ]; then
  AAPT="$BUILD_TOOLS/aapt"
  AAPT_FAMILY="aapt"
elif [ -x "$BUILD_TOOLS/aapt2" ]; then
  AAPT="$BUILD_TOOLS/aapt2"
  AAPT_FAMILY="aapt2"
else
  echo "FAIL: neither aapt nor aapt2 found in $BUILD_TOOLS" >&2
  exit 1
fi
APKSIGNER="$BUILD_TOOLS/apksigner"
EXPECTED_CERT="${EXPECTED_CERT:-80653a4040c7e3e87004c3524938b86534e5b61f0a90742e93573871542ccb13}"

case "$FLAVOUR" in
  kuwo) EXPECTED_PACKAGE="${EXPECTED_PACKAGE:-cn.kuwo.player}" ;;
  qq)   EXPECTED_PACKAGE="${EXPECTED_PACKAGE:-com.tencent.qqmusic}" ;;
  *) echo "unknown flavour: $FLAVOUR (use kuwo or qq)" >&2; exit 2 ;;
esac

fail() { echo "FAIL: $*" >&2; exit 1; }

dump_tree() { # dump_tree <apk>
  if [ "$AAPT_FAMILY" = "aapt2" ]; then
    "$AAPT" dump xmltree --file AndroidManifest.xml "$1"
  else
    "$AAPT" dump xmltree "$1" AndroidManifest.xml
  fi
}

[ -f "$APK" ] || fail "APK not found: $APK"
[ -x "$AAPT" ] || fail "aapt/aapt2 not found: $AAPT"
[ -x "$APKSIGNER" ] || fail "apksigner not found: $APKSIGNER"

echo "==> badging ($FLAVOUR)"
BADGING="$("$AAPT" dump badging "$APK")"
echo "$BADGING" | head -3
grep -q "package: name='$EXPECTED_PACKAGE' versionCode='261128' versionName='26.11.28'" <<<"$BADGING" \
  || fail "package/version mismatch"
grep -q "targetSdkVersion:'29'" <<<"$BADGING" || fail "targetSdkVersion != 29"
grep -q "native-code: 'arm64-v8a'" <<<"$BADGING" || fail "not arm64-v8a"
grep -q "application-label:'LX-X Music'" <<<"$BADGING" || fail "application label changed"

echo "==> permissions"
PERMS="$("$AAPT" dump permissions "$APK")"
for p in FOREGROUND_SERVICE_SPECIAL_USE FOREGROUND_SERVICE_MEDIA_PLAYBACK; do
  grep -q "android.permission.$p" <<<"$PERMS" || fail "missing permission $p"
done

echo "==> signature"
CERTS="$("$APKSIGNER" verify --print-certs "$APK")"
echo "$CERTS" | grep -E "Signer #1 certificate (DN|SHA-256 digest)"
CERT="$(echo "$CERTS" | sed -n 's/.*SHA-256 digest: //p' | head -1)"
[ "$CERT" = "$EXPECTED_CERT" ] || fail "signature mismatch: $CERT (expected $EXPECTED_CERT; use the bundled keystore for the same signature)"

echo "==> ABI contents"
LIST="$(unzip -l "$APK")"
echo "$LIST" | grep 'lib/' | awk '{print $4}' | cut -d/ -f2 | sort -u
grep -q 'lib/arm64-v8a/' <<<"$LIST" || fail "no arm64-v8a libs"
if grep -qE 'lib/(armeabi-v7a|x86|x86_64)/' <<<"$LIST"; then
  fail "unexpected extra ABI"
fi

echo "==> manifest components"
TREE="$(dump_tree "$APK")"

component_enabled() {   # component_enabled <class> <0x0|0xffffffff>
  echo "$TREE" | grep -A3 "android:name(0x01010003)=\"$1\"" \
    | grep -q "android:enabled(0x0101000e)=(type 0x12)$2"
}

for comp in \
  "com.lxwalnut.music.mobile.carwith.CarWithEntryActivity" \
  "com.lxwalnut.music.mobile.carwith.KeepAliveService" \
  "com.lxwalnut.music.mobile.carwith.CarWithHeadlessService" \
  "com.lxwalnut.music.mobile.carwith.VoiceCommandReceiver" \
  "com.lxwalnut.music.mobile.carwith.CarWithMediaButtonReceiver" \
  "com.lxwalnut.music.mobile.carwith.CarWithMediaBrowserService" \
  "com.lxwalnut.music.mobile.carwith.CarWithLogReceiver" \
  "com.lxwalnut.music.mobile.MainActivity"; do
  grep -q "$comp" <<<"$TREE" || fail "missing component: $comp"
done
component_enabled "com.lxwalnut.music.mobile.carwith.CarWithEntryActivity" 0xffffffff \
  || fail "CarWithEntryActivity should be enabled"
component_enabled "com.lxwalnut.music.mobile.carwith.KeepAliveService" 0xffffffff \
  || fail "KeepAliveService should be enabled"
component_enabled "com.lxwalnut.music.mobile.carwith.CarWithHeadlessService" 0xffffffff \
  || fail "CarWithHeadlessService should be enabled"
component_enabled "com.lxwalnut.music.mobile.carwith.CarWithMediaBrowserService" 0xffffffff \
  || fail "CarWithMediaBrowserService should be enabled"
grep -q "android.media.browse.MediaBrowserService" <<<"$TREE" \
  || fail "missing MediaBrowserService intent filter"
grep -q "com.lxwalnut.music.mobile.carwith.LOG" <<<"$TREE" \
  || fail "missing carwith.LOG log-relay filter"

if [ "$FLAVOUR" = "kuwo" ]; then
  # The app keeps its native orientation; CarWith rotates the projected screen.
  if grep -A8 "android:name(0x01010003)=\"com.lxwalnut.music.mobile.MainActivity\"" <<<"$TREE" \
    | grep -q "android:screenOrientation"; then
    fail "MainActivity must not force an orientation"
  fi
  grep -q "android:scheme(0x01010027)=\"kuwo\"" <<<"$TREE" || fail "missing kuwo scheme"
  grep -q "android:scheme(0x01010027)=\"kwmusic\"" <<<"$TREE" || fail "missing kwmusic scheme"
  grep -q "android:scheme(0x01010027)=\"com.kuwo.kwmusic.kwmusicForKwsing\"" <<<"$TREE" \
    || fail "missing kuwo kwsing scheme"
  grep -q "cn.kuwo.player.imcs.action.MUSIC_CONTROL" <<<"$TREE" \
    || fail "missing Kuwo MUSIC_CONTROL receiver action"
  grep -q "android:name(0x01010003)=\"cn.kuwo.player.activities.MainActivity\"" <<<"$TREE" \
    || fail "missing Kuwo MainActivity alias"
  component_enabled "cn.kuwo.player.activities.MainActivity" 0xffffffff \
    || fail "Kuwo MainActivity alias should be enabled"
  grep -q "android:name(0x01010003)=\"cn.kuwo.player.activities.EntryActivity\"" <<<"$TREE" \
    || fail "missing Kuwo EntryActivity alias"
  component_enabled "cn.kuwo.player.activities.EntryActivity" 0xffffffff \
    || fail "Kuwo EntryActivity alias should be enabled"
  grep -q "android.intent.action.SEARCH" <<<"$TREE" || fail "missing SEARCH receiver action"
  component_enabled "cn.kuwo.mod.car.HapBindReceiver" 0xffffffff \
    || fail "Kuwo HapBindReceiver should be enabled"
  grep -q "android:name(0x01010003)=\"HAP_BIND\"" <<<"$TREE" || fail "missing HAP_BIND filter"
  # XiaoAi's car music plugin binds Kuwo's private music-box service; without
  # it the assistant logs 绑定音乐盒后台服务失败 and never plays.
  grep -q "android:name(0x01010003)=\"cn.kuwo.service.remote.ProviderService\"" <<<"$TREE" \
    || fail "missing Kuwo ProviderService declaration"
  component_enabled "cn.kuwo.service.remote.ProviderService" 0xffffffff \
    || fail "Kuwo ProviderService should be enabled in kuwo build"
  grep -q "cn.kuwo.kwmusicauto.action.STARTAPP" <<<"$TREE" \
    || fail "missing Kuwo STARTAPP filter"
  # 06h: unlike 06g, the kuwo music-box open actions are advertised on an
  # ACTIVITY (the entry alias), exactly like the real cn.kuwo.player manifest.
  # Without an activity match, an implicit STARTAPP resolves to nothing and
  # XiaoAi's card tap is silently dropped.
  ALIAS_BLOCK="$(grep -A50 "android:name(0x01010003)=\"cn.kuwo.player.activities.EntryActivity\"" <<<"$TREE")"
  for act in STARTAPP SEARCH_MUSIC PLAY_MUSIC PREFETCH_MUSIC PLAY_INSERT_MUSIC PLAY_ALL_MUSIC; do
    grep -q "cn.kuwo.kwmusicauto.action.$act" <<<"$ALIAS_BLOCK" \
      || fail "kuwo entry alias must advertise cn.kuwo.kwmusicauto.action.$act on an activity"
  done
  for scheme in kuwomusic kwapp kwurl kwunionlogin; do
    grep -q "android:scheme(0x01010027)=\"$scheme\"" <<<"$ALIAS_BLOCK" \
      || fail "kuwo entry alias must advertise the $scheme scheme"
  done
  # The alias must not add a second launcher icon.
  grep -q "android.intent.category.LAUNCHER" <<<"$ALIAS_BLOCK" \
    && fail "kuwo entry alias must not carry the LAUNCHER category"
  true
  # QQ private protocol must be off in the projection build.
  component_enabled "com.lxwalnut.music.mobile.carwith.QQApiService" 0x0 \
    || fail "QQApiService should be disabled in kuwo build"
  for alias in \
    "com.tencent.qqmusic.third.DispacherActivityForThird" \
    "com.tencent.qqmusic.activity.AppStarterActivity" \
    "com.tencent.qqmusic.activity.SearchActivity"; do
    component_enabled "$alias" 0x0 || fail "$alias should be disabled in kuwo build"
  done
else
  for comp in \
    "com.tencent.qqmusic.third.DispacherActivityForThird" \
    "com.tencent.qqmusic.activity.AppStarterActivity" \
    "com.tencent.qqmusic.activity.SearchActivity"; do
    component_enabled "$comp" 0xffffffff || fail "QQ alias disabled: $comp"
  done
  component_enabled "com.lxwalnut.music.mobile.carwith.QQApiService" 0xffffffff \
    || fail "QQApiService should be enabled in qq build"
  grep -q "com.tencent.qqmusic.third.api.QQMusicApiService" <<<"$TREE" \
    || fail "missing QQMusicApiService action"
  if grep -A8 "android:name(0x01010003)=\"com.lxwalnut.music.mobile.MainActivity\"" <<<"$TREE" \
    | grep -q "android:screenOrientation"; then
    fail "MainActivity must not force an orientation"
  fi
  component_enabled "cn.kuwo.player.activities.MainActivity" 0x0 \
    || fail "Kuwo MainActivity alias should be disabled in qq build"
  component_enabled "cn.kuwo.player.activities.EntryActivity" 0x0 \
    || fail "Kuwo EntryActivity alias should be disabled in qq build"
  component_enabled "cn.kuwo.mod.car.HapBindReceiver" 0x0 \
    || fail "Kuwo HapBindReceiver should be disabled in qq build"
  component_enabled "cn.kuwo.service.remote.ProviderService" 0x0 \
    || fail "Kuwo ProviderService should be disabled in qq build"
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "==> code markers (Hermes bundle)"
unzip -p "$APK" assets/index.android.bundle > "$TMP/bundle"
for marker in "ensurePlayerReady" "silent start, retry player" "CarWithReconnect" \
              "ready check failed" "setupPlayer timeout" "playKeyword" "warmPlayer" \
              "ActiveWindowChanged"; do
  grep -a -q "$marker" "$TMP/bundle" || fail "missing JS marker: $marker"
done

echo "==> code markers (dex)"
unzip -o -q "$APK" 'classes*.dex' -d "$TMP/dex"
cat "$TMP"/dex/classes*.dex > "$TMP/dex.bin"
for marker in "isPlayerReady" "serviceAlive" "warm player service" \
              "stale binder unusable" "MEDIA_BUTTON_COLD" "cold key code=" \
              "warm state=PAUSED" "playback state=" "onSearch query=" \
              "CarWithMediaBrowserService" "CarWithLogReceiver" \
              "com.lxwalnut.music.mobile.carwith.LOG"; do
  grep -a -q "$marker" "$TMP/dex.bin" || fail "missing native marker: $marker"
done

if [ "$FLAVOUR" = "kuwo" ]; then
  # ActiveWindowChanged is 06e and kuwo-only on the native side: R8 folds the
  # BuildConfig.CARWITH_KUWO branch away, so it lives only in the kuwo dex.
  grep -a -q "ActiveWindowChanged" "$TMP/dex.bin" \
    || fail "missing kuwo window-size native marker: ActiveWindowChanged"
  for marker in "HAP bind action=" "activity intent " "activity search" "carwithKuwo" \
                "cn.kuwo.mod.car.HapBindReceiver" "warm session for launch" \
                "cn.kuwo.service.remote.ProviderService" \
                "cn.kuwo.player.sdk.IAutoSdkAidlInterface" "kwService"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo native marker: $marker"
  done
  grep -a -q "kuwo projection" "$TMP/bundle" || fail "missing kuwo projection JS marker"
  # 06f: CarWith theme-follow (car day/night + sunrise/sunset), kuwo only.
  for marker in "CarWithConnected" "followCarWithTheme" "followSunTheme" \
                "@lx_sun_location" "getCarWithState"; do
    grep -a -q "$marker" "$TMP/bundle" || fail "missing kuwo theme-follow JS marker: $marker"
  done
  for marker in "CarWith display up night=" "getCarWithState"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo theme-follow native marker: $marker"
  done
  # 06g: tapping the app row ("LX-X Music >") in XiaoAi's phone music card has
  # to open the app. Kuwo only: the markers live in the kuwo music-box service
  # and in the kuwo-gated entry-activity branches.
  for marker in "intent STARTAPP open player UI" "warm session for explicit entry"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo card-tap native marker: $marker"
  done
  # 06h: the same tap now arrives as a resolvable activity intent (music-box
  # action or kuwo-scheme link), handled by the kuwo-gated entry branches.
  for marker in "kuwo box action" "kuwo family link"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo card-tap activity marker: $marker"
  done
  # 06i: the music-box service's ongoing 车载语音点歌 notification has to go away
  # with the keep-alive exit, so the service now leaves its foreground state.
  for marker in "idle exit: remove foreground notification" "remove foreground notification"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo idle-exit marker: $marker"
  done
  # 06j: word-sync (AMLYRC/YRC) stamps and negative credit stamps are flattened
  # before they reach CarWith's lyric page. JS-only; the runtime gate is
  # isCarWithKuwo(), so a rebuilt QQ bundle contains the code but never runs it.
  # console.log is stripped from release bundles (babel transform-remove-console),
  # so the field marker is the carWithLog() string, which survives as a literal.
  for marker in "word_lyric_flattened" "toPlainTimedLyric"; do
    grep -a -q "$marker" "$TMP/bundle" || fail "missing kuwo lyric-flatten JS marker: $marker"
  done
  # 06k: a word-sync line that only mirrors a plain timed line is dropped (the
  # car repeated the current line), and an unreadable credit stamp keeps its text
  # without the stamp. Hermes keeps the regex sources verbatim, and the new log
  # line count is a plain string literal - all three are 06k-only.
  for marker in '\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]' ' lines='; do
    grep -a -q -F "$marker" "$TMP/bundle" || fail "missing kuwo lyric-dedup JS marker: $marker"
  done
  grep -a -q "carwithKuwo" "$TMP/bundle" \
    || fail "missing carwithKuwo JS flavour gate in bundle"
else
  for marker in "QQApiService" "com.tencent.qqmusic"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing qq native marker: $marker"
  done
  # 06l: the lyric flattener is no longer kuwo-gated. Both CarWith flavours read
  # the same LX-X Music lyric data, so the QQ five-column build now flattens word-sync
  # stamps too. Up to v26.12.06c the QQ bundle only had the 06a pad-the-fraction path,
  # so all four markers below are 06l-only. console.log is stripped from release
  # bundles, hence the carWithLog() string, the exported helper name, the regex source
  # Hermes keeps verbatim, and the new "flavour=" field in the log line.
  for marker in "word_lyric_flattened" "toPlainTimedLyric" "flavour=" ' lines='; do
    grep -a -q -F "$marker" "$TMP/bundle" || fail "missing qq lyric-flatten JS marker: $marker"
  done
  grep -a -q -F '\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]' "$TMP/bundle" \
    || fail "missing qq lyric-dedup JS marker: PLAIN_STAMP_RE"
  grep -a -q "carwithKuwo" "$TMP/bundle" \
    || fail "missing carwithKuwo JS flavour gate in bundle"
fi

echo
if [ "$FLAVOUR" = "kuwo" ]; then
  echo "PASS: Kuwo projection package, version, ABI, permissions, signature, manifest components and v26.12.06k code markers are correct."
else
  echo "PASS: QQ package, version, ABI, permissions, signature, manifest components and v26.12.06l code markers are correct."
fi
