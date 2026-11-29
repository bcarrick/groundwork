// The 3D view. Rebuilds the scene whenever the project changes.

import GroundworkCore
import RealityKit
import SwiftUI

struct SceneView: View {
    let project: Project
    let selection: String?
    @State private var builder = SceneBuilder()
    @State private var built: Project?

    var body: some View {
        RealityView { content in
            let world = Entity()
            world.name = "world"
            content.add(world)

            let sun = DirectionalLight()
            sun.light.intensity = 3200
            sun.shadow = DirectionalLightComponent.Shadow(maximumDistance: 120, depthBias: 3)
            sun.look(at: .zero, from: SIMD3(-30, 45, 25), relativeTo: nil)
            world.addChild(sun)

            if let env = await builder.skyEnvironment() {
                world.components.set(ImageBasedLightComponent(source: .single(env), intensityExponent: 0.4))
                world.components.set(ImageBasedLightReceiverComponent(imageBasedLight: world))
                content.environment = .skybox(env)
            }
            rebuild(world)
        } update: { content in
            guard let world = content.entities.first(where: { $0.name == "world" }) else { return }
            if built != project { rebuild(world) }
        }
        .realityViewCameraControls(.orbit)
    }

    private func rebuild(_ world: Entity) {
        world.children.first { $0.name == "design" }?.removeFromParent()
        let design = builder.build(project)
        // Every model receives the sky lighting.
        func receive(_ e: Entity) {
            if e is ModelEntity { e.components.set(ImageBasedLightReceiverComponent(imageBasedLight: world)) }
            e.children.forEach(receive)
        }
        receive(design)
        world.addChild(design)
        DispatchQueue.main.async { built = project }
    }
}
