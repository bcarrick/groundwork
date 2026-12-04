// Doors, windows and garage doors on house walls: framed panels set on the wall face.

import AppKit
import GroundworkCore
import RealityKit

extension SceneBuilder {
    func addOpenings(_ h: HouseObj, to e: Entity) {
        let n = h.points.count
        guard n >= 3 else { return }
        let ccw = Polygon.signedArea(h.points.map(\.vec)) >= 0
        for op in h.openings where op.edge >= 0 && op.edge < n {
            let a = h.points[op.edge].vec, b = h.points[(op.edge + 1) % n].vec
            let len = hypot(b.x - a.x, b.y - a.y)
            guard len > op.width, op.width > 0.14, op.height > 0.14 else { continue }
            let u = Vec2((b.x - a.x) / len, (b.y - a.y) / len)
            // Outward normal: right of travel on a counter-clockwise outline.
            let nrm = ccw ? Vec2(u.y, -u.x) : Vec2(-u.y, u.x)
            let off = max(op.width / 2, min(len - op.width / 2, op.offset))
            let proud = 0.025 - openingRecess(op, house: h)
            let c = Vec2(a.x + u.x * off + nrm.x * proud, a.y + u.y * off + nrm.y * proud)
            // place(_:_:_:) runs local x from its first point to its second; keep the frame facing out.
            let (l, r) = ccw ? (Vec2(c.x - u.x * op.width / 2, c.y - u.y * op.width / 2), Vec2(c.x + u.x * op.width / 2, c.y + u.y * op.width / 2))
                             : (Vec2(c.x + u.x * op.width / 2, c.y + u.y * op.width / 2), Vec2(c.x - u.x * op.width / 2, c.y - u.y * op.width / 2))
            let bottom = h.floorHeight + op.sill
            e.addChild(opening(op, from: l, to: r, bottom: bottom, house: h))
            if h.facadeDetail == true, op.kind == "door", op.sill < 0.07 {
                addEntrySteps(h, center: c, tangent: u, outward: nrm, width: op.width, to: e)
            }
        }
    }

    private func addEntrySteps(_ house: HouseObj, center: Vec2, tangent: Vec2, outward: Vec2, width: Double, to root: Entity) {
        let approach = Vec2(center.x + outward.x * 0.8, center.y + outward.y * 0.8)
        let ground = site.terrain.heightAt(approach.x, approach.y) - site.houseGround(house)
        let rise = house.floorHeight - ground
        guard rise > 0.15 && rise < 1.5 else { return }
        let count = max(1, Int(ceil(rise / 0.18)))
        for i in 0..<count {
            let run = 0.31 * Double(i + 1)
            let p = Vec2(center.x + outward.x * run / 2, center.y + outward.y * run / 2)
            let top = house.floorHeight - rise * Double(i + 1) / Double(count + 1)
            let bottom = ground - 0.08
            let step = model(Mesh.box([Float(width + 0.42), Float(top - bottom), Float(run)]), material(MatRef("concrete-broom")))
            step.position = Mesh.p3(p, (top + bottom) / 2)
            step.orientation = simd_quatf(angle: Float(atan2(tangent.y, tangent.x)), axis: [0, 1, 0])
            root.addChild(step)
        }
    }

    private func opening(_ op: Opening, from l: Vec2, to r: Vec2, bottom: Double, house: HouseObj) -> Entity {
        let root = Entity()
        let w = op.width, ht = op.height
        let frameColor = op.color ?? "#ffffff"
        let frame = material(op.kind == "door" ? "#f4f1ea" : frameColor, roughness: 0.6)
        let t = 0.06
        func box(_ sx: Double, _ sy: Double, _ sz: Double, x: Double, y: Double, z: Double = 0, _ m: Material) {
            let b = ModelEntity(mesh: .generateBox(size: SIMD3(Float(sx), Float(sy), Float(sz))), materials: [m])
            b.position = SIMD3(Float(x), Float(y), Float(z))
            root.addChild(b)
        }
        // Frame (local x along the wall, y up, z out of the wall).
        box(w, t, 0.08, x: 0, y: ht - t / 2, frame)
        if op.kind != "door" && op.kind != "french" && op.kind != "slider" && op.kind != "garage" && op.kind != "opening" { box(w + 0.08, t, 0.12, x: 0, y: t / 2 - 0.02, frame) }
        box(t, ht, 0.08, x: -w / 2 + t / 2, y: ht / 2, frame)
        box(t, ht, 0.08, x: w / 2 - t / 2, y: ht / 2, frame)
        let iw = w - 2 * t, ih = ht - (op.kind == "door" || op.kind == "garage" ? t : 2 * t)
        let iy = op.kind == "door" || op.kind == "garage" ? ih / 2 : t + ih / 2
        switch op.kind {
        case "door":
            let door = material(op.color ?? "#7a2e22", roughness: 0.5)
            box(iw, ih, 0.04, x: 0, y: iy, door)
            if house.facadeDetail == true {
                let panelW = iw * 0.35, panelH = ih * 0.25
                for column in [-1.0, 1.0] {
                    for row in [-1.0, 1.0] {
                        box(panelW, panelH, 0.014, x: column * iw * 0.235, y: iy + row * ih * 0.19, z: 0.025, door)
                    }
                }
            }
            box(0.03, 0.03, 0.06, x: iw / 2 - 0.1, y: 1.0, material("#c9a54a", roughness: 0.3, metallic: 0.9))
        case "garage":
            let panel = material(op.color ?? "#f4f1ea", roughness: 0.55)
            box(iw, ih, 0.04, x: 0, y: iy, panel)
            for k in 1..<4 { box(iw, 0.012, 0.05, x: 0, y: ih * Double(k) / 4, material("#9a968c")) }
        case "opening":
            box(iw, ih, 0.02, x: 0, y: iy, z: -0.05, material("#1a1a1a", roughness: 0.9))
        default:
            box(iw, ih, 0.015, x: 0, y: iy, glass(interiorLights: house.interiorLights))
            // Muntins: grid columns x rows, or a center stile for French doors and sliders.
            var cols = 1, rows = 1
            if let g = op.grid, g.count == 2 { cols = max(1, min(12, g[0])); rows = max(1, min(12, g[1])) }
            if op.kind == "french" || op.kind == "slider" { cols = max(cols, 2) }
            let bar = material(frameColor, roughness: 0.6)
            for cIdx in 1..<max(1, cols) where cols > 1 { box(0.025, ih, 0.03, x: -iw / 2 + iw * Double(cIdx) / Double(cols), y: iy, bar) }
            for rIdx in 1..<max(1, rows) where rows > 1 { box(iw, 0.025, 0.03, x: 0, y: t + ih * Double(rIdx) / Double(rows), bar) }
        }
        if house.facadeDetail == true && (op.kind == "window" || op.kind == "picture") {
            let recess = openingRecess(op, house: house)
            box(w + 0.16, 0.065, recess + 0.17, x: 0, y: 0.015, z: recess * 0.5, frame)
            box(w + 0.10, 0.052, recess + 0.10, x: 0, y: ht - 0.026, z: recess * 0.5, frame)
        }
        if op.shutters == true && op.kind == "window" {
            let shutter = material(house.trim)
            let recess = openingRecess(op, house: house)
            for direction in [-1.0, 1.0] {
                let x = direction * w * 0.68
                box(w * 0.30, ht * 0.99, 0.045, x: x, y: ht / 2, z: recess + 0.025, shutter)
                for row in 1..<10 { box(w * 0.25, 0.012, 0.02, x: x, y: ht * Double(row) / 10, z: recess + 0.055, shutter) }
            }
        }
        place(root, l, r, y: bottom)
        return root
    }

    private func openingRecess(_ op: Opening, house: HouseObj) -> Double {
        guard house.points.indices.contains(op.edge), abs(house.points[op.edge].b ?? 0) < 0.001,
              op.sill >= 0, op.sill + op.height <= house.wallHeight else { return 0 }
        return min(max(0, house.wallThickness), max(0, op.recess ?? 0))
    }

    func facadeWalls(_ house: HouseObj, outline: [Vec2], top: Double) -> MeshResource? {
        guard house.openings.contains(where: { openingRecess($0, house: house) > 0 }) else {
            return Mesh.prism(outline, bottom: house.floorHeight, top: top)
        }
        let ccw = Polygon.signedArea(outline) > 0
        var mesh = MeshData()
        for i in house.points.indices {
            let start = house.points[i], end = house.points[(i + 1) % house.points.count]
            let segment = PathMath.tessellate([start, PathPoint(x: end.x, y: end.y)], closed: false)
            for (a, b) in zip(segment, segment.dropFirst()) {
                let len = hypot(b.x - a.x, b.y - a.y)
                guard len > 0.001 else { continue }
                let tangent = Vec2((b.x - a.x) / len, (b.y - a.y) / len)
                let outward = ccw ? Vec2(tangent.y, -tangent.x) : Vec2(-tangent.y, tangent.x)
                let normal = SIMD3(Float(outward.x), 0, Float(-outward.y))
                func vertex(_ x: Double, _ y: Double, _ depth: Double = 0) -> SIMD3<Float> {
                    Mesh.p3(Vec2(a.x + tangent.x * x - outward.x * depth, a.y + tangent.y * x - outward.y * depth), house.floorHeight + y)
                }
                func rect(_ x0: Double, _ y0: Double, _ x1: Double, _ y1: Double) -> [Vec2] {
                    [Vec2(x0, y0), Vec2(x1, y0), Vec2(x1, y1), Vec2(x0, y1)]
                }
                var cuts: [[Vec2]] = []
                if segment.count == 2 {
                    for op in house.openings where op.edge == i && op.width > 0.14 && op.height > 0.14 && op.width < len {
                        let depth = openingRecess(op, house: house)
                        guard depth > 0 else { continue }
                        let center = max(op.width / 2, min(len - op.width / 2, op.offset))
                        let left = center - op.width / 2, right = center + op.width / 2
                        let bottom = op.sill, head = op.sill + op.height
                        cuts.append(rect(left, bottom, right, head))
                        let faces = [
                            [vertex(left, bottom), vertex(left, head), vertex(left, head, depth), vertex(left, bottom, depth)],
                            [vertex(right, bottom, depth), vertex(right, head, depth), vertex(right, head), vertex(right, bottom)],
                            [vertex(left, head), vertex(right, head), vertex(right, head, depth), vertex(left, head, depth)],
                            [vertex(left, bottom, depth), vertex(right, bottom, depth), vertex(right, bottom), vertex(left, bottom)]
                        ]
                        let center3D = vertex(center, (bottom + head) / 2, depth / 2)
                        for face in faces { mesh.addFace(face, center: center3D, doubleSided: true) }
                    }
                }
                let wall = rect(0, 0, len, house.wallHeight)
                let shapes = cuts.isEmpty ? [Shape2D(outer: wall)] : Polygon.group(PolygonBoolean.difference([wall], cuts))
                for shape in shapes {
                    let geometry = Polygon.triangulate(shape)
                    for i in stride(from: 0, to: geometry.indices.count, by: 3) {
                        let tri = geometry.indices[i...i + 2].map { geometry.points[$0] }
                        let face = tri.map { vertex($0.x, $0.y) }
                        mesh.addFan(ccw ? face : Array(face.reversed()), normal: normal)
                    }
                }
            }
        }
        Mesh.addSlab(&mesh, [Mesh.shape(outline)], top: { _, _ in top }, bottom: nil)
        return mesh.resource()
    }

    func addFacadeTrim(_ house: HouseObj, to root: Entity) {
        guard house.facadeDetail == true, !house.roofOnly else { return }
        var details = MeshData()
        let outline = Mesh.ccw(PathMath.tessellate(house.points, closed: true))
        for (i, a) in outline.enumerated() {
            let b = outline[(i + 1) % outline.count]
            let length = hypot(b.x - a.x, b.y - a.y)
            guard length > 0.25 else { continue }
            let dx = (b.x - a.x) / length, dy = (b.y - a.y) / length
            let mid = Vec2((a.x + b.x) / 2 + dy * 0.03, (a.y + b.y) / 2 - dx * 0.03)
            let band = model(Mesh.box([Float(length), 0.10, 0.07]), material(house.trim))
            band.position = Mesh.p3(mid, house.floorHeight + 0.02)
            band.orientation = simd_quatf(angle: Float(atan2(dy, dx)), axis: [0, 1, 0])
            root.addChild(band)
            if outline.count == house.points.count {
                details.addBox(center: Mesh.p3(a, house.floorHeight + house.wallHeight / 2), size: [0.13, Float(house.wallHeight), 0.13])
            }
        }
        if let resource = details.resource() { root.addChild(model(resource, material(house.trim))) }
    }

    /// Window glass; glows warm at night when the house has interior lights on.
    func glass(interiorLights: Bool = true) -> Material {
        var m = PhysicallyBasedMaterial()
        m.baseColor = .init(tint: NSColor(srgbRed: 0.20, green: 0.27, blue: 0.33, alpha: 1))
        m.roughness = 0.08
        m.metallic = 0.3
        if lighting.night > 0.3, interiorLights {
            m.emissiveColor = .init(color: NSColor(srgbRed: 1.0, green: 0.78, blue: 0.48, alpha: 1))
            m.emissiveIntensity = Float(1.2 * lighting.night)
        }
        return m
    }
}
