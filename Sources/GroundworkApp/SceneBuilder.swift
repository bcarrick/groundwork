// Builds the RealityKit scene from the project. Plan (x, y) maps to 3D (x, height, -y).
// Phase 1 uses flat-colored physically based materials; procedural textures come in phase 2.

import AppKit
import GroundworkCore
import RealityKit

@MainActor
final class SceneBuilder {
    private var materialCache: [String: PhysicallyBasedMaterial] = [:]
    private var environment: EnvironmentResource?

    // MARK: - Materials

    func material(_ hex: String, roughness: Float = 0.85, metallic: Float = 0) -> PhysicallyBasedMaterial {
        let key = "\(hex)|\(roughness)|\(metallic)"
        if let m = materialCache[key] { return m }
        var m = PhysicallyBasedMaterial()
        m.baseColor = .init(tint: NSColor(hex: hex))
        m.roughness = .init(floatLiteral: roughness)
        m.metallic = .init(floatLiteral: metallic)
        materialCache[key] = m
        return m
    }

    func material(_ ref: MatRef) -> PhysicallyBasedMaterial {
        let def = Catalog.shared.material(ref.id)
        return material(Catalog.shared.color(of: ref), roughness: Float(def?.roughness ?? 0.85))
    }

    /// A soft sky used for image-based lighting, generated once.
    func skyEnvironment() async -> EnvironmentResource? {
        if let environment { return environment }
        let w = 256, h = 128
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        let colors = [NSColor(srgbRed: 0.52, green: 0.70, blue: 0.92, alpha: 1).cgColor,
                      NSColor(srgbRed: 0.86, green: 0.91, blue: 0.95, alpha: 1).cgColor,
                      NSColor(srgbRed: 0.42, green: 0.48, blue: 0.36, alpha: 1).cgColor] as CFArray
        let g = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: colors, locations: [0, 0.5, 0.56])!
        ctx.drawLinearGradient(g, start: CGPoint(x: 0, y: h), end: CGPoint(x: 0, y: 0), options: [])
        guard let img = ctx.makeImage() else { return nil }
        environment = try? await EnvironmentResource(equirectangular: img)
        return environment
    }

    // MARK: - Scene

    /// Builds every object. Returns the root entity.
    func build(_ project: Project) -> Entity {
        let root = Entity()
        root.name = "design"
        root.addChild(ground(project))
        for o in project.objects where !o.isHidden {
            if let e = entity(for: o, project: project) {
                e.name = o.id
                root.addChild(e)
            }
        }
        return root
    }

    private func ground(_ p: Project) -> Entity {
        let s = p.site
        let margin = 30.0
        let mesh = MeshResource.generateBox(width: Float(s.width + 2 * margin), height: 0.1, depth: Float(s.depth + 2 * margin))
        let e = ModelEntity(mesh: mesh, materials: [material(p.terrain.material)])
        e.position = SIMD3(Float(s.x + s.width / 2), -0.05, Float(-(s.y + s.depth / 2)))
        e.components.set(GroundingShadowComponent(castsShadow: false, receivesShadow: true))
        return e
    }

    private func entity(for o: DesignObject, project: Project) -> Entity? {
        switch o {
        case .house(let h): house(h)
        case .hardscape(let h): hardscape(h)
        case .deck(let d): deck(d)
        case .planter(let p): planter(p)
        case .custom(let c): custom(c)
        case .pergola(let g): pergola(g)
        case .wall(let w): wall(w)
        case .stairs(let s): stairs(s)
        case .kitchen(let k): kitchen(k)
        case .plant(let p): plant(p)
        case .item(let i): item(i)
        default: nil
        }
    }

    private func model(_ mesh: MeshResource, _ mat: PhysicallyBasedMaterial, shadows: Bool = true) -> ModelEntity {
        let e = ModelEntity(mesh: mesh, materials: [mat])
        if shadows { e.components.set(GroundingShadowComponent(castsShadow: true, receivesShadow: true)) }
        return e
    }

    // MARK: - Object builders

    private func house(_ h: HouseObj) -> Entity {
        let e = Entity()
        let outline = PathMath.tessellate(h.points, closed: true)
        let top = h.floorHeight + h.wallHeight
        if h.roofOnly {
            for p in outline {
                let post = model(.generateBox(width: Float(h.postSize), height: Float(top), depth: Float(h.postSize)), material(h.trim))
                post.position = SIMD3(Float(p.x), Float(top / 2), Float(-p.y))
                e.addChild(post)
            }
        } else {
            if let m = Mesh.prism(outline, bottom: 0, top: h.floorHeight) { e.addChild(model(m, material(h.foundation))) }
            if let m = Mesh.prism(outline, bottom: h.floorHeight, top: top) { e.addChild(model(m, material(h.wall))) }
        }
        if let roof = Mesh.roof(outline, style: h.roof.style, pitch: h.roof.pitch, overhang: h.roof.overhang, eave: top) {
            e.addChild(model(roof, material(h.roofMat)))
        }
        return e
    }

    private func hardscape(_ h: HardscapeObj) -> Entity? {
        let outline = PathMath.tessellate(h.points, closed: true)
        let topY = max(h.height, 0.012)
        guard let mesh = Mesh.prism(outline, bottom: min(-0.02, topY - h.thickness), top: topY) else { return nil }
        return model(mesh, material(h.surface))
    }

    private func deck(_ d: DeckObj) -> Entity {
        let e = Entity()
        let outline = PathMath.tessellate(d.points, closed: true)
        let surface = d.height
        if let m = Mesh.prism(outline, bottom: surface - d.boards.thickness, top: surface) { e.addChild(model(m, material(d.boards.material))) }
        let below = surface - d.boards.thickness
        if d.skirt.enabled, below > 0.05, let m = Mesh.prism(outline, bottom: 0, top: below) {
            e.addChild(model(m, material(d.skirt.material)))
        } else {
            for p in outline {
                let post = model(.generateBox(size: SIMD3(Float(d.framing.postSize), Float(max(0.05, below)), Float(d.framing.postSize))), material(d.framing.material))
                post.position = SIMD3(Float(p.x), Float(below / 2), Float(-p.y))
                e.addChild(post)
            }
        }
        if d.railing.enabled {
            let mat = material(d.railing.color, roughness: 0.6)
            for (i, a) in outline.enumerated() {
                if d.railing.skipEdges.contains(i) { continue }
                let b = outline[(i + 1) % outline.count]
                e.addChild(beam(a, b, y: surface + d.railing.height, width: 0.09, height: 0.05, mat))
                e.addChild(beam(a, b, y: surface + 0.1, width: 0.05, height: 0.05, mat))
                for p in posts(a, b, spacing: 1.8) {
                    let post = model(.generateBox(size: SIMD3(0.09, Float(d.railing.height), 0.09)), mat)
                    post.position = SIMD3(Float(p.x), Float(surface + d.railing.height / 2), Float(-p.y))
                    e.addChild(post)
                }
            }
        }
        return e
    }

    private func planter(_ p: PlanterObj) -> Entity {
        let e = Entity()
        let outline = PathMath.tessellate(p.points, closed: true)
        if let m = Mesh.prism(outline, bottom: min(0, p.height), top: max(0, p.height)) { e.addChild(model(m, material(p.wall))) }
        let inner = Mesh.inset(outline, by: p.wallThickness)
        let fillTop = p.height - p.fillDepth
        if let m = Mesh.prism(inner, bottom: fillTop - 0.02, top: fillTop + 0.005) {
            let fill = model(m, material(p.fill))
            fill.position.y = 0.01
            e.addChild(fill)
        }
        return e
    }

    private func custom(_ c: CustomObj) -> Entity? {
        let outline = PathMath.tessellate(c.points, closed: true)
        guard let mesh = Mesh.prism(outline, bottom: c.elevation, top: c.elevation + c.height) else { return nil }
        let e = model(mesh, material(c.material))
        if c.fire == true { e.addChild(fireGlow(at: Polygon.centroid(outline), y: c.elevation + c.height, size: 0.4)) }
        return e
    }

    private func pergola(_ g: PergolaObj) -> Entity {
        let e = Entity()
        let wood = material(g.material)
        let outline = PathMath.tessellate(g.points, closed: true)
        let base = g.baseElevation
        for p in outline {
            let post = model(.generateBox(size: SIMD3(Float(g.posts.size), Float(g.height), Float(g.posts.size))), wood)
            post.position = SIMD3(Float(p.x), Float(base + g.height / 2), Float(-p.y))
            e.addChild(post)
        }
        let beamY = base + g.height + g.beams.depth / 2
        for (i, a) in outline.enumerated() {
            e.addChild(beam(a, outline[(i + 1) % outline.count], y: beamY, width: g.beams.width * (g.beams.double ? 3 : 1), height: g.beams.depth, wood))
        }
        // Rafters across the outline's bounding box in the rafter direction, clipped to the box.
        if let box = Rect2(outline) {
            let a = (g.angle + 90) * .pi / 180
            let d = Vec2(cos(a), sin(a)), n = Vec2(-d.y, d.x)
            let c = box.center
            let half = hypot(box.width, box.height) / 2
            var t = -half
            let y = base + g.height + g.beams.depth + g.rafters.depth / 2
            while t <= half {
                let o = Vec2(c.x + n.x * t, c.y + n.y * t)
                if let seg = clipToPolygon(Vec2(o.x - d.x * half, o.y - d.y * half), Vec2(o.x + d.x * half, o.y + d.y * half), outline, extend: g.rafters.overhang) {
                    e.addChild(beam(seg.0, seg.1, y: y, width: g.rafters.width, height: g.rafters.depth, wood))
                }
                t += max(0.15, g.rafters.spacing)
            }
        }
        return e
    }

    private func wall(_ w: WallObj) -> Entity {
        let e = Entity()
        let pts = PathMath.tessellate(w.points, closed: w.closed)
        let segs = w.closed ? pts.count : pts.count - 1
        guard segs > 0 else { return e }
        let base = w.elevationMode == .absolute ? w.baseElevation : 0
        let mat: PhysicallyBasedMaterial = switch w.kind {
        case .fence, .railing: material(w.fence.color, roughness: 0.8)
        case .hedge: material("#2e5a28", roughness: 0.95)
        default: material(w.material)
        }
        for i in 0..<segs {
            let a = pts[i], b = pts[(i + 1) % pts.count]
            switch w.kind {
            case .fence, .railing:
                // Posts, rails and a board panel.
                e.addChild(beam(a, b, y: base + w.height / 2, width: 0.03, height: w.height * 0.92, mat))
                e.addChild(beam(a, b, y: base + w.height - 0.04, width: 0.07, height: 0.08, mat))
                for p in posts(a, b, spacing: w.fence.postSpacing) {
                    let post = model(.generateBox(size: SIMD3(Float(w.fence.postSize), Float(w.height + 0.05), Float(w.fence.postSize))), mat)
                    post.position = SIMD3(Float(p.x), Float(base + (w.height + 0.05) / 2), Float(-p.y))
                    e.addChild(post)
                }
            default:
                let len = hypot(b.x - a.x, b.y - a.y) + (w.kind == .hedge ? 0 : w.thickness)
                let box = model(.generateBox(size: SIMD3(Float(len), Float(w.height), Float(w.thickness)), cornerRadius: w.kind == .hedge ? Float(w.thickness / 3) : 0), mat)
                place(box, a, b, y: base + w.height / 2)
                e.addChild(box)
                if w.cap.enabled {
                    let capMesh = MeshResource.generateBox(size: SIMD3(Float(len + 2 * w.cap.overhang), Float(w.cap.height), Float(w.thickness + 2 * w.cap.overhang)))
                    let cap = model(capMesh, material(w.cap.material))
                    place(cap, a, b, y: base + w.height + w.cap.height / 2)
                    e.addChild(cap)
                }
            }
        }
        return e
    }

    private func stairs(_ s: StairsObj) -> Entity {
        let e = Entity()
        let d = Vec2(cos(s.rotation), sin(s.rotation))
        let mat = material(s.material)
        for i in 0..<max(1, s.steps) {
            let top = s.topElevation - Double(i) * s.riser
            guard top > 0.005 else { break }
            let mid = Double(i) * s.tread + s.tread / 2
            let c = Vec2(s.x + d.x * mid, s.y + d.y * mid)
            let step = model(.generateBox(size: SIMD3(Float(s.tread), Float(top), Float(s.width))), mat)
            step.position = SIMD3(Float(c.x), Float(top / 2), Float(-c.y))
            step.orientation = simd_quatf(angle: Float(s.rotation), axis: [0, 1, 0])
            e.addChild(step)
        }
        return e
    }

    private func kitchen(_ k: KitchenObj) -> Entity {
        let e = Entity()
        let line = PathMath.tessellate(k.points, closed: false)
        guard line.count > 1 else { return e }
        let sign: Double = k.side == "left" ? 1 : -1
        for i in 0..<(line.count - 1) {
            let a = line[i], b = line[i + 1]
            let l = max(1e-9, hypot(b.x - a.x, b.y - a.y))
            let n = Vec2(-(b.y - a.y) / l * sign, (b.x - a.x) / l * sign)
            let off = Vec2(n.x * k.depth / 2, n.y * k.depth / 2)
            let a2 = Vec2(a.x + off.x, a.y + off.y), b2 = Vec2(b.x + off.x, b.y + off.y)
            let base = model(.generateBox(size: SIMD3(Float(l), Float(k.height - k.counterThickness), Float(k.depth))), material(k.base))
            place(base, a2, b2, y: k.baseElevation + (k.height - k.counterThickness) / 2)
            e.addChild(base)
            let top = model(.generateBox(size: SIMD3(Float(l + 2 * k.overhang), Float(k.counterThickness), Float(k.depth + 2 * k.overhang))), material(k.counter))
            place(top, a2, b2, y: k.baseElevation + k.height - k.counterThickness / 2)
            e.addChild(top)
        }
        return e
    }

    private func plant(_ p: PlantObj) -> Entity {
        let def = Catalog.shared.plant(p.species)
        let h = Float((def?.height ?? 1.5) * p.scale), s = Float((def?.spread ?? 1.5) * p.scale)
        let foliage = material(p.tint ?? def?.foliage ?? "#4c7535", roughness: 0.95)
        let e = Entity()
        e.position = SIMD3(Float(p.x), Float(p.elevation), Float(-p.y))
        let form = def?.form ?? ""
        let category = def?.category ?? ""
        if form.contains("palm") {
            let trunk = model(.generateCylinder(height: h * 0.85, radius: max(0.06, s * 0.04)), material(def?.bark ?? "#7d6a55"))
            trunk.position.y = h * 0.425
            let crown = model(.generateSphere(radius: 0.5), foliage)
            crown.scale = SIMD3(s, s * 0.35, s)
            crown.position.y = h * 0.88
            [trunk, crown].forEach { e.addChild($0) }
        } else if form.contains("conical") || form.contains("columnar") || category == "conifer" {
            let trunk = model(.generateCylinder(height: h * 0.15, radius: max(0.04, s * 0.05)), material(def?.bark ?? "#6b5a48"))
            trunk.position.y = h * 0.075
            let cone = model(.generateCone(height: h * 0.9, radius: s / 2), foliage)
            cone.position.y = h * 0.1 + h * 0.45
            [trunk, cone].forEach { e.addChild($0) }
        } else if category.contains("tree") {
            let trunkH = h * 0.4
            let trunk = model(.generateCylinder(height: trunkH, radius: max(0.05, s * 0.045)), material(def?.bark ?? "#6b5a48"))
            trunk.position.y = trunkH / 2
            let canopy = model(.generateSphere(radius: 0.5), foliage)
            canopy.scale = SIMD3(s, h * 0.7, s)
            canopy.position.y = h * 0.62
            [trunk, canopy].forEach { e.addChild($0) }
        } else {
            let bush = model(.generateSphere(radius: 0.5), foliage)
            bush.scale = SIMD3(s, max(0.05, h), s)
            bush.position.y = max(0.025, h / 2) * 0.9
            e.addChild(bush)
        }
        return e
    }

    private func item(_ i: ItemObj) -> Entity {
        let def = Catalog.shared.item(i.item)
        let size = (def?.size ?? [0.6, 0.6, 0.6]).map { Float($0 * i.scale) }
        let slot = def?.colorSlots?.first
        let color = slot.map { i.colors[$0.key] ?? $0.default } ?? "#8a8f98"
        let e = model(.generateBox(size: SIMD3(size[0], size[2], size[1]), cornerRadius: min(size[0], size[1], size[2]) * 0.08), material(color, roughness: 0.7))
        e.position = SIMD3(Float(i.x), Float(i.elevation) + size[2] / 2, Float(-i.y))
        e.orientation = simd_quatf(angle: Float(i.rotation), axis: [0, 1, 0])
        if def?.hasFire == true { e.addChild(fireGlow(at: Vec2(0, 0), y: Double(size[2] / 2), size: Double(min(size[0], size[1]) * 0.4), local: true)) }
        return e
    }

    // MARK: - Helpers

    private func fireGlow(at p: Vec2, y: Double, size: Double, local: Bool = false) -> Entity {
        var m = UnlitMaterial(color: NSColor(srgbRed: 1, green: 0.55, blue: 0.15, alpha: 1))
        m.blending = .transparent(opacity: 0.9)
        let e = ModelEntity(mesh: .generateCone(height: Float(size * 1.4), radius: Float(size / 2)), materials: [m])
        e.position = local ? SIMD3(0, Float(y + size * 0.7), 0) : SIMD3(Float(p.x), Float(y + size * 0.7), Float(-p.y))
        return e
    }

    /// A box from a to b (plan) centered at height y.
    private func beam(_ a: Vec2, _ b: Vec2, y: Double, width: Double, height: Double, _ mat: PhysicallyBasedMaterial) -> ModelEntity {
        let len = hypot(b.x - a.x, b.y - a.y)
        let e = model(.generateBox(size: SIMD3(Float(len), Float(height), Float(width))), mat)
        place(e, a, b, y: y)
        return e
    }

    /// Positions an entity whose local x axis should run from a to b (plan).
    private func place(_ e: Entity, _ a: Vec2, _ b: Vec2, y: Double) {
        e.position = SIMD3(Float((a.x + b.x) / 2), Float(y), Float(-(a.y + b.y) / 2))
        e.orientation = simd_quatf(angle: Float(atan2(b.y - a.y, b.x - a.x)), axis: [0, 1, 0])
    }

    private func posts(_ a: Vec2, _ b: Vec2, spacing: Double) -> [Vec2] {
        let len = hypot(b.x - a.x, b.y - a.y)
        let n = max(1, Int((len / max(0.3, spacing)).rounded(.up)))
        return (0...n).map { k in Vec2(a.x + (b.x - a.x) * Double(k) / Double(n), a.y + (b.y - a.y) * Double(k) / Double(n)) }
    }

    /// The part of segment a-b inside a polygon (first entry to last exit), extended by `extend` at both ends.
    private func clipToPolygon(_ a: Vec2, _ b: Vec2, _ poly: [Vec2], extend: Double) -> (Vec2, Vec2)? {
        var ts: [Double] = []
        let dx = b.x - a.x, dy = b.y - a.y
        for i in poly.indices {
            let p = poly[i], q = poly[(i + 1) % poly.count]
            let ex = q.x - p.x, ey = q.y - p.y
            let den = dx * ey - dy * ex
            guard abs(den) > 1e-12 else { continue }
            let t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / den
            let u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / den
            if t >= 0, t <= 1, u >= 0, u <= 1 { ts.append(t) }
        }
        guard let t0 = ts.min(), let t1 = ts.max(), t1 - t0 > 1e-6 else { return nil }
        let len = hypot(dx, dy)
        let e = extend / len
        let s0 = t0 - e, s1 = t1 + e
        return (Vec2(a.x + dx * s0, a.y + dy * s0), Vec2(a.x + dx * s1, a.y + dy * s1))
    }
}
