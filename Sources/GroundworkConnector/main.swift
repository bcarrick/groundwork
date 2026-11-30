// groundwork-mcp: the Claude connector for Groundwork Native.
//
// Claude Desktop or Claude Code starts this program and talks MCP (JSON-RPC 2.0, one message per
// line) over stdin/stdout. The program also listens on ws://127.0.0.1 for the Groundwork app,
// which connects when the user clicks Connect to Claude. Claude can start several copies (for
// example one for chat and one for Claude Code), so each takes the first free port from 7521 to
// 7530, and the app connects to all of them. Each tool call is forwarded to the app,
// which runs it on the open design and returns text and, for renders, an image.
//
// Only local, non-browser clients may connect: the listener is bound to 127.0.0.1 and refuses any
// WebSocket handshake that carries an Origin header (browsers always send one).

import AppKit
import Foundation
import Network

/// First port of the range the app watches; GROUNDWORK_NATIVE_PORT overrides it for testing.
let basePort = UInt16(ProcessInfo.processInfo.environment["GROUNDWORK_NATIVE_PORT"] ?? "") ?? 7521
let portCount: UInt16 = 10
let bundleID = "app.groundwork.native"

func log(_ s: String) {
    FileHandle.standardError.write(Data("[groundwork-mcp] \(s)\n".utf8))
}

// MARK: - stdout (MCP messages only)

let stdoutQueue = DispatchQueue(label: "stdout")
func send(_ obj: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes]) else { return }
    stdoutQueue.sync {
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
    }
}

// MARK: - App bridge

final class Bridge: @unchecked Sendable {
    private let queue = DispatchQueue(label: "bridge")
    private var listener: NWListener?
    private var app: NWConnection?
    private var pending: [String: (Result<[String: Any], Error>) -> Void] = [:]
    private(set) var listenError: String?

    var isConnected: Bool { queue.sync { app != nil } }

    func start() { queue.async { self.listen(on: basePort) } }

    /// Listens on `port`, moving to the next port in the range if another connector has it.
    private func listen(on port: UInt16) {
        guard port < basePort + portCount else {
            listenError = "Couldn't listen on any port from \(basePort) to \(basePort + portCount - 1). Too many Groundwork connectors may be running."
            log(listenError!)
            return
        }
        let ws = NWProtocolWebSocket.Options()
        ws.autoReplyPing = true
        ws.maximumMessageSize = 64 * 1024 * 1024
        ws.setClientRequestHandler(queue) { _, headers in
            let fromBrowser = headers.contains { $0.name.lowercased() == "origin" }
            if fromBrowser { log("refused a connection from a web page") }
            return NWProtocolWebSocket.Response(status: fromBrowser ? .reject : .accept, subprotocol: nil)
        }
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!)
        params.defaultProtocolStack.applicationProtocols.insert(ws, at: 0)
        do {
            let l = try NWListener(using: params)
            l.stateUpdateHandler = { [weak self, weak l] state in
                guard let self else { return }
                switch state {
                case .ready: log("waiting for Groundwork on ws://127.0.0.1:\(port)")
                case .failed(let e):
                    log("port \(port) unavailable (\(e)); trying the next one")
                    l?.cancel()
                    self.listen(on: port + 1)
                default: break
                }
            }
            l.newConnectionHandler = { [weak self] c in self?.accept(c) }
            l.start(queue: queue)
            listener = l
        } catch {
            listen(on: port + 1)
        }
    }

    private func accept(_ c: NWConnection) {
        if let old = app { old.cancel() }
        app = c
        c.stateUpdateHandler = { [weak self, weak c] state in
            guard let self, let c else { return }
            switch state {
            case .ready: log("Groundwork connected")
            case .failed, .cancelled:
                if self.app === c {
                    self.app = nil
                    log("Groundwork disconnected")
                    let waiting = self.pending
                    self.pending = [:]
                    for (_, done) in waiting { done(.failure(ToolFailure("Groundwork disconnected before finishing."))) }
                }
            default: break
            }
        }
        c.start(queue: queue)
        receive(c)
    }

    private func receive(_ c: NWConnection) {
        c.receiveMessage { [weak self] data, _, _, error in
            guard let self else { return }
            if let data, let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                if msg["type"] as? String == "result", let id = msg["id"] as? String, let done = self.pending.removeValue(forKey: id) {
                    if msg["ok"] as? Bool == true { done(.success(msg["result"] as? [String: Any] ?? [:])) }
                    else { done(.failure(ToolFailure(msg["error"] as? String ?? "The tool failed in Groundwork."))) }
                } else if msg["type"] as? String == "hello" {
                    log("app hello: \(msg["project"] as? String ?? "no project")")
                }
            }
            if error == nil, self.app === c { self.receive(c) }
        }
    }

    /// Sends a tool call to the app and waits for its result.
    func call(_ tool: String, _ args: Any, timeout: TimeInterval) async throws -> [String: Any] {
        try await withCheckedThrowingContinuation { cont in
            queue.async {
                guard let c = self.app else { cont.resume(throwing: ToolFailure("Groundwork isn't connected.")); return }
                let id = UUID().uuidString
                var finished = false
                let done: (Result<[String: Any], Error>) -> Void = { r in
                    guard !finished else { return }
                    finished = true
                    cont.resume(with: r)
                }
                self.pending[id] = done
                self.queue.asyncAfter(deadline: .now() + timeout) {
                    if self.pending.removeValue(forKey: id) != nil {
                        done(.failure(ToolFailure("Groundwork didn't answer \(tool) within \(Int(timeout)) seconds.")))
                    }
                }
                let payload: [String: Any] = ["type": "call", "id": id, "tool": tool, "args": args]
                guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return }
                let meta = NWProtocolWebSocket.Metadata(opcode: .text)
                let ctx = NWConnection.ContentContext(identifier: "call", metadata: [meta])
                c.send(content: data, contentContext: ctx, isComplete: true, completion: .contentProcessed { _ in })
            }
        }
    }
}

struct ToolFailure: LocalizedError {
    let message: String
    init(_ m: String) { message = m }
    var errorDescription: String? { message }
}

let bridge = Bridge()

// MARK: - Launching the app

/// The app bundle that contains this helper (…/Groundwork Native.app/Contents/Helpers/groundwork-mcp).
func containingApp() -> URL? {
    let exe = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
    let app = exe.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    return app.pathExtension == "app" ? app : nil
}

/// Makes sure Groundwork is running and connected, launching it if needed.
func ensureConnected() async throws {
    if bridge.isConnected { return }
    if let err = bridge.listenError { throw ToolFailure(err) }
    let running = !NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).isEmpty
    if !running {
        log("launching Groundwork")
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        if let app = containingApp() {
            _ = try? await NSWorkspace.shared.openApplication(at: app, configuration: config)
        } else if let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleID) {
            _ = try? await NSWorkspace.shared.openApplication(at: url, configuration: config)
        } else {
            throw ToolFailure("Groundwork Native isn't installed. Ask the user to install it in the Applications folder.")
        }
    }
    // If the user turned Connect to Claude on before, the app reconnects by itself within a few seconds.
    for _ in 0..<(running ? 12 : 60) {
        if bridge.isConnected { return }
        try await Task.sleep(for: .milliseconds(250))
    }
    throw ToolFailure(running
        ? "Groundwork is open but not connected. Ask the user to click Connect to Claude in the Groundwork toolbar, then try again."
        : "Groundwork has been opened. Ask the user to open or create a project and click Connect to Claude in the toolbar, then try again.")
}

// MARK: - MCP

let schemas = try! JSONSerialization.jsonObject(with: Data(toolSchemasJSON.utf8)) as! [String: Any]
let tools = schemas["tools"] as! [[String: Any]]
let instructions = schemas["instructions"] as! String
let slowTools: Set<String> = ["render_3d", "render_plan", "new_project"]

func handle(_ msg: [String: Any]) async {
    let id = msg["id"]
    let method = msg["method"] as? String ?? ""
    let params = msg["params"] as? [String: Any] ?? [:]
    func reply(_ result: [String: Any]) { if let id { send(["jsonrpc": "2.0", "id": id, "result": result]) } }
    func fail(_ code: Int, _ message: String) { if let id { send(["jsonrpc": "2.0", "id": id, "error": ["code": code, "message": message]]) } }

    switch method {
    case "initialize":
        let version = params["protocolVersion"] as? String ?? "2025-06-18"
        reply([
            "protocolVersion": version,
            "capabilities": ["tools": ["listChanged": false]],
            "serverInfo": ["name": "groundwork-native", "title": "Groundwork Native", "version": "0.1.0"],
            "instructions": instructions,
        ])
    case "ping":
        reply([:])
    case "tools/list":
        reply(["tools": tools])
    case "tools/call":
        let name = params["name"] as? String ?? ""
        let args = params["arguments"] ?? [String: Any]()
        guard tools.contains(where: { $0["name"] as? String == name }) else { fail(-32602, "Unknown tool \(name)"); return }
        do {
            try await ensureConnected()
            let result = try await bridge.call(name, args, timeout: slowTools.contains(name) ? 120 : 60)
            var content: [[String: Any]] = [["type": "text", "text": result["text"] as? String ?? ""]]
            if let image = result["image"] as? [String: Any], let data = image["data"] as? String {
                content.append(["type": "image", "data": data, "mimeType": image["mimeType"] as? String ?? "image/jpeg"])
            }
            reply(["content": content])
        } catch {
            reply(["content": [["type": "text", "text": "Error: \(error.localizedDescription)"]], "isError": true])
        }
    default:
        if method.hasPrefix("notifications/") { return }
        fail(-32601, "Method not found: \(method)")
    }
}

bridge.start()
log("MCP server ready (stdio)")

Task {
    var inFlight: [Task<Void, Never>] = []
    do {
        for try await line in FileHandle.standardInput.bytes.lines {
            guard !line.isEmpty, let data = line.data(using: .utf8),
                  let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
            inFlight.append(Task { await handle(msg) })
        }
    } catch {
        log("stdin error: \(error)")
    }
    // Claude closed the connection: finish answering, then quit.
    for t in inFlight { await t.value }
    exit(0)
}

RunLoop.main.run()
