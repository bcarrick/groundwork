# Groundwork Native

A native Mac rewrite of Groundwork, the 3D landscape design app, in Swift, SwiftUI and RealityKit. It opens and saves the same `.groundwork.json` project files as the web version.

This is an early build (phase 1). See [ROADMAP.md](ROADMAP.md) for decisions, architecture and what's done.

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

## What works now

- New, open, save and autosave projects, with undo and redo
- Projects from the web app open unchanged, and saving keeps every field (tested against the web sample project)
- 2D plan: pan with two fingers, pinch or Command-scroll to zoom, click to select, drag to move, Delete to remove
- Draw houses, patios, walkways, driveways, lawns, beds, decks, planters, custom shapes and pergolas as rectangles; walls, retaining walls, fences and hedges as clicked lines
- Place any of the 403 plants and 220 objects from the searchable library
- 3D view with orbit controls, sun shadows and sky lighting
- Inspector for each object type: sizes in feet and inches or meters, materials, colors, roof style and pitch

## Layout

| Path | Contents |
|---|---|
| `Sources/GroundworkCore` | Model, geometry, catalogs, units. No UI; unit tested |
| `Sources/GroundworkApp` | SwiftUI app: documents, plan canvas (AppKit), RealityKit scene, inspector, renderers |
| `Tests/GroundworkCoreTests` | Tests, including a lossless round trip of a web project |
| `App/Info.plist` | App bundle settings |
| `scripts/` | Build script and icon generator |

## Debugging

`GROUNDWORK_DEBUG_SNAPSHOT_DIR=/some/folder` makes each opened document write `plan.png`, `scene.png` and `window.png` to that folder, rendered offscreen.
