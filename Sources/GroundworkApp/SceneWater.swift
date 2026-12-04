import AppKit
import GroundworkCore
import RealityKit

/// Clip intersecting grid triangles while preserving the original height and UVs at the cut.
struct WaterCutouts {
    private let features: [(ring: [Vec2], bounds: Rect2)]
    var isEmpty: Bool { features.isEmpty }

    init(_ project: Project) {
        features = project.objects.compactMap { object in
            guard !object.isHidden, case .hardscape(let basin) = object, basin.water != nil else { return nil }
            let ring = Mesh.ccw(PathMath.tessellate(basin.points, closed: true))
            guard ring.count >= 3, let bounds = Rect2(ring) else { return nil }
            return (ring, bounds)
        }
    }

    func rings(over bounds: Rect2) -> [[Vec2]] {
        features.filter {
            $0.bounds.minX <= bounds.maxX && $0.bounds.maxX >= bounds.minX &&
            $0.bounds.minY <= bounds.maxY && $0.bounds.maxY >= bounds.minY
        }.map(\.ring)
    }

    func subtract(from shape: Shape2D) -> [Shape2D] {
        guard let bounds = Rect2(shape.outer) else { return [] }
        let cuts = rings(over: bounds)
        return cuts.isEmpty ? [shape] : Polygon.group(PolygonBoolean.difference([shape.outer] + shape.holes, cuts))
    }

    func appendTriangle(_ a: UInt32, _ b: UInt32, _ c: UInt32, cuts: [[Vec2]], to mesh: inout MeshData) {
        let ids = [Int(a), Int(b), Int(c)]
        let positions = ids.map { mesh.positions[$0] }
        let plan = positions.map { Vec2(Double($0.x), Double(-$0.z)) }
        let shapes = Polygon.group(PolygonBoolean.difference([plan], cuts))
        let x = plan[0], y = plan[1], z = plan[2]
        let det = (y.x - x.x) * (z.y - x.y) - (z.x - x.x) * (y.y - x.y)
        guard abs(det) > 1e-10 else { return }
        let normals = ids.map { mesh.normals[$0] }
        let uvs = ids.map { mesh.uvs[$0] }
        for shape in shapes {
            let triangles = Polygon.triangulate(shape)
            let base = UInt32(mesh.positions.count)
            for p in triangles.points {
                let v = Float(((p.x - x.x) * (z.y - x.y) - (z.x - x.x) * (p.y - x.y)) / det)
                let w = Float(((y.x - x.x) * (p.y - x.y) - (p.x - x.x) * (y.y - x.y)) / det)
                let u = 1 - v - w
                mesh.positions.append(positions[0] * u + positions[1] * v + positions[2] * w)
                mesh.normals.append(simd_normalize(normals[0] * u + normals[1] * v + normals[2] * w))
                mesh.uvs.append(uvs[0] * u + uvs[1] * v + uvs[2] * w)
            }
            mesh.indices += triangles.indices.map { base + UInt32($0) }
        }
    }
}

extension SceneBuilder {
    func waterBasin(_ basin: HardscapeObj, water: WaterFeature) -> Entity {
        let root = Entity()
        let ring = Mesh.ccw(PathMath.tessellate(basin.points, closed: true))
        guard ring.count > 2 else { return root }
        let rim = site.hardscapeTop(basin)
        let surface = rim - (water.spilloverEdge == nil ? 0.10 : 0.025)
        let floor = surface - max(0.12, water.depth)
        let terrain = site.terrain
        let width = basin.coping.enabled ? max(0.09, basin.coping.width) : 0.09
        let inside = Offset.polygon(ring, by: -width)
        let liner = material(basin.surface)
        let inner = inside.isEmpty ? ring : inside.max { Polygon.area($0) < Polygon.area($1) } ?? ring
        if let mesh = Mesh.slab([Mesh.shape(inner)], top: { _, _ in floor }, bottom: nil) {
            root.addChild(model(mesh, liner))
        }
        let wall = Mesh.band(ring, inner: width)
        if let mesh = Mesh.slab(wall, top: { _, _ in rim }, bottom: { x, y in min(floor, terrain.heightAt(x, y) - 0.08) }, maxEdge: 0.5) {
            root.addChild(model(mesh, liner))
        }
        if basin.coping.enabled, let lip = Mesh.slab(wall, top: { _, _ in rim + 0.045 }, bottom: { _, _ in rim }) {
            root.addChild(model(lip, material(basin.coping.material)))
        }
        let waterMat = rippledWater(water.color)
        if let mesh = Mesh.slab([Mesh.shape(inner)], top: { _, _ in surface }, bottom: nil) {
            root.addChild(model(mesh, waterMat, shadows: false))
        }
        if let edge = water.spilloverEdge, let span = straightWaterEdge(basin, edge) {
            let drop = min(0.75, max(0.25, rim - terrain.heightAt(span.center.x, span.center.y) + 0.15))
            let spill = ModelEntity(mesh: Mesh.box([Float(span.width), Float(drop), 0.025]), materials: [waterMat])
            place(spill, span.a, span.b, y: rim + 0.025 - drop / 2)
            root.addChild(spill)
        }
        if let edge = water.entryEdge, let span = straightWaterEdge(basin, edge) {
            let outline = PreparedShape(points: basin.points).outer
            let ccw = Polygon.signedArea(basin.points.map(\.vec)) > 0
            let sign = ccw ? 1.0 : -1.0
            let normal = Vec2(-(span.b.y - span.a.y) / span.width * sign, (span.b.x - span.a.x) / span.width * sign)
            let count = min(5, max(1, Int((water.depth / 0.22).rounded(.down))))
            for step in 0..<count {
                let start = width + Double(step) * 0.28
                let end = start + 0.29
                func at(_ p: Vec2, _ d: Double) -> Vec2 { Vec2(p.x + normal.x * d, p.y + normal.y * d) }
                let stair = Mesh.ccw([at(span.a, start), at(span.b, start), at(span.b, end), at(span.a, end)])
                let top = rim - 0.20 - Double(step) * 0.22
                let clip = Polygon.group(PolygonBoolean.intersection([Mesh.ccw(outline)], [stair]))
                if top > floor, let mesh = Mesh.slab(clip, top: { _, _ in top }, bottom: { _, _ in floor }) {
                    root.addChild(model(mesh, liner))
                }
            }
        }
        let candidate = Polygon.centroid(inner)
        guard Polygon.contains(inner, candidate) else { return root }
        if water.light && lighting.night > 0.15 {
            let light = PointLight()
            light.light.color = NSColor(hex: "#73d8ff")
            light.light.intensity = 310
            light.light.attenuationRadius = 4
            light.position = Mesh.p3(candidate, surface + 0.10)
            root.addChild(light)
        }
        if water.fountain {
            var jets = MeshData()
            for i in 0..<8 {
                let angle = Double(i) * .pi / 4
                for j in 0..<15 {
                    let t = Double(j) / 15
                    let r = 0.50 * t
                    let point = Vec2(candidate.x + cos(angle) * r, candidate.y + sin(angle) * r)
                    guard Polygon.contains(inner, point) else { continue }
                    jets.addBox(center: Mesh.p3(point, surface + 0.07 + 1.7 * t * (1 - t)), size: [0.025, 0.035, 0.025])
                }
            }
            if let mesh = jets.resource() { root.addChild(model(mesh, waterMat, shadows: false)) }
        }
        return root
    }

    private func straightWaterEdge(_ basin: HardscapeObj, _ i: Int) -> (a: Vec2, b: Vec2, center: Vec2, width: Double)? {
        guard basin.points.indices.contains(i), abs(basin.points[i].b ?? 0) < 0.001 else { return nil }
        let a = basin.points[i].vec, b = basin.points[(i + 1) % basin.points.count].vec
        let len = hypot(b.x - a.x, b.y - a.y)
        guard len > 0.35 else { return nil }
        let fraction = min(0.40, 0.9 / len)
        let center = Vec2((a.x + b.x) / 2, (a.y + b.y) / 2)
        let dx = (b.x - a.x) * fraction, dy = (b.y - a.y) * fraction
        return (Vec2(center.x - dx, center.y - dy), Vec2(center.x + dx, center.y + dy), center, len * 2 * fraction)
    }

    private static let waterNormals: TextureResource? = {
        let size = 128
        var bytes: [UInt8] = []
        for y in 0..<size {
            for x in 0..<size {
                let u = 2 * Double.pi * Double(x) / Double(size)
                let v = 2 * Double.pi * Double(y) / Double(size)
                let a = 0.068 * cos(3 * u + 2 * v + sin(v)) + 0.031 * cos(5 * u - v) + 0.022 * sin(6 * v + 2 * u)
                let b = 0.048 * cos(u + 3 * v + cos(u)) - 0.053 * cos(2 * u - 5 * v) + 0.031 * sin(5 * u + 3 * v)
                let n = simd_normalize(SIMD3(a, b, 1))
                bytes += [UInt8((n.x * 0.5 + 0.5) * 255), UInt8((n.y * 0.5 + 0.5) * 255), UInt8((n.z * 0.5 + 0.5) * 255), 255]
            }
        }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: size, height: size, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: size * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return nil }
        return try? TextureResource.generate(from: image, options: .init(semantic: .normal, mipmapsMode: .allocateAndGenerateAll))
    }()

    private func rippledWater(_ color: String) -> PhysicallyBasedMaterial {
        var m = material(color, roughness: 0.16, metallic: 0.1)
        m.clearcoat = 0.85
        if let normal = Self.waterNormals { m.normal = .init(texture: .init(normal, sampler: Self.repeatSampler)) }
        m.textureCoordinateTransform = .init(offset: .zero, scale: [0.55, 0.55], rotation: 0.2)
        m.blending = .transparent(opacity: .init(floatLiteral: 0.80))
        return m
    }
}
