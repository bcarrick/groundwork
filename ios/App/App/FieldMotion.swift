import Capacitor
import CoreMotion

class FieldViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(FieldMotion())
    }
}

@objc(FieldMotion)
class FieldMotion: CAPPlugin, CAPBridgedPlugin {
    let identifier = "FieldMotion"
    let jsName = "FieldMotion"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]
    private let motion = CMMotionManager()

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.motion.isDeviceMotionAvailable else {
                call.unavailable("This device has no motion sensor.")
                return
            }
            let supported = CMMotionManager.availableAttitudeReferenceFrames()
            let frame: CMAttitudeReferenceFrame
            let reference: String?
            if supported.contains(.xTrueNorthZVertical) {
                frame = .xTrueNorthZVertical
                reference = "true"
            } else if supported.contains(.xMagneticNorthZVertical) {
                frame = .xMagneticNorthZVertical
                reference = "magnetic"
            } else {
                frame = .xArbitraryZVertical
                reference = nil
            }
            self.motion.deviceMotionUpdateInterval = 0.12
            self.motion.startDeviceMotionUpdates(using: frame, to: .main) { [weak self] reading, _ in
                guard let self, let reading else { return }
                let matrix = reading.attitude.rotationMatrix
                // Core Motion converts reference axes to device axes. Invert the matrix and
                // project the back camera's -Z axis into north, west and up.
                let north = -matrix.m31
                let east = matrix.m32
                let vertical = min(1.0, max(-1.0, matrix.m33))
                let degrees = 180 / Double.pi
                var pose: JSObject = ["lookDown": asin(vertical) * degrees]
                if let reference, reading.magneticField.accuracy != .uncalibrated, hypot(north, east) > 0.08 {
                    pose["heading"] = (atan2(east, north) * degrees + 360).truncatingRemainder(dividingBy: 360)
                    pose["reference"] = reference
                }
                self.notifyListeners("pose", data: pose)
            }
            call.resolve()
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.motion.stopDeviceMotionUpdates()
            call.resolve()
        }
    }
}
