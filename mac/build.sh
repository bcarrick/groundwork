#!/bin/bash
# Builds Groundwork.app (universal: Apple silicon and Intel) into mac/build/.
# Usage: mac/build.sh            build the web app and the Mac app
#        mac/build.sh --skip-web reuse the existing dist/ folder
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
OUT="$ROOT/mac/build"
APP="$OUT/Groundwork.app"
SDK="$(xcrun --sdk macosx --show-sdk-path)"

if [[ "${1:-}" != "--skip-web" ]]; then
  echo "Building web app..."
  npm run build >/dev/null
fi
[[ -f dist/index.html ]] || { echo "dist/ is missing; run npm run build" >&2; exit 1; }

rm -rf "$APP" "$OUT/obj"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$OUT/obj"

echo "Compiling Swift..."
for arch in arm64 x86_64; do
  xcrun --sdk macosx swiftc -O -swift-version 5 -sdk "$SDK" -target "$arch-apple-macos13.0" \
    -o "$OUT/obj/Groundwork-$arch" "$ROOT"/mac/Sources/*.swift
done
lipo -create -output "$APP/Contents/MacOS/Groundwork" "$OUT/obj/Groundwork-arm64" "$OUT/obj/Groundwork-x86_64"

echo "Packaging..."
cp "$ROOT/mac/Resources/Info.plist" "$APP/Contents/Info.plist"
cp -R "$ROOT/dist" "$APP/Contents/Resources/web"
xcrun --sdk macosx swift "$ROOT/mac/make-icon.swift" "$OUT/obj/AppIcon.iconset"
iconutil -c icns -o "$APP/Contents/Resources/AppIcon.icns" "$OUT/obj/AppIcon.iconset"

# Ad-hoc signature so macOS runs it on this Mac. Distribution to others needs a Developer ID.
codesign --force --sign - --timestamp=none "$APP"
rm -rf "$OUT/obj"
echo "Built $APP"
