#!/bin/bash
# Builds "Groundwork Native.app" (universal) into build/.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
APP="$ROOT/build/Groundwork Native.app"
CONFIG="${CONFIG:-release}"

echo "Compiling ($CONFIG)..."
xcrun --sdk macosx swift build -c "$CONFIG" --arch arm64 --arch x86_64 --product Groundwork >/dev/null
BIN="$(xcrun --sdk macosx swift build -c "$CONFIG" --arch arm64 --arch x86_64 --show-bin-path)/Groundwork"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/Catalog"
cp "$BIN" "$APP/Contents/MacOS/Groundwork"
cp "$ROOT/App/Info.plist" "$APP/Contents/Info.plist"
cp "$ROOT"/Sources/GroundworkCore/Resources/*.json "$APP/Contents/Resources/Catalog/"

TMP="$(mktemp -d)"
xcrun --sdk macosx swift "$ROOT/scripts/make-icon.swift" "$TMP/AppIcon.iconset"
iconutil -c icns -o "$APP/Contents/Resources/AppIcon.icns" "$TMP/AppIcon.iconset"
rm -rf "$TMP"

codesign --force --sign - --timestamp=none "$APP"
echo "Built $APP"
