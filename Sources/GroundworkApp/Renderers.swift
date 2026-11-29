// Offscreen rendering of the plan and the 3D scene to images. Used by Claude's render tools and
// by debug snapshots.

import AppKit
import GroundworkCore
import Metal
import RealityKit

enum RenderError: Error { case noDevice, noTexture, renderFailed }

@MainActor
enum Renderers {
    /// Renders the 2D plan at 1x. Fits `fit` (or the site); with `ruler`, labels plan coordinates
    /// in project units along the bottom and left edges.
    static func plan(_ project: Project, size: CGSize, selection: String? = nil, fit: Rect2? = nil, ruler: Bool = false) -> NSImage? {
        let canvas = PlanCanvas(frame: CGRect(origin: .zero, size: size))
        canvas.update(project: project, selection: selection, tool: .select, fitRequest: 0)
        if let fit { canvas.fit(to: fit) }
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height), bitsPerSample: 8,
                                         samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
        rep.size = size
        canvas.cacheDisplay(in: canvas.bounds, to: rep)
        if ruler {
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
            drawRuler(project, canvas: canvas, size: size)
            NSGraphicsContext.restoreGraphicsState()
        }
        let img = NSImage(size: size)
        img.addRepresentation(rep)
        return img
    }

    private static func drawRuler(_ p: Project, canvas: PlanCanvas, size: CGSize) {
        let unit = p.units == .metric ? 1.0 : FT
        let step = p.units == .metric ? 5.0 : 10 * FT
        let u = p.units == .metric ? "m" : "ft"
        let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 12, weight: .semibold), .foregroundColor: NSColor.black]
        func label(_ text: String, at pt: CGPoint, centered: Bool) {
            let s = NSAttributedString(string: text, attributes: attrs)
            let w = s.size().width + 6
            let r = CGRect(x: centered ? pt.x - w / 2 : pt.x, y: pt.y, width: w, height: 16)
            NSColor.white.withAlphaComponent(0.9).setFill()
            r.fill()
            s.draw(at: CGPoint(x: r.minX + 3, y: r.minY + 1))
        }
        func num(_ m: Double) -> String {
            let v = ((m / unit) * 100).rounded() / 100
            return v == v.rounded() ? String(Int(v)) : String(v)
        }
        let lo = canvas.viewPoint(Vec2(0, 0))
        let minPlanX = -Double(lo.x) / Double(canvas.viewPoint(Vec2(1, 0)).x - lo.x)
        let pxPerM = Double(canvas.viewPoint(Vec2(1, 0)).x - lo.x)
        let maxPlanX = minPlanX + Double(size.width) / pxPerM
        let minPlanY = -Double(lo.y) / pxPerM
        let maxPlanY = minPlanY + Double(size.height) / pxPerM
        var x = (minPlanX / step).rounded(.up) * step
        while x <= maxPlanX { label(num(x), at: CGPoint(x: canvas.viewPoint(Vec2(x, 0)).x, y: 4), centered: true); x += step }
        var y = (minPlanY / step).rounded(.up) * step
        while y <= maxPlanY { label(num(y), at: CGPoint(x: 2, y: canvas.viewPoint(Vec2(0, y)).y - 8), centered: false); y += step }
        let note = NSAttributedString(string: "North is up. Edge labels = x (bottom) and y (left) in \(u). Origin = site center.",
                                      attributes: [.font: NSFont.systemFont(ofSize: 13, weight: .semibold), .foregroundColor: NSColor.black])
        let r = CGRect(x: 8, y: size.height - 30, width: note.size().width + 12, height: 22)
        NSColor.white.withAlphaComponent(0.85).setFill()
        r.fill()
        note.draw(at: CGPoint(x: r.minX + 6, y: r.minY + 3))
    }

    /// Camera presets for 3D renders.
    struct Camera {
        var eye: SIMD3<Float>
        var target: SIMD3<Float>
        var fov: Float = 50

        /// A three-quarter view over the whole site from the south-west.
        static func overview(_ p: Project) -> Camera {
            let s = p.site
            let c = SIMD3<Float>(Float(s.x + s.width / 2), 0, Float(-(s.y + s.depth / 2)))
            let d = Float(max(s.width, s.depth))
            return Camera(eye: c + SIMD3(-0.55 * d, 0.62 * d, 0.85 * d), target: c + SIMD3(0, -1, 0))
        }
    }

    /// Renders the 3D scene with RealityKit's offscreen renderer.
    static func scene(_ project: Project, size: CGSize, camera: Camera? = nil) async throws -> NSImage {
        guard let device = MTLCreateSystemDefaultDevice() else { throw RenderError.noDevice }
        let builder = SceneBuilder()
        let renderer = try RealityRenderer()

        let world = Entity()
        let sun = DirectionalLight()
        sun.light.intensity = 3200
        sun.shadow = DirectionalLightComponent.Shadow(maximumDistance: 120, depthBias: 3)
        sun.look(at: .zero, from: SIMD3(-30, 45, 25), relativeTo: nil)
        world.addChild(sun)
        let design = builder.build(project)
        world.addChild(design)
        if let env = await builder.skyEnvironment() {
            world.components.set(ImageBasedLightComponent(source: .single(env), intensityExponent: 0.4))
            func receive(_ e: Entity) {
                if e is ModelEntity { e.components.set(ImageBasedLightReceiverComponent(imageBasedLight: world)) }
                e.children.forEach(receive)
            }
            receive(design)
            renderer.lighting.resource = env
            renderer.lighting.intensityExponent = 0.4
        }
        renderer.entities.append(world)
        renderer.cameraSettings.colorBackground = .color(NSColor(srgbRed: 0.70, green: 0.82, blue: 0.94, alpha: 1).cgColor)

        let cam = camera ?? .overview(project)
        let camEntity = PerspectiveCamera()
        camEntity.camera.fieldOfViewInDegrees = cam.fov
        camEntity.camera.far = 2000
        camEntity.look(at: cam.target, from: cam.eye, relativeTo: nil)
        renderer.entities.append(camEntity)
        renderer.activeCamera = camEntity

        let desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm_srgb, width: Int(size.width), height: Int(size.height), mipmapped: false)
        desc.usage = [.renderTarget, .shaderRead]
        desc.storageMode = .shared
        guard let texture = device.makeTexture(descriptor: desc) else { throw RenderError.noTexture }

        let output = try RealityRenderer.CameraOutput(.singleProjection(colorTexture: texture))
        // A few frames so materials, lighting and shadows settle.
        for _ in 0..<3 {
            try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
                do {
                    try renderer.updateAndRender(deltaTime: 1.0 / 60, cameraOutput: output, whenScheduled: { _ in }, onComplete: { _ in cont.resume() })
                } catch {
                    cont.resume(throwing: error)
                }
            }
        }
        return try image(from: texture)
    }

    private static func image(from texture: MTLTexture) throws -> NSImage {
        let w = texture.width, h = texture.height
        var bytes = [UInt8](repeating: 0, count: w * h * 4)
        texture.getBytes(&bytes, bytesPerRow: w * 4, from: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0)
        guard let ctx = CGContext(data: &bytes, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
              let cg = ctx.makeImage() else { throw RenderError.renderFailed }
        return NSImage(cgImage: cg, size: CGSize(width: w, height: h))
    }

    static func png(_ image: NSImage) -> Data? {
        guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) else { return nil }
        return rep.representation(using: .png, properties: [:])
    }

    static func jpeg(_ image: NSImage, quality: Double = 0.85) -> Data? {
        guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) else { return nil }
        return rep.representation(using: .jpeg, properties: [.compressionFactor: quality])
    }
}

/// Debug: with GROUNDWORK_DEBUG_SNAPSHOT_DIR set, each opened document writes plan.png and
/// scene.png there a few seconds after opening.
@MainActor
enum DebugSnapshots {
    static var directory: URL? {
        ProcessInfo.processInfo.environment["GROUNDWORK_DEBUG_SNAPSHOT_DIR"].map { URL(fileURLWithPath: $0) }
    }

    static func write(_ project: Project) async {
        guard let dir = directory else { return }
        try? await Task.sleep(for: .seconds(2))
        if let img = Renderers.plan(project, size: CGSize(width: 1200, height: 900)), let data = Renderers.png(img) {
            try? data.write(to: dir.appendingPathComponent("plan.png"))
        }
        if let view = NSApp.windows.first(where: { $0.isVisible && $0.contentView != nil })?.contentView,
           let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
            view.cacheDisplay(in: view.bounds, to: rep)
            try? rep.representation(using: .png, properties: [:])?.write(to: dir.appendingPathComponent("window.png"))
        }
        do {
            let img = try await Renderers.scene(project, size: CGSize(width: 1280, height: 800))
            try Renderers.png(img)?.write(to: dir.appendingPathComponent("scene.png"))
        } catch {
            try? "scene render failed: \(error)".write(to: dir.appendingPathComponent("scene-error.txt"), atomically: true, encoding: .utf8)
        }
    }
}
