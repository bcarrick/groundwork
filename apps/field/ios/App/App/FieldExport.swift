import Foundation

enum FieldExport {
    static let archiveLimit = 120 * 1024 * 1024
    private static let syncEndpoint = "/api/field-visits"

    static func captureFolderName(_ title: String) -> String {
        let cleaned = title.replacingOccurrences(of: #"[^a-zA-Z0-9._ -]+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        if cleaned.isEmpty { return "property" }
        return String(cleaned.prefix(64)).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func designFileName(_ title: String) -> String {
        "\(captureFolderName(title)).gwnative"
    }

    private static func isoString(_ ms: Double) -> String {
        let fmt = ISO8601DateFormatter()
        fmt.formatOptions = [.withInternetDateTime]
        return fmt.string(from: Date(timeIntervalSince1970: ms / 1000.0))
    }

    private static func oneLine(_ text: String) -> String {
        text.replacingOccurrences(of: #"[\r\n]+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Where the package's local east/north meters are measured from: the house's center, or the visit's
    /// target when no house outline is known. The 3D views use the same origin for their camera positions.
    static func exportOrigin(visit: Visit, pack: JobPack?) -> Position {
        if let pts = FieldGeo.buildingsOnSite(visit, pack).first?.points, !pts.isEmpty {
            let sx = pts.reduce(0.0) { $0 + $1[0] }
            let sy = pts.reduce(0.0) { $0 + $1[1] }
            return [sx / Double(pts.count), sy / Double(pts.count)]
        }
        return visit.target
    }

    static func exportVisitZip(visit: Visit, pack: JobPack?, mediaURL: (String) throws -> URL, outURL: URL) throws -> URL {
        let folder = "\(captureFolderName(visit.title)).groundwork/"
        let designName = designFileName(visit.title)
        let buildings = FieldGeo.buildingsOnSite(visit, pack)
        let main = buildings.first
        let origin = exportOrigin(visit: visit, pack: pack)
        let ground = pack?.terrain.flatMap { FieldGeo.terrainAt($0, origin) }
        func local(_ p: Position) -> [Double] {
            let xy = FieldGeo.projectPoint(origin: origin, point: p)
            return [xy.x, xy.y]
        }
        func zoneName(_ id: String?) -> String {
            guard let id, let z = visit.zones.first(where: { $0.id == id }) else { return "" }
            return z.name
        }

        // Report images
        var reportImages: [[String: Any]] = []
        for photo in visit.photos {
            let zName = zoneName(photo.zoneId)
            let desc = [zName.isEmpty ? "Site photo" : zName, photo.checkpointId.map { "Perimeter \($0)" }]
                .compactMap { $0 }.joined(separator: " · ")
            var img: [String: Any] = [
                "file": photo.file,
                "source": "Groundwork Field",
                "kind": "street",
                "date": isoString(photo.created),
                "key": true,
                "description": desc
            ]
            if let h = photo.heading { img["headingDeg"] = h }
            if let d = photo.lookDown { img["lookDownDeg"] = d }
            if let f = photo.fovDeg { img["fovDeg"] = f }
            if let fix = photo.fix, FieldGeo.validPosition(fix.point) {
                let xy = local(fix.point)
                let h = pack?.terrain.flatMap { FieldGeo.terrainAt($0, fix.point) }
                let z = (h != nil && ground != nil) ? (h! - ground! + 1.6) : 1.6
                img["camera"] = [xy[0], xy[1], z]
            }
            reportImages.append(img)
        }

        // 3D views, after the photos (readers match images to photos by position), landscape first.
        let sets3D = visit.views3d ?? []
        let views3D = sets3D.flatMap { set in set.views.map { (set.source, $0) } }
            .sorted { (Field3D.ringOrder.firstIndex(of: $0.1.ring) ?? 9, $0.0) < (Field3D.ringOrder.firstIndex(of: $1.1.ring) ?? 9, $1.0) }
        for (source, v) in views3D {
            var img: [String: Any] = [
                "file": v.file, "source": source, "kind": "orbit", "description": v.description,
                "headingDeg": v.headingDeg, "lookDownDeg": v.lookDownDeg, "distanceM": v.distanceM, "key": v.key
            ]
            if v.camera.count == 3 { img["camera"] = v.camera }
            if let f = v.fovDeg { img["fovDeg"] = f }
            if let a = v.attribution, !a.isEmpty { img["attribution"] = a }
            reportImages.append(img)
        }

        // Sources
        var sources: [String] = []
        func addSource(_ s: String?) {
            if let s, !s.isEmpty, !sources.contains(s) { sources.append(s) }
        }
        addSource(visit.parcel?.record.source)
        if let p = pack, !p.tiles.isEmpty { addSource(p.imagery) }
        if pack?.terrain != nil { addSource("USGS 3DEP bare-earth DEM") }
        for b in buildings { addSource(b.record.source) }
        for set in sets3D { set.sources.forEach(addSource) }

        var report: [String: Any] = [
            "address": visit.title,
            "resolvedAddress": visit.parcel?.record.address ?? visit.title,
            "lat": origin[1],
            "lon": origin[0],
            "geocodedLat": visit.target[1],
            "geocodedLon": visit.target[0],
            "buildingTags": [String: Any](),
            "createdAt": isoString(visit.created),
            "targetMethod": main?.record.source ?? "Field visit location",
            "nearbyBuildings": max(0, buildings.count - 1),
            "neighbors": buildings.dropFirst().map { nb -> [String: Any] in
                var d: [String: Any] = [
                    "center": local([nb.record.lon, nb.record.lat]),
                    "outline": nb.points.map(local)
                ]
                if let a = nb.record.address { d["address"] = a }
                if let m2 = nb.record.areaM2 { d["areaM2"] = m2 }
                if let h = nb.record.heightM { d["heightM"] = h }
                return d
            },
            "features": [Any](),
            "images": reportImages,
            "notes": visit.notes.filter { !$0.text.isEmpty }.map { $0.text } + sets3D.flatMap(\.notes),
            "sources": sources,
            "designFile": designName
        ]
        if let main {
            report["footprint"] = main.points.map(local)
            report["buildingRecord"] = try jsonObject(main.record)
        }
        if let parcel = visit.parcel {
            report["parcel"] = try jsonObject(parcel.record)
            if let outer = parcel.rings.first {
                report["parcelOutline"] = FieldGeo.openRing(outer).map(local)
            }
        }
        if pack?.terrain != nil { report["terrainSource"] = "USGS 3DEP bare-earth DEM" }

        var fieldVisit: [String: Any] = [
            "version": 1,
            "id": visit.id,
            "revision": visit.revision,
            "updated": visit.updated,
            "created": visit.created,
            "title": visit.title,
            "target": visit.target,
            "origin": origin,
            "photos": try visit.photos.map { try jsonObject($0) },
            "notes": try visit.notes.map { try jsonObject($0) },
            "tasks": try visit.tasks.map { try jsonObject($0) }
        ]
        if let parcel = visit.parcel { fieldVisit["parcel"] = try jsonObject(parcel) }
        if let pid = visit.projectId { fieldVisit["projectId"] = pid }
        if let pname = visit.projectName { fieldVisit["projectName"] = pname }
        if !sets3D.isEmpty { fieldVisit["views3d"] = try sets3D.map { try jsonObject($0) } }

        var metadata = report
        metadata["fieldVisit"] = fieldVisit

        // zones.geojson
        let geoFeatures: [[String: Any]] = visit.zones.map { zone in
            let dims = FieldGeo.dimensions(zone.points, closed: zone.kind.shape == .polygon)
            let pts = zone.kind.shape == .polygon ? FieldGeo.closedRing(zone.points) : zone.points
            let geom: [String: Any]
            switch zone.kind.shape {
            case .polygon: geom = ["type": "Polygon", "coordinates": [pts]]
            case .line: geom = ["type": "LineString", "coordinates": pts]
            case .point: geom = ["type": "Point", "coordinates": pts.first ?? visit.target]
            }
            var props: [String: Any] = [
                "name": zone.name,
                "kind": zone.kind.rawValue,
                "method": zone.method,
                "mapFeet": dims.feet,
                "mapSqFt": dims.sqFt,
                "localMeters": pts.map(local)
            ]
            if let tf = zone.tapeFeet { props["tapeFeet"] = tf }
            if let ts = zone.tapeSqFt { props["tapeSqFt"] = ts }
            if let acc = zone.traceAccuracyM { props["traceAccuracyM"] = acc }
            return ["type": "Feature", "id": zone.id, "geometry": geom, "properties": props]
        }
        let zonesGeoJson: [String: Any] = ["type": "FeatureCollection", "features": geoFeatures]

        // context.md
        let summary = buildFieldSummary(visit: visit, reportImages: reportImages)
        var ctxLines = [
            "# \(oneLine(visit.title))", "",
            "Captured from site observations and public map sources.", "",
            String(format: "- **Origin (WGS84)**: %.6f, %.6f", origin[1], origin[0])
        ]
        if let pid = visit.parcel?.record.parcelID { ctxLines.append("- **Parcel ID**: \(pid)") }
        if !sources.isEmpty { ctxLines.append("- **Sources**: \(sources.joined(separator: "; "))") }
        ctxLines.append("")
        ctxLines.append(summary)
        let contextMd = ctxLines.joined(separator: "\n")

        // .gwnative design file
        let design = buildGwNativeDesign(visit: visit, pack: pack, origin: origin, reportImages: reportImages, summary: summary)

        var entries: [(String, Data)] = [
            (folder + "metadata.json", try jsonData(metadata, pretty: true)),
            (folder + "context.md", Data(contextMd.utf8)),
            (folder + "zones.geojson", try jsonData(zonesGeoJson, pretty: true)),
            (folder + designName, try jsonData(design, pretty: false))
        ]
        if let terrain = pack?.terrain {
            entries.append((folder + "elevation.json", try JSONEncoder().encode(terrain)))
        }
        for photo in visit.photos {
            let fileURL = try mediaURL(photo.file)
            if FileManager.default.fileExists(atPath: fileURL.path) {
                entries.append((folder + photo.file, try Data(contentsOf: fileURL)))
            }
        }
        for (_, v) in views3D {
            let fileURL = try mediaURL(v.file)
            if FileManager.default.fileExists(atPath: fileURL.path) {
                entries.append((folder + v.file, try Data(contentsOf: fileURL)))
            }
        }
        for note in visit.notes {
            if let rel = note.file {
                let fileURL = try mediaURL(rel)
                if FileManager.default.fileExists(atPath: fileURL.path) {
                    entries.append((folder + rel, try Data(contentsOf: fileURL)))
                }
            }
        }

        let zipData = ZipWriter.archive(entries: entries)
        guard zipData.count <= archiveLimit else {
            throw NSError(domain: "FieldExport", code: 1, userInfo: [NSLocalizedDescriptionKey: "This visit exceeds the 120 MB handoff limit."])
        }
        try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try zipData.write(to: outURL, options: .atomic)
        return outURL
    }

    private static func buildFieldSummary(visit: Visit, reportImages: [[String: Any]]) -> String {
        func nameFor(_ id: String?) -> String {
            guard let id, let z = visit.zones.first(where: { $0.id == id }) else { return "Whole property" }
            return z.name
        }
        var lines: [String] = [
            "## Field visit", "",
            "Use `zones.geojson` for feature geometry. Its coordinates are WGS84 and each feature also carries `localMeters` in this report’s east/north frame.",
            "Use the field photos below to verify site conditions. Compass references are recorded individually. Camera heights are estimates.", "",
            "### Proposal checklist", ""
        ]
        for task in visit.tasks {
            lines.append("- [\(task.done ? "x" : " ")] \(nameFor(task.zoneId)) · \(task.tag)")
        }
        lines.append(contentsOf: ["", "### Zone measurements", ""])
        for zone in visit.zones {
            let dims = FieldGeo.dimensions(zone.points, closed: zone.kind.shape == .polygon)
            var row = "- \(oneLine(zone.name)) · \(zone.kind.displayName)"
            if zone.kind.shape != .point {
                row += String(format: " · map %.1f ft", dims.feet)
                if zone.kind.shape == .polygon { row += String(format: " · %.1f sq ft", dims.sqFt) }
            }
            if let tf = zone.tapeFeet { row += " · tape \(tf) ft" }
            if let ts = zone.tapeSqFt { row += " · tape \(ts) sq ft" }
            lines.append(row)
        }
        lines.append(contentsOf: ["", "### Notes and voice memos", ""])
        for note in visit.notes {
            let text = oneLine(note.text)
            let rec = note.file.map { " · [Recording](\($0))" } ?? ""
            lines.append("- \(oneLine(nameFor(note.zoneId))) · \(text.isEmpty ? "Audio memo" : text)\(rec)")
        }
        lines.append(contentsOf: ["", "### Field photos", ""])
        for (i, photo) in visit.photos.enumerated() {
            let img = reportImages[i]
            let desc = oneLine(img["description"] as? String ?? "Site photo")
            let file = img["file"] as? String ?? photo.file
            let geo = photo.fix.map {
                String(format: "%.6f, %.6f (±%.1f m)", $0.point[1], $0.point[0], $0.accuracy)
            } ?? "GPS unavailable"
            let heading = photo.heading.map {
                String(format: "%.1f° %@", $0, photo.reference ?? "").trimmingCharacters(in: .whitespaces)
            } ?? "heading unavailable"
            let tilt = photo.lookDown.map { String(format: "%.1f° look-down", $0) } ?? "tilt unavailable"
            lines.append("- [\(desc)](\(file)) · \(geo) · \(heading) · \(tilt)")
        }
        let sets3D = visit.views3d ?? []
        if !sets3D.isEmpty {
            lines.append(contentsOf: ["", "### 3D views (landscape, yard, then house)", ""])
            for set in sets3D { lines.append(contentsOf: set.notes.map { "- \(oneLine($0))" }) }
            for ring in Field3D.ringOrder {
                for set in sets3D {
                    for v in set.views where v.ring == ring {
                        lines.append("- [\(oneLine(v.description))](\(v.file)) · \(set.source) · camera \(v.camera.map { String(format: "%.1f", $0) }.joined(separator: ", ")) m")
                    }
                }
            }
        }
        lines.append(contentsOf: [
            "", "### Groundwork field visit instructions", "",
            "Paste these into Claude as two messages, with this file and the photos attached:", "",
            "> Message 1, survey: don't change the design yet. From the field photos, zones, tape measurements and notes, list each tree and shrub with its species and a confidence, each bed, lawn and hardscape area, and the house's windows, doors and materials. Field photos and tape measurements outrank every map source. Mark what is existing and what is proposed work.", "",
            "> Message 2, build: after I check the survey, build it in the open Groundwork design with the Groundwork tools, landscape first, then the yard, then the house. The field zones and trees are already placed at their recorded points: keep them, correct their species and outlines, and save_project.", ""
        ])
        return lines.joined(separator: "\n")
    }

    private static func buildGwNativeDesign(visit: Visit, pack: JobPack?, origin: Position,
                                            reportImages: [[String: Any]], summary: String) -> [String: Any] {
        var maxExtent = 20.0
        for ring in visit.parcel?.rings ?? [] {
            for p in ring {
                let xy = FieldGeo.projectPoint(origin: origin, point: p)
                maxExtent = max(maxExtent, max(abs(xy.x), abs(xy.y)))
            }
        }
        for z in visit.zones {
            for p in z.points {
                let xy = FieldGeo.projectPoint(origin: origin, point: p)
                maxExtent = max(maxExtent, max(abs(xy.x), abs(xy.y)))
            }
        }
        let span = max(40.0, maxExtent * 2.0 + 12.0)
        var objects: [[String: Any]] = []
        for (i, ring) in (visit.parcel?.rings ?? []).enumerated() {
            let pts = FieldGeo.openRing(ring).map { p -> [String: Double] in
                let xy = FieldGeo.projectPoint(origin: origin, point: p)
                return ["x": xy.x, "y": xy.y]
            }
            objects.append(["id": "parcel-\(i)", "type": "propertyLine", "name": "Monroe County parcel boundary", "points": pts, "closed": true])
        }
        for z in visit.zones {
            let id = "field-\(visit.id)-\(z.id)"
            switch z.kind.shape {
            case .polygon:
                let pts = z.points.map { p -> [String: Double] in
                    let xy = FieldGeo.projectPoint(origin: origin, point: p)
                    return ["x": xy.x, "y": xy.y]
                }
                objects.append(["id": id, "type": "hardscape", "kind": z.kind == .hardscape ? "other" : z.kind.rawValue,
                                "name": z.name, "points": pts, "followTerrain": true])
            case .line:
                for k in 0..<max(0, z.points.count - 1) {
                    let a = FieldGeo.projectPoint(origin: origin, point: z.points[k])
                    let b = FieldGeo.projectPoint(origin: origin, point: z.points[k + 1])
                    objects.append(["id": "\(id)-\(k)", "type": "guide", "name": z.name,
                                    "a": ["x": a.x, "y": a.y], "b": ["x": b.x, "y": b.y]])
                }
            case .point:
                if let p0 = z.points.first {
                    let xy = FieldGeo.projectPoint(origin: origin, point: p0)
                    if z.kind == .tree {
                        objects.append(["id": id, "type": "plant", "species": "red-maple", "name": z.name,
                                        "x": xy.x, "y": xy.y, "estimatedExisting": true])
                    } else {
                        objects.append(["id": id, "type": "label", "name": z.name, "text": z.name,
                                        "x": xy.x, "y": xy.y, "show3d": true])
                    }
                }
            }
        }
        var terrainObj: [String: Any] = [:]
        if let terrain = pack?.terrain, terrain.size > 1 {
            let n = min(161, terrain.size)
            let unitLat = FieldGeo.projectPoint(origin: origin, point: [origin[0], origin[1] + 0.001]).y * 1000.0
            let unitLon = FieldGeo.projectPoint(origin: origin, point: [origin[0] + 0.001, origin[1]]).x * 1000.0
            let ground = FieldGeo.terrainAt(terrain, origin) ?? 0.0
            let (tw, ts, te, tn) = (terrain.bounds[0], terrain.bounds[1], terrain.bounds[2], terrain.bounds[3])
            var data = Data(capacity: n * n * 4)
            for row in 0..<n {
                for col in 0..<n {
                    let lo = origin[0] + (-span / 2.0 + span * Double(col) / Double(n - 1)) / unitLon
                    let la = origin[1] + (-span / 2.0 + span * Double(row) / Double(n - 1)) / unitLat
                    let h = FieldGeo.terrainAt(terrain, [max(tw, min(te, lo)), max(ts, min(tn, la))]) ?? ground
                    var f = Float(h - ground).bitPattern.littleEndian
                    withUnsafeBytes(of: &f) { data.append(contentsOf: $0) }
                }
            }
            terrainObj["gis"] = ["nx": n, "ny": n, "data": data.base64EncodedString()]
        }
        var cameras: [[String: Any]] = []
        for (i, p) in visit.photos.enumerated() {
            guard let cam = reportImages[i]["camera"] as? [Double], cam.count == 3,
                  let hdg = p.heading, let ld = p.lookDown else { continue }
            let (x, y, z) = (cam[0], cam[1], cam[2])
            let az = hdg * .pi / 180.0, tilt = -ld * .pi / 180.0, d = 15.0
            let desc = reportImages[i]["description"] as? String ?? "Site photo"
            cameras.append([
                "id": "field-\(visit.id)-\(p.id)",
                "name": "Field photo · \(desc)\(p.reference == "magnetic" ? " (magnetic)" : "")",
                "position": [x, z, -y],
                "target": [x + d * sin(az) * cos(tilt), z + d * sin(tilt), -y - d * cos(az) * cos(tilt)],
                "fov": p.fovDeg ?? 55.0
            ])
        }
        let checklist: [[String: Any]] = visit.tasks.map { t in
            let zn = visit.zones.first(where: { $0.id == t.zoneId })?.name ?? "Whole property"
            return ["visitId": visit.id, "id": t.id, "zone": zn, "text": t.tag, "done": t.done]
        }
        return [
            "version": 1,
            "id": visit.id,
            "info": ["name": visit.title, "notes": summary],
            "site": ["width": span, "depth": span, "x": -span / 2.0, "y": -span / 2.0,
                     "lat": origin[1], "lon": origin[0], "units": "imperial"],
            "terrain": terrainObj,
            "objects": objects,
            "cameras": cameras,
            "crm": ["fieldChecklist": checklist]
        ]
    }

    private static func jsonObject<T: Encodable>(_ value: T) throws -> Any {
        let data = try JSONEncoder().encode(value)
        return try JSONSerialization.jsonObject(with: data)
    }

    private static func jsonData(_ object: Any, pretty: Bool) throws -> Data {
        try JSONSerialization.data(withJSONObject: object, options: pretty ? [.prettyPrinted, .sortedKeys] : [])
    }

    // MARK: - Team Sync

    static func validateServer(_ input: String) throws -> String {
        guard let url = URL(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme?.lowercased() == "https",
              let host = url.host, !host.isEmpty,
              url.user == nil, url.password == nil,
              (url.path.isEmpty || url.path == "/"),
              url.query == nil, url.fragment == nil else {
            throw NSError(domain: "FieldSync", code: 1, userInfo: [NSLocalizedDescriptionKey: "Enter the HTTPS address of the Groundwork server, with no path."])
        }
        return "https://\(host)\(url.port.map { ":\($0)" } ?? "")"
    }

    static func readInbox(server: String, key: String) async throws -> [InboxEntry] {
        var req = URLRequest(url: URL(string: server + syncEndpoint)!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        let (data, resp) = try await URLSession.shared.data(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else {
            throw NSError(domain: "FieldSync", code: code, userInfo: [NSLocalizedDescriptionKey: "Groundwork responded with HTTP \(code)."])
        }
        return try JSONDecoder().decode([InboxEntry].self, from: data)
    }

    static func uploadVisitZip(server: String, key: String, visitId: String, revision: Int, zipURL: URL) async throws -> Int {
        var req = URLRequest(url: URL(string: "\(server)\(syncEndpoint)/\(visitId)/\(revision)")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 90)
        req.httpMethod = "PUT"
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        req.setValue("application/zip", forHTTPHeaderField: "Content-Type")
        let body = try Data(contentsOf: zipURL)
        let (data, resp) = try await URLSession.shared.upload(for: req, from: body)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else {
            throw NSError(domain: "FieldSync", code: code, userInfo: [NSLocalizedDescriptionKey: "Groundwork responded with HTTP \(code)."])
        }
        let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        return obj?["revision"] as? Int ?? 0
    }

    static func downloadInboxZip(server: String, key: String, entry: InboxEntry, dest: URL) async throws -> URL {
        var req = URLRequest(url: URL(string: "\(server)\(syncEndpoint)/\(entry.id)/\(entry.revision)")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 90)
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        let (data, resp) = try await URLSession.shared.data(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else {
            throw NSError(domain: "FieldSync", code: code, userInfo: [NSLocalizedDescriptionKey: "Groundwork responded with HTTP \(code)."])
        }
        try FileManager.default.createDirectory(at: dest.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: dest, options: .atomic)
        return dest
    }
}

// MARK: - Pure Swift Standard PKZIP Writer (zero external dependencies)

enum ZipWriter {
    private static let crcTable: [UInt32] = (0..<256).map { i -> UInt32 in
        var c = UInt32(i)
        for _ in 0..<8 { c = (c & 1) != 0 ? (0xEDB88320 ^ (c >> 1)) : (c >> 1) }
        return c
    }

    private static func crc32(_ data: Data) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        for byte in data {
            crc = crcTable[Int((crc ^ UInt32(byte)) & 0xFF)] ^ (crc >> 8)
        }
        return crc ^ 0xFFFFFFFF
    }

    static func archive(entries: [(String, Data)]) -> Data {
        var out = Data()
        var central = Data()
        for (name, payload) in entries {
            let nameData = Data(name.utf8)
            let crc = crc32(payload)
            let size = UInt32(payload.count)
            let localOffset = UInt32(out.count)

            // Local file header
            appendU32(&out, 0x04034B50)
            appendU16(&out, 20) // version needed
            appendU16(&out, 0x0800) // UTF-8 flag
            appendU16(&out, 0) // method: STORE
            appendU16(&out, 0) // mod time
            appendU16(&out, 0) // mod date
            appendU32(&out, crc)
            appendU32(&out, size)
            appendU32(&out, size)
            appendU16(&out, UInt16(nameData.count))
            appendU16(&out, 0) // extra length
            out.append(nameData)
            out.append(payload)

            // Central directory header
            appendU32(&central, 0x02014B50)
            appendU16(&central, 20)
            appendU16(&central, 20)
            appendU16(&central, 0x0800)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU32(&central, crc)
            appendU32(&central, size)
            appendU32(&central, size)
            appendU16(&central, UInt16(nameData.count))
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU32(&central, 0)
            appendU32(&central, localOffset)
            central.append(nameData)
        }
        let cdOffset = UInt32(out.count)
        let cdSize = UInt32(central.count)
        out.append(central)

        // End of central directory
        appendU32(&out, 0x06054B50)
        appendU16(&out, 0)
        appendU16(&out, 0)
        appendU16(&out, UInt16(entries.count))
        appendU16(&out, UInt16(entries.count))
        appendU32(&out, cdSize)
        appendU32(&out, cdOffset)
        appendU16(&out, 0)
        return out
    }

    private static func appendU16(_ d: inout Data, _ v: UInt16) {
        var le = v.littleEndian
        withUnsafeBytes(of: &le) { d.append(contentsOf: $0) }
    }

    private static func appendU32(_ d: inout Data, _ v: UInt32) {
        var le = v.littleEndian
        withUnsafeBytes(of: &le) { d.append(contentsOf: $0) }
    }
}
