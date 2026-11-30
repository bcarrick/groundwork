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
            guard len > op.width * 0.5 else { continue }
            let u = Vec2((b.x - a.x) / len, (b.y - a.y) / len)
            // Outward normal: right of travel on a counter-clockwise outline.
            let nrm = ccw ? Vec2(u.y, -u.x) : Vec2(-u.y, u.x)
            let off = max(op.width / 2, min(len - op.width / 2, op.offset))
            let proud = 0.025
            let c = Vec2(a.x + u.x * off + nrm.x * proud, a.y + u.y * off + nrm.y * proud)
            // place(_:_:_:) runs local x from its first point to its second; keep the frame facing out.
            let (l, r) = ccw ? (Vec2(c.x - u.x * op.width / 2, c.y - u.y * op.width / 2), Vec2(c.x + u.x * op.width / 2, c.y + u.y * op.width / 2))
                             : (Vec2(c.x + u.x * op.width / 2, c.y + u.y * op.width / 2), Vec2(c.x - u.x * op.width / 2, c.y - u.y * op.width / 2))
            let bottom = h.floorHeight + op.sill
            e.addChild(opening(op, from: l, to: r, bottom: bottom, house: h))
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
            box(iw, ih, 0.04, x: 0, y: iy, material(op.color ?? "#7a2e22", roughness: 0.5))
            box(0.03, 0.03, 0.06, x: iw / 2 - 0.1, y: 1.0, material("#c9a54a", roughness: 0.3, metallic: 0.9))
        case "garage":
            let panel = material(op.color ?? "#f4f1ea", roughness: 0.55)
            box(iw, ih, 0.04, x: 0, y: iy, panel)
            for k in 1..<4 { box(iw, 0.012, 0.05, x: 0, y: ih * Double(k) / 4, material("#9a968c")) }
        case "opening":
            box(iw, ih, 0.02, x: 0, y: iy, z: -0.05, material("#1a1a1a", roughness: 0.9))
        default:
            box(iw, ih, 0.015, x: 0, y: iy, glass())
            // Muntins: grid columns x rows, or a center stile for French doors and sliders.
            var cols = 1, rows = 1
            if let g = op.grid, g.count == 2 { cols = max(1, g[0]); rows = max(1, g[1]) }
            if op.kind == "french" || op.kind == "slider" { cols = max(cols, 2) }
            let bar = material(frameColor, roughness: 0.6)
            for cIdx in 1..<max(1, cols) where cols > 1 { box(0.025, ih, 0.03, x: -iw / 2 + iw * Double(cIdx) / Double(cols), y: iy, bar) }
            for rIdx in 1..<max(1, rows) where rows > 1 { box(iw, 0.025, 0.03, x: 0, y: t + ih * Double(rIdx) / Double(rows), bar) }
        }
        place(root, l, r, y: bottom)
        return root
    }

    /// Window glass; glows warm at night when the house has interior lights on.
    func glass() -> Material {
        var m = PhysicallyBasedMaterial()
        m.baseColor = .init(tint: NSColor(srgbRed: 0.20, green: 0.27, blue: 0.33, alpha: 1))
        m.roughness = 0.08
        m.metallic = 0.3
        if lighting.night > 0.3, lighting.interiorLights {
            m.emissiveColor = .init(color: NSColor(srgbRed: 1.0, green: 0.78, blue: 0.48, alpha: 1))
            m.emissiveIntensity = Float(1.2 * lighting.night)
        }
        return m
    }
}
