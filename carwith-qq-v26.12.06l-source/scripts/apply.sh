#!/usr/bin/env bash
#
# Overlay the v26.12.06l CarWith source changes onto a clean checkout of
# WalnutBai/lx-lxwalnut-music-mobile at commit ce73f5f.
#
# Usage:
#   bash apply.sh /path/to/lx-lxwalnut-music-mobile
#
# Run AFTER `npm ci` (postinstall patches node_modules; this script then
# replaces the patched React Native Track Player files with the exact copies
# used by the reference build).
set -euo pipefail

ROOT="${1:-$(pwd)}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_DIR="$(cd "$HERE/.." && pwd)"

if [ ! -d "$ROOT/android" ] || [ ! -d "$ROOT/src" ]; then
  echo "ERROR: $ROOT does not look like the lx-lxwalnut-music-mobile repo" >&2
  exit 1
fi

echo "==> Overlaying repository source files (59 files)"
while IFS= read -r -d '' file; do
  rel="${file#"$SOURCE_DIR/files/"}"
  mkdir -p "$ROOT/$(dirname "$rel")"
  cp -f "$file" "$ROOT/$rel"
  echo "    $rel"
done < <(find "$SOURCE_DIR/files" -type f -print0)

RNTP="$ROOT/node_modules/react-native-track-player"
if [ -d "$RNTP" ]; then
  echo "==> Overlaying react-native-track-player"
  mkdir -p "$RNTP/android/src/main" "$RNTP/lib"
  cp -a "$SOURCE_DIR/node_modules/react-native-track-player/android/src/main/." \
    "$RNTP/android/src/main/"
  cp -f "$SOURCE_DIR/node_modules/react-native-track-player/android/build.gradle" \
    "$RNTP/android/build.gradle"
  cp -f "$SOURCE_DIR/node_modules/react-native-track-player/android/proguard-rules.txt" \
    "$RNTP/android/proguard-rules.txt"
  cp -a "$SOURCE_DIR/node_modules/react-native-track-player/lib/." "$RNTP/lib/"
  echo "    node_modules/react-native-track-player (Android + lib)"
else
  echo "WARNING: $RNTP is missing. Run 'npm ci' first, then re-run this script." >&2
fi

echo "==> Done"
echo "    Base commit expected: ce73f5fc860bd7abf7b12ae0af6634b555d25e0b"
echo "    Next: SKIP_INSTALL=1 bash build-carwith.sh $ROOT"
