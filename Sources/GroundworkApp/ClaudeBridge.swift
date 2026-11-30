// Claude integration on the app side: tracks the open project windows, connects to the bundled
// groundwork-mcp connector, and runs Claude's tool calls on the frontmost project.

import AppKit
import GroundworkCore
import SwiftUI

// MARK: - Open editors

/// What a project window exposes to Claude's tools.
@MainActor
final class EditorHandle {
    var project: () -> Project = { .new() }
    var apply: (String, (inout Project) -> Void) -> Void = { _, _ in }
    var select: (String?) -> Void = { _ in }
    var undoManager: UndoManager?
    weak var window: NSWindow?
}

@MainActor
final class EditorRegistry {
    static let shared = EditorRegistry()
    private var handles: [WeakHandle] = []
    /// Live 3D views (for debug snapshots).
    let views = NSHashTable<GroundworkARView>.weakObjects()
    private weak var active: EditorHandle?

    private struct WeakHandle { weak var handle: EditorHandle? }

    private init() {
        NotificationCenter.default.addObserver(forName: NSWindow.didBecomeKeyNotification, object: nil, queue: .main) { note in
            let window = note.object as? NSWindow
            MainActor.assumeIsolated {
                if let h = EditorRegistry.shared.handles.compactMap(\.handle).first(where: { $0.window === window }) { EditorRegistry.shared.active = h }
            }
        }
    }

    func register(_ h: EditorHandle) {
        handles.removeAll { $0.handle == nil || $0.handle === h }
        handles.append(WeakHandle(handle: h))
        active = h
    }

    var all: [EditorHandle] { handles.compactMap(\.handle).filter { $0.window?.isVisible ?? true } }

    /// A window Claude opened with new_project. Claude keeps working there while it's open, even if
    /// another window (for example one macOS restored at launch) takes focus.
    weak var pinned: EditorHandle?

    func pin(_ h: EditorHandle) {
        pinned = h
        active = h
        h.window?.makeKeyAndOrderFront(nil)
    }

    /// The project Claude works on: the one it created, else the key window's, else the most recent.
    var current: EditorHandle? {
        if let p = pinned, p.window?.isVisible ?? false { return p }
        if let a = active, a.window?.isVisible ?? true { return a }
        return all.last
    }
}

/// Gives an editor its NSWindow.
struct WindowReader: NSViewRepresentable {
    let onWindow: (NSWindow) -> Void
    func makeNSView(context: Context) -> NSView { Reader(onWindow) }
    func updateNSView(_ nsView: NSView, context: Context) {}
    final class Reader: NSView {
        let onWindow: (NSWindow) -> Void
        init(_ f: @escaping (NSWindow) -> Void) { onWindow = f; super.init(frame: .zero) }
        required init?(coder: NSCoder) { nil }
        override func viewDidMoveToWindow() { if let w = window { onWindow(w) } }
    }
}

// MARK: - Connection to the connector

@MainActor
@Observable
final class ClaudeBridge {
    static let shared = ClaudeBridge()
    static let port = Int(ProcessInfo.processInfo.environment["GROUNDWORK_NATIVE_PORT"] ?? "") ?? 7521

    enum Status { case off, connecting, connected }

    private(set) var enabled = UserDefaults.standard.bool(forKey: "claudeBridgeEnabled")
    private(set) var status: Status = .off
    private(set) var lastTool: String?
    private(set) var calls = 0

    @ObservationIgnored private var task: URLSessionWebSocketTask?
    @ObservationIgnored private var generation = 0

    private init() {}

    /// Called at launch: reconnects if the user turned the connection on before.
    func start() { if enabled { connect() } }

    func setEnabled(_ on: Bool) {
        enabled = on
        UserDefaults.standard.set(on, forKey: "claudeBridgeEnabled")
        if on { connect() } else { disconnect() }
    }

    private func disconnect() {
        generation += 1
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        status = .off
    }

    private func connect() {
        generation += 1
        let gen = generation
        task?.cancel()
        status = .connecting
        let t = URLSession.shared.webSocketTask(with: URL(string: "ws://127.0.0.1:\(Self.port)")!)
        t.maximumMessageSize = 64 * 1024 * 1024
        task = t
        t.resume()
        Task {
            do {
                let hello: [String: Any] = ["type": "hello", "app": "groundwork-native", "project": EditorRegistry.shared.current?.project().name ?? ""]
                try await t.send(.string(String(decoding: try JSONSerialization.data(withJSONObject: hello), as: UTF8.self)))
                guard gen == generation else { return }
                status = .connected
                while gen == generation {
                    let msg = try await t.receive()
                    if case .string(let s) = msg { handle(s, on: t) }
                }
            } catch {
                guard gen == generation else { return }
                status = .connecting
                // The connector isn't running yet (Claude starts it). Try again shortly.
                try? await Task.sleep(for: .seconds(2.5))
                if gen == generation, enabled { connect() }
            }
        }
    }

    private func handle(_ text: String, on t: URLSessionWebSocketTask) {
        guard let msg = try? JSONDecoder().decode(JSONValue.self, from: Data(text.utf8)), msg["type"]?.stringValue == "call",
              let id = msg["id"]?.stringValue, let tool = msg["tool"]?.stringValue else { return }
        lastTool = tool
        calls += 1
        Task {
            var reply: [String: Any] = ["type": "result", "id": id]
            do {
                let r = try await AgentHost.run(tool, args: msg["args"] ?? .object([:]))
                var result: [String: Any] = ["text": r.text]
                if let img = r.image { result["image"] = ["data": img.base64EncodedString(), "mimeType": r.imageMime] }
                reply["ok"] = true
                reply["result"] = result
            } catch {
                reply["ok"] = false
                reply["error"] = error.localizedDescription
            }
            if let data = try? JSONSerialization.data(withJSONObject: reply) {
                try? await t.send(.string(String(decoding: data, as: UTF8.self)))
            }
        }
    }
}

/// Toolbar control: Connect to Claude, with a status dot.
struct ClaudeButton: View {
    @State private var bridge = ClaudeBridge.shared

    var body: some View {
        Button {
            bridge.setEnabled(!bridge.enabled)
        } label: {
            HStack(spacing: 6) {
                Circle().fill(color).frame(width: 8, height: 8)
                Text(label)
            }
        }
        .help(help)
    }

    private var color: Color {
        switch bridge.status {
        case .connected: .green
        case .connecting: .orange
        case .off: .gray
        }
    }

    private var label: String {
        switch bridge.status {
        case .connected: bridge.lastTool.map { "Claude: \($0.replacingOccurrences(of: "_", with: " "))" } ?? "Connected to Claude"
        case .connecting: "Waiting for Claude…"
        case .off: "Connect to Claude"
        }
    }

    private var help: String {
        switch bridge.status {
        case .connected: "Claude can design in the frontmost project. \(bridge.calls) actions so far. Click to disconnect."
        case .connecting: "Waiting for the Groundwork connector. Open a chat in Claude Desktop with the Groundwork Native connector enabled. Click to stop."
        case .off: "Let Claude Desktop or Claude Code design in this app through the Groundwork Native connector."
        }
    }
}

// MARK: - Claude Desktop setup

@MainActor
enum ClaudeDesktopSetup {
    static var helperURL: URL { Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/groundwork-mcp") }
    static var configURL: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Claude/claude_desktop_config.json")
    }

    /// Adds the connector to Claude Desktop's config after asking. Keeps a backup of the old config.
    static func install() {
        let alert = NSAlert()
        alert.messageText = "Add Groundwork Native to Claude Desktop?"
        alert.informativeText = "This adds a \"groundwork-native\" connector to Claude Desktop's configuration (a backup of the current file is kept). Restart Claude Desktop afterwards."
        alert.addButton(withTitle: "Add Connector")
        alert.addButton(withTitle: "Cancel")
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        do {
            var config: [String: Any] = [:]
            if let data = try? Data(contentsOf: configURL) {
                config = (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
                try data.write(to: configURL.appendingPathExtension("bak-groundwork-native"))
            } else {
                try FileManager.default.createDirectory(at: configURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            }
            var servers = config["mcpServers"] as? [String: Any] ?? [:]
            servers["groundwork-native"] = ["command": helperURL.path, "args": [String]()]
            config["mcpServers"] = servers
            let out = try JSONSerialization.data(withJSONObject: config, options: [.prettyPrinted, .withoutEscapingSlashes])
            try out.write(to: configURL, options: .atomic)
            let done = NSAlert()
            done.messageText = "Connector added"
            done.informativeText = "Restart Claude Desktop. Then click Connect to Claude in Groundwork and ask Claude to design."
            done.runModal()
        } catch {
            NSAlert(error: error).runModal()
        }
    }
}
