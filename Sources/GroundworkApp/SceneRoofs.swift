// House roofs from the straight-skeleton roof geometry (GroundworkCore/Geometry/RoofGeometry).

import GroundworkCore
import RealityKit
import simd

extension SceneBuilder {
    func addRoof(_ h: HouseObj, top: Double, to e: Entity) {
        guard h.roof.style != .none else { return }
        let res = RoofGeometry.build(path: h.points, roof: h.roof)
        func p3(_ v: Vec3) -> SIMD3<Float> { SIMD3(Float(v.x), Float(top + v.z), Float(-v.y)) }
        func n3(_ n: Vec3) -> SIMD3<Float> { simd_normalize(SIMD3(Float(n.x), Float(n.z), Float(-n.y))) }
        func mesh(_ faces: [RoofFace], doubleSided: Bool) -> MeshResource? {
            var m = MeshData()
            for f in faces where f.points.count >= 3 {
                let n = n3(f.normal)
                guard n.x.isFinite else { continue }
                let tri = f.triangles()
                for i in stride(from: 0, to: tri.count, by: 3) {
                    let a = p3(f.points[tri[i]]), b = p3(f.points[tri[i + 1]]), c = p3(f.points[tri[i + 2]])
                    m.addFan([a, b, c], normal: n)
                    if doubleSided { m.addFan([a, c, b], normal: -n) }
                }
            }
            return m.resource()
        }
        if h.roof.style == .flat || res.usedFallback {
            let slab = Mesh.prism(res.eaveOutline.isEmpty ? PathMath.tessellate(h.points, closed: true) : res.eaveOutline, bottom: top, top: top + 0.18)
            if let slab { e.addChild(model(slab, material(h.roofMat, snow: site.project.env.season == "winter" ? site.project.env.snowCover ?? 0 : 0))) }
            return
        }
        // Sloped faces, seen from below too (overhang soffits).
        if let m = mesh(res.faces, doubleSided: true) { e.addChild(model(m, material(h.roofMat, snow: site.project.env.season == "winter" ? site.project.env.snowCover ?? 0 : 0))) }
        // Gable walls above the wall top use the siding.
        if !h.roofOnly, let m = mesh(res.gableWalls, doubleSided: false) { e.addChild(model(m, material(h.wall))) }
        // Fascia band along the eaves.
        if h.roof.fascia > 0, res.eaveOutline.count >= 3 {
            var m = MeshData()
            let ring = Mesh.ccw(res.eaveOutline)
            let y1 = top + res.eaveZ, y0 = y1 - h.roof.fascia * 0.6
            for i in ring.indices {
                let a = ring[i], b = ring[(i + 1) % ring.count]
                let len = hypot(b.x - a.x, b.y - a.y)
                guard len > 1e-6 else { continue }
                let n = SIMD3<Float>(Float((b.y - a.y) / len), 0, Float((b.x - a.x) / len))
                m.addFan([Mesh.p3(a, y0), Mesh.p3(b, y0), Mesh.p3(b, y1), Mesh.p3(a, y1)], normal: n)
                m.addFan([Mesh.p3(a, y1), Mesh.p3(b, y1), Mesh.p3(b, y0), Mesh.p3(a, y0)], normal: -n)
            }
            if let r = m.resource() { e.addChild(model(r, material(h.trim))) }
        }
    }
}
