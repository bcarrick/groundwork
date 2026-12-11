// Google Photorealistic 3D Tiles views for Property Capture, alongside Apple's Flyover orbit.
//
// The renderer is the same three.js code Groundwork Studio (web, Windows) uses, bundled into
// Resources/google3d by the monorepo's scripts/export-native-interop.mjs (edit it there). It runs in
// a hidden web view: the page is served from the gw3d: scheme, and the page's tile requests come back
// here (gw3d://fetch/?url=…) to go out through URLSession, so the key has no CORS or referrer trouble.
// Only tile.googleapis.com may be fetched that way. Each view comes back as a "shot" message with the
// JPEG, already stamped with Google's attribution.

import AppKit
import Foundation
import WebKit

/// One Google 3D view, as the page reports it.
public struct Google3DShot: Decodable, Sendable {
    public var index: Int
    public var file: String
    public var ring: String
    public var description: String
    public var headingDeg: Double
    public var lookDownDeg: Double
    public var distanceM: Double
    public var camera: [Double]
    public var fovDeg: Double
    public var key: Bool
    public var attribution: String
}

public struct Google3DSummary: Sendable {
    public var error: String?
    public var attribution = ""
    public var lowDetail = false
    public var planned = 0
    public var target: [Double] = [0, 0]
}

@MainActor
public final class Google3DViews: NSObject, WKURLSchemeHandler, WKScriptMessageHandler {
    public typealias ShotHandler = (Google3DShot, Data) -> Void

    private var webView: WKWebView?
    private var window: NSWindow?
    private var ready: CheckedContinuation<Void, Never>?
    private var isReady = false
    private var onShot: ShotHandler?
    private var onStatus: ((String) -> Void)?
    private var onPlan: ((Int) -> Void)?
    /// Scheme tasks WebKit has stopped; answering one of those would crash.
    private var stopped = Set<ObjectIdentifier>()
    private let session = URLSession(configuration: .ephemeral)

    /// The views planned for a coverage level, counted the same way as the page plans them.
    public nonisolated static func plannedCount(_ c: CaptureOptions.Coverage) -> Int {
        switch c { case .quick: 16; case .standard: 28; case .detailed: 44 }
    }

    nonisolated static var resourceDir: URL? {
        Bundle.module.url(forResource: "Resources/google3d/index", withExtension: "html")?.deletingLastPathComponent()
    }

    /// Takes the planned views around the property. Cancelling the task stops after the current view.
    public static func capture(key: String, lat: Double, lon: Double, coverage: CaptureOptions.Coverage,
                               footprint: [[Double]]?, parcelOutline: [[Double]]?,
                               onPlan: @escaping (Int) -> Void, onStatus: @escaping (String) -> Void,
                               onShot: @escaping ShotHandler) async -> Google3DSummary {
        let r = Google3DViews()
        defer { r.close() }
        return await r.run(key: key, lat: lat, lon: lon, coverage: coverage, footprint: footprint, parcelOutline: parcelOutline,
                           onPlan: onPlan, onStatus: onStatus, onShot: onShot)
    }

    private func run(key: String, lat: Double, lon: Double, coverage: CaptureOptions.Coverage, footprint: [[Double]]?, parcelOutline: [[Double]]?,
                     onPlan: @escaping (Int) -> Void, onStatus: @escaping (String) -> Void, onShot: @escaping ShotHandler) async -> Google3DSummary {
        guard Self.resourceDir != nil else { return Google3DSummary(error: "Google 3D views are missing from this build of Groundwork.") }
        self.onShot = onShot
        self.onStatus = onStatus
        self.onPlan = onPlan

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(self, forURLScheme: "gw3d")
        config.userContentController.add(self, name: "gw3d")
        // Keep rendering and timers at full speed although nobody sees the view.
        config.preferences.inactiveSchedulingPolicy = .none
        let size = NSRect(x: 0, y: 0, width: 1024, height: 768)
        let web = WKWebView(frame: size, configuration: config)
        // Off screen, but in a window, so WebKit treats the page as live.
        let win = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: size.width, height: size.height),
                           styleMask: [.borderless], backing: .buffered, defer: false)
        win.isReleasedWhenClosed = false
        win.ignoresMouseEvents = true
        win.alphaValue = 0
        win.contentView = web
        win.orderBack(nil)
        webView = web
        window = win

        web.load(URLRequest(url: URL(string: "gw3d://app/index.html")!))
        let timeout = Task { @MainActor in
            try? await Task.sleep(for: .seconds(30))
            if let c = self.ready { self.ready = nil; c.resume() }
        }
        await withCheckedContinuation { c in
            if isReady { c.resume() } else { ready = c }
        }
        timeout.cancel()
        guard isReady else { return Google3DSummary(error: "The Google 3D views page didn't start.") }

        var args: [String: Any] = ["apiKey": key, "lat": lat, "lon": lon, "coverage": coverage.rawValue.lowercased()]
        if let fp = footprint, fp.count > 2 { args["footprint"] = fp }
        if let lot = parcelOutline, lot.count > 2 { args["parcelOutline"] = lot }
        do {
            let task = Task { @MainActor in
                try await web.callAsyncJavaScript("return await Groundwork3D.capture(p)", arguments: ["p": args], contentWorld: .page)
            }
            // Cancelling the capture tears the page down, which ends the script.
            let value = try await withTaskCancellationHandler {
                try await task.value
            } onCancel: {
                Task { @MainActor in self.close() }
            }
            guard let d = value as? [String: Any] else { return Google3DSummary(error: "Google 3D views returned nothing.") }
            var s = Google3DSummary()
            s.error = d["error"] as? String
            s.attribution = d["attribution"] as? String ?? ""
            s.lowDetail = d["lowDetail"] as? Bool ?? false
            s.planned = (d["planned"] as? NSNumber)?.intValue ?? 0
            s.target = (d["target"] as? [NSNumber])?.map(\.doubleValue) ?? [0, 0]
            return s
        } catch {
            if Task.isCancelled { return Google3DSummary(error: "Google 3D views were cancelled.") }
            return Google3DSummary(error: "Google 3D views failed: \(error.localizedDescription)")
        }
    }

    private func close() {
        webView?.stopLoading()
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "gw3d")
        window?.contentView = nil
        window?.close()
        webView = nil
        window = nil
        if let c = ready { ready = nil; c.resume() }
    }

    // MARK: Messages from the page

    public func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let type = m["type"] as? String else { return }
        switch type {
        case "ready":
            isReady = true
            if let c = ready { ready = nil; c.resume() }
        case "status":
            if let s = m["message"] as? String { onStatus?(s) }
        case "plan":
            if let n = (m["count"] as? NSNumber)?.intValue { onPlan?(n) }
        case "shot":
            guard let b64 = m["jpegBase64"] as? String, let jpeg = Data(base64Encoded: b64) else { return }
            var meta = m
            meta.removeValue(forKey: "jpegBase64")
            guard let json = try? JSONSerialization.data(withJSONObject: meta),
                  let shot = try? JSONDecoder().decode(Google3DShot.self, from: json) else { return }
            onShot?(shot, jpeg)
        default: break
        }
    }

    // MARK: gw3d: scheme

    public func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return fail(task, 400) }
        if url.host == "app" {
            let name = url.lastPathComponent
            guard let dir = Self.resourceDir, !name.contains(".."), let data = try? Data(contentsOf: dir.appendingPathComponent(name)) else {
                return fail(task, 404)
            }
            let type = name.hasSuffix(".html") ? "text/html; charset=utf-8" : name.hasSuffix(".wasm") ? "application/wasm" : "text/javascript; charset=utf-8"
            return respond(task, url: url, status: 200, type: type, data: data)
        }
        guard url.host == "fetch",
              let target = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value,
              let remote = URL(string: target), remote.scheme == "https", remote.host == "tile.googleapis.com" else {
            return fail(task, 403)
        }
        let id = ObjectIdentifier(task)
        var req = URLRequest(url: remote)
        req.timeoutInterval = 60
        session.dataTask(with: req) { data, response, _ in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 599
            let type = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream"
            let body = data ?? Data()
            Task { @MainActor in
                guard !self.stopped.contains(id) else { self.stopped.remove(id); return }
                self.respond(task, url: url, status: status, type: type, data: body)
            }
        }.resume()
    }

    public func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        stopped.insert(ObjectIdentifier(task))
    }

    private func respond(_ task: WKURLSchemeTask, url: URL, status: Int, type: String, data: Data) {
        let headers = ["Content-Type": type, "Content-Length": "\(data.count)", "Access-Control-Allow-Origin": "*"]
        guard let res = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(res)
        task.didReceive(data)
        task.didFinish()
    }

    private func fail(_ task: WKURLSchemeTask, _ status: Int) {
        respond(task, url: task.request.url ?? URL(string: "gw3d://app/")!, status: status, type: "text/plain", data: Data())
    }
}
