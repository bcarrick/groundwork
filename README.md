# Groundwork Native

A native Mac rewrite of Groundwork, the 3D landscape design app, in Swift, SwiftUI and RealityKit. It opens and saves the same `.groundwork.json` project files as the web version.

Phases 1, 1b and 2 are done: the core design loop, Claude support, and 3D fidelity (terrain, materials, plants, objects, roofs, lighting). See [ROADMAP.md](ROADMAP.md). See [ROADMAP.md](ROADMAP.md) for decisions, architecture and what's done.

## Build and run

Requires macOS 15 or later and Xcode.

```bash
scripts/build-app.sh
open "build/Groundwork Native.app"
```

The script builds a universal (Apple silicon and Intel) app, bundles the plant, object and material catalogs, draws the icon, and signs it ad hoc.

Run the tests:

```bash
xcrun --sdk macosx swift test
```

You can also open `Package.swift` in Xcode.

## Releasing

To give the app to people on other Macs, it needs a Developer ID signature and Apple's notarization, or Gatekeeper blocks it. `scripts/release.sh` does both and produces `build/Groundwork-Native-<version>.dmg`.

One-time setup:

1. Join the Apple Developer Program, then create a **Developer ID Application** certificate (developer.apple.com > Certificates, or Xcode > Settings > Accounts > Manage Certificates). It goes into your login keychain.
2. Create an app-specific password at account.apple.com (Sign-In and Security > App-Specific Passwords).
3. Save notary credentials in the keychain. Use your Apple ID and your 10-character team ID; the command asks for the app-specific password:

```bash
xcrun notarytool store-credentials groundwork-notary --apple-id YOUR_APPLE_ID --team-id YOUR_TEAM_ID
```

Then, for each release, set the version in `App/Info.plist` (`CFBundleShortVersionString` and `CFBundleVersion`) and run:

```bash
scripts/release.sh
```

It finds the Developer ID certificate, builds with the hardened runtime, makes and signs the disk image, submits it to Apple, waits for the result, and staples the ticket. `SIGN_IDENTITY` picks a specific certificate and `NOTARY_PROFILE` a different keychain profile. `SIGN_IDENTITY=- SKIP_NOTARIZE=1 scripts/release.sh` runs everything except the Apple steps, for testing.

## What works now

- New, open, save and autosave projects, with undo and redo
- Projects from the web app open unchanged, and saving keeps every field (tested against the web sample project)
- 3D view: drag to orbit, Option-drag or right-drag to pan, scroll or pinch to zoom, F to frame the site
- Walk and fly through the design (switch in the 3D view's corner): W A S D or arrow keys to move, drag to look, Shift to go faster. Walking keeps eye height over terrain, decks and patios, and stops at house walls and fences (gates open); flying goes anywhere above the ground
- 2D plan: pan with two fingers, pinch or Command-scroll to zoom, click to select, drag to move, Delete to remove
- Draw houses, patios, walkways, driveways, lawns, beds, decks, planters, custom shapes and pergolas: drag for a rectangle or click points for any shape. Walls, retaining walls, fences and hedges are clicked lines
- Reshape a selected object: drag corners, drag the round handle in the middle of an edge to curve it, double-click an edge to add a point, Option-click a corner (or right-click it) to delete it
- Place any of the 403 plants and 220 objects from the searchable library
- 3D view with orbit controls: terrain, all 270 procedural materials, 33 plant forms with seasons, all 220 objects, skeleton roofs, doors and windows, fences, decks with framing, coping and curbs
- Environment settings in the inspector (nothing selected): time of day, real sun position by date, season, surroundings, landscape lights, fire, and fog. Dusk and night lighting includes fixtures, fire and glowing windows. Fog shows in the live 3D view only, not in photos, video or other renders
- Terrain tools: sculpt brushes, ground-cover paint, elevation points and lines, overall slope, contours in the plan
- Present menu: saved views, high-resolution photos with effects, and video tours rendered to MP4 with music
- Smart Data: quantities, plant schedule and an editable cost estimate, with CSV export
- Construction documents: markup and cross sections on the plan, sheets with title block, legends, quantities and 3D views, exported as vector PDF, PNG or DXF, or printed
- Plot plan (image or PDF) and DXF import
- View in AR: export a USDZ at real-world or tabletop size, preview it in Quick Look, and send it to an iPhone, iPad or Apple Vision Pro for AR Quick Look; or save a GLB for Android AR, the web, Blender and other 3D apps
- Load Lot from Address: aerial imagery, terrain elevation and building footprints for a real property (the address is sent to OpenStreetMap)
- Inspector for each object type: sizes in feet and inches or meters, materials, colors, roof style and pitch

## Design with Claude

Groundwork Native includes a connector that lets Claude Desktop or Claude Code design in the app, with the same 18 tools as the web version plus `export_ar`, which saves a USDZ for AR Quick Look or a GLB.

1. Choose **Groundwork Native > Add Connector to Claude Desktop**, then restart Claude Desktop. (For Claude Code: `claude mcp add groundwork-native -- "/Applications/Groundwork Native.app/Contents/Helpers/groundwork-mcp"`.)
2. Open or create a project and click **Connect to Claude** in the toolbar. The dot turns green once Claude's connector is running. Groundwork remembers this, so it reconnects next time.
3. Ask Claude to design. If Groundwork is closed, the connector opens it.

Claude works on the project window it opened with new_project, or otherwise the frontmost project window. Each change is one undo step named after the tool (for example "Claude: Add Object").

The connector listens only on your Mac (127.0.0.1, port 7521) and refuses connections from web pages. Set `GROUNDWORK_NATIVE_PORT` for both the app and the connector to use another port.

## Layout

| Path | Contents |
|---|---|
| `Sources/GroundworkCore` | Model, geometry, catalogs, units, Claude tool logic. No UI; unit tested |
| `Sources/GroundworkApp` | SwiftUI app: documents, plan canvas (AppKit), RealityKit scene, inspector, renderers, Claude bridge |
| `Sources/GroundworkConnector` | `groundwork-mcp`, the MCP server Claude starts; bundled in the app's Helpers folder |
| `Tests/GroundworkCoreTests` | Tests, including a lossless round trip of a web project |
| `App/Info.plist` | App bundle settings |
| `scripts/` | Build script and icon generator |

## Debugging

`GROUNDWORK_DEBUG_SNAPSHOT_DIR=/some/folder` makes each opened document write `plan.png`, `scene.png` and `window.png` to that folder, rendered offscreen.
