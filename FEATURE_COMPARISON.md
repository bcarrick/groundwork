# Groundwork and Realtime Landscaping Architect

This comparison uses Idea Spectrum’s Architect overview, pool and spa page, 2026 release notes, and help contents. [Product overview](https://ideaspectrum.com/professional-landscape-software/) · [Pool and spa design](https://ideaspectrum.com/swimming-pool-design-software/) · [2026 features](https://ideaspectrum.com/new-landscape-design-software/) · [Help](https://ideaspectrum.com/help/realtime/realtime-landscaping-plus-pro-and-architect.html)

| Workflow | What Groundwork already had | What this update adds |
| --- | --- | --- |
| Plan and 3D editing | Split plan and orbit views, outline and edge editing, measurements, and true DXF arcs | Click a 3D object to inspect it, choose CAD linework or color wash, create exact three-point and tangent arcs, and manage selection, visibility and locks in Design Objects |
| Houses and hardscape | House footprints, roof profiles, decks and railings, patios, paths, driveways, retaining walls, pergolas and kitchens | Editable recessed openings, shutters, and façade trim. Property Capture builds an editable façade from the footprint, known materials and storeys, and estimated door and window locations |
| Pools, spas and water | General hardscape, terrain and materials | Freeform pools, spas, ponds and streams with editable depth, liner, coping, elevation, entry stairs, spillover and fountain effects. Water features cut through terrain and ordinary hardscape and appear in sections and material quantities |
| Irrigation | Irrigation markup layer and generic utility lines | Pipe runs, valves and sprinkler heads with editable bearing, sweep and radius. Coverage is drawn to scale and included in DXF. Smart Data counts fixtures and measures pipe |
| Plants | Searchable plant catalog, mature dimensions, seasonal 3D models and planting schedules | Hardiness-zone filtering, estimated growth from placed size, currently used catalog filters, and lidar crown width and height for captured trees |
| Terrain and survey | Sculpting, contours, aerial basemaps, elevation grids and DXF or PDF/image tracing | Import CSV or tab-delimited survey points, center or fit them to the site, preserve the datum or zero at the lowest point |
| Materials, models and light | Procedural materials, objects, landscape fixtures, time of day, and real sun | Embedded USDZ assets and PBR texture imports, wider ground texture variation, snow cover, imported panoramic skies, recessed-window reflections, and globe, holiday and icicle string-light layouts |
| Client presentation | Saved views, photos and effects, storyboard MP4 with captions and music, vector PDF sheets and 3D exports | Layered design over a property photo with catalog cutouts and PNG export, saved-view lighting, equirectangular JPEG export, and Blender Cycles rendering for perspective photos and spherical panoramas |
| Quantities and quoting | Automatic materials and planting schedules, estimate overrides, and CSV export | Water and irrigation quantities and editable custom estimate lines for labor, delivery, excavation and other charges |

## Remaining parity gaps

- Idea Spectrum’s exact manufacturer catalogs, plant photo library, CAD symbol collection, and preset library require their own licensed or original asset collections.
- Pools still need advanced construction features such as custom seats and treads, multi-level profiles, glass walls, and animated steam, spillways, flow and jets. Irrigation coverage is geometric.
- The advanced road suite, general 3D modeling tools, projection decals, displacement maps, animated wildlife and snowfall, and animated holiday effects remain open.
- Groundwork’s native import paths cover USDZ, images, PDF, DXF and tabular survey text. DWG, FBX, 3DS, DAE, OBJ, SKP and direct spreadsheet survey imports remain open. Groundwork exports OBJ.
- Blender Cycles integration covers stills and panoramas. Video Storyboard uses Groundwork’s realtime renderer.
- Captured geometry combines source measurements with editable estimates. Exact façade geometry, planting species, and property photogrammetry require additional source data.

## In Groundwork

Start with **Draw → Shapes** for water features and **Draw → Irrigation** for layout and coverage. **Project Settings → Site** contains survey, model and material imports. **Present** contains photo composition, panoramas, and path tracing. Path tracing runs locally using Blender. On a captured property, **Present → Saved Views → Property Approach** returns you to the ground-level framing.
