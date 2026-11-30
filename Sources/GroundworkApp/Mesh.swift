// Mesh construction for RealityKit: extruded outlines (prisms) and roofs.

import GroundworkCore
import RealityKit
import simd

struct MeshData {
    var positions: [SIMD3<Float>] = []
    var normals: [SIMD3<Float>] = []
    /// Texture coordinates in meters (materials scale them by their tile size). Optional.
    var uvs: [SIMD2<Float>] = []
    var indices: [UInt32] = []

    /// World-space planar UVs for any vertices added without them (top-down for flat faces,
    /// along the face for steep ones).
    mutating func fillUVs() {
        guard uvs.count < positions.count else { return }
        for i in uvs.count..<positions.count {
            let p = positions[i], n = normals[i]
            if abs(n.y) > 0.7 { uvs.append(SIMD2(p.x, -p.z)) }
            else if abs(n.x) > abs(n.z) { uvs.append(SIMD2(-p.z * (n.x > 0 ? 1 : -1), p.y)) }
            else { uvs.append(SIMD2(p.x * (n.z > 0 ? 1 : -1), p.y)) }
        }
    }

    /// Adds a convex planar polygon as a triangle fan, flat-shaded with the given normal.
    mutating func addFan(_ pts: [SIMD3<Float>], normal: SIMD3<Float>) {
        guard pts.count >= 3 else { return }
        let base = UInt32(positions.count)
        positions += pts
        normals += Array(repeating: normal, count: pts.count)
        for i in 1..<(pts.count - 1) { indices += [base, base + UInt32(i), base + UInt32(i + 1)] }
    }

    /// Adds a planar face, orienting it so its normal points up (or outward from `center` for
    /// vertical faces). With `doubleSided`, the back face is added too.
    mutating func addFace(_ pts: [SIMD3<Float>], center: SIMD3<Float>, doubleSided: Bool = false) {
        guard pts.count >= 3 else { return }
        var n = simd_normalize(simd_cross(pts[1] - pts[0], pts[2] - pts[0]))
        guard n.x.isFinite else { return }
        let faceCenter = pts.reduce(SIMD3<Float>(0, 0, 0), +) / Float(pts.count)
        let flip = abs(n.y) > 1e-3 ? n.y < 0 : simd_dot(n, faceCenter - center) < 0
        var face = pts
        if flip { face.reverse(); n = -n }
        addFan(face, normal: n)
        if doubleSided { addFan(face.reversed(), normal: -n) }
    }

    func resource() -> MeshResource? {
        guard !indices.isEmpty else { return nil }
        var m = self
        m.fillUVs()
        var d = MeshDescriptor()
        d.positions = MeshBuffers.Positions(m.positions)
        d.normals = MeshBuffers.Normals(m.normals)
        d.textureCoordinates = MeshBuffers.TextureCoordinates(m.uvs)
        d.primitives = .triangles(indices)
        return try? MeshResource.generate(from: [d])
    }
}

enum Mesh {
    private static var boxCache: [SIMD3<Float>: MeshResource] = [:]

    /// A centered box with texture coordinates in meters (so tiled materials keep real-world size).
    @MainActor
    static func box(_ size: SIMD3<Float>) -> MeshResource {
        if let m = boxCache[size] { return m }
        var d = MeshData()
        d.addBox(center: .zero, size: size)
        let m = d.resource() ?? .generateBox(size: size)
        boxCache[size] = m
        return m
    }

    static func p3(_ v: Vec2, _ y: Double) -> SIMD3<Float> { SIMD3(Float(v.x), Float(y), Float(-v.y)) }

    static func ccw(_ pts: [Vec2]) -> [Vec2] { Polygon.signedArea(pts) < 0 ? pts.reversed() : pts }

    /// Extrudes a closed outline between two heights.
    static func prism(_ outline: [Vec2], bottom: Double, top: Double) -> MeshResource? {
        guard outline.count >= 3, top > bottom else { return nil }
        let pts = ccw(outline)
        var m = MeshData()
        let tris = Polygon.triangulate(pts)
        // Top (+y) and bottom (-y).
        var base = UInt32(m.positions.count)
        m.positions += pts.map { p3($0, top) }
        m.normals += Array(repeating: SIMD3(0, 1, 0), count: pts.count)
        m.indices += tris.map { base + UInt32($0) }
        base = UInt32(m.positions.count)
        m.positions += pts.map { p3($0, bottom) }
        m.normals += Array(repeating: SIMD3(0, -1, 0), count: pts.count)
        for i in stride(from: 0, to: tris.count, by: 3) { m.indices += [base + UInt32(tris[i]), base + UInt32(tris[i + 2]), base + UInt32(tris[i + 1])] }
        // Sides, outward normals (to the right of travel on a counter-clockwise outline).
        for i in pts.indices {
            let a = pts[i], b = pts[(i + 1) % pts.count]
            let len = hypot(b.x - a.x, b.y - a.y)
            guard len > 1e-9 else { continue }
            let n = SIMD3<Float>(Float((b.y - a.y) / len), 0, Float((b.x - a.x) / len))
            m.addFan([p3(a, bottom), p3(b, bottom), p3(b, top), p3(a, top)], normal: n)
        }
        return m.resource()
    }

    /// A slab whose top follows a height function (hardscape that follows the terrain). The top is
    /// subdivided so it bends with the ground; the sides drop `skirt` meters below the top.
    static func drape(_ outline: [Vec2], top: (Double, Double) -> Double, skirt: Double, maxEdge: Double = 1.0) -> MeshResource? {
        guard outline.count >= 3 else { return nil }
        let pts = ccw(outline)
        var tris: [(Vec2, Vec2, Vec2)] = []
        let idx = Polygon.triangulate(pts)
        for i in stride(from: 0, to: idx.count, by: 3) { tris.append((pts[idx[i]], pts[idx[i + 1]], pts[idx[i + 2]])) }
        // Longest-edge bisection until every edge is short enough.
        var out: [(Vec2, Vec2, Vec2)] = []
        var guardCount = 0
        while let t = tris.popLast() {
            guardCount += 1
            let e = [hypot(t.1.x - t.0.x, t.1.y - t.0.y), hypot(t.2.x - t.1.x, t.2.y - t.1.y), hypot(t.0.x - t.2.x, t.0.y - t.2.y)]
            let mx = e.max()!
            if mx <= maxEdge || guardCount > 60_000 { out.append(t); continue }
            func mid(_ a: Vec2, _ b: Vec2) -> Vec2 { Vec2((a.x + b.x) / 2, (a.y + b.y) / 2) }
            if mx == e[0] { let m = mid(t.0, t.1); tris += [(t.0, m, t.2), (m, t.1, t.2)] }
            else if mx == e[1] { let m = mid(t.1, t.2); tris += [(t.0, t.1, m), (t.0, m, t.2)] }
            else { let m = mid(t.2, t.0); tris += [(t.0, t.1, m), (m, t.1, t.2)] }
        }
        var m = MeshData()
        for t in out {
            let a = p3(t.0, top(t.0.x, t.0.y)), b = p3(t.1, top(t.1.x, t.1.y)), c = p3(t.2, top(t.2.x, t.2.y))
            var n = simd_normalize(simd_cross(b - a, c - a))
            if !n.x.isFinite { n = SIMD3(0, 1, 0) }
            m.addFan([a, b, c], normal: n.y < 0 ? -n : n)
        }
        // Sides: densify each edge so the skirt follows the slope.
        for i in pts.indices {
            let a = pts[i], b = pts[(i + 1) % pts.count]
            let len = hypot(b.x - a.x, b.y - a.y)
            guard len > 1e-9 else { continue }
            let n = SIMD3<Float>(Float((b.y - a.y) / len), 0, Float((b.x - a.x) / len))
            let k = max(1, Int(ceil(len / maxEdge)))
            for s in 0..<k {
                let p = Vec2(a.x + (b.x - a.x) * Double(s) / Double(k), a.y + (b.y - a.y) * Double(s) / Double(k))
                let q = Vec2(a.x + (b.x - a.x) * Double(s + 1) / Double(k), a.y + (b.y - a.y) * Double(s + 1) / Double(k))
                let tp = top(p.x, p.y), tq = top(q.x, q.y)
                m.addFan([p3(p, tp - skirt), p3(q, tq - skirt), p3(q, tq), p3(p, tp)], normal: n)
            }
        }
        return m.resource()
    }

    /// Terrain surface mesh from the heightfield grid.
    static func terrain(_ field: TerrainField) -> MeshResource? {
        let g = field.grid
        guard g.nx > 1, g.ny > 1 else { return nil }
        var m = MeshData()
        m.positions.reserveCapacity(g.nx * g.ny)
        for j in 0..<g.ny {
            for i in 0..<g.nx {
                let x = field.xAt(i), y = field.yAt(j)
                let h = Double(field.h[field.idx(i, j)])
                m.positions.append(SIMD3(Float(x), Float(h), Float(-y)))
                let hl = Double(field.h[field.idx(max(0, i - 1), j)]), hr = Double(field.h[field.idx(min(g.nx - 1, i + 1), j)])
                let hd = Double(field.h[field.idx(i, max(0, j - 1))]), hu = Double(field.h[field.idx(i, min(g.ny - 1, j + 1))])
                // Plan +y is 3D -z.
                let n = simd_normalize(SIMD3<Float>(Float(-(hr - hl) / (2 * g.step)), 1, Float((hu - hd) / (2 * g.step))))
                m.normals.append(n)
                m.uvs.append(SIMD2(Float(x), Float(y)))
            }
        }
        for j in 0..<(g.ny - 1) {
            for i in 0..<(g.nx - 1) {
                let a = UInt32(field.idx(i, j)), b = UInt32(field.idx(i + 1, j)), c = UInt32(field.idx(i + 1, j + 1)), d = UInt32(field.idx(i, j + 1))
                // Counter-clockwise seen from above (+y up, plan y = -z).
                m.indices += [a, b, c, a, c, d]
            }
        }
        return m.resource()
    }

    /// Approximate offset by scaling about the centroid. Negative d grows the outline.
    static func inset(_ pts: [Vec2], by d: Double) -> [Vec2] {
        guard let box = Rect2(pts), box.width > 2 * d, box.height > 2 * d else { return pts }
        let c = Polygon.centroid(pts)
        let sx = 1 - 2 * d / box.width, sy = 1 - 2 * d / box.height
        return pts.map { Vec2(c.x + ($0.x - c.x) * sx, c.y + ($0.y - c.y) * sy) }
    }

    static func isConvex(_ pts: [Vec2]) -> Bool {
        guard pts.count > 3 else { return true }
        var sign = 0.0
        for i in pts.indices {
            let a = pts[i], b = pts[(i + 1) % pts.count], c = pts[(i + 2) % pts.count]
            let cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
            if abs(cr) < 1e-9 { continue }
            if sign == 0 { sign = cr } else if (cr > 0) != (sign > 0) { return false }
        }
        return true
    }

    /// Returns (origin, u, v, lengthU, lengthV) if the outline is a rectangle.
    static func rectangleFrame(_ pts: [Vec2]) -> (Vec2, Vec2, Vec2, Double, Double)? {
        guard pts.count == 4 else { return nil }
        let p = ccw(pts)
        let e0 = Vec2(p[1].x - p[0].x, p[1].y - p[0].y), e1 = Vec2(p[2].x - p[1].x, p[2].y - p[1].y)
        let a = hypot(e0.x, e0.y), b = hypot(e1.x, e1.y)
        guard a > 1e-6, b > 1e-6, abs(e0.x * e1.x + e0.y * e1.y) / (a * b) < 0.02 else { return nil }
        let diag = Vec2(p[2].x - p[0].x, p[2].y - p[0].y)
        guard abs(hypot(diag.x, diag.y) - hypot(a, b)) < 0.01 * hypot(a, b) else { return nil }
        return (p[0], Vec2(e0.x / a, e0.y / a), Vec2(e1.x / b, e1.y / b), a, b)
    }

    /// Roof over an outline with eaves at `eave` height.
    static func roof(_ outline: [Vec2], style: RoofStyle, pitch: Double, overhang: Double, eave: Double) -> MeshResource? {
        guard outline.count >= 3, style != .none else { return nil }
        var m = MeshData()
        let thickness = 0.12

        if style != .flat, let (o0, u, v, a0, b0) = rectangleFrame(outline) {
            // Expand by the overhang and work in the rectangle's own frame.
            let origin = Vec2(o0.x - (u.x + v.x) * overhang, o0.y - (u.y + v.y) * overhang)
            var a = a0 + 2 * overhang, b = b0 + 2 * overhang
            var (uu, vv) = (u, v)
            var org = origin
            // Run the ridge along the longer side.
            if b > a {
                org = Vec2(origin.x + u.x * a, origin.y + u.y * a)
                (uu, vv) = (v, Vec2(-u.x, -u.y))
                swap(&a, &b)
            }
            func w(_ s: Double, _ t: Double, _ y: Double) -> SIMD3<Float> { p3(Vec2(org.x + uu.x * s + vv.x * t, org.y + uu.y * s + vv.y * t), y) }
            let y0 = eave - overhang * pitch
            let center = w(a / 2, b / 2, eave)
            switch style {
            case .shed:
                let rise = b * pitch
                m.addFace([w(0, 0, y0), w(a, 0, y0), w(a, b, y0 + rise), w(0, b, y0 + rise)], center: center, doubleSided: true)
            case .gable:
                let ry = y0 + b / 2 * pitch
                m.addFace([w(0, 0, y0), w(a, 0, y0), w(a, b / 2, ry), w(0, b / 2, ry)], center: center, doubleSided: true)
                m.addFace([w(a, b, y0), w(0, b, y0), w(0, b / 2, ry), w(a, b / 2, ry)], center: center, doubleSided: true)
                m.addFace([w(0, 0, y0), w(0, b / 2, ry), w(0, b, y0)], center: center, doubleSided: true)
                m.addFace([w(a, 0, y0), w(a, b, y0), w(a, b / 2, ry)], center: center, doubleSided: true)
            default: // hip
                let ry = y0 + b / 2 * pitch
                let r0 = w(b / 2, b / 2, ry), r1 = w(a - b / 2, b / 2, ry)
                m.addFace([w(0, 0, y0), w(a, 0, y0), r1, r0], center: center, doubleSided: true)
                m.addFace([w(a, b, y0), w(0, b, y0), r0, r1], center: center, doubleSided: true)
                m.addFace([w(0, b, y0), w(0, 0, y0), r0], center: center, doubleSided: true)
                m.addFace([w(a, 0, y0), w(a, b, y0), r1], center: center, doubleSided: true)
            }
            return m.resource()
        }

        let grown = ccw(inset(outline, by: -overhang))
        if style != .flat, isConvex(grown), let box = Rect2(grown) {
            // Pyramid hip to the centroid.
            let c = Polygon.centroid(grown)
            let apex = p3(c, eave + min(box.width, box.height) / 2 * pitch)
            let center = p3(c, eave)
            for i in grown.indices {
                m.addFace([p3(grown[i], eave), p3(grown[(i + 1) % grown.count], eave), apex], center: center, doubleSided: true)
            }
            return m.resource()
        }
        // Flat roof (also the fallback for complex outlines until the straight skeleton lands).
        return prism(grown, bottom: eave, top: eave + thickness)
    }
}
