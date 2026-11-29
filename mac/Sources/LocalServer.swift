// A small HTTP server on 127.0.0.1 that serves the bundled web app.
//
// The app is served over http://127.0.0.1 rather than file:// so that it runs in a secure
// context (needed for video encoding and IndexedDB) and keeps a stable origin, which keeps
// saved projects in the same storage between launches.

import Foundation
import Network

final class LocalServer {
    typealias DebugHandler = (_ method: String, _ path: String, _ body: Data, _ respond: @escaping (Int, String, Data) -> Void) -> Void

    let root: URL
    private(set) var port: UInt16 = 0
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "groundwork.server")
    /// Optional handler for /__debug/ requests (only set when GROUNDWORK_DEBUG=1).
    var debugHandler: DebugHandler?

    init(root: URL) {
        self.root = root.standardizedFileURL
    }

    /// Starts listening on `preferredPort`, falling back to any free port. Calls `ready` on the main queue.
    func start(preferredPort: UInt16, ready: @escaping (UInt16?) -> Void) {
        attempt(port: preferredPort) { [weak self] p in
            if let p { ready(p); return }
            NSLog("Groundwork: port \(preferredPort) is busy; using a temporary port (saved projects live under the usual port)")
            self?.attempt(port: 0, done: ready)
        }
    }

    private func attempt(port: UInt16, done: @escaping (UInt16?) -> Void) {
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port) ?? .any)
        guard let l = try? NWListener(using: params) else { DispatchQueue.main.async { done(nil) }; return }
        var finished = false
        l.stateUpdateHandler = { [weak self, weak l] state in
            guard let self, let l else { return }
            switch state {
            case .ready:
                guard !finished else { return }
                finished = true
                self.listener = l
                self.port = l.port?.rawValue ?? port
                DispatchQueue.main.async { done(self.port) }
            case .failed, .cancelled:
                guard !finished else { return }
                finished = true
                l.cancel()
                DispatchQueue.main.async { done(nil) }
            default: break
            }
        }
        l.newConnectionHandler = { [weak self] conn in self?.handle(conn) }
        l.start(queue: queue)
    }

    func stop() { listener?.cancel() }

    // MARK: - Connections

    private func handle(_ conn: NWConnection) {
        conn.start(queue: queue)
        receiveRequest(conn, buffer: Data())
    }

    private func receiveRequest(_ conn: NWConnection, buffer: Data) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 1 << 20) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            var buf = buffer
            if let data { buf.append(data) }
            if let headerEnd = buf.range(of: Data("\r\n\r\n".utf8)) {
                let head = String(decoding: buf[..<headerEnd.lowerBound], as: UTF8.self)
                let lines = head.components(separatedBy: "\r\n")
                let parts = (lines.first ?? "").split(separator: " ")
                guard parts.count >= 2 else { conn.cancel(); return }
                let method = String(parts[0])
                let target = String(parts[1])
                var length = 0
                for line in lines.dropFirst() {
                    let kv = line.split(separator: ":", maxSplits: 1)
                    if kv.count == 2, kv[0].lowercased() == "content-length" {
                        length = Int(kv[1].trimmingCharacters(in: .whitespaces)) ?? 0
                    }
                }
                let bodyStart = headerEnd.upperBound
                if buf.count - bodyStart < length, !isComplete, error == nil {
                    self.receiveRequest(conn, buffer: buf)
                    return
                }
                let body = buf.count > bodyStart ? Data(buf[bodyStart...]) : Data()
                self.route(conn, method: method, target: target, body: body)
            } else if isComplete || error != nil || buf.count > 1 << 20 {
                conn.cancel()
            } else {
                self.receiveRequest(conn, buffer: buf)
            }
        }
    }

    private func route(_ conn: NWConnection, method: String, target: String, body: Data) {
        let path = (target.split(separator: "?", maxSplits: 1).first.map(String.init) ?? "/").removingPercentEncoding ?? "/"
        if path.hasPrefix("/__debug/") {
            guard let debugHandler else { send(conn, 404, "text/plain", Data("Not found".utf8)); return }
            DispatchQueue.main.async { [weak self] in
                debugHandler(method, target, body) { status, type, data in
                    self?.queue.async { self?.send(conn, status, type, data) }
                }
            }
            return
        }
        guard method == "GET" || method == "HEAD" else {
            send(conn, 405, "text/plain", Data("Method not allowed".utf8))
            return
        }
        let (status, type, data) = file(for: path)
        send(conn, status, type, method == "HEAD" ? Data() : data, cache: path.hasPrefix("/assets/"))
    }

    private func file(for path: String) -> (Int, String, Data) {
        let rel = path == "/" ? "index.html" : String(path.drop(while: { $0 == "/" }))
        let url = root.appendingPathComponent(rel).standardizedFileURL
        // Stay inside the web root.
        guard url.path.hasPrefix(root.path + "/") || url.path == root.path else {
            return (403, "text/plain", Data("Forbidden".utf8))
        }
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), !isDir.boolValue,
           let data = try? Data(contentsOf: url) {
            return (200, Self.mimeType(url.pathExtension), data)
        }
        // Single-page app: unknown paths without an extension load index.html.
        if url.pathExtension.isEmpty, let data = try? Data(contentsOf: root.appendingPathComponent("index.html")) {
            return (200, "text/html; charset=utf-8", data)
        }
        return (404, "text/plain", Data("Not found".utf8))
    }

    private func send(_ conn: NWConnection, _ status: Int, _ type: String, _ data: Data, cache: Bool = false) {
        let reason = [200: "OK", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 500: "Internal Server Error"][status] ?? "OK"
        var head = "HTTP/1.1 \(status) \(reason)\r\n"
        head += "Content-Type: \(type)\r\n"
        head += "Content-Length: \(data.count)\r\n"
        head += cache ? "Cache-Control: max-age=31536000, immutable\r\n" : "Cache-Control: no-cache\r\n"
        head += "X-Content-Type-Options: nosniff\r\n"
        head += "Connection: close\r\n\r\n"
        var out = Data(head.utf8)
        out.append(data)
        conn.send(content: out, completion: .contentProcessed { _ in conn.cancel() })
    }

    static func mimeType(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json", "map": return "application/json"
        case "wasm": return "application/wasm"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "ico": return "image/x-icon"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "mp3": return "audio/mpeg"
        case "glb": return "model/gltf-binary"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}
