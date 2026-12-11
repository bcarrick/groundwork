// The geometry that ties photos to the model: the house's walls as numbered footprint edges (the
// same edge numbers Groundwork's openings use), and the Street View camera model that places a
// point of the property in a photo. Pure math; drawing is in PlantShots.swift.

import CoreGraphics
import Foundation

/// One wall of the main building: footprint edge `index` from corner `start` to corner `end`.
public struct CaptureWall: Sendable, Equatable {
    public var index: Int
    public var start: Vec2
    public var end: Vec2
    public var length: Double
    /// Compass bearing the wall's outside faces.
    public var facesDeg: Double
    /// front, back or side, as seen from the street (nil without a street).
    public var side: String?
    public var name: String { "E\(index)" }
}

/// A Street View camera: where the panorama sits, how the shot is aimed, and its square image size.
public struct StreetCamera: Sendable, Equatable {
    public var x: Double
    public var y: Double
    /// Lens height above the house's ground.
    public var z: Double
    /// Compass heading the camera looks toward.
    public var heading: Double
    /// Degrees above the horizon (Street View's pitch).
    public var pitch: Double
    public var fovDeg: Double
    public var sizePx: Double

    public init(x: Double, y: Double, z: Double = 2.5, heading: Double, pitch: Double, fovDeg: Double, sizePx: Double = 640) {
        self.x = x; self.y = y; self.z = z; self.heading = heading; self.pitch = pitch; self.fovDeg = fovDeg; self.sizePx = sizePx
    }

    /// The camera that took a Street View image, from its recorded metadata.
    public init?(_ im: CapturedImage) {
        guard let c = im.camera, c.count >= 2, let h = im.headingDeg, let fov = im.fovDeg else { return nil }
        self.init(x: c[0], y: c[1], z: c.count > 2 ? c[2] : 2.5, heading: h, pitch: -(im.lookDownDeg ?? 0), fovDeg: fov)
    }

    /// Where a point (x east, y north, z up, meters) lands in the image, in pixels from the top left;
    /// nil when it is behind the camera.
    public func project(_ px: Double, _ py: Double, _ pz: Double) -> CGPoint? {
        let h = heading * .pi / 180, p = pitch * .pi / 180
        let dx = px - x, dy = py - y, dz = pz - z
        let forward = (sin(h) * cos(p), cos(h) * cos(p), sin(p))
        let right = (cos(h), -sin(h), 0.0)
        let up = (-sin(h) * sin(p), -cos(h) * sin(p), cos(p))
        let depth = dx * forward.0 + dy * forward.1 + dz * forward.2
        guard depth > 0.3 else { return nil }
        let cx = dx * right.0 + dy * right.1 + dz * right.2
        let cy = dx * up.0 + dy * up.1 + dz * up.2
        let focal = sizePx / 2 / tan(fovDeg / 2 * .pi / 180)
        return CGPoint(x: sizePx / 2 + focal * cx / depth, y: sizePx / 2 - focal * cy / depth)
    }
}

extension PropertyReport {
    /// The main building's walls, numbered like the footprint's edges (and the design's house edges).
    public func walls() -> [CaptureWall] {
        guard let fp = footprint, fp.count > 2 else { return [] }
        let pts = fp.map { Vec2($0[0], $0[1]) }
        let toStreet = street.map { Vec2(sin($0.bearingDeg * .pi / 180), cos($0.bearingDeg * .pi / 180)) }
        return pts.indices.compactMap { i in
            let a = pts[i], b = pts[(i + 1) % pts.count]
            let len = hypot(b.x - a.x, b.y - a.y)
            guard len > 0.05 else { return nil }
            // The footprint runs counter-clockwise, so the outside is to the right of a → b.
            let n = Vec2((b.y - a.y) / len, -(b.x - a.x) / len)
            var side: String?
            if let s = toStreet {
                let d = n.x * s.x + n.y * s.y
                side = d > 0.45 ? "front" : d < -0.45 ? "back" : "side"
            }
            return CaptureWall(index: i, start: a, end: b, length: len, facesDeg: PropertyCapture.bearing(Vec2(0, 0), n), side: side)
        }
    }

    /// Lidar trees on the lot (or within 30 m when the lot is unknown), in ID order.
    public var lotTrees: [LidarTree] {
        (lidar?.trees ?? []).filter { $0.onLot ?? (hypot($0.x, $0.y) < 30) }
    }
}

extension PropertyCapture {
    /// True when the straight line from a to b passes through the polygon (a building in the way).
    public static func blocked(_ a: Vec2, _ b: Vec2, by polygon: [Vec2]) -> Bool {
        guard polygon.count > 2 else { return false }
        func cross(_ o: Vec2, _ p: Vec2, _ q: Vec2) -> Double { (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x) }
        for i in polygon.indices {
            let c = polygon[i], d = polygon[(i + 1) % polygon.count]
            let d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b)
            if d1 * d2 < 0, d3 * d4 < 0 { return true }
        }
        return false
    }
}
