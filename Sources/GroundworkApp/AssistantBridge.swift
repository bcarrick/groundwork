// Tracks open project windows and forwards local connector requests to the editor.

import AppKit
import GroundworkCore
import SwiftUI

// MARK: - Open editors

/// What a project window exposes to assistant tools.
@MainActor
final class EditorHandle {
    var project: () -> Project = { .new() }
    var apply: (String, (inout Project) -> Void) -> Void = { _, _ in }
    var select: (String?) -> Void = { _ in }
    var hasUnsavedChanges: () -> Bool = { false }
    var clearUnsavedChanges: () -> Void = {}
    var undoManager: UndoManager?
    weak var window: NSWindow? { didSet { if window != nil { hadWindow = true } } }
    /// Set once the editor has had a window: after that, no window means it was closed (not that it's still opening).
    private(set) var hadWindow = false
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
        // A closed project window leaves Claude's list right away.
        NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: nil, queue: .main) { note in
            let window = note.object as? NSWindow
            MainActor.assumeIsolated {
                let r = EditorRegistry.shared
                let closesEditor = r.handles.contains { $0.handle?.window != nil && $0.handle?.window === window }
                r.handles.removeAll { $0.handle == nil || ($0.handle?.window != nil && $0.handle?.window === window) }
                if r.pinned?.window === window { r.pinned = nil }
                if r.active?.window === window { r.active = nil }
                // Projects & CRM stops showing the project as open (so it can be deleted, and synced again).
                if closesEditor { DispatchQueue.main.async { CRMStore.shared.refreshProjects() } }
            }
        }
    }

    /// Whether Claude can work in a window: on screen, minimized to the Dock, or in a hidden
    /// app all count (a minimized window isn't "visible" to AppKit, but it's still open).
    /// `ifUnknown` is the answer for a handle whose window isn't attached yet.
    private func isOpen(_ h: EditorHandle, ifUnknown: Bool) -> Bool {
        guard let w = h.window else { return h.hadWindow ? false : ifUnknown }
        return w.isVisible || w.isMiniaturized || NSApp.isHidden
    }

    func register(_ h: EditorHandle) {
        handles.removeAll { $0.handle == nil || $0.handle === h }
        handles.append(WeakHandle(handle: h))
        active = h
    }

    var all: [EditorHandle] { handles.compactMap(\.handle).filter { isOpen($0, ifUnknown: true) } }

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
        if let p = pinned, isOpen(p, ifUnknown: false) { return p }
        if let a = active, isOpen(a, ifUnknown: true) { return a }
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

enum AssistantClient {
    case claude
    case chatGPT
    case gemini

    var name: String {
        switch self {
        case .claude: "Claude"
        case .chatGPT: "ChatGPT"
        case .gemini: "Gemini"
        }
    }

    var portOffset: Int {
        switch self {
        case .claude: 0
        case .chatGPT: 10
        case .gemini: 20
        }
    }

    var defaultsKey: String? {
        switch self {
        case .claude: "claudeBridgeEnabled"
        case .gemini: "geminiBridgeEnabled"
        case .chatGPT: nil
        }
    }
}

@MainActor
@Observable
final class AssistantBridge {
    static let claude = AssistantBridge(.claude)
    static let chatGPT = AssistantBridge(.chatGPT)
    static let gemini = AssistantBridge(.gemini)
    private static let basePort = {
        guard let port = Int(ProcessInfo.processInfo.environment["GROUNDWORK_NATIVE_PORT"] ?? ""),
              (1...65506).contains(port) else { return 7521 }
        return port
    }()

    enum Status { case off, connecting, connected }

    private let client: AssistantClient
    private(set) var enabled: Bool
    /// Ports with a connected connector.
    private(set) var connectedPorts: Set<Int> = []
    private(set) var lastTool: String?

    var status: Status { !enabled ? .off : connectedPorts.isEmpty ? .connecting : .connected }
    var sharedProjectName: String? { enabled ? sharedEditor?.project().name : nil }

    private var sharedEditor: EditorHandle?
    @ObservationIgnored private var tasks: [Int: URLSessionWebSocketTask] = [:]
    @ObservationIgnored private var callsInFlight: [UUID: Task<Void, Never>] = [:]
    /// Own session: the shared one allows only a few connections per host, which made links to
    /// later ports wait behind failing attempts on empty ones.
    @ObservationIgnored private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpMaximumConnectionsPerHost = 32
        c.timeoutIntervalForRequest = 4
        c.waitsForConnectivity = false
        return URLSession(configuration: c)
    }()
    @ObservationIgnored private var generation = 0

    private init(_ client: AssistantClient) {
        self.client = client
        enabled = client.defaultsKey.map { UserDefaults.standard.bool(forKey: $0) } ?? false
        if client == .chatGPT {
            NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: nil, queue: .main) { [weak self] note in
                let window = note.object as? NSWindow
                MainActor.assumeIsolated {
                    guard let self, let window, self.sharedEditor?.window === window else { return }
                    self.stopSharing()
                }
            }
        }
    }

    /// Called at launch: reconnects if the user turned the connection on before.
    func start() { if enabled { connect() } }

    func setClaudeEnabled(_ on: Bool) {
        setPersistentEnabled(on)
    }

    func setPersistentEnabled(_ on: Bool) {
        guard let key = client.defaultsKey else { return }
        enabled = on
        UserDefaults.standard.set(on, forKey: key)
        if on { connect() } else { disconnect() }
    }

    func isSharing(_ editor: EditorHandle) -> Bool { sharedEditor === editor }

    func share(_ editor: EditorHandle) {
        guard client == .chatGPT, editor.window != nil, !isSharing(editor) else { return }
        sharedEditor = editor
        enabled = true
        lastTool = nil
        connect()
    }

    func stopSharing() {
        guard client == .chatGPT else { return }
        enabled = false
        sharedEditor = nil
        lastTool = nil
        disconnect()
    }

    private func disconnect() {
        generation += 1
        for t in tasks.values { t.cancel(with: .goingAway, reason: nil) }
        tasks = [:]
        for task in callsInFlight.values { task.cancel() }
        callsInFlight = [:]
        connectedPorts = []
    }

    private func connect() {
        disconnect()
        let gen = generation
        let first = Self.basePort + client.portOffset
        for port in first..<(first + 10) { link(port, gen) }
    }

    /// Keeps one port linked: connects, serves calls until the connector goes away, then retries.
    private func link(_ port: Int, _ gen: Int) {
        guard gen == generation, enabled else { return }
        let t = session.webSocketTask(with: URL(string: "ws://127.0.0.1:\(port)")!)
        t.maximumMessageSize = 64 * 1024 * 1024
        tasks[port] = t
        t.resume()
        Task {
            do {
                let hello: [String: Any] = ["type": "hello", "app": "groundwork-native"]
                try await t.send(.string(String(decoding: try JSONSerialization.data(withJSONObject: hello), as: UTF8.self)))
                guard gen == generation else { return }
                connectedPorts.insert(port)
                while gen == generation {
                    let msg = try await t.receive()
                    if case .string(let s) = msg { handle(s, on: t, generation: gen) }
                }
            } catch {
                t.cancel()
                guard gen == generation else { return }
                connectedPorts.remove(port)
                try? await Task.sleep(for: .seconds(2.5))
                link(port, gen)
            }
        }
    }

    private func handle(_ text: String, on t: URLSessionWebSocketTask, generation gen: Int) {
        guard enabled, gen == generation,
              let msg = try? JSONDecoder().decode(JSONValue.self, from: Data(text.utf8)), msg["type"]?.stringValue == "call",
              let id = msg["id"]?.stringValue, let tool = msg["tool"]?.stringValue else { return }
        lastTool = tool
        let request = UUID()
        callsInFlight[request] = Task {
            defer { callsInFlight.removeValue(forKey: request) }
            var reply: [String: Any] = ["type": "result", "id": id]
            do {
                try Task.checkCancellation()
                let r = try await AgentHost.run(tool, args: msg["args"] ?? .object([:]), client: client, sharedEditor: sharedEditor) { editor in
                    if gen == self.generation { self.sharedEditor = editor }
                }
                var result: [String: Any] = ["text": r.text]
                if let img = r.image { result["image"] = ["data": img.base64EncodedString(), "mimeType": r.imageMime] }
                reply["ok"] = true
                reply["result"] = result
            } catch {
                reply["ok"] = false
                reply["error"] = error.localizedDescription
            }
            if enabled, gen == generation, let data = try? JSONSerialization.data(withJSONObject: reply) {
                try? await t.send(.string(String(decoding: data, as: UTF8.self)))
            }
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
            done.informativeText = "Restart Claude Desktop. In Groundwork, open Assistants and choose Connect Claude."
            done.runModal()
        } catch {
            NSAlert(error: error).runModal()
        }
    }
}

// MARK: - Antigravity (Gemini) setup

@MainActor
enum AntigravitySetup {
    static var helperURL: URL { Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/groundwork-mcp") }
    static var configURL: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".gemini/config/mcp_config.json")
    }

    /// Adds the Groundwork Native connector to Antigravity's global MCP config.
    static func install() {
        let alert = NSAlert()
        alert.messageText = "Add Groundwork Native to Antigravity (Gemini)?"
        alert.informativeText = "This adds a \"groundwork-native\" MCP server to ~/.gemini/config/mcp_config.json (a backup of the current file is kept) and enables the Gemini connection."
        alert.addButton(withTitle: "Add Connector")
        alert.addButton(withTitle: "Cancel")
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        do {
            var config: [String: Any] = [:]
            if let data = try? Data(contentsOf: configURL), !data.isEmpty {
                config = (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
                try data.write(to: configURL.appendingPathExtension("bak-groundwork-native"))
            } else {
                try FileManager.default.createDirectory(at: configURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            }
            var servers = config["mcpServers"] as? [String: Any] ?? [:]
            servers["groundwork-native"] = ["command": helperURL.path, "args": ["--client", "gemini"]]
            config["mcpServers"] = servers
            let out = try JSONSerialization.data(withJSONObject: config, options: [.prettyPrinted, .withoutEscapingSlashes])
            try out.write(to: configURL, options: .atomic)
            AssistantBridge.gemini.setPersistentEnabled(true)
            let done = NSAlert()
            done.messageText = "Connector added to Antigravity"
            done.informativeText = "Gemini (Antigravity) is now connected in Groundwork. Refresh MCP servers or start a new chat in Antigravity to use Groundwork tools with Gemini 4 Neon."
            done.runModal()
        } catch {
            NSAlert(error: error).runModal()
        }
    }
}
