// The 3D view. Rebuilds the scene whenever the project changes; the sky follows time of day.

import GroundworkCore
import RealityKit
import SwiftUI

struct SceneView: View {
    let project: Project
    let selection: String?
    @State private var builder = SceneBuilder()
    @State private var built: Project?
    @State private var sky: EnvironmentResource?
    @State private var skyExposure: Float = 0.4
    @State private var appliedSky: ObjectIdentifier?

    var body: some View {
        RealityView { content in
            let world = Entity()
            world.name = "world"
            content.add(world)
            rebuild(world)
            if let env = await builder.sky(for: builder.lighting) {
                apply(env, exposure: builder.lighting.skyExposure, world: world, content: &content)
            }
        } update: { content in
            guard let world = content.entities.first(where: { $0.name == "world" }) else { return }
            if built != project { rebuild(world) }
            if let sky, appliedSky != ObjectIdentifier(sky) { apply(sky, exposure: skyExposure, world: world, content: &content) }
        }
        .realityViewCameraControls(.orbit)
    }

    private func apply(_ env: EnvironmentResource, exposure: Float, world: Entity, content: inout RealityViewCameraContent) {
        world.components.set(ImageBasedLightComponent(source: .single(env), intensityExponent: exposure))
        world.components.set(ImageBasedLightReceiverComponent(imageBasedLight: world))
        content.environment = .skybox(env)
        DispatchQueue.main.async { appliedSky = ObjectIdentifier(env) }
    }

    private func rebuild(_ world: Entity) {
        world.children.first { $0.name == "design" }?.removeFromParent()
        let skyChanged = built?.env != project.env || built?.site.north != project.site.north || built?.site.lat != project.site.lat
        let design = builder.build(project)
        // Every model receives the sky lighting.
        func receive(_ e: Entity) {
            if e is ModelEntity { e.components.set(ImageBasedLightReceiverComponent(imageBasedLight: world)) }
            e.children.forEach(receive)
        }
        receive(design)
        world.addChild(design)
        let p = project
        let state = builder.lighting
        DispatchQueue.main.async { built = p }
        if skyChanged, built != nil {
            Task { @MainActor in
                if let env = await builder.sky(for: state) { skyExposure = state.skyExposure; sky = env }
            }
        }
    }
}
