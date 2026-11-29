// Arc-aware path math. Ported from the web app's src/geom/path.ts: `b` is the DXF bulge of the
// segment starting at a point; sweep = 4 * atan(b).

import Foundation

public struct ArcInfo: Sendable {
    public var center: Vec2
    public var r: Double
    public var a0: Double
    public var sweep: Double
}

public enum PathMath {
    /// Arc parameters for the segment p0 -> p1 with bulge b, or nil for a straight segment.
    public static func arcInfo(_ p0: Vec2, _ p1: Vec2, _ b: Double?) -> ArcInfo? {
        guard let b, abs(b) >= 1e-6 else { return nil }
        let dx = p1.x - p0.x, dy = p1.y - p0.y
        let c = hypot(dx, dy)
        guard c > 1e-9 else { return nil }
        let ux = dx / c, uy = dy / c
        let nLx = -uy, nLy = ux
        let h = b * c / 2
        let mx = (p0.x + p1.x) / 2, my = (p0.y + p1.y) / 2
        let amx = mx - nLx * h, amy = my - nLy * h
        let r = c * (1 + b * b) / (4 * abs(b))
        let s: Double = b > 0 ? 1 : -1
        let center = Vec2(amx + nLx * s * r, amy + nLy * s * r)
        return ArcInfo(center: center, r: r, a0: atan2(p0.y - center.y, p0.x - center.x), sweep: 4 * atan(b))
    }

    /// Point at parameter t (0...1) along a segment.
    public static func segPoint(_ p0: Vec2, _ p1: Vec2, _ b: Double?, _ t: Double) -> Vec2 {
        guard let arc = arcInfo(p0, p1, b) else { return Vec2(p0.x + (p1.x - p0.x) * t, p0.y + (p1.y - p0.y) * t) }
        let a = arc.a0 + arc.sweep * t
        return Vec2(arc.center.x + arc.r * cos(a), arc.center.y + arc.r * sin(a))
    }

    public static func segLength(_ p0: Vec2, _ p1: Vec2, _ b: Double?) -> Double {
        guard let arc = arcInfo(p0, p1, b) else { return hypot(p1.x - p0.x, p1.y - p0.y) }
        return arc.r * abs(arc.sweep)
    }

    /// Converts a path to a polyline; arcs are split into steps of at most maxAngle radians.
    /// Closed paths don't repeat the first point.
    public static func tessellate(_ points: [PathPoint], closed: Bool, maxAngle: Double = .pi / 24) -> [Vec2] {
        guard let first = points.first else { return [] }
        var out = [first.vec]
        let n = points.count
        let segs = closed ? n : max(0, n - 1)
        for i in 0..<segs {
            let p0 = points[i], p1 = points[(i + 1) % n]
            if let arc = arcInfo(p0.vec, p1.vec, p0.b) {
                let steps = max(2, Int(ceil(abs(arc.sweep) / maxAngle)))
                for k in 1...steps {
                    let a = arc.a0 + arc.sweep * Double(k) / Double(steps)
                    out.append(Vec2(arc.center.x + arc.r * cos(a), arc.center.y + arc.r * sin(a)))
                }
            } else {
                out.append(p1.vec)
            }
        }
        if closed, out.count > 1, let l = out.last, hypot(l.x - first.x, l.y - first.y) < 1e-9 { out.removeLast() }
        return out
    }

    /// Total path length.
    public static func length(_ points: [PathPoint], closed: Bool) -> Double {
        let n = points.count
        guard n > 1 else { return 0 }
        let segs = closed ? n : n - 1
        return (0..<segs).reduce(0) { $0 + segLength(points[$1].vec, points[($1 + 1) % n].vec, points[$1].b) }
    }
}
