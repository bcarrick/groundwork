// 3D views of the property for the visit package, landscape first: wide views of the lot and its trees,
// then the yard from above, then the house.
//
// - Google Photorealistic 3D Tiles: rendered by the Google 3D views page (apps/field/google3d.html, the
//   same three.js code as Studio's Property Capture), which this app bundles in Google3D/ and loads in a
//   WKWebView. The Google Maps key comes from Landscape Logics' mapsKey function per capture (signed in only), never saved.
// - Apple Maps 3D Flyover: MapKit snapshots with realistic elevation, as on the Mac. Free, no key.
//
// Both write JPEGs to the visit's 3d-orbit/ folder and are listed in the visit's views3d.

import Foundation
import MapKit
import SwiftUI
import UIKit
import WebKit

struct View3D: Codable, Equatable, Identifiable {
    var id: String { file }
    var file: String
    /// landscape, yard, yard-low or house.
    var ring: String
    var description: String
    var headingDeg: Double
    var lookDownDeg: Double
    var fovDeg: Double?
    var distanceM: Double
    /// Meters from the house center (the package origin): x east, y north, z above the ground.
    var camera: [Double]
    var key: Bool
    var attribution: String?
}

/// One capture from one source. A new capture from the same source replaces it.
struct Views3DSet: Codable, Equatable {
    var source: String
    var captured: Double
    var views: [View3D]
    var sources: [String]
    var notes: [String]
}

enum Field3D {
    static let googleSource = "Google Photorealistic 3D Tiles"
    static let appleSource = "Apple Maps 3D Flyover"
    static let ringOrder = ["landscape", "yard", "yard-low", "house"]

    /// The bundled Google 3D views page, when this build has it (npm run build:native puts it there).
    static var googlePageURL: URL? {
        Bundle.main.url(forResource: "google3d", withExtension: "html", subdirectory: "Google3D")
    }

    /// The package origin and the house outline and lot line in meters from it.
    static func framing(visit: Visit, pack: JobPack?) -> (origin: Position, footprint: [[Double]]?, parcel: [[Double]]?) {
        let origin = FieldExport.exportOrigin(visit: visit, pack: pack)
        func local(_ p: Position) -> [Double] {
            let xy = FieldGeo.projectPoint(origin: origin, point: p)
            return [(xy.x * 10).rounded() / 10, (xy.y * 10).rounded() / 10]
        }
        let footprint = FieldGeo.buildingsOnSite(visit, pack).first.map { $0.points.map(local) }
        let parcel = visit.parcel?.rings.first.map { FieldGeo.openRing($0).map(local) }
        return (origin, footprint, parcel)
    }

    /// Where to aim and how far out to stand so the lot fills the frame (orbit3DFraming in Studio).
    static func aim(footprint: [[Double]]?, parcel: [[Double]]?) -> (target: [Double], radius: Double) {
        let lot = (parcel?.count ?? 0) > 2 ? parcel : nil
        guard let pts = lot ?? ((footprint?.count ?? 0) > 2 ? footprint : nil) else { return ([0, 0], 25) }
        let xs = pts.map { $0[0] }, ys = pts.map { $0[1] }
        var tx = (xs.min()! + xs.max()!) / 2, ty = (ys.min()! + ys.max()!) / 2
        if hypot(tx, ty) > 25 {
            let k = 25 / hypot(tx, ty)
            tx *= k; ty *= k
        }
        let half = hypot(xs.max()! - xs.min()!, ys.max()! - ys.min()!) / 2
        return ([(tx * 10).rounded() / 10, (ty * 10).rounded() / 10], lot != nil ? half : half + 15)
    }

    static func toLonLat(origin: Position, x: Double, y: Double) -> Position {
        let lat = origin[1] + y / FieldGeo.earthRadius * 180 / .pi
        let lon = origin[0] + x / (FieldGeo.earthRadius * cos(origin[1] * .pi / 180)) * 180 / .pi
        return [lon, lat]
    }

    static func compass(_ deg: Double) -> String {
        let names = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]
        let d = (deg.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
        return names[Int((d / 45).rounded()) % 8]
    }
}

// MARK: - Google 3D views (WKWebView)

/// Keeps the web view from retaining the capture through its message handler.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: Google3DCapture?
    init(_ target: Google3DCapture) { self.target = target }
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.receive(message.body)
    }
}

@MainActor
final class Google3DCapture: NSObject {
    let webView: WKWebView
    private var ready = false
    private var pendingStart: String?
    private var onStatus: ((String) -> Void)?
    private var onShot: (([String: Any]) -> Void)?
    private var finish: CheckedContinuation<[String: Any], Never>?

    override init() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 260), configuration: config)
        webView.isOpaque = false
        webView.scrollView.isScrollEnabled = false
        super.init()
        config.userContentController.add(WeakScriptHandler(self), name: "gw")
    }

    /// Takes the views and returns the page's final message ({type: done, saved, error?, notes, sources}).
    func run(request: [String: Any], onStatus: @escaping (String) -> Void, onShot: @escaping ([String: Any]) -> Void) async -> [String: Any] {
        guard let page = Field3D.googlePageURL else {
            return ["type": "done", "saved": 0, "error": "This build of Field doesn’t include the Google 3D views page. Build it with npm run build:native."]
        }
        guard let json = try? JSONSerialization.data(withJSONObject: request),
              let text = String(data: json, encoding: .utf8) else {
            return ["type": "done", "saved": 0, "error": "Couldn’t start the Google 3D views."]
        }
        self.onStatus = onStatus
        self.onShot = onShot
        pendingStart = "window.gwGoogle3D.start(\(text));"
        ready = false
        webView.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        return await withCheckedContinuation { finish = $0 }
    }

    func cancel() {
        webView.evaluateJavaScript("window.gwGoogle3D && window.gwGoogle3D.cancel()", completionHandler: nil)
    }

    fileprivate func receive(_ body: Any) {
        guard let m = body as? [String: Any], let type = m["type"] as? String else { return }
        switch type {
        case "ready":
            ready = true
            if let start = pendingStart {
                pendingStart = nil
                webView.evaluateJavaScript(start, completionHandler: nil)
            }
        case "status":
            if let s = m["message"] as? String { onStatus?(s) }
        case "shot":
            onShot?(m)
        case "done":
            let c = finish
            finish = nil
            onStatus = nil
            onShot = nil
            webView.loadHTMLString("", baseURL: nil)
            c?.resume(returning: m)
        default:
            break
        }
    }
}

/// Shows the capture page (its latest view and status) while the Google 3D views are taken. WebKit only
/// keeps drawing a web view that's on screen, so the capture runs in this visible view.
struct Google3DWebView: UIViewRepresentable {
    let capture: Google3DCapture
    func makeUIView(context: Context) -> WKWebView { capture.webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

// MARK: - Apple Maps 3D Flyover (MapKit)

enum AppleFlyover {
    struct Shot {
        var ring: String
        var heading: Double
        /// MapKit pitch: degrees off straight down.
        var pitch: Double
        var distance: Double
    }

    static let size = CGSize(width: 1024, height: 768)

    /// Landscape first. MapKit won't bring its camera close, so these are wider than Google's.
    static let plan: [Shot] = {
        let rings: [(String, Double, Int, Double)] = [("landscape", 40, 4, 2.2), ("yard", 35, 8, 1), ("house", 60, 4, 0.85)]
        return rings.flatMap { r in (0..<r.2).map { Shot(ring: r.0, heading: Double($0) * 360 / Double(r.2), pitch: r.1, distance: r.3) } }
    }()

    static func options(center: CLLocationCoordinate2D, distance: Double, pitch: Double, heading: Double) -> MKMapSnapshotter.Options {
        let o = MKMapSnapshotter.Options()
        o.size = size
        o.preferredConfiguration = MKImageryMapConfiguration(elevationStyle: .realistic)
        o.camera = MKMapCamera(lookingAtCenter: center, fromDistance: distance, pitch: pitch, heading: heading)
        o.traitCollection = UITraitCollection { traits in
            traits.displayScale = 1
            traits.userInterfaceStyle = .light
        }
        return o
    }

    /// Closer than its zoom limit MapKit raises the camera but keeps its ground position, so the view
    /// overshoots the target. Backs off until the target lands in the middle (as the Mac does).
    static func honoredDistance(center: CLLocationCoordinate2D, pitch: Double, from desired: Double) async -> Double {
        var d = desired
        let north = CLLocationCoordinate2D(latitude: center.latitude + 10 / FieldGeo.earthRadius * 180 / .pi, longitude: center.longitude)
        for _ in 0..<8 {
            guard let snap = try? await MKMapSnapshotter(options: options(center: center, distance: d, pitch: pitch, heading: 0)).start() else { return d }
            let ty = snap.point(for: center).y, ny = snap.point(for: north).y
            guard abs(ny - ty) > 0.5 else { return d }
            let overshoot = 10 * (size.height / 2 - ty) / (ny - ty)
            if abs(overshoot) < 2 { return d }
            d *= 1.2
        }
        return d
    }

    static func fileName(_ s: Shot, distance: Double) -> String {
        String(format: "3d-orbit/flyover_%@_d%03.0f_tilt%02.0f_h%03.0f.jpg", s.ring, distance, 90 - s.pitch, s.heading)
    }

    static func describe(_ s: Shot) -> String {
        let from = Field3D.compass(s.heading + 180)
        switch s.ring {
        case "landscape": return "Wide view of the lot, its trees and the neighbors, from the \(from)"
        case "yard": return "The yard from above, from the \(from): beds, lawn and plantings"
        default: return "The house and its foundation plantings, from the \(from)"
        }
    }

    /// Takes the views around the lot. Calls onShot with each JPEG; returns the error, if every view failed.
    @MainActor
    static func capture(origin: Position, footprint: [[Double]]?, parcel: [[Double]]?,
                        isCancelled: @escaping () -> Bool,
                        onStatus: @escaping (String) -> Void,
                        onShot: @escaping (View3D, Data, UIImage) -> Void) async -> String? {
        let aim = Field3D.aim(footprint: footprint, parcel: parcel)
        let ll = Field3D.toLonLat(origin: origin, x: aim.target[0], y: aim.target[1])
        let center = CLLocationCoordinate2D(latitude: ll[1], longitude: ll[0])
        let houseSize: Double? = footprint.flatMap { fp in
            guard fp.count > 2 else { return nil }
            let xs = fp.map { $0[0] }, ys = fp.map { $0[1] }
            return max(xs.max()! - xs.min()!, ys.max()! - ys.min()!)
        }
        // At least as far out as the Mac goes, and far enough that the lot fits the frame.
        let base = max(120, (houseSize ?? 18) * 4.5, aim.radius / tan(22.5 * .pi / 180) * 1.05)
        var honored: [String: Double] = [:]
        var saved = 0
        var lastError: String?
        for (i, shot) in plan.enumerated() {
            if isCancelled() { return nil }
            let ringKey = "\(shot.pitch)/\(shot.distance)"
            if honored[ringKey] == nil {
                onStatus(String(format: "Framing Apple 3D views looking %.0f° down…", 90 - shot.pitch))
                honored[ringKey] = await honoredDistance(center: center, pitch: shot.pitch, from: base * shot.distance)
            }
            let dist = honored[ringKey]!
            onStatus("Apple 3D view \(i + 1) of \(plan.count): \(shot.ring)")
            do {
                let snap = try await MKMapSnapshotter(options: options(center: center, distance: dist, pitch: shot.pitch, heading: shot.heading)).start()
                guard let jpeg = snap.image.jpegData(compressionQuality: 0.85) else { continue }
                let h = shot.heading * .pi / 180, p = shot.pitch * .pi / 180
                let horiz = dist * sin(p)
                let cam = [aim.target[0] - sin(h) * horiz, aim.target[1] - cos(h) * horiz, dist * cos(p)].map { ($0 * 10).rounded() / 10 + 0 }
                let view = View3D(file: fileName(shot, distance: dist), ring: shot.ring, description: describe(shot),
                                  headingDeg: shot.heading, lookDownDeg: 90 - shot.pitch, fovDeg: nil, distanceM: dist.rounded(),
                                  camera: cam, key: shot.ring == "yard" && Int(shot.heading) % 90 == 0, attribution: nil)
                saved += 1
                onShot(view, jpeg, snap.image)
            } catch {
                lastError = error.localizedDescription
            }
        }
        return saved == 0 ? (lastError ?? "Apple Maps returned no 3D views here.") : nil
    }

    static let notes = [
        "Apple 3D Flyover views (3d-orbit/flyover_*.jpg) show Apple's photogrammetry where it has 3D coverage; elsewhere they are satellite imagery draped on terrain, so buildings and trees look flat. Check one view to see which you got. They are taken landscape first (wide views, the yard from above, then the house) and aimed at the lot's center; Apple Maps limits how close the camera can get. Camera positions are meters from the house center.",
    ]
    static let sources = ["3D views: Apple Maps 3D Flyover (MapKit) and its data providers"]
}
