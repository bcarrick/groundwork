// Property capture engine: given an address, collects images and facts about the property from
// public sources and writes them to a folder with a context.md for modeling it in 3D.
//
// Sources, all through their official interfaces (nothing is scraped):
// - Apple MapKit: 3D Flyover views orbiting the building, Look Around street-level views,
//   satellite and map snapshots, address search.
// - OpenStreetMap: address search (Nominatim), building outline and tags, nearby features (Overpass).
// - Esri World Imagery: top-down aerial photo to scale. Terrarium tiles: terrain elevation.
// - Google Street View Static API and Photorealistic 3D Tiles (Map Tiles API), only with the user's own API key.

import AppKit
import CoreGraphics
import Foundation
import ImageIO
import MapKit
import UniformTypeIdentifiers

public struct AddressMatch: Sendable, Identifiable, Hashable {
    public var id: String { "\(source):\(lat),\(lon)" }
    public var lat: Double
    public var lon: Double
    public var label: String
    public var source: String
    public init(lat: Double, lon: Double, label: String, source: String) { self.lat = lat; self.lon = lon; self.label = label; self.source = source }
}

public struct CaptureEvent: Sendable {
    public var done: Int
    public var total: Int
    public var message: String
    /// A file just written, for a live preview.
    public var image: URL?
    /// What the lidar analysis, which runs alongside the images, is doing; nil when it isn't running.
    public var background: String?
    public var fraction: Double { total > 0 ? min(1, Double(done) / Double(total)) : 0 }
}

@MainActor
public final class PropertyCaptureEngine {
    // MARK: Address search

    /// Apple's address search first (better with house numbers), then OpenStreetMap's, without near-duplicates.
    public static func search(_ query: String) async -> [AddressMatch] {
        async let apple = appleSearch(query)
        async let osm = (try? await GIS.geocode(query)) ?? []
        var out = await apple
        for r in await osm {
            let m = AddressMatch(lat: r.lat, lon: r.lon, label: r.label, source: "OpenStreetMap")
            if !out.contains(where: { distance($0.lat, $0.lon, m.lat, m.lon) < 25 }) { out.append(m) }
        }
        return out
    }

    static func appleSearch(_ query: String) async -> [AddressMatch] {
        let req = MKLocalSearch.Request()
        req.naturalLanguageQuery = query
        req.resultTypes = .address
        guard let resp = try? await MKLocalSearch(request: req).start() else { return [] }
        return resp.mapItems.prefix(5).map { item in
            if #available(macOS 26, *) {
                let c = item.location.coordinate
                return AddressMatch(lat: c.latitude, lon: c.longitude, label: item.address?.fullAddress ?? item.name ?? query, source: "Apple Maps")
            } else {
                let c = item.placemark.coordinate
                return AddressMatch(lat: c.latitude, lon: c.longitude, label: item.placemark.title ?? item.name ?? query, source: "Apple Maps")
            }
        }
    }

    public nonisolated static func distance(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
        let v = GIS.toLocal(lat1, lon1, lat2, lon2)
        return hypot(v.x, v.y)
    }

    // MARK: Capture

    /// How many images a capture takes, roughly, before any are skipped for missing coverage.
    public static func estimatedImages(_ o: CaptureOptions) -> Int {
        var n = 0
        if o.aerial { n += 4 }
        if o.flyover { n += PropertyCapture.orbitPlan(o.coverage).count }
        if o.google3d { n += Google3DViews.plannedCount(o.coverage) }
        if o.lookAround { n += PropertyCapture.ringPoints(o.coverage).count }
        if o.streetView { n += streetViewPanoLimit(o.coverage) * (o.closeups ? 1 : 4) + (o.closeups ? 15 : 0) }
        if o.streetView && o.treePhotos && o.lidar { n += treePhotoLimit(o.coverage) * 2 }
        return n
    }

    nonisolated static func streetViewPanoLimit(_ c: CaptureOptions.Coverage) -> Int {
        switch c { case .quick: 3; case .standard: 6; case .detailed: 10 }
    }

    let match: AddressMatch
    let options: CaptureOptions
    let googleKey: String?
    let folder: URL
    let onEvent: (CaptureEvent) -> Void
    var report: PropertyReport
    var done = 0
    var total = 0
    var hashes: [UInt64] = []
    /// Longest side of the main building, for framing.
    var buildingSize: Double?
    /// Renders the Apple Maps snapshots out of process.
    let snapshots = SnapshotHelper()
    /// Views skipped because the map renderer failed on them.
    var skippedViews = 0
    /// Billable Street View images downloaded in this capture.
    var streetViewImages = 0
    /// The sharpest north-up aerial and its meters per pixel, for the numbered plant aerial.
    var plantBase: (file: String, mpp: Double)?

    init(match: AddressMatch, address: String, options: CaptureOptions, googleKey: String?, folder: URL, onEvent: @escaping (CaptureEvent) -> Void) {
        self.match = match
        self.options = options
        self.googleKey = googleKey?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        self.folder = folder
        self.onEvent = onEvent
        report = PropertyReport(address: address, resolvedAddress: match.label, lat: match.lat, lon: match.lon)
    }

    /// Runs a capture into a new `<address>.groundwork` folder inside `baseFolder`, and returns that folder.
    public static func run(match: AddressMatch, address: String, options: CaptureOptions, googleKey: String?, baseFolder: URL,
                           onEvent: @escaping (CaptureEvent) -> Void) async throws -> URL {
        let folder = PropertyCapture.uniqueFolder(in: baseFolder, name: PropertyCapture.folderName(address), suffix: PropertyCapture.folderSuffix)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let engine = PropertyCaptureEngine(match: match, address: address, options: options, googleKey: googleKey, folder: folder, onEvent: onEvent)
        try await engine.capture()
        return folder
    }

    func capture() async throws {
        let o = options
        total = (o.siteInfo ? 2 : 0) + (o.lidar ? 1 : 0) + (o.aerial ? 4 : 0) + (o.flyover ? PropertyCapture.orbitPlan(o.coverage).count : 0)
            + (o.google3d && googleKey != nil ? Google3DViews.plannedCount(o.coverage) : 0)
            + (o.lookAround ? PropertyCapture.ringPoints(o.coverage).count : 0)
            + (o.streetView ? PropertyCapture.ringPoints(o.coverage).count + Self.streetViewPanoLimit(o.coverage) * 4 : 0) + 2
            + (o.streetView && o.treePhotos && o.lidar ? Self.treePhotoLimit(o.coverage) * 2 : 0)
        emit("Starting capture of \(report.address)…")
        report.sources.append("Address match: \(match.source)")
        // Partial results are still worth keeping, so write what was collected even after a cancel,
        // and after every phase in case the app itself is stopped.
        defer {
            terrainTask?.cancel()
            snapshots.stop()
            noteRendererTrouble()
            try? writeReport()
        }

        if o.siteInfo { try await siteInfo(); try? writeReport() }
        // Lidar takes from seconds to minutes and needs only the outlines from the site facts, so it
        // runs alongside the imagery; the design at the end waits for it.
        async let lidarRun: Void = lidar()
        if o.aerial { try await aerial(); try? writeReport() }
        if o.flyover { try await orbit(); try? writeReport() }
        if o.google3d {
            if let key = googleKey { try await google3D(key: key); try? writeReport() }
            else { report.notes.append("Google 3D views were skipped: no API key was set.") }
        }
        if o.lookAround { try await lookAround(); try? writeReport() }
        if o.streetView {
            if let key = googleKey {
                try await streetView(key: key); try? writeReport()
                if o.closeups { try await closeupShots(key: key); try? writeReport() }
                try await houseNumberShots(key: key); try? writeReport()
            } else {
                report.notes.append("Google Street View was skipped: no API key was set.")
            }
        }
        try Task.checkCancellation()
        if lidarRunning { emit("Waiting for the lidar analysis to finish…") }
        await lidarRun
        await terrainTask?.value
        try? writeReport()
        try Task.checkCancellation()
        // Landscape first: with the trees known, number them on the aerial, photograph the ones the
        // street can see, and rule the walls on the front close-ups (eave height comes from lidar).
        if o.aerial { emit("Numbering the trees and shrubs on the aerial…"); plantAerial() }
        if o.streetView, let key = googleKey {
            if o.treePhotos, o.lidar { try await treeShots(key: key); try? writeReport() }
            if o.closeups { emit("Drawing wall rulers on the close-ups…"); rulerPhotos(); try? writeReport() }
        }
        if o.aerial { emit("Making a board for each part of the yard…"); zoneBoards(); try? writeReport() }
        try Task.checkCancellation()
        emit("Reading house numbers in the street photos…")
        readNumbersInStreetPhotos()
        if let c = report.addressCheck { report.addressCheck = PropertyCapture.judge(c, typed: report.address) }
        if streetViewImages > 0 {
            report.notes.append("This capture downloaded \(streetViewImages) Google Street View images (billable after Google's free monthly allowance; metadata lookups are free).")
        }
        try Task.checkCancellation()
        if report.footprint != nil {
            emit("Writing the Groundwork design…")
            if report.footprint != nil {
                report.notes.append("The Groundwork model uses the recorded footprint and available height measurements. Doors, windows and façade details are editable estimates.")
            }
            do { report.designFile = try await CaptureImport.writeDesign(report, to: folder) } catch {
                report.notes.append("The Groundwork design couldn't be written: \(error.localizedDescription)")
            }
        }
        emit("Making contact sheets…")
        await contactSheets()
        step("Writing context.md…")
    }

    func noteRendererTrouble() {
        guard snapshots.restarts > 0 || skippedViews > 0 else { return }
        var n = "The Apple Maps renderer stopped \(snapshots.restarts) time\(snapshots.restarts == 1 ? "" : "s") and was restarted"
        n += skippedViews > 0 ? "; \(skippedViews) view\(skippedViews == 1 ? " was" : "s were") skipped." : "; no views were lost."
        report.notes.append(n)
    }

    /// Renders an Apple Maps snapshot through the helper, into `relative` when given.
    func mapSnapshot(_ r: SnapshotRequest, to relative: String? = nil) async -> SnapshotResult {
        var r = r
        r.out = relative.map { folder.appendingPathComponent($0).path }
        let res = await snapshots.render(r)
        if !res.ok, !res.noScene, res.error?.contains("map renderer") == true { skippedViews += 1 }
        return res
    }

    // MARK: Progress

    var lastMessage = ""
    /// The lidar analysis's latest progress, then its result.
    var lidarStatus: String?
    var lidarRunning = false

    /// Reports progress; an empty message keeps the previous one.
    func emit(_ message: String, image: URL? = nil) {
        if !message.isEmpty { lastMessage = message }
        onEvent(CaptureEvent(done: done, total: max(total, done), message: lastMessage, image: image, background: lidarStatus))
    }

    /// Marks one unit of work done.
    func step(_ message: String, image: URL? = nil) {
        done += 1
        emit(message, image: image)
    }

    // MARK: Site information

    struct OSMElement: Decodable {
        struct G: Decodable { var lat: Double; var lon: Double }
        var type: String
        var id: Int
        var lat: Double?
        var lon: Double?
        var tags: [String: String]?
        var geometry: [G]?
    }

    func siteInfo() async throws {
        emit("Looking up the building in OpenStreetMap and building records…")
        let lat0 = match.lat, lon0 = match.lon
        // The national building records don't depend on OpenStreetMap, so both lookups run at once.
        async let recordLookup = USAStructures.near(lat: lat0, lon: lon0, radiusM: 120)
        let around = { (r: Int) in "(around:\(r),\(lat0),\(lon0))" }
        let q = """
        [out:json][timeout:25];(way["building"]\(around(70));way["highway"]\(around(90));node["natural"="tree"]\(around(50));\
        way["natural"~"tree_row|water|wood|scrub"]\(around(60));way["barrier"]\(around(50));node["barrier"="gate"]\(around(40));\
        way["leisure"~"swimming_pool|garden|playground|pitch|park"]\(around(60));way["amenity"="parking"]\(around(60));\
        way["landuse"~"grass|forest|meadow"]\(around(40)););out tags geom;
        """
        var elements: [OSMElement] = []
        do {
            struct Out: Decodable { var elements: [OSMElement] }
            elements = try JSONDecoder().decode(Out.self, from: try await GIS.overpass(q)).elements
            report.sources.append("Building outline, tags and nearby features: © OpenStreetMap contributors (ODbL)")
        } catch {
            report.notes.append("OpenStreetMap lookup failed: \(error.localizedDescription)")
        }
        try Task.checkCancellation()

        func local(_ g: [OSMElement.G]) -> [Vec2] {
            var pts = g.map { GIS.toLocal(lat0, lon0, $0.lat, $0.lon) }
            if pts.count > 2, let f = pts.first, let l = pts.last, hypot(f.x - l.x, f.y - l.y) < 0.01 { pts.removeLast() }
            return pts
        }
        let buildings = elements.filter { $0.tags?["building"] != nil && ($0.geometry?.count ?? 0) >= 4 }
        let records = (try? await recordLookup) ?? []
        if !records.isEmpty { report.sources.append(USAStructures.credit) }
        try Task.checkCancellation()
        let pick = options.targetLat.flatMap { la in options.targetLon.map { GIS.toLocal(lat0, lon0, la, $0) } }
        let choice = PropertyCapture.chooseTarget(address: report.address, pick: pick,
                                                  osm: buildings.map { (local($0.geometry!), $0.tags ?? [:]) },
                                                  records: records.map { ($0, $0.outline.map { GIS.toLocal(lat0, lon0, $0[0], $0[1]) }) })
        report.targetMethod = choice.method
        if let n = choice.note { report.notes.append(n) }

        var center = Vec2(0, 0)
        if var pts = choice.outline {
            if Polygon.signedArea(pts) < 0 { pts.reverse() }
            center = Polygon.centroid(pts)
            let rel = pts.map { Vec2($0.x - center.x, $0.y - center.y) }
            report.footprint = rel.map { [($0.x * 100).rounded() / 100, ($0.y * 100).rounded() / 100] }
            report.buildingTags = choice.tags
            report.buildingRecord = choice.record
            report.stats = FootprintStats.compute(rel)
            buildingSize = report.stats?.lengthM
            // Aim everything at the building, not the address point (often on the street or a corner).
            report.lat = lat0 + center.y / 6_378_137.0 * 180 / .pi
            report.lon = lon0 + center.x / (6_378_137.0 * cos(lat0 * .pi / 180)) * 180 / .pi
            if hypot(center.x, center.y) > 3 {
                report.notes.append(String(format: "The address point was %.0f m from the building's center; images aim at the building.", hypot(center.x, center.y)))
            }
        } else if !elements.isEmpty || !records.isEmpty {
            report.notes.append("No building outline was found at the address; images aim at the geocoded point.")
        }
        // Neighbors from the building records (or OpenStreetMap), relative to the target's center.
        let c0 = center
        func rel(_ p: [Vec2]) -> [[Double]] { p.map { [(($0.x - c0.x) * 100).rounded() / 100, (($0.y - c0.y) * 100).rounded() / 100] } }
        if !records.isEmpty {
            report.neighbors = records.filter { $0 != choice.record }.compactMap { r in
                let pts = r.outline.map { GIS.toLocal(lat0, lon0, $0[0], $0[1]) }
                let c = Polygon.centroid(pts)
                guard hypot(c.x - c0.x, c.y - c0.y) < 110 else { return nil }
                return NearbyBuilding(address: r.address, center: [((c.x - c0.x) * 10).rounded() / 10, ((c.y - c0.y) * 10).rounded() / 10], outline: rel(pts), areaM2: r.areaM2, heightM: r.heightM)
            }.sorted { hypot($0.center[0], $0.center[1]) < hypot($1.center[0], $1.center[1]) }
        } else {
            report.neighbors = buildings.compactMap { b in
                let pts = local(b.geometry!)
                let c = Polygon.centroid(pts)
                guard hypot(c.x - c0.x, c.y - c0.y) > 1, hypot(c.x - c0.x, c.y - c0.y) < 110 else { return nil }
                let addr = [b.tags?["addr:housenumber"], b.tags?["addr:street"]].compactMap { $0 }.joined(separator: " ")
                return NearbyBuilding(address: addr.isEmpty ? nil : addr, center: [((c.x - c0.x) * 10).rounded() / 10, ((c.y - c0.y) * 10).rounded() / 10], outline: rel(pts), areaM2: Polygon.area(pts))
            }
        }
        report.nearbyBuildings = report.neighbors.count
        var check = AddressCheck(typedNumber: ParsedAddress(report.address).number, recordAddress: choice.record?.address)
        check.neighborAddresses = report.neighbors.prefix(8).compactMap(\.address)
        report.addressCheck = check

        startTerrain()
        emit("Looking up the tax parcel…")
        if let p = await Parcels.at(lat: report.lat, lon: report.lon, county: choice.record?.county ?? records.first?.county, state: choice.record?.state ?? records.first?.state) {
            report.parcel = p
            report.parcelOutline = rel(p.outline.map { GIS.toLocal(lat0, lon0, $0[0], $0[1]) })
            report.addressCheck?.parcelAddress = p.address
            report.sources.append("Lot lines and assessor details: \(p.source) (public record)")
        }
        report.addressCheck = PropertyCapture.judge(report.addressCheck!, typed: report.address)

        // Distances and bearings from the building center.
        func nearest(_ pts: [Vec2], closed: Bool) -> Vec2 {
            guard pts.count > 1 else { return pts.first ?? center }
            var best = pts[0], bestD = Double.infinity
            let segs = closed ? pts.count : pts.count - 1
            for i in 0..<segs {
                let a = pts[i], b = pts[(i + 1) % pts.count]
                let dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy
                let t = l2 > 0 ? max(0, min(1, ((center.x - a.x) * dx + (center.y - a.y) * dy) / l2)) : 0
                let p = Vec2(a.x + dx * t, a.y + dy * t)
                let d = hypot(p.x - center.x, p.y - center.y)
                if d < bestD { bestD = d; best = p }
            }
            return best
        }
        let streetTypes: Set = ["residential", "living_street", "unclassified", "tertiary", "secondary", "primary", "trunk", "road"]
        var features: [SiteFeature] = []
        let mainID = choice.osmIndex.map { buildings[$0].id }
        for el in elements where el.id != mainID {
            let t = el.tags ?? [:]
            let pts: [Vec2]
            if let g = el.geometry { pts = local(g) } else if let la = el.lat, let lo = el.lon { pts = [GIS.toLocal(lat0, lon0, la, lo)] } else { continue }
            let closed = pts.count > 2 && el.geometry.map { g in g.first.map { f in g.last.map { hypot(f.lat - $0.lat, f.lon - $0.lon) < 1e-9 } ?? false } ?? false } ?? false
            let p = nearest(pts, closed: closed)
            let d = hypot(p.x - center.x, p.y - center.y)
            let b = PropertyCapture.bearing(center, p)
            var kind: String?
            if t["building"] != nil { continue }
            if let h = t["highway"] {
                if streetTypes.contains(h) {
                    let f = SiteFeature(kind: "street", name: t["name"], distanceM: d, bearingDeg: b)
                    if t["name"] != nil, report.street == nil || d < report.street!.distanceM { report.street = f }
                    kind = "street"
                } else if h == "service" { kind = t["service"] == "driveway" ? "driveway" : "service road" }
                else if ["footway", "path", "pedestrian", "steps", "cycleway"].contains(h) { kind = t["footway"] == "sidewalk" ? "sidewalk" : h == "steps" ? "steps" : "footpath" }
            } else if t["natural"] == "tree" { kind = "tree" + (t["species"].map { " (\($0))" } ?? t["leaf_type"].map { " (\($0))" } ?? "") }
            else if let n = t["natural"] { kind = n.replacingOccurrences(of: "_", with: " ") }
            else if let br = t["barrier"] { kind = br.replacingOccurrences(of: "_", with: " ") + (t["material"].map { " (\($0))" } ?? "") }
            else if let l = t["leisure"] { kind = l.replacingOccurrences(of: "_", with: " ") }
            else if t["amenity"] == "parking" { kind = "parking" }
            else if let lu = t["landuse"] { kind = lu }
            guard let kind else { continue }
            features.append(SiteFeature(kind: kind, name: t["name"], distanceM: (d * 10).rounded() / 10, bearingDeg: b.rounded()))
        }
        // One entry per named street (the nearest point of its pieces).
        // and at most the three nearest of any other kind, so sidewalks don't crowd out the rest.
        var seenStreets = Set<String>(), perKind: [String: Int] = [:]
        report.features = features.sorted { $0.distanceM < $1.distanceM }.filter { f in
            if f.kind == "street" { return seenStreets.insert(f.name ?? "unnamed").inserted }
            perKind[f.kind, default: 0] += 1
            return perKind[f.kind]! <= 3
        }
        step("Building and site features found")

    }

    /// The terrain download, started once the building's center is known; it runs alongside the
    /// parcel lookup and the imagery.
    var terrainTask: Task<Void, Never>?

    func startTerrain() {
        let lat = report.lat, lon = report.lon
        terrainTask = Task { [weak self] in
            let size = 80.0
            let dep = await GIS.fetch3DEP(lat: lat, lon: lon, sizeM: size, n: 81)
            let coarse = dep == nil ? await GIS.fetchElevation(lat: lat, lon: lon, widthM: size, depthM: size, nx: 17, ny: 17) : nil
            guard let self else { return }
            if let g = dep {
                self.report.slope = SlopeInfo.fit(g, nx: 81, ny: 81, sizeM: size)
                self.report.terrainSource = "USGS 3DEP lidar-derived bare earth, 1 m"
                self.report.sources.append("Terrain elevation: USGS 3DEP 1 m bare-earth elevation (public domain)")
            } else if let e = coarse {
                self.report.slope = SlopeInfo.fit(e.data, nx: e.nx, ny: e.ny, sizeM: size)
                self.report.terrainSource = "coarse public elevation data, ~5 m"
                self.report.sources.append("Terrain elevation: Terrarium tiles (Mapzen / AWS open data, from USGS and other public sources)")
            } else {
                self.report.notes.append("Terrain elevation wasn't available.")
            }
            self.done += 1
            self.emit("")
        }
    }

    // MARK: Lidar

    func lidar() async {
        guard options.lidar else { return }
        lidarRunning = true
        lidarStatus = "Starting…"
        emit("")
        func finish(_ status: String) {
            lidarRunning = false
            lidarStatus = status
            done += 1
            emit("")
        }
        do {
            let outlines = report.neighbors.map(\.outline)
            let summary = try await LidarHelper.analyze(lat: report.lat, lon: report.lon, radiusM: 60, footprint: report.footprint, buildings: outlines, lot: report.parcelOutline,
                                                        folder: folder) { [weak self] msg in
                Task { @MainActor in
                    guard let self, self.lidarRunning else { return }
                    self.lidarStatus = msg
                    self.emit("")
                }
            }
            var labeled = summary
            labeled.assignPlantIDs()
            report.lidar = labeled
            report.sources.append("Lidar: USGS 3DEP \(summary.survey) (public domain), read with laspy")
            finish("Done: " + (summary.building.map { String(format: "roof ridge %.1f m, ", $0.ridgeM) } ?? "") + "\(summary.trees.count) trees, survey \(summary.survey)")
        } catch is CancellationError {
            finish("Stopped")
        } catch {
            report.notes.append("Lidar wasn't available: \(error.localizedDescription)")
            finish("Unavailable: \(error.localizedDescription)")
        }
    }

    // MARK: Top-down imagery


    func aerial() async throws {
        let span = max(80, (buildingSize ?? 18) * 4)
        emit("Downloading Esri aerial imagery…")
        if let a = await GIS.fetchAerial(lat: report.lat, lon: report.lon, sizeM: span, source: "esri"), let img = GIS.image(a.jpeg) {
            let plain = try save(img, "aerial/esri_top_down.jpg")
            plantBase = (plain, a.mpp)
            add(CapturedImage(file: plain, source: "Esri World Imagery", kind: "aerial",
                              description: String(format: "Top-down aerial photo, north up, %.0f m square, %.2f m per pixel", Double(a.px) * a.mpp, a.mpp),
                              headingDeg: nil, lookDownDeg: 90))
            step("Esri aerial saved", image: folder.appendingPathComponent(plain))
            if let annotated = annotate(img, mpp: a.mpp) {
                let f = try save(annotated, "aerial/esri_top_down_annotated.jpg")
                add(CapturedImage(file: f, source: "Esri World Imagery", kind: "aerial",
                                  description: "Same aerial with " + [report.footprint == nil ? nil : "the building outline (red)", report.parcelOutline == nil ? nil : "the lot lines (dashed yellow)",
                                                                    report.neighbors.isEmpty ? nil : "neighboring buildings (white)", "a scale bar and a north arrow"].compactMap { $0 }.joined(separator: ", "),
                                  lookDownDeg: 90, key: true))
                step("Annotated aerial saved", image: folder.appendingPathComponent(f))
            } else { step("Annotated aerial skipped") }
            report.sources.append("Top-down aerial: Esri World Imagery (Esri, Maxar, Earthstar Geographics and the GIS user community)")
        } else {
            report.notes.append("Esri aerial imagery wasn't available.")
            step("Esri aerial unavailable"); step("")
        }
        try Task.checkCancellation()

        emit("Taking Apple satellite view…")
        var sat = SnapshotRequest(kind: .region, lat: report.lat, lon: report.lon, width: 1200, height: 1200)
        sat.spanM = span
        sat.style = "satellite"
        // MapKit won't zoom in past its limit for the image size, so the view usually covers far more
        // than asked. Two probe points 20 m apart measure the real scale; the image is then cropped to
        // the asked-for span at full resolution and gets an annotated copy with a true scale bar.
        let east = PropertyCapture.offset(lat: report.lat, lon: report.lon, bearing: 90, meters: 20)
        sat.probes = [[report.lat, report.lon], [east.lat, east.lon]]
        let satRes = await mapSnapshot(sat, to: "aerial/apple_satellite_top_down.jpg")
        let f = "aerial/apple_satellite_top_down.jpg"
        if satRes.ok, let img = HouseNumberReader.image(at: folder.appendingPathComponent(f)) {
            var desc = String(format: "Apple satellite view, north up, about %.0f m square", span)
            if satRes.points.count == 2, abs(satRes.points[1][0] - satRes.points[0][0]) > 1 {
                let pxPerPt = Double(img.width) / sat.width
                let mpp = 20 / (abs(satRes.points[1][0] - satRes.points[0][0]) * pxPerPt)
                let cx = satRes.points[0][0] * pxPerPt, cy = satRes.points[0][1] * pxPerPt
                let side = min(Double(img.width), span / mpp)
                let rect = CGRect(x: max(0, cx - side / 2), y: max(0, cy - side / 2), width: side, height: side).integral
                if side < Double(img.width) * 0.95, let crop = img.cropping(to: rect) {
                    try save(crop, f)
                    // Apple's satellite is usually sharper than Esri's: number the plants on it.
                    plantBase = (f, mpp)
                    desc = String(format: "Apple satellite view, north up, %.0f m square, %.3f m per pixel (cropped from a %.0f m view MapKit returned)",
                                  Double(crop.width) * mpp, mpp, Double(img.width) * mpp)
                    if let annotated = annotate(crop, mpp: mpp) {
                        let af = try save(annotated, "aerial/apple_satellite_annotated.jpg")
                        add(CapturedImage(file: af, source: "Apple Maps", kind: "aerial", description: "Apple satellite with the outlines, lot lines, a scale bar and a north arrow (sharper than the Esri photo)", lookDownDeg: 90))
                    }
                } else {
                    desc = String(format: "Apple satellite view, north up, %.0f m square, %.3f m per pixel", Double(img.width) * mpp, mpp)
                }
            }
            add(CapturedImage(file: f, source: "Apple Maps", kind: "aerial", description: desc, lookDownDeg: 90))
            step("Apple satellite saved", image: folder.appendingPathComponent(f))
        } else { step("Apple satellite unavailable") }

        emit("Taking Apple map view…")
        var map = SnapshotRequest(kind: .region, lat: report.lat, lon: report.lon, width: 1200, height: 1200)
        map.spanM = 300
        map.style = "map"
        if await mapSnapshot(map, to: "maps/apple_map_300m.jpg").ok {
            let f = "maps/apple_map_300m.jpg"
            add(CapturedImage(file: f, source: "Apple Maps", kind: "map", description: "Street map, north up, 300 m square, centered on the building"))
            step("Map saved", image: folder.appendingPathComponent(f))
        } else { step("Map unavailable") }
        report.sources.append("Satellite, map, 3D Flyover and Look Around imagery: Apple Maps (MapKit) and its data providers")
    }

    /// Draws the footprint outline, a scale bar and a north arrow on a north-up aerial.
    func annotate(_ img: CGImage, mpp: Double) -> CGImage? {
        let w = img.width, h = img.height
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
        let cx = Double(w) / 2, cy = Double(h) / 2
        let s = Double(w) / 1000
        // Neighbors thin white, the lot dashed yellow, the house red on top.
        ctx.setStrokeColor(CGColor(gray: 1, alpha: 0.7))
        ctx.setLineWidth(max(1, 1.5 * s))
        for n in report.neighbors where n.outline.count > 2 {
            ctx.addLines(between: n.outline.map { CGPoint(x: cx + $0[0] / mpp, y: cy + $0[1] / mpp) })
            ctx.closePath()
            ctx.strokePath()
        }
        if let lot = report.parcelOutline, lot.count > 2 {
            ctx.setStrokeColor(CGColor(srgbRed: 1, green: 0.85, blue: 0.1, alpha: 1))
            ctx.setLineWidth(max(2, 2.5 * s))
            ctx.setLineDash(phase: 0, lengths: [10 * s, 6 * s])
            ctx.addLines(between: lot.map { CGPoint(x: cx + $0[0] / mpp, y: cy + $0[1] / mpp) })
            ctx.closePath()
            ctx.strokePath()
            ctx.setLineDash(phase: 0, lengths: [])
        }
        if let fp = report.footprint, fp.count > 2 {
            ctx.setStrokeColor(CGColor(srgbRed: 1, green: 0.15, blue: 0.1, alpha: 1))
            ctx.setLineWidth(max(2, 3 * s))
            ctx.addLines(between: fp.map { CGPoint(x: cx + $0[0] / mpp, y: cy + $0[1] / mpp) })
            ctx.closePath()
            ctx.strokePath()
        }
        // Scale bar: 10 m (or 20 m on wide views), bottom left.
        let meters = Double(w) * mpp > 150 ? 20.0 : 10.0
        let len = meters / mpp, x0 = 24 * s, y0 = 28 * s
        ctx.setFillColor(CGColor(gray: 1, alpha: 0.85))
        ctx.fill(CGRect(x: x0 - 8 * s, y: y0 - 10 * s, width: len + 16 * s, height: 46 * s))
        ctx.setFillColor(CGColor(gray: 0, alpha: 1))
        ctx.fill(CGRect(x: x0, y: y0, width: len, height: 6 * s))
        drawText("\(Int(meters)) m", in: ctx, at: CGPoint(x: x0, y: y0 + 10 * s), size: 18 * s)
        // North arrow, top right.
        let ax = Double(w) - 40 * s, ay = Double(h) - 30 * s
        ctx.setFillColor(CGColor(gray: 1, alpha: 0.85))
        ctx.fillEllipse(in: CGRect(x: ax - 26 * s, y: ay - 70 * s, width: 52 * s, height: 66 * s))
        ctx.setFillColor(CGColor(gray: 0, alpha: 1))
        ctx.move(to: CGPoint(x: ax, y: ay - 8 * s))
        ctx.addLine(to: CGPoint(x: ax - 10 * s, y: ay - 36 * s))
        ctx.addLine(to: CGPoint(x: ax + 10 * s, y: ay - 36 * s))
        ctx.fillPath()
        drawText("N", in: ctx, at: CGPoint(x: ax - 7 * s, y: ay - 62 * s), size: 20 * s)
        return ctx.makeImage()
    }

    func drawText(_ text: String, in ctx: CGContext, at p: CGPoint, size: Double, color: NSColor = .black) {
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
        (text as NSString).draw(at: p, withAttributes: [.font: NSFont.boldSystemFont(ofSize: size), .foregroundColor: color])
        NSGraphicsContext.restoreGraphicsState()
    }

    // MARK: Apple 3D Flyover orbit

    static let orbitSize = CGSize(width: 1024, height: 768)

    func orbitRequest(distance: Double, pitch: Double, heading: Double) -> SnapshotRequest {
        var r = SnapshotRequest(kind: .camera, lat: report.lat, lon: report.lon, width: Self.orbitSize.width, height: Self.orbitSize.height)
        r.distance = distance
        r.pitch = pitch
        r.heading = heading
        r.style = "realistic"
        return r
    }

    /// The closest camera distance MapKit honors for a pitch. Closer than its zoom limit (which grows
    /// with the snapshot size) it raises the camera but keeps its ground position and tilt, so the
    /// view overshoots past the target. Checks where the target lands and backs off until it is centered.
    func honoredDistance(pitch: Double, from desired: Double) async -> Double {
        var d = desired
        for _ in 0..<8 {
            var r = orbitRequest(distance: d, pitch: pitch, heading: 0)
            let n = PropertyCapture.offset(lat: report.lat, lon: report.lon, bearing: 0, meters: 10)
            r.probes = [[report.lat, report.lon], [n.lat, n.lon]]
            let res = await mapSnapshot(r)
            guard res.ok, res.points.count == 2 else { return d }
            let ty = res.points[0][1], ny = res.points[1][1]
            guard abs(ny - ty) > 0.5 else { return d }
            // Meters between the image center and the target along the view direction.
            let overshoot = 10 * (Self.orbitSize.height / 2 - ty) / (ny - ty)
            if abs(overshoot) < 2 { return d }
            d *= 1.2
        }
        return d
    }

    func orbit() async throws {
        let base = PropertyCapture.orbitDistance(buildingSize: buildingSize)
        let plan = PropertyCapture.orbitPlan(options.coverage)
        let pitches = Array(Set(plan.filter { $0.distance == 1 }.map(\.pitch))).sorted()
        let keyPitch = pitches.min { abs($0 - 55) < abs($1 - 55) }
        var honored: [String: Double] = [:]
        var failed = false
        for (i, shot) in plan.enumerated() {
            try Task.checkCancellation()
            let ringKey = "\(shot.pitch)/\(shot.distance)"
            if honored[ringKey] == nil {
                emit(String(format: "Framing the 3D views looking %.0f° down…", 90 - shot.pitch))
                honored[ringKey] = await honoredDistance(pitch: shot.pitch, from: base * shot.distance)
            }
            let dist = honored[ringKey]!
            emit(String(format: "3D view %d of %d: from the %@, looking %.0f° down", i + 1, plan.count, PropertyCapture.compass(shot.heading + 180), 90 - shot.pitch))
            let f = String(format: "3d-orbit/orbit_d%03.0f_tilt%02.0f_h%03.0f.jpg", dist, 90 - shot.pitch, shot.heading)
            let res = await mapSnapshot(orbitRequest(distance: dist, pitch: shot.pitch, heading: shot.heading), to: f)
            if res.ok {
                let isKey = shot.distance == 1 && shot.pitch == keyPitch && Int(shot.heading) % 90 == 0
                let from = PropertyCapture.compass(shot.heading + 180)
                add(CapturedImage(file: f, source: "Apple Maps 3D Flyover", kind: "orbit",
                                  description: shot.distance > 1.5 ? "Wide view with the neighborhood, from the \(from)" : "Building seen from the \(from)",
                                  headingDeg: shot.heading, lookDownDeg: 90 - shot.pitch, distanceM: dist.rounded(),
                                  camera: PropertyCapture.orbitCamera(heading: shot.heading, pitch: shot.pitch, distance: dist), key: isKey))
                step("3D view saved", image: folder.appendingPathComponent(f))
            } else {
                if !failed { report.notes.append("Some 3D views failed: \(res.error ?? "unknown error")"); failed = true }
                step("3D view failed")
            }
        }
        report.notes.append("3D Flyover views show Apple's photogrammetry where it has 3D coverage; elsewhere they are satellite imagery draped on terrain, so buildings look flat. Check one orbit image to see which you got. Every orbit view is centered on the building; Apple Maps limits how close the camera can get, so the house fills only part of each frame.")
    }

    // MARK: Google 3D views

    /// Google Photorealistic 3D Tiles views, framed on the lot and taken landscape first. One billed
    /// root request per capture; the page stamps Google's attribution on each view.
    func google3D(key: String) async throws {
        let planned = Google3DViews.plannedCount(options.coverage)
        var saved = 0
        emit("Loading Google 3D tiles…")
        let summary = await Google3DViews.capture(
            key: key, lat: report.lat, lon: report.lon, coverage: options.coverage,
            footprint: report.footprint, parcelOutline: report.parcelOutline,
            onPlan: { [weak self] n in self?.total += n - planned },
            onStatus: { [weak self] m in self?.emit(m) },
            onShot: { [weak self] shot, jpeg in
                guard let self else { return }
                let url = self.folder.appendingPathComponent(shot.file)
                do {
                    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try jpeg.write(to: url)
                } catch { self.step("3D view failed"); return }
                self.add(CapturedImage(file: shot.file, source: "Google Photorealistic 3D Tiles", kind: "orbit", description: shot.description,
                                       headingDeg: shot.headingDeg, lookDownDeg: shot.lookDownDeg, distanceM: shot.distanceM,
                                       camera: shot.camera, fovDeg: shot.fovDeg, key: shot.key))
                saved += 1
                self.step("Google 3D view \(shot.index + 1) saved (\(shot.ring == "yard-low" ? "yard, low" : shot.ring))", image: url)
            })
        try Task.checkCancellation()
        if let error = summary.error {
            report.notes.append(error)
            total -= max(0, (summary.planned > 0 ? summary.planned : planned) - saved)
            step("Google 3D views unavailable")
            return
        }
        report.sources.append("3D views: Google Photorealistic 3D Tiles (Map Tiles API, used with your API key; Google's terms apply)\(summary.attribution.isEmpty ? "" : ". Data: \(summary.attribution)")")
        let t = summary.target
        let aim = t.count == 2 && (t[0] != 0 || t[1] != 0) ? "at the lot's center (\(t[0]), \(t[1]))" : "at the house"
        report.notes.append("Google 3D views (3d-orbit/orbit_landscape_*, orbit_yard_*, orbit_yard-low_*, orbit_house_*) are Google's photogrammetry mesh, aimed at the ground \(aim) and taken landscape first. Use them for where beds, lawn, hardscape and plant masses are and how tall they are, including the back yard; trees and shrubs look melted in the mesh, so name species from the street photos. Camera positions are meters from the house center, z above the ground at the aim point.")
        if summary.lowDetail { report.notes.append("Some Google 3D views were saved before every detailed tile loaded, so they may look soft.") }
    }

    // MARK: Apple Look Around

    func lookAround() async throws {
        let points = PropertyCapture.ringPoints(options.coverage)
        var kept = 0
        for (i, pt) in points.enumerated() {
            try Task.checkCancellation()
            emit("Look Around \(i + 1) of \(points.count)…")
            let c = PropertyCapture.offset(lat: report.lat, lon: report.lon, bearing: pt.bearing, meters: pt.meters)
            let f = String(format: "street-level/lookaround_%02d.jpg", kept + 1)
            let res = await mapSnapshot(SnapshotRequest(kind: .lookAround, lat: c.lat, lon: c.lon, width: 1440, height: 960), to: f)
            if res.noScene { step("No Look Around here"); continue }
            let url = folder.appendingPathComponent(f)
            guard res.ok, let src = CGImageSourceCreateWithURL(url as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
                step("Look Around unavailable"); continue
            }
            // Nearby points often resolve to the same panorama and view: keep one copy.
            guard isNew(img) else { try? FileManager.default.removeItem(at: url); step("Duplicate view skipped"); continue }
            kept += 1
            let what = pt.meters == 0 ? "Street-level view toward the building"
                : String(format: "Street-level view toward a point %.0f m %@ of the building", pt.meters, PropertyCapture.compass(pt.bearing))
            add(CapturedImage(file: f, source: "Apple Look Around", kind: "street", description: what, lookDownDeg: 0, key: kept <= 3))
            step("Look Around view saved", image: folder.appendingPathComponent(f))
        }
        if kept == 0 { report.notes.append("Apple Look Around has no street-level imagery near this address.") }
    }

    // MARK: Google Street View (optional)

    func streetView(key: String) async throws {
        struct Meta: Decodable {
            struct L: Decodable { var lat: Double; var lng: Double }
            var status: String; var pano_id: String?; var location: L?; var date: String?; var error_message: String?
        }
        func url(_ path: String, _ items: [URLQueryItem]) -> URL {
            var c = URLComponents(string: "https://maps.googleapis.com/maps/api/streetview" + path)!
            c.queryItems = items + [URLQueryItem(name: "key", value: key)]
            return c.url!
        }
        // Panoramas near the property, nearest first.
        let points = PropertyCapture.ringPoints(options.coverage)
        var panos: [(id: String, lat: Double, lon: Double, date: String?)] = []
        for (i, pt) in points.enumerated() {
            try Task.checkCancellation()
            emit("Finding Street View panoramas (\(i + 1) of \(points.count))…")
            let c = PropertyCapture.offset(lat: report.lat, lon: report.lon, bearing: pt.bearing, meters: pt.meters)
            let u = url("/metadata", [URLQueryItem(name: "location", value: "\(c.lat),\(c.lon)"), URLQueryItem(name: "radius", value: "50"), URLQueryItem(name: "source", value: "outdoor")])
            guard let (d, _) = try? await URLSession.shared.data(from: u), let m = try? JSONDecoder().decode(Meta.self, from: d) else { step(""); continue }
            if m.status == "REQUEST_DENIED" || m.status == "OVER_QUERY_LIMIT" {
                report.notes.append("Google Street View refused the request (\(m.status)): \(m.error_message ?? "check the API key and that the Street View Static API is enabled").")
                total -= points.count - i - 1 + Self.streetViewPanoLimit(options.coverage) * 4
                step("Street View unavailable")
                return
            }
            if m.status == "OK", let id = m.pano_id, let l = m.location, !panos.contains(where: { $0.id == id }) { panos.append((id, l.lat, l.lng, m.date)) }
            step("")
        }
        let limit = Self.streetViewPanoLimit(options.coverage)
        let chosen = panos.sorted { Self.distance($0.lat, $0.lon, report.lat, report.lon) < Self.distance($1.lat, $1.lon, report.lat, report.lon) }.prefix(limit)
        total -= (limit - chosen.count) * 4
        if chosen.isEmpty { report.notes.append("Google Street View has no outdoor panoramas near this address."); return }
        report.sources.append("Street-level photos: Google Street View (Street View Static API, used with your API key; Google's terms apply)")
        for (n, p) in chosen.enumerated() {
            let pos = GIS.toLocal(report.lat, report.lon, p.lat, p.lon)
            let toHouse = PropertyCapture.bearing(pos, Vec2(0, 0))
            let dist = hypot(pos.x, pos.y)
            // With close-ups on, the aimed close-ups cover the detail: one wide view per panorama here.
            let shots: [(h: Double, fov: Double, pitch: Double, what: String)] = options.closeups && report.footprint != nil
                ? [(toHouse, 75, 8, "facing the building")]
                : [(toHouse, 75, 8, "facing the building"), (toHouse, 40, 10, "zoomed on the building"),
                   (toHouse - 40, 75, 5, "left of the building"), (toHouse + 40, 75, 5, "right of the building")]
            for s in shots {
                try Task.checkCancellation()
                let h = (s.h + 360).truncatingRemainder(dividingBy: 360)
                emit(String(format: "Street View panorama %d of %d, heading %.0f°…", n + 1, chosen.count, h))
                let u = url("", [URLQueryItem(name: "size", value: "640x640"), URLQueryItem(name: "pano", value: p.id),
                                 URLQueryItem(name: "heading", value: String(format: "%.1f", h)), URLQueryItem(name: "pitch", value: String(format: "%.0f", s.pitch)),
                                 URLQueryItem(name: "fov", value: String(format: "%.0f", s.fov)), URLQueryItem(name: "return_error_code", value: "true")])
                guard let (d, r) = try? await URLSession.shared.data(from: u), (r as? HTTPURLResponse)?.statusCode == 200, let img = GIS.image(d) else {
                    step("Street View image unavailable"); continue
                }
                let f = try save(img, String(format: "street-level/streetview_%02d_h%03.0f_fov%02.0f.jpg", n + 1, h, s.fov))
                streetViewImages += 1
                add(CapturedImage(file: f, source: "Google Street View", kind: "street",
                                  description: String(format: "From the street %.0f m %@ of the building, %@", dist, PropertyCapture.compass(PropertyCapture.bearing(Vec2(0, 0), pos)), s.what),
                                  headingDeg: h.rounded(), lookDownDeg: -s.pitch, distanceM: dist.rounded(),
                                  camera: [(pos.x * 10).rounded() / 10, (pos.y * 10).rounded() / 10, 2.5], fovDeg: s.fov,
                                  key: n == 0 && s.fov == 75 && s.h == toHouse, date: p.date))
                step("Street View image saved", image: folder.appendingPathComponent(f))
            }
        }
    }

    // MARK: Contact sheets

    func contactSheets() async {
        for (kind, name, title) in [("orbit", "contact_sheet_3d_orbit.jpg", "3D orbit"), ("street", "contact_sheet_street_level.jpg", "Street level")] {
            let list = report.images.filter { $0.kind == kind }
            guard list.count > 1 else { continue }
            let files = list.map { (folder.appendingPathComponent($0.file), $0.file.split(separator: "/").last.map(String.init) ?? $0.file) }
            guard let sheet = await Task.detached(priority: .userInitiated, operation: { Self.montage(files) }).value,
                  let f = try? save(sheet, name) else { continue }
            add(CapturedImage(file: f, source: "Groundwork", kind: "contact-sheet",
                              description: "\(title): all \(list.count) images on one page, labeled with their file names", key: true))
            emit("\(title) contact sheet saved", image: folder.appendingPathComponent(f))
        }
        done += 1
    }

    nonisolated static func montage(_ files: [(URL, String)]) -> CGImage? {
        let cols = files.count > 30 ? 8 : files.count > 12 ? 6 : 4
        let tw = 400, th = 300, label = 26
        let rows = (files.count + cols - 1) / cols
        let w = cols * tw, h = rows * (th + label)
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.setFillColor(CGColor(gray: 0.12, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.interpolationQuality = .high
        for (i, (url, name)) in files.enumerated() {
            let col = i % cols, row = i / cols
            let x = col * tw, top = h - row * (th + label)
            guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
                  let img = CGImageSourceCreateThumbnailAtIndex(src, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 600] as CFDictionary)
            else { continue }
            // Aspect fit into the cell.
            let k = min(Double(tw - 6) / Double(img.width), Double(th - 6) / Double(img.height))
            let dw = Double(img.width) * k, dh = Double(img.height) * k
            ctx.draw(img, in: CGRect(x: Double(x) + (Double(tw) - dw) / 2, y: Double(top - th) + (Double(th) - dh) / 2, width: dw, height: dh))
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
            (name as NSString).draw(at: CGPoint(x: x + 6, y: top - th - label + 6),
                                    withAttributes: [.font: NSFont.monospacedSystemFont(ofSize: 13, weight: .medium), .foregroundColor: NSColor.white])
            NSGraphicsContext.restoreGraphicsState()
        }
        return ctx.makeImage()
    }

    // MARK: Files

    func add(_ image: CapturedImage) { report.images.append(image) }


    /// Writes a JPEG and returns its path relative to the capture folder.
    @discardableResult
    func save(_ img: CGImage, _ relative: String) throws -> String {
        let url = folder.appendingPathComponent(relative)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { throw ToolError("Couldn't write \(relative).") }
        CGImageDestinationAddImage(dest, img, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { throw ToolError("Couldn't write \(relative).") }
        return relative
    }

    /// False when the image is nearly the same as one already kept (difference hash).
    func isNew(_ img: CGImage) -> Bool {
        let h = Self.dHash(img)
        // Look Around views of one panorama from nearby points differ by a small shift: ~20% of bits.
        if hashes.contains(where: { ($0 ^ h).nonzeroBitCount <= 14 }) { return false }
        hashes.append(h)
        return true
    }

    nonisolated static func dHash(_ img: CGImage) -> UInt64 {
        var px = [UInt8](repeating: 0, count: 9 * 8)
        guard let ctx = CGContext(data: &px, width: 9, height: 8, bitsPerComponent: 8, bytesPerRow: 9, space: CGColorSpaceCreateDeviceGray(),
                                  bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return 0 }
        ctx.interpolationQuality = .medium
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: 9, height: 8))
        var h: UInt64 = 0
        for y in 0..<8 { for x in 0..<8 { h = h << 1 | (px[y * 9 + x] > px[y * 9 + x + 1] ? 1 : 0) } }
        return h
    }

    func writeReport() throws {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        enc.dateEncodingStrategy = .iso8601
        try enc.encode(report).write(to: folder.appendingPathComponent("metadata.json"))
        try report.contextMarkdown().write(to: folder.appendingPathComponent("context.md"), atomically: true, encoding: .utf8)
        // The two messages as plain text, to paste into Claude without the quote marks.
        try report.surveyPrompt().write(to: folder.appendingPathComponent(PropertyReport.surveyPromptFile), atomically: true, encoding: .utf8)
        try report.buildPrompt().write(to: folder.appendingPathComponent(PropertyReport.buildPromptFile), atomically: true, encoding: .utf8)
    }
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
