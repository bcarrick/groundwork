// The 3D view's camera: orbit around a target, pan, zoom, and animated moves between views.

import Foundation
import GroundworkCore
import simd

@MainActor
@Observable
final class OrbitCamera {
    var target = SIMD3<Float>(0, 1, 0)
    /// Angle around the vertical axis (radians; 0 looks north from the south).
    var yaw: Float = -0.55
    /// Angle above the horizon (radians).
    var pitch: Float = 0.55
    var distance: Float = 40
    var fov: Float = 50
    /// Bumped on every change so views can redraw.
    private(set) var revision = 0
    @ObservationIgnored private var animation: Timer?
    @ObservationIgnored private var framedProject: String?

    var eye: SIMD3<Float> {
        target + SIMD3(cos(pitch) * sin(yaw), sin(pitch), cos(pitch) * cos(yaw)) * distance
    }

    private func changed() { revision &+= 1 }

    /// Frames the whole site from the south-west, once per project (or when forced).
    func frame(_ p: Project, force: Bool = false) {
        guard force || framedProject != p.id else { return }
        framedProject = p.id
        let cam = Renderers.Camera.overview(p)
        set(eye: cam.eye, target: cam.target, fov: cam.fov)
    }

    func set(eye: SIMD3<Float>, target t: SIMD3<Float>, fov f: Float? = nil) {
        animation?.invalidate()
        target = t
        let d = eye - t
        distance = max(0.5, simd_length(d))
        pitch = asin(max(-0.999, min(0.999, d.y / distance)))
        yaw = atan2(d.x, d.z)
        if let f { fov = f }
        changed()
    }

    func orbit(dx: Float, dy: Float) {
        animation?.invalidate()
        yaw -= dx * 0.008
        pitch = max(-0.05, min(1.52, pitch + dy * 0.008))
        changed()
    }

    func pan(dx: Float, dy: Float) {
        animation?.invalidate()
        let k = distance * 0.0016
        let right = SIMD3<Float>(cos(yaw), 0, -sin(yaw))
        let forward = SIMD3<Float>(-sin(yaw), 0, -cos(yaw))
        target += (-right * dx + forward * dy) * k
        changed()
    }

    func zoom(_ factor: Float) {
        animation?.invalidate()
        distance = max(1, min(1500, distance * factor))
        changed()
    }

    /// Glides to a view (eased), like the web app's camera transitions.
    func animate(to eye: SIMD3<Float>, target t: SIMD3<Float>, fov f: Float, duration: Double = 0.9) {
        animation?.invalidate()
        let fromEye = self.eye, fromTarget = target, fromFov = fov
        let start = Date()
        animation = Timer.scheduledTimer(withTimeInterval: 1.0 / 60, repeats: true) { [weak self] timer in
            MainActor.assumeIsolated {
                guard let self else { timer.invalidate(); return }
                let k = Float(min(1, Date().timeIntervalSince(start) / duration))
                let e = k < 0.5 ? 2 * k * k : 1 - pow(-2 * k + 2, 2) / 2
                let anim = self.animation
                self.animation = nil
                self.set(eye: fromEye + (eye - fromEye) * e, target: fromTarget + (t - fromTarget) * e, fov: fromFov + (f - fromFov) * e)
                self.animation = anim
                if k >= 1 { timer.invalidate(); self.animation = nil }
            }
        }
    }

    var renderCamera: Renderers.Camera { Renderers.Camera(eye: eye, target: target, fov: fov) }
}
