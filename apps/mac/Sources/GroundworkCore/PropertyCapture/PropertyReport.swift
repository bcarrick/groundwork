// Property capture: what a capture collects about one address, and the context.md written next to
// its images so Claude or ChatGPT can build the property in Groundwork through its MCP tools.
// Pure data and math; the network and MapKit work is in PropertyCaptureEngine.swift.

import Foundation

public enum PropertyCapture {}

public struct CaptureOptions: Sendable, Equatable {
    public enum Coverage: String, CaseIterable, Sendable, Identifiable {
        case quick = "Quick", standard = "Standard", detailed = "Detailed"
        public var id: String { rawValue }
    }

    /// Apple Maps 3D (Flyover) views orbiting the building.
    public var flyover = true
    /// Google Photorealistic 3D Tiles views framed on the lot, landscape first (needs the Google key
    /// with Map Tiles API enabled).
    public var google3d = false
    /// Apple Look Around street-level views.
    public var lookAround = true
    /// Top-down aerial imagery (Esri) and Apple satellite and map views.
    public var aerial = true
    /// OpenStreetMap footprint and tags, nearby features, terrain slope.
    public var siteInfo = true
    /// Google Street View Static API (needs the user's own API key).
    public var streetView = false
    public var coverage: Coverage = .standard
    /// Close-up Street View shots of the facade, entry, beds and side yards (needs the Google key).
    public var closeups = true
    /// Street View shots aimed at each tree on the lot that the street can see, for naming species
    /// (needs the Google key and lidar, which finds the trees).
    public var treePhotos = true
    /// USGS lidar: building and tree heights, roof planes, 1 m terrain (US only; sets up Python on first use).
    public var lidar = false
    /// A point on the building to capture, picked on the map; nil to find it from the address.
    public var targetLat: Double?
    public var targetLon: Double?
    public init() {}
}

/// Another building near the property, in the report's local meters.
public struct NearbyBuilding: Codable, Sendable, Equatable {
    public var address: String?
    public var center: [Double]
    public var outline: [[Double]]
    public var areaM2: Double?
    public var heightM: Double?
}

/// How the capture made sure it is looking at the right house.
public struct AddressCheck: Codable, Sendable, Equatable {
    public enum Verdict: String, Codable, Sendable { case confirmed, mismatch, unverified }
    public struct Sighting: Codable, Sendable, Equatable {
        public var file: String
        public var numbers: [String]
        /// The building the photo was aimed at, when it was a close-up.
        public var building: String?
    }
    public var typedNumber: String?
    /// Address on the building record chosen as the target.
    public var recordAddress: String?
    public var parcelAddress: String?
    /// House numbers read in street-level photos.
    public var sightings: [Sighting] = []
    /// Addresses of the buildings around the target, for orientation.
    public var neighborAddresses: [String] = []
    public var verdict: Verdict = .unverified
    public var summary: String = ""
}

public struct CapturedImage: Codable, Sendable, Identifiable, Equatable {
    public var id: String { file }
    /// Path relative to the capture folder.
    public var file: String
    public var source: String
    /// orbit, top-down, street, aerial, map or contact-sheet.
    public var kind: String
    public var description: String
    /// Compass direction the camera looks (0 = north, 90 = east).
    public var headingDeg: Double?
    /// How far below the horizon the camera looks (0 = level, 90 = straight down).
    public var lookDownDeg: Double?
    /// Distance from the camera to what it looks at.
    public var distanceM: Double?
    /// Camera position in meters [x east, y north, z up] from the building centroid at ground level.
    public var camera: [Double]?
    public var fovDeg: Double?
    /// A good image to start with or to upload when only a few are allowed.
    public var key = false
    /// Imagery date, when the provider gives one.
    public var date: String?
    /// Street View panorama id and position, for revisiting or camera matching.
    public var panoID: String?
    public var panoLatLon: [Double]?
    /// Focal length in pixels (square image), from the field of view.
    public var focalPx: Double?
    /// House numbers read in the photo.
    public var numbers: [String]?
    /// The tree (T1…) the photo is aimed at.
    public var plantID: String?
    /// Footprint edges (walls E0…) a ruler was drawn on in this photo.
    public var walls: [Int]?

    public init(file: String, source: String, kind: String, description: String, headingDeg: Double? = nil, lookDownDeg: Double? = nil,
                distanceM: Double? = nil, camera: [Double]? = nil, fovDeg: Double? = nil, key: Bool = false, date: String? = nil) {
        self.file = file; self.source = source; self.kind = kind; self.description = description
        self.headingDeg = headingDeg; self.lookDownDeg = lookDownDeg; self.distanceM = distanceM
        self.camera = camera; self.fovDeg = fovDeg; self.key = key; self.date = date
    }
}

public struct FootprintStats: Codable, Sendable, Equatable {
    public var areaM2: Double
    public var perimeterM: Double
    /// Sides of the smallest rectangle around the footprint.
    public var lengthM: Double
    public var widthM: Double
    /// Compass bearing of the long side, 0–180.
    public var longAxisBearingDeg: Double
    public var vertexCount: Int

    /// Stats for a footprint in local meters (x east, y north).
    public static func compute(_ pts: [Vec2]) -> FootprintStats? {
        guard pts.count >= 3 else { return nil }
        var perimeter = 0.0
        for i in pts.indices { let q = pts[(i + 1) % pts.count]; perimeter += hypot(q.x - pts[i].x, q.y - pts[i].y) }
        // The smallest-area bounding rectangle has a side along one of the polygon's edges.
        var best: (area: Double, a: Double, b: Double, dir: Vec2)?
        for i in pts.indices {
            let q = pts[(i + 1) % pts.count]
            let len = hypot(q.x - pts[i].x, q.y - pts[i].y)
            guard len > 1e-6 else { continue }
            let u = Vec2((q.x - pts[i].x) / len, (q.y - pts[i].y) / len), v = Vec2(-u.y, u.x)
            let us = pts.map { $0.x * u.x + $0.y * u.y }, vs = pts.map { $0.x * v.x + $0.y * v.y }
            let a = us.max()! - us.min()!, b = vs.max()! - vs.min()!
            if best == nil || a * b < best!.area - 1e-9 { best = (a * b, a, b, u) }
        }
        guard let r = best else { return nil }
        let longDir = r.a >= r.b ? r.dir : Vec2(-r.dir.y, r.dir.x)
        var bearing = PropertyCapture.bearing(Vec2(0, 0), longDir).truncatingRemainder(dividingBy: 180)
        if bearing < 0 { bearing += 180 }
        return FootprintStats(areaM2: Polygon.area(pts), perimeterM: perimeter, lengthM: max(r.a, r.b), widthM: min(r.a, r.b),
                              longAxisBearingDeg: bearing, vertexCount: pts.count)
    }
}

public struct SiteFeature: Codable, Sendable, Equatable {
    public var kind: String
    public var name: String?
    public var distanceM: Double
    /// Compass bearing from the building centroid.
    public var bearingDeg: Double
    public init(kind: String, name: String?, distanceM: Double, bearingDeg: Double) {
        self.kind = kind; self.name = name; self.distanceM = distanceM; self.bearingDeg = bearingDeg
    }
}

public struct SlopeInfo: Codable, Sendable, Equatable {
    /// Highest minus lowest point over the sampled area.
    public var rangeM: Double
    /// Average grade of the best-fit plane, in percent.
    public var gradePercent: Double
    /// Compass bearing the ground falls toward (nil when it is flat).
    public var downhillBearingDeg: Double?
    public var sampledSizeM: Double

    /// Fits a plane to an elevation grid (row 0 to the south, column 0 to the west).
    public static func fit(_ grid: [Float], nx: Int, ny: Int, sizeM: Double) -> SlopeInfo? {
        guard nx > 1, ny > 1, grid.count == nx * ny, let mn = grid.min(), let mx = grid.max() else { return nil }
        // Least squares z = a x + b y + c on a centered, symmetric grid: a and b separate.
        var sxz = 0.0, syz = 0.0, sxx = 0.0, syy = 0.0
        for j in 0..<ny {
            for i in 0..<nx {
                let x = -sizeM / 2 + sizeM * Double(i) / Double(nx - 1)
                let y = -sizeM / 2 + sizeM * Double(j) / Double(ny - 1)
                let z = Double(grid[j * nx + i])
                sxz += x * z; syz += y * z; sxx += x * x; syy += y * y
            }
        }
        let a = sxz / sxx, b = syz / syy
        let grade = hypot(a, b) * 100
        let downhill = grade < 0.5 ? nil : PropertyCapture.bearing(Vec2(0, 0), Vec2(-a, -b))
        return SlopeInfo(rangeM: Double(mx - mn), gradePercent: grade, downhillBearingDeg: downhill, sampledSizeM: sizeM)
    }
}

public struct PropertyReport: Codable, Sendable {
    /// The address as the user typed it.
    public var address: String
    /// The address as the geocoder matched it.
    public var resolvedAddress: String
    /// Where the camera aims: the building centroid when a footprint was found, else the geocoded point.
    public var lat: Double
    public var lon: Double
    public var geocodedLat: Double
    public var geocodedLon: Double
    public var createdAt: Date
    /// Main building outline in meters (x east, y north) from the building centroid, counter-clockwise.
    public var footprint: [[Double]]?
    public var buildingTags: [String: String] = [:]
    public var stats: FootprintStats?
    public var nearbyBuildings = 0
    /// Nearest named street, which the front of the house most likely faces.
    public var street: SiteFeature?
    public var features: [SiteFeature] = []
    public var slope: SlopeInfo?
    public var images: [CapturedImage] = []
    public var notes: [String] = []
    public var sources: [String] = []
    /// How the target building was chosen.
    public var targetMethod: String?
    public var buildingRecord: BuildingRecord?
    public var neighbors: [NearbyBuilding] = []
    public var parcel: ParcelRecord?
    /// Lot outline in local meters.
    public var parcelOutline: [[Double]]?
    public var addressCheck: AddressCheck?
    public var lidar: LidarSummary?
    /// The Groundwork design written into the capture folder.
    public var designFile: String?
    public var terrainSource: String?

    public init(address: String, resolvedAddress: String, lat: Double, lon: Double, createdAt: Date = Date()) {
        self.address = address; self.resolvedAddress = resolvedAddress
        self.lat = lat; self.lon = lon; geocodedLat = lat; geocodedLon = lon
        self.createdAt = createdAt
    }
}

// MARK: - Helpers

extension PropertyCapture {
    /// Every capture folder ends with this, so a capture is recognizable as Groundwork's: `<address>.groundwork`.
    public static let folderSuffix = ".groundwork"

    /// A Finder-safe folder name for an address.
    public static func folderName(_ address: String) -> String {
        var s = address.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-").replacingOccurrences(of: "\\", with: "-")
        s = s.components(separatedBy: .newlines).joined(separator: " ")
        s = s.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        while s.hasPrefix(".") { s.removeFirst() }
        s = s.trimmingCharacters(in: CharacterSet(charactersIn: " ,."))
        if s.count > 120 { s = String(s.prefix(120)).trimmingCharacters(in: CharacterSet(charactersIn: " ,.")) }
        return s.isEmpty ? "Property" : s
    }

    /// `base/name<suffix>`, or `base/name 2<suffix>`, `name 3<suffix>`… when it already exists.
    public static func uniqueFolder(in base: URL, name: String, suffix: String = "", exists: (URL) -> Bool = { FileManager.default.fileExists(atPath: $0.path) }) -> URL {
        var url = base.appendingPathComponent(name + suffix, isDirectory: true)
        var n = 2
        while exists(url) { url = base.appendingPathComponent("\(name) \(n)\(suffix)", isDirectory: true); n += 1 }
        return url
    }

    /// Compass bearing in degrees (0 = north, 90 = east) from a to b, in local meters.
    public static func bearing(_ a: Vec2, _ b: Vec2) -> Double {
        var d = atan2(b.x - a.x, b.y - a.y) * 180 / .pi
        if d < 0 { d += 360 }
        return d
    }

    public static func compass(_ deg: Double) -> String {
        let names = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]
        let d = (deg.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
        return names[Int((d + 22.5) / 45) % 8]
    }

    /// A point `meters` away from a latitude/longitude toward a compass bearing.
    public static func offset(lat: Double, lon: Double, bearing: Double, meters: Double) -> (lat: Double, lon: Double) {
        let r = 6_378_137.0, b = bearing * .pi / 180
        return (lat + meters * cos(b) / r * 180 / .pi, lon + meters * sin(b) / (r * cos(lat * .pi / 180)) * 180 / .pi)
    }

    /// Where a camera sits that looks at the origin from `distance` meters, `pitch` degrees off
    /// straight down (MapKit's convention) and facing `heading`.
    public static func orbitCamera(heading: Double, pitch: Double, distance: Double) -> [Double] {
        let h = heading * .pi / 180, p = pitch * .pi / 180
        let horiz = distance * sin(p)
        // "+ 0" turns -0.0 into 0.0 so the file reads cleanly.
        return [-sin(h) * horiz, -cos(h) * horiz, distance * cos(p)].map { ($0 * 10).rounded() / 10 + 0 }
    }

    public struct OrbitShot: Sendable, Equatable {
        public var heading: Double
        /// MapKit pitch: degrees off straight down.
        public var pitch: Double
        /// Multiple of the base orbit distance.
        public var distance: Double
    }

    /// The 3D views to take around the building for a coverage level.
    public static func orbitPlan(_ c: CaptureOptions.Coverage) -> [OrbitShot] {
        let rings: [(pitch: Double, count: Int, distance: Double)]
        switch c {
        case .quick: rings = [(45, 8, 1), (65, 8, 1)]
        case .standard: rings = [(35, 12, 1), (55, 12, 1), (70, 12, 0.85), (50, 4, 2.4)]
        case .detailed: rings = [(30, 24, 1), (45, 24, 1), (60, 24, 0.9), (72, 24, 0.8), (50, 8, 2.4)]
        }
        return rings.flatMap { ring in
            (0..<ring.count).map { OrbitShot(heading: Double($0) * 360 / Double(ring.count), pitch: ring.pitch, distance: ring.distance) }
        }
    }

    /// Points around the property to look at it from, for street-level sources: the property first.
    public static func ringPoints(_ c: CaptureOptions.Coverage) -> [(bearing: Double, meters: Double)] {
        let rings: [(meters: Double, count: Int)]
        switch c {
        case .quick: rings = [(25, 4)]
        case .standard: rings = [(20, 8), (40, 4)]
        case .detailed: rings = [(15, 8), (30, 8), (50, 8)]
        }
        return [(0, 0)] + rings.flatMap { r in (0..<r.count).map { (Double($0) * 360 / Double(r.count), r.meters) } }
    }

    /// How far the 3D orbit camera sits, from the building's longest side.
    public static func orbitDistance(buildingSize: Double?) -> Double {
        max(120, (buildingSize ?? 18) * 4.5)
    }
}

// MARK: - context.md

extension PropertyReport {
    /// Where a point is relative to the house: front, back or side yard (as seen from the street),
    /// plus distance and direction from the house center.
    public func yardDescription(_ x: Double, _ y: Double) -> String {
        let d = hypot(x, y)
        let dir = PropertyCapture.compass(PropertyCapture.bearing(Vec2(0, 0), Vec2(x, y)))
        guard let fp = footprint, fp.count > 2 else { return "\(f(d, 0)) m \(dir) of the house" }
        let b = (street?.bearingDeg ?? 180) * .pi / 180
        let s = Vec2(sin(b), cos(b)), t = Vec2(s.y, -s.x)
        let ps = fp.map { $0[0] * s.x + $0[1] * s.y }, pt = fp.map { $0[0] * t.x + $0[1] * t.y }
        let along = x * s.x + y * s.y, across = x * t.x + y * t.y
        let zone: String
        if along > ps.max()! + 0.5 { zone = "front yard" }
        else if along < ps.min()! - 0.5 { zone = "back yard" }
        else if across > pt.max()! { zone = "left side yard" }   // +t is the viewer's left, facing the house
        else if across < pt.min()! { zone = "right side yard" }
        else { zone = "against the house" }
        return "\(zone), \(f(d, 0)) m \(dir) of the house center"
    }

    func f(_ v: Double, _ digits: Int = 1) -> String { String(format: "%.\(digits)f", v) }

    /// The Markdown file a person hands to Claude along with the images: only what helps build the
    /// model, landscape first. Everything else the capture found stays in `metadata.json`.
    public func contextMarkdown() -> String {
        var md: [String] = []
        let date = ISO8601DateFormatter.string(from: createdAt, timeZone: .current, formatOptions: [.withFullDate])
        md.append("# Property context: \(address)")
        md.append("")
        if resolvedAddress != address { md.append("Matched as: \(resolvedAddress)."); md.append("") }
        md.append("Captured by Groundwork on \(date), for building this property as it is today in Groundwork through its MCP tools. Positions are meters from the center of the house at ground level: x = east, y = north, z = up, the design's own coordinates (give them with an `m` unit, like \"4.2m\", since the design may be in feet). Everything else the capture found, including each photo's camera, is in `metadata.json`.")
        md.append("")

        if let c = addressCheck, c.verdict != .confirmed {
            md.append("## Address check")
            md.append("")
            if c.verdict == .mismatch {
                md.append("**Warning: this may not be \(address).** \(c.summary) Check the street-level photos before modeling, and recapture with the right address or pick the house on the map.")
            } else {
                md.append("**Not verified.** \(c.summary)")
            }
            md.append("")
        }

        let design = designFile.map { "`\($0)`" } ?? "the capture's Groundwork design"
        md.append("## How to use this file")
        md.append("")
        md.append("Open \(design) in Groundwork and choose Assistants > Connect Claude. Then, in one Claude chat:")
        md.append("")
        md.append("1. Attach this file and the images under \"Images to attach\", and paste the survey message (`\(Self.surveyPromptFile)` holds it as plain text). Claude reads the photos and writes down what is there, without changing the design.")
        md.append("2. Check the survey and correct anything wrong in a reply. Then paste the build message (`\(Self.buildPromptFile)`): Claude builds the design from the survey with the Groundwork tools.")
        md.append("")
        md.append("### Message 1: survey")
        md.append("")
        md.append(contentsOf: Self.quote(surveyPrompt()))
        md.append("")
        md.append("### Message 2: build")
        md.append("")
        md.append(contentsOf: Self.quote(buildPrompt()))
        md.append("")

        let keys = startImages()
        if !keys.isEmpty {
            md.append("## Images to attach")
            md.append("")
            md.append("In this order: the landscape first, then the yard, then the house.")
            md.append("")
            for im in keys { md.append("- `\(im.file)`: \(im.description)") }
            md.append("")
        }

        md.append(contentsOf: landscapeSection())

        md.append("## Yard")
        md.append("")
        if let st = street {
            md.append("- Street: \(st.name ?? "unnamed"), \(f(st.distanceM, 0)) m to the \(PropertyCapture.compass(st.bearingDeg)). The front of the house most likely faces \(PropertyCapture.compass(st.bearingDeg)); confirm with the street-level photos.")
        }
        if let sl = slope {
            if let d = sl.downhillBearingDeg {
                md.append("- Terrain: about \(f(sl.gradePercent)) % grade falling toward the \(PropertyCapture.compass(d)), \(f(sl.rangeM)) m of relief (already in the design).")
            } else {
                md.append("- Terrain: essentially flat, \(f(sl.rangeM)) m of relief.")
            }
        }
        if let a = parcel?.acres { md.append("- Lot: \(f(a, 2)) acres (\(f(a * 4046.86, 0)) m²)" + (parcel?.parcelID.map { ", parcel \($0)" } ?? "") + ".") }
        if let lot = parcelOutline, lot.count > 2 {
            md.append("- Lot lines (x, y), already in the design:")
            md.append("")
            md.append("```")
            md.append(lot.map { "(\(f($0[0], 1)), \(f($0[1], 1)))" }.joined(separator: ", "))
            md.append("```")
        }
        if street == nil && slope == nil && parcel == nil { md.append("Nothing was found about the yard beyond the images.") }
        md.append("")

        md.append(contentsOf: houseSection())

        if !notes.isEmpty {
            md.append("## Notes from the capture")
            md.append("")
            for n in notes { md.append("- \(n)") }
            md.append("")
        }

        md.append("## Sources")
        md.append("")
        md.append((sources.isEmpty ? "" : sources.joined(separator: "; ") + ". ") + "Imagery stays subject to its provider's terms: keep it for your own reference and modeling, and don't republish it.")
        md.append("")
        return md.joined(separator: "\n")
    }

    static func quote(_ text: String) -> [String] {
        text.split(separator: "\n", omittingEmptySubsequences: false).map { $0.isEmpty ? ">" : "> \($0)" }
    }

    /// Trees and shrubs by ID with where lidar measured them, and the species IDs to pick from.
    func landscapeSection() -> [String] {
        let osmTrees = features.filter { $0.kind.hasPrefix("tree") }
        guard lidar != nil || !osmTrees.isEmpty else { return [] }
        var md = ["## Landscape", ""]
        if let l = lidar {
            md.append("Lidar (USGS 3DEP, survey \(l.survey)) measured where each plant is, how tall and how wide; it can't tell species, and plants may have grown or gone since. Every tree has an ID (T1…) and every shrub patch one (S1…), the same IDs drawn on `aerial/plants_numbered.jpg`, the zone boards and the tree photos' file names. The design holds each one as a placeholder named \"T1 (species to confirm)\".")
            for n in l.notes ?? [] { md.append(""); md.append(n) }
            md.append("")
            let trees = lotTrees
            if !trees.isEmpty {
                md.append("Trees \(l.trees.first?.onLot != nil ? "on the lot" : "within 30 m"):")
                md.append("")
                md.append("| ID | Where | x, y | Height | Crown spread | Photos |")
                md.append("|---|---|---|---|---|---|")
                for t in trees.prefix(30) {
                    let photos = images.filter { t.id != nil && $0.plantID == t.id }.map { "`\($0.file)`" }
                    md.append("| \(t.id ?? "") | \(yardDescription(t.x, t.y)) | (\(f(t.x)), \(f(t.y))) | \(f(t.heightM)) m | \(f(t.crownRadiusM * 2)) m | \(photos.isEmpty ? "aerial only" : photos.joined(separator: ", ")) |")
                }
                md.append("")
            }
            if let shrubs = l.shrubs, !shrubs.isEmpty {
                md.append("Shrubs, hedges and bed plantings 0.5–3 m tall (lidar can't tell these from fences or parked cars, so check the photos):")
                md.append("")
                md.append("| ID | Where | x, y | Height | Size |")
                md.append("|---|---|---|---|---|")
                for sh in shrubs.prefix(25) {
                    md.append("| \(sh.id ?? "") | \(yardDescription(sh.x, sh.y)) | (\(f(sh.x)), \(f(sh.y))) | \(f(sh.heightM)) m | \(f(sh.areaM2, 0)) m², \(f(sh.lengthM)) m long |")
                }
                md.append("")
            }
        } else {
            md.append("Trees mapped in OpenStreetMap: " + osmTrees.prefix(10).map { "\($0.kind), \(f($0.distanceM, 0)) m \(PropertyCapture.compass($0.bearingDeg))" }.joined(separator: "; ") + ".")
            md.append("")
        }
        return md
    }

    /// The house: size, height, roof and the numbered walls that openings go on.
    func houseSection() -> [String] {
        var md = ["## House", ""]
        var facts: [String] = []
        if let s = stats {
            facts.append("Footprint: \(f(s.areaM2, 0)) m², \(f(s.lengthM)) m × \(f(s.widthM)) m, long side running \(PropertyCapture.compass(s.longAxisBearingDeg))–\(PropertyCapture.compass(s.longAxisBearingDeg + 180)) (traced from aerial imagery; usually within about a meter)")
        } else {
            facts.append("No building outline was found: estimate the size from the aerial (it has a scale bar)")
        }
        let levels = buildingTags["building:levels"].flatMap(Double.init) ?? parcel?.stories
        if let b = lidar?.building {
            facts.append("Height (lidar): roof ridge \(f(b.ridgeM)) m" + (b.eaveM.map { ", eaves about \(f($0)) m" } ?? "") + " above the ground")
        } else if let h = buildingTags["height"].flatMap({ Double($0.split(separator: " ").first ?? "") }) {
            facts.append("Height (mapped): \(f(h)) m to the top of the roof")
        } else if let lv = levels {
            facts.append("Height: none measured. With \(f(lv, 0)) level\(lv == 1 ? "" : "s"), expect about \(f(lv * 3)) m to the eaves plus the roof")
        } else {
            facts.append("Height: none measured; count floors in the photos and allow about 2.7–3 m per floor")
        }
        var record: [String] = []
        if let lv = levels { record.append("\(f(lv, lv == lv.rounded() ? 0 : 1)) stor\(lv == 1 ? "y" : "ies")") }
        if let st = parcel?.style { record.append(st) }
        if let y = parcel?.yearBuilt { record.append("built \(y)") }
        if let w = parcel?.exteriorWall { record.append("\(w) walls") }
        for (k, label) in [("roof:shape", "roof"), ("roof:material", "roof material"), ("building:material", "wall material"), ("building:colour", "wall color")] {
            if let v = buildingTags[k] { record.append("\(label) \(v)") }
        }
        if !record.isEmpty { facts.append("On record: " + record.joined(separator: ", ") + " (records can lag behind renovations; trust the photos)") }
        for fact in facts { md.append("- \(fact).") }
        if let planes = lidar?.building?.roofPlanes, !planes.isEmpty {
            md.append("")
            md.append("Roof planes from lidar (opposite planes mark a gable or hip ridge between them; four similar planes facing all sides mean a hip roof):")
            md.append("")
            md.append("| Faces | Pitch | Area |")
            md.append("|---|---|---|")
            for p in planes {
                md.append("| \(p.facesDeg.map { "\(f($0, 0))° \(PropertyCapture.compass($0))" } ?? "flat") | \(f(p.pitchDeg, 0))°\(p.pitch12.map { " (\(f($0, 1))/12)" } ?? "") | \(f(p.areaM2, 0)) m² |")
            }
        }
        md.append("")
        let wallList = walls()
        if !wallList.isEmpty {
            md.append("Walls, numbered as Groundwork numbers the house's edges. An opening sits at an **offset**: meters from the wall's start corner to the opening's center. The `_ruler` photos draw each wall's ground line, eave line and a tick every meter from its start corner. The floor is about 0.3 m above the ground, and sills are measured from the floor.")
            md.append("")
            md.append("| Wall | Start (x, y) | End (x, y) | Length | Faces | Seen as | Ruler photos |")
            md.append("|---|---|---|---|---|---|---|")
            for w in wallList {
                let photos = images.filter { $0.walls?.contains(w.index) == true }.map { "`\($0.file)`" }
                md.append("| \(w.name) | (\(f(w.start.x)), \(f(w.start.y))) | (\(f(w.end.x)), \(f(w.end.y))) | \(f(w.length)) m | \(f(w.facesDeg, 0))° \(PropertyCapture.compass(w.facesDeg)) | \(w.side ?? "") | \(photos.isEmpty ? "none" : photos.joined(separator: ", ")) |")
            }
            md.append("")
        }
        return md
    }

    /// The images to attach, most useful first and at most 19 (claude.ai takes 20 files in a message,
    /// counting this one): the numbered plant aerial, the zone boards, the tree photos, the ruled front,
    /// then the close-ups, one annotated aerial, a few orbit views and the contact sheets.
    public func startImages() -> [CapturedImage] {
        func rank(_ im: CapturedImage) -> Int? {
            let file = im.file
            if file == "aerial/plants_numbered.jpg" { return 0 }
            if im.kind == "board" { return 1 }
            if file.contains("/trees/"), file.hasSuffix("_whole.jpg") { return 2 }
            if file.contains("/closeups/"), file.hasSuffix("_front_ruler.jpg") { return 3 }
            if file.contains("/closeups/"), file.hasSuffix("_front.jpg"), im.key { return 4 }
            if file.contains("/trees/"), file.hasSuffix("_crown.jpg") { return 5 }
            if file.contains("/closeups/"), file.contains("beds") || file.contains("yard") || file.contains("-side") { return 6 }
            guard im.key else { return nil }
            switch im.kind {
            case "aerial": return 7
            // The Google yard-from-above views show beds and plant masses, the back yard too.
            case "orbit": return im.source.hasPrefix("Google") ? 5 : 8
            case "street": return 9
            case "contact-sheet": return 10
            default: return 11
            }
        }
        // Without a numbered aerial, the annotated one leads.
        let hasPlants = images.contains { $0.file == "aerial/plants_numbered.jpg" }
        let ranked = images.enumerated().compactMap { e -> (Int, Int, CapturedImage)? in
            guard var r = rank(e.element) else { return nil }
            if !hasPlants, r == 7 { r = 0 }
            return (r, e.offset, e.element)
        }.sorted { ($0.0, $0.1) < ($1.0, $1.1) }
        // claude.ai takes 20 files in a message; this file is one of them.
        return Array(ranked.map { $0.2 }.prefix(19))
    }

    /// The two messages as plain text files next to context.md.
    public static let surveyPromptFile = "prompt-1-survey.txt"
    public static let buildPromptFile = "prompt-2-build.txt"

    /// Message 1: Claude reads the photos and writes down the landscape, the yard and the house,
    /// without touching the design, so the person can check it before anything is built.
    public func surveyPrompt() -> String {
        let hasTrees = !(lidar?.trees.isEmpty ?? true) || !(lidar?.shrubs?.isEmpty ?? true)
        let ruled = Set(images.flatMap { $0.walls ?? [] }).sorted()
        let boards = images.contains { $0.kind == "board" }
        let treePhotos = images.contains { $0.file.contains("/trees/") }
        let google3D = images.contains { $0.kind == "orbit" && $0.source.hasPrefix("Google") }
        var p: [String] = []
        p.append("Survey this property for a Groundwork design. Don't change the design yet: from the attached photos and the property context (context.md), write the survey below. Priority: the landscape first, then the yard, then the house. Mark anything you're guessing.")
        p.append("")
        var plantPhotos: [String] = []
        if treePhotos { plantPhotos.append("`street-level/trees/<ID>_*.jpg`") }
        if boards { plantPhotos.append("the zone boards") }
        if hasTrees { plantPhotos.append("`aerial/plants_numbered.jpg`") }
        plantPhotos.append("the street-level close-ups")
        p.append("1. Plants. " + (hasTrees
            ? "A table of every tree (T1…) and shrub patch (S1…) in the Landscape section: ID, species (common and botanical name), confidence (high when a photo shows leaves or bark clearly, low when only the aerial does) and what you saw: leaves, needles, bark, form, flowers or fruit. Use \(plantPhotos.joined(separator: ", "))."
            : "A table of every tree and shrub you can see: species (common and botanical name), confidence (high, medium, low), what you saw, x, y and rough height.")
            + " Then list plants lidar missed (perennials, groundcovers, small shrubs) with species and x, y.")
        p.append("2. Yard. Each bed, lawn, driveway, walk, patio, fence and garden wall: kind, outline corners as x, y in meters" + (boards ? " (read them off the zone boards' 1 m grid)" : " (measure them on the aerial; it has a scale bar)") + (google3D ? ", using the Google 3D views (`3d-orbit/orbit_yard_*`) for the back and side yards" : "") + ", material, edging, and what grows in each bed.")
        p.append("3. House. " + (ruled.isEmpty
            ? "For each wall the street photos show (E numbers from the House section): every window, door and garage door with kind, offset from the wall's start corner, width, height and sill above the floor."
            : "For walls " + ruled.map { "E\($0)" }.joined(separator: ", ") + ", from their `_ruler` photos: every window, door and garage door with kind, offset read off the meter ticks from the wall's start corner, width, height and sill above the floor.")
            + " Then the siding, trim and roof: materials and colors.")
        p.append("4. Gaps. What no photo shows, and anything in context.md the photos contradict.")
        return p.joined(separator: "\n")
    }

    /// Message 2: build the surveyed property in the open Groundwork design through Groundwork's MCP
    /// tools, the landscape first, then the yard, then the house.
    public func buildPrompt() -> String {
        let hasTrees = !(lidar?.trees.isEmpty ?? true) || !(lidar?.shrubs?.isEmpty ?? true)
        let ruled = Set(images.flatMap { $0.walls ?? [] }).sorted()
        let design = designFile.map { "`\($0)`" } ?? "the capture's Groundwork design"
        var p: [String] = []
        p.append("Now build it with the Groundwork tools, from your survey and my corrections. Give every length and position with a unit, like \"4.2m\" (the design may be in feet); positions are x east, y north, in meters from the house center.")
        p.append("")
        let placeholders = hasTrees ? " and each measured tree and shrub as a placeholder named after its ID (\"T1 (species to confirm)\")" : ""
        p.append("0. Call `get_design`. It should be \(design), which already has the terrain, the aerial photo, the lot lines, the house from its outline\(placeholders). If a different design is open, stop and ask me to open that file in Groundwork and connect Claude.")
        p.append("1. Plants. " + (hasTrees
            ? "For each surveyed plant, `delete_objects` its placeholder, `place_plants` the species (its catalog id from `search_catalog`) at the same x, y with scale = measured height ÷ the species' mature height, and `update_object` its name to \"<ID> <common name> (<confidence>)\". Then place the plants lidar missed."
            : "`place_plants` each surveyed plant at its x, y with a scale that matches its size."))
        p.append("2. Yard. `add_object` type hardscape for each surveyed area, kind bed, lawn, driveway, walkway, patio or gravel, with a matching material; fences and garden walls with type fence or wall.")
        p.append("3. House. " + (ruled.isEmpty
            ? "`add_opening` each surveyed window, door and garage door (house id, `edge` = the E number, offset, width, height, sill, kind: window, picture, door, french, slider or garage). Set the siding and roof materials with `update_object`."
            : "Walls " + ruled.map { "E\($0)" }.joined(separator: ", ") + " start with no windows or doors. `add_opening` each surveyed opening (house id, `edge` = the E number, offset, width, height, sill, kind: window, picture, door, french, slider or garage). The other walls keep their estimated windows. Set the siding and roof materials with `update_object`."))
        p.append("4. Check. `render_3d` each saved view named \"Photo: …\" and compare it with the photo of the same name, and `render_plan` against the aerial. Fix what differs: plants first, then beds, then the house.")
        p.append("5. `save_project`, then list what is still a guess.")
        return p.joined(separator: "\n")
    }
}
