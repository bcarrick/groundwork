import Foundation
import SwiftUI

typealias Position = [Double] // [lon, lat]
typealias Bounds = [Double]   // [west, south, east, north]

enum AppearanceMode: String, Codable, CaseIterable, Identifiable {
    case system, light, dark
    var id: String { rawValue }
    var label: String {
        switch self {
        case .system: return "System"
        case .light: return "Light"
        case .dark: return "Dark"
        }
    }
    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

enum ZoneShape: String {
    case polygon, line, point
}

enum ZoneKind: String, Codable, CaseIterable, Identifiable {
    case bed, lawn, hardscape, edge, tree, spigot, utility, slope
    var id: String { rawValue }
    var displayName: String {
        switch self {
        case .bed: return "Planting bed"
        case .lawn: return "Lawn"
        case .hardscape: return "Hardscape"
        case .edge: return "Measured edge"
        case .tree: return "Tree"
        case .spigot: return "Spigot"
        case .utility: return "Utility"
        case .slope: return "Slope"
        }
    }
    var shape: ZoneShape {
        switch self {
        case .bed, .lawn, .hardscape: return .polygon
        case .edge: return .line
        case .tree, .spigot, .utility, .slope: return .point
        }
    }
    var color: Color {
        switch self {
        case .bed: return Color(hex: 0xC69154)
        case .lawn: return Color(hex: 0x95CE73)
        case .hardscape: return Color(hex: 0xE2BF81)
        case .edge: return Color(hex: 0x7EDCEA)
        case .tree: return Color(hex: 0x75CE92)
        case .spigot: return Color(hex: 0x83CCFF)
        case .utility: return Color(hex: 0xFFC77D)
        case .slope: return Color(hex: 0xDDAAFF)
        }
    }
}

let proposalTags: [String] = [
    "Drainage issue",
    "Remove tree",
    "Client wants patio",
    "Sun/shade"
]

struct Fix: Codable, Equatable {
    var point: Position
    var accuracy: Double
    var altitude: Double?
    var time: Double
}

struct OrientationPose: Codable, Equatable {
    var heading: Double?
    var lookDown: Double?
    var reference: String? // "true" | "magnetic"
}

struct ParcelRecord: Codable, Equatable {
    var address: String?
    var outline: [[Double]] // [lat, lon]
    var acres: Double?
    var yearBuilt: Int?
    var stories: Double?
    var parcelID: String?
    var source: String
    var serviceURL: String
}

struct Parcel: Codable, Equatable {
    var id: String
    var record: ParcelRecord
    var rings: [[Position]]
}

struct Zone: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var kind: ZoneKind
    var points: [Position]
    var method: String // "map" | "gps"
    var tapeFeet: Double?
    var tapeSqFt: Double?
    var traceAccuracyM: Double?
}

struct FieldPhoto: Codable, Identifiable, Equatable {
    var id: String
    var file: String
    var created: Double
    var fix: Fix?
    var zoneId: String?
    var parcelId: String?
    var checkpointId: String?
    var parcelMatch: String? // "gps" | "visit"
    var heading: Double?
    var lookDown: Double?
    var reference: String?
    var fovDeg: Double?
}

struct FieldNote: Codable, Identifiable, Equatable {
    var id: String
    var zoneId: String?
    var created: Double
    var text: String
    var file: String?
    var transcription: String? // "recorded" | "transcribed"
}

struct FieldTask: Codable, Equatable, Identifiable {
    var zoneId: String?
    var tag: String
    var done: Bool
    var id: String { "\(zoneId ?? "site")-\(tag)" }
}

struct TerrainPatch: Codable, Equatable {
    var bounds: Bounds
    var size: Int
    var values: [Double]
}

struct RasterTile: Codable, Identifiable, Equatable {
    var id: String
    var file: String
    var bounds: Bounds
}

struct BuildingRecord: Codable, Equatable {
    var address: String?
    var lat: Double
    var lon: Double
    var outline: [[Double]] // [lat, lon]
    var areaM2: Double?
    var heightM: Double?
    var source: String
}

struct JobPack: Codable, Equatable {
    var bounds: Bounds
    var tiles: [RasterTile]
    var imagery: String
    var buildings: [BuildingRecord]?
    var terrain: TerrainPatch?
    var savedAt: Double?
}

struct Visit: Codable, Identifiable, Equatable {
    var id: String
    var created: Double
    var updated: Double
    var revision: Int
    var syncedRevision: Int?
    var cloudProjectOwner: String? = nil
    var cloudSyncOwner: String? = nil
    var cloudSyncedRevision: Int? = nil
    var title: String
    var target: Position
    var parcel: Parcel?
    var zones: [Zone]
    var photos: [FieldPhoto]
    var notes: [FieldNote]
    var tasks: [FieldTask]
    var practice: Bool?
    var projectId: String?
    var projectName: String?
    /// Google and Apple 3D views of the property (Field3DViews.swift), one set per source.
    var views3d: [Views3DSet]? = nil
}

struct PerimeterStop: Identifiable, Equatable {
    var id: String
    var title: String
    var point: Position
}

struct AddressCandidate: Identifiable, Equatable {
    var id: String { "\(label)-\(point.first ?? 0)-\(point.last ?? 0)" }
    var label: String
    var point: Position
}

struct ParcelCandidate: Identifiable, Equatable {
    var id: String { parcel?.id ?? "\(label)-\(point.first ?? 0)" }
    var label: String
    var point: Position
    var parcel: Parcel?
    var gps: Double?
}

struct InboxEntry: Codable, Identifiable, Equatable {
    var id: String
    var revision: Int
    var updated: Double
    var bytes: Int
    var title: String? = nil
    var packageID: String? = nil
    var ownerID: String? = nil
}

// MARK: - Geometry Helpers (exact parity with src/field/model.ts)

enum FieldGeo {
    static let earthRadius = 6378137.0
    static let metersPerDegLat = 111319.4908
    static let feetPerMeter = 1.0 / 0.3048

    static func validPosition(_ p: Position) -> Bool {
        p.count == 2 && p[0].isFinite && p[1].isFinite && abs(p[0]) <= 180 && abs(p[1]) < 85
    }

    static func lonScale(_ lat: Double) -> Double {
        metersPerDegLat * cos(lat * .pi / 180.0)
    }

    static func projectPoint(origin: Position, point p: Position) -> (x: Double, y: Double) {
        let x = (p[0] - origin[0]) * .pi / 180.0 * earthRadius * cos(origin[1] * .pi / 180.0)
        let y = (p[1] - origin[1]) * .pi / 180.0 * earthRadius
        return (x, y)
    }

    static func distance(_ a: Position, _ b: Position) -> Double {
        let xy = projectPoint(origin: a, point: b)
        return hypot(xy.x, xy.y)
    }

    static func openRing(_ points: [Position]) -> [Position] {
        guard points.count > 1, let first = points.first, let last = points.last else { return points }
        if distance(first, last) <= 0.001 {
            return Array(points.dropLast())
        }
        return points
    }

    static func closedRing(_ points: [Position]) -> [Position] {
        let opened = openRing(points)
        guard let first = opened.first else { return [] }
        return opened + [first]
    }

    static func dimensions(_ points: [Position], closed: Bool) -> (feet: Double, sqFt: Double) {
        let pts = openRing(points)
        guard let origin = pts.first else { return (0, 0) }
        let local = pts.map { projectPoint(origin: origin, point: $0) }
        var length = 0.0
        var twiceArea = 0.0
        for i in 0..<local.count {
            let a = local[i]
            let b = local[(i + 1) % local.count]
            if closed || i < local.count - 1 {
                length += hypot(b.x - a.x, b.y - a.y)
            }
            if closed {
                twiceArea += a.x * b.y - a.y * b.x
            }
        }
        return (length * feetPerMeter, abs(twiceArea) * feetPerMeter * feetPerMeter / 2.0)
    }

    static func selfIntersects(_ points: [Position]) -> Bool {
        let pts = openRing(points)
        guard pts.count >= 4, let origin = pts.first else { return false }
        let xy = pts.map { projectPoint(origin: origin, point: $0) }
        func turn(_ a: (x: Double, y: Double), _ b: (x: Double, y: Double), _ c: (x: Double, y: Double)) -> Int {
            let cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
            return abs(cross) < 1e-8 ? 0 : (cross > 0 ? 1 : -1)
        }
        func onSeg(_ a: (x: Double, y: Double), _ b: (x: Double, y: Double), _ c: (x: Double, y: Double)) -> Bool {
            c.x >= min(a.x, b.x) && c.x <= max(a.x, b.x) && c.y >= min(a.y, b.y) && c.y <= max(a.y, b.y)
        }
        let n = xy.count
        for i in 0..<n {
            let a = xy[i], b = xy[(i + 1) % n]
            if i + 2 >= n { continue }
            for j in (i + 2)..<n {
                if i == 0 && j == n - 1 { continue }
                let c = xy[j], d = xy[(j + 1) % n]
                let abc = turn(a, b, c), abd = turn(a, b, d), cda = turn(c, d, a), cdb = turn(c, d, b)
                if (abc * abd < 0 && cda * cdb < 0)
                    || (abc == 0 && onSeg(a, b, c))
                    || (abd == 0 && onSeg(a, b, d))
                    || (cda == 0 && onSeg(c, d, a))
                    || (cdb == 0 && onSeg(c, d, b)) {
                    return true
                }
            }
        }
        return false
    }

    static func contains(_ ring: [Position], _ p: Position) -> Bool {
        guard ring.count >= 3 else { return false }
        var inside = false
        var j = ring.count - 1
        for i in 0..<ring.count {
            let a = ring[i], b = ring[j]
            if (a[1] > p[1]) != (b[1] > p[1]) &&
                p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] {
                inside.toggle()
            }
            j = i
        }
        return inside
    }

    static func inParcel(_ parcel: Parcel, _ p: Position) -> Bool {
        parcel.rings.reduce(false) { inside, ring in
            contains(ring, p) ? !inside : inside
        }
    }

    static func zoneAt(_ zones: [Zone], _ p: Position, radius: Double = 0) -> Zone? {
        let polys = zones.filter { $0.kind.shape == .polygon && contains($0.points, p) }
            .sorted { dimensions($0.points, closed: true).sqFt < dimensions($1.points, closed: true).sqFt }
        if let first = polys.first { return first }
        guard radius > 0 else { return nil }
        for zone in zones.reversed() {
            switch zone.kind.shape {
            case .point:
                if let pt = zone.points.first, distance(pt, p) <= radius { return zone }
            case .line:
                for i in 1..<zone.points.count {
                    let a = projectPoint(origin: p, point: zone.points[i - 1])
                    let b = projectPoint(origin: p, point: zone.points[i])
                    let dx = b.x - a.x, dy = b.y - a.y
                    let t = max(0, min(1, -(a.x * dx + a.y * dy) / max(1e-9, dx * dx + dy * dy)))
                    if hypot(a.x + t * dx, a.y + t * dy) <= radius { return zone }
                }
            case .polygon:
                break
            }
        }
        return nil
    }

    static func perimeterStops(_ parcel: Parcel?) -> [PerimeterStop] {
        guard let parcel else { return [] }
        let rings = parcel.rings.map(openRing).filter { $0.count >= 3 }
        var stops: [PerimeterStop] = []
        for (idx, ring) in rings.enumerated() {
            let nesting = rings.enumerated().filter { $0.offset != idx && contains($0.element, ring[0]) }.count
            if nesting % 2 == 1 { continue }
            let prefix = rings.count > 1 ? "Part \(idx + 1) · " : ""
            for i in 0..<ring.count {
                let pt = ring[i]
                let next = ring[(i + 1) % ring.count]
                stops.append(PerimeterStop(id: "\(idx)-corner-\(i)", title: "\(prefix)Corner \(i + 1)", point: pt))
                stops.append(PerimeterStop(
                    id: "\(idx)-side-\(i)",
                    title: "\(prefix)Side \(i + 1)",
                    point: [(pt[0] + next[0]) / 2.0, (pt[1] + next[1]) / 2.0]
                ))
            }
        }
        return stops
    }

    static func terrainAt(_ terrain: TerrainPatch, _ p: Position) -> Double? {
        guard terrain.bounds.count == 4, terrain.size > 1, terrain.values.count == terrain.size * terrain.size else { return nil }
        let (w, s, e, n) = (terrain.bounds[0], terrain.bounds[1], terrain.bounds[2], terrain.bounds[3])
        if p[0] < w || p[0] > e || p[1] < s || p[1] > n { return nil }
        let last = terrain.size - 1
        let x = (p[0] - w) / (e - w) * Double(last)
        let y = (p[1] - s) / (n - s) * Double(last)
        let i = Int(floor(x)), j = Int(floor(y))
        let dx = x - Double(i), dy = y - Double(j)
        func v(_ col: Int, _ row: Int) -> Double {
            terrain.values[min(last, row) * terrain.size + min(last, col)]
        }
        return (1 - dy) * ((1 - dx) * v(i, j) + dx * v(i + 1, j))
            + dy * ((1 - dx) * v(i, j + 1) + dx * v(i + 1, j + 1))
    }

    static func packBounds(_ visit: Visit) -> Bounds {
        let allPoints = (visit.parcel?.rings.flatMap { $0 } ?? []) + [visit.target]
        let lon = visit.target[0], lat = visit.target[1]
        let dy = 1.0 / 111320.0
        let dx = dy / cos(lat * .pi / 180.0)
        var west = lon - dx * 32, south = lat - dy * 32, east = lon + dx * 32, north = lat + dy * 32
        for p in allPoints {
            west = min(west, p[0] - dx * 12)
            south = min(south, p[1] - dy * 12)
            east = max(east, p[0] + dx * 12)
            north = max(north, p[1] + dy * 12)
        }
        return [west, south, east, north]
    }

    static func buildingsOnSite(_ visit: Visit, _ pack: JobPack?) -> [(record: BuildingRecord, points: [Position])] {
        let list: [(record: BuildingRecord, points: [Position])] = (pack?.buildings ?? []).compactMap { rec in
            let pts = openRing(rec.outline.compactMap { $0.count >= 2 ? [$0[1], $0[0]] : nil })
            guard pts.count >= 3 else { return nil }
            let center: Position = [rec.lon, rec.lat]
            if let parcel = visit.parcel {
                guard inParcel(parcel, center) || pts.contains(where: { inParcel(parcel, $0) }) else { return nil }
            } else {
                guard distance(visit.target, center) < 25.0 else { return nil }
            }
            return (rec, pts)
        }
        return list.sorted { a, b in
            let ca = contains(a.points, visit.target) ? 1 : 0
            let cb = contains(b.points, visit.target) ? 1 : 0
            if cb != ca { return ca > cb }
            return distance([a.record.lon, a.record.lat], visit.target) < distance([b.record.lon, b.record.lat], visit.target)
        }
    }

    static func makePracticeVisit() -> (Visit, JobPack) {
        let center: Position = [-77.64, 43.13]
        func pt(_ x: Double, _ y: Double) -> Position {
            [center[0] + x / 81300.0, center[1] + y / 111320.0]
        }
        let ring = closedRing([pt(-28, -26), pt(25, -26), pt(31, 30), pt(-25, 37)])
        let parcel = Parcel(
            id: "training",
            record: ParcelRecord(
                address: "Practice property",
                outline: ring.map { [$0[1], $0[0]] },
                source: "Fictional training parcel",
                serviceURL: ""
            ),
            rings: [ring]
        )
        let now = Date().timeIntervalSince1970 * 1000.0
        var visit = Visit(
            id: UUID().uuidString.lowercased(),
            created: now,
            updated: now,
            revision: 1,
            syncedRevision: nil,
            title: "Practice property",
            target: center,
            parcel: parcel,
            zones: [
                Zone(id: UUID().uuidString.lowercased(), name: "Back lawn", kind: .lawn,
                     points: [pt(-19, 6), pt(18, 5), pt(18, 26), pt(-17, 30)], method: "map"),
                Zone(id: UUID().uuidString.lowercased(), name: "Entry bed", kind: .bed,
                     points: [pt(-19, -9), pt(-8, -10), pt(-10, -18), pt(-19, -19)], method: "map"),
                Zone(id: UUID().uuidString.lowercased(), name: "Existing tree", kind: .tree,
                     points: [pt(22, 24)], method: "map")
            ],
            photos: [],
            notes: [],
            tasks: [],
            practice: true
        )
        let bounds = packBounds(visit)
        let size = 41
        let values = (0..<(size * size)).map { i in
            125.0 + Double(i / size) * 0.062 + Double(i % size) * 0.08
        }
        let footprint = closedRing([pt(-12, -7), pt(11, -7), pt(11, 3), pt(-12, 3)])
        let pack = JobPack(
            bounds: bounds,
            tiles: [],
            imagery: "Training plan",
            buildings: [
                BuildingRecord(lat: center[1], lon: center[0], outline: footprint.map { [$0[1], $0[0]] }, source: "Fictional training building")
            ],
            terrain: TerrainPatch(bounds: bounds, size: size, values: values),
            savedAt: now
        )
        visit.revision = 1
        return (visit, pack)
    }
}

extension Color {
    init(hex: UInt32, alpha: Double = 1.0) {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        self.init(.sRGB, red: r, green: g, blue: b, opacity: alpha)
    }
}
