// A loaded scene for offscreen rendering: build once, then render many frames with a moving
// camera (photos, video) and optional relighting for a different time of day.

import AppKit
import GroundworkCore
import Metal
import RealityKit

@MainActor
final class OffscreenScene {
    let builder = SceneBuilder()
    let renderer: RealityRenderer
    let size: CGSize
    private let world = Entity()
    private var design: Entity
    private let camEntity = PerspectiveCamera()
    private let texture: MTLTexture
    private let output: RealityRenderer.CameraOutput
    private var project: Project
    private var skyKey = ""

    init(_ project: Project, size: CGSize) async throws {
        guard let device = MTLCreateSystemDefaultDevice() else { throw RenderError.noDevice }
        self.project = project
        self.size = size
        renderer = try RealityRenderer()
        design = builder.build(project)
        world.addChild(design)
        renderer.entities.append(world)
        camEntity.camera.far = 3000
        renderer.entities.append(camEntity)
        renderer.activeCamera = camEntity
        let desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm_srgb, width: Int(size.width), height: Int(size.height), mipmapped: false)
        desc.usage = [.renderTarget, .shaderRead]
        desc.storageMode = .shared
        guard let t = device.makeTexture(descriptor: desc) else { throw RenderError.noTexture }
        texture = t
        output = try RealityRenderer.CameraOutput(.singleProjection(colorTexture: t))
        await applySky()
    }

    private func applySky() async {
        let state = builder.lighting
        let key = "\(state.timeKey)|\(Int(state.sunElevationDeg))"
        guard key != skyKey else { return }
        skyKey = key
        let (zenith, horizon, _) = state.skyColors
        renderer.cameraSettings.colorBackground = .color(zenith.mixed(with: horizon, 0.55).cgColor)
        guard let env = await builder.sky(for: state) else { return }
        world.components.set(ImageBasedLightComponent(source: .single(env), intensityExponent: state.skyExposure))
        func receive(_ e: Entity) {
            if e is ModelEntity { e.components.set(ImageBasedLightReceiverComponent(imageBasedLight: world)) }
            e.children.forEach(receive)
        }
        receive(world)
        renderer.lighting.resource = env
        renderer.lighting.intensityExponent = state.skyExposure
    }

    /// Changes the time of day (sun, sky, night lights) without rebuilding the design.
    func setTime(_ hour: Double) async {
        guard abs(hour - project.env.time) > 0.01 else { return }
        project.env.time = hour
        design.children.first { $0.name == "lights" }?.removeFromParent()
        design.addChild(builder.relight(project))
        await applySky()
    }

    func setCamera(_ c: Renderers.Camera) {
        camEntity.camera.fieldOfViewInDegrees = c.fov
        camEntity.look(at: c.target, from: c.eye, relativeTo: nil)
    }

    /// Renders a frame. `settle` extra frames let materials and shadows finish loading.
    func render(settle: Int = 1) async throws -> CGImage {
        for _ in 0..<max(1, settle) {
            try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
                do {
                    try renderer.updateAndRender(deltaTime: 1.0 / 60, cameraOutput: output, whenScheduled: { _ in }, onComplete: { _ in cont.resume() })
                } catch { cont.resume(throwing: error) }
            }
        }
        return try Renderers.cgImage(from: texture)
    }
}
