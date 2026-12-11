# Groundwork Field

This app lives in the groundwork monorepo as `apps/field`. It serves two things: the Groundwork Field app (`src/field`, `field.html`, the Capacitor `ios/` and `android/` projects, and `server/`) and a copy of Studio with the `field` edition (`edition.tsx`: projects stay in the browser, with links to the Field app). Studio's code is the shared `packages/studio`, with the web app's browser platform layer (`apps/web/platform.ts`). Run `npm install` once at the top of the monorepo, then the commands below from this folder. Paths below that start with `src/` other than `src/field` are in `packages/studio`.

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

Projects are saved in the browser (IndexedDB), with autosave revisions. **Export** saves a `.gwnative` file, which opens in Groundwork on the web, on Windows (Groundwork Windows) and on Mac (Groundwork Native); **Open** reads `.gwnative` and `.groundwork.json` from any of them. Fields the apps store differently are converted on save and open (`src/app/interop.ts`), and fields only one app knows are carried through untouched.

## Property Capture

**Capture Property** (Home screen, or Site → Capture Property from Address) searches an address, lets you click the right building on the aerial, and collects:

- Esri aerials (plain, annotated with outlines, lot, scale bar and north arrow, and a close-up), USGS public-domain aerials and a 300 m OpenStreetMap street map
- the building outline and tags (USA Structures, with OpenStreetMap as a fallback), nearby buildings and site features, and county parcel and assessor details where the county publishes them
- 1 m USGS 3DEP bare-earth terrain (Terrarium fallback) and the slope
- optional Google Street View photos and Google Static satellite imagery, using your own Google Maps API key (stored only in your browser)
- contact sheets, `metadata.json` and a Blender/AI-ready `context.md`
- a Groundwork design with the aerial, terrain, the house from its outline (with windows and a street-side door), neighbors, and a saved view for each Street View photo

**Open in Groundwork** opens the design right away. **Download ZIP** saves everything as `<address>.groundwork.zip`, the same folder layout Groundwork Windows and Groundwork Native write. The USGS LiDAR point-cloud analysis needs Python on the computer, so it's only in the desktop apps.

## Design with AI assistants

The `mcp/` folder contains a connector that lets Claude (Desktop or Code), ChatGPT (Codex) or Gemini (Antigravity) design in Groundwork. The assistant adds houses, patios, pools, plants and more in the live app, and renders views to check its work. In the app, the top-bar **Assistants** menu turns each assistant on, and **Set Up Assistants…** shows copy-ready setup for each one. See [mcp/README.md](mcp/README.md).

## Differences from VizTerra

- It runs in the browser instead of as a Windows desktop app.
- GIS uses free public sources. County parcel lines are loaded where the county publishes them; elsewhere you trace them over the aerial image.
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
- `src/data`, `src/construction`, `src/presentation`, `src/gis`: finalize-stage features (`src/gis` also holds Property Capture)
- `src/crm`, `src/analysis`: clients, pipeline and proposals; site, sun and drainage analysis
- `src/agent`: assistant tools, the connector bridge and the Assistants menu
- `src/app/desktop.ts`: platform layer (browser implementations of what Groundwork Windows does natively), so shared code stays identical across the two repos
- `src/ui`: React UI

## Groundwork Field

Field Visits is the mobile companion to this copy of Groundwork Studio, based on web rebuild commit `3d43712f035c0dbf986df5708e191c3cf6fb2048`. It includes a standalone browser-installable web app and fully native iOS (SwiftUI) and Android (Android Views) apps with zero WebViews or Capacitor dependencies. Both native apps use platform location, compass/tilt motion, camera, audio, offline English speech transcription, and system share sheets to export and sync the Groundwork visit ZIP.

The visit ZIP and its cloud record are specified in [docs/field-visit-package.md](docs/field-visit-package.md). `npm run test:package` checks the sample packages from iOS and the web app against it; add `-- <visit.zip>` to check any other package, such as one exported from an Android phone.

### Run and test locally

Use Node 22 or later.

```sh
npm ci
npm run field:assets
npm run typecheck
npm run build
npm start
```

Open `http://127.0.0.1:5180/field/` on the development Mac. The practice visit uses fictional map geometry and works without a connected server. Use **Field settings → Appearance** to switch between the system theme, Light, and Dark. For a real property, approve location or search by address, open the matching parcel, and download its job pack under **Job pack**. The browser app downloads its English model separately there. The native apps bundle the model.

iPhone users install the browser version from Safari’s **Share → Add to Home Screen**. Android users install it from Chrome’s **Install app** menu. Serve it over trusted HTTPS for installation and on-device capture outside localhost. The offline pack uses the public 2023 NYS orthoimagery service for Monroe County, approximately 12-inch resolution, and USGS 3DEP bare-earth elevation. Esri imagery is an online layer. GPS accuracy is shown in the field app. Record tape measurements for dimensions that need higher precision.

### Sync visits to the Groundwork cloud

Sign in to the same Google account as the Groundwork web app in **Field settings**. In a regular visit’s **Job pack → Handoff**, optionally choose **Link CRM project**, then tap **Finish & sync**. Use **Sync visit to Studio** to upload without closing the visit. A queued visit stays on the phone and retries when the connection returns or the app reopens. Only that account can upload a visit already queued for it. Practice visits can be exported for training.

On the Groundwork website, open **Field visits** with the same account to review the inbox and open a shared design. Full visit ZIPs are stored privately in Firebase Storage, and Firestore tracks the latest successful revision under `users/{uid}/fieldVisits/{visitId}`. Cloud Storage requires billing-linked Blaze plus a provisioned bucket and deployed Storage and Firestore rules. The standard mobile app does not need a server address or a team key for this flow.

### Use an existing self-hosted visit inbox

Run one Node server with `GW_FIELD_KEY` set to a random secret of at least 24 characters and `GW_FIELD_DATA` set to a persistent private directory outside `dist`. By default the server binds to `127.0.0.1:5180`. For use from phones, place it behind your HTTPS reverse proxy, or supply `GW_TLS_CERT` and `GW_TLS_KEY` and bind to the intended interface using `GW_HOST`. The server must be reachable by the phone and Studio, including from outside the shop when field sync is needed. Share the key only with your crew. The inbox stores the latest two uploaded revisions per visit. Server operators control access to the data directory and handle removal and backups there.

On the native app, enter the same HTTPS origin and team key under **Field settings**. In Studio, open **Field Visits → Sync inbox** and enter the key. Visits queue locally and retry when connectivity returns while Field is active or when the app next opens. A practice visit is excluded from automatic sync. Using **Export visit ZIP** also works without a team server.

The Studio inbox accepts the synced visit or a saved ZIP. Choose an existing georeferenced project or create a new design. A repeat import of the same visit refreshes its objects, camera views, field checklist, and project photos. The desktop Groundwork app can open the included `.gwnative` design. The ZIP also contains `metadata.json`, `context.md`, `zones.geojson`, and any field photos, audio memos, or elevation grid. The context’s Blender instructions reference the visit notes, checklist, zones and photos. The Studio proposal editor can include the imported checklist in the client PDF.

### Build the native test versions

- **iOS (SwiftUI)** — Open `ios/App/App.xcodeproj` in Xcode, choose the `App` scheme and an iPhone simulator, then Run. For your own iPhone, connect and trust the device, enable Developer Mode under **Settings → Privacy & Security → Developer Mode**, and choose your Apple Account’s team under **Signing & Capabilities**. Xcode supports free personal-device testing. For TestFlight and store distribution, use a team enrolled in the Apple Developer Program. The development bundle ID is `app.groundwork.field`. Confirm the publisher and final bundle ID before creating a store record.
- **Android (Native Views)** — Run `npm run field:assets` once from the project root so `public/field/speech/en-us.model` is present, then open `android/` in Android Studio with Java 21 and Android SDK 36. Run on an emulator or on a USB-debugging device. For the command line, run `./gradlew :app:assembleDebug` from `android/`. To prepare a Play upload, create an upload keystore in Android Studio and generate a signed Android App Bundle. The Gradle alternative is to set `GW_ANDROID_STORE_FILE`, `GW_ANDROID_STORE_PASSWORD`, `GW_ANDROID_KEY_ALIAS`, and `GW_ANDROID_KEY_PASSWORD` outside the repo and run `./gradlew :app:bundleRelease`. Keep the upload key backed up and never commit it. Confirm the application ID `app.groundwork.field` before the first Play upload.

## Releases

Pushing a `field-vMAJOR.MINOR.PATCH` tag runs [the Field release workflow](../../.github/workflows/release-field.yml). The workflow stops unless the tag version exactly matches Android's `versionName` and every iOS `MARKETING_VERSION`. It runs the web/native checks, syncs Capacitor for Android and iOS, signs both platforms, and publishes one [GitHub Release](https://github.com/bcarrick/groundwork/releases) (releases before the move, tagged `v*`, are in the archived groundwork-mobile-app repo) containing:

- `Groundwork-Field-<version>.aab` for Google Play upload
- `Groundwork-Field-<version>.apk`, signed and directly installable
- `Groundwork-Field-<version>.ipa`, signed for the supplied provisioning profile

Signing is optional. Without the Android secrets, the release has a debug-signed `Groundwork-Field-<version>-debug.apk` that installs on any Android device but can't go to Google Play. Without the Apple secrets, which need a paid Apple Developer Program membership, the release has an unsigned `Groundwork-Field-<version>-unsigned.ipa`. An iPhone won't install it as is: re-sign it with a free Apple ID (for example with a sideloading tool), or install from Xcode with a free Apple ID; either way the app runs for 7 days before it needs reinstalling.

For store-ready builds, configure these encrypted repository or environment secrets in **Settings → Secrets and variables → Actions** before tagging:

| Secret | Value |
|---|---|
| `GW_ANDROID_KEYSTORE_BASE64` | Base64-encoded Android upload keystore |
| `GW_ANDROID_STORE_PASSWORD` | Keystore store password |
| `GW_ANDROID_KEY_ALIAS` | Upload key alias |
| `GW_ANDROID_KEY_PASSWORD` | Upload key password |
| `GW_IOS_DISTRIBUTION_P12_BASE64` | Base64-encoded Apple Distribution `.p12` |
| `GW_IOS_DISTRIBUTION_P12_PASSWORD` | Password for that `.p12` |
| `GW_IOS_PROVISIONING_PROFILE_BASE64` | Base64-encoded App Store or ad-hoc profile for `app.groundwork.field` |

The iOS certificate and profile must belong to team `G7Z6VGL633`, and the profile's bundle identifier must be `app.groundwork.field`. Encode a signing file without line wrapping, for example:

```sh
base64 < path/to/signing-file | tr -d '\n'
```

The workflow decodes signing files only into the runner's temporary directory and removes them without uploading them. Never commit a keystore, `.p12`, provisioning profile, password, or the decoded profile plist.

To publish, first update and commit the native versions and build numbers as needed, then create and push an exact semantic version tag:

```sh
git tag field-v0.2.0
git push origin field-v0.2.0
```

The signed AAB is for Google Play and is not directly installable. The signed APK can be downloaded from GitHub Releases and sideloaded after allowing installs from the relevant Android source. An IPA can only be installed by devices authorized by an ad-hoc profile; an App Store profile's IPA must go through TestFlight or the App Store instead. This workflow creates release files but does not upload them to Google Play or App Store Connect.

### Enable AI note summaries on iOS and Android

In the native app, save a note or transcript, then choose **Notes → Summarize notes with AI → Send to Gemini**. The app sends the saved text in the selected scope. **Whole property** includes the notes filed at the property level. Choose a zone to summarize its notes. The result opens as a draft you can review and copy.

1. Register an Apple app and an Android app in your Firebase project with the identifier `app.groundwork.field` used by both builds. In **AI Services → AI Logic**, choose **Gemini Developer API** and complete setup. Keep App Check enforcement enabled. The app uses `gemini-3.1-flash-lite` (single source: `ai-model.txt`; `npm run check:ai-model` verifies Android, iOS and this file). [Firebase AI Logic setup](https://firebase.google.com/docs/ai-logic/get-started)
2. Save the Apple configuration as `ios/App/App/Firebase/GoogleService-Info.plist` and the Android configuration as `android/app/google-services.json`, then rebuild. Builds without a local registration omit the AI action and can still capture and export visits.
3. Run a Debug build on each platform, create a practice visit, save a fictional note, and try a summary to trigger the App Check debug token. Look in the Xcode console or Android Logcat. If the iOS token does not appear, add `-FIRDebugEnabled` under the Xcode scheme’s Run arguments. Register each token under **App Check → Apps → Manage debug tokens** and retry. Keep debug tokens private. [Firebase App Check for AI Logic](https://firebase.google.com/docs/ai-logic/app-check)
4. For release, register the Apple app for **App Attest** with the production Apple team and configure **Play Integrity** with the Android app-signing SHA-256 certificate. Verify summaries on a signed physical iPhone build and a Play-distributed Android test build before release. Use fictional notes during setup and review the project’s Gemini data terms before sending client notes. [App Attest setup](https://firebase.google.com/docs/app-check/ios/app-attest-provider) · [Play Integrity setup](https://firebase.google.com/docs/app-check/android/play-integrity-provider) · [Firebase AI data governance](https://firebase.google.com/docs/ai-logic/data-governance)

### Use web CRM context on a phone

Use the **same Firebase project as the signed-in Groundwork web app** for the native registration files. In the native app choose **Notes → Summarize notes with AI → Add CRM context**, sign in with the same Google account, and select the project. The picker shows the synced project name, address, and option label when available. Review the linked client’s **Client Notes & Wish List** and the project’s **open change requests** before sending them to Gemini with any saved notes in the current scope.

- **iOS** — Create the ignored file `ios/App/Firebase.local.xcconfig` with `GW_IOS_GOOGLE_URL_SCHEME = <REVERSED_CLIENT_ID from GoogleService-Info.plist>`, using the actual value without brackets or quotes. Rebuild. [Google sign-in for iOS](https://firebase.google.com/docs/auth/ios/google-signin)
- **Android** — Add the SHA-1 fingerprints of the signing certificates used for testing and distribution to the Android Firebase registration, then download a fresh `google-services.json` containing the OAuth client configuration. Rebuild. [Google sign-in for Android](https://firebase.google.com/docs/auth/android/google-signin)
- **Access and verification** — Use an existing account with Groundwork web access and a project already synced to Firestore. With a fictional project and two different Google accounts, confirm only the owning account can open the project, only the wish list and open requests appear in the preview, and **Send to Gemini** remains an explicit choice. The native apps use the web app’s existing account-level Firestore access rules.

To sync a reviewed draft back, keep the CRM project selected, generate a draft, edit the text and choose **Save reviewed summary**. Saving requires a connection. Refresh the matching web project once its **Reviewed field summaries** section has been deployed. Firestore stores each reviewed summary under `users/{uid}/projects/{projectId}/fieldSummaries/{summaryId}`. The document ID is a UUID and the fields are `schemaVersion: 1`, `text: string`, `visitId: string`, and `reviewedAt: Timestamp` (server assigned). The mobile app reuses the same ID when retrying and checks that the project still exists.

### From first phone test to store release

1. **Test the candidate on iPhone and Android.** Use a public or test property. Allow and deny individual permissions, download a pack, enable airplane mode, close and reopen Field, then draw a measured edge, capture a photo, and record and transcribe a memo. Compare the compass direction, tilt, and GPS accuracy against observations on each handset. Restore connectivity and confirm the visit imports to Studio. Reimport it to check that the zone and photo count stays stable. Record the device, OS, build, expected result and actual result for each failure.
2. **Choose the publisher and create the store accounts.** Apple charges **US$99 per year** for the Developer Program. Google Play charges **US$25 once** to register. That is **US$124 in the first year** if you use both. Hosting for the private sync service is separate. Pick individual or organization enrollment based on who should own and appear as the publisher. Apple organization enrollment requires a legal entity and, in most cases, a D‑U‑N‑S number. [Apple enrollment](https://developer.apple.com/help/account/membership/program-enrollment/) · [Google Play registration](https://support.google.com/googleplay/android-developer/answer/6112435)
3. **Ship a private beta before requesting production review.** For Apple, create the App Store Connect record, select the enrolled signing team in Xcode, archive for iOS, then use **Distribute App → App Store Connect**. Assign the processed build to an internal TestFlight group. Use external TestFlight after its review if testers are outside your team. In Play Console, create the app, turn on Play App Signing, upload the signed `.aab` to **Internal testing**, and share the tester opt-in link with the invited testers. New Google Play personal accounts generally need a closed test with **12 opted-in testers for 14 continuous days**, followed by an application for production access. [TestFlight](https://developer.apple.com/testflight/) · [Google Play testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465) · [Android app signing](https://developer.android.com/studio/publish/app-signing)
4. **Prepare the listing and review access.** Start with the name **Groundwork Field** and the description **Map landscape site visits, capture tagged photos and voice notes, and bring field observations into Groundwork Studio.** Capture screenshots on the tested native builds using the practice visit. Add a publisher support URL and serve `/privacy.html` at the launch HTTPS origin. Review the privacy text with the actual server operator and publish the exact policy, support, and retention details for that deployment. Complete App Privacy and Play Data safety based on the release’s actual collection, including optional precise location, photos, audio, and notes sent to a paired server. Give reviewers the practice workflow and a separate demo server key if sync is part of review. Confirm both age-rating questionnaires and current screenshot requirements in the consoles. [Apple App Privacy](https://developer.apple.com/app-store/app-privacy-details/) · [App Store screenshots](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications) · [Google Play Data safety](https://support.google.com/googleplay/android-developer/answer/10787469)
5. **Review, then choose the release date.** Increment the native build number or Android version code on every upload. For the first release, use Apple’s manual release option. On Play, publish a reviewed production release after checking the listing, target regions, and access requirements. Record the version and retain the signed artifacts locally. The iOS project uses the installed Xcode 27 SDK and the Android project targets API 36. Recheck the current store requirements when ready to upload. [Apple SDK requirements](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a) · [Google Play API requirements](https://support.google.com/googleplay/android-developer/answer/11926878)

Browser regression test after building and starting a local server with a test team key. Install Playwright browsers on the development machine, then run `node tests/field-browser.mjs` with `GW_PLAYWRIGHT` pointing to Playwright’s `index.mjs`, or make `playwright` available to the project. The test uses synthetic parcel and imagery fixtures.

Use the same browser setup for `node tests/field-appearance.mjs`. To check speech without a microphone, set `GW_SPEECH_FIXTURE` to an English WAV that contains “patio” or “drainage” and run `node tests/field-speech.mjs`.
