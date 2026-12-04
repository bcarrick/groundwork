# Groundwork Windows Roadmap

Porting plan from `groundwork-native` (Swift / SwiftUI / RealityKit) to a fast native Windows desktop app using **Tauri v2 + TypeScript + Three.js**.

## Architectural Decisions

| Topic | Decision |
|---|---|
| Shell & Installer | Tauri v2 (Rust backend + Windows WebView2) packaged as NSIS `.exe` and `.msi` |
| 3D Engine | Three.js (WebGL2 / future WebGPU) with instanced meshes for plants and objects |
| 2D Plan Canvas | HTML5 Canvas2D / WebGL overlay with pan, zoom, snapping, and arc handles |
| File Format | `.groundwork.json` v1 — 100% round-trip compatible with Groundwork Native (Mac) |
| Catalogs | Shared JSON files (`plants.json`, `items.json`, `materials.json`, `wall-presets.json`) |
| AI Assistants | Rust stdio MCP helper (`groundwork-mcp.exe`) bridging Claude / ChatGPT to the desktop app |

## Phases

### Phase 1: Foundation & File Round-Trip
- [x] Tauri v2 + Vite + TypeScript + Three.js scaffold
- [x] Shared catalog JSONs and sample fixture copied from `groundwork-native`
- [x] `.groundwork.json` v1 TypeScript schema and native Windows open/save dialogs
- [x] Starter 3D viewport with orbit controls and placeholder geometry
- [ ] Full undo/redo command stack and autosave
- [ ] Arc-aware path math (`b = tan(sweep/4)`), polygon booleans, offsets, triangulation
- [ ] Interactive 2D plan canvas (select, draw, drag corners, curve edges)
- [ ] Object inspector and searchable Plant / Object / Material library panels

### Phase 2: 3D Fidelity & Terrain
- [ ] Port procedural material generators (270 materials: albedo, normal, roughness maps via Canvas / Web Workers)
- [ ] Port procedural plant models (33 forms, seasons, instanced rendering)
- [ ] Port all 220 procedural object models with color slots and emissive fixtures
- [ ] Terrain heightfield: slope, elevation points/lines, sculpt brushes, paint strokes, contours, grading
- [ ] Straight-skeleton roofs (hip, gable, shed, flat), house openings, decks with framing, fences/gates, walls/coping
- [ ] Environment lighting: time of day, real sun position, dusk/night fixtures, surroundings, walk & fly camera

### Phase 3: Workflows, Export & Assistants
- [ ] Smart Data: quantities, plant schedule, editable cost estimate, CSV export
- [ ] Construction documents: markup layers, cross sections, page sheets, vector PDF / PNG / DXF export
- [ ] 3D model export: GLB (glTF 2.0) and OBJ via Three.js exporters
- [ ] Load Lot from Address (OpenStreetMap, Esri/USGS aerial imagery, Terrarium elevation, Overpass footprints)
- [ ] Windows MCP helper (`groundwork-mcp.exe`) in Rust for Claude Desktop, Claude Code, and ChatGPT Tunnel
- [ ] Code signing & GitHub Actions Windows release workflow
