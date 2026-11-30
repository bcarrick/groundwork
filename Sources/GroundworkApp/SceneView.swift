// The live 3D view: a RealityKit ARView (non-AR) with the orbit camera. Rebuilds the scene when
// the project changes; the sky follows time of day.

import AppKit
import GroundworkCore
import RealityKit
import SwiftUI

struct SceneView: View {
    let project: Project
    let selection: String?
    let camera: OrbitCamera

    var body: some View {
        // Reading the revision makes SwiftUI update the view when the camera moves.
        _ = camera.revision
        return SceneContainer(project: project, camera: camera)
            .onAppear { camera.frame(project) }
            .onChange(of: project.id) { camera.frame(project) }
    }
}

struct SceneContainer: NSViewRepresentable {
    let project: Project
    let camera: OrbitCamera

    func makeNSView(context: Context) -> GroundworkARView {
        let v = GroundworkARView(frame: .zero)
        v.camera = camera
        return v
    }

    func updateNSView(_ v: GroundworkARView, context: Context) {
        v.camera = camera
        v.show(project)
        v.applyCamera()
    }
}

/// ARView in non-AR mode with mouse, trackpad and scroll controls for the orbit camera.
final class GroundworkARView: ARView {
    var camera: OrbitCamera?
    private let builder = SceneBuilder()
    private var built: Project?
    private let world = AnchorEntity(world: .zero)
    private let cameraEntity = PerspectiveCamera()
    private var skyTask: Task<Void, Never>?
    private var lastSkyKey = ""

    required init(frame: CGRect) {
        super.init(frame: frame)
        scene.addAnchor(world)
        let camAnchor = AnchorEntity(world: .zero)
        camAnchor.addChild(cameraEntity)
        scene.addAnchor(camAnchor)
        cameraEntity.camera.far = 3000
        environment.background = .color(NSColor(srgbRed: 0.70, green: 0.82, blue: 0.94, alpha: 1))
        EditorRegistry.shared.views.add(self)
    }

    @MainActor required dynamic init?(coder: NSCoder) { fatalError("not used") }

    func show(_ project: Project) {
        guard built != project else { return }
        let skyKey = "\(project.env.time)|\(project.env.date)|\(project.env.realSun)|\(project.site.north)|\(project.site.lat ?? 0)"
        world.children.first { $0.name == "design" }?.removeFromParent()
        world.addChild(builder.build(project))
        built = project
        if skyKey != lastSkyKey {
            lastSkyKey = skyKey
            let state = builder.lighting
            let (zenith, horizon, _) = state.skyColors
            environment.background = .color(zenith.mixed(with: horizon, 0.55))
            skyTask?.cancel()
            skyTask = Task { @MainActor [weak self] in
                guard let self, let env = await self.builder.sky(for: state), !Task.isCancelled else { return }
                self.environment.lighting.resource = env
                self.environment.lighting.intensityExponent = state.skyExposure
                self.environment.background = .skybox(env)
            }
        }
    }

    func applyCamera() {
        guard let c = camera else { return }
        cameraEntity.camera.fieldOfViewInDegrees = c.fov
        cameraEntity.look(at: c.target, from: c.eye, relativeTo: nil)
    }

    // MARK: - Input

    private var dragButtonIsPan = false

    override func mouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        dragButtonIsPan = event.modifierFlags.contains(.option) || event.modifierFlags.contains(.shift)
    }

    override func mouseDragged(with event: NSEvent) {
        if dragButtonIsPan { camera?.pan(dx: Float(event.deltaX), dy: Float(-event.deltaY)) }
        else { camera?.orbit(dx: Float(event.deltaX), dy: Float(event.deltaY)) }
    }

    override func rightMouseDragged(with event: NSEvent) { camera?.pan(dx: Float(event.deltaX), dy: Float(-event.deltaY)) }
    override func otherMouseDragged(with event: NSEvent) { camera?.pan(dx: Float(event.deltaX), dy: Float(-event.deltaY)) }

    override func scrollWheel(with event: NSEvent) {
        if event.hasPreciseScrollingDeltas && !event.modifierFlags.contains(.command) {
            // Trackpad: two-finger scroll orbits; with Shift it pans.
            if event.modifierFlags.contains(.shift) { camera?.pan(dx: Float(event.scrollingDeltaX), dy: Float(event.scrollingDeltaY)) }
            else { camera?.orbit(dx: Float(-event.scrollingDeltaX), dy: Float(-event.scrollingDeltaY)) }
        } else {
            camera?.zoom(pow(1.0025, Float(-event.scrollingDeltaY) * (event.hasPreciseScrollingDeltas ? 1 : 12)))
        }
    }

    override func magnify(with event: NSEvent) { camera?.zoom(Float(1 - event.magnification)) }

    override func keyDown(with event: NSEvent) {
        switch event.charactersIgnoringModifiers {
        case "f": if let p = built { camera?.frame(p, force: true) }
        default: super.keyDown(with: event)
        }
    }

    /// The current frame as an image (for debug snapshots).
    func snapshotImage() async -> NSImage? {
        await withCheckedContinuation { cont in snapshot(saveToHDR: false) { cont.resume(returning: $0) } }
    }
}
