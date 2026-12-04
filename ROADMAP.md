# Groundwork Windows Roadmap

Groundwork Windows wraps the full React + TypeScript + Three.js Groundwork engine in a native **Tauri v2** Windows desktop shell with automated one-click NSIS/MSI installer builds.

## Status

### Phase 1: Full App + One-Click Windows Installer (Done)
- [x] Tauri v2 Rust shell with Windows NSIS (`currentUser`, silent WebView2 bootstrapper) & MSI bundles
- [x] Groundwork app icons (`32x32.png`, `128x128.png`, `128x128@2x.png`, multi-size `icon.ico`)
- [x] GitHub Actions cloud build workflow (`.github/workflows/build-windows.yml`)
- [x] Full React + TypeScript + Three.js Groundwork engine integrated (`src/`)
- [x] Native Windows Open/Save dialogs wired for `.groundwork.json`, `.gwnative`, PDF, PNG/JPG, DXF, CSV, GLB, USDZ, and MP4 exports

### Phase 2: Realtime Landscaping Architect & Mac Native Parity (Done)
- [x] **Schema v1 compatibility**: round-trip support for `hardscape.water`, `opening.recess`, `house.facadeDetail`, `plant.crownScale` & `estimatedExisting`, `item.modelAsset` & `modelSize`, irrigation markup (`irr` layer: `irrigationPipe`, `sprinkler`, `irrigationValve`), `planAppearance`, `photoDesign`, `importedModels`, `importedMaterials`, `initialCameraID`, `customEstimateItems`, `env.plantGrowthYears`, `env.groundVariation`, `env.snowCover`, `env.importedSky`, and `SavedCamera.sunDate`/`realSun`
- [x] **Water features**: freeform pools, spas, ponds, and streams with editable depth, water level, tint, liner, coping, entry stairs, spillover weir, spa jets, underwater lighting, terrain basin carving, cross sections, 2D plan rendering, DXF `WATER` layer, and Smart Data / estimate quantities
- [x] **Irrigation**: pipes, valves, and sprinkler heads with editable radius, bearing, sweep, GPM flow, zone, 2D coverage arcs, Smart Data / estimate quantities, and DXF `IRRIGATION` layer export
- [x] **Editor & Plants**: searchable Design Objects list with visibility/lock toggles, CAD & Color Wash plan styles, USDA Hardiness Zone & Currently Used plant filters, Plant Growth Preview (`plantGrowthYears`), independent crown spread (`crownScale`), recessed openings, shutters, string lights
- [x] **Imports & Appearance**: CSV/TSV survey elevation import, snow cover shader, ground variation anti-repetition, imported 360° panoramic skies
- [x] **Presentation & Estimates**: 360° equirectangular JPEG panorama export, saved-view lighting (`sunDate`/`realSun`), initial camera launch (`initialCameraID`), layered Photo-Based Design with PNG export, editable custom estimate lines (labor/delivery/permits)
- [x] **Assistant tools**: `add_object` extended with `pool`, `spa`, `pond`, `stream`, `irrigation_pipe`, `sprinkler`, `irrigation_valve`; opening `recess` support; lock enforcement in `update_object`, `add_opening`, and `delete_objects`

### Phase 3: Remaining Follow-Ups
- [ ] Blender Cycles Windows launcher (reuse `path_trace.py` once committed from Mac Mini's `groundwork-native` working tree)
- [ ] Embedded USDZ/GLB runtime loader & custom PBR texture bundle importer UI (schema preserved losslessly today)
- [ ] Merge the expanded 403-species plant catalog from `public/catalogs/plants.json` into `src/plants/data/`
- [ ] Wavefront OBJ export & exact 3-point / tangent arc drawing tools
- [ ] Optional Windows MCP helper (`groundwork-mcp.exe`) & Authenticode code signing
