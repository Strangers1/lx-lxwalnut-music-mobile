#!/usr/bin/env bash
#
# Reproduce carwith-qq-poc-arm64-v26.12.06l.apk (QQ five-column),
# or the 06k-equivalent Kuwo projection flavour with CARWITH_FLAVOUR=kuwo.
#
# Usage:
#   bash build-carwith.sh /path/to/lx-lxwalnut-music-mobile
#
# Environment overrides:
#   CARWITH_FLAVOUR=kuwo    kuwo (default) or qq
#   SKIP_INSTALL=1          skip `npm ci` (node_modules already installed)
#   JAVA_HOME=...           JDK 17 (reference: /usr/lib/jvm/java-17-openjdk-amd64)
#   ANDROID_HOME=...        Android SDK 35 (reference: /opt/android-sdk)
#   GRADLE_CMD=...          default: the repo's 8.8 wrapper ($ROOT/android/gradlew)
#   KEYSTORE=...            default: ../keystore/carwith-test2.keystore
#   STORE_PASSWORD=...      default: carwith2026
#   KEY_ALIAS=...           default: carwith
#   KEY_PASSWORD=...        default: carwith2026
set -euo pipefail

ROOT="${1:-$(pwd)}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_DIR="$(cd "$HERE/.." && pwd)"
FLAVOUR="${CARWITH_FLAVOUR:-kuwo}"

case "$FLAVOUR" in
  kuwo|qq) ;;
  *) echo "ERROR: CARWITH_FLAVOUR must be kuwo or qq" >&2; exit 1 ;;
esac

if [ ! -d "$ROOT/android" ]; then
  echo "ERROR: $ROOT is not the project root" >&2
  exit 1
fi

if [ "${SKIP_INSTALL:-0}" != "1" ]; then
  echo "==> npm ci (runs the repo's postinstall node_modules patches)"
  (cd "$ROOT" && npm ci)
fi

bash "$HERE/apply.sh" "$ROOT"

JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-17-openjdk-amd64}"
ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
KEYSTORE="${KEYSTORE:-$SOURCE_DIR/keystore/carwith-test2.keystore}"
STORE_PASSWORD="${STORE_PASSWORD:-carwith2026}"
KEY_ALIAS="${KEY_ALIAS:-carwith}"
KEY_PASSWORD="${KEY_PASSWORD:-carwith2026}"

GRADLE="${GRADLE_CMD:-$ROOT/android/gradlew}"

echo "==> Building flavour=$FLAVOUR"
echo "    JAVA_HOME=$JAVA_HOME"
echo "    ANDROID_HOME=$ANDROID_HOME"
echo "    GRADLE=$GRADLE"
echo "    KEYSTORE=$KEYSTORE"

cd "$ROOT/android"
JAVA_HOME="$JAVA_HOME" ANDROID_HOME="$ANDROID_HOME" bash "$GRADLE" \
  assembleRelease \
  -P"$FLAVOUR"=true \
  -PreactNativeArchitectures=arm64-v8a \
  -PMYAPP_UPLOAD_STORE_FILE="$KEYSTORE" \
  -PMYAPP_UPLOAD_STORE_PASSWORD="$STORE_PASSWORD" \
  -PMYAPP_UPLOAD_KEY_ALIAS="$KEY_ALIAS" \
  -PMYAPP_UPLOAD_KEY_PASSWORD="$KEY_PASSWORD" \
  --max-workers=2 \
  --console=plain

APK="$ROOT/android/app/build/outputs/apk/release/lx-lxwalnut-music-mobile-v26.11.28-arm64-v8a.apk"
echo
echo "==> APK: $APK"
sha256sum "$APK"
if [ "$FLAVOUR" = "qq" ]; then
  echo "==> Verify: bash $HERE/verify-apk.sh \"$APK\" qq"
else
  echo "==> Verify: bash $HERE/verify-apk.sh \"$APK\""
fi
