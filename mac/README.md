# Groundwork for Mac

A native Mac app for Groundwork. It's a Swift (AppKit) app that runs the same web app in Apple's WebKit engine and adds the Mac pieces a web page can't provide:

- Its own window, Dock icon and menu bar (File, Edit, View, Window, Help) with standard shortcuts
- Native Save panels for every export (project files, PDF, PNG, DXF, GLB/USDZ, photos, MP4 video)
- Native Open panels for imports, and native alerts, confirmations and prompts
- Printing through the macOS print dialog
- Works offline (address lookup and aerial imagery still need internet)
- Unsaved changes are saved when you quit

The app is about 5 MB and runs on Apple silicon and Intel Macs with macOS 13 or later.

## Build

Requires Xcode (for the macOS SDK and Swift compiler) and Node.js.

```bash
mac/build.sh
```

This builds the web app (`npm run build`), compiles the Swift sources for both architectures, bundles `dist/` into the app, draws the icon, and signs the app ad hoc. The result is `mac/build/Groundwork.app`. Copy it to `/Applications` to install.

Use `mac/build.sh --skip-web` to reuse an existing `dist/` folder.

## How it works

| File | Purpose |
|---|---|
| `Sources/main.swift` | App entry point, menu bar, quit handling, debug endpoints |
| `Sources/MainWindow.swift` | Window and WKWebView; Save/Open panels, alerts, printing, links, downloads |
| `Sources/LocalServer.swift` | Small HTTP server on `127.0.0.1:7531` that serves the bundled web app |
| `Resources/Info.plist` | Bundle settings |
| `make-icon.swift` | Draws the app icon |
| `../src/platform/mac.ts` | Web side: detects the Mac app and sends saves, printing and menu commands to it |

The app serves its web files over `http://127.0.0.1:7531` instead of `file://`. That gives the page a secure context (needed for video encoding) and a fixed origin, so saved projects stay in the same storage between launches. Projects are stored in WebKit's storage for the app, separate from any browser. To move projects between the browser and the Mac app, export a `.groundwork.json` file and import it on the other side.

If port 7531 is busy, the app uses a temporary port and its saved projects won't be visible until 7531 is free again.

## Claude connector

**Connect to Claude** works in the Mac app the same way as in a browser. The connector (`mcp/server.mjs`) accepts connections from `http://127.0.0.1:7531`. Claude Desktop must be running so the connector is started.

## Distribution

The app is signed ad hoc, which is enough to run it on the Mac that built it. To give it to other people without macOS security warnings, sign it with an Apple Developer ID certificate and notarize it with Apple (requires an Apple Developer Program membership). Until then, recipients must right-click the app and choose **Open** the first time.

## Debugging

Run the app from Terminal with debug mode on:

```bash
GROUNDWORK_DEBUG=1 mac/build/Groundwork.app/Contents/MacOS/Groundwork
```

This prints the page's console output and enables test endpoints on the local server: `/__debug/eval` (POST JavaScript), `/__debug/logs`, `/__debug/snapshot`, `/__debug/menu?cmd=...` and `/__debug/sheet`. Set `GROUNDWORK_DEBUG_SAVE_DIR=/some/folder` to write exports there instead of showing the Save panel. You can also inspect the page with Safari's Web Inspector: in Safari, turn on the Develop menu (Settings > Advanced), then choose Develop > your Mac's name > Groundwork.
