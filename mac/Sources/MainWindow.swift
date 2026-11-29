// The main window: a WKWebView running the Groundwork web app, plus the native pieces a web
// page can't do on its own (Save panels, Open panels, alerts, printing, external links).

import AppKit
import PDFKit
import UniformTypeIdentifiers
import WebKit

/// Forwards script messages without the content controller retaining the window controller.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    weak var target: MainWindowController?
    init(_ target: MainWindowController) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.handleLog(message)
    }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let target else { replyHandler(nil, "window closed"); return }
        target.handleNative(message, reply: replyHandler)
    }
}

final class MainWindowController: NSWindowController, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let webView: WKWebView
    let appURL: URL
    /// Recent console output from the page (also printed to the system log).
    private(set) var consoleLines: [String] = []
    private var downloadDestinations: [ObjectIdentifier: URL] = [:]

    init(appURL: URL) {
        self.appURL = appURL
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.isElementFullscreenEnabled = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.applicationNameForUserAgent = "Groundwork/\(AppInfo.version)"

        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: Self.consoleScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController = ucc

        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1440, height: 900), configuration: config)
        if #available(macOS 13.3, *) { webView.isInspectable = true }
        webView.underPageBackgroundColor = NSColor(srgbRed: 0.94, green: 0.95, blue: 0.93, alpha: 1)

        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "Groundwork"
        window.minSize = NSSize(width: 1000, height: 660)
        window.tabbingMode = .disallowed
        window.backgroundColor = NSColor(srgbRed: 0.94, green: 0.95, blue: 0.93, alpha: 1)
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("GroundworkMainWindow")

        super.init(window: window)
        window.delegate = self
        let handler = WeakScriptHandler(self)
        ucc.add(handler, name: "groundworkLog")
        ucc.addScriptMessageHandler(handler, contentWorld: .page, name: "groundworkNative")
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.load(URLRequest(url: appURL))
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    // MARK: - Menu commands into the page

    /// Runs a command registered by the web app (see src/platform/mac.ts). Returns false if not handled.
    func runPageCommand(_ name: String, completion: ((Bool) -> Void)? = nil) {
        webView.callAsyncJavaScript(
            "return window.__groundworkMenu ? await window.__groundworkMenu(cmd) : false;",
            arguments: ["cmd": name], in: nil, in: .page
        ) { result in
            if case .success(let v) = result { completion?((v as? Bool) == true) } else { completion?(false) }
        }
    }

    // MARK: - Console bridge

    private static let consoleScript = """
    (() => {
      const post = (level, args) => {
        try {
          const msg = args.map((a) => {
            if (a instanceof Error) return a.stack || a.message;
            if (typeof a === 'object') { try { return JSON.stringify(a); } catch { return String(a); } }
            return String(a);
          }).join(' ');
          window.webkit.messageHandlers.groundworkLog.postMessage({ level, msg: msg.slice(0, 4000) });
        } catch {}
      };
      for (const level of ['log', 'info', 'warn', 'error']) {
        const orig = console[level].bind(console);
        console[level] = (...args) => { post(level, args); orig(...args); };
      }
      window.addEventListener('error', (e) => post('error', [e.message + ' @ ' + e.filename + ':' + e.lineno]));
      window.addEventListener('unhandledrejection', (e) => post('error', ['Unhandled rejection: ', e.reason]));
    })();
    """

    func handleLog(_ message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        let line = "[\(body["level"] as? String ?? "log")] \(body["msg"] as? String ?? "")"
        consoleLines.append(line)
        if consoleLines.count > 500 { consoleLines.removeFirst(consoleLines.count - 500) }
        if AppInfo.debug { print("console " + line); fflush(stdout) }
    }

    // MARK: - Native requests from the page

    func handleNative(_ message: WKScriptMessage, reply: @escaping (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else {
            reply(nil, "bad message"); return
        }
        switch type {
        case "ready":
            reply(true, nil)
        case "save":
            guard let name = body["filename"] as? String, let b64 = body["data"] as? String,
                  let data = Data(base64Encoded: b64) else { reply(false, nil); return }
            save(data: data, suggestedName: name) { reply($0, nil) }
        case "printPDF":
            guard let b64 = body["data"] as? String, let data = Data(base64Encoded: b64) else { reply(false, nil); return }
            printPDF(data: data, title: body["title"] as? String ?? "Groundwork") { reply($0, nil) }
        default:
            reply(nil, "unknown request \(type)")
        }
    }

    private func save(data: Data, suggestedName: String, done: @escaping (Bool) -> Void) {
        if let dir = AppInfo.debugSaveDir {
            done((try? data.write(to: URL(fileURLWithPath: dir).appendingPathComponent(suggestedName))) != nil)
            return
        }
        guard let window else { done(false); return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedName
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        // Use the full extension (for example ".groundwork.json") from the suggested name.
        let ext = (suggestedName as NSString).pathExtension
        if !ext.isEmpty, let type = UTType(filenameExtension: ext) { panel.allowedContentTypes = [type] }
        panel.allowsOtherFileTypes = true
        panel.beginSheetModal(for: window) { response in
            guard response == .OK, let url = panel.url else { done(false); return }
            do {
                try data.write(to: url, options: .atomic)
                done(true)
            } catch {
                NSAlert(error: error).beginSheetModal(for: window)
                done(false)
            }
        }
    }

    private func printPDF(data: Data, title: String, done: @escaping (Bool) -> Void) {
        guard let window, let doc = PDFDocument(data: data) else { done(false); return }
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.topMargin = 0; info.bottomMargin = 0; info.leftMargin = 0; info.rightMargin = 0
        if let page = doc.page(at: 0) {
            let b = page.bounds(for: .mediaBox)
            info.orientation = b.width > b.height ? .landscape : .portrait
        }
        guard let op = doc.printOperation(for: info, scalingMode: .pageScaleToFit, autoRotate: true) else { done(false); return }
        op.jobTitle = title
        op.showsPrintPanel = true
        op.showsProgressPanel = true
        op.runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil)
        done(true)
    }

    // MARK: - WKUIDelegate: alerts, confirms, prompts, file inputs, pop-ups

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        present(alert) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        present(alert) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        field.stringValue = defaultText ?? ""
        alert.accessoryView = field
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        present(alert) { completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    private func present(_ alert: NSAlert, done: @escaping (NSApplication.ModalResponse) -> Void) {
        if let window { alert.beginSheetModal(for: window, completionHandler: done) } else { done(alert.runModal()) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        guard let window else { completionHandler(panel.runModal() == .OK ? panel.urls : nil); return }
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // Links that open a new window go to the default browser.
        if let url = navigationAction.request.url, ["http", "https", "mailto"].contains(url.scheme ?? "") {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webViewDidClose(_ webView: WKWebView) {}

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload { decisionHandler(.download); return }
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        let isAppPage = url.host == appURL.host && url.port == appURL.port
        if isAppPage || ["about", "blob", "data"].contains(url.scheme ?? "") || navigationAction.targetFrame?.isMainFrame == false {
            decisionHandler(.allow)
            return
        }
        // Anything else (a link to a website) opens in the default browser.
        NSWorkspace.shared.open(url)
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // The page's process crashed (for example out of GPU memory). Reload it.
        NSLog("Groundwork: web content process ended; reloading")
        webView.load(URLRequest(url: appURL))
    }

    // MARK: - WKDownloadDelegate (fallback for links with a download attribute)

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard let window else { completionHandler(nil); return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for: window) { r in
            guard r == .OK, let url = panel.url else { completionHandler(nil); return }
            try? FileManager.default.removeItem(at: url)
            completionHandler(url)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        NSLog("Groundwork: download failed: \(error.localizedDescription)")
    }

    // MARK: - NSWindowDelegate

    func windowWillClose(_ notification: Notification) {
        NSApp.terminate(nil)
    }
}
