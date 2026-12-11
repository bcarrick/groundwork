# Groundwork

Groundwork is a browser-based 3D landscape and outdoor living design app. You draw in 2D, design in 3D, present to clients, and produce construction plans from the same project file. Its feature set follows VizTerra (Structure Studios), but it is an original implementation. All materials, plants and 3D objects are generated in code, so there are no third-party assets.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5178. Use a desktop browser with WebGL2; Chrome is recommended for MP4 export.

To create a production build in `apps/web/dist/`:

```bash
npm run build
```

## Repository layout

This repo is an npm workspaces monorepo. The Studio app is written once and each platform is a thin shell around it.

- `packages/studio`: the shared app (`src/`), its unit tests and the native interop entry. It imports two modules by name that each shell provides: `@groundwork/edition` (implements `src/app/editionTypes.ts`: sign-in, cloud sync, Field inbox, AI designer) and `@groundwork/platform` (file dialogs, disk access, native HTTP, LiDAR).
- `apps/web`: the web app. `edition.tsx` and `platform.ts` (browser implementations), `vite.config.ts` (which sets the two aliases), and the Firebase config, rules and rules tests. Run Firebase commands from this folder.
- `apps/windows`: Groundwork Windows. `edition.tsx`, `platform.ts` (Tauri), `src-tauri/` and its installer workflow (`.github/workflows/release-windows.yml`, tags `windows-v*`). See [apps/windows/README.md](apps/windows/README.md).
- `apps/field`: Groundwork Field (site visits on iOS and Android, `src/field`) and Field's copy of Studio (`edition.tsx`, the `field` edition, with the web platform layer). Its release workflow is `.github/workflows/release-field.yml` (tags `field-v*`). See [apps/field/README.md](apps/field/README.md).
- `apps/mac`: Groundwork Native, the Swift/SwiftUI/RealityKit Mac app (its own Swift package). It loads catalogs, the interop bundle and the LiDAR script generated from the shared code. Workflows: `checks-mac.yml` (tests on PRs that change it) and `release-mac.yml` (signed, notarized DMG on main pushes and `mac-v*` tags). See [apps/mac/README.md](apps/mac/README.md).
- `mcp/`: the design connector. `scripts/`: exports to Groundwork Native (`apps/mac`).

Each shell type-checks the shared code against its own edition and platform layer: `npm run typecheck` at the root checks them all.

## Workflow stages

| Stage | What you can do |
|---|---|
| Property | Enter client info, lot size, units and USDA zone. Load a lot from an address (GIS: aerial imagery, terrain, building footprints), or run Property Capture (below). Import survey elevations from CSV/TSV. Draw a property line or enter bearings and distances. Import a plot plan image or DXF and scale it from two points. Add labels and guides. |
| House | Draw house footprints. Set wall height (one story, two story, or roof-only patio cover), hip, gable, shed or flat roofs with pitch, overhang and per-side gables, and add doors, windows, sliders and garage doors. |
| Walls & Fences | Draw walls, retaining walls with backfill, fences in 13 styles, railings and hedges. Add pillars and caps, gates, and presets. Walls step or slope with the terrain. |
| Terrain | Set a single slope, add elevation points and terrain (contour) lines, sculpt in 3D (raise, lower, smooth, flatten), and paint ground cover. View contours, a slope map, and cut/fill volumes. |
| Water | Freeform pools, spas, ponds and streams with depth, water level, tint, liner, coping, entry stairs, spillover weir, spa jets and underwater lights. The terrain is carved for the basin. |
| Hardscape & Decks | Draw patios, walkways, driveways, steps, lawn, bed and gravel areas, coping and borders, concrete score lines, carved holes, and wood decks with real boards, framing, skirt, railings and stairs. Includes steps with a code check and outdoor kitchen islands. |
| Planters | Raised or sunken planters with curbs and fill volume. |
| Shapes & Pergolas | Custom extruded shapes (bevel or bullnose edges, per-point heights, tilt upright, fire feature), pergolas and patio covers (solid, louvered, polycarbonate, shade cloth), and string lights. |
| Plants | 403 species with USDA zone and "currently used" filters, container sizes, plan symbols, a growth preview by year, Smart Auto-Populate for planting beds, and spacing along a path. |
| Irrigation | Pipes, valves and sprinkler heads (radius, bearing, sweep, GPM, zone) with coverage arcs in the plan, quantities and a DXF `IRRIGATION` layer. |
| Objects | 220 objects: furniture, kitchen appliances, fire features, lights, shade structures, decor, play equipment, vehicles, people and more. You can change object colors and add 3D images. |
| Materials | 270 procedural materials, applied by clicking. Includes tint, rotation, scale, and texture import. |
| Time & Lights | Day, dusk and night, true sun position by date and location, sky, surroundings, seasons, snow cover, imported 360° skies, and automatic night lighting and fire. |
| Present | Saved camera locations (each with its own lighting), photos up to 8K with artistic effects and captions, 360° panoramas, layered Photo Design over client photos, a video storyboard rendered to MP4 with music, presentation mode with walk/fly and ambient sound, WebXR VR/AR, and GLB/USDZ/OBJ export. |
| Smart Data | Automatic quantities per category, selected-object data, a plant schedule, an editable cost estimate with custom line items (labor, delivery, permits) and CSV export, a live budget gauge, site compliance checks, sun and drainage analysis, and a bloom calendar. |
| Clients & Proposals | A client directory and drag-and-drop project pipeline (lead to done), branded proposal PDFs with Good / Better / Best options, plant tear sheets, a proposal email draft, and CSV export for Jobber, QuickBooks, HubSpot or Excel. |
| Construction | Markup layers (electrical, plumbing, gas, irrigation), dimensions, callouts, symbols, revision clouds, cross sections, and A/B triangulation. Lay out pages with plan views at engineering scales, title block, north arrow, scale bar, legends, quantity tables and 3D views. Export PDF, PNG/JPG and DXF, or print. |

## Sign-in and cloud storage

Groundwork is private: it opens only after signing in with Google, for the owner (`OWNER_EMAIL` in `src/cloud/firebase.ts`) and the people on the access list. Admins edit that list on the fly from **Manage access** (the people icon by the account on Home): add a Google address as a Member or Admin, change a role, or remove someone; it's stored in Firestore at `access/{email}` and enforced on the server by `firestore.rules`, so no redeploy is needed. Each account's projects and clients are stored in Firestore under `users/{uid}`, with the browser's IndexedDB as a fast offline copy (one set of databases per account), so they follow you to any computer. Projects saved in a browser before sign-in existed move into the first account that signs in there. Rendered photos and videos stay on the device.

Firebase setup: Google sign-in enabled, `groundwork-apc.web.app` (and any other host) under Authentication → Authorized domains, and a Firestore database.

Projects save automatically in the browser (IndexedDB) a moment after each change, and a rolling set of backup snapshots is kept. The Home screen lists them with search, sorting, and Rename, Duplicate, Download and (undoable) Delete on each card; drop a project file anywhere on Home to open it. **Export** saves a `.gwnative` file, which opens in Groundwork on the web, on Windows (Groundwork Windows) and on Mac (Groundwork Native); **Open** reads `.gwnative` and `.groundwork.json` from any of them. Fields the apps store differently are converted on save and open (`src/app/interop.ts`), and fields only one app knows are carried through untouched.

## Field visits

**Field visits** on Home lists the visits saved in Groundwork Field on a phone for the signed-in account, newest first, from Firestore `users/{uid}/fieldVisits/{visitId}` (version 1: `schemaVersion`, `title`, `revision`, `projectId`, `updatedAt`, `bytes`, `packageId`). Each row shows the CRM project the visit is linked to (or that it's unlinked, or linked to a project that isn't in your projects). **Import design** downloads the visit's ZIP from Storage at `users/{uid}/fieldVisits/{visitId}/{packageId}` and opens the `.gwnative` design inside it with the normal project-file parser. Imports are kept per visit revision: importing the same revision again opens the earlier import, and a newer revision becomes a new project, so edits are never overwritten. A visit linked to a CRM project becomes a new design for the same client; the linked project only gains one activity entry. Code: `src/cloud/fieldVisitModel.ts`, `src/cloud/fieldVisits.ts`, `src/app/fieldVisitImport.ts`, `src/ui/FieldVisits.tsx`.

Firebase setup (from `apps/web`): Storage enabled, `storage.rules` deployed (`firebase deploy --only storage,firestore:rules`), and CORS on the bucket allowing GET from the app's hosts (the browser downloads packages directly), for example with `gsutil cors set cors.json gs://<bucket>`.

Tests: `npm test` (unit tests, including importing a fictional ZIP and the inbox's states) and `npm run test:rules` (Firestore and Storage rules in the emulators; needs Java).

## Working in the editor

With nothing selected, the right-hand inspector shows Project Settings in four tabs: **Site** (lot size, site data imports, terrain), **Scene** (time of day, lighting, sky and season), **Analysis** (setbacks, sun hours, drainage) and **Details** (client, pipeline, object list). Only the most-used section of each tab starts open; the others collapse to a one-line summary and remember whether you opened them.

The first time you use each tool, shape or mode, a short tip explains it and lists its keys (⌘ on a Mac, Ctrl elsewhere). Each tip shows once; turn tips off, or show them all again, under Settings → Tool tips. The tips live in `src/ui/tips.tsx`, and Groundwork Windows and Groundwork Native use the same ids and text.

## Phones and tablets

On phones and touch tablets (up to iPad Pro size), Groundwork opens a touch-friendly viewer instead of the editor: orbit and pinch the 3D view or pan the plan, tap anything to see what it is, jump between saved views and times of day, and see the estimate. The design itself is view-only there; client details, notes, the pipeline stage and the project name can be edited, and they save and sync as usual. Home becomes a single column. Add `?layout=desktop` (or tap "open the full editor") to use the full editor on a tablet with a keyboard and mouse, and `?layout=auto` to go back.

## Property Capture

**Capture Property** (Home screen, or Site → Capture Property from Address) searches an address, lets you click the right building on the aerial, and collects:

- Esri aerials (plain, annotated with outlines, lot, scale bar and north arrow, and a close-up), USGS public-domain aerials and a 300 m OpenStreetMap street map
- the building outline and tags (USA Structures, with OpenStreetMap as a fallback), nearby buildings and site features, and county parcel and assessor details where the county publishes them
- 1 m USGS 3DEP bare-earth terrain (Terrarium fallback) and the slope
- optional Google Street View photos, Google Static satellite imagery and Google 3D views (`3d-orbit/`, Photorealistic 3D Tiles, taken landscape first: the lot and its trees, the yard from above and low, then the house), using your own Google Maps API key (stored only in your browser)
- contact sheets, `metadata.json` and a `context.md` with the prompt for building the property in Groundwork through its MCP tools
- a Groundwork design with the aerial, terrain, the house from its outline (with windows and a street-side door), neighbors, and a saved view for each Street View photo and key 3D view

**Open in Groundwork** opens the design right away. **Download ZIP** saves everything as `<address>.groundwork.zip`, the same folder layout Groundwork Windows and Groundwork Native write. The USGS LiDAR point-cloud analysis needs Python on the computer, so it's only in the desktop apps.

### Turning on the Google sources (Street View, satellite, 3D views)

One Google Maps Platform API key covers all three. Groundwork Native (Mac) gets its 3D views from Apple Flyover instead and doesn't need Map Tiles API.

1. In the [Google Cloud console](https://console.cloud.google.com/), pick or create a project and turn on billing. Google asks for a card, but the free monthly usage covers normal use.
2. Under **APIs & Services → Library**, enable **Street View Static API**, **Maps Static API** and **Map Tiles API** (Map Tiles API is the one for the 3D views).
3. Under **APIs & Services → Credentials**, create an API key, or use the one you already have for Street View. If the key is limited to certain APIs, add **Map Tiles API** to its list. On the web app, if you limit the key by website, allow the site's address. Groundwork Windows sends requests from the app itself, so a website limit doesn't apply there.
4. In **Capture Property**, turn on **Street View**, **Google Satellite** or **Google 3D views**, and paste the key into **Google API Key**. It's stored only on this computer.

Cost: each capture makes one billed 3D Tiles request, plus one per Street View photo and one for the satellite image. Google's free monthly usage is 1,000 3D Tiles captures and 10,000 Street View and Static Maps requests ([pricing](https://developers.google.com/maps/billing-and-pricing/pricing)). With no key, or if Google refuses a request, those steps are skipped and `context.md` says what to enable. Google's imagery stays under its terms: keep it for your own reference and modeling, and don't republish it.

## AI proposal options (Gemini, in the app)

Open a project (usually a Property Capture "before"), then **Assistants → AI Proposal Options…**. Type what the client told you (prefilled from the project and client notes and any open revision items) and pick Good, Better, Best and/or Custom. Gemini reads the design and the aerial plan, then drafts a brief and one option per tier, each with a scope list and a target price. You can edit them before building. **Build** copies the "before" once per option (the original stays untouched) and Gemini builds each option live in the editor. Each copy is saved as a linked design option with its tier set, ready for Proposal Studio. **Edit Design with AI…** applies a plain-language change to the open design instead. Every change is one undo step.

Gemini calls the same design tools as the MCP connector (`runAgentTool` in `src/agent/agentTools.ts`), declared in `src/ai/toolDeclarations.ts`; no local connector is needed. It runs through Firebase AI Logic with the Gemini Developer API (`src/ai/gemini.ts`). Setup:

1. Firebase console → AI Services → AI Logic → **Get started**, and choose the Gemini Developer API in the separate free-tier project `armstrong-property-care-ai` (no billing; `aiApp` in `src/cloud/firebase.ts`). Storage, Firestore and Auth stay on `armstrong-property-care-55f43`.
2. App Check (Security → App Check): register a reCAPTCHA Enterprise key for the web app and put its site key in `APP_CHECK_SITE_KEY` in `src/cloud/firebase.ts`. On localhost the debug provider is used: copy the debug token from the browser console and add it under **Manage debug tokens**.
3. The model defaults to `gemini-3.1-flash-lite` (single source: `ai-model.txt`, checked by `npm test`), with `gemini-3.5-flash-lite` and `gemini-3.8-flash` as fallbacks when a daily pool runs out. To try another model in one browser, set `localStorage['groundwork.aiModel']`.

## Design with AI assistants

The `mcp/` folder contains a connector that lets Claude (Desktop or Code), ChatGPT (Codex) or Gemini (Antigravity) design in Groundwork. The assistant adds houses, patios, pools, plants and more in the live app, and renders views to check its work. In the app, the top-bar **Assistants** menu turns each assistant on, and **Set Up Assistants…** shows copy-ready setup for each one. See [mcp/README.md](mcp/README.md).

## Differences from VizTerra

- It runs in the browser instead of as a Windows desktop app.
- GIS uses free public sources. County parcel lines are loaded where the county publishes them; elsewhere you trace them over the aerial image.
- DWG files must be converted to DXF before import.
- Lighting uses real-time rasterization rather than ray tracing.
- AR uses WebXR or exported USDZ/GLB files instead of a native iPad app.

## Code map

Paths are in `packages/studio`.

- `src/model`: project data model, object factories, site and elevation resolver
- `src/terrain`: heightfield (slope, RBF constraints, sculpt, grading), contours
- `src/geom`: arc-capable paths, Clipper offsets and booleans, triangulation
- `src/three`: 3D viewport, scene sync, builders per object type, environment, effects
- `src/plan`: 2D plan renderer and interactive canvas
- `src/app`: store (undo/redo), tools, snapping, commands, persistence, templates
- `src/materials`, `src/plants`, `src/items`: procedural libraries. Groundwork Native (Mac) loads the same catalogs and wall presets as JSON; after changing them, run `npm run catalogs:native` (writes into `apps/mac`; `-- --check` only compares)
- `src/data`, `src/construction`, `src/presentation`, `src/gis`: finalize-stage features (`src/gis` also holds Property Capture)
- `src/crm`, `src/analysis`: clients, pipeline and proposals; site, sun and drainage analysis
- `src/agent`: assistant tools, the connector bridge and the Assistants menu
- `apps/web/platform.ts`: the web platform layer (browser implementations of what Groundwork Windows does natively), imported as `@groundwork/platform`
- `src/ui`: React UI
