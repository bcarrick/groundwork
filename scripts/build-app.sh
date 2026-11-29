#!/bin/bash
# Builds "Groundwork Native.app" (universal) into build/.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
APP="$ROOT/build/Groundwork Native.app"
CONFIG="${CONFIG:-release}"

echo "Compiling ($CONFIG)..."
xcrun --sdk macosx swift build -c "$CONFIG" --arch arm64 --arch x86_64 --product Groundwork >/dev/null
xcrun --sdk macosx swift build -c "$CONFIG" --arch arm64 --arch x86_64 --product groundwork-mcp >/dev/null
BINDIR="$(xcrun --sdk macosx swift build -c "$CONFIG" --arch arm64 --arch x86_64 --show-bin-path)"
BIN="$BINDIR/Groundwork"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Helpers" "$APP/Contents/Resources/Catalog"
cp "$BIN" "$APP/Contents/MacOS/Groundwork"
# The Claude connector that Claude Desktop / Claude Code launch.
cp "$BINDIR/groundwork-mcp" "$APP/Contents/Helpers/groundwork-mcp"
cp "$ROOT/Tests/GroundworkCoreTests/Fixtures/Sample-Backyard.groundwork.json" "$APP/Contents/Resources/Sample Backyard.json"
cp "$ROOT/App/Info.plist" "$APP/Contents/Info.plist"
cp "$ROOT"/Sources/GroundworkCore/Resources/*.json "$APP/Contents/Resources/Catalog/"

TMP="$(mktemp -d)"
xcrun --sdk macosx swift "$ROOT/scripts/make-icon.swift" "$TMP/AppIcon.iconset"
iconutil -c icns -o "$APP/Contents/Resources/AppIcon.icns" "$TMP/AppIcon.iconset"
rm -rf "$TMP"

codesign --force --sign - --timestamp=none "$APP/Contents/Helpers/groundwork-mcp"
codesign --force --sign - --timestamp=none "$APP"
echo "Built $APP"
