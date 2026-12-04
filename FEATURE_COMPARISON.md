# Groundwork Windows — Feature Comparison & Parity Tracker

Tracks feature parity between **Groundwork Windows** (`Tauri v2 + React + TypeScript + Three.js`), **Groundwork Native** (macOS), and **Realtime Landscaping Architect** (Idea Spectrum).

## Supported Now in Groundwork Windows

| Area | Status | Notes |
|---|---|---|
| Project files | Supported | Round-trip `.groundwork.json` & `.gwnative` (format `"groundwork"`, version `1`) with all new optional fields preserved |
| 2D Plan & Editor | Supported | Interactive 2D plan, 3D click-to-select & gizmo, searchable Design Objects list with hide/lock, Standard / CAD / Color Wash plan styles |
| Water Features | Supported (base) | Freeform pools, spas, ponds, and streams with editable depth, water level, tint, liner, coping, entry stairs, spillover weir, spa jets, underwater lighting, terrain basin carving, cross sections, and Smart Data quantities |
| Irrigation | Supported (geometric) | Irrigation pipes, valves, and sprinkler heads on layer `irr` with editable radius, bearing, sweep, GPM, zone, 2D coverage arcs, Smart Data quantities, and DXF `IRRIGATION` export |
| Plants & Libraries | Supported | Procedural plants, 220 3D objects, 270 procedural materials, USDA Hardiness Zone & Currently Used filters, Plant Growth Preview (`plantGrowthYears`), independent crown width (`crownScale`) |
| Imports & Exports | Supported | Import images, DXF, and tabular survey text (CSV/TSV); export `.groundwork.json`, PDF, PNG/JPG, 360° equirectangular JPEG panorama, MP4 video, DXF, CSV, **GLB**, **OBJ**, and **USDZ** |
| Appearance & Environment | Supported | Time of day, real sun position, dusk/night lights & fire, recessed openings, shutters, string lights, snow cover, ground variation, 360° imported panoramic skies |
| Presentation & Estimates | Supported | Saved camera views with per-view lighting (`time`, `sunDate`, `realSun`), `initialCameraID` startup camera, layered Photo-Based Design with PNG export, Smart Data & editable custom estimate lines |
| Assistant Tools (MCP) | Supported | `add_object` supports `pool`, `spa`, `pond`, `stream`, `irrigation_pipe`, `sprinkler`, `irrigation_valve`; `add_opening` supports `recess`; edits & deletes honor object locks |

## Open Gaps & Known Scope Boundaries (Shared with Groundwork Native)

- **Licensed / Original Asset Collections**: Idea Spectrum's exact manufacturer catalogs, plant photo library, CAD symbol collection, and preset library require their own licensed or original asset collections.
- **Advanced Pool Construction & Fluid Animation**: Pools still need advanced construction features such as custom seats and treads, multi-level profiles, glass walls, and animated steam, spillways, flow, and jets. Irrigation coverage is geometric (not hydraulic pressure/flow simulation).
- **Advanced Modeling, Roads & Animated Effects**: The advanced road suite, general 3D modeling tools, projection decals, displacement maps, animated wildlife and snowfall, and animated holiday effects remain open.
- **Additional Import Formats**: Groundwork's native import paths cover USDZ, images, PDF, DXF, and tabular survey text (CSV/TSV). **DWG, FBX, 3DS, DAE, OBJ, SKP**, and direct spreadsheet (`.xlsx`/`.xls`) survey imports remain open. *(Groundwork exports **OBJ**, **GLB**, and **USDZ**.)*
- **Path-Traced Rendering Scope**: Blender Cycles integration covers **stills and panoramas** (Windows launcher pending `path_trace.py` sync from Mac). **Video Storyboard** uses Groundwork's realtime renderer.
- **Captured Property Geometry Accuracy**: Captured geometry combines source measurements with editable estimates. Exact façade geometry, planting species, and property photogrammetry require additional source data. *(Property Capture with Apple MapKit 3D Flyover / Look Around is macOS-only.)*

## Windows-Specific Pending Parity Items

- Sync `path_trace.py` from Mac Native and wire Windows `blender.exe` launch from Present for Cycles stills and panoramas.
- Runtime 3D loader for embedded `importedModels` (USDZ/GLB) and custom PBR texture bundles (`importedMaterials`) — both are currently preserved losslessly in project files.
- Merge the expanded 403-species plant catalog from `public/catalogs/plants.json` into `src/plants/data/`.
- Exact three-point and tangent arc drawing tools in the 2D plan editor.
- Optional standalone Windows MCP helper (`groundwork-mcp.exe`) and Authenticode code signing.
