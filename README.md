# Groundwork

Groundwork is a browser-based 3D landscape and outdoor living design app. You draw in 2D, design in 3D, present to clients, and produce construction plans from the same project file. Its feature set follows VizTerra (Structure Studios), but it is an original implementation. All materials, plants and 3D objects are generated in code, so there are no third-party assets.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5178. Use a desktop browser with WebGL2; Chrome is recommended for MP4 export.

To create a production build in `dist/`:

```bash
npm run build
```

## Workflow stages

| Stage | What you can do |
|---|---|
| Property | Enter client info, lot size, units and USDA zone. Load a lot from an address (GIS: aerial imagery, terrain, building footprints). Draw a property line or enter bearings and distances. Import a plot plan image or DXF and scale it from two points. Add labels and guides. |
| House | Draw house footprints. Set wall height (one story, two story, or roof-only patio cover), hip, gable, shed or flat roofs with pitch, overhang and per-side gables, and add doors, windows, sliders and garage doors. |
| Walls & Fences | Draw walls, retaining walls with backfill, fences in 13 styles, railings and hedges. Add pillars and caps, gates, and presets. Walls step or slope with the terrain. |
| Terrain | Set a single slope, add elevation points and terrain (contour) lines, sculpt in 3D (raise, lower, smooth, flatten), and paint ground cover. View contours, a slope map, and cut/fill volumes. |
| Hardscape & Decks | Draw patios, walkways, driveways, steps, lawn, bed and gravel areas, coping and borders, concrete score lines, carved holes, and wood decks with real boards, framing, skirt, railings and stairs. Includes steps with a code check and outdoor kitchen islands. |
| Planters | Raised or sunken planters with curbs and fill volume. |
| Shapes & Pergolas | Custom extruded shapes (bevel or bullnose edges, per-point heights, tilt upright, fire feature), pergolas and patio covers (solid, louvered, polycarbonate, shade cloth), and string lights. |
| Plants | Roughly 230 species with zone filtering, container sizes and plan symbols. |
| Objects | 220 objects: furniture, kitchen appliances, fire features, lights, shade structures, decor, play equipment, vehicles, people and more. You can change object colors and add 3D images. |
| Materials | 270 procedural materials, applied by clicking. Includes tint, rotation, scale, and texture import. |
| Time & Lights | Day, dusk and night, true sun position by date and location, sky, surroundings, seasons, and automatic night lighting and fire. |
| Present | Saved camera locations, photos up to 8K with artistic effects and captions, a video storyboard rendered to MP4 with music, presentation mode with walk/fly and ambient sound, WebXR VR/AR, and GLB/USDZ export for AR. |
| Smart Data | Automatic quantities per category, selected-object data, a plant schedule, and an editable cost estimate with CSV export. |
| Construction | Markup layers (electrical, plumbing, gas, irrigation), dimensions, callouts, symbols, revision clouds, cross sections, and A/B triangulation. Lay out pages with plan views at engineering scales, title block, north arrow, scale bar, legends, quantity tables and 3D views. Export PDF, PNG/JPG and DXF, or print. |

Projects are saved in the browser (IndexedDB), with autosave revisions. They can be exported or imported as `.groundwork.json` files.

## Mac app

The `mac/` folder contains Groundwork for Mac, a native Swift app that runs this same web app in Apple's WebKit engine with a real menu bar, native Save and Open panels, and macOS printing. Build it with `mac/build.sh`. See [mac/README.md](mac/README.md).

## Design with Claude

The `mcp/` folder contains a connector that lets Claude Desktop or Claude Code design in Groundwork. Claude adds houses, patios, plants and more in the live app, and renders views to check its work. See [mcp/README.md](mcp/README.md) for setup.

## Differences from VizTerra

- It runs in the browser instead of as a Windows desktop app.
- GIS uses free public sources. Parcel lines are not available, so you trace them over the aerial image.
- DWG files must be converted to DXF before import.
- Lighting uses real-time rasterization rather than ray tracing.
- AR uses WebXR or exported USDZ/GLB files instead of a native iPad app.

## Code map

- `src/model`: project data model, object factories, site and elevation resolver
- `src/terrain`: heightfield (slope, RBF constraints, sculpt, grading), contours
- `src/geom`: arc-capable paths, Clipper offsets and booleans, triangulation
- `src/three`: 3D viewport, scene sync, builders per object type, environment, effects
- `src/plan`: 2D plan renderer and interactive canvas
- `src/app`: store (undo/redo), tools, snapping, commands, persistence, templates
- `src/materials`, `src/plants`, `src/items`: procedural libraries
- `src/data`, `src/construction`, `src/presentation`, `src/gis`: finalize-stage features
- `src/ui`: React UI
