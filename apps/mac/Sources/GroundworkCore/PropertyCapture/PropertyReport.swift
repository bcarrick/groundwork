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

    /// The Markdown file a person hands to Claude or ChatGPT along with the images.
    public func contextMarkdown() -> String {
        var md: [String] = []
        let date = ISO8601DateFormatter.string(from: createdAt, timeZone: .current, formatOptions: [.withFullDate])
        md.append("# Property context: \(address)")
        md.append("")
        md.append("Collected by Groundwork on \(date) from public map sources, for building this property as it is today in Groundwork, through Groundwork's MCP tools (Assistants > Connect Claude). The images are in the folders next to this file; `metadata.json` holds the same information for scripts.")
        md.append("")

        md.append("## Location")
        md.append("")
        md.append("- Address: \(address)")
        if resolvedAddress != address { md.append("- Matched as: \(resolvedAddress)") }
        md.append("- Coordinates: \(f(lat, 6)), \(f(lon, 6))" + (footprint != nil ? " (center of the main building)" : " (geocoded point; no building outline was found)"))
        md.append("- 3D views to look around in (online; Google's terms don't allow exporting its 3D models, so use the lidar files for measurements): [Google Earth](https://earth.google.com/web/@\(f(lat, 6)),\(f(lon, 6)),\(f((lidar?.groundZ ?? 100) + 10, 0))a,150d,35y,0h,60t,0r) · [Google Maps 3D](https://www.google.com/maps/@\(f(lat, 6)),\(f(lon, 6)),120a,35y,0h,60t/data=!3m1!1e3) · [Apple Maps](https://maps.apple.com/?ll=\(f(lat, 6)),\(f(lon, 6))&t=k&z=19)")
        md.append("- Maps: [Apple Maps](https://maps.apple.com/?ll=\(f(lat, 6)),\(f(lon, 6))&t=k&z=19) · [Google Maps](https://www.google.com/maps/@\(f(lat, 6)),\(f(lon, 6)),40m/data=!3m1!1e3) · [OpenStreetMap](https://www.openstreetmap.org/?mlat=\(f(lat, 6))&mlon=\(f(lon, 6))#map=19/\(f(lat, 6))/\(f(lon, 6)))")
        md.append("")

        if let c = addressCheck {
            md.append("## Address check")
            md.append("")
            switch c.verdict {
            case .confirmed: md.append("**Confirmed:** this is \(address). \(c.summary)")
            case .mismatch: md.append("**Warning: this may not be \(address).** \(c.summary) Check the street-level photos before modeling, and recapture with the right address or pick the house on the map.")
            case .unverified: md.append("**Not verified.** \(c.summary)")
            }
            if let m = targetMethod { md.append(""); md.append("Target building chosen by: \(m).") }
            if !c.sightings.isEmpty {
                md.append("")
                md.append("House numbers read in photos:")
                md.append("")
                for s in c.sightings.prefix(20) {
                    md.append("- `\(s.file)`: \(s.numbers.joined(separator: ", "))" + (s.building == "target" ? " (aimed at this building)" : s.building.map { " (aimed at \($0))" } ?? ""))
                }
            }
            if !c.neighborAddresses.isEmpty {
                md.append("")
                md.append("Neighboring buildings by record: \(c.neighborAddresses.joined(separator: "; ")).")
            }
            md.append("")
        }

        md.append("## Coordinate system")
        md.append("")
        md.append("All positions are in meters from the center of the main building's footprint at ground level: **x = east, y = north, z = up**. These are the Groundwork design's own coordinates, so a position here goes straight into a Groundwork tool call (add an `m` unit, as in \"4.2m\", since the design may be in feet). Headings are compass bearings (0° north, 90° east) of the direction the camera looks. \"Look-down\" is how far below the horizon the camera points (0° level, 90° straight down).")
        md.append("")

        md.append("## Main building")
        md.append("")
        if let s = stats {
            md.append(buildingRecord != nil && buildingTags.isEmpty ? "From the USA Structures outline (traced from recent aerial imagery; usually within about a meter, but check it against the images):" : "From the mapped outline (traced from aerial imagery; usually within about a meter, but check it against the images):")
            md.append("")
            md.append("- Footprint area: \(f(s.areaM2, 0)) m² (\(f(s.areaM2 * 10.7639, 0)) sq ft)")
            md.append("- Overall size: \(f(s.lengthM)) m × \(f(s.widthM)) m (\(f(s.lengthM * 3.28084, 0)) ft × \(f(s.widthM * 3.28084, 0)) ft), smallest enclosing rectangle")
            md.append("- Long side runs \(f(s.longAxisBearingDeg, 0))° / \(f(s.longAxisBearingDeg + 180, 0))° (\(PropertyCapture.compass(s.longAxisBearingDeg))–\(PropertyCapture.compass(s.longAxisBearingDeg + 180)))")
            md.append("- Perimeter: \(f(s.perimeterM)) m, \(s.vertexCount) corners")
        } else {
            md.append("No building outline was found at this address. Estimate the size from `aerial/` (the Esri image has a scale bar) and the 3D views.")
        }
        let interesting = ["building", "building:levels", "roof:levels", "height", "roof:height", "roof:shape", "roof:orientation", "roof:material", "roof:colour",
                           "building:material", "building:colour", "building:facade:material", "start_date", "building:architecture"]
        let tagLines = interesting.compactMap { k in buildingTags[k].map { "- `\(k)`: \($0)" } }
        if !tagLines.isEmpty {
            md.append("")
            md.append("OpenStreetMap tags on the building:")
            md.append("")
            md.append(contentsOf: tagLines)
        }
        if let b = lidar?.building {
            md.append("")
            md.append("Measured by USGS lidar (\(lidar!.survey)): roof ridge \(f(b.ridgeM)) m (\(f(b.ridgeM * 3.28084, 0)) ft) above the ground at the house" + (b.eaveM.map { ", eaves about \(f($0)) m (\(f($0 * 3.28084, 0)) ft)" } ?? "") + ". See \"Lidar measurements\" below for the roof planes.")
        } else if let h = buildingTags["height"].flatMap({ Double($0.split(separator: " ").first ?? "") }) {
            md.append("")
            md.append("Mapped height: \(f(h)) m to the top of the roof.")
        } else if let lv = buildingTags["building:levels"].flatMap(Double.init) ?? parcel?.stories {
            md.append("")
            md.append("No height is mapped. With \(f(lv, 0)) level\(lv == 1 ? "" : "s"), expect about \(f(lv * 3)) m to the eaves plus the roof (≈2.7–3 m per floor for houses); confirm in the street and 3D views.")
        } else {
            md.append("")
            md.append("No height or floor count is mapped: count floors in the street-level and 3D views and allow about 2.7–3 m per floor.")
        }
        if let fp = footprint, !fp.isEmpty {
            md.append("")
            md.append("Footprint outline (x, y in meters, counter-clockwise):")
            md.append("")
            md.append("```")
            md.append(fp.map { "(\(f($0[0], 2)), \(f($0[1], 2)))" }.joined(separator: ", "))
            md.append("```")
        }
        md.append("")

        let wallList = walls()
        if !wallList.isEmpty {
            md.append("## Walls")
            md.append("")
            md.append("Each wall is one edge of the footprint, numbered E0, E1… in the same order Groundwork numbers a house's walls. A window or door sits on a wall at an **offset**: the distance in meters from the wall's start corner to the opening's center. The `_ruler` close-ups draw each visible wall's ground line, eave line and a tick every meter from its start corner, so an offset can be read straight off the photo.")
            md.append("")
            md.append("| Wall | Start corner (x, y) | End corner (x, y) | Length | Outside faces | Seen from the street as | Ruler photos |")
            md.append("|---|---|---|---|---|---|---|")
            for w in wallList {
                let photos = images.filter { $0.walls?.contains(w.index) == true }.map { "`\($0.file)`" }
                md.append("| \(w.name) | (\(f(w.start.x)), \(f(w.start.y))) | (\(f(w.end.x)), \(f(w.end.y))) | \(f(w.length)) m (\(f(w.length * 3.28084, 0)) ft) | \(f(w.facesDeg, 0))° \(PropertyCapture.compass(w.facesDeg)) | \(w.side ?? "") | \(photos.isEmpty ? "none" : photos.joined(separator: ", ")) |")
            }
            md.append("")
            md.append("Groundwork's model puts the floor about 0.3 m above the ground; an opening's sill is measured from the floor.")
            md.append("")
        }

        if let p = parcel {
            md.append("## Lot and assessor record")
            md.append("")
            md.append("From \(p.source)\(p.parcelID.map { ", parcel \($0)" } ?? ""). Assessor data can lag behind renovations; trust the photos for what you see.")
            md.append("")
            var facts: [String] = []
            if let a = p.address { facts.append("Parcel address: \(a)") }
            if let a = p.acres { facts.append("Lot: \(f(a, 2)) acres (\(f(a * 4046.86, 0)) m², \(f(a * 43560, 0)) sq ft)") }
            if let fr = p.frontageFt, let dp = p.depthFt { facts.append("Frontage × depth: \(f(fr, 0)) ft × \(f(dp, 0)) ft") }
            if let y = p.yearBuilt { facts.append("Year built: \(y)") }
            if let st = p.style { facts.append("Style: \(st)") }
            if let n = p.stories { facts.append("Stories: \(f(n, n == n.rounded() ? 0 : 1))") }
            if let la = p.livingAreaSqFt { facts.append("Living area: \(f(la, 0)) sq ft (\(f(la / 10.7639, 0)) m²)") }
            if let w = p.exteriorWall { facts.append("Exterior walls: \(w)") }
            if let b = p.bedrooms { facts.append("Bedrooms: \(b)") }
            if p.fullBaths != nil || p.halfBaths != nil { facts.append("Bathrooms: \(p.fullBaths ?? 0) full, \(p.halfBaths ?? 0) half") }
            if let b = p.basement { facts.append("Basement: \(b)") }
            if let c = p.propertyClass { facts.append("Property class: \(c)") }
            if let l = p.lotDescription { facts.append("Recorded as: \(l)") }
            for fact in facts { md.append("- \(fact)") }
            if let lot = parcelOutline, lot.count > 2 {
                md.append("")
                md.append("Lot lines (x, y in meters from the building center, \(lot.count) points; curved fronts have many points):")
                md.append("")
                md.append("```")
                md.append(lot.map { "(\(f($0[0], 1)), \(f($0[1], 1)))" }.joined(separator: ", "))
                md.append("```")
            }
            md.append("")
        }

        md.append("## Site")
        md.append("")
        if let st = street {
            md.append("- Nearest street: \(st.name ?? "unnamed"), \(f(st.distanceM, 0)) m to the \(PropertyCapture.compass(st.bearingDeg)) (bearing \(f(st.bearingDeg, 0))°). The front of the house most likely faces \(PropertyCapture.compass(st.bearingDeg)); confirm with the street-level images.")
        }
        if let sl = slope {
            if let d = sl.downhillBearingDeg {
                md.append("- Terrain: about \(f(sl.gradePercent)) % average grade falling toward the \(PropertyCapture.compass(d)), \(f(sl.rangeM)) m of relief over \(f(sl.sampledSizeM, 0)) m square (\(terrainSource ?? "public elevation data")).")
            } else {
                md.append("- Terrain: essentially flat (\(f(sl.rangeM)) m of relief over \(f(sl.sampledSizeM, 0)) m square, \(terrainSource ?? "public elevation data")).")
            }
        }
        if !neighbors.isEmpty {
            md.append("- Nearby buildings (center x, y from this building; outlines are in `metadata.json`):")
            for n in neighbors.prefix(12) {
                md.append("  - \(n.address ?? "unaddressed building"): (\(f(n.center[0], 0)), \(f(n.center[1], 0))), \(f(hypot(n.center[0], n.center[1]), 0)) m \(PropertyCapture.compass(PropertyCapture.bearing(Vec2(0, 0), Vec2(n.center[0], n.center[1]))))" + (n.areaM2.map { ", \(f($0, 0)) m² footprint" } ?? ""))
            }
        } else if nearbyBuildings > 0 { md.append("- Other buildings within 60 m: \(nearbyBuildings)") }
        if !features.isEmpty {
            md.append("- Mapped features nearby (OpenStreetMap; small things like trees and fences are often missing):")
            for ft in features.prefix(25) {
                md.append("  - \(ft.kind)\(ft.name.map { " \"\($0)\"" } ?? ""): \(f(ft.distanceM, 0)) m \(PropertyCapture.compass(ft.bearingDeg))")
            }
        }
        if street == nil && slope == nil && features.isEmpty && nearbyBuildings == 0 { md.append("No site information was collected.") }
        md.append("")

        if let l = lidar {
            md.append("## Lidar measurements")
            md.append("")
            md.append("USGS 3DEP lidar, survey \(l.survey): \(l.pointCount) points within \(f(l.radiusM, 0)) m. Heights are above the ground at the house; positions use this file's coordinates. Lidar shows the property as it was on the survey date, so newer trees and additions won't be in it.")
            for n in l.notes ?? [] { md.append(""); md.append(n) }
            md.append("")
            if let b = l.building {
                md.append("- Roof ridge: \(f(b.ridgeM)) m (\(f(b.ridgeM * 3.28084, 0)) ft); average roof surface \(f(b.meanRoofM)) m" + (b.eaveM.map { "; eaves about \(f($0)) m (\(f($0 * 3.28084, 0)) ft)" } ?? ""))
                if !b.roofPlanes.isEmpty {
                    md.append("- Roof planes (the faces of the roof, from \(b.roofPoints) roof points):")
                    md.append("")
                    md.append("| Faces | Pitch | Rise per 12 | Area |")
                    md.append("|---|---|---|---|")
                    for p in b.roofPlanes {
                        md.append("| \(p.facesDeg.map { "\(f($0, 0))° \(PropertyCapture.compass($0))" } ?? "flat") | \(f(p.pitchDeg, 0))° | \(p.pitch12.map { "\(f($0, 1))/12" } ?? "") | \(f(p.areaM2, 0)) m² |")
                    }
                    md.append("")
                    md.append("  Large planes facing opposite directions mark a gable or hip ridge running between them; four similar planes facing all sides mean a hip roof.")
                }
            }
            md.append("- Ground: \(f(l.terrainRangeM)) m of relief within \(f(l.radiusM, 0)) m; the bare-earth mesh is `lidar/terrain_1m.obj`.")
            if !l.trees.isEmpty {
                let near = l.trees.filter { hypot($0.x, $0.y) < 35 }.sorted { hypot($0.x, $0.y) < hypot($1.x, $1.y) }
                md.append("- Trees: \(l.trees.count) treetops found (tallest \(f(l.trees.map(\.heightM).max() ?? 0)) m). Nearest the house:")
                md.append("")
                md.append("| x, y (m) | Height | Crown radius |")
                md.append("|---|---|---|")
                for t in near.prefix(25) { md.append("| (\(f(t.x)), \(f(t.y))) | \(f(t.heightM)) m | \(f(t.crownRadiusM)) m |") }
                md.append("")
                md.append("  All trees are in `metadata.json` under `lidar.trees`.")
            }
            md.append("- Files: `lidar/points.ply` (point cloud colored by class: ground brown, buildings red, vegetation green) and `lidar/terrain_1m.obj`, both in this file's coordinates with z = 0 at the ground by the house.")
            md.append("")
        }

        if lidar != nil || features.contains(where: { $0.kind.hasPrefix("tree") }) || images.contains(where: { $0.file.contains("/closeups/") }) {
            md.append("## Landscape inventory")
            md.append("")
            md.append("The landscape matters most in this model, so start here. Lidar measured each plant's position, height and spread; it can't tell species. Every tree has an ID (T1…) and every shrub patch an ID (S1…): the same IDs are drawn on `aerial/plants_numbered.jpg` and start the file names of the tree photos.")
            md.append("")
            if let l = lidar {
                if let c = l.canopyOnLotPercent { md.append("- Tree canopy covers about \(f(c, 0)) % of the lot.") }
                let trees = lotTrees
                if !trees.isEmpty {
                    md.append("- Trees \(l.trees.first?.onLot != nil ? "on the lot" : "within 30 m") (\(trees.count)), nearest first:")
                    md.append("")
                    md.append("| ID | Where | x, y (m) | Height | Crown spread | Photos |")
                    md.append("|---|---|---|---|---|---|")
                    for t in trees.prefix(30) {
                        let photos = images.filter { t.id != nil && $0.plantID == t.id }.map { "`\($0.file)`" }
                        md.append("| \(t.id ?? "") | \(yardDescription(t.x, t.y)) | (\(f(t.x)), \(f(t.y))) | \(f(t.heightM)) m (\(f(t.heightM * 3.28084, 0)) ft) | \(f(t.crownRadiusM * 2)) m | \(photos.isEmpty ? "aerial and orbit views only" : photos.joined(separator: ", ")) |")
                    }
                    md.append("")
                }
                if let shrubs = l.shrubs, !shrubs.isEmpty {
                    md.append("- Low plantings (0.5–3 m tall: shrubs, hedges, bed plantings; lidar can't tell these from fences or parked cars, so check the photos):")
                    md.append("")
                    md.append("| ID | Where | x, y (m) | Height | Size |")
                    md.append("|---|---|---|---|---|")
                    for sh in shrubs.prefix(25) {
                        md.append("| \(sh.id ?? "") | \(yardDescription(sh.x, sh.y)) | (\(f(sh.x)), \(f(sh.y))) | \(f(sh.heightM)) m | \(f(sh.areaM2, 0)) m², \(f(sh.lengthM)) m long |")
                    }
                    md.append("")
                }
            }
            let osmTrees = features.filter { $0.kind.hasPrefix("tree") }
            if !osmTrees.isEmpty {
                md.append("- Trees mapped in OpenStreetMap: " + osmTrees.prefix(10).map { "\($0.kind), \(f($0.distanceM, 0)) m \(PropertyCapture.compass($0.bearingDeg))" }.joined(separator: "; ") + ".")
            }
            let closeups = images.filter { $0.file.contains("/closeups/") && !$0.file.contains("_ruler") }
            if !closeups.isEmpty {
                md.append("- Photos of the beds and yards:")
                for im in closeups where im.file.contains("beds") || im.file.contains("yard") || im.file.contains("side") || im.file.hasSuffix("front.jpg") {
                    md.append("  - `\(im.file)`: \(im.description)")
                }
            }
            md.append("")
            md.append("For each tree and shrub, name the species from its photos (leaf shape, needles, bark, branching, form, flowers or fruit, fall color), with a confidence: high when the photo shows leaves or bark clearly, low when only the aerial or orbit views show it. Then describe each bed (outline, edging, mulch, what grows in it), the lawn, hedges and hardscape.")
            md.append("")
            let ids = PropertyReport.speciesIDList()
            if !ids.isEmpty {
                md.append("### Groundwork species IDs")
                md.append("")
                md.append("The closest one for each plant goes in `place_plants`; `search_catalog` finds more.")
                md.append("")
                md.append(contentsOf: ids)
                md.append("")
            }
        }

        let keys = startImages()
        if !keys.isEmpty {
            md.append("## Start with these images")
            md.append("")
            md.append("Attach this file plus these, in this order: the landscape first, then the yard, then the house.")
            md.append("")
            for im in keys { md.append("- `\(im.file)`: \(im.description)") }
            md.append("")
        }

        md.append("## Image index")
        md.append("")
        let groups: [(String, String)] = [("board", "Zone boards"), ("aerial", "Top-down"), ("map", "Maps"), ("orbit", "3D orbit (Apple Maps Flyover, and Google 3D views when captured)"), ("street", "Street level"), ("contact-sheet", "Contact sheets")]
        for (kind, title) in groups {
            let list = images.filter { $0.kind == kind || (kind == "aerial" && $0.kind == "top-down") }
            guard !list.isEmpty else { continue }
            md.append("### \(title) (\(list.count))")
            md.append("")
            md.append("| File | Source | Heading | Look-down | Distance | Camera (x, y, z) | Notes |")
            md.append("|---|---|---|---|---|---|---|")
            for im in list {
                let cam = im.camera.map { "(\($0.map { f($0) }.joined(separator: ", ")))" } ?? ""
                md.append("| `\(im.file)` | \(im.source) | \(im.headingDeg.map { "\(f($0, 0))° \(PropertyCapture.compass($0))" } ?? "") | \(im.lookDownDeg.map { "\(f($0, 0))°" } ?? "") | \(im.distanceM.map { "\(f($0, 0)) m" } ?? "") | \(cam) | \(im.description)\(im.fovDeg.map { "; \(f($0, 0))° field of view" } ?? "")\(im.date.map { " (\($0))" } ?? "") |")
            }
            md.append("")
        }
        if images.isEmpty { md.append("No images were captured."); md.append("") }

        if let d = designFile {
            md.append("## Groundwork design")
            md.append("")
            md.append("`\(d)` opens in Groundwork with the aerial photo and terrain, the house from its outline\(lidar?.building != nil ? " and lidar heights" : ""), the lot lines, neighboring buildings\(lidar != nil ? ", trees and shrubs at their measured positions and sizes (species are placeholders)" : ""), and a saved view for each Street View photo, named after the photo. Plants carry their IDs (T1…, S1…) in their names for the assistant to replace with the real species, and walls with `_ruler` photos are left without windows for it to fill in from those photos.")
            md.append("")
        }

        md.append("## Prompt to build the model")
        md.append("")
        let designName = designFile.map { "`\($0)`" } ?? "the capture's Groundwork design"
        md.append("Open \(designName) in Groundwork, choose Assistants > Connect Claude, then attach the images listed under \"Start with these images\" and this file to Claude, and paste:")
        md.append("")
        md.append(contentsOf: buildPrompt().split(separator: "\n", omittingEmptySubsequences: false).map { $0.isEmpty ? ">" : "> \($0)" })
        md.append("")
        md.append("Comparing with the photos: the Groundwork design has a saved view named \"Photo: <file name>\" for each Street View photo, at that photo's camera position, heading and field of view, so `render_3d` with that view lines up with the photo.")
        md.append("")

        if !notes.isEmpty {
            md.append("## Notes from the capture")
            md.append("")
            for n in notes { md.append("- \(n)") }
            md.append("")
        }

        md.append("## Sources and terms")
        md.append("")
        for s in sources { md.append("- \(s)") }
        md.append("- Imagery stays subject to its provider's terms: keep it for your own reference and modeling, and don't republish it.")
        md.append("")
        return Self.landscapeFirst(md).joined(separator: "\n")
    }

    /// Puts the sections in the order they matter for the model: what to attach and how to read
    /// the file, then the landscape, the yard, and the house, with reference material last.
    static func landscapeFirst(_ lines: [String]) -> [String] {
        var head: [String] = []
        var sections: [(title: String, lines: [String])] = []
        for line in lines {
            if line.hasPrefix("## ") { sections.append((String(line.dropFirst(3)), [line])) }
            else if sections.isEmpty { head.append(line) }
            else { sections[sections.count - 1].lines.append(line) }
        }
        let order = ["Address check", "Prompt to build the model", "Start with these images", "Coordinate system", "Landscape inventory", "Site",
                     "Lot and assessor record", "Main building", "Walls", "Lidar measurements", "Location", "Groundwork design", "Image index",
                     "Notes from the capture", "Sources and terms"]
        let ranked = sections.enumerated().sorted { a, b in
            let ia = order.firstIndex(of: a.element.title) ?? order.count, ib = order.firstIndex(of: b.element.title) ?? order.count
            return ia != ib ? ia < ib : a.offset < b.offset
        }
        return head + ranked.flatMap { $0.element.lines }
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

    /// Tree and shrub species IDs from Groundwork's catalog, one line per category.
    static func speciesIDList() -> [String] {
        let groups: [(String, String)] = [("shade-tree", "Shade trees"), ("ornamental-tree", "Ornamental trees"), ("conifer", "Conifers"),
                                          ("evergreen-tree", "Evergreen trees"), ("fruit-tree", "Fruit trees"), ("palm", "Palms"),
                                          ("shrub", "Shrubs"), ("flowering-shrub", "Flowering shrubs"), ("hedge", "Hedges"),
                                          ("grass", "Ornamental grasses"), ("groundcover", "Groundcovers")]
        let plants = Catalog.shared.plants
        return groups.compactMap { cat, title in
            let list = plants.filter { $0.category == cat }
            guard !list.isEmpty else { return nil }
            return "- \(title): " + list.map { "`\($0.id)` (\($0.botanical))" }.joined(separator: ", ")
        }
    }

    /// What to ask Claude for: build the property in the open Groundwork design through Groundwork's
    /// MCP tools, the landscape first (species for each measured plant), then the yard, then the house.
    public func buildPrompt() -> String {
        let hasTrees = !(lidar?.trees.isEmpty ?? true)
        let ruled = Set(images.flatMap { $0.walls ?? [] }).sorted()
        let design = designFile.map { "`\($0)`" } ?? "the capture's Groundwork design"
        var p: [String] = []
        p.append("Using the Groundwork tools, turn the open Groundwork design into this property as it is today, using the attached property context and photos. The result is a Groundwork design the homeowner will recognize. Priority: the landscape first, then the yard, then the house. Say when something is a guess.")
        p.append("")
        let placeholders = hasTrees ? " and every measured tree and shrub as a placeholder named after its ID (\"T1 (species to confirm)\", \"S1 (species to confirm)\")" : ""
        p.append("0. Setup. Call `get_design`. It should be \(design), which already has the terrain, the aerial photo, the lot lines, the house from its outline\(placeholders). If a different design is open, stop and ask me to open that file in Groundwork and connect Claude. Give every length and position with a unit, like \"4.2m\" (the design may be in feet). Positions are this file's coordinates: x east, y north, meters from the house center.")
        p.append("1. Plants. " + (hasTrees
            ? "For every tree (T1…) and shrub patch (S1…) in the Landscape inventory, name the species from its photos (`street-level/trees/<ID>_*.jpg`, the bed and yard close-ups, `aerial/plants_numbered.jpg`), with a confidence (high, medium, low) and what you saw. Then replace its placeholder: `delete_objects` the placeholder, `place_plants` the species (find its id with `search_catalog`) at the same x, y with scale = measured height ÷ the species' mature height, and `update_object` its name to \"<ID> <common name> (<confidence>)\". Add the plants lidar missed (perennials, groundcover, small shrubs) where the photos show them."
            : "Find each tree and shrub in the aerial and street photos, name its species with a confidence (high, medium, low), and `place_plants` it (find its id with `search_catalog`) at its x, y with a scale that matches its size."))
        let google3D = images.contains { $0.kind == "orbit" && $0.source.hasPrefix("Google") }
        p.append("2. Yard. Trace beds, lawn, driveway, walks and patio from the aerial (it has a scale bar)\(google3D ? ", the Google 3D views (`3d-orbit/orbit_yard_*`, `orbit_yard-low_*`: beds, lawn and plant masses, back and side yards too; trees look melted, so take species from the photos)" : "") and the yard close-ups, and add each with `add_object` type hardscape and kind bed, lawn, driveway, walkway, patio or gravel, with a matching material. Add fences and garden walls with `add_object` type fence or wall.")
        p.append("3. House. " + (ruled.isEmpty
            ? "From the street photos, add the windows, doors and garage doors on the street-facing walls with `add_opening` (wall by edge number from the Walls table, offset from the wall's start corner, width, height, sill above the floor, kind). Set the siding and roof materials with `update_object`."
            : "Walls " + ruled.map { "E\($0)" }.joined(separator: ", ") + " start with no windows or doors in the design. Add every window, door and garage door you see in their `_ruler` photos with `add_opening`: the house id, `edge` (the E number), `offset` read off the meter ticks from the wall's start corner, width, height, sill above the floor, and kind (window, picture, door, french, slider, garage). The other walls keep their estimated windows. Set the siding and roof materials with `update_object`."))
        p.append("4. Check. `render_3d` each saved view named \"Photo: …\" and compare it with the photo of the same name, and `render_plan` against the aerial. Fix what differs: plant sizes and positions first, then beds, then the house.")
        p.append("5. Finish. `save_project`, then list each plant's species and confidence, what you added, and what no photo showed.")
        return p.joined(separator: "\n")
    }
}
