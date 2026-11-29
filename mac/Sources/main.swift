// Groundwork for Mac: app entry point, menu bar, and lifecycle.

import AppKit
import WebKit

enum AppInfo {
    static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
    /// GROUNDWORK_DEBUG=1 prints the page console and enables /__debug/ endpoints on the local server.
    static let debug = ProcessInfo.processInfo.environment["GROUNDWORK_DEBUG"] == "1"
    /// Fixed port so the page origin (and its saved projects) stays the same between launches.
    /// Debug only: write saves to this folder instead of showing the Save panel (for automated tests).
    static let debugSaveDir: String? = debug ? ProcessInfo.processInfo.environment["GROUNDWORK_DEBUG_SAVE_DIR"] : nil
    static let port: UInt16 = UInt16(ProcessInfo.processInfo.environment["GROUNDWORK_APP_PORT"] ?? "") ?? 7531
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var server: LocalServer?
    private var main: MainWindowController?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = buildMenu()
        guard let web = Bundle.main.resourceURL?.appendingPathComponent("web"),
              FileManager.default.fileExists(atPath: web.appendingPathComponent("index.html").path) else {
            fail("The app's web files are missing. Rebuild Groundwork.app with mac/build.sh.")
            return
        }
        let server = LocalServer(root: web)
        self.server = server
        if AppInfo.debug { server.debugHandler = { [weak self] m, t, b, r in self?.debug(method: m, target: t, body: b, respond: r) } }
        server.start(preferredPort: AppInfo.port) { [weak self] port in
            guard let self else { return }
            guard let port else { self.fail("Groundwork couldn't start its local server."); return }
            if AppInfo.debug { print("Groundwork serving on http://127.0.0.1:\(port)"); fflush(stdout) }
            let wc = MainWindowController(appURL: URL(string: "http://127.0.0.1:\(port)/")!)
            self.main = wc
            wc.showWindow(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let main else { return .terminateNow }
        // Give the page a moment to save unsaved changes.
        var replied = false
        let finish = {
            guard !replied else { return }
            replied = true
            sender.reply(toApplicationShouldTerminate: true)
        }
        main.runPageCommand("beforeQuit") { _ in finish() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4, execute: finish)
        return .terminateLater
    }

    func applicationWillTerminate(_ notification: Notification) { server?.stop() }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    private func fail(_ message: String) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
        NSApp.terminate(nil)
    }

    // MARK: - Menu actions

    @objc func newProject(_ sender: Any?) { main?.runPageCommand("newProject") }
    @objc func showProjects(_ sender: Any?) { main?.runPageCommand("projects") }
    @objc func importProject(_ sender: Any?) { main?.runPageCommand("importProject") }
    @objc func saveProject(_ sender: Any?) { main?.runPageCommand("save") }
    @objc func exportProject(_ sender: Any?) { main?.runPageCommand("exportProject") }
    @objc func pageUndo(_ sender: Any?) { main?.runPageCommand("undo") }
    @objc func pageRedo(_ sender: Any?) { main?.runPageCommand("redo") }
    @objc func reloadApp(_ sender: Any?) { main?.webView.reload() }
    @objc func openWebsite(_ sender: Any?) { NSWorkspace.shared.open(URL(string: "https://groundwork-3d.web.app")!) }

    // MARK: - Menu bar

    private func buildMenu() -> NSMenu {
        let bar = NSMenu()
        func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let m = NSMenu(title: title)
            items.forEach(m.addItem)
            let host = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            host.submenu = m
            bar.addItem(host)
            return m
        }
        func item(_ title: String, _ action: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            i.target = target
            return i
        }
        let sep = { NSMenuItem.separator() }

        let services = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        services.submenu = NSMenu(title: "Services")
        NSApp.servicesMenu = services.submenu
        _ = submenu("Groundwork", [
            item("About Groundwork", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            sep(), services, sep(),
            item("Hide Groundwork", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            sep(),
            item("Quit Groundwork", #selector(NSApplication.terminate(_:)), "q"),
        ])
        _ = submenu("File", [
            item("New Project…", #selector(newProject(_:)), "n", target: self),
            item("Projects…", #selector(showProjects(_:)), "o", target: self),
            item("Import Project File…", #selector(importProject(_:)), "o", [.command, .shift], target: self),
            sep(),
            item("Save", #selector(saveProject(_:)), "s", target: self),
            item("Export Project File…", #selector(exportProject(_:)), "e", [.command, .shift], target: self),
            sep(),
            item("Close Window", #selector(NSWindow.performClose(_:)), "w"),
        ])
        _ = submenu("Edit", [
            item("Undo", #selector(pageUndo(_:)), "z", target: self),
            item("Redo", #selector(pageRedo(_:)), "z", [.command, .shift], target: self),
            sep(),
            item("Cut", #selector(NSText.cut(_:)), "x"),
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        _ = submenu("View", [
            item("Reload", #selector(reloadApp(_:)), "r", [.command, .shift], target: self),
            sep(),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        let window = submenu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
            sep(),
            item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
        ])
        NSApp.windowsMenu = window
        let help = submenu("Help", [item("Groundwork on the Web", #selector(openWebsite(_:)), target: self)])
        NSApp.helpMenu = help
        return bar
    }

    // MARK: - Debug endpoints (GROUNDWORK_DEBUG=1 only)

    private func debug(method: String, target: String, body: Data, respond: @escaping (Int, String, Data) -> Void) {
        guard let main else { respond(500, "text/plain", Data("no window".utf8)); return }
        let path = target.split(separator: "?").first.map(String.init) ?? target
        switch path {
        case "/__debug/logs":
            respond(200, "text/plain; charset=utf-8", Data(main.consoleLines.joined(separator: "\n").utf8))
        case "/__debug/eval":
            // Body is the body of an async function; use `return` for a value.
            let js = String(decoding: body, as: UTF8.self)
            main.webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
                var out: [String: Any] = [:]
                switch result {
                case .success(let v):
                    out["ok"] = true
                    if JSONSerialization.isValidJSONObject(["v": v]) { out["result"] = v } else { out["result"] = "\(v)" }
                case .failure(let e):
                    out["ok"] = false
                    out["error"] = "\(e)"
                }
                let data = (try? JSONSerialization.data(withJSONObject: out)) ?? Data("{}".utf8)
                respond(200, "application/json", data)
            }
        case "/__debug/snapshot":
            main.webView.takeSnapshot(with: nil) { image, _ in
                guard let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                      let png = rep.representation(using: .png, properties: [:]) else {
                    respond(500, "text/plain", Data("snapshot failed".utf8)); return
                }
                respond(200, "image/png", png)
            }
        case "/__debug/sheet":
            // Reports the open sheet (Save panel, alert, print dialog); ?action=ok|cancel answers an alert.
            var q: [String: String] = [:]
            for pair in (target.split(separator: "?").dropFirst().first ?? "").split(separator: "&") {
                let kv = pair.split(separator: "=", maxSplits: 1).map { String($0).removingPercentEncoding ?? String($0) }
                if kv.count == 2 { q[kv[0]] = kv[1] }
            }
            guard let window = main.window, let sheet = window.attachedSheet else {
                respond(200, "application/json", Data("{\"sheet\":null}".utf8)); return
            }
            var title = String(describing: type(of: sheet))
            if let panel = sheet as? NSSavePanel {
                // Save panels run out of process and can only be cancelled from here.
                title += ":" + panel.nameFieldStringValue
                if q["action"] == "cancel" { window.endSheet(sheet, returnCode: .cancel) }
            } else if let action = q["action"] {
                window.endSheet(sheet, returnCode: action == "ok" ? .alertFirstButtonReturn : .alertSecondButtonReturn)
            }
            respond(200, "application/json", (try? JSONSerialization.data(withJSONObject: ["sheet": title])) ?? Data())
        case "/__debug/menu":
            let cmd = target.components(separatedBy: "cmd=").last ?? ""
            main.runPageCommand(cmd) { ok in respond(200, "application/json", Data("{\"handled\":\(ok)}".utf8)) }
        default:
            respond(404, "text/plain", Data("unknown debug endpoint".utf8))
        }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
