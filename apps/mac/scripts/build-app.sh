#!/bin/bash
# Builds "Groundwork Native.app" (universal) into build/.
#
# Signing: ad hoc by default (runs on this Mac only). Set SIGN_IDENTITY to a
# "Developer ID Application: ..." certificate to sign for distribution with the hardened
# runtime and a secure timestamp, as notarization requires (scripts/release.sh does this).
# HARDENED=1 turns on the hardened runtime for ad hoc builds too, to test it locally.
# ARCHS="arm64" builds for Apple silicon only, about twice as fast (CI uses it for test builds); the default is
# universal (arm64 and x86_64).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
APP="$ROOT/build/Groundwork Native.app"
CONFIG="${CONFIG:-release}"
ARCH_FLAGS=()
for arch in ${ARCHS:-arm64 x86_64}; do ARCH_FLAGS+=(--arch "$arch"); done

echo "Compiling ($CONFIG)..."
xcrun --sdk macosx swift build -c "$CONFIG" "${ARCH_FLAGS[@]}" --product Groundwork >/dev/null
xcrun --sdk macosx swift build -c "$CONFIG" "${ARCH_FLAGS[@]}" --product groundwork-mcp >/dev/null
xcrun --sdk macosx swift build -c "$CONFIG" "${ARCH_FLAGS[@]}" --product groundwork-snapshot >/dev/null
BINDIR="$(xcrun --sdk macosx swift build -c "$CONFIG" "${ARCH_FLAGS[@]}" --show-bin-path)"
BIN="$BINDIR/Groundwork"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Helpers" "$APP/Contents/Resources/Catalog"
cp "$BIN" "$APP/Contents/MacOS/Groundwork"
# The Claude connector that Claude Desktop / Claude Code launch.
cp "$BINDIR/groundwork-mcp" "$APP/Contents/Helpers/groundwork-mcp"
# Renders Apple Maps snapshots for Property Capture out of process (a MapKit crash can't take the app down).
cp "$BINDIR/groundwork-snapshot" "$APP/Contents/Helpers/groundwork-snapshot"
cp "$ROOT/Tests/GroundworkCoreTests/Fixtures/Sample-Backyard.groundwork.json" "$APP/Contents/Resources/Sample Backyard.json"
cp "$ROOT/App/Info.plist" "$APP/Contents/Info.plist"
cp "$ROOT"/Sources/GroundworkCore/Resources/*.json "$APP/Contents/Resources/Catalog/"
# Property Capture's lidar analysis, run in a Python environment the app sets up on first use.
cp "$ROOT/Sources/GroundworkCore/Resources/lidar_analyze.py" "$APP/Contents/Resources/"
cp "$ROOT/Sources/GroundworkCore/Resources/path_trace.py" "$APP/Contents/Resources/"
# The web app's project conversion code, run through JavaScriptCore for account sync (generated there).
cp "$ROOT/Sources/GroundworkCore/Resources/web-interop.js" "$APP/Contents/Resources/"

TMP="$(mktemp -d)"
xcrun --sdk macosx swift "$ROOT/scripts/make-icon.swift" "$TMP/AppIcon.iconset"
iconutil -c icns -o "$APP/Contents/Resources/AppIcon.icns" "$TMP/AppIcon.iconset"
rm -rf "$TMP"

IDENTITY="${SIGN_IDENTITY:--}"
if [ "$IDENTITY" = "-" ]; then
    FLAGS=(--timestamp=none)
    [ "${HARDENED:-0}" = 1 ] && FLAGS+=(--options runtime)
else
    FLAGS=(--timestamp --options runtime)
fi
# Inside out: the helper first, then the app.
codesign --force --sign "$IDENTITY" "${FLAGS[@]}" "$APP/Contents/Helpers/groundwork-mcp"
codesign --force --sign "$IDENTITY" "${FLAGS[@]}" "$APP/Contents/Helpers/groundwork-snapshot"
codesign --force --sign "$IDENTITY" "${FLAGS[@]}" "$APP"
codesign --verify --strict --verbose=1 "$APP"
echo "Built $APP (signed: $IDENTITY)"
